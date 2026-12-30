import { it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { encodeAbiParameters, keccak256 } from 'viem';
import * as policyModule from '../../../shared/lib/onedo-runtime/post-quantum';
import * as paymentModule from '../../../shared/lib/onedo-runtime/post-quantum-payment';
import { parsePaymentRequest } from '../../../shared/lib/onedo-runtime/post-quantum-payment-rpc';
import { PostQuantumPaymentRequests } from './post-quantum-payment-requests';

const wallet = '0x1111111111111111111111111111111111111111';
const key = `0x${'12'.repeat(40)}` as const;
const request = {
  chainId: 702633016,
  wallet,
  asset: '0x0000000000000000000000000000000000000000',
  to: '0x2222222222222222222222222222222222222222',
  value: '123',
  nonce: '0',
  deadline: '4102444800',
};
const signature = `0x${'11'.repeat(6772)}`;
function setup(useSession = false) {
  let resolve!: (result: unknown) => void;
  const provider = {
    request: jest.fn(async ({ method }: { method: string }) =>
      method === 'eth_getCode'
        ? '0x1234'
        : encodeAbiParameters([{ type: 'bytes4' }], ['0x1626ba7e']),
    ),
  };
  const deps = {
    provider: () => provider,
    networkId: jest.fn(() => 'hegota'),
    deployment: jest.fn(() => ({
      codeHash: keccak256('0x1234'),
      verifier: wallet as `0x${string}`,
      verifierCodeHash: keccak256('0x1234'),
    })),
    permittedAccounts: jest.fn(async () => [wallet]),
    isUnlocked: jest.fn(() => true),
    ...(useSession ? { signingSession: () => 'session-test-handle' } : {}),
    verifyPassword: jest.fn(async () => undefined),
    keys: jest.fn(async () => [
      { id: 'key', publicKey: key, purpose: 'account', boundAddress: wallet },
    ]),
    sign: jest.fn(async () => ({ signature: new Uint8Array(6772).fill(17) })),
    requestApproval: jest.fn(
      (_request: unknown) =>
        new Promise((r) => {
          resolve = r;
        }),
    ),
    isPending: jest.fn(() => true),
    accept: jest.fn(async (_id: string, result: string) => resolve(result)),
    id: () => 'approval',
  };
  const service = new PostQuantumPaymentRequests(deps);
  return { service, deps, resolve: (result: unknown) => resolve(result) };
}
async function opened(deps: ReturnType<typeof setup>['deps']) {
  for (let i = 0; i < 50 && !deps.requestApproval.mock.calls.length; i++) {
    await Promise.resolve();
  }
  expect(deps.requestApproval).toHaveBeenCalledTimes(1);
}
beforeEach(() => {
  jest.spyOn(policyModule, 'readPostQuantumPolicy').mockResolvedValue({
    key,
    keyEpoch: 1n,
    verifier: wallet,
    ecdsaSigner: '0x0000000000000000000000000000000000000000',
    acceptsEitherSignature: false,
  } as Awaited<ReturnType<typeof policyModule.readPostQuantumPolicy>>);
  jest.spyOn(paymentModule, 'preflightPostQuantumPayment').mockImplementation(
    async () =>
      ({
        authorizationHash: `0x${'ab'.repeat(32)}`,
        signingDigest: `0x${'cd'.repeat(32)}`,
      }) as Awaited<
        ReturnType<typeof paymentModule.preflightPostQuantumPayment>
      >,
  );
});
afterEach(() => {
  jest.restoreAllMocks();
});
it('signs the confirmed structured payment and exposes no password in approval data', async () => {
  const { service, deps } = setup();
  const pending = service.request('https://pay.example', request);
  await opened(deps);
  expect(deps.requestApproval.mock.calls[0][0]).toMatchObject({
    origin: 'https://pay.example',
    requestData: { ...request, keyEpoch: '1', publicKey: key },
  });
  await service.approve('approval', 'test-secret');
  await expect(pending).resolves.toBe(signature);
  expect(JSON.stringify(deps.requestApproval.mock.calls)).not.toContain(
    'test-secret',
  );
  expect(deps.sign).toHaveBeenCalledWith(
    'test-secret',
    'key',
    new Uint8Array(32).fill(205),
    expect.objectContaining({ walletAddress: wallet, expectedPublicKey: key }),
  );
});
it.each([
  'network',
  'cancelled',
  'permission',
  'locked',
  'password',
  'binding',
])('rejects %s changes before signing', async (change) => {
  const { service, deps, resolve } = setup();
  const pending = service.request('https://pay.example', request);
  await opened(deps);
  if (change === 'network') {
    deps.networkId.mockReturnValue('other');
  }
  if (change === 'cancelled') {
    deps.isPending.mockReturnValue(false);
  }
  if (change === 'permission') {
    deps.permittedAccounts.mockResolvedValue([]);
  }
  if (change === 'locked') {
    deps.isUnlocked.mockReturnValue(false);
  }
  if (change === 'password') {
    deps.verifyPassword.mockRejectedValue(new Error('invalid_password'));
  }
  if (change === 'binding') {
    deps.keys.mockResolvedValue([]);
  }
  await expect(service.approve('approval', 'test-secret')).rejects.toThrow();
  expect(deps.sign).not.toHaveBeenCalled();
  resolve('cancelled');
  await expect(pending).rejects.toThrow();
});
it('rejects generic approval acceptance that bypasses wallet signing', async () => {
  const { service, deps, resolve } = setup();
  const pending = service.request('https://pay.example', request);
  await opened(deps);
  resolve(signature);
  await expect(pending).rejects.toThrow('invalid_payment_signature');
  expect(deps.sign).not.toHaveBeenCalled();
});
it('rejects extra fields, unsupported chains, bearer payments and unbounded integers', () => {
  for (const change of [
    { digest: '0x1234' },
    { chainId: 1 },
    { value: '-1' },
    { deadline: '0' },
    { value: (2n ** 256n).toString() },
    { to: '0x0000000000000000000000000000000000000000' },
  ]) {
    expect(() => parsePaymentRequest({ ...request, ...change })).toThrow();
  }
});

it('accepts explicit gift and bearer claim requests while retaining strict payment fields', () => {
  const zero = '0x0000000000000000000000000000000000000000';
  expect(
    parsePaymentRequest({
      ...request,
      purpose: 'gift',
      value: '0',
      asset: request.to,
    }).purpose,
  ).toBe('gift');
  expect(
    parsePaymentRequest({ ...request, purpose: 'redpacket', to: zero }).to,
  ).toBe(zero);
  for (const change of [
    { purpose: 'other' },
    { purpose: 'gift', asset: zero },
    { purpose: 'redpacket', value: '0' },
  ]) {
    expect(() => parsePaymentRequest({ ...request, ...change })).toThrow();
  }
});

it('uses the background session only after explicit payment approval', async () => {
  const { service, deps } = setup(true);
  const pending = service.request('https://pay.example', request);
  await opened(deps);
  expect(deps.sign).not.toHaveBeenCalled();
  await service.approve('approval', '');
  await expect(pending).resolves.toBe(signature);
  expect(deps.verifyPassword).not.toHaveBeenCalled();
  expect(deps.keys).toHaveBeenCalledWith('session-test-handle');
});
