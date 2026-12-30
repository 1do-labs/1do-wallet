import {
  decodeFunctionResult,
  encodeFunctionData,
  hexToBytes,
  keccak256,
  parseAbi,
  type Hex,
} from 'viem';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';
import {
  HEGOTA_CHAIN_ID,
  readPostQuantumPolicy,
} from '../../../shared/lib/onedo-runtime/post-quantum';
import { preflightPostQuantumPayment } from '../../../shared/lib/onedo-runtime/post-quantum-payment';
import {
  parsePaymentRequest,
  paymentWithEpoch,
  PQ_PAYMENT_APPROVAL,
  type PaymentApproval,
  type PaymentDeployment,
} from '../../../shared/lib/onedo-runtime/post-quantum-payment-rpc';
import type { VaultAccess } from './post-quantum-vault';

type Provider = {
  request: (request: { method: string; params: unknown[] }) => Promise<unknown>;
};
type Key = {
  id: string;
  publicKey: string;
  purpose: string;
  boundAddress?: string;
};
type Dependencies = {
  provider: () => Provider;
  networkId: () => string;
  deployment?: (wallet: string) => PaymentDeployment | undefined;
  permittedAccounts: (origin: string) => Promise<string[]>;
  isUnlocked: () => boolean;
  verifyPassword: (password: string) => Promise<unknown>;
  signingSession?: () => VaultAccess;
  keys: (password: VaultAccess) => Promise<Key[]>;
  sign: (
    password: VaultAccess,
    keyId: string,
    digest: Uint8Array,
    options: {
      chainId: number;
      purpose: 'account';
      walletAddress: string;
      expectedPublicKey: string;
    },
  ) => Promise<{ signature: Uint8Array }>;
  requestApproval: (request: {
    id: string;
    origin: string;
    type: string;
    requestData: PaymentApproval;
  }) => Promise<unknown>;
  isPending: (id: string) => boolean;
  accept: (id: string, signature: Hex) => Promise<unknown>;
  id: () => string;
};
const abi = parseAbi([
  'function isValidSignature(bytes32 hash,bytes signature) view returns (bytes4)',
]);

/** Coordinates a structured payment approval without persisting passwords or signatures. */
export class PostQuantumPaymentRequests {
  private readonly pending = new Map<
    string,
    {
      origin: string;
      payment: PaymentApproval;
      networkId: string;
      approvedSignature?: Hex;
    }
  >();

  private readonly signing = new Set<string>();

  private readonly deps: Dependencies;

  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  private async assertActive(id: string) {
    const context = this.pending.get(id);
    if (!context || !this.deps.isPending(id) || !this.deps.isUnlocked()) {
      throw new Error('payment_approval_not_pending');
    }
    if (this.deps.networkId() !== context.networkId) {
      throw new Error('post_quantum_network_changed');
    }
    if (!(await this.deps.permittedAccounts(context.origin)).length) {
      throw new Error('unauthorized_payment_origin');
    }
    if (!this.deps.isPending(id) || !this.deps.isUnlocked()) {
      throw new Error('payment_approval_not_pending');
    }
    if (this.deps.networkId() !== context.networkId) {
      throw new Error('post_quantum_network_changed');
    }
  }

  private async readPolicy(
    provider: Provider,
    wallet: PaymentApproval['wallet'],
  ) {
    const pin = this.deps.deployment?.(wallet.toLowerCase());
    const code = await provider.request({
      method: 'eth_getCode',
      params: [wallet, 'latest'],
    });
    if (typeof code === 'string' && /^0xef01/iu.test(code)) {
      return verifyWalletAccount(provider, wallet);
    }
    if (!pin) {
      throw new Error('post_quantum_payment_code_mismatch');
    }
    const verifierCode = await provider.request({
      method: 'eth_getCode',
      params: [pin.verifier, 'latest'],
    });
    if (
      typeof code !== 'string' ||
      typeof verifierCode !== 'string' ||
      keccak256(code as Hex) !== pin.codeHash ||
      keccak256(verifierCode as Hex) !== pin.verifierCodeHash
    ) {
      throw new Error('post_quantum_payment_code_mismatch');
    }
    const policy = await readPostQuantumPolicy(provider, wallet);
    if (
      policy.verifier.toLowerCase() !== pin.verifier.toLowerCase() ||
      !/^0x0{40}$/iu.test(policy.ecdsaSigner)
    ) {
      throw new Error('post_quantum_payment_policy_mismatch');
    }
    return policy;
  }

