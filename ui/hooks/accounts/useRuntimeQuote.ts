import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { getSelectedNetworkClientId } from '../../../shared/lib/selectors/networks';
import { getRuntimeQuote } from '../../store/actions';

export function useRuntimeQuote(
  address: string,
  chain: string,
  key?: string,
  {
    enabled = true,
    statusOnly = false,
    revision,
  }: {
    enabled?: boolean;
    statusOnly?: boolean;
    revision?: string;
  } = {},
) {
  const [attempt, retry] = useState(0);
  const client = useSelector(getSelectedNetworkClientId);
  const identity = JSON.stringify([
    address,
    chain,
    client,
    key,
    attempt,
    statusOnly,
    revision,
  ]);
  const [result, setResult] = useState<{
    identity: string;
    quote: Awaited<ReturnType<typeof getRuntimeQuote>>;
  }>();
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let stale = false;
    let lastCheck = 0;
    let checking = false;
    let timeout: number;
    async function check() {
      if (checking || stale || (lastCheck && Date.now() - lastCheck < 15000)) {
        return;
      }
      lastCheck = Date.now();
      checking = true;
      timeout = window.setTimeout(() => {
        stale = true;
        setResult({ identity, quote: { state: 'retry' } });
      }, 20000);
      try {
        const quote = statusOnly
          ? await getRuntimeQuote(address, chain, undefined, true)
          : await getRuntimeQuote(address, chain, key);
        if (!stale) {
          setResult({ identity, quote });
        }
      } catch {
        if (!stale) {
          setResult({ identity, quote: { state: 'retry' } });
        }
      } finally {
        checking = false;
        window.clearTimeout(timeout);
      }
    }
    check();
    if (statusOnly) {
      window.addEventListener('focus', check);
    }
    return () => {
      window.removeEventListener('focus', check);
      window.clearTimeout(timeout);
      stale = true;
    };
  }, [identity, address, chain, key, enabled, statusOnly]);
  return {
    quote: enabled && result?.identity === identity ? result.quote : undefined,
    recheck: () => retry((n) => n + 1),
  };
}
