import {
  LEGACY_RUNTIME,
  legacyApps,
  runtimeAppsByChain,
} from '../../../shared/lib/onedo-runtime/deployment-manifest';
import { getOneDo7702Delegate } from '../../../shared/lib/eip7702-utils';
import { verifyOneDoRuntimeDeployment } from '../../../shared/lib/onedo-runtime/verify-deployment';
import { runtimeQuote } from './runtime-quote';

jest.mock('../../../shared/lib/onedo-runtime/verify-deployment', () => ({
  verifyOneDoRuntimeDeployment: jest.fn(),
}));
jest.mock('./post-quantum-vault', () => ({
  backupStatus: jest.fn(async () => 'unchecked'),
}));
jest.mock('./pq-migration', () => ({
  ...jest.requireActual('./pq-migration'),
  migrationState: jest.fn(),
  migrationStep: () => 'authorize',
}));
jest.mock('../../../shared/lib/onedo-runtime/pq-onboarding', () => ({
  verifyWalletAccount: jest.fn(async () => ({
    delegation: { ecdsaDisabled: true },
  })),
}));
const from = '0x1111111111111111111111111111111111111111';
const chain = '0x29e15438';
const read = (code = '0x', balance = '0x13880') => ({
  request: async ({ method }: { method: string }) =>
    new Map<string, unknown>([
      ['eth_chainId', chain],
      ['eth_getCode', code],
      ['eth_getBalance', balance],
      ['eth_gasPrice', '0x1'],
      ['eth_getBlockByNumber', { baseFeePerGas: '0x0' }],
    ]).get(method),
});
beforeEach(() => {
  jest
    .mocked(verifyOneDoRuntimeDeployment)
    .mockResolvedValue({ status: 'trusted' });
});
it('only quotes the connected chain with verified deployment', async () => {
  expect(await runtimeQuote(read(), from, '0x1')).toEqual({ state: 'network' });
  jest
    .mocked(verifyOneDoRuntimeDeployment)
    .mockResolvedValue({ status: 'not_deployed' });
  expect(await runtimeQuote(read(), from, chain)).toEqual({
    state: 'unavailable',
  });
});
it('checks the minimum balance without exposing estimates', async () => {
  expect((await runtimeQuote(read(), from, chain)).state).toBe('ready');
  expect((await runtimeQuote(read('0x', '0x1387f'), from, chain)).state).toBe(
    'fund',
  );
  expect((await runtimeQuote(read('0x', '0x0'), from, chain)).state).toBe(
    'fund',
  );
  const target = getOneDo7702Delegate(chain)?.slice(2);
  expect(
    await runtimeQuote(
      read(`0xef0100${target}`, '0x50000'),
      from,
      chain,
      '0xab',
    ),
  ).toEqual({ state: 'active', insufficient: false, step: 'authorize' });
  expect(
    (await runtimeQuote(read(`0xef0101${target}`), from, chain)).state,
  ).toBe('permanent');
});
it('separates ordinary gas from the native frame budget before creating a key', async () => {
  expect(await runtimeQuote(read(), from, chain)).toMatchObject({
    state: 'ready',
    pqInsufficient: true,
  });
  expect(await runtimeQuote(read('0x', '0x2dc6c0'), from, chain)).toMatchObject(
    { state: 'ready', pqInsufficient: false },
  );
  expect(await runtimeQuote(read(), from, chain, '0xab')).toMatchObject({
    insufficient: true,
  });
});
it('keeps basic activation available if the PQ base fee cannot be read', async () => {
  const provider = {
    request: async ({ method }: { method: string }) => {
      if (method === 'eth_getBlockByNumber') {
        throw Error('unavailable');
      }
      return read().request({ method });
    },
  };
  expect(await runtimeQuote(provider, from, chain)).toMatchObject({
    state: 'ready',
    pqFeeUnavailable: true,
  });
  expect(await runtimeQuote(provider, from, chain, '0xab')).toMatchObject({
    state: 'retry',
    pqFeeUnavailable: true,
  });
});
it('distinguishes active, foreign and contract accounts', async () => {
  expect(
    (
      await runtimeQuote(
        read(`0xef0100${getOneDo7702Delegate(chain)?.slice(2)}`),
        from,
        chain,
      )
    ).state,
  ).toBe('active');
  expect(
    (await runtimeQuote(read(`0xef0100${from.slice(2)}`), from, chain)).state,
  ).toBe('other');
  expect((await runtimeQuote(read('0xab'), from, chain)).state).toBe(
    'contract',
  );
});

it('reads the overview without requesting balances or fees', async () => {
  const request = jest.fn(read('0x', '0x0').request);
  expect(await runtimeQuote({ request }, from, chain, undefined, true)).toEqual(
    { state: 'ready' },
  );
  expect(request.mock.calls.map(([input]) => input.method)).toEqual([
    'eth_chainId',
    'eth_getCode',
  ]);
});

it.each([
  ['0xef0100', 'active'],
  ['0xef0101', 'permanent'],
])(
  'reads enabled apps for the verified %s account only',
  async (prefix, state) => {
    const code = prefix + getOneDo7702Delegate(chain)?.slice(2);
    const apps = runtimeAppsByChain[Number(chain)];
    const calls: string[] = [];
    const request = async ({
      method,
      params,
    }: {
      method: string;
      params: unknown[];
    }) => {
      if (method !== 'eth_call') {
        return read(code).request({ method });
      }
      const tx = params[0] as { to: string; data: string };
      calls.push(tx.to);
      const logic = `0x${tx.data.slice(-40)}`;
      if (logic === apps?.will.toLowerCase()) {
        throw new Error('unavailable');
      }
      return logic === apps?.sessionpay.toLowerCase()
        ? `0x${'1'.padStart(64, '0')}`
        : `0x${'0'.repeat(64)}`;
    };
    expect(
      await runtimeQuote({ request }, from, chain, undefined, true),
    ).toEqual({ state, enabledApps: ['sessionpay'] });
    expect(calls).toEqual(Array(5).fill(from));
  },
);

it('verifies the original runtime and queries its original app permissions', async () => {
  const addr = LEGACY_RUNTIME.accountImplementation.address;
  const request = jest.fn(
    async ({ method }: { method: string; params?: unknown[] }) => {
      if (method === 'eth_chainId') {
        return '0xaa36a7';
      }
      if (method === 'eth_getCode') {
        return `0xef0100${addr.slice(2)}`;
      }
      if (method === 'eth_call') {
        return `0x${'1'.padStart(64, '0')}`;
      }
      throw Error(method);
    },
  );
  expect(
    await runtimeQuote({ request }, from, '0xaa36a7', undefined, true),
  ).toMatchObject({ state: 'active', enabledApps: Object.keys(legacyApps) });
  expect(verifyOneDoRuntimeDeployment).toHaveBeenCalledWith(
    { request },
    LEGACY_RUNTIME,
  );
  expect(JSON.stringify(request.mock.calls).toLowerCase()).toContain(
    legacyApps.dex.slice(2).toLowerCase(),
  );
});
