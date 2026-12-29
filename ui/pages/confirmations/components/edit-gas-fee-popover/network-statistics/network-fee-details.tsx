import React, { useEffect, useState } from 'react';
import {
  FEE_HISTORY_INTERVAL,
  type NetworkFeeHistory,
} from '../../../../../../shared/lib/network-fee-history';
import { useI18nContext } from '../../../../../hooks/useI18nContext';
import { getNetworkFeeHistory } from '../../../../../store/actions';

function displayPrice(gwei: number) {
  if (!Number.isFinite(gwei) || gwei < 0) {
    return undefined;
  }
  // Small devnet fees such as 7 wei must not round to zero.
  if (gwei > 0 && gwei < 0.001) {
    return `${Math.round(gwei * 1e9)} wei`;
  }
  return `${Number(gwei.toPrecision(4))} Gwei`;
}

const FeeField = ({ label, value }: { label: string; value?: string }) => {
  if (!value) {
    return null;
  }
  return (
    <div className="network-statistics__field">
      <span className="network-statistics__field-data">{value}</span>
      <span className="network-statistics__field-label">{label}</span>
    </div>
  );
};

function useVisibleFeeHistory(networkClientId?: string) {
  const [data, setData] = useState<NetworkFeeHistory>();
  useEffect(() => {
    if (!networkClientId) {
      return undefined;
    }
    let disposed = false;
    let pending = false;
    let timer: number | undefined;
    const refresh = async () => {
      window.clearTimeout(timer);
      if (disposed || pending || document.hidden) {
        return;
      }
      pending = true;
      let block: NetworkFeeHistory;
      try {
        block = await getNetworkFeeHistory(networkClientId);
      } catch {
        block = { expiresAt: Date.now() + FEE_HISTORY_INTERVAL };
      }
      pending = false;
      if (disposed) {
        return;
      }
      setData(block);
      if (!document.hidden) {
        timer = window.setTimeout(
          refresh,
          Math.max(1000, block.expiresAt - Date.now()),
        );
      }
    };
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [networkClientId]);
  return data;
}

export function NetworkFeeDetails({
  networkClientId,
  gasPrice,
}: {
  networkClientId?: string;
  gasPrice?: string;
}) {
  const t = useI18nContext();
  const data = useVisibleFeeHistory(networkClientId);

  const { baseFeeWei, medianTipWei, blockUsage } = data ?? {};
  if (
    baseFeeWei === undefined &&
    medianTipWei === undefined &&
    blockUsage === undefined
  ) {
    return (
      <>
        <FeeField
          label={t('gasPrice')}
          value={gasPrice ? displayPrice(Number(gasPrice)) : undefined}
        />
        <span className="network-statistics__field-data flex-1" role="status">
          {t(!data && networkClientId ? 'loading' : 'gasDetailsUnavailable')}
        </span>
      </>
    );
  }

  return (
    <>
      <FeeField
        label={t('baseFee')}
        value={displayPrice(Number(baseFeeWei) / 1e9)}
      />
      <FeeField
        label={t('gasMedianTip')}
        value={displayPrice(Number(medianTipWei) / 1e9)}
      />
      <FeeField
        label={t('gasBlockUsage')}
        value={
          blockUsage === undefined
            ? undefined
            : `${Number((blockUsage * 100).toFixed(2))}%`
        }
      />
    </>
  );
}
