import {
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  hashTypedData,
  isAddress,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import {
  HEGOTA_CHAIN_ID,
  postQuantumDigest,
  readPostQuantumPolicy,
  type PostQuantumPolicyOptions,
} from './post-quantum';

/** ERC-8112 fields presented to the user before creating a payment signature. */
export type PostQuantumPayment = {
  purpose?: 'redpacket' | 'gift';
  chainId: number;
  wallet: Address;
  asset: Address;
  to: Address;
  value: bigint;
  nonce: bigint;
  deadline: bigint;
  keyEpoch: bigint;
};

const UINT256_MAX = 2n ** 256n - 1n;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const NONCE_ABI = parseAbi([
  'function nftTransferNonce(address asset,uint256 tokenId) view returns (uint256)',
  'function tokenTransferNonce(address asset,address to) view returns (uint256)',
]);

type PaymentProvider = {
  request: (request: { method: string; params: unknown[] }) => Promise<unknown>;
};

/**
 * Check live state before presenting a payment. The caller must still obtain user approval
 * and recheck state when signing. Delegated accounts additionally require a
 * wallet-owned implementation pin and an ECDSA-disabled delegation indicator.
 * For direct accounts this only checks the current policy, not its immutability.
 * @param provider - Active chain provider.
 * @param input - Payment fields to validate.
 * @param expectedPublicKey - Public key selected in the unlocked wallet.
 * @param options - Deployment pins controlled by the wallet.
 */
export async function preflightPostQuantumPayment(
  provider: PaymentProvider,
  input: PostQuantumPayment,
  expectedPublicKey: Hex,
  options: PostQuantumPolicyOptions = {},
) {
  const payment = { ...input };
  const authorization = buildPostQuantumPaymentAuthorization(payment);
  const policy = await readPostQuantumPolicy(provider, payment.wallet, options);
  if (policy.ecdsaSigner.toLowerCase() !== ZERO_ADDRESS) {
    throw new Error('post_quantum_only_account_required');
  }
  if (policy.delegation && !policy.delegation.ecdsaDisabled) {
    throw new Error('post_quantum_protocol_ecdsa_still_enabled');
  }
  if (
    policy.key.toLowerCase() !== expectedPublicKey.toLowerCase() ||
    policy.keyEpoch !== payment.keyEpoch
  ) {
    throw new Error('post_quantum_payment_key_mismatch');
  }
  const [nonceResult, block] = await Promise.all([
    provider.request({
      method: 'eth_call',
      params: [
        {
          to: payment.wallet,
          data: encodeFunctionData({
            abi: NONCE_ABI,
            functionName:
              payment.purpose === 'gift'
                ? 'nftTransferNonce'
                : 'tokenTransferNonce',
            args:
              payment.purpose === 'gift'
                ? [payment.asset, payment.value]
                : [payment.asset, payment.to],
          }),
        },
        'latest',
      ],
    }),
    provider.request({
      method: 'eth_getBlockByNumber',
      params: ['latest', false],
    }),
  ]);
  if (typeof nonceResult !== 'string' || !/^0x[0-9a-f]+$/iu.test(nonceResult)) {
    throw new Error('post_quantum_payment_invalid_nonce_response');
  }
  const nonce = decodeFunctionResult({
    abi: NONCE_ABI,
    functionName:
      payment.purpose === 'gift' ? 'nftTransferNonce' : 'tokenTransferNonce',
    data: nonceResult as Hex,
  });
  if (nonce !== payment.nonce) {
    throw new Error('post_quantum_payment_nonce_mismatch');
  }
  if (
    !block ||
    typeof block !== 'object' ||
    !('timestamp' in block) ||
    typeof block.timestamp !== 'string' ||
    !/^0x[0-9a-f]+$/iu.test(block.timestamp)
  ) {
    throw new Error('post_quantum_payment_invalid_block');
  }
  if (payment.deadline !== 0n && BigInt(block.timestamp) >= payment.deadline) {
    throw new Error('post_quantum_payment_expired');
  }
  if (
    Number(await provider.request({ method: 'eth_chainId', params: [] })) !==
    HEGOTA_CHAIN_ID
  ) {
    throw new Error('post_quantum_hegota_only');
  }
  return authorization;
}

/**
 * Construct the ERC-8112 digest and account-bound digest from the same fields
 * that must be shown in the wallet confirmation. This helper does not sign or
 * check live account state, nonce, expiry, origin, or user approval.
 *
 * @param payment - Structured payment and current account epoch.
 */
export function buildPostQuantumPaymentAuthorization(
  payment: PostQuantumPayment,
) {
  if (payment.chainId !== HEGOTA_CHAIN_ID) {
    throw new Error('post_quantum_hegota_only');
  }
  for (const address of [payment.wallet, payment.asset, payment.to]) {
    if (!isAddress(address)) {
      throw new Error('invalid_payment_address');
    }
  }
  if (payment.wallet.toLowerCase() === ZERO_ADDRESS) {
    throw new Error('invalid_payment_address');
  }
  for (const value of [
    payment.value,
    payment.nonce,
    payment.deadline,
    payment.keyEpoch,
  ]) {
    if (typeof value !== 'bigint' || value < 0n || value > UINT256_MAX) {
      throw new Error('invalid_payment_integer');
    }
  }
  if (
    payment.purpose === 'gift' &&
    payment.asset.toLowerCase() === ZERO_ADDRESS
  ) {
    throw new Error('invalid_nft_asset');
  }
  const nft = payment.purpose === 'gift';
  const wallet = getAddress(payment.wallet);
  const typedData = {
    domain: {
      name: nft ? 'ERC8114 NFT Transfer' : 'ERC8112 Token Transfer',
      version: '1',
      chainId: payment.chainId,
      verifyingContract: wallet,
    },
    types: {
      [nft ? 'NFTTransferWithSig' : 'TokenTransferWithSig']: [
        { name: 'wallet', type: 'address' },
        { name: 'asset', type: 'address' },
        { name: 'to', type: 'address' },
        { name: nft ? 'tokenId' : 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: nft ? 'NFTTransferWithSig' : 'TokenTransferWithSig',
    message: {
      wallet,
      asset: getAddress(payment.asset),
      to: getAddress(payment.to),
      [nft ? 'tokenId' : 'value']: payment.value,
      nonce: payment.nonce,
      deadline: payment.deadline,
    },
  } as const;
  const authorizationHash = hashTypedData(typedData);
  return {
    typedData,
    authorizationHash,
    signingDigest: postQuantumDigest({
      wallet,
      chainId: payment.chainId,
      hash: authorizationHash,
      keyEpoch: payment.keyEpoch,
    }),
  };
}
