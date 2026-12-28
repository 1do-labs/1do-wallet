import localforage from 'localforage';
import {
  prepareDeployment,
  verifyWalletAccount,
} from '../../../shared/lib/onedo-runtime/pq-onboarding';
import {
  commitAccountBinding,
  listPostQuantumKeys,
  stageAccountBinding,
} from './post-quantum-vault';
import { accountSummary, discoverAccount, enroll } from './pq-enrollment';

jest.mock('localforage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('../../../shared/lib/onedo-runtime/pq-onboarding');
jest.mock('./post-quantum-vault');

const from = '0x1111111111111111111111111111111111111111';
const account = '0x2222222222222222222222222222222222222222';
const provider = { request: jest.fn() };
const publicKey = '0x01';
const origin = 'https://app.1do.io';

describe('post-quantum enrollment', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (listPostQuantumKeys as jest.Mock).mockResolvedValue([
      { id: 'new', purpose: 'account', publicKey },
    ]);
    (stageAccountBinding as jest.Mock).mockResolvedValue({ publicKey });
    (verifyWalletAccount as jest.Mock).mockResolvedValue({ key: publicKey });
    jest.mocked(prepareDeployment).mockResolvedValue({ account });
  });

  it('limits discovery to a permitted payer and supported origin', async () => {
    jest.mocked(localforage.getItem).mockResolvedValue({
      address: account,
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
    ).resolves.toEqual([account]);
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

  it('recovers a matching deployment without sending a transaction', async () => {
    const submit = jest.fn();
    const result = await enroll(
      { provider, from, active: () => true, submit, status: jest.fn() },
      'password',
      'new',
      'backup',
    );
    expect(result).toEqual({ account });
    expect(submit).not.toHaveBeenCalled();
    expect(commitAccountBinding).toHaveBeenCalledTimes(1);
    expect(localforage.setItem).toHaveBeenCalledWith(
      expect.stringContaining(from),
      { address: account, publicKey },
    );
  });

  it('does not bind after a network or payer switch', async () => {
    const active = jest.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await expect(
      enroll(
        { provider, from, active, submit: jest.fn(), status: jest.fn() },
        'password',
        'new',
        'backup',
      ),
    ).rejects.toThrow('post_quantum_key_mismatch');
    expect(commitAccountBinding).not.toHaveBeenCalled();
    expect(localforage.setItem).not.toHaveBeenCalled();
  });

  it('refuses an estimate exceeding the deployment budget', async () => {
    const submit = jest.fn();
    jest.mocked(prepareDeployment).mockResolvedValue({
      account,
      transaction: { from, to: account, value: '0x0', data: '0x00' },
    });
    provider.request.mockResolvedValue('0x2000000');
    await expect(
      enroll(
        { provider, from, active: () => true, submit, status: jest.fn() },
        'password',
        'new',
        'backup',
      ),
    ).rejects.toThrow('post_quantum_gas_limit');
    expect(submit).not.toHaveBeenCalled();
    expect(commitAccountBinding).not.toHaveBeenCalled();
  });
});
