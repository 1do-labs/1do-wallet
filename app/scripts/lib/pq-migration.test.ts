import { encodeFunctionResult, parseAbi, type Address } from 'viem';
import { HEGOTA_RUNTIME } from '../../../shared/lib/onedo-runtime/deployment-manifest';
import {
  migrationPlan,
  migrationTemplate,
} from '../../../shared/lib/onedo-runtime/pq-migration';
import { migrate, migrationState } from './pq-migration';
import {
  commitAccountBinding,
  exportPostQuantumVault,
  listPostQuantumKeys,
  signWithPostQuantumKey,
  stageAccountBinding,
} from './post-quantum-vault';

jest.mock('./post-quantum-vault');
jest.mock('../../../shared/lib/onedo-runtime/verify-deployment', () => ({
  verifyOneDoRuntimeDeployment: jest
    .fn()
    .mockResolvedValue({ status: 'trusted' }),
}));
jest.mock('../../../shared/lib/onedo-runtime/pq-migration', () => {
  const actual = jest.requireActual(
    '../../../shared/lib/onedo-runtime/pq-migration',
  );
  const { keccak256 } = jest.requireActual('viem');
  return {
    ...actual,
    matchesMigrationTemplate: jest.fn().mockReturnValue(true),
    migrationTemplate: {
      ...actual.migrationTemplate,
      verifierCodeHash: keccak256('0x6001'),
      factoryHash: keccak256('0x6002'),
    },
  };
});

const from = '0x1111111111111111111111111111111111111111';
const publicKey = `0x${'12'.repeat(40)}` as const;
const plan = migrationPlan(from, publicKey);
const key = { id: 'key', purpose: 'account', publicKey };
let gasPrice = '0x77359407';
let balance = '0x1000000000000000';
let helper = '0x';
let implementation = '0x';
let code = `0xef0100${HEGOTA_RUNTIME.accountImplementation.address.slice(2)}`;
const request = jest.fn(async ({ method, params }) => {
  if (method === 'eth_gasPrice') {
    return gasPrice;
  }
  if (method === 'eth_getBalance') {
    return balance;
  }
  if (method === 'eth_chainId') {
    return '0x2a0f1895';
  }
  if (method === 'eth_getCode') {
    if (params[0] === from) {
      return code;
    }
    if (params[0] === plan.implementation) {
      return implementation;
    }
    if (params[0] === migrationTemplate.finalizer) {
      return helper;
    }
    if (params[0] === migrationTemplate.verifier) {
      return '0x6001';
    }
    if (params[0] === plan.to) {
      return '0x6002';
    }
  }
  if (method === 'eth_call') {
    return encodeFunctionResult({
      abi: parseAbi(['function executeWithSigNonce() view returns(uint256)']),
      functionName: 'executeWithSigNonce',
      result: 7n,
    });
  }
  if (method === 'eth_estimateGas') {
    return '0x100000';
  }
  if (method === 'eth_getBlockByNumber') {
    return { timestamp: '0x100', baseFeePerGas: '0x7' };
  }
  throw new Error('unexpected test request');
});
const context = {
  from: from as Address,
  provider: { request },
  active: jest.fn(() => true),
  submit: jest
    .fn<
      Promise<{ id: string }>,
      Parameters<Parameters<typeof migrate>[0]['submit']>
    >()
    .mockResolvedValue({ id: 'tx' }),
  status: jest.fn(() => ({ status: 'rejected' })),
};

