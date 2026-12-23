import { beforeEach, afterEach, expect, it, jest } from '@jest/globals';
import {
  decodeFunctionData,
  hashStruct,
  encodeAbiParameters,
  encodeFunctionResult,
  encodeFunctionData,
  keccak256,
  parseAbi,
  toFunctionSelector,
  type Hex,
} from 'viem';
import { HEGOTA_RUNTIME } from '../../../shared/lib/onedo-runtime/deployment-manifest';
import * as policyModule from '../../../shared/lib/onedo-runtime/post-quantum';
import {
  PQ_MANAGED_APPS,
  PQ_BUYER_APPS,
} from '../../../shared/lib/onedo-runtime/post-quantum-app-rpc';
import { PostQuantumAppRequests } from './post-quantum-app-requests';

const wallet = '0x1111111111111111111111111111111111111111' as const;
const key = `0x${'12'.repeat(40)}` as const;
const sessionPublicKey = `0x${'34'.repeat(40)}` as const;
const queryAbi = parseAbi([
  'function executeRuntimeApp(address app,bytes data) payable returns (bytes)',
  'function executeWithSigNonce() view returns (uint256)',
  'function executeWithSig((address target,uint256 value,bytes data) call,uint256 deadline,bytes signature) payable returns (bytes)',
  'function isAppEnabled(address app) view returns (bool)',
  'function isValidSignature(bytes32 hash,bytes signature) view returns (bytes4)',
  'function verify(bytes key,bytes32 hash,bytes signature) view returns (bytes4)',
  'function enableApp(address app)',
  'function disableApp(address app)',
]);
const request = {
  kind: 'app',
  chainId: 705632405,
  wallet,
  typedData: {
    domain: {
      name: 'Will Plan on 1Do',
      version: '1',
      chainId: 705632405,
      verifyingContract: wallet,
    },
    primaryType: 'WillPlan',
    types: {
      WillPlan: [
        { name: 'expiresAt', type: 'uint256' },
        { name: 'timeUnlock', type: 'uint256' },
        { name: 'executorFeeBps', type: 'uint256' },
        { name: 'triggerMode', type: 'uint8' },
        { name: 'willVersion', type: 'uint256' },
        { name: 'beneficiaries', type: 'Beneficiary[]' },
      ],
      Beneficiary: [
        { name: 'addr', type: 'address' },
        { name: 'weight', type: 'uint256' },
      ],
    },
    message: {
      expiresAt: '4102444800',
      timeUnlock: '0',
      executorFeeBps: '0',
      triggerMode: '0',
      willVersion: '1',
      beneficiaries: [{ addr: wallet, weight: '1' }],
    },
  },
};
let ordinaryMaker: string | undefined;

