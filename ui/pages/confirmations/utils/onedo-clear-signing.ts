import { Interface } from '@ethersproject/abi';
import { BigNumber } from '@ethersproject/bignumber';
import { utils as ethersUtils } from 'ethers';
import type { TransactionMeta } from '@metamask/transaction-controller';

import {
  ONE_DO_7702_DELEGATE,
  isOneDo7702UpgradeAuthorization,
} from '../../../../shared/lib/eip7702-utils';
import { isOneDoRuntimeAccessUpdateTransaction } from '../../../../shared/lib/onedo-runtime-access';
import { managementApprovalRows } from '../../../../shared/lib/onedo-runtime/post-quantum-app-rpc';
import {
  isLegacyRuntime,
  runtimeAppsByChain,
} from '../../../../shared/lib/onedo-runtime/deployment-manifest';
import { migrationTemplate } from '../../../../shared/lib/onedo-runtime/pq-migration';
import { HEGOTA_CHAIN_ID } from '../../../../shared/lib/onedo-runtime/post-quantum';
import type { SignatureRequestType } from '../types/confirm';

export { ONE_DO_7702_DELEGATE };

export type OneDoClearSigningRow = {
  label: string;
  value: string;
  valueType?: 'address' | 'nativeAmount' | 'tokenAmount';
  rawValue?: string;
  tokenAddress?: string;
};

export type OneDoClearSigningInfo = {
  title: string;
  subtitle: string;
  descriptorId: string;
  descriptorSha256: string;
  rows: OneDoClearSigningRow[];
  advancedRows?: OneDoClearSigningRow[];
  warning?: string;
};

type OneDoTransactionClearSigningOptions = {
  hasOneDoDelegationContext?: boolean;
  allowAccountRuntimeCalldata?: boolean;
  allowWalletNativeTransferCalldata?: boolean;
};

type TypedDataPayload = {
  domain?: Record<string, unknown>;
  primaryType?: string;
  message?: Record<string, unknown>;
};

type ExecuteWithSigContext = {
  target?: unknown;
  value?: unknown;
  data?: unknown;
};

type ExecuteWithSigTypedDataPayload = TypedDataPayload & {
  clearSigningContext?: {
    call?: ExecuteWithSigContext;
    signedCall?: ExecuteWithSigContext;
  };
};

type RequiredTypedDataField = {
  path: string;
  type?: 'address' | 'array' | 'bytes32';
};

type ClearSigningParseResult = {
  title: string;
  rows: OneDoClearSigningRow[];
  advancedRows?: OneDoClearSigningRow[];
  warning?: string;
};

type TrustedDescriptor = {
  id: string;
  sha256: string;
  source: 'onedo-registry-mirror';
  trust: 'pinned-cache';
};

const RUNTIME_APPS: Record<string, { id: string; name: string }> = {
  '0x3c7618fdab069e8888e5587ca2766497b866afd5': {
    id: 'dex',
    name: 'Dex',
  },
  '0x7942ea25f57409450edffc8019bc996cf70f40df': {
    id: 'nftmarket',
    name: 'NFT Market',
  },
  '0x537848ebfcf09d9947b8863a09a400fed71ba0a2': {
    id: 'flashloan',
    name: 'Flash Loan',
  },
  '0xb07af534da045558d27c2388b1253f85bab146ab': {
    id: 'will',
    name: 'Will',
  },
  '0x982589b354bc749d385836913a599f703dd63ab8': {
    id: 'sessionpay',
    name: 'Session Pay',
  },
  '0x94d92d6d93dfaf325084458763c87e25335906bd': {
    id: 'peerdex',
    name: 'PeerDex',
  },
  '0xcdc3cb85fa46626c5d427042cbd7e6fad0287c3d': {
    id: 'closesky',
    name: 'Closesky',
  },
  '0x8333bccdbcb3ab7739cb29bf3e435503edd0d5a9': {
    id: 'flashman',
    name: 'Flashman',
  },
  '0xc84e1126b558b8b33fd453713dc684ed94db9f39': {
    id: 'cryptowill',
    name: 'CryptoWill',
  },
  '0xad60e9c0ba61eaa9ced65d23e4eb184358a6511c': {
    id: 'blinkpay',
    name: 'Blink Pay',
  },
};

const ACCOUNT_RUNTIME_INTERFACE = new Interface([
  'function enableApp(address app)',
  'function disableApp(address app)',
  'function executeBatch(tuple(address target,uint256 value,bytes data)[] calls)',
  'function executeRuntimeApp(address app, bytes data)',
  'function executeWithTokenPull(address target, bytes data, address asset, uint256 maxAmount)',
  'function executeWithNftPull(address target, bytes data, address asset, uint256 tokenId)',
  'function executeWithSig(tuple(address target,uint256 value,bytes data) call, uint256 deadline, bytes signature)',
]);

const WALLET_NATIVE_TRANSFER_INTERFACE = new Interface([
  'function tokenTransferWithSig(address asset, address to, uint256 value, uint256 deadline, bytes signature)',
  'function nftTransferWithSig(address asset, address to, uint256 tokenId, uint256 deadline, bytes signature)',
]);

const DEX_INTERFACE = new Interface([
  'function fillSignedTokenForTokenOrderAsBuyer(tuple(address tokenIn,address tokenOut,uint256 amountIn,uint256 amountOut,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function fillSignedNativeForTokenOrderAsBuyer(tuple(address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function fillSignedTokenForNativeOrderAsBuyer(tuple(address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function cancelSignedTokenForTokenOrder(tuple(address tokenIn,address tokenOut,uint256 amountIn,uint256 amountOut,uint256 expiry,uint256 nonce) order)',
  'function cancelSignedNativeForTokenOrder(tuple(address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order)',
  'function cancelSignedTokenForNativeOrder(tuple(address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order)',
]);

const NFTMARKET_INTERFACE = new Interface([
  'function fillSignedNftForTokenOrderAsBuyer(tuple(address nft,uint256 tokenId,address erc20,uint256 tokenAmount,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function fillSignedTokenForNftOrderAsBuyer(tuple(address nft,uint256 tokenId,address erc20,uint256 tokenAmount,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function fillSignedNftForNativeOrderAsBuyer(tuple(address nft,uint256 tokenId,uint256 nativeAmount,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function fillSignedNativeForNftOrderAsBuyer(tuple(address nft,uint256 tokenId,uint256 nativeAmount,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function fillSignedNftForNftOrderAsBuyer(tuple(address giveNft,uint256 giveTokenId,address wantNft,uint256 wantTokenId,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function cancelSignedNftForTokenOrder(tuple(address nft,uint256 tokenId,address erc20,uint256 tokenAmount,uint256 expiry,uint256 nonce) order)',
  'function cancelSignedTokenForNftOrder(tuple(address nft,uint256 tokenId,address erc20,uint256 tokenAmount,uint256 expiry,uint256 nonce) order)',
  'function cancelSignedNftForNativeOrder(tuple(address nft,uint256 tokenId,uint256 nativeAmount,uint256 expiry,uint256 nonce) order)',
  'function cancelSignedNativeForNftOrder(tuple(address nft,uint256 tokenId,uint256 nativeAmount,uint256 expiry,uint256 nonce) order)',
  'function cancelSignedNftForNftOrder(tuple(address giveNft,uint256 giveTokenId,address wantNft,uint256 wantTokenId,uint256 expiry,uint256 nonce) order)',
]);

const SESSIONPAY_INTERFACE = new Interface([
  'function settle(tuple(address sessionKey,address payee,address token,uint256 spendLimit,uint256 sessionExpiresAt,bytes32 salt) grant, tuple(bytes32 sessionId,uint256 newTotalPaid) authorization, bytes selfSig, bytes sessionSig)',
  'function revokeSession(bytes32 sessionId)',
]);

const WILL_INTERFACE = new Interface([
  'function configureInactivity(uint256 inactiveDelay_, uint256 gracePeriod_)',
  'function ping()',
  'function setPaused(bool paused_)',
  'function resetWill()',
  'function executeWill(tuple(uint256 expiresAt,uint256 timeUnlock,uint256 executorFeeBps,uint8 triggerMode,uint256 willVersion,tuple(address addr,uint256 weight)[] beneficiaries) plan, bytes selfSig, address[] tokens)',
]);

const PEERDEX_INTERFACE = new Interface([
  'function fillSignedOrderAsBuyer(tuple(address tokenIn,address tokenOut,uint256 amountIn,uint256 amountOut,uint256 expiry,uint256 nonce) order, bytes makerSignature)',
  'function cancelSignedOrder(tuple(address tokenIn,address tokenOut,uint256 amountIn,uint256 amountOut,uint256 expiry,uint256 nonce) order)',
]);

