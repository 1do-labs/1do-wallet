import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { getSelectedNetworkClientId } from '../../../shared/lib/selectors/networks';
import { getRuntimeQuote } from '../../store/actions';

export function useRuntimeQuote(
  address: string,
  chain: string,
  key?: string,
  enabled = true,
) {
  const [attempt, retry] = useState(0);
  const client = useSelector(getSelectedNetworkClientId);
  const identity = JSON.stringify([address, chain, client, key, attempt]);
  const [result, setResult] = useState<{
    identity: string;
    quote: Awaited<ReturnType<typeof getRuntimeQuote>>;
  }>();
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let stale = false;
    const timeout = window.setTimeout(() => {
      stale = true;
      setResult({ identity, quote: { state: 'retry' } });
    }, 20000);
    async function check() {
      try {
        const quote = await getRuntimeQuote(address, chain, key);
        if (!stale) {
          setResult({ identity, quote });
        }
      } catch {
        if (!stale) {
          setResult({ identity, quote: { state: 'retry' } });
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }
    check();
    return () => {
      window.clearTimeout(timeout);
      stale = true;
    };
  }, [identity, address, chain, key, enabled]);
  return {
    quote: enabled && result?.identity === identity ? result.quote : undefined,
    recheck: () => retry((n) => n + 1),
  };
}
