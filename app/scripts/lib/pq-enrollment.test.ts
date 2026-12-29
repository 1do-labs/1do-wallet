import localforage from 'localforage';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';

import { accountSummary, discoverAccount } from './pq-enrollment';

jest.mock('localforage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('../../../shared/lib/onedo-runtime/pq-onboarding');

const from = '0x1111111111111111111111111111111111111111';
const provider = { request: jest.fn() };
const publicKey = '0x01';
const origin = 'https://app.1do.io';

describe('post-quantum enrollment', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (verifyWalletAccount as jest.Mock).mockResolvedValue({
      key: publicKey,
      delegation: { ecdsaDisabled: true },
    });
  });

  it('limits discovery to a permitted payer and supported origin', async () => {
    jest.mocked(localforage.getItem).mockResolvedValue({
      address: from,
      publicKey,
    });
    await expect(discoverAccount(origin, provider, from, [])).resolves.toEqual(
      [],
    );
    await expect(
      discoverAccount('https://example.org', provider, from, [from]),
    ).resolves.toEqual([]);
    expect(localforage.getItem).not.toHaveBeenCalled();
    await expect(
      discoverAccount(origin, provider, from, [from]),
    ).resolves.toEqual([from]);
    (verifyWalletAccount as jest.Mock).mockResolvedValue({ key: '0x02' });
    await expect(
      discoverAccount(origin, provider, from, [from]),
    ).resolves.toEqual([]);
  });

  it('retains the permanent authority warning after dapp discovery is disconnected', async () => {
    jest.mocked(localforage.getItem).mockResolvedValue(null);
    const marker = `0xef0101${'33'.repeat(20)}`;
    provider.request.mockImplementation(async ({ method }) => {
      if (method === 'eth_chainId') {
        return '0x2a0f1895';
      }
      if (method === 'eth_getCode') {
        return marker;
      }
      if (method === 'eth_getBalance') {
        return '0x1';
      }
      throw new Error('unexpected_method');
    });
    await expect(accountSummary(provider, from)).resolves.toStrictEqual({
      address: from,
      sharing: false,
      balance: '0.000000000000000001',
      ecdsaDisabled: true,
    });
    expect(verifyWalletAccount).toHaveBeenCalledWith(provider, from);
    await expect(
      discoverAccount(origin, provider, from, [from]),
    ).resolves.toStrictEqual([]);
  });

  it('does not trust an unrecognized permanent delegate for the authority summary', async () => {
    jest.mocked(localforage.getItem).mockResolvedValue(null);
    provider.request.mockImplementation(async ({ method }) =>
      method === 'eth_chainId' ? '0x2a0f1895' : `0xef0101${'33'.repeat(20)}`,
    );
    jest
      .mocked(verifyWalletAccount)
      .mockRejectedValue(new Error('unknown_runtime'));
    await expect(accountSummary(provider, from)).rejects.toThrow(
      'unknown_runtime',
    );
  });
});