const CLOSESKY_INTERFACE = new Interface([
  'function fillSignedOrderAsBuyer(tuple(tuple(address makerWallet,tuple(uint8 assetType,address token,uint256 tokenId,uint256 amount) give,tuple(uint8 assetType,address token,uint256 tokenId,uint256 amount) want,uint256 expiry,uint256 nonce) order) params, bytes makerSignature)',
  'function cancelSignedOrder(tuple(address makerWallet,tuple(uint8 assetType,address token,uint256 tokenId,uint256 amount) give,tuple(uint8 assetType,address token,uint256 tokenId,uint256 amount) want,uint256 expiry,uint256 nonce) order)',
]);

const BLINKPAY_INTERFACE = new Interface([
  'function settle(tuple(address sessionKey,address payee,address token,uint256 spendLimit,uint48 sessionExpiry,bytes32 salt) grant, tuple(bytes32 sessionId,uint256 newCumulative,uint48 intentExpiry) intent, bytes selfSig, bytes sessionSig)',
  'function revokeSession(bytes32 sessionId)',
]);

const CRYPTOWILL_INTERFACE = new Interface([
  'function configureInactivity(uint256 inactiveDelay, uint256 gracePeriod)',
  'function ping()',
  'function resetInactivity()',
  'function setPaused(bool paused)',
  'function claim(tuple(address beneficiary,address token)[] requests)',
  'function claimFor(address beneficiary, address token)',
  'function executeWill(tuple(bytes32 planId,uint256 chainId,uint256 expiresAt,uint256 timeUnlock,uint256 executorFeeBps,bool requiresTrustee,bytes32 docHash,tuple(address token,uint8 mode,uint256 cap,tuple(address addr,uint256 weight)[] dist)[] erc20,tuple(address token,uint256[] tokenIds,address beneficiary)[] nft) plan, address[] wildcardTokens, bytes sigOwner, address trustee, bytes sigTrustee)',
]);

const FLASHMAN_INTERFACE = new Interface([
  'function flashLoan(address receiver, address token, uint256 amount, bytes data)',
]);

export const ONEDO_CLEAR_SIGNING_TRUST_POLICY = {
  version: 'erc7730-v2',
  mode: 'trusted-registry-with-pinned-cache',
  dappSuppliedDescriptors: 'unsupported',
  trustedSource: 'onedo-registry-mirror',
} as const;