function setup() {
  let resolve!: (value: unknown) => void;
  const provider = {
    request: jest.fn(
      async ({ method, params }: { method: string; params?: unknown[] }) => {
        if (method === 'eth_getCode') {
          return '0x1234';
        }
        const query = decodeFunctionData({
          abi: queryAbi,
          data: (params?.[0] as { data: Hex }).data,
        });
        if (query.functionName === 'executeRuntimeApp') {
          return encodeFunctionResult({
            abi: queryAbi,
            functionName: 'executeRuntimeApp',
            result: encodeAbiParameters(
              [{ type: 'uint256' }, { type: 'bool' }],
              [0n, false],
            ),
          });
        }
        if (query.functionName === 'executeWithSigNonce') {
          return encodeFunctionResult({
            abi: queryAbi,
            functionName: 'executeWithSigNonce',
            result: 0n,
          });
        }
        if (
          query.functionName === 'enableApp' ||
          query.functionName === 'disableApp'
        ) {
          throw new Error('Unauthorized');
        }
        if (query.functionName === 'isAppEnabled') {
          return encodeFunctionResult({
            abi: queryAbi,
            functionName: 'isAppEnabled',
            result: false,
          });
        }
        if (query.functionName === 'executeWithSig') {
          return encodeFunctionResult({
            abi: queryAbi,
            functionName: 'executeWithSig',
            result: '0x',
          });
        }
        return encodeAbiParameters(
          [{ type: 'bytes4' }],
          [
            query.functionName === 'verify'
              ? toFunctionSelector('verify(bytes,bytes32,bytes)')
              : '0x1626ba7e',
          ],
        );
      },
    ),
  };
  const deps = {
    bindSessionKey: jest.fn(async () => undefined),
    sessionApp: { address: wallet, codeHash: keccak256('0x1234') },
    provider: () => provider,
    networkId: jest.fn(() => 'hegota'),
    deployment: jest.fn((address?: string) =>
      address === ordinaryMaker
        ? undefined
        : {
            codeHash: keccak256('0x1234'),
            verifier: wallet,
            verifierCodeHash: keccak256('0x1234'),
          },
    ),
    permittedAccounts: jest.fn(async () => [wallet]),
    isUnlocked: jest.fn(() => true),
    verifyPassword: jest.fn(async () => undefined),
    keys: jest.fn(async () => [
      { id: 'owner', purpose: 'account', publicKey: key, boundAddress: wallet },
      {
        id: 'session',
        purpose: 'session',
        publicKey: sessionPublicKey,
        boundAddress: wallet,
      },
    ]),
    createSessionKey: jest.fn(async () => ({
      id: 'session',
      purpose: 'session',
      publicKey: `0x${'34'.repeat(40)}`,
    })),
    sign: jest.fn(async () => ({ signature: new Uint8Array(6772).fill(17) })),
    requestApproval: jest.fn(
      (_input: unknown) =>
        new Promise((r) => {
          resolve = r;
        }),
    ),
    isPending: jest.fn(() => true),
    accept: jest.fn(async (_id: string, value: unknown) => resolve(value)),
    id: () => 'approval',
  };
  return {
    service: new PostQuantumAppRequests(deps),
    deps,
    resolve: (value: unknown) => resolve(value),
  };
}
async function opened(deps: ReturnType<typeof setup>['deps']) {
  for (let i = 0; i < 100 && !deps.requestApproval.mock.calls.length; i++) {
    await Promise.resolve();
  }
  expect(deps.requestApproval).toHaveBeenCalledTimes(1);
}
beforeEach(() => {
  jest.spyOn(policyModule, 'readPostQuantumPolicy').mockResolvedValue({
    key,
    keyEpoch: 1n,
    verifier: wallet,
    ecdsaSigner: `0x${'0'.repeat(40)}`,
    acceptsEitherSignature: false,
  } as Awaited<ReturnType<typeof policyModule.readPostQuantumPolicy>>);
});
afterEach(() => {
  ordinaryMaker = undefined;
  jest.restoreAllMocks();
});

it('signs the approved business digest through the bound account key', async () => {
  const { service, deps } = setup();
  const pending = service.request('https://app.example', request);
  await opened(deps);
  await service.approve('approval', 'test-password');
  await expect(pending).resolves.toBe(`0x${'11'.repeat(6772)}`);
  expect(deps.sign).toHaveBeenCalledWith(
    'test-password',
    'owner',
    expect.any(Uint8Array),
    expect.objectContaining({ purpose: 'account', walletAddress: wallet }),
  );
  expect(JSON.stringify(deps.requestApproval.mock.calls)).not.toContain(
    'test-password',
  );
});
it.each(['network', 'cancel', 'locked', 'permission', 'binding', 'epoch'])(
  'rejects %s changes before signing',
  async (change) => {
    const { service, deps, resolve } = setup();
    const pending = service.request('https://app.example', request);
    await opened(deps);
    if (change === 'network') {
      deps.networkId.mockReturnValue('other');
    }
    if (change === 'cancel') {
      deps.isPending.mockReturnValue(false);
    }
    if (change === 'locked') {
      deps.isUnlocked.mockReturnValue(false);
    }
    if (change === 'permission') {
      deps.permittedAccounts.mockResolvedValue([]);
    }
    if (change === 'binding') {
      deps.keys.mockResolvedValue([]);
    }
    if (change === 'epoch') {
      jest.mocked(policyModule.readPostQuantumPolicy).mockResolvedValue({
        key,
        keyEpoch: 2n,
        acceptsEitherSignature: false,
        verifier: wallet,
        ecdsaSigner: `0x${'0'.repeat(40)}`,
      } as Awaited<ReturnType<typeof policyModule.readPostQuantumPolicy>>);
    }
    await expect(
      service.approve('approval', 'test-password'),
    ).rejects.toThrow();
    expect(deps.sign).not.toHaveBeenCalled();
    resolve('cancelled');
    await expect(pending).rejects.toThrow();
  },
);
it('rejects approval acceptance without signing and leaves the request input immutable', async () => {
  const { service, deps, resolve } = setup();
  const input = JSON.parse(JSON.stringify(request));
  const pending = service.request('https://app.example', input);
  await opened(deps);
  input.typedData.message.executorFeeBps = '100';
  expect(deps.requestApproval.mock.calls[0][0]).toMatchObject({
    requestData: { typedData: { message: { executorFeeBps: '0' } } },
  });
  resolve(`0x${'11'.repeat(6772)}`);
  await expect(pending).rejects.toThrow('invalid_app_approval_result');
});

