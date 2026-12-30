import { ORIGIN_METAMASK } from '@metamask/controller-utils';
import type { TransactionMeta } from '@metamask/transaction-controller';
import {
  bytesToHex,
  concatHex,
  encodeFunctionData,
  getAddress,
  hexToBytes,
  numberToHex,
  parseAbi,
  parseSignature,
  recoverAddress,
  sliceHex,
  toFunctionSelector,
  type Address,
  type Hex,
} from 'viem';
import {
  prepareNativeEnrollment,
  prepareNativeExecution,
} from '../../../shared/lib/onedo-runtime/hegota-frames';
import {
  HEGOTA_CHAIN_ID,
  requireHegota,
} from '../../../shared/lib/onedo-runtime/post-quantum';
import { migrationTemplate } from '../../../shared/lib/onedo-runtime/pq-migration';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';
import {
  frameReview,
  type FrameMeta,
} from '../../../shared/lib/onedo-runtime/frame-review';
import {
  type VaultAccess,
  listPostQuantumKeys,
  signPostQuantumFrameMessage,
} from './post-quantum-vault';

type Provider = Parameters<typeof verifyWalletAccount>[0];
type Context = { provider: Provider; from: Address; active(): boolean };
type GetProvider = (id: string) => Provider;
type SignEnrollment = (from: Address, digest: Hex) => Promise<string>;
const selector = toFunctionSelector('initializeNative(bytes20,bytes20)');
export const enrollmentGas = 3000000n;
const overhead = 500000n;

export function enrollmentData(key: Hex) {
  return encodeFunctionData({
    abi: parseAbi(['function initializeNative(bytes20,bytes20)']),
    functionName: 'initializeNative',
    args: [sliceHex(key, 0, 20), sliceHex(key, 20)],
  });
}

// Only the reviewed permanent Runtime is eligible for dapp calls to the
// wallet's own address. Approval separately verifies the live policy and key.
export function isPermanentSelfCall(
  chainId: string,
  from: string,
  to: string | undefined,
  code: string,
) {
  return (
    Number(chainId) === HEGOTA_CHAIN_ID &&
    /^0x[0-9a-f]{40}$/iu.test(from) &&
    from.toLowerCase() === to?.toLowerCase() &&
    code.toLowerCase() ===
      `0xef0101${migrationTemplate.runtime.slice(2).toLowerCase()}`
  );
}

async function mode(provider: Provider, tx: FrameMeta) {
  const { from, to, data } = tx.txParams;
  const code = await provider.request({
    method: 'eth_getCode',
    params: [from, 'latest'],
  });
  if (typeof code !== 'string' || !/^0x(?:[0-9a-f]{2})*$/iu.test(code)) {
    throw Error('invalid_account_code');
  }
  if (/^0xef0101/iu.test(code)) {
    return 'execute';
  }
  if (
    tx.origin === ORIGIN_METAMASK &&
    from.toLowerCase() === to?.toLowerCase() &&
    data?.startsWith(selector)
  ) {
    if (code !== '0x') {
      throw Error('post_quantum_context_changed');
    }
    return 'enroll';
  }
  return undefined;
}

function checkCall(tx: FrameMeta) {
  const p = tx.txParams;
  if (
    !p.to ||
    p.authorizationList ||
    tx.batchTransactions?.length ||
    tx.selectedGasFeeToken ||
    ('accessList' in p && p.accessList) ||
    (p.type && ![0, 2].includes(Number(p.type)))
  ) {
    throw Error('unsupported_frame_transaction');
  }
}

export async function classifyFrame(tx: FrameMeta, getProvider: GetProvider) {
  if (Number(tx.chainId) !== HEGOTA_CHAIN_ID) {
    return {};
  }
  const provider = getProvider(tx.networkClientId);
  const kind = await mode(provider, tx);
  if (!kind) {
    return {};
  }
  checkCall(tx);
  let gas = enrollmentGas;
  if (kind === 'execute') {
    const { from, to, data, value } = tx.txParams;
    const estimate = await provider.request({
      method: 'eth_estimateGas',
      params: [{ from, to, data, value }],
    });
    if (typeof estimate !== 'string' || !/^0x[0-9a-f]+$/iu.test(estimate)) {
      throw Error('invalid_gas_estimate');
    }
    // A legacy estimate combines state and execution. Give each dimension room for the full call.
    const limit = (BigInt(estimate) * 12n) / 10n;
    gas =
      overhead +
      2n *
        (limit > BigInt(tx.txParams.gas || 0)
          ? limit
          : BigInt(tx.txParams.gas || 0));
    if (gas > 25000000n) {
      throw Error('invalid_gas_estimate');
    }
  }
  return {
    updateTransaction(draft: FrameMeta) {
      draft.oneDoFrame = kind;
      draft.txParams.gas = numberToHex(gas);
    },
  };
}

