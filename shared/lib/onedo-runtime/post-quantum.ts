import {
  concatHex,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  hashTypedData,
  hexToBytes,
  keccak256,
  parseAbi,
  recoverAddress,
  size,
  sliceHex,
  type Address,
  type Hex,
} from 'viem';
import { migrationPin } from './pq-migration';

export const HEGOTA_CHAIN_ID = 702633016;
export const PQ_SIGNATURE_BYTES = 6772;
export const PQ_SESSION_ENVELOPE_BYTES = 6844;
export const STANDARD_SIGNING_REQUEST_LIMIT = 130687;
export const AUTOMATED_SIGNING_REQUEST_LIMIT = 33981680;
export const PQ_PARAMETER_SET = 'leanSPHINCS:160-v1';
export const PQ_ACCOUNT_DOMAIN_NAME = '1do PostQuantum Account';
const publicKeyAbi = parseAbi([
  'function postQuantumPublicKey() view returns (bytes32 seed,bytes32 root,uint256 keyEpoch)',
  'function erc7913Signer() view returns (bytes)',
  'function verifier() view returns (address)',
  'function ecdsaSigner() view returns (address)',
  'function acceptsEitherSignature() view returns (bool)',
]);

export function postQuantumERC7913Signer(verifier: Address, key: Hex): Hex {
  validatePostQuantumPublicKey(key);
  if (!/^0x[0-9a-f]{40}$/iu.test(verifier) || /^0x0{40}$/iu.test(verifier)) {
    throw new Error('invalid_post_quantum_verifier');
  }
  return concatHex([getAddress(verifier), key]).toLowerCase() as Hex;
}

function requireDirectCode(code: unknown) {
  if (
    typeof code !== 'string' ||
    !/^0x(?:[0-9a-f]{2})+$/iu.test(code) ||
    /^0xef01/iu.test(code)
  ) {
    throw new Error('post_quantum_direct_account_required');
  }
}

type PolicyProvider = {
  request: (request: { method: string; params: unknown[] }) => Promise<unknown>;
};

/** Wallet-owned deployment pin. Never populate this from a dapp request. */
export type PostQuantumPolicyOptions = {
  delegatedImplementation?: { address: Address; codeHash: Hex };
};

const delegatedPolicyAbi = parseAbi([
  'function delegatedAccount() view returns (address)',
  'function implementation() view returns (address)',
]);

async function readDelegatedContext(
  provider: PolicyProvider,
  wallet: Address,
  code: unknown,
  options: PostQuantumPolicyOptions,
) {
  const pin = options.delegatedImplementation
    ? { ...options.delegatedImplementation }
    : await migrationPin(provider, wallet, code);
  if (!pin) {
    requireDirectCode(code);
    return undefined;
  }
  if (
    typeof code !== 'string' ||
    !/^0xef010[01][0-9a-f]{40}$/iu.test(code) ||
    !/^0x[0-9a-f]{40}$/iu.test(pin.address) ||
    !/^0x[0-9a-f]{64}$/iu.test(pin.codeHash) ||
    code.slice(8).toLowerCase() !== pin.address.slice(2).toLowerCase()
  ) {
    throw new Error('post_quantum_delegation_mismatch');
  }
  const runtime = await provider.request({
    method: 'eth_getCode',
    params: [pin.address, 'latest'],
  });
  requireDirectCode(runtime);
  if (keccak256(runtime as Hex).toLowerCase() !== pin.codeHash.toLowerCase()) {
    throw new Error('post_quantum_delegate_code_mismatch');
  }
  const readAddress = async (
    functionName: 'delegatedAccount' | 'implementation',
  ) =>
    decodeFunctionResult({
      abi: delegatedPolicyAbi,
      functionName,
      data: (await provider.request({
        method: 'eth_call',
        params: [
          {
            to: wallet,
            data: encodeFunctionData({ abi: delegatedPolicyAbi, functionName }),
          },
          'latest',
        ],
      })) as Hex,
    });
  const [boundAccount, implementation] = await Promise.all([
    readAddress('delegatedAccount'),
    readAddress('implementation'),
  ]);
  if (
    boundAccount.toLowerCase() !== wallet.toLowerCase() ||
    implementation.toLowerCase() !== pin.address.toLowerCase()
  ) {
    throw new Error('post_quantum_delegate_binding_mismatch');
  }
  return {
    implementation,
    ecdsaDisabled: code.slice(0, 8).toLowerCase() === '0xef0101',
  };
}
export async function readPostQuantumAccountPublicKey(
  provider: PolicyProvider,
  wallet: Address,
): Promise<Hex> {
  return (await readPostQuantumPolicy(provider, wallet)).key;
}

