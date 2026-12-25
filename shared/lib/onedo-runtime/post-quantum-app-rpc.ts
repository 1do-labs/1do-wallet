import {
  decodeFunctionData,
  encodeFunctionData,
  parseAbi,
  getAddress,
  hashTypedData,
  type Address,
  type Hex,
  type Abi,
} from 'viem';
import { HEGOTA_CHAIN_ID } from './post-quantum';

export const PQ_APP_METHOD = 'onedo_signApp';
export const PQ_APP_APPROVAL = 'onedo_postQuantumApp';
export const PQ_SESSION_APP_DEPLOYMENT = {
  address: '0x0feB1C5FB425FD84215ee62DA0740A6e188F8551',
  codeHash:
    '0x594cc95586f12bfb152e896d9ca109ec9faf952c6560a8169530666fcf3ec682',
} as const;
type Field = { name: string; type: string };
const fields = (...values: string[]): Field[] =>
  values.map((value) => {
    const [name, type] = value.split(':');
    return { name, type };
  });
const domainFields = fields(
  'name:string',
  'version:string',
  'chainId:uint256',
  'verifyingContract:address',
);
const tokenOrder = fields(
  'nft:address',
  'tokenId:uint256',
  'erc20:address',
  'tokenAmount:uint256',
  'expiry:uint256',
  'nonce:uint256',
);
const nativeNftOrder = fields(
  'nft:address',
  'tokenId:uint256',
  'nativeAmount:uint256',
  'expiry:uint256',
  'nonce:uint256',
);
const nativeDexOrder = fields(
  'erc20:address',
  'nativeAmount:uint256',
  'tokenAmount:uint256',
  'expiry:uint256',
  'nonce:uint256',
);
const schemas: Record<string, { name: string; fields: Field[] }> = {
  TokenForTokenOrder: {
    name: 'Dex Order on 1Do',
    fields: fields(
      'tokenIn:address',
      'tokenOut:address',
      'amountIn:uint256',
      'amountOut:uint256',
      'expiry:uint256',
      'nonce:uint256',
    ),
  },
  NativeForTokenOrder: { name: 'Dex Order on 1Do', fields: nativeDexOrder },
  TokenForNativeOrder: { name: 'Dex Order on 1Do', fields: nativeDexOrder },
  NftForTokenOrder: { name: 'NFT Market Order on 1Do', fields: tokenOrder },
  TokenForNftOrder: { name: 'NFT Market Order on 1Do', fields: tokenOrder },
  NftForNativeOrder: {
    name: 'NFT Market Order on 1Do',
    fields: nativeNftOrder,
  },
  NativeForNftOrder: {
    name: 'NFT Market Order on 1Do',
    fields: nativeNftOrder,
  },
  NftForNftOrder: {
    name: 'NFT Market Order on 1Do',
    fields: fields(
      'giveNft:address',
      'giveTokenId:uint256',
      'wantNft:address',
      'wantTokenId:uint256',
      'expiry:uint256',
      'nonce:uint256',
    ),
  },
  WillPlan: {
    name: 'Will Plan on 1Do',
    fields: fields(
      'expiresAt:uint256',
      'timeUnlock:uint256',
      'executorFeeBps:uint256',
      'triggerMode:uint8',
      'willVersion:uint256',
      'beneficiaries:Beneficiary[]',
    ),
  },
};
const beneficiaryFields = fields('addr:address', 'weight:uint256');

// Only the cancellation counterpart of a known order can be self-called.
function cancelAbi(domain: string): Abi {
  return Object.entries(schemas)
    .filter(([, schema]) => schema.name === domain)
    .map(([name, schema]) => ({
      type: 'function' as const,
      name: `cancelSigned${name}`,
      stateMutability: 'nonpayable' as const,
      inputs: [{ type: 'tuple', name: 'order', components: schema.fields }],
      outputs: [],
    }));
}