  /**
   * Open a wallet-owned confirmation for a permitted website.
   * @param origin - Origin supplied by the RPC middleware.
   * @param input - Untrusted website payment fields.
   */
  async request(origin: string, input: unknown) {
    const request = parsePaymentRequest(input);
    if (!(await this.deps.permittedAccounts(origin)).length) {
      throw new Error('unauthorized_payment_origin');
    }
    const networkId = this.deps.networkId();
    const provider = this.deps.provider();
    const policy = await this.readPolicy(provider, request.wallet);
    const payment = {
      ...request,
      keyEpoch: policy.keyEpoch.toString(),
      publicKey: policy.key,
    };
    await preflightPostQuantumPayment(
      provider,
      paymentWithEpoch(payment, policy.keyEpoch),
      policy.key,
    );
    const id = this.deps.id();
    if (this.deps.networkId() !== networkId) {
      throw new Error('post_quantum_network_changed');
    }
    const context = {
      origin,
      payment,
      networkId,
      approvedSignature: undefined as Hex | undefined,
    };
    this.pending.set(id, context);
    try {
      const result = await this.deps.requestApproval({
        id,
        origin,
        type: PQ_PAYMENT_APPROVAL,
        requestData: { ...payment },
      });
      if (
        typeof result !== 'string' ||
        result !== context.approvedSignature ||
        !/^0x[0-9a-f]{13544}$/iu.test(result)
      ) {
        throw new Error('invalid_payment_signature');
      }
      return result;
    } finally {
      this.pending.delete(id);
    }
  }

  /**
   * Sign only a still-pending request after the user confirms in the wallet.
   * @param id - Pending approval identifier.
   * @param supplied - Fallback password when no unlock session exists.
   */
  async approve(id: string, supplied: string) {
    const pending = this.pending.get(id);
    if (!pending || !this.deps.isPending(id) || this.signing.has(id)) {
      throw new Error('payment_approval_not_pending');
    }
    if (!this.deps.isUnlocked()) {
      throw new Error('wallet_locked');
    }
    this.signing.add(id);
    try {
      await this.assertActive(id);
      if (typeof supplied !== 'string') {
        throw Error('post_quantum_password_required');
      }
      if (supplied) {
        await this.deps.verifyPassword(supplied);
      }
      const password = this.deps.signingSession?.() ?? supplied;
      if (!password) {
        throw Error('post_quantum_password_required');
      }
      if (!(await this.deps.permittedAccounts(pending.origin)).length) {
        throw new Error('unauthorized_payment_origin');
      }
      const provider = this.deps.provider();
      const policy = await this.readPolicy(provider, pending.payment.wallet);
      const payment = paymentWithEpoch(
        pending.payment,
        BigInt(pending.payment.keyEpoch),
      );
      const authorization = await preflightPostQuantumPayment(
        provider,
        payment,
        pending.payment.publicKey,
      );
      if (policy.key !== pending.payment.publicKey) {
        throw new Error('post_quantum_payment_key_mismatch');
      }
      const keys = await this.deps.keys(password);
      const matching = keys.filter(
        (key) =>
          key.purpose === 'account' &&
          key.boundAddress?.toLowerCase() === payment.wallet.toLowerCase() &&
          key.publicKey.toLowerCase() ===
            pending.payment.publicKey.toLowerCase(),
      );
      if (matching.length !== 1) {
        throw new Error('post_quantum_payment_bound_key_required');
      }
      await this.assertActive(id);
      const result = await this.deps.sign(
        password,
        matching[0].id,
        hexToBytes(authorization.signingDigest),
        {
          chainId: HEGOTA_CHAIN_ID,
          purpose: 'account',
          walletAddress: payment.wallet,
          expectedPublicKey: pending.payment.publicKey,
        },
      );
      const signature =
        `0x${Array.from(result.signature, (byte) => byte.toString(16).padStart(2, '0')).join('')}` as Hex;
      await this.readPolicy(provider, payment.wallet);
      await preflightPostQuantumPayment(
        provider,
        payment,
        pending.payment.publicKey,
      );
      const verified = await provider.request({
        method: 'eth_call',
        params: [
          {
            to: payment.wallet,
            data: encodeFunctionData({
              abi,
              functionName: 'isValidSignature',
              args: [authorization.authorizationHash, signature],
            }),
          },
          'latest',
        ],
      });
      if (
        decodeFunctionResult({
          abi,
          functionName: 'isValidSignature',
          data: verified as Hex,
        }) !== '0x1626ba7e'
      ) {
        throw new Error('invalid_payment_signature');
      }
      await this.assertActive(id);
      pending.approvedSignature = signature;
      await this.deps.accept(id, signature);
    } finally {
      this.signing.delete(id);
    }
  }
}
