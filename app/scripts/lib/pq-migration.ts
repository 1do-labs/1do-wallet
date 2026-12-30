import {
  bytesToHex,
  hexToBytes,
  keccak256,
  type Address,
  type Hex,
} from 'viem';
import { HEGOTA_RUNTIME } from '../../../shared/lib/onedo-runtime/deployment-manifest';
import {
  migrationPlan,
  migrationTemplate,
} from '../../../shared/lib/onedo-runtime/pq-migration';
import {
  HEGOTA_CHAIN_ID,
  requireHegota,
} from '../../../shared/lib/onedo-runtime/post-quantum';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';
import { verifyOneDoRuntimeDeployment } from '../../../shared/lib/onedo-runtime/verify-deployment';
import {
  bindPostQuantumAccountKey,
  commitAccountBinding,
  exportPostQuantumVault,
  listPostQuantumKeys,
  signWithPostQuantumKey,
  stageAccountBinding,
} from './post-quantum-vault';
import { selectAccount } from './pq-enrollment';

import {
  enrollmentData,
  enrollmentGas,
  prepareEnrollment,
} from './native-frames';

type Provider = {
  request(input: { method: string; params: unknown[] }): Promise<unknown>;
};
type Transaction = {
  from: Address;
  to: Address;
  data: Hex;
  value: Hex;
  gas: Hex;
  maxFeePerGas: Hex;
  maxPriorityFeePerGas: Hex;
  type?: string;
  authorizationList?: { address: Address }[];
};
type Context = {
  provider: Provider;
  from: Address;
  active(): boolean;
  submit(
    tx: Transaction,
    estimate: { gasLimitNoBuffer: Hex; estimatedBaseFee: Hex },
  ): Promise<{ id: string }>;
  status(id: string): { hash?: string; status?: string } | undefined;
};
const hex = (n: bigint) => `0x${n.toString(16)}` as Hex;

// Before a migration proof exists, only its calldata floor is known.
// Native enrollment uses a fixed frame budget and can be quoted exactly.
export function minimumPqBalance(empty: boolean, maxFeePerGas: bigint) {
  return (empty ? enrollmentGas : 300000n) * maxFeePerGas;
}

export async function migrationState(
  provider: Provider,
  from: Address,
  publicKey: Hex,
) {
  requireHegota(
    Number(await provider.request({ method: 'eth_chainId', params: [] })),
  );
  const plan = migrationPlan(from, publicKey);
  const [code, trust, ...dependencies] = await Promise.all([
    provider.request({ method: 'eth_getCode', params: [from, 'latest'] }),
    verifyOneDoRuntimeDeployment(provider, HEGOTA_RUNTIME),
    ...(
      ['runtime', 'migrator', 'verifier', 'finalizer', 'frameGate'] as const
    ).map(async (name) => {
      const actual = await provider.request({
        method: 'eth_getCode',
        params: [migrationTemplate[name], 'latest'],
      });
      return (
        typeof actual === 'string' &&
        keccak256(actual as Hex) === migrationTemplate[`${name}CodeHash`]
      );
    }),
  ]);
  const ordinary =
    `0xef0100${HEGOTA_RUNTIME.accountImplementation.address.slice(2)}`.toLowerCase();
  const provisional = `0xef0100${plan.migrator.slice(2)}`.toLowerCase();
  const permanent = `0xef0101${plan.implementation.slice(2)}`.toLowerCase();
  if (
    typeof code !== 'string' ||
    !['0x', ordinary, provisional, permanent].includes(code.toLowerCase())
  ) {
    throw new Error('post_quantum_ordinary_7702_required');
  }
  if (trust.status !== 'trusted') {
    throw new Error('post_quantum_runtime_unavailable');
  }
  if (!dependencies.every(Boolean)) {
    throw new Error('post_quantum_migration_dependency_mismatch');
  }
  return {
    plan,
    empty: code === '0x',
    installed: code.toLowerCase() === provisional,
    complete: code.toLowerCase() === permanent,
  };
}

