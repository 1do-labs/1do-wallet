import {
  bytesToHex,
  decodeFunctionResult,
  encodeFunctionData,
  hashStruct,
  hashTypedData,
  hexToBytes,
  keccak256,
  parseAbi,
  toFunctionSelector,
  type Hex,
} from 'viem';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';
import { HEGOTA_RUNTIME } from '../../../shared/lib/onedo-runtime/deployment-manifest';
import {
  appRequestDigest,
  parseAppRequest,
  PQ_APP_APPROVAL,
  PQ_MANAGED_APPS,
  PQ_BUYER_APPS,
  type CreatedSession,
  type PostQuantumAppApproval,
  type PostQuantumAppRequest,
  type SessionGrantWire,
} from '../../../shared/lib/onedo-runtime/post-quantum-app-rpc';
import {
  buildPostQuantumSessionGrantTypedData,
  buildPostQuantumSettlementTypedData,
  HEGOTA_CHAIN_ID,
  postQuantumDigest,
  postQuantumExecutionCalldata,
  postQuantumExecutionHash,
  postQuantumSessionEnvelope,
  postQuantumSessionKey,
  readPostQuantumPolicy,
  type PostQuantumSessionBinding,
} from '../../../shared/lib/onedo-runtime/post-quantum';
import type { PaymentDeployment } from '../../../shared/lib/onedo-runtime/post-quantum-payment-rpc';
import type { VaultAccess } from './post-quantum-vault';

const abi = parseAbi([
  'function isValidSignature(bytes32 hash,bytes signature) view returns (bytes4)',
  'function verify(bytes key,bytes32 hash,bytes signature) view returns (bytes4)',
  'function executeRuntimeApp(address app,bytes data) payable returns (bytes)',
  'function sessionState(bytes32 sessionId) view returns (uint256 totalPaid,bool revoked)',
  'function revokeSession(bytes32 sessionId)',
  'function executeWithSigNonce() view returns (uint256)',
  'function executeWithSig((address target,uint256 value,bytes data) call,uint256 deadline,bytes signature) payable returns (bytes)',
  'function executeWithTokenPull(address target,bytes data,address asset,uint256 maxAmount)',
  'function executeWithNftPull(address target,bytes data,address asset,uint256 tokenId)',
  'function isAppEnabled(address app) view returns (bool)',
  'function enableApp(address app)',
  'function disableApp(address app)',
]);
type Provider = {
  request: (input: { method: string; params: unknown[] }) => Promise<unknown>;
};
type Key = {
  id: string;
  purpose: string;
  publicKey: string;
  boundAddress?: string;
  sessionBinding?: PostQuantumSessionBinding;
};
type Dependencies = {
  sessionApp: { address: `0x${string}`; codeHash: Hex };
  provider: () => Provider;
  networkId: () => string;
  deployment?: (wallet: string) => PaymentDeployment | undefined;
  permittedAccounts: (origin: string) => Promise<string[]>;
  isUnlocked: () => boolean;
  verifyPassword: (password: string) => Promise<unknown>;
  signingSession?: () => VaultAccess;
  keys: (password: VaultAccess) => Promise<Key[]>;
  createSessionKey: (password: VaultAccess) => Promise<Key>;
  bindSessionKey: (
    password: VaultAccess,
    keyId: string,
    binding: PostQuantumSessionBinding,
  ) => Promise<void>;
  sign: (
    password: VaultAccess,
    keyId: string,
    digest: Uint8Array,
    options: {
      chainId: number;
      purpose: 'account' | 'session';
      walletAddress: string;
      expectedPublicKey: string;
    },
  ) => Promise<{ signature: Uint8Array }>;
  requestApproval: (input: {
    id: string;
    origin: string;
    type: string;
    requestData: PostQuantumAppApproval;
  }) => Promise<unknown>;
  isPending: (id: string) => boolean;
  accept: (id: string, result: unknown) => Promise<unknown>;
  id: () => string;
};
type Pending = {
  origin: string;
  networkId: string;
  request: PostQuantumAppApproval;
  approved?: unknown;
  executionNonce?: bigint;
};