type Prepared = {
  context: Context;
  nonce: bigint;
  proof: Hex;
  message: Hex;
  key: Hex;
  expires: number;
  kind: 'execute' | 'enroll';
};
const prepared = new Map<string, Prepared>();
function remember(id: string, entry: Prepared) {
  prepared.set(id, entry);
  setTimeout(() => {
    if (prepared.get(id) === entry) {
      prepared.delete(id);
    }
  }, 120000);
}

async function pendingNonce(provider: Provider, from: Address) {
  requireHegota(
    Number(await provider.request({ method: 'eth_chainId', params: [] })),
  );
  const nonce = await provider.request({
    method: 'eth_getTransactionCount',
    params: [from, 'pending'],
  });
  if (typeof nonce !== 'string' || !/^0x[0-9a-f]+$/iu.test(nonce)) {
    throw Error('invalid_pending_nonce');
  }
  return BigInt(nonce);
}

async function prove(
  context: Context,
  password: VaultAccess,
  keyId: string,
  key: Hex,
  message: Hex,
  nonce: bigint,
  kind: Prepared['kind'],
) {
  if (!context.active()) {
    throw Error('post_quantum_context_changed');
  }
  const { signature } = await signPostQuantumFrameMessage(
    password,
    keyId,
    hexToBytes(message),
    {
      chainId: HEGOTA_CHAIN_ID,
      walletAddress: context.from,
      expectedPublicKey: key,
    },
  );
  if (!context.active()) {
    throw Error('post_quantum_context_changed');
  }
  return {
    context,
    key,
    message,
    nonce,
    kind,
    proof: bytesToHex(signature),
    expires: Date.now() + 120000,
  };
}

// Only the PQ proof is retained while the wallet shows its standard transaction review.
// The account signature is created after approval, exclusively for this fixed enrollment.
export async function prepareEnrollment(
  context: Context,
  password: string,
  keyId: string,
  key: Hex,
  maxFee: bigint,
  priorityFeePerGas: bigint,
) {
  const nonce = await pendingNonce(context.provider, context.from);
  const plan = prepareNativeEnrollment({
    sender: context.from,
    chainId: HEGOTA_CHAIN_ID,
    publicKey: key,
    nonce,
    maxFee,
    priorityFeePerGas,
  });
  const entry = await prove(
    context,
    password,
    keyId,
    key,
    plan.message,
    nonce,
    'enroll',
  );
  return (id: string) => remember(id, entry);
}

function requestFor(tx: FrameMeta, key: Hex, nonce: bigint) {
  checkCall(tx);
  const p = tx.txParams;
  const gas = BigInt(p.gas || 0);
  const maxFee = gas * BigInt(p.maxFeePerGas || p.gasPrice || 0);
  const priorityFeePerGas = BigInt(p.maxPriorityFeePerGas || p.gasPrice || 0);
  if (
    gas <= overhead ||
    gas > 25000000n ||
    maxFee <= 0n ||
    priorityFeePerGas * gas > maxFee
  ) {
    throw Error('invalid_frame_fee');
  }
  return {
    sender: getAddress(p.from),
    chainId: Number(tx.chainId),
    publicKey: key,
    nonce,
    maxFee,
    priorityFeePerGas,
  };
}
function actionFor(tx: FrameMeta) {
  const p = tx.txParams;
  const limit = (BigInt(p.gas || 0) - overhead) / 2n;
  return {
    target: getAddress(p.to as string),
    value: BigInt(p.value || 0),
    data: (p.data || '0x') as Hex,
    executionGas: limit,
    stateGas: limit,
  };
}

export async function approveExecution(
  context: Context,
  tx: FrameMeta,
  password: VaultAccess,
  review: string,
) {
  if (
    tx.status !== 'unapproved' ||
    tx.oneDoFrame !== 'execute' ||
    frameReview(tx) !== review ||
    getAddress(tx.txParams.from) !== getAddress(context.from)
  ) {
    throw Error('post_quantum_context_changed');
  }
  const { provider, from } = context;
  const nonce = await pendingNonce(provider, from);
  const { key } = await verifyWalletAccount(provider, from);
  const account = (await listPostQuantumKeys(password)).find(
    (k) =>
      k.purpose === 'account' &&
      k.publicKey.toLowerCase() === key.toLowerCase() &&
      k.boundAddress?.toLowerCase() === from.toLowerCase(),
  );
  if (!account) {
    throw Error('post_quantum_invalid_account');
  }
  const plan = prepareNativeExecution(
    requestFor(tx, key, nonce),
    actionFor(tx),
  );
  remember(
    tx.id,
    await prove(
      context,
      password,
      account.id,
      key,
      plan.message,
      nonce,
      'execute',
    ),
  );
}