it('creates a wallet session key only after confirmation and signs the owner grant', async () => {
  const { service, deps } = setup();
  const pending = service.request('https://app.example', {
    kind: 'create-session',
    chainId: 705632405,
    wallet,
    terms: {
      payee: wallet,
      token: wallet,
      spendLimit: '100',
      sessionExpiresAt: '4102444800',
    },
  });
  await opened(deps);
  expect(deps.createSessionKey).not.toHaveBeenCalled();
  await service.approve('approval', 'test-password');
  const result = (await pending) as {
    grant: { sessionKey: string; salt: string };
    keyId: string;
    publicKey: Hex;
    nonce: Hex;
    selfSig: string;
  };
  expect(result.keyId).toBe('session');
  expect(result.grant).toMatchObject(
    policyModule.postQuantumSessionKey(result.publicKey, result.nonce),
  );
  expect(result.selfSig).toHaveLength(2 + 6772 * 2);
  expect(deps.sign).toHaveBeenCalledWith(
    'test-password',
    'owner',
    expect.any(Uint8Array),
    expect.objectContaining({ purpose: 'account' }),
  );
});
it('signs settlement using the separate session key and returns its complete envelope', async () => {
  const { service, deps } = setup();
  const nonce = `0x${'56'.repeat(32)}` as Hex;
  const grant = {
    ...policyModule.postQuantumSessionKey(sessionPublicKey, nonce),
    payee: wallet,
    token: wallet,
    spendLimit: '100',
    sessionExpiresAt: '4102444800',
  };
  const typed = policyModule.buildPostQuantumSessionGrantTypedData(
    wallet,
    705632405,
    { ...grant, spendLimit: 100n, sessionExpiresAt: 4102444800n },
  );
  const binding = {
    wallet,
    nonce,
    keyEpoch: '1',
    selfSig: `0x${'11'.repeat(6772)}` as Hex,
    grant,
    sessionId: hashStruct({
      types: typed.types,
      primaryType: typed.primaryType,
      data: typed.message,
    }),
  };
  const storedKeys = await deps.keys();
  deps.keys.mockResolvedValue(
    storedKeys.map((item) =>
      item.id === 'session' ? { ...item, sessionBinding: binding } : item,
    ),
  );
  const pending = service.request('https://app.example', {
    kind: 'sign-session',
    chainId: 705632405,
    wallet,
    grant,
    selfSig: `0x${'11'.repeat(6772)}`,
    keyId: 'session',
    publicKey: sessionPublicKey,
    nonce,
    newTotalPaid: '5',
  });
  await opened(deps);
  await service.approve('approval', 'test-password');
  expect(await pending).toHaveLength(2 + 6844 * 2);
  expect(deps.sign).toHaveBeenCalledWith(
    'test-password',
    'session',
    expect.any(Uint8Array),
    expect.objectContaining({ purpose: 'session' }),
  );
});
it('builds revocation as a signed self call', async () => {
  const { service, deps } = setup();
  const pending = service.request('https://app.example', {
    kind: 'revoke-session',
    chainId: 705632405,
    wallet,
    sessionId: `0x${'12'.repeat(32)}`,
    deadline: '4102444800',
  });
  await opened(deps);
  await service.approve('approval', 'test-password');
  expect(await pending).toMatchObject({
    to: wallet,
    data: expect.stringMatching(/^0x[0-9a-f]+$/u),
  });
  expect(deps.sign).toHaveBeenCalledWith(
    'test-password',
    'owner',
    expect.any(Uint8Array),
    expect.objectContaining({ purpose: 'account' }),
  );
});