function sessionGrant(grant: SessionGrantWire) {
  return {
    ...grant,
    spendLimit: BigInt(grant.spendLimit),
    sessionExpiresAt: BigInt(grant.sessionExpiresAt),
  };
}
function sessionTyped(
  request: { wallet: `0x${string}`; chainId: number },
  grant: SessionGrantWire,
) {
  return buildPostQuantumSessionGrantTypedData(
    request.wallet,
    request.chainId,
    sessionGrant(grant),
  );
}
function sessionId(
  request: { wallet: `0x${string}`; chainId: number },
  grant: SessionGrantWire,
) {
  const typed = sessionTyped(request, grant);
  return hashStruct({
    data: typed.message,
    primaryType: typed.primaryType,
    types: typed.types,
  });
}

/** Wallet-owned approval for fixed APP schemas and independently stored session keys. */
export class PostQuantumAppRequests {
  private readonly pending = new Map<string, Pending>();

  private readonly signing = new Set<string>();

  private readonly deps: Dependencies;

  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  // A maker can be an ordinary 1Do EOA. The signing buyer is always PQ.
  private async checkMaker(target: Hex) {
    if (this.deps.deployment?.(target.toLowerCase())) {
      await this.readPolicy(target);
      return;
    }
    const { address, codeHash } = HEGOTA_RUNTIME.accountImplementation;
    const provider = this.deps.provider();
    const marker = await provider.request({
      method: 'eth_getCode',
      params: [target, 'latest'],
    });
    if (
      typeof marker === 'string' &&
      marker !== '0x' &&
      (/^0xef0101/iu.test(marker) || !marker.startsWith('0xef01'))
    ) {
      await this.readPolicy(target);
      return;
    }
    if (
      typeof marker !== 'string' ||
      marker.toLowerCase() !== `0xef0100${address.slice(2).toLowerCase()}`
    ) {
      throw new Error('untrusted_maker_delegation');
    }
    const code = await provider.request({
      method: 'eth_getCode',
      params: [address, 'latest'],
    });
    if (typeof code !== 'string' || keccak256(code as Hex) !== codeHash) {
      throw new Error('untrusted_maker_implementation');
    }
  }

  private async readPolicy(wallet: `0x${string}`) {
    const activeProvider = this.deps.provider();
    const accountCode = await activeProvider.request({
      method: 'eth_getCode',
      params: [wallet, 'latest'],
    });
    if (typeof accountCode === 'string' && /^0xef01/iu.test(accountCode)) {
      return verifyWalletAccount(activeProvider, wallet);
    }
    const pin = this.deps.deployment?.(wallet.toLowerCase());
    if (!pin) {
      throw new Error('post_quantum_code_mismatch');
    }
    const provider = this.deps.provider();
    const [code, verifierCode] = await Promise.all(
      [wallet, pin.verifier].map((address) =>
        provider.request({
          method: 'eth_getCode',
          params: [address, 'latest'],
        }),
      ),
    );
    if (
      typeof code !== 'string' ||
      typeof verifierCode !== 'string' ||
      keccak256(code as Hex) !== pin.codeHash ||
      keccak256(verifierCode as Hex) !== pin.verifierCodeHash
    ) {
      throw new Error('post_quantum_code_mismatch');
    }
    const policy = await readPostQuantumPolicy(provider, wallet);
    if (
      policy.verifier.toLowerCase() !== pin.verifier.toLowerCase() ||
      !/^0x0{40}$/iu.test(policy.ecdsaSigner)
    ) {
      throw new Error('post_quantum_policy_mismatch');
    }
    return policy;
  }

