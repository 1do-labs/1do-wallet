import {
  bytesToHex,
  decodeFunctionResult,
  encodeFunctionData,
  hexToBytes,
  keccak256,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import { HEGOTA_RUNTIME } from '../../../shared/lib/onedo-runtime/deployment-manifest';
import {
  migrationPlan,
  migrationTemplate,
  matchesMigrationTemplate,
} from '../../../shared/lib/onedo-runtime/pq-migration';
import {
  HEGOTA_CHAIN_ID,
  postQuantumExecutionCalldata,
  postQuantumExecutionDigest,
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
const abi = parseAbi([
  'function executeWithSigNonce() view returns(uint256)',
  'function disableECDSAAuthority()',
]);
const hex = (n: bigint) => `0x${n.toString(16)}` as Hex;

export async function migrationState(
  provider: Provider,
  from: Address,
  publicKey: Hex,
) {
  requireHegota(
    Number(await provider.request({ method: 'eth_chainId', params: [] })),
  );
  const plan = migrationPlan(from, publicKey);
  const [runtime, code, helper, verifier, factory, trust] = await Promise.all([
    provider.request({
      method: 'eth_getCode',
      params: [plan.implementation, 'latest'],
    }),
    provider.request({ method: 'eth_getCode', params: [from, 'latest'] }),
    provider.request({
      method: 'eth_getCode',
      params: [migrationTemplate.finalizer, 'latest'],
    }),
    provider.request({
      method: 'eth_getCode',
      params: [migrationTemplate.verifier, 'latest'],
    }),
    provider.request({ method: 'eth_getCode', params: [plan.to, 'latest'] }),
    verifyOneDoRuntimeDeployment(provider, HEGOTA_RUNTIME),
  ]);
  const ordinary =
    `0xef0100${HEGOTA_RUNTIME.accountImplementation.address.slice(2)}`.toLowerCase();
  const provisional = `0xef0100${plan.implementation.slice(2)}`.toLowerCase();
  const permanent = `0xef0101${plan.implementation.slice(2)}`.toLowerCase();
  if (
    typeof code !== 'string' ||
    ![ordinary, provisional, permanent].includes(code.toLowerCase())
  ) {
    throw new Error('post_quantum_ordinary_7702_required');
  }
  for (const [actual, expected] of [
    [verifier, migrationTemplate.verifierCodeHash],
    [factory, migrationTemplate.factoryHash],
  ]) {
    if (typeof actual !== 'string' || keccak256(actual as Hex) !== expected) {
      throw new Error('post_quantum_migration_dependency_mismatch');
    }
  }
  if (trust.status !== 'trusted') {
    throw new Error('post_quantum_runtime_unavailable');
  }
  if (
    helper !== '0x' &&
    (typeof helper !== 'string' ||
      keccak256(helper as Hex) !== migrationTemplate.finalizerCodeHash)
  ) {
    throw new Error('post_quantum_migration_dependency_mismatch');
  }
  if (
    runtime !== '0x' &&
    (typeof runtime !== 'string' ||
      !matchesMigrationTemplate(from, plan.implementation, runtime as Hex))
  ) {
    throw new Error('post_quantum_migration_code_mismatch');
  }
  return {
    plan,
    helperMissing: helper === '0x',
    implementationMissing: runtime === '0x',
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
  if (state.helperMissing) {
    return 'finalizer';
  }
  return state.implementationMissing ? 'implementation' : 'authorize';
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
  const [price, block] = await Promise.all([
    provider.request({ method: 'eth_gasPrice', params: [] }),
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
  let transaction: { to: Address; data: Hex; value: Hex };
  let override: Record<string, { code: Hex }> | undefined;
  if (step === 'finalizer') {
    transaction = {
      to: state.plan.to,
      data: migrationTemplate.helperDeployment as Hex,
      value: '0x0',
    };
  } else if (step === 'implementation') {
    const { to, data, value } = state.plan;
    transaction = { to, data, value };
  } else {
    if (!key.boundAddress) {
      await commitAccountBinding(
        await stageAccountBinding(password, keyId, from, backup),
      );
    }
    const nonceData = (await provider.request({
      method: 'eth_call',
      params: [
        {
          to: from,
          data: encodeFunctionData({
            abi,
            functionName: 'executeWithSigNonce',
          }),
        },
        'latest',
      ],
    })) as Hex;
    const nonce = decodeFunctionResult({
      abi,
      functionName: 'executeWithSigNonce',
      data: nonceData,
    });
    const input = {
      wallet: from,
      target: from,
      value: 0n,
      data: encodeFunctionData({ abi, functionName: 'disableECDSAAuthority' }),
      chainId: HEGOTA_CHAIN_ID,
      nonce,
      keyEpoch: 1n,
      deadline: BigInt(block.timestamp) + 1800n,
    };
    const { signature } = await signWithPostQuantumKey(
      password,
      keyId,
      hexToBytes(postQuantumExecutionDigest(input)),
      {
        chainId: HEGOTA_CHAIN_ID,
        purpose: 'account',
        walletAddress: from,
        expectedPublicKey: publicKey,
      },
    );
    transaction = {
      to: from,
      data: postQuantumExecutionCalldata(input, bytesToHex(signature)),
      value: '0x0',
    };
    override = {
      [from]: { code: `0xef0100${state.plan.implementation.slice(2)}` },
    };
  }
  const request = { ...transaction, from };
  const args = [request, 'latest', ...(override ? [override] : [])];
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
  // Include the 7702 intrinsic authorization and signature calldata costs.
  const gas =
    (BigInt(estimated) * 12n) / 10n + (step === 'authorize' ? 50000n : 0n);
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
  const gasLimitNoBuffer = hex(
    BigInt(estimated) +
      (step === 'authorize' && !state.installed ? 25000n : 0n),
  );
  const { id } = await context.submit(
    {
      ...request,
      gas: hex(gas),
      maxFeePerGas,
      maxPriorityFeePerGas,
      ...(step === 'authorize' && !state.installed
        ? {
            type: '0x4',
            authorizationList: [{ address: state.plan.implementation }],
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