export const PQ_MANAGED_APPS = [
  {
    name: 'DEX',
    address: '0x5E9d62a5B9E6607A6F7203fBdEc6097143a4718A',
    codeHash:
      '0x281d83b66f21f4345d7e4b970be08055684ee6599900a138f0e2c5320d174f72',
    abi: cancelAbi('Dex Order on 1Do'),
  },
  {
    name: 'NFTMarket',
    address: '0x0c5D744Bca354Dfd274EaB02C1562018d6d1892D',
    codeHash:
      '0x49acae336e107d7250c5520ab94ee521d8ae91b271aaf0b026c4ee6b4e92bc8c',
    abi: cancelAbi('NFT Market Order on 1Do'),
  },
  {
    name: 'Will',
    address: '0x8cFd90a5D6A66f6f402E8E6006c33777E52FfdeC',
    codeHash:
      '0x2542d1391e5f5185d73d4aafb81aff6134555579009311a89afb6c3bcf665ba1',
    abi: parseAbi([
      'function configureInactivity(uint256 inactiveDelay,uint256 gracePeriod)',
      'function ping()',
      'function resetWill()',
    ]),
  },
] as const;

const nativeAsset = '0x0000000000000000000000000000000000000000';
const buyerDexAbi = parseAbi([
  'function fillSignedTokenForNativeOrderAsBuyer((address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature) payable',
  'function fillSignedNativeForTokenOrderAsBuyer((address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature)',
  'function fillSignedTokenForTokenOrderAsBuyer((address tokenIn,address tokenOut,uint256 amountIn,uint256 amountOut,uint256 expiry,uint256 nonce) order,bytes makerSignature)',
]);
const buyerNftAbi = parseAbi([
  'function fillSignedNftForNativeOrderAsBuyer((address nft,uint256 tokenId,uint256 nativeAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature) payable',
  'function fillSignedNativeForNftOrderAsBuyer((address nft,uint256 tokenId,uint256 nativeAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature)',
  'function fillSignedNftForTokenOrderAsBuyer((address nft,uint256 tokenId,address erc20,uint256 tokenAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature)',
  'function fillSignedTokenForNftOrderAsBuyer((address nft,uint256 tokenId,address erc20,uint256 tokenAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature)',
  'function fillSignedNftForNftOrderAsBuyer((address giveNft,uint256 giveTokenId,address wantNft,uint256 wantTokenId,uint256 expiry,uint256 nonce) order,bytes makerSignature)',
]);
export const PQ_BUYER_APPS = [
  {
    name: 'DEX',
    address: PQ_MANAGED_APPS[0].address,
    codeHash: PQ_MANAGED_APPS[0].codeHash,
    abi: buyerDexAbi,
  },
  {
    name: 'NFTMarket',
    address: PQ_MANAGED_APPS[1].address,
    codeHash: PQ_MANAGED_APPS[1].codeHash,
    abi: buyerNftAbi,
  },
] as const;

function managementAction(app: Address, data: Hex) {
  const target = PQ_MANAGED_APPS.find((item) => item.address === app);
  if (!target) {
    throw new Error('unsupported_app_deployment');
  }
  const { abi } = target;
  const { functionName, args } = decodeFunctionData({ abi, data });
  if (encodeFunctionData({ abi, functionName, args }) !== data) {
    throw new Error('invalid_management_data');
  }
  const rows = [
    ['Application', target.name],
    ['Action', functionName],
  ];
  if (functionName === 'configureInactivity') {
    rows.push(
      ['Inactivity delay (seconds)', String(args?.[0])],
      ['Grace period (seconds)', String(args?.[1])],
    );
  } else if (functionName.startsWith('cancelSigned')) {
    for (const [label, value] of Object.entries(object(args?.[0]))) {
      rows.push([label, String(value)]);
    }
  } else if (functionName === 'resetWill') {
    rows.push(['Effect', 'Invalidate all plans for the current Will version']);
  }
  return rows;
}

/**
 * Describe canonical management calldata using the same schemas as signing.
 * @param app - Pinned Hegota application address.
 * @param data - Exact inner application calldata.
 * @param wallet - Account whose order is being cancelled.
 */