export async function readPostQuantumPolicy(
  provider: PolicyProvider,
  wallet: Address,
  options: PostQuantumPolicyOptions = {},
) {
  if (!/^0x[0-9a-f]{40}$/iu.test(wallet)) {
    throw new Error('invalid_post_quantum_account_address');
  }
  const chainId = await provider.request({ method: 'eth_chainId', params: [] });
  requireHegota(Number(chainId));
  const code = await provider.request({
    method: 'eth_getCode',
    params: [wallet, 'latest'],
  });
  const delegation = await readDelegatedContext(
    provider,
    wallet,
    code,
    options,
  );
  const read = (
    functionName:
      | 'postQuantumPublicKey'
      | 'erc7913Signer'
      | 'verifier'
      | 'ecdsaSigner'
      | 'acceptsEitherSignature',
  ) =>
    provider.request({
      method: 'eth_call',
      params: [
        {
          to: wallet,
          data: encodeFunctionData({ abi: publicKeyAbi, functionName }),
        },
        'latest',
      ],
    }) as Promise<Hex>;
  const [data, signerData, verifierData, cosignerData] = await Promise.all([
    read('postQuantumPublicKey'),
    read('erc7913Signer'),
    read('verifier'),
    read('ecdsaSigner'),
  ]);
  const [seed, root, keyEpoch] = decodeFunctionResult({
    abi: publicKeyAbi,
    functionName: 'postQuantumPublicKey',
    data,
  });
  if (
    !/^0x[0-9a-f]{40}0{24}$/iu.test(seed) ||
    !/^0x[0-9a-f]{40}0{24}$/iu.test(root)
  ) {
    throw new Error('invalid_post_quantum_public_key');
  }
  const key = concatHex([sliceHex(seed, 0, 20), sliceHex(root, 0, 20)]);
  const verifier = decodeFunctionResult({
    abi: publicKeyAbi,
    functionName: 'verifier',
    data: verifierData,
  });
  const signer = decodeFunctionResult({
    abi: publicKeyAbi,
    functionName: 'erc7913Signer',
    data: signerData,
  });
  if (signer !== postQuantumERC7913Signer(verifier, key)) {
    throw new Error('post_quantum_signer_mismatch');
  }
  requireDirectCode(
    await provider.request({
      method: 'eth_getCode',
      params: [verifier, 'latest'],
    }),
  );
  const ecdsaSigner = decodeFunctionResult({
    abi: publicKeyAbi,
    functionName: 'ecdsaSigner',
    data: cosignerData,
  });
  let acceptsEitherSignature = false;
  if (!/^0x0{40}$/iu.test(ecdsaSigner)) {
    // Only an explicit on-chain opt-in permits a single signature on a two-key account.
    const result = await read('acceptsEitherSignature').catch(
      (error: unknown) => {
        if (
          typeof error === 'object' &&
          error &&
          'data' in error &&
          error.data === '0x'
        ) {
          return '0x' as const;
        }
        throw error;
      },
    );
    if (result !== '0x') {
      acceptsEitherSignature = decodeFunctionResult({
        abi: publicKeyAbi,
        functionName: 'acceptsEitherSignature',
        data: result,
      });
    }
  }
  if (
    delegation &&
    code !==
      (await provider.request({
        method: 'eth_getCode',
        params: [wallet, 'latest'],
      }))
  ) {
    throw new Error('post_quantum_delegation_changed');
  }
  requireHegota(
    Number(await provider.request({ method: 'eth_chainId', params: [] })),
  );
  return {
    key,
    keyEpoch,
    verifier,
    ecdsaSigner,
    acceptsEitherSignature,
    ...(delegation ? { delegation } : {}),
  };
}