  private async active(id: string) {
    const pending = this.pending.get(id);
    if (!pending || !this.deps.isUnlocked() || !this.deps.isPending(id)) {
      throw new Error('app_approval_not_pending');
    }
    if (pending.networkId !== this.deps.networkId()) {
      throw new Error('post_quantum_network_changed');
    }
    if (!(await this.deps.permittedAccounts(pending.origin)).length) {
      throw new Error('unauthorized_app_origin');
    }
    if (
      !this.deps.isUnlocked() ||
      !this.deps.isPending(id) ||
      pending.networkId !== this.deps.networkId()
    ) {
      throw new Error('app_approval_not_pending');
    }
    return pending;
  }

  private async readSessionState(wallet: Hex, id: Hex) {
    const provider = this.deps.provider();
    const code = await provider.request({
      method: 'eth_getCode',
      params: [this.deps.sessionApp.address, 'latest'],
    });
    if (
      typeof code !== 'string' ||
      keccak256(code as Hex) !== this.deps.sessionApp.codeHash
    ) {
      throw new Error('session_app_code_mismatch');
    }
    const data = encodeFunctionData({
      abi,
      functionName: 'executeRuntimeApp',
      args: [
        this.deps.sessionApp.address,
        encodeFunctionData({ abi, functionName: 'sessionState', args: [id] }),
      ],
    });
    const result = await provider.request({
      method: 'eth_call',
      params: [{ to: wallet, data }, 'latest'],
    });
    const bytes = decodeFunctionResult({
      abi,
      functionName: 'executeRuntimeApp',
      data: result as Hex,
    });
    return decodeFunctionResult({
      abi,
      functionName: 'sessionState',
      data: bytes,
    });
  }

  private async verifyOwner(wallet: Hex, digest: Hex, signature: Hex) {
    const result = await this.deps.provider().request({
      method: 'eth_call',
      params: [
        {
          to: wallet,
          data: encodeFunctionData({
            abi,
            functionName: 'isValidSignature',
            args: [digest, signature],
          }),
        },
        'latest',
      ],
    });
    if (
      decodeFunctionResult({
        abi,
        functionName: 'isValidSignature',
        data: result as Hex,
      }) !== '0x1626ba7e'
    ) {
      throw new Error('invalid_app_signature');
    }
  }

