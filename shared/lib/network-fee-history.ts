// Display data only. Gas suggestions and transaction limits come from the
// transaction controller and must never depend on this optional RPC.
export const FEE_HISTORY_INTERVAL = 30_000;
const HISTORY_TIMEOUT = 5_000;

type FeeProvider = {
  request: (request: { method: string; params: unknown[] }) => Promise<unknown>;
};

export type NetworkFeeHistory = {
  expiresAt: number;
  baseFeeWei?: string;
  medianTipWei?: string;
  blockUsage?: number;
};

// NetworkController keeps a separate provider for each RPC endpoint. Sharing
// in the background also covers a popup and a full-page wallet open together.
const cache = new WeakMap<
  FeeProvider,
  { expiresAt: number; result: Promise<NetworkFeeHistory> }
>();

function quantity(value: unknown) {
  return typeof value === 'string' && /^0x[0-9a-f]{1,64}$/iu.test(value)
    ? BigInt(value).toString()
    : undefined;
}

function parseBlock(value: unknown): Omit<NetworkFeeHistory, 'expiresAt'> {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const { baseFeePerGas, reward, gasUsedRatio } = value as Record<
    string,
    unknown
  >;
  // With one block requested, index 1 is a prediction for the next block.
  const baseFeeWei = Array.isArray(baseFeePerGas)
    ? quantity(baseFeePerGas[0])
    : undefined;
  const usage = Array.isArray(gasUsedRatio) ? gasUsedRatio[0] : undefined;
  const blockUsage =
    typeof usage === 'number' && usage >= 0 && usage <= 1 ? usage : undefined;
  const medianTipWei =
    blockUsage !== 0 && Array.isArray(reward) && Array.isArray(reward[0])
      ? quantity(reward[0][0])
      : undefined;
  return { baseFeeWei, medianTipWei, blockUsage };
}

async function readBlock(
  provider: FeeProvider,
  expiresAt: number,
): Promise<NetworkFeeHistory> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      provider.request({
        method: 'eth_feeHistory',
        params: ['0x1', 'latest', [50]],
      }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), HISTORY_TIMEOUT);
      }),
    ]);
    return { ...parseBlock(response), expiresAt };
  } catch {
    // Cache failures too, so reopening the modal cannot cause a retry storm.
    return { expiresAt };
  } finally {
    clearTimeout(timer);
  }
}

export function getNetworkFeeHistory(
  provider: FeeProvider,
): Promise<NetworkFeeHistory> {
  const now = Date.now();
  const cached = cache.get(provider);
  if (cached && now < cached.expiresAt) {
    return cached.result;
  }
  const expiresAt = now + FEE_HISTORY_INTERVAL;
  const result = readBlock(provider, expiresAt);
  cache.set(provider, { expiresAt, result });
  return result;
}