/**
 * Validate both the active provider policy and the typed data before reserving a signing request.
 * @param provider
 * @param input
 * @param digest
 * @param ecdsaSignature
 */
export async function prepareOwnerProof(
  provider: PolicyProvider,
  input: OwnerAuthorization,
  digest: Hex,
  ecdsaSignature?: Hex,
) {
  const policy = await readPostQuantumPolicy(provider, input.wallet);
  if (
    input.keyEpoch !== policy.keyEpoch ||
    postQuantumDigest(input) !== digest
  ) {
    throw new Error('post_quantum_stale_authorization');
  }
  const hasEcdsa = !/^0x0{40}$/iu.test(policy.ecdsaSigner);
  if (
    !policy.acceptsEitherSignature &&
    hasEcdsa !== (ecdsaSignature !== undefined)
  ) {
    throw new Error('post_quantum_policy_mismatch');
  }
  if (ecdsaSignature !== undefined) {
    await requireHybridCosignature(policy.ecdsaSigner, digest, ecdsaSignature);
  }
  const signature = policy.acceptsEitherSignature ? ecdsaSignature : undefined;
  return {
    publicKey: policy.key,
    signature,
    assemble: (proof: Hex) => {
      if (
        signature ||
        !isOwnerProof(proof) ||
        size(proof) !== PQ_SIGNATURE_BYTES
      ) {
        throw new Error('post_quantum_policy_mismatch');
      }
      return ecdsaSignature
        ? hybridOwnerSignature(ecdsaSignature, proof)
        : proof;
    },
  };
}

export type PostQuantumKeyPurpose = 'account' | 'session';

export type PostQuantumSessionBinding = {
  wallet: Address;
  sessionId: Hex;
  nonce: Hex;
  keyEpoch: string;
  selfSig: Hex;
  grant: {
    sessionKey: Address;
    payee: Address;
    token: Address;
    spendLimit: string;
    sessionExpiresAt: string;
    salt: Hex;
  };
};

export type PostQuantumKeyMetadata = {
  id: string;
  parameterSet: typeof PQ_PARAMETER_SET;
  profile: 'STANDARD';
  purpose: PostQuantumKeyPurpose;
  chainId: number;
  publicKey: string;
  requestCount: number;
  boundAddress?: string;
  sessionBinding?: PostQuantumSessionBinding;
  createdAt: number;
};

export function parsePostQuantumDigest(digest: Hex) {
  if (!/^0x[0-9a-f]{64}$/iu.test(digest)) {
    throw new Error('invalid_post_quantum_digest');
  }
  return hexToBytes(digest);
}

export function requireHegota(chainId: number) {
  if (chainId !== HEGOTA_CHAIN_ID) {
    throw new Error('post_quantum_hegota_only');
  }
}

export function validatePostQuantumPublicKey(publicKey: Hex) {
  if (
    !/^0x[0-9a-f]{80}$/iu.test(publicKey) ||
    /^0+$/u.test(publicKey.slice(2, 42)) ||
    /^0+$/u.test(publicKey.slice(42))
  ) {
    throw new Error('invalid_post_quantum_public_key');
  }
}

export function postQuantumSessionKey(publicKey: Hex, nonce: Hex) {
  validatePostQuantumPublicKey(publicKey);
  if (!/^0x[0-9a-f]{64}$/iu.test(nonce)) {
    throw new Error('invalid_session_nonce');
  }
  return {
    sessionKey: getAddress(sliceHex(keccak256(publicKey), 12)),
    salt: keccak256(concatHex([publicKey, nonce])),
  };
}

