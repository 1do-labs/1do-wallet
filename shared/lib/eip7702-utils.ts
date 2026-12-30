import {
  TransactionEnvelopeType,
  TransactionType,
  TransactionParams,
  TransactionMeta,
} from '@metamask/transaction-controller';
import { Hex } from '@metamask/utils';

import {
  isLegacyRuntime,
  runtimeManifestForChain,
} from './onedo-runtime/deployment-manifest';

export const EIP_7702_REVOKE_ADDRESS =
  '0x0000000000000000000000000000000000000000';

export const ONE_DO_7702_DELEGATE =
  '0x7CCF368690d64Ffea66487e8A9619E4770cdbd86' as Hex;

export const getOneDoPostQuantum7702Delegate = (chainId?: string) =>
  chainId && /^0x[0-9a-f]+$/iu.test(chainId)
    ? runtimeManifestForChain(chainId).postQuantumDelegate?.address
    : undefined;

export const getOneDo7702Delegate = (chainId?: string) =>
  chainId && /^0x[0-9a-f]+$/iu.test(chainId)
    ? runtimeManifestForChain(chainId).accountImplementation.address
    : undefined;

export const isOneDo7702SupportedChain = (chainId?: string) =>
  Boolean(getOneDo7702Delegate(chainId));

export const EIP_7702_DELEGATION_PREFIX = '0xef0100';

// Devnet-1 can price an unsigned authorization like a plain self-transfer.
// Devnet-1 signed activation simulation at block 5281 estimated 58,061 gas.
// Only bound the known single-authorization, empty-data operation. The
// controller still obtains fees from the network and estimates other calls.
export function runtimeAuthorizationGas(
  chainId: string | undefined,
  target: string,
): Hex | undefined {
  const manifest = runtimeManifestForChain(chainId);
  if (
    Number(chainId) !== 702633016 ||
    (target !== EIP_7702_REVOKE_ADDRESS &&
      target.toLowerCase() !==
        manifest.accountImplementation.address.toLowerCase())
  ) {
    return undefined;
  }
  return '0x13880'; // 80,000
}

export function runtimeAuthorizationParams(
  address: Hex,
  target: Hex,
  chainId?: string,
): TransactionParams {
  const gas = runtimeAuthorizationGas(chainId, target);
  return {
    authorizationList: [{ address: target }],
    from: address,
    to: address,
    type: TransactionEnvelopeType.setCode,
    ...(gas ? { gas } : {}),
  };
}

export const isOneDo7702UpgradeAuthorization = (
  authorizationAddress?: string,
  chainId?: string,
) =>
  authorizationAddress?.toLowerCase() ===
  runtimeManifestForChain(chainId).accountImplementation.address.toLowerCase();

export const getEip7702DelegationAddress = (code?: string | null) => {
  if (
    typeof code !== 'string' ||
    !new RegExp(`^${EIP_7702_DELEGATION_PREFIX}[a-fA-F0-9]{40}$`, 'u').test(
      code,
    )
  ) {
    return undefined;
  }

  return `0x${code.slice(EIP_7702_DELEGATION_PREFIX.length)}` as Hex;
};

export const isOneDo7702DelegationCode = (
  code?: string | null,
  chainId?: string,
) =>
  isOneDo7702UpgradeAuthorization(getEip7702DelegationAddress(code), chainId) ||
  isLegacyRuntime(chainId, getEip7702DelegationAddress(code));

export type EIP7702TransactionParams = {
  chainId?: string;
  address: Hex;
  upgradeContractAddress?: Hex;
  networkClientId: string;
};

export type EIP7702TransactionResult = {
  transactionHash: string;
  delegatedTo?: string;
  transactionId?: string;
};

/**
 * Creates an EIP-7702 upgrade transaction.
 *
 * @param params - The transaction parameters
 * @param addTransactionAndWaitForPublish - Function to add transaction and wait for publish
 * @returns Promise with transaction result
 */
export async function createEIP7702UpgradeTransaction(
  params: EIP7702TransactionParams,
  addTransactionAndWaitForPublish: (
    transactionParams: TransactionParams,
    options: {
      networkClientId: string;
      requireApproval?: boolean;
      type?: TransactionType;
    },
  ) => Promise<TransactionMeta>,
): Promise<EIP7702TransactionResult> {
  const { address, upgradeContractAddress, networkClientId } = params;

  if (!upgradeContractAddress) {
    throw new Error('Upgrade contract address is required');
  }

  const transactionParams = runtimeAuthorizationParams(
    address,
    upgradeContractAddress,
    params.chainId,
  );

  const transactionMeta = await addTransactionAndWaitForPublish(
    transactionParams,
    {
      networkClientId,
      requireApproval: true,
      type: TransactionType.batch,
    },
  );

  if (!transactionMeta.hash) {
    throw new Error('Transaction hash is missing from transaction metadata');
  }

  if (!transactionMeta.id) {
    throw new Error('Transaction ID is missing from transaction metadata');
  }

  return {
    transactionHash: transactionMeta.hash,
    delegatedTo: upgradeContractAddress,
    transactionId: transactionMeta.id,
  };
}

/**
 * Creates an EIP-7702 downgrade transaction.
 *
 * @param params - The transaction parameters
 * @param addTransactionAndWaitForPublish - Function to add transaction and wait for publish
 * @returns Promise with transaction result
 */
export async function createEIP7702DowngradeTransaction(
  params: EIP7702TransactionParams,
  addTransactionAndWaitForPublish: (
    transactionParams: TransactionParams,
    options: {
      networkClientId: string;
      requireApproval?: boolean;
      type?: TransactionType;
    },
  ) => Promise<TransactionMeta>,
): Promise<EIP7702TransactionResult> {
  const { address, networkClientId } = params;

  const transactionParams = runtimeAuthorizationParams(
    address,
    EIP_7702_REVOKE_ADDRESS,
    params.chainId,
  );

  const transactionMeta = await addTransactionAndWaitForPublish(
    transactionParams,
    {
      networkClientId,
      requireApproval: true,
      type: TransactionType.revokeDelegation,
    },
  );

  if (!transactionMeta.hash) {
    throw new Error('Transaction hash is missing from transaction metadata');
  }

  if (!transactionMeta.id) {
    throw new Error('Transaction ID is missing from transaction metadata');
  }

  return {
    transactionHash: transactionMeta.hash,
    transactionId: transactionMeta.id,
  };
}

/**
 * Checks if an account is upgraded by checking if it has code.
 *
 * @param address - The account address to check
 * @param networkClientId - The network client ID
 * @param getCode - Function to get account code
 * @returns Promise with boolean indicating if account is upgraded
 */
export async function isAccountUpgraded(
  address: Hex,
  networkClientId: string,
  getCode: (address: Hex, networkClientId: string) => Promise<string | null>,
): Promise<boolean> {
  const code = await getCode(address, networkClientId);
  return Boolean(code && code.length > 2);
}

/**
 * Gets the current EIP-7702 delegation address for an account.
 *
 * @param address - The account address to check
 * @param networkClientId - The network client ID
 * @param getCode - Function to get account code
 * @returns Promise with the delegated address, if the account has EIP-7702 delegation code
 */
export async function getAccountDelegationAddress(
  address: Hex,
  networkClientId: string,
  getCode: (address: Hex, networkClientId: string) => Promise<string | null>,
): Promise<Hex | undefined> {
  const code = await getCode(address, networkClientId);
  return getEip7702DelegationAddress(code);
}
