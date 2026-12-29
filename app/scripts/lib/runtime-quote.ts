import { type Address, type Hex } from 'viem';
import {
  getEip7702DelegationAddress,
  getOneDo7702Delegate,
} from '../../../shared/lib/eip7702-utils';
import { verifyOneDoRuntimeDeployment } from '../../../shared/lib/onedo-runtime/verify-deployment';
import { runtimeManifestForChain } from '../../../shared/lib/onedo-runtime/deployment-manifest';
import { HEGOTA_CHAIN_ID } from '../../../shared/lib/onedo-runtime/post-quantum';
import { matchesMigrationTemplate } from '../../../shared/lib/onedo-runtime/pq-migration';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';
import { migrationState, migrationStep } from './pq-migration';

export async function runtimeQuote(
  provider: Parameters<typeof migrationState>[0],
  from: Address,
  chainId: Hex,
  key?: Hex,
) {
  const chain = await provider.request({ method: 'eth_chainId', params: [] });
  if (!getOneDo7702Delegate(chainId) || Number(chain) !== Number(chainId)) {
    return { state: 'network' };
  }
  const [deployment, code, balance] = await Promise.all([
    verifyOneDoRuntimeDeployment(provider, runtimeManifestForChain(chainId)),
    provider.request({ method: 'eth_getCode', params: [from, 'latest'] }),
    provider.request({ method: 'eth_getBalance', params: [from, 'latest'] }),
  ]);
  if (deployment.status !== 'trusted') {
    return { state: deployment.status === 'unavailable' ? 'retry' : 'network' };
  }
  if (
    typeof code !== 'string' ||
    typeof balance !== 'string' ||
    !/^0x[0-9a-f]+$/iu.test(balance)
  ) {
    return { state: 'retry' };
  }
  const hegota = Number(chainId) === HEGOTA_CHAIN_ID;
  if (hegota && /^0xef0101[0-9a-f]{40}$/iu.test(code)) {
    const account = await verifyWalletAccount(provider, from);
    return {
      state: account.delegation?.ecdsaDisabled ? 'permanent' : 'contract',
    };
  }
  const delegate = getEip7702DelegationAddress(code);
  let state = 'ready';
  if (
    delegate &&
    delegate.toLowerCase() === getOneDo7702Delegate(chainId)?.toLowerCase()
  ) {
    state = 'active';
  } else if (hegota && delegate) {
    const runtime = await provider.request({
      method: 'eth_getCode',
      params: [delegate, 'latest'],
    });
    if (
      typeof runtime !== 'string' ||
      !matchesMigrationTemplate(from, delegate as Address, runtime as Hex)
    ) {
      return { state: 'other' };
    }
    state = 'provisional';
  } else if (code !== '0x') {
    return { state: delegate ? 'other' : 'contract' };
  }
  const gasPrice = await provider.request({
    method: 'eth_gasPrice',
    params: [],
  });
  if (typeof gasPrice !== 'string' || !/^0x[0-9a-f]+$/iu.test(gasPrice)) {
    return { state: 'retry' };
  }
  const insufficient =
    BigInt(balance) < 46000n * BigInt(gasPrice) || BigInt(balance) === 0n;
  if (state === 'ready') {
    return { state: insufficient ? 'fund' : 'ready' };
  }
  if (key && hegota) {
    try {
      const step = migrationStep(await migrationState(provider, from, key));
      if (step === 'complete') {
        return { state: 'retry' };
      }
      return { state, insufficient, step };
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
  return { state, insufficient };
}