export function managementApprovalRows(
  app: Address,
  data: Hex,
  wallet: Address,
) {
  const validated = managementAction(app, data);
  const target = PQ_MANAGED_APPS.find((item) => item.address === app);
  if (!target) {
    throw new Error('unsupported_app_deployment');
  }
  const { functionName, args } = decodeFunctionData({ abi: target.abi, data });
  if (functionName === 'resetWill') {
    return [
      ['Application', target.name],
      ['Action', 'Reset Will'],
      [
        'Effect',
        'Invalidate every plan for the current Will version, including plans not stored by 1Do. This does not transfer assets.',
      ],
    ];
  }
  if (!functionName.startsWith('cancelSigned')) {
    return validated;
  }
  const primaryType = functionName.slice('cancelSigned'.length);
  const schema = schemas[primaryType];
  const message = object(args?.[0]);
  const orderHash = hashTypedData({
    domain: {
      name: schema.name,
      version: '1',
      chainId: HEGOTA_CHAIN_ID,
      verifyingContract: wallet,
    },
    types: { [primaryType]: schema.fields },
    primaryType,
    message,
  });
  const labels: Record<string, string> = {
    tokenIn: 'Sell token',
    tokenOut: 'Receive token',
    amountIn: 'Sell amount (smallest units)',
    amountOut: 'Receive amount (smallest units)',
    erc20: 'Token address',
    tokenAmount: 'Token amount (smallest units)',
    nativeAmount: 'ETH amount (wei)',
    nft: 'NFT collection',
    tokenId: 'Token ID',
    giveNft: 'Sell NFT collection',
    giveTokenId: 'Sell token ID',
    wantNft: 'Receive NFT collection',
    wantTokenId: 'Receive token ID',
    expiry: 'Order expiry (Unix seconds)',
    nonce: 'Order nonce',
  };
  return [
    ['Application', target.name],
    ['Action', 'Cancel order'],
    ['Order type', primaryType],
    ['Order hash', orderHash],
    ...Object.entries(message).map(([name, value]) => [
      labels[name] ?? name,
      String(value),
    ]),
    [
      'Effect',
      'Cancel this order without transferring assets. Other orders remain unchanged.',
    ],
  ];
}
function buyerAction(app: Address, data: Hex) {
  const target = PQ_BUYER_APPS.find((item) => item.address === app);
  if (!target) {
    throw new Error('unsupported_buyer_app');
  }
  const { abi } = target;
  const { functionName, args } = decodeFunctionData({ abi, data });
  if (
    encodeFunctionData({ abi, functionName, args }) !== data ||
    args[1] === '0x'
  ) {
    throw new Error('invalid_buyer_data');
  }
  const order = object(args[0]);
  const rows: string[][] = [
    ['Application', target.name],
    ['Action', functionName],
  ];
  Object.entries(order).forEach(([key, value]) =>
    rows.push([key, String(value)]),
  );
  const payment = (
    kind: 'token' | 'nft' | 'native',
    asset: unknown,
    amount: unknown,
  ) => ({
    functionName,
    rows,
    expiry: String(order.expiry),
    kind,
    asset: address(asset),
    amount: String(amount),
  });
  switch (functionName) {
    case 'fillSignedTokenForTokenOrderAsBuyer':
      return payment('token', order.tokenOut, order.amountOut);
    case 'fillSignedNativeForTokenOrderAsBuyer':
    case 'fillSignedNftForTokenOrderAsBuyer':
      return payment('token', order.erc20, order.tokenAmount);
    case 'fillSignedTokenForNftOrderAsBuyer':
    case 'fillSignedNativeForNftOrderAsBuyer':
      return payment('nft', order.nft, order.tokenId);
    case 'fillSignedNftForNftOrderAsBuyer':
      return payment('nft', order.wantNft, order.wantTokenId);
    case 'fillSignedTokenForNativeOrderAsBuyer':
    case 'fillSignedNftForNativeOrderAsBuyer':
      return payment('native', nativeAsset, order.nativeAmount);
    default:
      throw new Error('invalid_buyer_data');
  }
}
export type AppTypedData = {
  domain: {
    name: string;
    version: string;
    chainId: number;
    verifyingContract: Address;
  };
  types: Record<string, Field[]>;
  primaryType: string;
  message: Record<string, unknown>;
};
export type AppRequest = {
  kind: 'app';
  chainId: number;
  wallet: Address;
  typedData: AppTypedData;
};
export type SessionTerms = {
  payee: Address;
  token: Address;
  spendLimit: string;
  sessionExpiresAt: string;
};
export type SessionGrantWire = SessionTerms & {
  sessionKey: Address;
  salt: Hex;
};
export type CreateSessionRequest = {
  kind: 'create-session';
  chainId: number;
  wallet: Address;
  terms: SessionTerms;
};
export type SignSessionRequest = {
  kind: 'sign-session';
  chainId: number;
  wallet: Address;
  grant: SessionGrantWire;
  selfSig: Hex;
  keyId: string;
  publicKey: Hex;
  nonce: Hex;
  newTotalPaid: string;
};
export type RevokeSessionRequest = {
  kind: 'revoke-session';
  chainId: number;
  wallet: Address;
  sessionId: Hex;
  deadline: string;
};
export type SetAppEnabledRequest = {
  kind: 'set-app-enabled';
  chainId: number;
  wallet: Address;
  app: Address;
  enabled: boolean;
  deadline: string;
};
export type PostQuantumAppRequest =
  | {
      kind: 'manage-app';
      chainId: number;
      wallet: Address;
      app: Address;
      data: Hex;
      deadline: string;
    }
  | {
      kind: 'buyer-execution';
      chainId: number;
      wallet: Address;
      app: Address;
      target: Address;
      data: Hex;
      asset: Address;
      pullKind: 'token' | 'nft' | 'native';
      amountOrTokenId: string;
      deadline: string;
      decoded: ReturnType<typeof buyerAction>;
    }
  | AppRequest
  | CreateSessionRequest
  | SignSessionRequest
  | RevokeSessionRequest
  | SetAppEnabledRequest;