export function postQuantumSessionEnvelope(
  publicKey: Hex,
  nonce: Hex,
  signature: Hex,
): Hex {
  postQuantumSessionKey(publicKey, nonce);
  if (
    !/^0x[0-9a-f]+$/iu.test(signature) ||
    size(signature) !== PQ_SIGNATURE_BYTES
  ) {
    throw new Error('invalid_post_quantum_signature');
  }
  return concatHex([publicKey, nonce, signature]);
}

export type OwnerAuthorization = {
  wallet: Address;
  chainId: number;
  hash: Hex;
  keyEpoch: bigint;
};

export function postQuantumDigest(input: OwnerAuthorization): Hex {
  return hashTypedData(buildPostQuantumOwnerTypedData(input));
}

export function buildPostQuantumOwnerTypedData(input: OwnerAuthorization) {
  requireHegota(input.chainId);
  if (!/^0x[0-9a-f]{64}$/iu.test(input.hash) || input.keyEpoch < 0n) {
    throw new Error('invalid_post_quantum_authorization');
  }
  return {
    domain: {
      name: PQ_ACCOUNT_DOMAIN_NAME,
      version: '1',
      chainId: input.chainId,
      verifyingContract: input.wallet,
    },
    types: {
      PostQuantumAuthorization: [
        { name: 'hash', type: 'bytes32' },
        { name: 'keyEpoch', type: 'uint256' },
      ],
    },
    primaryType: 'PostQuantumAuthorization',
    message: { hash: input.hash, keyEpoch: input.keyEpoch },
  } as const;
}

export type PostQuantumExecution = {
  wallet: Address;
  target: Address;
  value: bigint;
  data: Hex;
  chainId: number;
  nonce: bigint;
  keyEpoch: bigint;
  deadline: bigint;
};

export function postQuantumExecutionDigest(input: PostQuantumExecution): Hex {
  return postQuantumDigest({ ...input, hash: postQuantumExecutionHash(input) });
}