export const DESCRIPTORS: Record<string, TrustedDescriptor> = {
  accountRuntime: {
    id: 'account-runtime',
    sha256: 'd52c00f04e416a12a2bfe92b5f3b6a8ca60c8c772f09a64b3c529e5c1d949666',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  sessionpay: {
    id: 'sessionpay',
    sha256: 'de8c1835d45047fbd8f8cb3f45dbcc45496e1dcb81301ed63c6cbc9d07eead2f',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  nftmarket: {
    id: 'nftmarket',
    sha256: '90e52e8ffdb2cc193cc596da06321469d386fb84117af9453961c6420de6090b',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  will: {
    id: 'will',
    sha256: 'e0d71cb87f8cf35586e0805ea5fe3271f39841fc3a41b9c44074ffd914e96685',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  executeWithSig: {
    id: 'execute-with-sig',
    sha256: '2abeba646958ee6fcdc091c2a1e89103c425f20e8bd6f6ad35b7f198d3046470',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  dex: {
    id: 'dex',
    sha256: '03bf18a3ca18367a33d0c79d03810e32336e9abb06415683983f3aea0418717e',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  runtimeMessage: {
    id: 'runtime-message',
    sha256: '11813d4df24580ced56a0f21b91edbaf79f1cab422d1cc6b7b8f810d2f980e2b',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  walletNativeTransfers: {
    id: 'wallet-native-transfers',
    sha256: '3fac1b55c499c9f20eec1d0a51c2c006902216d14e3e0f2866a7eaee9c8bd6f0',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  peerdex: {
    id: 'peerdex',
    sha256: '23ecc8453b3edbe0aa0d89e9650f803af52c249c7dff6e2ddcc881616f356ec7',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  closesky: {
    id: 'closesky',
    sha256: 'ba87096dd0deb02e02336f710e1e5f3f943082b8813d6596bfb5fbe8724eb97e',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  flashman: {
    id: 'flashman',
    sha256: '7f33d9e2318f0b5c127bab0ede4b884d8cd9b3a61843c99cb3e46783e54a894d',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  cryptowill: {
    id: 'cryptowill',
    sha256: 'c8440fb9055835fd64edc8e9f5186131866ef277ea0206d5ad0fdb9c223c3368',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
  blinkpay: {
    id: 'blinkpay',
    sha256: 'e8cd30b418efd2f818defbe671975e5f84512173e7911641415342f18aa67e68',
    source: 'onedo-registry-mirror',
    trust: 'pinned-cache',
  },
} as const;

export const getTrustedOneDoClearSigningDescriptor = (descriptorId: string) =>
  Object.values(DESCRIPTORS).find(
    (descriptor) =>
      descriptor.id === descriptorId &&
      descriptor.source === ONEDO_CLEAR_SIGNING_TRUST_POLICY.trustedSource &&
      descriptor.trust === 'pinned-cache',
  );

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const WALLET_NATIVE_TOKEN_TRANSFER_DOMAIN_NAME = 'ERC8112 Token Transfer';
const WALLET_NATIVE_NFT_TRANSFER_DOMAIN_NAME = 'ERC8114 NFT Transfer';

const withDescriptor = (
  info: Omit<OneDoClearSigningInfo, 'descriptorId' | 'descriptorSha256'>,
  descriptor: TrustedDescriptor,
): OneDoClearSigningInfo => {
  const trustedDescriptor = getTrustedOneDoClearSigningDescriptor(
    descriptor.id,
  );

  if (!trustedDescriptor || trustedDescriptor.sha256 !== descriptor.sha256) {
    throw new Error(`Untrusted ERC-7730 descriptor: ${descriptor.id}`);
  }

  const advancedRows = info.advancedRows?.length
    ? info.advancedRows
    : undefined;

  return {
    ...info,
    descriptorId: trustedDescriptor.id,
    descriptorSha256: trustedDescriptor.sha256,
    advancedRows,
  };
};

const isSameAddress = (addressA?: string, addressB?: string) =>
  addressA?.toLowerCase() === addressB?.toLowerCase();

const isSameHex = (valueA?: unknown, valueB?: unknown) =>
  typeof valueA === 'string' &&
  typeof valueB === 'string' &&
  valueA.toLowerCase() === valueB.toLowerCase();

const isAddress = (value?: unknown): value is string =>
  typeof value === 'string' && /^0x[a-fA-F0-9]{40}$/u.test(value);

const isBytes32 = (value?: unknown): value is string =>
  typeof value === 'string' && /^0x[a-fA-F0-9]{64}$/u.test(value);

const normalizeAddress = (value?: unknown) =>
  isAddress(value) ? value.toLowerCase() : undefined;

const isZeroAddress = (value?: unknown) =>
  isAddress(value) && isSameAddress(value, ZERO_ADDRESS);

const appNameForAddress = (address: unknown, chainId?: number) => {
  const normalized = normalizeAddress(address);
  if (!normalized) {
    return undefined;
  }

  if (chainId && runtimeAppsByChain[chainId]) {
    const id = Object.entries(runtimeAppsByChain[chainId] ?? {}).find(
      ([, app]) => app.toLowerCase() === normalized,
    )?.[0];
    if (id || chainId === HEGOTA_CHAIN_ID) {
      return Object.values(RUNTIME_APPS).find((app) => app.id === id)?.name;
    }
  }
  return RUNTIME_APPS[normalized]?.name;
};

const formatValue = (value: unknown): string => {
  if (BigNumber.isBigNumber(value)) {
    return value.toString();
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (Array.isArray(value)) {
    return value.map(formatValue).join(', ');
  }

  if (value && typeof value === 'object') {
    return JSON.stringify(value);
  }

  if (value === undefined || value === null) {
    return '';
  }

  return String(value);
};

const formatUnixSeconds = (value: unknown) => {
  const stringValue = formatValue(value);
  if (!stringValue || stringValue === '0') {
    return 'No expiry';
  }

  const seconds = Number(stringValue);
  if (!Number.isFinite(seconds) || Math.abs(seconds) > 8640000000000) {
    return stringValue;
  }

  return new Date(seconds * 1000).toISOString();
};

const addressRow = (label: string, value: unknown): OneDoClearSigningRow => ({
  label,
  value: formatValue(value),
  valueType: isAddress(value) ? 'address' : undefined,
});

const row = (label: string, value: unknown): OneDoClearSigningRow => ({
  label,
  value: formatValue(value),
});

const rawAmount = (value: unknown) => `${formatValue(value)} raw units`;

export const tokenAmountRow = (
  label: string,
  value: unknown,
  tokenAddress: unknown,
): OneDoClearSigningRow => ({
  label,
  value: rawAmount(value),
  valueType: isAddress(tokenAddress) ? 'tokenAmount' : undefined,
  rawValue: formatValue(value),
  tokenAddress: isAddress(tokenAddress) ? tokenAddress : undefined,
});

const nativeAmountRow = (
  label: string,
  value: unknown,
): OneDoClearSigningRow => ({
  label,
  value: `${formatValue(value)} wei`,
  valueType: 'nativeAmount',
  rawValue: formatValue(value),
});

const isHexData = (value?: unknown): value is string =>
  typeof value === 'string' && /^0x(?:[a-fA-F0-9]{2})*$/u.test(value);

const hashRow = (label: string, value: unknown): OneDoClearSigningRow => ({
  label,
  value: isHexData(value) ? ethersUtils.keccak256(value) : formatValue(value),
});

const dateRow = (label: string, value: unknown): OneDoClearSigningRow => ({
  label,
  value: formatUnixSeconds(value),
});

const triggerModeLabel = (value: unknown) =>
  String(value) === '1' ? 'Inactivity' : 'Time unlock';

const assetTypeLabel = (value: unknown) =>
  String(value) === '1' ? 'NFT' : 'Token';

const withoutRows = (
  rows: OneDoClearSigningRow[] | undefined,
  labels: string[],
) => (rows ?? []).filter((item) => !labels.includes(item.label));

const relabelRows = (
  rows: OneDoClearSigningRow[],
  labels: Record<string, string>,
) =>
  rows.map((item) => ({
    ...item,
    label: labels[item.label] ?? item.label,
  }));

const normalizeFillRows = (rows: OneDoClearSigningRow[]) =>
  relabelRows(rows, {
    'Maker sells': 'You receive',
    'Maker sends native': 'You receive',
    'Maker sells NFT collection': 'You receive NFT collection',
    'Maker sells token ID': 'You receive token ID',
    'Maker gives NFT collection': 'You receive NFT collection',
    'Maker gives token ID': 'You receive token ID',
    'Buyer pays': 'You pay',
    'Buyer pays native': 'You pay',
    'Buyer pays NFT collection': 'You pay NFT collection',
    'Buyer pays token ID': 'You pay token ID',
  });

const parseTypedData = (
  data?: NonNullable<SignatureRequestType['msgParams']>['data'],
) => {
  if (!data) {
    return undefined;
  }

  try {
    return (
      typeof data === 'string' ? JSON.parse(data) : data
    ) as ExecuteWithSigTypedDataPayload;
  } catch {
    return undefined;
  }
};

const withDomainRows = (
  typedData: TypedDataPayload,
  rows: OneDoClearSigningRow[],
) => {
  const verifyingContract = typedData.domain?.verifyingContract;
  if (!isAddress(verifyingContract)) {
    return rows;
  }

  return [addressRow('Wallet', verifyingContract), ...rows];
};

const hasRequiredFields = (
  message: Record<string, unknown>,
  fields: RequiredTypedDataField[],
) =>
  fields.every(({ path, type }) => {
    const value = message[path];

    if (type === 'address') {
      return isAddress(value);
    }

    if (type === 'array') {
      return Array.isArray(value);
    }

    if (type === 'bytes32') {
      return isBytes32(value);
    }

    return value !== undefined && value !== null && formatValue(value) !== '';
  });

const isWalletScopedTypedData = (
  typedData: TypedDataPayload,
  signer?: string,
) => {
  const verifyingContract = typedData.domain?.verifyingContract;

  if (!isAddress(verifyingContract)) {
    return false;
  }

  return !isAddress(signer) || isSameAddress(verifyingContract, signer);
};

const getExecuteWithSigContext = (typedData: ExecuteWithSigTypedDataPayload) =>
  typedData.clearSigningContext?.call ??
  typedData.clearSigningContext?.signedCall;

const getExecuteWithSigContextRows = (
  typedData: ExecuteWithSigTypedDataPayload,
  message: Record<string, unknown>,
): {
  title?: string;
  rows: OneDoClearSigningRow[];
  advancedRows?: OneDoClearSigningRow[];
  warning?: string;
} => {
  const call = getExecuteWithSigContext(typedData);
  if (!call || !isHexData(call.data)) {
    return {
      rows: [],
      warning:
        'Only the call data hash is available. The wallet cannot display the underlying transaction without verified call data.',
    };
  }

  if (
    !isAddress(call.target) ||
    !isSameAddress(call.target, message.target as string)
  ) {
    return {
      rows: [],
      warning:
        'Provided call data context target does not match the signed target.',
    };
  }

  const callDataHash = ethersUtils.keccak256(call.data);
  if (!isSameHex(callDataHash, message.dataHash)) {
    return {
      rows: [],
      warning:
        'Provided call data context hash does not match the signed data hash.',
    };
  }

  if (
    call.value === undefined ||
    formatValue(call.value) !== formatValue(message.value)
  ) {
    return {
      rows: [],
      warning:
        'Provided call data context value does not match the signed native value.',
    };
  }

  // Business labels are derived only from a canonical self-call preimage.
  // Metadata supplied alongside EIP-712 is never trusted as an intent label.
  if (
    Number(typedData.domain?.chainId) === HEGOTA_CHAIN_ID &&
    isSameAddress(message.wallet as string, message.target as string) &&
    formatValue(message.value) === '0'
  ) {
    try {
      const parsed = ACCOUNT_RUNTIME_INTERFACE.parseTransaction({
        data: call.data,
      });
      const canonical = isSameHex(
        ACCOUNT_RUNTIME_INTERFACE.encodeFunctionData(parsed.name, parsed.args),
        call.data,
      );
      if (!canonical) {
        throw new Error('Noncanonical Runtime call');
      }
      if (parsed.name !== 'executeRuntimeApp') {
        const existing = parseRuntimeExecutionRows(
          call.data,
          message.wallet as string,
        );
        if (existing) {
          return {
            rows: withoutRows(existing.rows, ['Wallet']),
            advancedRows: existing.advancedRows,
            warning: existing.warning,
          };
        }
      }
      if (parsed.name === 'executeRuntimeApp' && canonical) {
        const app = parsed.args.app as `0x${string}`;
        const inner = parsed.args.data as `0x${string}`;
        const rows = managementApprovalRows(
          app,
          inner,
          message.wallet as `0x${string}`,
        );
        const action = rows.find(([label]) => label === 'Action')?.[1];
        const titles: Record<string, string> = {
          'Reset Will': 'Reset Will on 1Do',
          'Cancel order': 'Cancel order on 1Do',
        };
        return {
          title: action ? titles[action] : undefined,
          rows: rows.map(([label, value]) => row(label, value)),
          advancedRows: [addressRow('App logic', app)],
        };
      }
    } catch {
      // Unknown or noncanonical calldata keeps the generic warning below.
    }
    return {
      rows: [],
      warning:
        'The wallet cannot decode this management call as a supported 1Do action. Check the target and call data hash.',
    };
  }

  let runtimeRows:
    | {
        title: string;
        rows: OneDoClearSigningRow[];
        advancedRows?: OneDoClearSigningRow[];
        warning?: string;
      }
    | undefined;
  if (isSameAddress(message.wallet as string, message.target as string)) {
    runtimeRows = parseRuntimeExecutionRows(
      call.data,
      message.wallet as string,
    );
  }

  return {
    rows: withoutRows(runtimeRows?.rows, ['Wallet']),
    advancedRows: runtimeRows?.advancedRows,
    warning:
      runtimeRows?.warning ??
      (runtimeRows
        ? undefined
        : 'The wallet cannot identify the underlying action from this call data.'),
  };
};

const getDexRows = (
  primaryType: string,
  message: Record<string, unknown>,
): ClearSigningParseResult | undefined => {
  switch (primaryType) {
    case 'TokenForTokenOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'tokenIn', type: 'address' },
          { path: 'tokenOut', type: 'address' },
          { path: 'amountIn' },
          { path: 'amountOut' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create Dex token order on 1Do',
        rows: [
          tokenAmountRow('Sell', message.amountIn, message.tokenIn),
          tokenAmountRow('Receive', message.amountOut, message.tokenOut),
          dateRow('Expiry', message.expiry),
        ],
        advancedRows: [
          addressRow('Sell token', message.tokenIn),
          addressRow('Receive token', message.tokenOut),
          row('Nonce', message.nonce),
        ],
      };
    case 'NativeForTokenOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'nativeAmount' },
          { path: 'erc20', type: 'address' },
          { path: 'tokenAmount' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create Dex native order on 1Do',
        rows: [
          nativeAmountRow('Sell native', message.nativeAmount),
          tokenAmountRow('Receive', message.tokenAmount, message.erc20),
          dateRow('Expiry', message.expiry),
        ],
        advancedRows: [
          addressRow('Receive token', message.erc20),
          row('Nonce', message.nonce),
        ],
      };
    case 'TokenForNativeOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'erc20', type: 'address' },
          { path: 'tokenAmount' },
          { path: 'nativeAmount' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create Dex token order on 1Do',
        rows: [
          tokenAmountRow('Sell', message.tokenAmount, message.erc20),
          nativeAmountRow('Receive native', message.nativeAmount),
          dateRow('Expiry', message.expiry),
        ],
        advancedRows: [
          addressRow('Sell token', message.erc20),
          row('Nonce', message.nonce),
        ],
      };
    default:
      return undefined;
  }
};

const getNFTMarketRows = (
  primaryType: string,
  message: Record<string, unknown>,
): ClearSigningParseResult | undefined => {
  switch (primaryType) {
    case 'NftForTokenOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'nft', type: 'address' },
          { path: 'tokenId' },
          { path: 'erc20', type: 'address' },
          { path: 'tokenAmount' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create NFT Market order on 1Do',
        rows: [
          addressRow('Sell NFT collection', message.nft),
          row('Sell token ID', message.tokenId),
          tokenAmountRow('Receive', message.tokenAmount, message.erc20),
          dateRow('Expiry', message.expiry),
        ],
        advancedRows: [
          addressRow('Receive token', message.erc20),
          row('Nonce', message.nonce),
        ],
      };
    case 'TokenForNftOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'erc20', type: 'address' },
          { path: 'tokenAmount' },
          { path: 'nft', type: 'address' },
          { path: 'tokenId' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create NFT Market token order on 1Do',
        rows: [
          tokenAmountRow('Sell', message.tokenAmount, message.erc20),
          addressRow('Receive NFT collection', message.nft),
          row('Receive token ID', message.tokenId),
          dateRow('Expiry', message.expiry),
        ],
        advancedRows: [
          addressRow('Sell token', message.erc20),
          row('Nonce', message.nonce),
        ],
      };
    case 'NftForNativeOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'nft', type: 'address' },
          { path: 'tokenId' },
          { path: 'nativeAmount' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create NFT Market order on 1Do',
        rows: [
          addressRow('Sell NFT collection', message.nft),
          row('Sell token ID', message.tokenId),
          nativeAmountRow('Receive native', message.nativeAmount),
          dateRow('Expiry', message.expiry),
        ],
      };
    case 'NativeForNftOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'nativeAmount' },
          { path: 'nft', type: 'address' },
          { path: 'tokenId' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create NFT Market native order on 1Do',
        rows: [
          nativeAmountRow('Sell native', message.nativeAmount),
          addressRow('Receive NFT collection', message.nft),
          row('Receive token ID', message.tokenId),
          dateRow('Expiry', message.expiry),
        ],
      };
    case 'NftForNftOrder':
      if (
        !hasRequiredFields(message, [
          { path: 'giveNft', type: 'address' },
          { path: 'giveTokenId' },
          { path: 'wantNft', type: 'address' },
          { path: 'wantTokenId' },
          { path: 'expiry' },
          { path: 'nonce' },
        ])
      ) {
        return undefined;
      }

      return {
        title: 'Create NFT Market swap order on 1Do',
        rows: [
          addressRow('Sell NFT collection', message.giveNft),
          row('Sell token ID', message.giveTokenId),
          addressRow('Receive NFT collection', message.wantNft),
          row('Receive token ID', message.wantTokenId),
          dateRow('Expiry', message.expiry),
        ],
      };
    default:
      return undefined;
  }
};

const getWillBeneficiaries = (message: Record<string, unknown>) => {
  if (!Array.isArray(message.beneficiaries)) {
    return [];
  }

  return message.beneficiaries.flatMap((beneficiary, index) => {
    if (!beneficiary || typeof beneficiary !== 'object') {
      return [];
    }

    const entry = beneficiary as Record<string, unknown>;
    return [
      addressRow(`Beneficiary ${index + 1}`, entry.addr),
      row(`Beneficiary ${index + 1} weight`, entry.weight),
    ];
  });
};

const recipientRows = (
  label: string,
  recipient: unknown,
  zeroAddressLabel: string,
) => {
  if (isZeroAddress(recipient)) {
    return [
      row(label, zeroAddressLabel),
      addressRow(`${label} marker`, recipient),
    ];
  }

  return [addressRow(label, recipient)];
};

const recipientMainRow = (
  label: string,
  recipient: unknown,
  zeroAddressLabel: string,
) =>
  isZeroAddress(recipient)
    ? row(label, zeroAddressLabel)
    : addressRow(label, recipient);

const getWalletNativeTransferTypedDataRows = (
  primaryType: string,
  message: Record<string, unknown>,
): ClearSigningParseResult | undefined => {
  switch (primaryType) {
    case 'TokenTransferWithSig':
      if (
        !hasRequiredFields(message, [
          { path: 'wallet', type: 'address' },
          { path: 'asset', type: 'address' },
          { path: 'to', type: 'address' },
          { path: 'value' },
          { path: 'nonce' },
          { path: 'deadline' },
        ])
      ) {
        return undefined;
      }

      if (isZeroAddress(message.to)) {
        return {
          title: 'Create claimable token transfer',
          rows: [
            tokenAmountRow('Amount', message.value, message.asset),
            row('Claim rule', 'Anyone with the link can claim to self'),
            addressRow('From', message.wallet),
            dateRow('Expires', message.deadline),
          ],
          advancedRows: [
            addressRow('Asset', message.asset),
            addressRow('Recipient marker', message.to),
          ],
        };
      }

      return {
        title: 'Authorize token payment',
        rows: [
          tokenAmountRow('Pay', message.value, message.asset),
          addressRow('To', message.to),
          addressRow('From', message.wallet),
          dateRow('Expires', message.deadline),
        ],
        advancedRows: [addressRow('Asset', message.asset)],
      };
    case 'NFTTransferWithSig':
      if (
        !hasRequiredFields(message, [
          { path: 'wallet', type: 'address' },
          { path: 'asset', type: 'address' },
          { path: 'to', type: 'address' },
          { path: 'tokenId' },
          { path: 'nonce' },
          { path: 'deadline' },
        ])
      ) {
        return undefined;
      }

      if (isZeroAddress(message.to)) {
        return {
          title: 'Create claimable NFT gift',
          rows: [
            addressRow('NFT collection', message.asset),
            row('Token ID', message.tokenId),
            row('Claim rule', 'Anyone with the link can claim to self'),
            addressRow('From', message.wallet),
            dateRow('Expires', message.deadline),
          ],
          advancedRows: [addressRow('Recipient marker', message.to)],
        };
      }

      return {
        title: 'Authorize NFT transfer',
        rows: [
          addressRow('NFT collection', message.asset),
          row('Token ID', message.tokenId),
          addressRow('To', message.to),
          addressRow('From', message.wallet),
          dateRow('Expires', message.deadline),
        ],
      };
    default:
      return undefined;
  }
};

// Both ordinary signatures and wallet-validated post-quantum requests use the
// same typed data rows and trusted ERC-7730 descriptors.
export const getOneDoClearSigningForPayload = (
  typedData: ExecuteWithSigTypedDataPayload | undefined,
  signer?: string,
): OneDoClearSigningInfo | undefined => {
  const domain = typedData?.domain;
  const message = typedData?.message;
  const primaryType = typedData?.primaryType;

  if (
    !domain ||
    !message ||
    !primaryType ||
    !isWalletScopedTypedData(typedData, signer)
  ) {
    return undefined;
  }

  if (
    domain.version === '1' &&
    (domain.name === WALLET_NATIVE_TOKEN_TRANSFER_DOMAIN_NAME ||
      domain.name === WALLET_NATIVE_NFT_TRANSFER_DOMAIN_NAME)
  ) {
    if (
      !isSameAddress(
        message.wallet as string,
        domain.verifyingContract as string,
      )
    ) {
      return undefined;
    }

    const transferRows = getWalletNativeTransferTypedDataRows(
      primaryType,
      message,
    );
    if (!transferRows) {
      return undefined;
    }

    return withDescriptor(
      {
        title: transferRows.title,
        subtitle: 'ERC-7730 clear signing',
        rows: transferRows.rows,
        advancedRows: transferRows.advancedRows,
      },
      DESCRIPTORS.walletNativeTransfers,
    );
  }

  if (
    domain.name === '1do ExecuteWithSig' &&
    domain.version === '1' &&
    primaryType === 'ExecuteWithSig'
  ) {
    if (
      !hasRequiredFields(message, [
        { path: 'wallet', type: 'address' },
        { path: 'target', type: 'address' },
        { path: 'value' },
        { path: 'dataHash', type: 'bytes32' },
        { path: 'nonce' },
        { path: 'deadline' },
      ]) ||
      !isSameAddress(
        message.wallet as string,
        domain.verifyingContract as string,
      )
    ) {
      return undefined;
    }

    const context = getExecuteWithSigContextRows(typedData, message);

    return withDescriptor(
      {
        title: context.title ?? '1Do signed execution',
        subtitle: 'ERC-7730 clear signing',
        rows: [
          addressRow('Wallet', message.wallet),
          addressRow('Target', message.target),
          row('Native value', message.value),
          dateRow('Deadline', message.deadline),
          ...context.rows,
        ],
        advancedRows: [
          row('Execution nonce', message.nonce),
          row('Call data hash', message.dataHash),
          ...(context.advancedRows ?? []),
        ],
        warning: context.warning,
      },
      DESCRIPTORS.executeWithSig,
    );
  }

  if (domain.name === 'Dex Order on 1Do' && domain.version === '1') {
    const order = getDexRows(primaryType, message);
    if (!order) {
      return undefined;
    }

    return withDescriptor(
      {
        title: order.title,
        subtitle: 'ERC-7730 clear signing',
        rows: withDomainRows(typedData, order.rows),
        advancedRows: order.advancedRows,
      },
      DESCRIPTORS.dex,
    );
  }

  if (domain.name === 'NFT Market Order on 1Do' && domain.version === '1') {
    const order = getNFTMarketRows(primaryType, message);
    if (!order) {
      return undefined;
    }

    return withDescriptor(
      {
        title: order.title,
        subtitle: 'ERC-7730 clear signing',
        rows: withDomainRows(typedData, order.rows),
        advancedRows: order.advancedRows,
      },
      DESCRIPTORS.nftmarket,
    );
  }

  if (domain.name === 'Session Pay on 1Do' && domain.version === '1') {
    if (primaryType === 'SessionGrant') {
      if (
        !hasRequiredFields(message, [
          { path: 'sessionKey', type: 'address' },
          { path: 'payee', type: 'address' },
          { path: 'token', type: 'address' },
          { path: 'spendLimit' },
          { path: 'sessionExpiresAt' },
          { path: 'salt', type: 'bytes32' },
        ])
      ) {
        return undefined;
      }

      return withDescriptor(
        {
          title: 'Grant Session Pay session on 1Do',
          subtitle: 'ERC-7730 clear signing',
          rows: withDomainRows(typedData, [
            addressRow('Session key', message.sessionKey),
            addressRow('Payee', message.payee),
            tokenAmountRow('Spend limit', message.spendLimit, message.token),
            dateRow('Session expires', message.sessionExpiresAt),
          ]),
          advancedRows: [addressRow('Payment token', message.token)],
        },
        DESCRIPTORS.sessionpay,
      );
    }

    if (primaryType === 'SettlementAuthorization') {
      if (
        !hasRequiredFields(message, [
          { path: 'sessionId', type: 'bytes32' },
          { path: 'newTotalPaid' },
        ])
      ) {
        return undefined;
      }

      return withDescriptor(
        {
          title: 'Authorize Session Pay settlement on 1Do',
          subtitle: 'ERC-7730 clear signing',
          rows: withDomainRows(typedData, [
            row('New cumulative paid', message.newTotalPaid),
          ]),
          advancedRows: [row('Session ID', message.sessionId)],
        },
        DESCRIPTORS.sessionpay,
      );
    }
  }

  if (
    domain.name === 'Will Plan on 1Do' &&
    domain.version === '1' &&
    primaryType === 'WillPlan'
  ) {
    if (
      !hasRequiredFields(message, [
        { path: 'expiresAt' },
        { path: 'timeUnlock' },
        { path: 'executorFeeBps' },
        { path: 'triggerMode' },
        { path: 'willVersion' },
        { path: 'beneficiaries', type: 'array' },
      ])
    ) {
      return undefined;
    }

    return withDescriptor(
      {
        title: 'Sign Will plan on 1Do',
        subtitle: 'ERC-7730 clear signing',
        rows: withDomainRows(typedData, [
          dateRow('Plan expires', message.expiresAt),
          dateRow('Time unlock', message.timeUnlock),
          row('Executor fee bps', message.executorFeeBps),
          row('Trigger mode', triggerModeLabel(message.triggerMode)),
          ...getWillBeneficiaries(message),
        ]),
      },
      DESCRIPTORS.will,
    );
  }

  if (
    domain.name === '1do 7702 Runtime' &&
    domain.version === '1' &&
    primaryType === 'OnedoRuntimeMessage'
  ) {
    if (!hasRequiredFields(message, [{ path: 'hash', type: 'bytes32' }])) {
      return undefined;
    }

    return withDescriptor(
      {
        title: '1Do runtime message',
        subtitle: 'EIP-712 wrapper',
        rows: withDomainRows(typedData, [row('Message hash', message.hash)]),
        warning:
          'This is a replay-safe wrapper. The wallet can verify the 1Do domain and display the inner message hash, but not the inner message fields.',
      },
      DESCRIPTORS.runtimeMessage,
    );
  }

  return undefined;
};

export const getOneDoTypedDataClearSigning = (
  confirmation?: SignatureRequestType,
): OneDoClearSigningInfo | undefined => {
  return getOneDoClearSigningForPayload(
    parseTypedData(confirmation?.msgParams?.data),
    confirmation?.msgParams?.from,
  );
};

type RuntimeAccessUpdate = {
  action: 'Enable' | 'Disable';
  app: string;
  appAddress: string;
};

const parseRuntimeAccessUpdate = (
  data?: string,
  chainId?: number,
): RuntimeAccessUpdate | undefined => {
  if (!data) {
    return undefined;
  }

  try {
    const parsed = ACCOUNT_RUNTIME_INTERFACE.parseTransaction({ data });
    if (parsed.name !== 'enableApp' && parsed.name !== 'disableApp') {
      return undefined;
    }

    const appAddress = parsed.args.app as string;
    const appName = appNameForAddress(appAddress, chainId);
    if (!appName) {
      return undefined;
    }

    return {
      action: parsed.name === 'enableApp' ? 'Enable' : 'Disable',
      app: appName,
      appAddress,
    };
  } catch {
    return undefined;
  }
};

export const isOneDoRuntimeAccessUpdateTransactionCandidate = (
  transaction?: TransactionMeta,
) => isOneDoRuntimeAccessUpdateTransaction(transaction);

const getDexCallRows = (data: string) => {
  try {
    const parsed = DEX_INTERFACE.parseTransaction({ data });
    const order = parsed.args.order as Record<string, unknown>;
    const isFill = parsed.name.startsWith('fillSigned');
    const prefix = isFill ? 'Fill Dex order' : 'Cancel Dex order';

    if (
      parsed.name.includes('TokenForToken') &&
      hasRequiredFields(order, [
        { path: 'tokenIn', type: 'address' },
        { path: 'tokenOut', type: 'address' },
        { path: 'amountIn' },
        { path: 'amountOut' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      return {
        action: prefix,
        rows: normalizeFillRows([
          tokenAmountRow(
            isFill ? 'Maker sells' : 'Sell',
            order.amountIn,
            order.tokenIn,
          ),
          tokenAmountRow(
            isFill ? 'Buyer pays' : 'Receive',
            order.amountOut,
            order.tokenOut,
          ),
          dateRow('Expiry', order.expiry),
        ]),
        advancedRows: [
          addressRow(
            isFill ? 'Maker sells token' : 'Sell token',
            order.tokenIn,
          ),
          addressRow(
            isFill ? 'Buyer pays token' : 'Receive token',
            order.tokenOut,
          ),
          row('Nonce', order.nonce),
        ],
      };
    }

    if (
      parsed.name.includes('NativeForToken') &&
      hasRequiredFields(order, [
        { path: 'erc20', type: 'address' },
        { path: 'nativeAmount' },
        { path: 'tokenAmount' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      return {
        action: prefix,
        rows: normalizeFillRows([
          nativeAmountRow(
            isFill ? 'Maker sends native' : 'Sell native',
            order.nativeAmount,
          ),
          tokenAmountRow(
            isFill ? 'Buyer pays' : 'Receive',
            order.tokenAmount,
            order.erc20,
          ),
          dateRow('Expiry', order.expiry),
        ]),
        advancedRows: [
          addressRow(
            isFill ? 'Buyer pays token' : 'Receive token',
            order.erc20,
          ),
          row('Nonce', order.nonce),
        ],
      };
    }

    if (
      parsed.name.includes('TokenForNative') &&
      hasRequiredFields(order, [
        { path: 'erc20', type: 'address' },
        { path: 'nativeAmount' },
        { path: 'tokenAmount' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      return {
        action: prefix,
        rows: normalizeFillRows([
          tokenAmountRow(
            isFill ? 'Maker sells' : 'Sell',
            order.tokenAmount,
            order.erc20,
          ),
          nativeAmountRow(
            isFill ? 'Buyer pays native' : 'Receive native',
            order.nativeAmount,
          ),
          dateRow('Expiry', order.expiry),
        ]),
        advancedRows: [
          addressRow(isFill ? 'Maker sells token' : 'Sell token', order.erc20),
          row('Nonce', order.nonce),
        ],
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const getNFTMarketCallRows = (data: string) => {
  try {
    const parsed = NFTMARKET_INTERFACE.parseTransaction({ data });
    const order = parsed.args.order as Record<string, unknown>;
    const isFill = parsed.name.startsWith('fillSigned');
    const prefix = isFill ? 'Fill NFT Market order' : 'Cancel NFT Market order';

    if (
      parsed.name.includes('NftForToken') &&
      hasRequiredFields(order, [
        { path: 'nft', type: 'address' },
        { path: 'tokenId' },
        { path: 'erc20', type: 'address' },
        { path: 'tokenAmount' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      return {
        action: prefix,
        rows: normalizeFillRows([
          addressRow(
            isFill ? 'Maker sells NFT collection' : 'Sell NFT collection',
            order.nft,
          ),
          row(isFill ? 'Maker sells token ID' : 'Sell token ID', order.tokenId),
          tokenAmountRow(
            isFill ? 'Buyer pays' : 'Receive',
            order.tokenAmount,
            order.erc20,
          ),
          dateRow('Expiry', order.expiry),
        ]),
        advancedRows: [
          addressRow(
            isFill ? 'Buyer pays token' : 'Receive token',
            order.erc20,
          ),
          row('Nonce', order.nonce),
        ],
      };
    }

    if (
      parsed.name.includes('TokenForNft') &&
      hasRequiredFields(order, [
        { path: 'nft', type: 'address' },
        { path: 'tokenId' },
        { path: 'erc20', type: 'address' },
        { path: 'tokenAmount' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      return {
        action: prefix,
        rows: normalizeFillRows([
          tokenAmountRow(
            isFill ? 'Maker sells' : 'Sell',
            order.tokenAmount,
            order.erc20,
          ),
          addressRow(
            isFill ? 'Buyer pays NFT collection' : 'Receive NFT collection',
            order.nft,
          ),
          row(
            isFill ? 'Buyer pays token ID' : 'Receive token ID',
            order.tokenId,
          ),
          dateRow('Expiry', order.expiry),
        ]),
        advancedRows: [
          addressRow(isFill ? 'Maker sells token' : 'Sell token', order.erc20),
          row('Nonce', order.nonce),
        ],
      };
    }

    if (
      (parsed.name.includes('NftForNative') ||
        parsed.name.includes('NativeForNft')) &&
      hasRequiredFields(order, [
        { path: 'nft', type: 'address' },
        { path: 'tokenId' },
        { path: 'nativeAmount' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      const nftForNative = parsed.name.includes('NftForNative');
      let collectionLabel = 'Receive NFT collection';
      let tokenIdLabel = 'Receive token ID';
      let nativeAmountLabel = 'Sell native amount';

      if (nftForNative) {
        collectionLabel = isFill
          ? 'Maker sells NFT collection'
          : 'Sell NFT collection';
        tokenIdLabel = isFill ? 'Maker sells token ID' : 'Sell token ID';
        nativeAmountLabel = isFill ? 'Buyer pays native' : 'Receive native';
      } else if (isFill) {
        collectionLabel = 'Buyer pays NFT collection';
        tokenIdLabel = 'Buyer pays token ID';
        nativeAmountLabel = 'Maker sends native';
      }

      return {
        action: prefix,
        rows: normalizeFillRows([
          addressRow(collectionLabel, order.nft),
          row(tokenIdLabel, order.tokenId),
          nativeAmountRow(nativeAmountLabel, order.nativeAmount),
          dateRow('Expiry', order.expiry),
        ]),
        advancedRows: [row('Nonce', order.nonce)],
      };
    }

    if (
      parsed.name.includes('NftForNft') &&
      hasRequiredFields(order, [
        { path: 'giveNft', type: 'address' },
        { path: 'giveTokenId' },
        { path: 'wantNft', type: 'address' },
        { path: 'wantTokenId' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      return {
        action: prefix,
        rows: normalizeFillRows([
          addressRow(
            isFill ? 'Maker sells NFT collection' : 'Sell NFT collection',
            order.giveNft,
          ),
          row(
            isFill ? 'Maker sells token ID' : 'Sell token ID',
            order.giveTokenId,
          ),
          addressRow(
            isFill ? 'Buyer pays NFT collection' : 'Receive NFT collection',
            order.wantNft,
          ),
          row(
            isFill ? 'Buyer pays token ID' : 'Receive token ID',
            order.wantTokenId,
          ),
          dateRow('Expiry', order.expiry),
        ]),
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const getPeerDexCallRows = (data: string) => {
  try {
    const parsed = PEERDEX_INTERFACE.parseTransaction({ data });
    const order = parsed.args.order as Record<string, unknown>;
    const isFill = parsed.name === 'fillSignedOrderAsBuyer';

    if (
      !hasRequiredFields(order, [
        { path: 'tokenIn', type: 'address' },
        { path: 'tokenOut', type: 'address' },
        { path: 'amountIn' },
        { path: 'amountOut' },
        { path: 'expiry' },
        { path: 'nonce' },
      ])
    ) {
      return undefined;
    }

    return {
      action: isFill ? 'Fill PeerDex order' : 'Cancel PeerDex order',
      rows: normalizeFillRows([
        tokenAmountRow(
          isFill ? 'Maker sells' : 'Sell',
          order.amountIn,
          order.tokenIn,
        ),
        tokenAmountRow(
          isFill ? 'Buyer pays' : 'Receive',
          order.amountOut,
          order.tokenOut,
        ),
        dateRow('Expiry', order.expiry),
      ]),
      advancedRows: [
        addressRow(isFill ? 'Maker sells token' : 'Sell token', order.tokenIn),
        addressRow(
          isFill ? 'Buyer pays token' : 'Receive token',
          order.tokenOut,
        ),
        row('Nonce', order.nonce),
      ],
    };
  } catch {
    return undefined;
  }
};

const closeskyAssetRows = (
  prefix: string,
  asset: Record<string, unknown>,
): OneDoClearSigningRow[] => {
  if (String(asset.assetType) === '1') {
    return [
      addressRow(`${prefix} NFT collection`, asset.token),
      row(`${prefix} token ID`, asset.tokenId),
    ];
  }

  return [tokenAmountRow(prefix, asset.amount, asset.token)];
};

const getCloseskyCallRows = (data: string) => {
  try {
    const parsed = CLOSESKY_INTERFACE.parseTransaction({ data });
    const order =
      parsed.name === 'fillSignedOrderAsBuyer'
        ? (parsed.args.params.order as Record<string, unknown>)
        : (parsed.args.order as Record<string, unknown>);
    const give = order.give as Record<string, unknown>;
    const want = order.want as Record<string, unknown>;
    const isFill = parsed.name === 'fillSignedOrderAsBuyer';

    if (
      !hasRequiredFields(order, [
        { path: 'makerWallet', type: 'address' },
        { path: 'expiry' },
        { path: 'nonce' },
      ]) ||
      !give ||
      !want ||
      typeof give !== 'object' ||
      typeof want !== 'object' ||
      !hasRequiredFields(give, [
        { path: 'assetType' },
        { path: 'token', type: 'address' },
        { path: 'tokenId' },
        { path: 'amount' },
      ]) ||
      !hasRequiredFields(want, [
        { path: 'assetType' },
        { path: 'token', type: 'address' },
        { path: 'tokenId' },
        { path: 'amount' },
      ])
    ) {
      return undefined;
    }

    return {
      action: isFill ? 'Fill Closesky order' : 'Cancel Closesky order',
      rows: normalizeFillRows([
        ...closeskyAssetRows(isFill ? 'Maker gives' : 'Give', give),
        ...closeskyAssetRows(isFill ? 'Buyer pays' : 'Want', want),
        dateRow('Expiry', order.expiry),
      ]),
      advancedRows: [
        addressRow('Maker wallet', order.makerWallet),
        row('Give asset type', assetTypeLabel(give.assetType)),
        row('Want asset type', assetTypeLabel(want.assetType)),
        row('Nonce', order.nonce),
      ],
    };
  } catch {
    return undefined;
  }
};

const getBlinkPayCallRows = (data: string) => {
  try {
    const parsed = BLINKPAY_INTERFACE.parseTransaction({ data });

    if (parsed.name === 'revokeSession') {
      return {
        action: 'Revoke Blink Pay session',
        rows: [row('Session ID', parsed.args.sessionId)],
      };
    }

    if (parsed.name === 'settle') {
      const grant = parsed.args.grant as Record<string, unknown>;
      const intent = parsed.args.intent as Record<string, unknown>;

      return {
        action: 'Settle Blink Pay session',
        rows: [
          tokenAmountRow(
            'New cumulative paid',
            intent.newCumulative,
            grant.token,
          ),
          addressRow('Payee', grant.payee),
          tokenAmountRow('Spend limit', grant.spendLimit, grant.token),
          dateRow('Intent expires', intent.intentExpiry),
          dateRow('Session expires', grant.sessionExpiry),
        ],
        advancedRows: [
          addressRow('Payment token', grant.token),
          addressRow('Session key', grant.sessionKey),
          row('Session ID', intent.sessionId),
          row('Salt', grant.salt),
        ],
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const getCryptoWillCallRows = (data: string) => {
  try {
    const parsed = CRYPTOWILL_INTERFACE.parseTransaction({ data });

    if (parsed.name === 'configureInactivity') {
      return {
        action: 'Configure CryptoWill inactivity',
        rows: [
          row('Inactive delay', parsed.args.inactiveDelay),
          row('Grace period', parsed.args.gracePeriod),
        ],
      };
    }

    if (parsed.name === 'ping' || parsed.name === 'resetInactivity') {
      return {
        action:
          parsed.name === 'ping'
            ? 'Record CryptoWill heartbeat'
            : 'Reset CryptoWill inactivity',
        rows: [],
      };
    }

    if (parsed.name === 'setPaused') {
      return {
        action: 'Set CryptoWill paused state',
        rows: [row('Paused', parsed.args.paused)],
      };
    }

    if (parsed.name === 'claim') {
      return {
        action: 'Claim CryptoWill assets',
        rows: [
          row('Claim count', parsed.args.requests.length),
          ...parsed.args.requests
            .slice(0, 3)
            .flatMap((request: Record<string, unknown>, index: number) => [
              addressRow(`Claim ${index + 1} beneficiary`, request.beneficiary),
              addressRow(`Claim ${index + 1} token`, request.token),
            ]),
        ],
      };
    }

    if (parsed.name === 'claimFor') {
      return {
        action: 'Claim CryptoWill asset',
        rows: [
          addressRow('Beneficiary', parsed.args.beneficiary),
          addressRow('Token', parsed.args.token),
        ],
      };
    }

    if (parsed.name === 'executeWill') {
      const plan = parsed.args.plan as Record<string, unknown>;
      const erc20 = Array.isArray(plan.erc20) ? plan.erc20 : [];
      const nft = Array.isArray(plan.nft) ? plan.nft : [];

      return {
        action: 'Execute CryptoWill plan',
        rows: [
          row('Plan ID', plan.planId),
          row('ERC20 distribution count', erc20.length),
          row('NFT distribution count', nft.length),
          row('Executor fee bps', plan.executorFeeBps),
          row('Requires trustee', plan.requiresTrustee),
          dateRow('Plan expires', plan.expiresAt),
          dateRow('Time unlock', plan.timeUnlock),
        ],
        advancedRows: [
          row('Plan chain ID', plan.chainId),
          row('Document hash', plan.docHash),
          addressRow('Trustee', parsed.args.trustee),
          row('Wildcard token count', parsed.args.wildcardTokens.length),
        ],
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const getFlashmanCallRows = (data: string) => {
  try {
    const parsed = FLASHMAN_INTERFACE.parseTransaction({ data });

    if (parsed.name === 'flashLoan') {
      return {
        action: 'Execute Flashman flash loan',
        rows: [
          addressRow('Receiver', parsed.args.receiver),
          tokenAmountRow('Loan amount', parsed.args.amount, parsed.args.token),
          row('Fee rate', '0.05%'),
          row('1Do fee share', '10% of fee'),
        ],
        advancedRows: [
          addressRow('Loan token', parsed.args.token),
          hashRow('Callback data hash', parsed.args.data),
        ],
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const getRuntimeAppCallRows = (
  appAddress: string,
  data: string,
  chainId?: number,
) => {
  const appName = appNameForAddress(appAddress, chainId);

  if (appName === 'Dex') {
    return getDexCallRows(data);
  }

  if (appName === 'NFT Market') {
    return getNFTMarketCallRows(data);
  }

  if (appName === 'Session Pay') {
    try {
      const parsed = SESSIONPAY_INTERFACE.parseTransaction({ data });
      if (
        !isSameHex(
          SESSIONPAY_INTERFACE.encodeFunctionData(parsed.name, parsed.args),
          data,
        )
      ) {
        return undefined;
      }
      if (parsed.name === 'settle') {
        return {
          action: 'Settle Session Pay session',
          rows: [
            tokenAmountRow(
              'New cumulative paid',
              parsed.args.authorization.newTotalPaid,
              parsed.args.grant.token,
            ),
            addressRow('Payee', parsed.args.grant.payee),
            tokenAmountRow(
              'Spend limit',
              parsed.args.grant.spendLimit,
              parsed.args.grant.token,
            ),
          ],
          advancedRows: [
            addressRow('Payment token', parsed.args.grant.token),
            row('Session ID', parsed.args.authorization.sessionId),
          ],
        };
      }
      if (parsed.name === 'revokeSession') {
        return {
          action: 'Revoke Session Pay session',
          rows: [row('Session ID', parsed.args.sessionId)],
        };
      }
    } catch {
      return undefined;
    }
  }

  if (appName === 'Will') {
    try {
      const parsed = WILL_INTERFACE.parseTransaction({ data });
      if (parsed.name === 'executeWill') {
        return {
          action: 'Execute Will plan',
          rows: [
            row('Token count', parsed.args.tokens.length),
            dateRow('Plan expires', parsed.args.plan.expiresAt),
            dateRow('Time unlock', parsed.args.plan.timeUnlock),
            row('Trigger mode', triggerModeLabel(parsed.args.plan.triggerMode)),
          ],
        };
      }
      return {
        action: `Will ${parsed.name}`,
        rows: parsed.args.length
          ? parsed.args.map((value: unknown, index: number) =>
              row(`Argument ${index + 1}`, value),
            )
          : [],
      };
    } catch {
      return undefined;
    }
  }

  if (appName === 'PeerDex') {
    return getPeerDexCallRows(data);
  }

  if (appName === 'Closesky') {
    return getCloseskyCallRows(data);
  }

  if (appName === 'Blink Pay') {
    return getBlinkPayCallRows(data);
  }

  if (appName === 'CryptoWill') {
    return getCryptoWillCallRows(data);
  }

  if (appName === 'Flashman') {
    return getFlashmanCallRows(data);
  }

  return undefined;
};

function parseRuntimeExecutionRows(
  data: string,
  walletAddress: string,
  chainId?: number,
):
  | {
      title: string;
      rows: OneDoClearSigningRow[];
      advancedRows?: OneDoClearSigningRow[];
      warning?: string;
    }
  | undefined {
  try {
    const parsed = ACCOUNT_RUNTIME_INTERFACE.parseTransaction({ data });

    if (parsed.name === 'executeRuntimeApp') {
      const appAddress = parsed.args.app as string;
      const appData = parsed.args.data as string;
      const appCall = getRuntimeAppCallRows(appAddress, appData, chainId);
      const runtimeTitle =
        appCall?.action ??
        `Execute ${appNameForAddress(appAddress, chainId) ?? '1Do runtime app'}`;

      return {
        title: runtimeTitle,
        rows: [addressRow('Wallet', walletAddress), ...(appCall?.rows ?? [])],
        advancedRows: [
          row(
            'App',
            appNameForAddress(appAddress, chainId) ?? 'Unknown 1Do app',
          ),
          addressRow('App logic', appAddress),
          hashRow('App calldata hash', appData),
          ...(appCall?.advancedRows ?? []),
        ],
        warning: appCall
          ? undefined
          : 'The wallet can identify the runtime app and calldata hash, but not the inner app action.',
      };
    }

    if (parsed.name === 'executeWithTokenPull') {
      const target = parsed.args.target as string;
      const targetData = parsed.args.data as string;
      const nested = parseRuntimeExecutionRows(targetData, target, chainId);

      return {
        title: nested?.title ?? 'Execute 1Do call with token pull',
        rows: [
          addressRow('Wallet', walletAddress),
          addressRow('Seller', target),
          ...withoutRows(nested?.rows, ['Wallet']),
        ],
        advancedRows: [
          tokenAmountRow(
            'Max token pull',
            parsed.args.maxAmount,
            parsed.args.asset,
          ),
          addressRow('Pull asset', parsed.args.asset),
          hashRow('Target calldata hash', targetData),
          ...(nested?.advancedRows ?? []),
        ],
        warning: nested?.warning,
      };
    }

    if (parsed.name === 'executeWithNftPull') {
      const target = parsed.args.target as string;
      const targetData = parsed.args.data as string;
      const nested = parseRuntimeExecutionRows(targetData, target, chainId);

      return {
        title: nested?.title ?? 'Execute 1Do call with NFT pull',
        rows: [
          addressRow('Wallet', walletAddress),
          addressRow('Seller', target),
          ...withoutRows(nested?.rows, ['Wallet']),
        ],
        advancedRows: [
          addressRow('NFT collection', parsed.args.asset),
          row('Token ID', parsed.args.tokenId),
          hashRow('Target calldata hash', targetData),
          ...(nested?.advancedRows ?? []),
        ],
        warning: nested?.warning,
      };
    }

    if (parsed.name === 'executeWithSig') {
      const call = parsed.args.call as {
        target: string;
        value: BigNumber;
        data: string;
      };
      if (
        chainId === HEGOTA_CHAIN_ID &&
        isSameAddress(call.target, walletAddress) &&
        call.value.isZero() &&
        call.data.toLowerCase() ===
          ethersUtils.id('disableECDSAAuthority()').slice(0, 10)
      ) {
        return {
          title: 'Permanently disable original EOA key',
          rows: [
            addressRow('Wallet', walletAddress),
            row(
              'Action',
              'Remove original EOA transaction and delegation authority',
            ),
            row('Native value', call.value),
            dateRow('Deadline', parsed.args.deadline),
          ],
          advancedRows: [hashRow('Call data hash', call.data)],
          warning:
            'This migration is irreversible. Future authorization requires the backed-up post-quantum key. The original EOA key cannot restore access.',
        };
      }
      const nested = parseRuntimeExecutionRows(
        call.data,
        walletAddress,
        chainId,
      );

      return {
        title: nested?.title ?? 'Execute signed 1Do call',
        rows: [
          addressRow('Wallet', walletAddress),
          addressRow('Target', call.target),
          row('Native value', call.value),
          dateRow('Deadline', parsed.args.deadline),
          ...withoutRows(nested?.rows, ['Wallet']),
        ],
        advancedRows: [
          hashRow('Call data hash', call.data),
          ...(nested?.advancedRows ?? []),
        ],
        warning: nested?.warning,
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
}

const hasOneDoDelegationContext = (transaction?: TransactionMeta) =>
  isLegacyRuntime(transaction?.chainId, transaction?.delegationAddress) ||
  (Number(transaction?.chainId) === HEGOTA_CHAIN_ID &&
    isSameAddress(transaction?.delegationAddress, migrationTemplate.runtime) &&
    isSameAddress(transaction?.txParams.from, transaction?.txParams.to)) ||
  isOneDo7702UpgradeAuthorization(
    transaction?.delegationAddress,
    transaction?.chainId,
  ) ||
  transaction?.txParams?.authorizationList?.some(({ address }) =>
    isOneDo7702UpgradeAuthorization(address, transaction?.chainId),
  );

const parseWalletNativeTransferExecution = (
  data: string,
  sourceWalletAddress: string,
  transactionSender: string,
):
  | {
      title: string;
      rows: OneDoClearSigningRow[];
      advancedRows?: OneDoClearSigningRow[];
      warning?: string;
    }
  | undefined => {
  try {
    const parsed = WALLET_NATIVE_TRANSFER_INTERFACE.parseTransaction({ data });

    if (parsed.name === 'tokenTransferWithSig') {
      const recipient = parsed.args.to as string;
      const claimable = isZeroAddress(recipient);

      return {
        title: claimable ? 'Claim token transfer' : 'Submit token transfer',
        rows: [
          tokenAmountRow(
            claimable ? 'Claim' : 'Transfer',
            parsed.args.value,
            parsed.args.asset,
          ),
          addressRow('From wallet', sourceWalletAddress),
          recipientMainRow('To', recipient, 'Transaction sender'),
          ...(claimable
            ? [addressRow('Transaction sender', transactionSender)]
            : []),
          dateRow('Expires', parsed.args.deadline),
        ],
        advancedRows: [
          addressRow('Asset', parsed.args.asset),
          ...(claimable ? [addressRow('Recipient marker', recipient)] : []),
        ],
      };
    }

    if (parsed.name === 'nftTransferWithSig') {
      const recipient = parsed.args.to as string;
      const claimable = isZeroAddress(recipient);

      return {
        title: claimable ? 'Claim NFT gift' : 'Submit NFT transfer',
        rows: [
          addressRow('NFT collection', parsed.args.asset),
          row('Token ID', parsed.args.tokenId),
          addressRow('From wallet', sourceWalletAddress),
          recipientMainRow('To', recipient, 'Transaction sender'),
          ...(claimable
            ? [addressRow('Transaction sender', transactionSender)]
            : []),
          dateRow('Expires', parsed.args.deadline),
        ],
        advancedRows: [
          ...(claimable ? [addressRow('Recipient marker', recipient)] : []),
        ],
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
};

export const isOneDoWalletNativeTransferTransactionCandidate = (
  transaction?: TransactionMeta,
) => {
  const data = transaction?.txParams?.data;
  if (
    !data ||
    !isAddress(transaction?.txParams?.from) ||
    !isAddress(transaction?.txParams?.to)
  ) {
    return false;
  }

  try {
    const parsed = WALLET_NATIVE_TRANSFER_INTERFACE.parseTransaction({ data });
    return (
      parsed.name === 'tokenTransferWithSig' ||
      parsed.name === 'nftTransferWithSig'
    );
  } catch {
    return false;
  }
};

export const getOneDoTransactionClearSigning = (
  transaction?: TransactionMeta,
  options: OneDoTransactionClearSigningOptions = {},
): OneDoClearSigningInfo | undefined => {
  if (!transaction?.txParams?.data) {
    return undefined;
  }

  const transactionSender = transaction.txParams.from;
  if (!isAddress(transactionSender) || !isAddress(transaction.txParams.to)) {
    return undefined;
  }

  const targetAddress = transaction.txParams.to;

  if (options.allowWalletNativeTransferCalldata) {
    const walletNativeTransfer = parseWalletNativeTransferExecution(
      transaction.txParams.data,
      targetAddress,
      transactionSender,
    );
    if (walletNativeTransfer) {
      return withDescriptor(
        {
          title: walletNativeTransfer.title,
          subtitle: 'ERC-7730 clear signing',
          rows: walletNativeTransfer.rows,
          advancedRows: walletNativeTransfer.advancedRows,
          warning: walletNativeTransfer.warning,
        },
        DESCRIPTORS.walletNativeTransfers,
      );
    }
  }

  const walletAddress = transactionSender;
  const isAccountRuntimeTarget =
    isSameAddress(targetAddress, walletAddress) ||
    isOneDo7702UpgradeAuthorization(targetAddress, transaction?.chainId);
  if (!isAccountRuntimeTarget) {
    return undefined;
  }

  if (
    !options.allowAccountRuntimeCalldata &&
    !options.hasOneDoDelegationContext &&
    !hasOneDoDelegationContext(transaction)
  ) {
    return undefined;
  }

  const rootUpdate = parseRuntimeAccessUpdate(
    transaction.txParams.data,
    Number(transaction.chainId),
  );
  if (rootUpdate) {
    return withDescriptor(
      {
        title: `${rootUpdate.action} ${rootUpdate.app}`,
        subtitle: 'ERC-7730 clear signing',
        rows: [
          addressRow('Wallet', walletAddress),
          row('Action', `${rootUpdate.action} app`),
          row('App', rootUpdate.app),
        ],
        advancedRows: [addressRow('App logic', rootUpdate.appAddress)],
      },
      DESCRIPTORS.accountRuntime,
    );
  }

  const runtimeExecution = parseRuntimeExecutionRows(
    transaction.txParams.data,
    walletAddress,
    Number(transaction.chainId),
  );
  if (runtimeExecution) {
    return withDescriptor(
      {
        title: runtimeExecution.title,
        subtitle: 'ERC-7730 clear signing',
        rows: runtimeExecution.rows,
        advancedRows: runtimeExecution.advancedRows,
        warning: runtimeExecution.warning,
      },
      DESCRIPTORS.accountRuntime,
    );
  }

  try {
    const parsed = ACCOUNT_RUNTIME_INTERFACE.parseTransaction({
      data: transaction.txParams.data,
    });
    if (parsed.name !== 'executeBatch') {
      return undefined;
    }

    const calls = parsed.args.calls as {
      target: string;
      value: BigNumber;
      data: string;
    }[];
    const updates = calls.flatMap((call) => {
      if (
        !isSameAddress(call.target, walletAddress) ||
        !call.value.eq(0) ||
        !call.data ||
        call.data.toLowerCase() === '0x'
      ) {
        return [];
      }

      const update = parseRuntimeAccessUpdate(
        call.data,
        Number(transaction.chainId),
      );
      return update ? [update] : [];
    });

    if (!updates.length) {
      return undefined;
    }

    return withDescriptor(
      {
        title:
          updates.length === 1
            ? `${updates[0].action} ${updates[0].app}`
            : 'Update 1Do app access',
        subtitle: 'ERC-7730 clear signing',
        rows: [
          addressRow('Wallet', walletAddress),
          ...updates.flatMap((update, index) => [
            row(`Action ${index + 1}`, `${update.action} ${update.app}`),
          ]),
        ],
        advancedRows: updates.map((update, index) =>
          addressRow(`App logic ${index + 1}`, update.appAddress),
        ),
      },
      DESCRIPTORS.accountRuntime,
    );
  } catch {
    return undefined;
  }
};
