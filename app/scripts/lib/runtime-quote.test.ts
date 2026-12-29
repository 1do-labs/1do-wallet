import { getOneDo7702Delegate } from '../../../shared/lib/eip7702-utils';
import { verifyOneDoRuntimeDeployment } from '../../../shared/lib/onedo-runtime/verify-deployment';
import { runtimeQuote } from './runtime-quote';

jest.mock('../../../shared/lib/onedo-runtime/verify-deployment', () => ({
  verifyOneDoRuntimeDeployment: jest.fn(),
}));
jest.mock('./pq-migration', () => ({
  migrationState: jest.fn(),
  migrationStep: () => 'implementation',
}));
jest.mock('../../../shared/lib/onedo-runtime/pq-onboarding', () => ({
  verifyWalletAccount: jest.fn(async () => ({
    delegation: { ecdsaDisabled: true },
  })),
}));
const from = '0x1111111111111111111111111111111111111111';
const chain = '0x2a0f1895';
const read = (code = '0x', balance = '0xb3b0') => ({
  request: async ({ method }: { method: string }) =>
    new Map([
      ['eth_chainId', chain],
      ['eth_getCode', code],
      ['eth_getBalance', balance],
      ['eth_gasPrice', '0x1'],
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
  expect(await runtimeQuote(read(), from, chain)).toEqual({ state: 'network' });
});
it('checks the minimum balance without exposing estimates', async () => {
  expect((await runtimeQuote(read(), from, chain)).state).toBe('ready');
  expect((await runtimeQuote(read('0x', '0x0'), from, chain)).state).toBe(
    'fund',
  );
  const target = getOneDo7702Delegate(chain)?.slice(2);
  expect(
    await runtimeQuote(read(`0xef0100${target}`), from, chain, '0xab'),
  ).toEqual({ state: 'active', insufficient: false, step: 'implementation' });
  expect(
    (await runtimeQuote(read(`0xef0101${target}`), from, chain)).state,
  ).toBe('permanent');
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