  private async preflight(request: PostQuantumAppRequest) {
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (request.kind === 'app') {
      const { message } = request.typedData;
      const expiry = message.expiry ?? message.expiresAt;
      if (
        expiry &&
        BigInt(expiry as string) !== 0n &&
        BigInt(expiry as string) < now
      ) {
        throw new Error('app_authorization_expired');
      }
    } else if (request.kind === 'create-session') {
      if (BigInt(request.terms.sessionExpiresAt) <= now) {
        throw new Error('session_expired');
      }
      await this.readSessionState(request.wallet, `0x${'00'.repeat(32)}`);
    } else if (request.kind === 'sign-session') {
      const bound = postQuantumSessionKey(request.publicKey, request.nonce);
      if (
        bound.sessionKey.toLowerCase() !==
          request.grant.sessionKey.toLowerCase() ||
        bound.salt !== request.grant.salt ||
        BigInt(request.grant.sessionExpiresAt) < now
      ) {
        throw new Error('invalid_session_binding');
      }
      const [paid, revoked] = await this.readSessionState(
        request.wallet,
        sessionId(request, request.grant),
      );
      if (
        revoked ||
        BigInt(request.newTotalPaid) <= paid ||
        BigInt(request.newTotalPaid) > BigInt(request.grant.spendLimit)
      ) {
        throw new Error('invalid_session_payment');
      }
      await this.verifyOwner(
        request.wallet,
        hashTypedData(sessionTyped(request, request.grant)),
        request.selfSig,
      );
    } else if (
      request.kind === 'set-app-enabled' ||
      request.kind === 'manage-app'
    ) {
      if (BigInt(request.deadline) <= now) {
        throw new Error('app_authorization_expired');
      }
      const pin =
        request.kind === 'set-app-enabled' &&
        request.app.toLowerCase() === this.deps.sessionApp.address.toLowerCase()
          ? this.deps.sessionApp
          : PQ_MANAGED_APPS.find((app) => app.address === request.app);
      if (!pin) {
        throw new Error('unsupported_app_deployment');
      }
      const code = await this.deps.provider().request({
        method: 'eth_getCode',
        params: [request.app, 'latest'],
      });
      if (typeof code !== 'string' || keccak256(code as Hex) !== pin.codeHash) {
        throw new Error('session_app_code_mismatch');
      }
      // Management requires the transient signed-execution context. Read state
      // here and simulate the complete signed call after authorization.
      const result = await this.deps.provider().request({
        method: 'eth_call',
        params: [
          {
            to: request.wallet,
            data: encodeFunctionData({
              abi,
              functionName: 'isAppEnabled',
              args: [request.app],
            }),
          },
          'latest',
        ],
      });
      const enabled = decodeFunctionResult({
        abi,
        functionName: 'isAppEnabled',
        data: result as Hex,
      });
      if (request.kind === 'manage-app' && !enabled) {
        throw new Error('app_not_enabled');
      }
    } else if (request.kind === 'buyer-execution') {
      if (BigInt(request.deadline) <= now) {
        throw new Error('app_authorization_expired');
      }
      const pin = PQ_BUYER_APPS.find((app) => app.address === request.app);
      if (!pin) {
        throw new Error('unsupported_buyer_app');
      }
      const code = await this.deps
        .provider()
        .request({ method: 'eth_getCode', params: [request.app, 'latest'] });
      if (typeof code !== 'string' || keccak256(code as Hex) !== pin.codeHash) {
        throw new Error('buyer_app_code_mismatch');
      }
      const enabled = await this.deps.provider().request({
        method: 'eth_call',
        params: [
          {
            to: request.target,
            data: encodeFunctionData({
              abi,
              functionName: 'isAppEnabled',
              args: [request.app],
            }),
          },
          'latest',
        ],
      });
      if (
        !decodeFunctionResult({
          abi,
          functionName: 'isAppEnabled',
          data: enabled as Hex,
        })
      ) {
        throw new Error('app_not_enabled');
      }
      if (BigInt(request.decoded.expiry) <= now) {
        throw new Error('buyer_order_expired');
      }
      await this.checkMaker(request.target);
    } else {
      if (BigInt(request.deadline) <= now) {
        throw new Error('app_authorization_expired');
      }
      await this.readSessionState(request.wallet, request.sessionId);
    }
  }

  async request(origin: string, input: unknown) {
    // A JSON snapshot prevents the caller from changing fields while approval is open.
    const encoded = JSON.stringify(input);
    if (!encoded || encoded.length > 65536) {
      throw new Error('app_request_too_large');
    }
    const request = parseAppRequest(JSON.parse(encoded));
    if (!(await this.deps.permittedAccounts(origin)).length) {
      throw new Error('unauthorized_app_origin');
    }
    const networkId = this.deps.networkId();
    const policy = await this.readPolicy(request.wallet);
    await this.preflight(request);
    const approval = {
      ...request,
      keyEpoch: policy.keyEpoch.toString(),
      accountPublicKey: policy.key,
    };
    const id = this.deps.id();
    const pending: Pending = { origin, networkId, request: approval };
    if (
      request.kind === 'revoke-session' ||
      request.kind === 'manage-app' ||
      request.kind === 'buyer-execution' ||
      request.kind === 'set-app-enabled'
    ) {
      pending.executionNonce = await this.executionNonce(request.wallet);
    }
    if (networkId !== this.deps.networkId()) {
      throw new Error('post_quantum_network_changed');
    }
    this.pending.set(id, pending);
    try {
      const result = await this.deps.requestApproval({
        id,
        origin,
        type: PQ_APP_APPROVAL,
        requestData: JSON.parse(JSON.stringify(approval)),
      });
      if (
        pending.approved === undefined ||
        JSON.stringify(result) !== JSON.stringify(pending.approved)
      ) {
        throw new Error('invalid_app_approval_result');
      }
      return result;
    } finally {
      this.pending.delete(id);
    }
  }

