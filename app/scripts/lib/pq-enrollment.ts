import localforage from 'localforage';
import { formatEther, getAddress, type Address, type Hex } from 'viem';
import { HEGOTA_CHAIN_ID } from '../../../shared/lib/onedo-runtime/post-quantum';
import {
  prepareDeployment,
  verifyWalletAccount,
} from '../../../shared/lib/onedo-runtime/pq-onboarding';
import {
  commitAccountBinding,
  stageAccountBinding,
  listPostQuantumKeys,
} from './post-quantum-vault';

type Provider = Parameters<typeof prepareDeployment>[0];
const selectionKey = (from: Address) =>
  `onedo.hegota.pq.active.${getAddress(from)}`;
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
  if (!saved) {
    return null;
  }
  const policy = await verifyWalletAccount(provider, saved.address);
  if (policy.key.toLowerCase() !== saved.publicKey.toLowerCase()) {
    return null;
  }
  return saved.address;
}

export async function accountSummary(provider: Provider, from: Address) {
  let address = await selectedAccount(provider, from);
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
    await verifyWalletAccount(provider, from);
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

type Plan = Awaited<ReturnType<typeof prepareDeployment>>;
type Enrollment = {
  from: Address;
  provider: Provider;
  active: () => boolean;
  submit: (
    transaction: NonNullable<Plan['transaction']> & {
      gas: Hex;
      maxFeePerGas: Hex;
      maxPriorityFeePerGas: Hex;
    },
  ) => Promise<{ id: string }>;
  status: (id: string) => { hash?: string; status?: string } | undefined;
};

async function finishBinding(
  context: Enrollment,
  account: Address,
  staged: Awaited<ReturnType<typeof stageAccountBinding>>,
) {
  const { provider, from, active } = context;
  const policy = await verifyWalletAccount(provider, account);
  if (
    !active() ||
    policy.key.toLowerCase() !== staged.publicKey.toLowerCase()
  ) {
    throw new Error('post_quantum_key_mismatch');
  }
  await commitAccountBinding(staged);
  await selectAccount(from, { address: account, publicKey: staged.publicKey });
}

// Restart, lock, network change or a concurrent vault update leaves the original
// encrypted vault intact. Retrying with the same key recovers an existing deployment.
async function watchReceipt(
  context: Enrollment,
  id: string,
  account: Address,
  staged: Awaited<ReturnType<typeof stageAccountBinding>>,
) {
  for (let attempt = 0; attempt < 100; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2400));
    if (!context.active()) {
      return;
    }
    const tx = context.status(id);
    if (tx?.status && ['failed', 'dropped', 'rejected'].includes(tx.status)) {
      return;
    }
    if (!tx?.hash) {
      continue;
    }
    const receipt = (await context.provider.request({
      method: 'eth_getTransactionReceipt',
      params: [tx.hash],
    })) as { status: string } | null;
    if (!receipt) {
      continue;
    }
    if (receipt.status === '0x1') {
      await finishBinding(context, account, staged);
    }
    return;
  }
}

export async function enroll(
  context: Enrollment,
  password: string,
  keyId: string,
  backup: string,
) {
  const key = (await listPostQuantumKeys(password)).find(
    (item) => item.id === keyId && item.purpose === 'account',
  );
  if (!key || !context.active()) {
    throw new Error('post_quantum_invalid_account');
  }
  const { account, transaction } = await prepareDeployment(
    context.provider,
    context.from,
    key.publicKey as Hex,
  );
  const staged = await stageAccountBinding(password, keyId, account, backup);
  if (!transaction) {
    await finishBinding(context, account, staged);
    return { account };
  }
  const estimate = await context.provider.request({
    method: 'eth_estimateGas',
    params: [transaction],
  });
  if (typeof estimate !== 'string' || !/^0x[0-9a-f]+$/iu.test(estimate)) {
    throw new Error('invalid_gas_estimate');
  }
  const gas = (BigInt(estimate) * 115n + 99n) / 100n;
  if (!context.active() || gas <= 0n || gas > 25000000n) {
    throw new Error('post_quantum_gas_limit');
  }
  // Hegota Devnet-0 only. At most 0.0125 test ETH before any user fee edits.
  const { id } = await context.submit({
    ...transaction,
    gas: `0x${gas.toString(16)}` as Hex,
    maxFeePerGas: '0x1dcd6500',
    maxPriorityFeePerGas: '0x2faf080',
  });
  watchReceipt(context, id, account, staged).catch(() => undefined);
  return { id, account };
}