it.each([true, false])(
  'builds an authenticated application toggle with enabled=%s',
  async (enabled) => {
    const { service, deps } = setup();
    const pending = service.request('https://app.example', {
      kind: 'set-app-enabled',
      chainId: 705632405,
      wallet,
      app: wallet,
      enabled,
      deadline: '4102444800',
    });
    await opened(deps);
    expect(deps.sign).not.toHaveBeenCalled();
    await service.approve('approval', 'test-password');
    const result = (await pending) as { to: Hex; data: Hex };
    const execution = decodeFunctionData({
      abi: parseAbi([
        'function executeWithSig((address target,uint256 value,bytes data) call,uint256 deadline,bytes signature) payable returns(bytes)',
      ]),
      data: result.data,
    });
    expect(result.to).toBe(wallet);
    expect(execution.args[0].target).toBe(wallet);
    expect(execution.args[0].value).toBe(0n);
    expect(deps.provider().request).toHaveBeenCalledWith({
      method: 'eth_call',
      params: [result, 'latest'],
    });
    expect(
      decodeFunctionData({ abi: queryAbi, data: execution.args[0].data }),
    ).toMatchObject({
      functionName: enabled ? 'enableApp' : 'disableApp',
      args: [wallet],
    });
  },
);

it('rejects a signed management call when the complete simulation reverts', async () => {
  const { service, deps, resolve } = setup();
  const send = deps.provider().request.getMockImplementation();
  if (!send) {
    throw new Error('Missing test provider');
  }
  deps.provider().request.mockImplementation(async (input) => {
    if (
      input.method === 'eth_call' &&
      decodeFunctionData({
        abi: queryAbi,
        data: (input.params?.[0] as { data: Hex }).data,
      }).functionName === 'executeWithSig'
    ) {
      throw new Error('execution reverted');
    }
    return send(input);
  });
  const pending = service.request('https://app.example', {
    kind: 'set-app-enabled',
    chainId: 705632405,
    wallet,
    app: wallet,
    enabled: true,
    deadline: '4102444800',
  });
  await opened(deps);
  await expect(service.approve('approval', 'test-password')).rejects.toThrow(
    'execution reverted',
  );
  expect(deps.accept).not.toHaveBeenCalled();
  resolve('cancelled');
  await expect(pending).rejects.toThrow('invalid_app_approval_result');
});

it('rejects unregistered application toggles before approval', async () => {
  const { service, deps } = setup();
  await expect(
    service.request('https://app.example', {
      kind: 'set-app-enabled',
      chainId: 705632405,
      wallet,
      app: '0x2222222222222222222222222222222222222222',
      enabled: true,
      deadline: '4102444800',
    }),
  ).rejects.toThrow('unsupported_app_deployment');
  expect(deps.requestApproval).not.toHaveBeenCalled();
  expect(deps.sign).not.toHaveBeenCalled();
});

function managedSetup(enabled = true) {
  const result = setup();
  const app = PQ_MANAGED_APPS[2];
  jest.replaceProperty(
    app,
    'codeHash',
    keccak256('0x1234') as typeof app.codeHash,
  );
  const send = result.deps.provider().request.getMockImplementation();
  if (!send) {
    throw new Error('Missing test provider');
  }
  result.deps.provider().request.mockImplementation(async (input) => {
    if (input.method === 'eth_call') {
      const call = decodeFunctionData({
        abi: queryAbi,
        data: (input.params?.[0] as { data: Hex }).data,
      });
      if (call.functionName === 'isAppEnabled') {
        return encodeFunctionResult({
          abi: queryAbi,
          functionName: 'isAppEnabled',
          result: enabled,
        });
      }
    }
    return send(input);
  });
  return {
    ...result,
    request: {
      kind: 'manage-app',
      chainId: 705632405,
      wallet,
      app: app.address,
      data: encodeFunctionData({ abi: app.abi, functionName: 'resetWill' }),
      deadline: '4102444800',
    },
  };
}

