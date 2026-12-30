import localforage from 'localforage';
import { formatEther, getAddress, type Address, type Hex } from 'viem';
import { HEGOTA_CHAIN_ID } from '../../../shared/lib/onedo-runtime/post-quantum';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';

type Provider = Parameters<typeof verifyWalletAccount>[0];
const selectionKey = (from: Address) =>
  `onedo.hegota.${HEGOTA_CHAIN_ID}.pq.active.${getAddress(from)}`;
type Selection = { address: Address; publicKey: string };
export async function selectAccount(
  from: Address,
  selection: Selection | null,
) {
  if (!selection) {
    await localforage.removeItem(selectionKey(from));
    return;
  }
  await localforage.setItem(selectionKey(from), selection);
}

export async function selectedAccount(provider: Provider, from: Address) {
  const saved = await localforage.getItem<Selection>(selectionKey(from));
  if (!saved || saved.address.toLowerCase() !== from.toLowerCase()) {
    return null;
  }
  const policy = await verifyWalletAccount(provider, saved.address);
  if (
    !policy.delegation?.ecdsaDisabled ||
    policy.key.toLowerCase() !== saved.publicKey.toLowerCase()
  ) {
    return null;
  }
  return saved.address;
}

export async function accountSummary(provider: Provider, from: Address) {
  let address = await selectedAccount(provider, from);
  const sharing = Boolean(address);
  if (!address) {
    // Disconnecting dapp discovery cannot restore the original EOA authority.
    const chain = await provider.request({ method: 'eth_chainId', params: [] });
    if (Number(chain) !== HEGOTA_CHAIN_ID) {
      return null;
    }
    const ownCode = await provider.request({
      method: 'eth_getCode',
      params: [from, 'latest'],
    });
    if (
      typeof ownCode !== 'string' ||
      !/^0xef0101[0-9a-f]{40}$/iu.test(ownCode)
    ) {
      return null;
    }
    const policy = await verifyWalletAccount(provider, from);
    if (!policy.delegation?.ecdsaDisabled) {
      return null;
    }
    address = from;
  }
  const balance = await provider.request({
    method: 'eth_getBalance',
    params: [address, 'latest'],
  });
  if (typeof balance !== 'string' || !/^0x[0-9a-f]+$/iu.test(balance)) {
    throw new Error('invalid_balance');
  }
  const code = await provider.request({
    method: 'eth_getCode',
    params: [address, 'latest'],
  });
  return {
    address,
    sharing,
    balance: formatEther(BigInt(balance)),
    ecdsaDisabled: typeof code === 'string' && /^0xef0101/iu.test(code),
  };
}

export async function discoverAccount(
  origin: string,
  provider: Provider,
  from: Address,
  permitted: string[],
) {
  if (
    ![
      'https://app.1do.io',
      'http://localhost:3100',
      'http://127.0.0.1:3100',
    ].includes(origin) ||
    !permitted.some((address) => address.toLowerCase() === from.toLowerCase())
  ) {
    return [];
  }
  const account = await selectedAccount(provider, from);
  return account ? [account] : [];
}