  private async executionNonce(wallet: Hex) {
    const result = await this.deps.provider().request({
      method: 'eth_call',
      params: [
        {
          to: wallet,
          data: encodeFunctionData({
            abi,
            functionName: 'executeWithSigNonce',
          }),
        },
        'latest',
      ],
    });
    return decodeFunctionResult({
      abi,
      functionName: 'executeWithSigNonce',
      data: result as Hex,
    });
  }

  async approve(id: string, supplied: string) {
    if (this.signing.has(id)) {
      throw new Error('app_signing_in_progress');
    }
    this.signing.add(id);
    try {
      const pending = await this.active(id);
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
      const { request } = pending;
      const checkPolicy = async () => {
        const policy = await this.readPolicy(request.wallet);
        if (
          policy.key.toLowerCase() !== request.accountPublicKey.toLowerCase() ||
          policy.keyEpoch.toString() !== request.keyEpoch
        ) {
          throw new Error('post_quantum_policy_changed');
        }
        return policy;
      };
      const policy = await checkPolicy();
      await this.preflight(request);
      const keys = await this.deps.keys(password);
      const owners = keys.filter(
        (key) =>
          key.purpose === 'account' &&
          key.boundAddress?.toLowerCase() === request.wallet.toLowerCase() &&
          key.publicKey.toLowerCase() === policy.key.toLowerCase(),
      );
      if (owners.length !== 1) {
        throw new Error('post_quantum_bound_key_required');
      }
      const sign = async (
        key: Key,
        digest: Hex,
        purpose: 'account' | 'session',
      ) => {
        await this.active(id);
        return bytesToHex(
          (
            await this.deps.sign(password, key.id, hexToBytes(digest), {
              chainId: HEGOTA_CHAIN_ID,
              purpose,
              walletAddress: request.wallet,
              expectedPublicKey: key.publicKey,
            })
          ).signature,
        );
      };
      const signOwner = async (digest: Hex) => {
        const signature = await sign(
          owners[0],
          postQuantumDigest({
            wallet: request.wallet,
            chainId: request.chainId,
            hash: digest,
            keyEpoch: policy.keyEpoch,
          }),
          'account',
        );
        await this.verifyOwner(request.wallet, digest, signature);
        return signature;
      };
      let result: unknown;
      if (request.kind === 'app') {
        result = await signOwner(appRequestDigest(request.typedData));
      } else if (request.kind === 'create-session') {
        const key = await this.deps.createSessionKey(password);
        if (
          key.purpose !== 'session' ||
          key.publicKey.toLowerCase() === policy.key.toLowerCase()
        ) {
          throw new Error('independent_session_key_required');
        }
        const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
        const publicKey = key.publicKey as Hex;
        const grant = {
          ...request.terms,
          ...postQuantumSessionKey(publicKey, nonce),
        };
        const selfSig = await signOwner(
          hashTypedData(sessionTyped(request, grant)),
        );
        await this.deps.bindSessionKey(password, key.id, {
          wallet: request.wallet,
          sessionId: sessionId(request, grant),
          nonce,
          keyEpoch: request.keyEpoch,
          selfSig,
          grant,
        });
        result = {
          grant,
          selfSig,
          keyId: key.id,
          publicKey,
          nonce,
        } satisfies CreatedSession;
      } else if (request.kind === 'sign-session') {
        const key = keys.find(
          (candidate) =>
            candidate.id === request.keyId &&
            candidate.purpose === 'session' &&
            candidate.publicKey.toLowerCase() ===
              request.publicKey.toLowerCase(),
        );
        if (!key || key.publicKey.toLowerCase() === policy.key.toLowerCase()) {
          throw new Error('session_key_not_found');
        }
        if (
          !key.sessionBinding ||
          key.sessionBinding.wallet.toLowerCase() !==
            request.wallet.toLowerCase() ||
          key.sessionBinding.sessionId !== sessionId(request, request.grant) ||
          key.sessionBinding.nonce !== request.nonce
        ) {
          throw new Error('session_key_binding_mismatch');
        }
        const digest = hashTypedData(
          buildPostQuantumSettlementTypedData(
            request.wallet,
            request.chainId,
            {
              sessionId: sessionId(request, request.grant),
              newTotalPaid: BigInt(request.newTotalPaid),
            },
            policy.keyEpoch,
          ),
        );
        const signature = await sign(key, digest, 'session');
        const verified = await this.deps.provider().request({
          method: 'eth_call',
          params: [
            {
              to: policy.verifier,
              data: encodeFunctionData({
                abi,
                functionName: 'verify',
                args: [request.publicKey, digest, signature],
              }),
            },
            'latest',
          ],
        });
        if (
          decodeFunctionResult({
            abi,
            functionName: 'verify',
            data: verified as Hex,
          }) !== toFunctionSelector('verify(bytes,bytes32,bytes)')
        ) {
          throw new Error('invalid_session_signature');
        }
        result = postQuantumSessionEnvelope(
          request.publicKey,
          request.nonce,
          signature,
        );
      } else {
        const nonce = pending.executionNonce;
        if (nonce === undefined) {
          throw new Error('execution_nonce_unavailable');
        }
        if ((await this.executionNonce(request.wallet)) !== nonce) {
          throw new Error('execution_nonce_changed');
        }
        let target = request.wallet;
        let value = 0n;
        let data: Hex;
        if (request.kind === 'set-app-enabled') {
          data = encodeFunctionData({
            abi,
            functionName: request.enabled ? 'enableApp' : 'disableApp',
            args: [request.app],
          });
        } else if (request.kind === 'buyer-execution') {
          const call = encodeFunctionData({
            abi,
            functionName: 'executeRuntimeApp',
            args: [request.app, request.data],
          });
          if (request.pullKind === 'native') {
            target = request.target;
            value = BigInt(request.amountOrTokenId);
            data = call;
          } else {
            data = encodeFunctionData({
              abi,
              functionName:
                request.pullKind === 'token'
                  ? 'executeWithTokenPull'
                  : 'executeWithNftPull',
              args: [
                request.target,
                call,
                request.asset,
                BigInt(request.amountOrTokenId),
              ],
            });
          }
        } else {
          data = encodeFunctionData({
            abi,
            functionName: 'executeRuntimeApp',
            args: [
              request.kind === 'manage-app'
                ? request.app
                : this.deps.sessionApp.address,
              request.kind === 'manage-app'
                ? request.data
                : encodeFunctionData({
                    abi,
                    functionName: 'revokeSession',
                    args: [request.sessionId],
                  }),
            ],
          });
        }
        const execution = {
          wallet: request.wallet,
          target,
          value,
          data,
          chainId: request.chainId,
          nonce,
          keyEpoch: policy.keyEpoch,
          deadline: BigInt(request.deadline),
        };
        const signature = await signOwner(postQuantumExecutionHash(execution));
        if (
          (await this.executionNonce(request.wallet)) !== pending.executionNonce
        ) {
          throw new Error('execution_nonce_changed');
        }
        result = {
          to: request.wallet,
          data: postQuantumExecutionCalldata(execution, signature),
        };
        const simulation = await this.deps.provider().request({
          method: 'eth_call',
          params: [result, 'latest'],
        });
        decodeFunctionResult({
          abi,
          functionName: 'executeWithSig',
          data: simulation as Hex,
        });
      }
      await checkPolicy();
      await this.preflight(request);
      await this.active(id);
      pending.approved = result;
      await this.deps.accept(id, result);
    } finally {
      this.signing.delete(id);
    }
  }
}