export function migrationStep(
  state: Awaited<ReturnType<typeof migrationState>>,
) {
  if (state.complete) {
    return 'complete';
  }
  return state.empty ? 'native' : 'authorize';
}

async function selectMigrated(context: Context, publicKey: Hex) {
  const policy = await verifyWalletAccount(context.provider, context.from);
  if (
    !context.active() ||
    policy.key.toLowerCase() !== publicKey.toLowerCase()
  ) {
    throw new Error('post_quantum_context_changed');
  }
  await selectAccount(context.from, { address: context.from, publicKey });
}

async function watchMigration(context: Context, id: string, publicKey: Hex) {
  for (let attempt = 0; attempt < 100 && context.active(); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2400));
    const tx = context.status(id);
    if (tx?.status && ['failed', 'rejected', 'dropped'].includes(tx.status)) {
      return;
    }
    if (tx?.hash) {
      const receipt = (await context.provider.request({
        method: 'eth_getTransactionReceipt',
        params: [tx.hash],
      })) as { status: string } | null;
      if (receipt) {
        if (receipt.status === '0x1') {
          await selectMigrated(context, publicKey);
        }
        return;
      }
    }
  }
}

/**
 * Internal wallet action. No caller-supplied target or calldata is accepted.
 * @param context
 * @param password
 * @param keyId
 * @param backup
 * @param expectedStep - The operation reviewed by the user.
 */