it.each(['pq', 'ordinary', 'foreign', 'wrong-code'])(
  'checks the %s maker before sending the exact native payment',
  async (kind) => {
    const { service, deps } = managedSetup();
    const app = PQ_BUYER_APPS[0];
    jest.replaceProperty(
      app,
      'codeHash',
      keccak256('0x1234') as typeof app.codeHash,
    );
    const maker = '0x2222222222222222222222222222222222222222';
    if (kind !== 'pq') {
      ordinaryMaker = maker;
      const implementation = HEGOTA_RUNTIME.accountImplementation;
      if (kind !== 'wrong-code') {
        jest.replaceProperty(
          implementation,
          'codeHash',
          keccak256('0x1234') as typeof implementation.codeHash,
        );
      }
      const send = deps.provider().request.getMockImplementation();
      if (!send) {
        throw new Error('Missing test provider');
      }
      deps
        .provider()
        .request.mockImplementation(async (input) =>
          input.method === 'eth_getCode' && input.params?.[0] === maker
            ? (`0xef0100${(kind === 'foreign' ? wallet : implementation.address).slice(2)}` as Hex)
            : send(input),
        );
    }
    const data = encodeFunctionData({
      abi: app.abi,
      functionName: 'fillSignedTokenForNativeOrderAsBuyer',
      args: [
        {
          erc20: wallet,
          tokenAmount: 2n,
          nativeAmount: 7n,
          expiry: 4102444800n,
          nonce: 1n,
        },
        '0x11',
      ],
    });
    const input = {
      kind: 'buyer-execution',
      chainId: 705632405,
      wallet,
      target: maker,
      app: app.address,
      data,
      pullKind: 'native',
      asset: '0x0000000000000000000000000000000000000000',
      amountOrTokenId: '7',
      deadline: '4102444800',
    };
    if (kind === 'foreign' || kind === 'wrong-code') {
      await expect(
        service.request('https://app.example', input),
      ).rejects.toThrow();
      expect(deps.sign).not.toHaveBeenCalled();
      return;
    }
    const pending = service.request('https://app.example', input);
    await opened(deps);
    await service.approve('approval', 'test-password');
    const result = (await pending) as { to: Hex; data: Hex };
    expect(deps.deployment).toHaveBeenCalledWith(maker);
    expect(result.to).toBe(wallet);
    const outer = decodeFunctionData({ abi: queryAbi, data: result.data });
    expect(outer).toMatchObject({
      functionName: 'executeWithSig',
      args: expect.arrayContaining([
        {
          target: maker,
          value: 7n,
          data: encodeFunctionData({
            abi: queryAbi,
            functionName: 'executeRuntimeApp',
            args: [app.address, data],
          }),
        },
      ]),
    });
    expect(deps.sign).toHaveBeenCalledTimes(1);
  },
);

it('wraps an approved Will action in an authenticated runtime self call', async () => {
  const { service, deps, request: managed } = managedSetup();
  const pending = service.request('https://app.example', managed);
  await opened(deps);
  await service.approve('approval', 'test-password');
  const result = (await pending) as { to: Hex; data: Hex };
  const outer = decodeFunctionData({ abi: queryAbi, data: result.data });
  expect(outer.functionName).toBe('executeWithSig');
  if (outer.functionName !== 'executeWithSig') {
    throw new Error('Wrong self call');
  }
  expect(result.to).toBe(wallet);
  expect(outer.args[0].target).toBe(wallet);
  expect(outer.args[0].value).toBe(0n);
  expect(
    decodeFunctionData({ abi: queryAbi, data: outer.args[0].data }),
  ).toMatchObject({
    functionName: 'executeRuntimeApp',
    args: [managed.app, managed.data],
  });
  expect(deps.sign).toHaveBeenCalledTimes(1);
});

it('rejects a disabled managed application before requesting a signature', async () => {
  const { service, deps, request: managed } = managedSetup(false);
  await expect(service.request('https://app.example', managed)).rejects.toThrow(
    'app_not_enabled',
  );
  expect(deps.requestApproval).not.toHaveBeenCalled();
  expect(deps.sign).not.toHaveBeenCalled();
});

it('rechecks managed application bytecode before consuming a signing request', async () => {
  const { service, deps, resolve, request: managed } = managedSetup();
  const pending = service.request('https://app.example', managed);
  await opened(deps);
  const send = deps.provider().request.getMockImplementation();
  if (!send) {
    throw new Error('Missing test provider');
  }
  deps
    .provider()
    .request.mockImplementation(async (input) =>
      input.method === 'eth_getCode' && input.params?.[0] === managed.app
        ? '0xabcd'
        : send(input),
    );
  await expect(service.approve('approval', 'test-password')).rejects.toThrow();
  expect(deps.sign).not.toHaveBeenCalled();
  expect(deps.accept).not.toHaveBeenCalled();
  resolve('cancelled');
  await expect(pending).rejects.toThrow('invalid_app_approval_result');
});