beforeEach(() => {
  gasPrice = '0x77359407';
  balance = '0x1000000000000000';
  jest.useFakeTimers();
  jest.clearAllMocks();
  helper = '0x';
  implementation = '0x';
  code = `0xef0100${HEGOTA_RUNTIME.accountImplementation.address.slice(2)}`;
  context.active.mockReturnValue(true);
  jest.mocked(listPostQuantumKeys).mockResolvedValue([key as never]);
  jest.mocked(exportPostQuantumVault).mockResolvedValue('backup');
  jest
    .mocked(stageAccountBinding)
    .mockResolvedValue({ before: 'a', after: 'b', publicKey });
  jest.mocked(signWithPostQuantumKey).mockResolvedValue({
    signature: new Uint8Array(6772).fill(1),
    publicKey,
    requestCount: 1,
  });
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('7702 migration network guard', () => {
  it('stops before reading or submitting on another chain', async () => {
    const wrongChain = jest.fn().mockResolvedValue('0x1');
    await expect(
      migrationState(
        { request: wrongChain },
        HEGOTA_RUNTIME.accountImplementation.address,
        `0x${'12'.repeat(40)}`,
      ),
    ).rejects.toThrow('post_quantum_hegota_only');
    expect(wrongChain).toHaveBeenCalledTimes(1);
  });

  it('rejects a different delegation or stale backup without signing or submitting', async () => {
    code = `0xef0100${'22'.repeat(20)}`;
    await expect(
      migrate(context, 'password', 'key', 'backup', 'finalizer'),
    ).rejects.toThrow('post_quantum_ordinary_7702_required');
    code = `0xef0100${HEGOTA_RUNTIME.accountImplementation.address.slice(2)}`;
    await expect(
      migrate(context, 'password', 'key', 'stale', 'finalizer'),
    ).rejects.toThrow('post_quantum_backup_mismatch');
    expect(context.submit).not.toHaveBeenCalled();
    expect(signWithPostQuantumKey).not.toHaveBeenCalled();
  });

  it('checks the transaction gas cap against the balance before submission', async () => {
    balance = '0x1';
    await expect(
      migrate(context, 'password', 'key', 'backup', 'finalizer'),
    ).rejects.toThrow('post_quantum_insufficient_gas');
    expect(context.submit).not.toHaveBeenCalled();
  });
  it('stops before signing when the RPC fee quote is invalid', async () => {
    gasPrice = '0x';
    await expect(
      migrate(context, 'password', 'key', 'backup', 'finalizer'),
    ).rejects.toThrow('post_quantum_fee_unavailable');
    expect(context.submit).not.toHaveBeenCalled();
    expect(signWithPostQuantumKey).not.toHaveBeenCalled();
  });

  it('only deploys the pinned finalizer in the first step', async () => {
    await expect(
      migrate(context, 'password', 'key', 'backup', 'finalizer'),
    ).resolves.toMatchObject({ step: 'finalizer' });
    expect(context.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        to: plan.to,
        data: migrationTemplate.helperDeployment,
        value: '0x0',
      }),
      { gasLimitNoBuffer: '0x100000', estimatedBaseFee: '0x7' },
    );
    expect(commitAccountBinding).not.toHaveBeenCalled();
    expect(signWithPostQuantumKey).not.toHaveBeenCalled();
  });

  it('deploys the account-specific implementation before changing authority', async () => {
    helper = '0x600035a7';
    await expect(
      migrate(context, 'password', 'key', 'backup', 'implementation'),
    ).resolves.toMatchObject({ step: 'implementation' });
    expect(context.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        to: plan.to,
        data: plan.data,
        maxFeePerGas: '0x7735940e',
        maxPriorityFeePerGas: '0x77359400',
      }),
      { gasLimitNoBuffer: '0x100000', estimatedBaseFee: '0x7' },
    );
    expect(signWithPostQuantumKey).not.toHaveBeenCalled();
  });

  it('checks the live fee cap even when the previous fixed rate was affordable', async () => {
    balance = '0x38d7ea4c68000';
    await expect(
      migrate(context, 'password', 'key', 'backup', 'finalizer'),
    ).rejects.toThrow('post_quantum_insufficient_gas');
    expect(context.submit).not.toHaveBeenCalled();
  });

  it('never promotes a deployment approval to an authority change', async () => {
    helper = '0x600035a7';
    implementation = '0x6003';
    await expect(
      migrate(context, 'password', 'key', 'backup', 'implementation'),
    ).rejects.toThrow('post_quantum_context_changed');
    expect(signWithPostQuantumKey).not.toHaveBeenCalled();
    expect(commitAccountBinding).not.toHaveBeenCalled();
    expect(context.submit).not.toHaveBeenCalled();
  });

  it('binds before reserving the PQ signature and requests the exact 7702 implementation', async () => {
    helper = '0x600035a7';
    implementation = '0x6003';
    await expect(
      migrate(context, 'password', 'key', 'backup', 'authorize'),
    ).resolves.toMatchObject({ step: 'authorize' });
    expect(commitAccountBinding).toHaveBeenCalledWith(
      expect.objectContaining({ before: 'a', after: 'b' }),
    );
    expect(signWithPostQuantumKey).toHaveBeenCalledWith(
      'password',
      'key',
      expect.any(Uint8Array),
      {
        chainId: 705632405,
        purpose: 'account',
        walletAddress: from,
        expectedPublicKey: publicKey,
      },
    );
    expect(context.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        from,
        to: from,
        type: '0x4',
        authorizationList: [{ address: plan.implementation }],
      }),
      { gasLimitNoBuffer: '0x1061a8', estimatedBaseFee: '0x7' },
    );
  });

  it('can resume an installed delegation without a new ECDSA authorization', async () => {
    helper = '0x600035a7';
    implementation = '0x6003';
    code = `0xef0100${plan.implementation.slice(2)}`;
    jest
      .mocked(listPostQuantumKeys)
      .mockResolvedValue([{ ...key, boundAddress: from } as never]);
    await migrate(context, 'password', 'key', 'backup', 'authorize');
    expect(context.submit.mock.calls[0][0]).not.toHaveProperty(
      'authorizationList',
    );
    expect(commitAccountBinding).not.toHaveBeenCalled();
  });
});