export type PostQuantumAppApproval = PostQuantumAppRequest & {
  keyEpoch: string;
  accountPublicKey: Hex;
};
export type CreatedSession = {
  grant: SessionGrantWire;
  selfSig: Hex;
  keyId: string;
  publicKey: Hex;
  nonce: Hex;
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('invalid_app_request');
  }
  return value as Record<string, unknown>;
}
function exact(value: Record<string, unknown>, names: string[]) {
  if (
    Object.keys(value).length !== names.length ||
    names.some((name) => !(name in value))
  ) {
    throw new Error('invalid_app_fields');
  }
}
function address(value: unknown): Address {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{40}$/iu.test(value)) {
    throw new Error('invalid_app_address');
  }
  return getAddress(value);
}
function uint(value: unknown, bits = 256): string {
  if (
    (typeof value !== 'string' && typeof value !== 'number') ||
    !/^(0|[1-9][0-9]{0,77})$/u.test(String(value))
  ) {
    throw new Error('invalid_app_integer');
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error('invalid_app_integer');
  }
  const result = BigInt(value);
  if (result >= 2n ** BigInt(bits)) {
    throw new Error('invalid_app_integer');
  }
  return result.toString();
}
function hex(value: unknown, bytes: number): Hex {
  if (
    typeof value !== 'string' ||
    !/^0x[0-9a-f]+$/iu.test(value) ||
    value.length !== 2 + bytes * 2
  ) {
    throw new Error('invalid_app_bytes');
  }
  return value.toLowerCase() as Hex;
}
function terms(value: unknown): SessionTerms {
  const source = object(value);
  exact(source, ['payee', 'token', 'spendLimit', 'sessionExpiresAt']);
  const result = {
    payee: address(source.payee),
    token: address(source.token),
    spendLimit: uint(source.spendLimit),
    sessionExpiresAt: uint(source.sessionExpiresAt),
  };
  if (/^0x0{40}$/iu.test(result.payee) || result.spendLimit === '0') {
    throw new Error('invalid_session_terms');
  }
  return result;
}
function grant(value: unknown): SessionGrantWire {
  const source = object(value);
  exact(source, [
    'payee',
    'token',
    'spendLimit',
    'sessionExpiresAt',
    'sessionKey',
    'salt',
  ]);
  return {
    ...terms({
      payee: source.payee,
      token: source.token,
      spendLimit: source.spendLimit,
      sessionExpiresAt: source.sessionExpiresAt,
    }),
    sessionKey: address(source.sessionKey),
    salt: hex(source.salt, 32),
  };
}

/**
 * Parse a fixed business schema. The website cannot supply a signing digest.
 * @param input
 */
