import {
  FEE_HISTORY_INTERVAL,
  getNetworkFeeHistory,
} from './network-fee-history';

const block = {
  baseFeePerGas: ['0x7', '0x8'],
  reward: [['0x77359400']],
  gasUsedRatio: [0.02705116],
};

describe('network fee history', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shares a single latest-block request across views and refreshes after 30 seconds', async () => {
    const provider = { request: jest.fn().mockResolvedValue(block) };
    const pending = getNetworkFeeHistory(provider);
    expect(getNetworkFeeHistory(provider)).toBe(pending);
    expect(await pending).toStrictEqual({
      baseFeeWei: '7',
      medianTipWei: '2000000000',
      blockUsage: 0.02705116,
      expiresAt: Date.now() + 30000,
    });
    expect(provider.request).toHaveBeenCalledWith({
      method: 'eth_feeHistory',
      params: ['0x1', 'latest', [50]],
    });
    jest.advanceTimersByTime(29999);
    await getNetworkFeeHistory(provider);
    expect(provider.request).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await getNetworkFeeHistory(provider);
    expect(provider.request).toHaveBeenCalledTimes(2);
  });

  it('isolates providers and handles zero values, missing rewards and empty blocks', async () => {
    const first = { request: jest.fn().mockResolvedValue(block) };
    const second = {
      request: jest.fn().mockResolvedValue({
        baseFeePerGas: ['0x0'],
        gasUsedRatio: [0],
        reward: [['0x0']],
      }),
    };
    const third = {
      request: jest
        .fn()
        .mockResolvedValue({ gasUsedRatio: [0.2], reward: [['0x0']] }),
    };
    expect((await getNetworkFeeHistory(first)).baseFeeWei).toBe('7');
    expect(await getNetworkFeeHistory(second)).toMatchObject({
      baseFeeWei: '0',
      blockUsage: 0,
      medianTipWei: undefined,
    });
    expect(await getNetworkFeeHistory(third)).toMatchObject({
      blockUsage: 0.2,
      medianTipWei: '0',
    });
  });

  it('does not display invalid fields or the next block prediction', async () => {
    const provider = {
      request: jest.fn().mockResolvedValue({
        baseFeePerGas: ['bad', '0x123'],
        reward: [['-2']],
        gasUsedRatio: [1.2],
      }),
    };
    expect(await getNetworkFeeHistory(provider)).toStrictEqual({
      baseFeeWei: undefined,
      medianTipWei: undefined,
      blockUsage: undefined,
      expiresAt: Date.now() + FEE_HISTORY_INTERVAL,
    });
  });

  it('caches unsupported-method errors and allows recovery next interval', async () => {
    const provider = {
      request: jest
        .fn()
        .mockRejectedValueOnce(new Error('unsupported'))
        .mockResolvedValue(block),
    };
    await getNetworkFeeHistory(provider);
    expect(await getNetworkFeeHistory(provider)).toStrictEqual({
      expiresAt: Date.now() + FEE_HISTORY_INTERVAL,
    });
    expect(provider.request).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(FEE_HISTORY_INTERVAL);
    expect((await getNetworkFeeHistory(provider)).baseFeeWei).toBe('7');
  });

  it('times out slow nodes without retrying while the cache is fresh', async () => {
    const provider = { request: jest.fn(() => new Promise(() => undefined)) };
    const pending = getNetworkFeeHistory(provider);
    jest.advanceTimersByTime(5000);
    expect(await pending).toStrictEqual({ expiresAt: Date.now() + 25000 });
    expect(getNetworkFeeHistory(provider)).toBe(pending);
  });
});