export function postQuantumExecutionHash(input: PostQuantumExecution): Hex {
  requireHegota(input.chainId);
  if (
    input.value < 0n ||
    input.nonce < 0n ||
    input.deadline <= 0n ||
    input.keyEpoch < 0n ||
    !/^0x(?:[0-9a-f]{2})*$/iu.test(input.data) ||
    /^0x0{40}$/iu.test(input.target)
  ) {
    throw new Error('invalid_post_quantum_execution');
  }
  const hash = hashTypedData({
    domain: {
      name: '1do ExecuteWithSig',
      version: '1',
      chainId: input.chainId,
      verifyingContract: input.wallet,
    },
    types: {
      ExecuteWithSig: [
        { name: 'wallet', type: 'address' },
        { name: 'target', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'dataHash', type: 'bytes32' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'ExecuteWithSig',
    message: {
      wallet: input.wallet,
      target: input.target,
      value: input.value,
      dataHash: keccak256(input.data),
      nonce: input.nonce,
      deadline: input.deadline,
    },
  });
  return hash;
}

export function postQuantumExecutionCalldata(
  input: PostQuantumExecution,
  signature: Hex,
) {
  postQuantumExecutionDigest(input);
  if (!isOwnerProof(signature)) {
    throw new Error('invalid_post_quantum_signature');
  }
  return encodeFunctionData({
    abi: parseAbi([
      'function executeWithSig((address target,uint256 value,bytes data) call,uint256 deadline,bytes signature) payable returns (bytes)',
    ]),
    functionName: 'executeWithSig',
    args: [
      { target: input.target, value: input.value, data: input.data },
      input.deadline,
      signature,
    ],
  });
}

export function buildPostQuantumSessionGrantTypedData(
  wallet: Address,
  chainId: number,
  grant: {
    sessionKey: Address;
    payee: Address;
    token: Address;
    spendLimit: bigint;
    sessionExpiresAt: bigint;
    salt: Hex;
  },
) {
  requireHegota(chainId);
  return {
    domain: {
      name: 'Session Pay on 1Do',
      version: '2',
      chainId,
      verifyingContract: wallet,
    },
    types: {
      SessionGrant: [
        { name: 'sessionKey', type: 'address' },
        { name: 'payee', type: 'address' },
        { name: 'token', type: 'address' },
        { name: 'spendLimit', type: 'uint256' },
        { name: 'sessionExpiresAt', type: 'uint256' },
        { name: 'salt', type: 'bytes32' },
      ],
    },
    primaryType: 'SessionGrant' as const,
    message: grant,
  };
}

export function buildPostQuantumSettlementTypedData(
  wallet: Address,
  chainId: number,
  authorization: { sessionId: Hex; newTotalPaid: bigint },
  keyEpoch = 0n,
) {
  requireHegota(chainId);
  if (keyEpoch < 0n) {
    throw new Error('invalid_post_quantum_authorization');
  }
  const fields = [
    { name: 'sessionId', type: 'bytes32' },
    { name: 'newTotalPaid', type: 'uint256' },
  ];
  const message = {
    sessionId: authorization.sessionId,
    newTotalPaid: authorization.newTotalPaid,
  };
  return {
    domain: {
      name: 'Session Pay on 1Do',
      version: '2',
      chainId,
      verifyingContract: wallet,
    },
    types: {
      SettlementAuthorization:
        keyEpoch === 0n
          ? fields
          : [...fields, { name: 'keyEpoch', type: 'uint256' }],
    },
    primaryType: 'SettlementAuthorization' as const,
    message: keyEpoch === 0n ? message : { ...message, keyEpoch },
  };
}

export function enableHybridHash(
  wallet: Address,
  chainId: number,
  keyEpoch: bigint,
  ecdsaSigner: Address,
  deadline: bigint,
): Hex {
  requireHegota(chainId);
  if (keyEpoch < 0n || deadline <= 0n || /^0x0{40}$/iu.test(ecdsaSigner)) {
    throw new Error('invalid_hybrid_policy');
  }
  return hashTypedData({
    domain: {
      name: PQ_ACCOUNT_DOMAIN_NAME,
      version: '1',
      chainId,
      verifyingContract: wallet,
    },
    types: {
      EnableAlternativeSigner: [
        { name: 'ecdsaSigner', type: 'address' },
        { name: 'keyEpoch', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'EnableAlternativeSigner',
    message: { ecdsaSigner, keyEpoch, deadline },
  });
}

function isOwnerProof(signature: Hex) {
  return (
    /^0x(?:[0-9a-f]{2})+$/iu.test(signature) &&
    ([PQ_SIGNATURE_BYTES, PQ_SIGNATURE_BYTES + 65].includes(size(signature)) ||
      /^0x[0-9a-f]{128}1[bc]$/iu.test(signature))
  );
}

export async function requireHybridCosignature(
  ecdsaSigner: Address,
  digest: Hex,
  signature: Hex,
) {
  if (
    !/^0x[0-9a-f]{128}1[bc]$/iu.test(signature) ||
    !/^0x[0-9a-f]{64}$/iu.test(digest) ||
    BigInt(sliceHex(signature, 32, 64)) >
      0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n ||
    (await recoverAddress({ hash: digest, signature })).toLowerCase() !==
      ecdsaSigner.toLowerCase()
  ) {
    throw new Error('invalid_hybrid_cosignature');
  }
}

/**
 * Only the transaction encoder joins the proofs. ERC-1271 enforces the on-chain policy.
 * @param ecdsaSignature
 * @param pqSignature
 */
export function hybridOwnerSignature(
  ecdsaSignature: Hex,
  pqSignature: Hex,
): Hex {
  if (
    !/^0x[0-9a-f]{128}1[bc]$/iu.test(ecdsaSignature) ||
    !isOwnerProof(pqSignature) ||
    size(pqSignature) !== PQ_SIGNATURE_BYTES
  ) {
    throw new Error('invalid_hybrid_signature');
  }
  return concatHex([ecdsaSignature, pqSignature]);
}
export * from './post-quantum-messages';