export function parseAppRequest(input: unknown): PostQuantumAppRequest {
  const source = object(input);
  const wallet = address(source.wallet);
  if (source.chainId !== HEGOTA_CHAIN_ID) {
    throw new Error('post_quantum_hegota_only');
  }
  const common = { chainId: HEGOTA_CHAIN_ID, wallet };
  if (source.kind === 'manage-app') {
    exact(source, ['kind', 'chainId', 'wallet', 'app', 'data', 'deadline']);
    const app = address(source.app);
    if (
      typeof source.data !== 'string' ||
      !/^0x[0-9a-f]{8,392}$/iu.test(source.data)
    ) {
      throw new Error('invalid_management_data');
    }
    const data = source.data.toLowerCase() as Hex;
    managementAction(app, data);
    return {
      ...common,
      kind: 'manage-app',
      app,
      data,
      deadline: uint(source.deadline),
    };
  }
  if (source.kind === 'buyer-execution') {
    exact(source, [
      'kind',
      'chainId',
      'wallet',
      'app',
      'target',
      'data',
      'asset',
      'pullKind',
      'amountOrTokenId',
      'deadline',
    ]);
    const app = address(source.app);
    const target = address(source.target);
    const asset = address(source.asset);
    if (target === wallet || target === nativeAsset) {
      throw new Error('invalid_buyer_target');
    }
    if (
      typeof source.data !== 'string' ||
      !/^0x[0-9a-f]+$/iu.test(source.data) ||
      source.data.length > 2 + 32768 * 2
    ) {
      throw new Error('invalid_buyer_data');
    }
    const data = source.data.toLowerCase() as Hex;
    const decoded = buyerAction(app, data);
    const amountOrTokenId = uint(source.amountOrTokenId);
    if (
      decoded.kind !== source.pullKind ||
      asset !== decoded.asset ||
      decoded.amount !== amountOrTokenId ||
      (decoded.kind !== 'native' && asset === nativeAsset)
    ) {
      throw new Error('invalid_buyer_pull');
    }
    return {
      ...common,
      kind: 'buyer-execution',
      app,
      target,
      data,
      asset,
      pullKind: decoded.kind,
      amountOrTokenId,
      deadline: uint(source.deadline),
      decoded,
    };
  }
  if (source.kind === 'set-app-enabled') {
    exact(source, ['kind', 'chainId', 'wallet', 'app', 'enabled', 'deadline']);
    if (typeof source.enabled !== 'boolean') {
      throw new Error('invalid_app_enabled');
    }
    return {
      ...common,
      kind: 'set-app-enabled',
      app: address(source.app),
      enabled: source.enabled,
      deadline: uint(source.deadline),
    };
  }
  if (source.kind === 'create-session') {
    exact(source, ['kind', 'chainId', 'wallet', 'terms']);
    return { ...common, kind: 'create-session', terms: terms(source.terms) };
  }
  if (source.kind === 'sign-session') {
    exact(source, [
      'kind',
      'chainId',
      'wallet',
      'grant',
      'selfSig',
      'keyId',
      'publicKey',
      'nonce',
      'newTotalPaid',
    ]);
    if (typeof source.keyId !== 'string' || source.keyId.length > 128) {
      throw new Error('invalid_session_key');
    }
    return {
      ...common,
      kind: 'sign-session',
      grant: grant(source.grant),
      selfSig: hex(source.selfSig, 6772),
      keyId: source.keyId,
      publicKey: hex(source.publicKey, 40),
      nonce: hex(source.nonce, 32),
      newTotalPaid: uint(source.newTotalPaid),
    };
  }
  if (source.kind === 'revoke-session') {
    exact(source, ['kind', 'chainId', 'wallet', 'sessionId', 'deadline']);
    return {
      ...common,
      kind: 'revoke-session',
      sessionId: hex(source.sessionId, 32),
      deadline: uint(source.deadline),
    };
  }
  exact(source, ['kind', 'chainId', 'wallet', 'typedData']);
  if (source.kind !== 'app') {
    throw new Error('invalid_app_kind');
  }
  const typed = object(source.typedData);
  exact(typed, ['domain', 'types', 'primaryType', 'message']);
  if (
    typeof typed.primaryType !== 'string' ||
    !Object.hasOwn(schemas, typed.primaryType)
  ) {
    throw new Error('unsupported_app_schema');
  }
  const schema = schemas[typed.primaryType];
  const domain = object(typed.domain);
  exact(domain, ['name', 'version', 'chainId', 'verifyingContract']);
  if (
    domain.name !== schema.name ||
    domain.version !== '1' ||
    Number(domain.chainId) !== HEGOTA_CHAIN_ID ||
    address(domain.verifyingContract) !== wallet
  ) {
    throw new Error('invalid_app_domain');
  }
  const types: Record<string, Field[]> = { [typed.primaryType]: schema.fields };
  if (typed.primaryType === 'WillPlan') {
    types.Beneficiary = beneficiaryFields;
  }
  const suppliedTypes = object(typed.types);
  const expectedTypes = { ...types, EIP712Domain: domainFields };
  const suppliedNames = Object.keys(suppliedTypes).sort();
  const expectedNames = Object.keys(
    suppliedTypes.EIP712Domain ? expectedTypes : types,
  ).sort();
  if (JSON.stringify(suppliedNames) !== JSON.stringify(expectedNames)) {
    throw new Error('invalid_app_types');
  }
  for (const name of suppliedNames) {
    if (
      JSON.stringify(suppliedTypes[name]) !==
      JSON.stringify(expectedTypes[name as keyof typeof expectedTypes])
    ) {
      throw new Error('invalid_app_types');
    }
  }
  const normalize = (
    value: unknown,
    definition: Field[],
  ): Record<string, unknown> => {
    const message = object(value);
    exact(
      message,
      definition.map((field) => field.name),
    );
    return Object.fromEntries(
      definition.map((field) => {
        const item = message[field.name];
        if (field.type === 'Beneficiary[]') {
          if (!Array.isArray(item) || item.length === 0 || item.length > 128) {
            throw new Error('invalid_beneficiaries');
          }
          return [
            field.name,
            item.map((entry) => normalize(entry, beneficiaryFields)),
          ];
        }
        return [
          field.name,
          field.type === 'address'
            ? address(item)
            : uint(item, field.type === 'uint8' ? 8 : 256),
        ];
      }),
    );
  };
  const message = normalize(typed.message, schema.fields);
  if (
    typed.primaryType === 'WillPlan' &&
    (BigInt(message.executorFeeBps as string) > 100n ||
      BigInt(message.triggerMode as string) > 1n)
  ) {
    throw new Error('invalid_will_terms');
  }
  const typedData: AppTypedData = {
    domain: {
      name: schema.name,
      version: '1',
      chainId: HEGOTA_CHAIN_ID,
      verifyingContract: wallet,
    },
    types,
    primaryType: typed.primaryType,
    message,
  };
  appRequestDigest(typedData);
  return { ...common, kind: 'app', typedData };
}