function requireProof(tx: FrameMeta) {
  const entry = prepared.get(tx.id);
  if (
    !entry ||
    entry.kind !== tx.oneDoFrame ||
    entry.expires <= Date.now() ||
    !entry.context.active() ||
    !tx.txParams.nonce ||
    entry.nonce !== BigInt(tx.txParams.nonce) ||
    getAddress(entry.context.from) !== getAddress(tx.txParams.from)
  ) {
    throw Error('post_quantum_context_changed');
  }
  return entry;
}

export async function beforeFrameSign(tx: FrameMeta, getProvider: GetProvider) {
  if (
    Number(tx.chainId) !== HEGOTA_CHAIN_ID &&
    !tx.oneDoFrame &&
    !prepared.has(tx.id)
  ) {
    return {};
  }
  requireHegota(Number(tx.chainId));
  const kind = await mode(getProvider(tx.networkClientId), tx);
  if (!kind && !tx.oneDoFrame && !prepared.has(tx.id)) {
    return {};
  }
  if (!kind || kind !== tx.oneDoFrame) {
    throw Error('post_quantum_context_changed');
  }
  requireProof(tx);
  return {
    updateTransaction(draft: TransactionMeta) {
      draft.isExternalSign = true;
    },
  };
}

export async function publishFrame(
  tx: FrameMeta,
  getProvider: GetProvider,
  sign: SignEnrollment,
) {
  // TransactionController delegates to its default publisher for a nullish hash.
  if (!tx.oneDoFrame) {
    return { transactionHash: undefined as unknown as string };
  }
  const entry = requireProof(tx);
  prepared.delete(tx.id);
  const { context, key, proof, nonce, message } = entry;
  const provider = getProvider(tx.networkClientId);
  if (
    !tx.isExternalSign ||
    provider !== context.provider ||
    (await pendingNonce(provider, context.from)) !== nonce ||
    (await mode(provider, tx)) !== entry.kind
  ) {
    throw Error('post_quantum_context_changed');
  }
  const request = requestFor(tx, key, nonce);
  const balance = await provider.request({
    method: 'eth_getBalance',
    params: [context.from, 'pending'],
  });
  if (
    typeof balance !== 'string' ||
    BigInt(balance) < request.maxFee + BigInt(tx.txParams.value || 0)
  ) {
    throw Error('post_quantum_insufficient_gas');
  }
  let raw: Hex;
  if (entry.kind === 'enroll') {
    const plan = prepareNativeEnrollment(request);
    if (
      tx.txParams.data?.toLowerCase() !== enrollmentData(key).toLowerCase() ||
      BigInt(tx.txParams.value || 0) !== 0n ||
      plan.message !== message ||
      !context.active()
    ) {
      throw Error('post_quantum_context_changed');
    }
    const sig = (await sign(context.from, plan.eoaDigest)) as Hex;
    if (
      (await recoverAddress({ hash: plan.eoaDigest, signature: sig })) !==
      getAddress(context.from)
    ) {
      throw Error('invalid_enrollment_signature');
    }
    const { r, s, yParity } = parseSignature(sig);
    if (yParity === undefined) {
      throw Error('invalid_enrollment_signature');
    }
    raw = plan.serialize(
      concatHex([numberToHex(yParity, { size: 1 }), r, s]),
      proof,
    );
  } else {
    const policy = await verifyWalletAccount(provider, context.from);
    const plan = prepareNativeExecution(request, actionFor(tx));
    if (
      policy.key.toLowerCase() !== key.toLowerCase() ||
      plan.message !== message
    ) {
      throw Error('post_quantum_context_changed');
    }
    raw = plan.serialize(proof);
  }
  if (!context.active()) {
    throw Error('post_quantum_context_changed');
  }
  const hash = await provider.request({
    method: 'eth_sendRawTransaction',
    params: [raw],
  });
  if (
    typeof hash !== 'string' ||
    hash.toLowerCase() !== sliceHex(message, 0, 32)
  ) {
    throw Error('unexpected_frame_hash');
  }
  return { transactionHash: hash };
}
