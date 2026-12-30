import { encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import {
  getEip7702DelegationAddress,
  getOneDo7702Delegate,
  runtimeAuthorizationGas,
} from '../../../shared/lib/eip7702-utils';
import { verifyOneDoRuntimeDeployment } from '../../../shared/lib/onedo-runtime/verify-deployment';
import {
  LEGACY_RUNTIME,
  legacyApps,
  isLegacyRuntime,
  runtimeManifestForChain,
  runtimeAppsByChain,
} from '../../../shared/lib/onedo-runtime/deployment-manifest';
import { HEGOTA_CHAIN_ID } from '../../../shared/lib/onedo-runtime/post-quantum';
import { matchesMigrator } from '../../../shared/lib/onedo-runtime/pq-migration';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';
import { backupStatus } from './post-quantum-vault';
import {
  migrationState,
  migrationStep,
  minimumPqBalance,
} from './pq-migration';

const appView = parseAbi([
  'function isAppEnabled(address app) view returns (bool)',
]);

async function getEnabledApps(
  provider: Parameters<typeof migrationState>[0],
  from: Address,
  chainId: Hex,
  legacy = false,
) {
  const apps = legacy ? legacyApps : runtimeAppsByChain[Number(chainId)];
  if (!apps) {
    return [];
  }
  // Optional shortcuts must never block account status on a slow RPC.
  const enabled: string[] = [];
  const checks = Object.entries(apps).map(async ([id, app]) => {
    const data = encodeFunctionData({
      abi: appView,
      functionName: 'isAppEnabled',
      args: [app],
    });
    const result = await provider.request({
      method: 'eth_call',
      params: [{ to: from, data }, 'latest'],
    });
    if (typeof result === 'string' && /^0x0{63}1$/u.test(result)) {
      enabled.push(id);
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(checks),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 2500);
      }),
    ]);
    return Object.keys(apps).filter((id) => enabled.includes(id));
  } finally {
    clearTimeout(timer);
  }
}

export async function runtimeQuote(
  provider: Parameters<typeof migrationState>[0],
  from: Address,
  chainId: Hex,
  key?: Hex,
  statusOnly = false,
) {
  const chain = await provider.request({ method: 'eth_chainId', params: [] });
  const target = getOneDo7702Delegate(chainId);
  if (!target || Number(chain) !== Number(chainId)) {
    return { state: 'network' };
  }
  const accountCode = provider.request({
    method: 'eth_getCode',
    params: [from, 'latest'],
  });
  const [deployment, code, balance] = await Promise.all([
    accountCode.then((bytes) =>
      verifyOneDoRuntimeDeployment(
        provider,
        isLegacyRuntime(
          chainId,
          getEip7702DelegationAddress(
            typeof bytes === 'string' ? bytes : undefined,
          ),
        )
          ? LEGACY_RUNTIME
          : runtimeManifestForChain(chainId),
      ),
    ),
    accountCode,
    statusOnly
      ? undefined
      : provider.request({
          method: 'eth_getBalance',
          params: [from, 'latest'],
        }),
  ]);
  if (
    Number(chainId) === HEGOTA_CHAIN_ID &&
    deployment.status === 'not_deployed'
  ) {
    return { state: 'unavailable' };
  }
  if (deployment.status !== 'trusted') {
    return { state: deployment.status === 'unavailable' ? 'retry' : 'network' };
  }
  if (typeof code !== 'string') {
    return { state: 'retry' };
  }
  const hegota = Number(chainId) === HEGOTA_CHAIN_ID;
  if (hegota && /^0xef0101[0-9a-f]{40}$/iu.test(code)) {
    const account = await verifyWalletAccount(provider, from);
    if (!account.delegation?.ecdsaDisabled) {
      return { state: 'contract' };
    }
    return statusOnly
      ? {
          state: 'permanent',
          enabledApps: await getEnabledApps(provider, from, chainId),
        }
      : {
          state: 'permanent',
          backup: await backupStatus(from, account.key).catch(
            () => 'unknown' as const,
          ),
        };
  }
  const delegate = getEip7702DelegationAddress(code);
  let state = 'ready';
  const legacy = isLegacyRuntime(chainId, delegate);
  if (legacy || (delegate && delegate.toLowerCase() === target.toLowerCase())) {
    state = 'active';
  } else if (hegota && delegate) {
    const runtime = await provider.request({
      method: 'eth_getCode',
      params: [delegate, 'latest'],
    });
    if (
      typeof runtime !== 'string' ||
      !matchesMigrator(delegate as Address, runtime as Hex)
    ) {
      return { state: 'other' };
    }
    state = 'provisional';
  } else if (code !== '0x') {
    return { state: delegate ? 'other' : 'contract' };
  }
  // The overview only reports verified account state. The setup flow
  // still checks funding and the selected key before offering a transaction.
  if (statusOnly) {
    return state === 'active'
      ? {
          state,
          enabledApps: await getEnabledApps(provider, from, chainId, legacy),
        }
      : { state };
  }
  if (typeof balance !== 'string' || !/^0x[0-9a-f]+$/iu.test(balance)) {
    return { state: 'retry' };
  }
  const [gasPrice, block] = await Promise.all([
    provider.request({ method: 'eth_gasPrice', params: [] }),
    hegota
      ? provider
          .request({
            method: 'eth_getBlockByNumber',
            params: ['latest', false],
          })
          .catch(() => undefined)
      : undefined,
  ]);
  const baseFee = (block as { baseFeePerGas?: string } | undefined)
    ?.baseFeePerGas;
  if (
    typeof gasPrice !== 'string' ||
    !/^0x[0-9a-f]+$/iu.test(gasPrice) ||
    BigInt(gasPrice) === 0n
  ) {
    return { state: 'retry' };
  }
  const gas = BigInt(runtimeAuthorizationGas(chainId, target) ?? 46000);
  const insufficient =
    BigInt(balance) < gas * BigInt(gasPrice) || BigInt(balance) === 0n;
  const pqBudget =
    hegota &&
    typeof baseFee === 'string' &&
    /^0x[0-9a-f]{1,64}$/iu.test(baseFee) &&
    BigInt(gasPrice) > BigInt(baseFee)
      ? {
          pqInsufficient:
            BigInt(balance) <
            minimumPqBalance(
              state === 'ready',
              BigInt(gasPrice) + BigInt(baseFee),
            ),
        }
      : { pqFeeUnavailable: hegota };
  if (state === 'ready' && !(key && hegota)) {
    return { state: insufficient ? 'fund' : 'ready', ...pqBudget };
  }
  if (key && hegota) {
    try {
      const step = migrationStep(await migrationState(provider, from, key));
      if (step === 'complete') {
        return { state: 'retry' };
      }
      if (pqBudget.pqFeeUnavailable) {
        return { state: 'retry', pqFeeUnavailable: true };
      }
      return {
        state,
        insufficient: insufficient || pqBudget.pqInsufficient,
        step,
      };
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'post_quantum_ordinary_7702_required'
      ) {
        return { state: 'key' };
      }
      throw error;
    }
  }
  return { state, insufficient, ...pqBudget };
}