export async function migrate(
  context: Context,
  password: string,
  keyId: string,
  backup: string,
  expectedStep: ReturnType<typeof migrationStep>,
) {
  const { from, provider } = context;
  const key = (await listPostQuantumKeys(password)).find(
    (entry) => entry.id === keyId && entry.purpose === 'account',
  );
  if (
    !context.active() ||
    !key ||
    (key.boundAddress && key.boundAddress.toLowerCase() !== from.toLowerCase())
  ) {
    throw new Error('post_quantum_invalid_account');
  }
  const publicKey = key.publicKey as Hex;
  const state = await migrationState(provider, from, publicKey);
  const step = migrationStep(state);
  if (!context.active() || step !== expectedStep) {
    throw new Error('post_quantum_context_changed');
  }
  if (step === 'complete') {
    await bindPostQuantumAccountKey(password, keyId, from, publicKey);
    await selectMigrated(context, publicKey);
    return { account: from, step: 'complete' };
  }
  if ((await exportPostQuantumVault(password)) !== backup) {
    throw new Error('post_quantum_backup_mismatch');
  }
  // Quote the same network as the migration before preparing an authorization.
  const [price, initialBalance, block] = await Promise.all([
    provider.request({ method: 'eth_gasPrice', params: [] }),
    provider.request({ method: 'eth_getBalance', params: [from, 'latest'] }),
    provider.request({
      method: 'eth_getBlockByNumber',
      params: ['latest', false],
    }) as Promise<{ baseFeePerGas: Hex; timestamp: Hex }>,
  ]);
  if (
    typeof price !== 'string' ||
    !/^0x[0-9a-f]{1,64}$/iu.test(price) ||
    !/^0x[0-9a-f]{1,64}$/iu.test(block?.baseFeePerGas) ||
    BigInt(price) <= BigInt(block.baseFeePerGas)
  ) {
    throw new Error('post_quantum_fee_unavailable');
  }
  const baseFee = BigInt(block.baseFeePerGas);
  const maxPriorityFeePerGas = hex(BigInt(price) - baseFee);
  const maxFeePerGas = hex(BigInt(price) + baseFee);
  // Reject unfunded requests before binding a key or consuming a signing request.
  // Even the calldata floor exceeds 300k for a STANDARD migration proof.
  if (
    typeof initialBalance !== 'string' ||
    !/^0x[0-9a-f]+$/iu.test(initialBalance) ||
    BigInt(initialBalance) < minimumPqBalance(state.empty, BigInt(maxFeePerGas))
  ) {
    throw new Error('post_quantum_insufficient_gas');
  }
  if (!context.active()) {
    throw new Error('post_quantum_context_changed');
  }
  if (!key.boundAddress) {
    await commitAccountBinding(
      await stageAccountBinding(password, keyId, from, backup),
    );
  }
  if (!context.active()) {
    throw new Error('post_quantum_context_changed');
  }
  if (step === 'native') {
    const remember = await prepareEnrollment(
      context,
      password,
      keyId,
      publicKey,
      enrollmentGas * BigInt(maxFeePerGas),
      BigInt(maxPriorityFeePerGas),
    );
    if (!context.active()) {
      throw Error('post_quantum_context_changed');
    }
    const gas = hex(enrollmentGas);
    const { id } = await context.submit(
      {
        from,
        to: from,
        data: enrollmentData(publicKey),
        value: '0x0',
        gas,
        maxFeePerGas,
        maxPriorityFeePerGas,
      },
      { gasLimitNoBuffer: gas, estimatedBaseFee: hex(baseFee) },
    );
    remember(id);
    watchMigration(context, id, publicKey).catch(() => undefined);
    return { id, account: from, step };
  }
  const deadline = BigInt(block.timestamp) + 1800n;
  const { signature } = await signWithPostQuantumKey(
    password,
    keyId,
    hexToBytes(state.plan.digest(deadline)),
    {
      chainId: HEGOTA_CHAIN_ID,
      purpose: 'account',
      walletAddress: from,
      expectedPublicKey: publicKey,
    },
  );
  const transaction = {
    to: from,
    data: state.plan.data(deadline, bytesToHex(signature)),
    value: '0x0' as Hex,
  };
  const override = {
    [from]: { code: `0xef0100${state.plan.migrator.slice(2)}` },
  };
  const request = { ...transaction, from };
  const args = [request, 'latest', override];
  await provider.request({ method: 'eth_call', params: args });
  const estimated = await provider.request({
    method: 'eth_estimateGas',
    params: args,
  });
  if (
    typeof estimated !== 'string' ||
    !/^0x[0-9a-f]+$/iu.test(estimated) ||
    BigInt(estimated) === 0n
  ) {
    throw new Error('invalid_gas_estimate');
  }
  // A code override omits the authorization and its Devnet-1 state charge.
  // Signed simulations measured ~606k for execution and up to ~786k including
  // initial delegation. Retrying an installed migrator needs no authorization.
  const unbuffered = BigInt(estimated) + (state.installed ? 0n : 180000n);
  const gas = (unbuffered * 12n) / 10n;
  const balance = await provider.request({
    method: 'eth_getBalance',
    params: [from, 'latest'],
  });
  if (
    typeof balance !== 'string' ||
    !/^0x[0-9a-f]+$/iu.test(balance) ||
    BigInt(balance) < gas * BigInt(maxFeePerGas)
  ) {
    throw new Error('post_quantum_insufficient_gas');
  }
  if (!context.active() || gas <= 0n || gas > 25000000n) {
    throw new Error('post_quantum_context_changed');
  }
  // The state override includes execution, but not a new authorization tuple.
  const gasLimitNoBuffer = hex(unbuffered);
  // The authorization tuple is only needed on first install. Never let a changed
  // account silently switch routes during a review.
  const latest = await migrationState(provider, from, publicKey);
  if (
    !context.active() ||
    latest.empty ||
    latest.complete ||
    latest.installed !== state.installed
  ) {
    throw new Error('post_quantum_context_changed');
  }
  const { id } = await context.submit(
    {
      ...request,
      gas: hex(gas),
      maxFeePerGas,
      maxPriorityFeePerGas,
      ...(step === 'authorize' && !state.installed
        ? {
            type: '0x4',
            authorizationList: [{ address: state.plan.migrator }],
          }
        : {}),
    },
    { gasLimitNoBuffer, estimatedBaseFee: hex(baseFee) },
  );
  if (step === 'authorize') {
    watchMigration(context, id, publicKey).catch(() => undefined);
  }
  return { id, account: from, step };
}