export function appRequestDigest(typedData: AppTypedData): Hex {
  return hashTypedData(typedData);
}

/**
 * Build readable values from the same immutable request used for signing.
 * @param request
 */
export function appApprovalRows(request: PostQuantumAppApproval): string[][] {
  const rows = [
    ['Account', request.wallet],
    ['Operation', request.kind],
    ['Key epoch', request.keyEpoch],
  ];
  if (request.kind === 'app') {
    rows.push(
      ['Application', request.typedData.domain.name],
      ['Message type', request.typedData.primaryType],
    );
    for (const [name, value] of Object.entries(request.typedData.message)) {
      if (Array.isArray(value)) {
        value.forEach((entry, index) =>
          Object.entries(object(entry)).forEach(([key, item]) =>
            rows.push([`${name} ${index + 1} ${key}`, String(item)]),
          ),
        );
      } else {
        rows.push([name, String(value)]);
      }
    }
  } else if (request.kind === 'create-session') {
    Object.entries(request.terms).forEach(([name, value]) =>
      rows.push([name, value]),
    );
  } else if (request.kind === 'sign-session') {
    Object.entries(request.grant).forEach(([name, value]) =>
      rows.push([name, value]),
    );
    rows.push(['Cumulative payment in smallest units', request.newTotalPaid]);
  } else if (request.kind === 'manage-app') {
    rows.push(
      ['Application address', request.app],
      ...managementApprovalRows(request.app, request.data, request.wallet),
      ['Expires at', request.deadline],
    );
  } else if (request.kind === 'buyer-execution') {
    rows.push(
      ['Application address', request.app],
      ['Maker account', request.target],
      ...request.decoded.rows,
      ['Payment asset', request.pullKind === 'native' ? 'ETH' : request.asset],
      ['Payment type', request.pullKind],
      [
        {
          native: 'ETH amount (wei)',
          token: 'Maximum token amount',
          nft: 'Token ID',
        }[request.pullKind],
        request.amountOrTokenId,
      ],
      ['Expires at', request.deadline],
    );
  } else if (request.kind === 'set-app-enabled') {
    rows.push(
      [
        'Application',
        PQ_MANAGED_APPS.find((app) => app.address === request.app)?.name ??
          'SessionPay',
      ],
      ['Application address', request.app],
      [
        'Action',
        request.enabled ? 'Enable application' : 'Disable application',
      ],
      ['Expires at', request.deadline],
    );
  } else {
    rows.push(
      ['Session ID', request.sessionId],
      ['Expires at', request.deadline],
    );
  }
  return rows;
}
