import { type Address, type Hex } from 'viem';
import { HEGOTA_CHAIN_ID } from './post-quantum';
import {
  buildPostQuantumPaymentAuthorization,
  type PostQuantumPayment,
} from './post-quantum-payment';

export const PQ_TRANSFER_METHOD = 'onedo_signTransfer';
export const PQ_PAYMENT_METHOD = 'onedo_signPayment';
export const PQ_PAYMENT_APPROVAL = 'onedo_postQuantumPayment';

export type PaymentRequest = {
  purpose?: 'redpacket' | 'gift';
  chainId: number;
  wallet: Address;
  asset: Address;
  to: Address;
  value: string;
  nonce: string;
  deadline: string;
};

export type PaymentApproval = PaymentRequest & {
  keyEpoch: string;
  publicKey: Hex;
};
export type PaymentDeployment = {
  codeHash: Hex;
  verifier: Address;
  verifierCodeHash: Hex;
};

// Legacy accounts have individual pins. New accounts must match the reviewed runtime template.
export const PQ_PAYMENT_DEPLOYMENTS: Record<string, PaymentDeployment> = {
  '0x2724d5d09bbc2858ac732f55a748da85d713a0c8': {
    codeHash:
      '0x5fef428298039c46929e5a02f06d6edbd1eb4fb1892913c23e211af11162140a',
    verifier: '0xc3B0E7cF9D18C47B86c669d58c6Ae49C628eaE45',
    verifierCodeHash:
      '0x71e19ada3a497d20cff1182e3e79056836741280f521c25d38daf4206cb25129',
  },
  '0xd388fe218760f1a3a53ba2db7cf15ce3ffdaf40b': {
    codeHash:
      '0x23775573506e95c41af1f603afde02065632bc8b1c549d013d34debf2658e1a3',
    verifier: '0xc3B0E7cF9D18C47B86c669d58c6Ae49C628eaE45',
    verifierCodeHash:
      '0x71e19ada3a497d20cff1182e3e79056836741280f521c25d38daf4206cb25129',
  },
};

/**
 * Validate the complete application request before opening an approval.
 * @param input - Untrusted application parameters.
 */
export function parsePaymentRequest(input: unknown): PaymentRequest {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('invalid_payment_request');
  }
  const source = input as Record<string, unknown>;
  const names = [
    'chainId',
    'wallet',
    'asset',
    'to',
    'value',
    'nonce',
    'deadline',
  ];
  if ('purpose' in source) {
    if (source.purpose !== 'gift' && source.purpose !== 'redpacket') {
      throw new Error('invalid_transfer_purpose');
    }
    names.push('purpose');
  }
  if (
    Object.keys(source).length !== names.length ||
    names.some((name) => !(name in source))
  ) {
    throw new Error('invalid_payment_request_fields');
  }
  for (const field of ['value', 'nonce', 'deadline']) {
    if (
      typeof source[field] !== 'string' ||
      !/^(0|[1-9][0-9]{0,77})$/u.test(source[field])
    ) {
      throw new Error('invalid_payment_integer');
    }
  }
  const request = { ...source } as PaymentRequest;
  if (request.chainId !== HEGOTA_CHAIN_ID) {
    throw new Error('post_quantum_hegota_only');
  }
  buildPostQuantumPaymentAuthorization(paymentWithEpoch(request, 0n));
  if (
    (request.purpose !== 'gift' && BigInt(request.value) === 0n) ||
    BigInt(request.deadline) === 0n
  ) {
    throw new Error('payment_requires_value_and_expiry');
  }
  if (!request.purpose && /^0x0{40}$/iu.test(request.to)) {
    throw new Error('payment_requires_explicit_recipient');
  }
  return request;
}

/**
 * Convert wire fields into the signed payment structure.
 * @param request - Validated payment request.
 * @param keyEpoch - Current account epoch.
 */
export function paymentWithEpoch(
  request: PaymentRequest,
  keyEpoch: bigint,
): PostQuantumPayment {
  return {
    ...request,
    value: BigInt(request.value),
    nonce: BigInt(request.nonce),
    deadline: BigInt(request.deadline),
    keyEpoch,
  };
}
