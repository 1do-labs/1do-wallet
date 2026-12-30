// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * Encrypted leanSPHINCS key storage for the Hegota devnet.
 *
 * This vault is deliberately separate from MetaMask's ECDSA keyring state.
 * Every signing attempt consumes a persisted request counter before the
 * secret is loaded into the signer. A failed signature therefore also
 * consumes a request, matching the STANDARD profile limit.
 */
import localforage from 'localforage';
import { hashStruct, keccak256, stringToHex, type Hex } from 'viem';
import {
  HEGOTA_CHAIN_ID,
  PQ_PARAMETER_SET,
  PQ_SIGNATURE_BYTES,
  type PostQuantumKeyMetadata,
  type PostQuantumKeyPurpose,
  validatePostQuantumPublicKey,
  postQuantumSessionKey,
  buildPostQuantumSessionGrantTypedData,
  type PostQuantumSessionBinding,
} from '../../../shared/lib/onedo-runtime/post-quantum';
import {
  BACKUP_LIMIT,
  encryptedBackup,
  parseEncryptedBackup,
} from '../../../shared/lib/onedo-runtime/post-quantum-backup';
import { encryptorFactory } from './encryptor-factory';
import { createStandardSigner, STANDARD_REQUEST_LIMIT } from './lean-sphincs';

const STORAGE_KEY = 'onedo.postQuantumVault.702633016.v1';
// A receipt is specific to an account and its on-chain signing key. Never
// persist a second copy of the vault, or mark downloads as verified.
function receiptKey(address: string, publicKey: string) {
  return `${STORAGE_KEY}.verified.${keccak256(
    stringToHex([address, publicKey].join(':').toLowerCase()),
  )}`;
}

export async function backupStatus(address: string, publicKey: string) {
  return withLock(async () => {
    const encrypted = await localforage.getItem<string>(STORAGE_KEY);
    if (!encrypted) {
      return 'missing' as const;
    }
    const receipt = await localforage.getItem<string>(
      receiptKey(address, publicKey),
    );
    if (!receipt) {
      return 'unchecked' as const;
    }
    return receipt === keccak256(stringToHex(encrypted))
      ? ('verified' as const)
      : ('stale' as const);
  });
}

// Verification never imports data or changes bindings and request counters.
export async function verifyCurrentBackup(
  password: string,
  backup: string,
  address: string,
  publicKey: string,
) {
  const encrypted = parseEncryptedBackup(backup);
  return withLock(async () => {
    if (
      !password ||
      (await localforage.getItem<string>(STORAGE_KEY)) !== encrypted
    ) {
      throw Error('post_quantum_backup_mismatch');
    }
    const vault = await decryptVault(password, encrypted);
    const matches = vault.keys.some(
      (key) =>
        key.purpose === 'account' &&
        key.boundAddress?.toLowerCase() === address.toLowerCase() &&
        key.publicKey.toLowerCase() === publicKey.toLowerCase(),
    );
    if (!matches) {
      throw Error('post_quantum_deployment_key_mismatch');
    }
    verifyKeyMaterial(vault);
    await localforage.setItem(
      receiptKey(address, publicKey),
      keccak256(stringToHex(encrypted)),
    );
  });
}

const ENCRYPTION_ITERATIONS = 600_000;
const VERSION = 1;
const encryptor = encryptorFactory(ENCRYPTION_ITERATIONS);

// A capability never leaves the background. Do not cache a password, seed,
// exported key or plaintext vault. Every operation re-reads the latest counts.
type Session = {
  salt: string;
  key: Awaited<ReturnType<typeof encryptor.keyFromPassword>>;
  active: () => boolean;
};
export type VaultAccess = string | Session;
let session: Session | undefined;
let generation = 0;

export function lockPostQuantumVault() {
  generation += 1;
  session = undefined;
}

export function hasSigningSession() {
  return Boolean(session && session.active());
}

export function requireSigningSession() {
  if (!session || !session.active()) {
    throw Error('post_quantum_password_required');
  }
  return session;
}

function checkAccess(access: VaultAccess) {
  if (
    typeof access !== 'string' &&
    (access !== session || !session?.active())
  ) {
    throw Error('wallet_locked');
  }
}

export async function unlockPostQuantumVault(
  password: string,
  active: () => boolean,
) {
  if (!password || !active()) {
    return false;
  }
  const epoch = generation;
  return withLock(async () => {
    if (epoch !== generation || !active()) {
      return false;
    }
    const ciphertext = await localforage.getItem<string>(STORAGE_KEY);
    if (!ciphertext) {
      return false;
    }
    const payload = JSON.parse(ciphertext);
    if (
      !payload.salt ||
      payload.keyMetadata?.algorithm !== 'PBKDF2' ||
      payload.keyMetadata.params?.iterations !== ENCRYPTION_ITERATIONS
    ) {
      return false;
    }
    const key = await encryptor.keyFromPassword(
      password,
      payload.salt,
      false,
      payload.keyMetadata,
    );
    await encryptor.decryptWithKey(key, payload);
    if (epoch !== generation || !active()) {
      return false;
    }
    session = { key, salt: payload.salt, active };
    return true;
  });
}

async function decryptStored(access: VaultAccess, encrypted: string) {
  if (typeof access === 'string') {
    return encryptor.decrypt(access, encrypted);
  }
  checkAccess(access);
  const payload = JSON.parse(encrypted);
  if (payload.salt !== access.salt) {
    throw Error('post_quantum_password_required');
  }
  const value = await encryptor.decryptWithKey(access.key, payload);
  checkAccess(access);
  return value;
}

type StoredKey = PostQuantumKeyMetadata & { seed: string };

type Vault = { version: 1; keys: StoredKey[] };

let operation: Promise<unknown> = Promise.resolve();

function serialiseBytes(value: Uint8Array): string {
  return `0x${Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

function parseBytes(
  value: string,
  expectedBytes: number,
  name: string,
): Uint8Array {
  if (
    !/^0x[0-9a-f]+$/iu.test(value) ||
    value.length !== 2 + expectedBytes * 2
  ) {
    throw new Error(`invalid_${name}`);
  }
  const result = new Uint8Array(expectedBytes);
  for (let index = 0; index < expectedBytes; index += 1) {
    result[index] = Number.parseInt(
      value.slice(2 + index * 2, 4 + index * 2),
      16,
    );
  }
  return result;
}

function randomBytes(length: number): Uint8Array {
  const value = new Uint8Array(length);
  crypto.getRandomValues(value);
  return value;
}

function randomId(): string {
  return serialiseBytes(randomBytes(16));
}

async function readVault(password: VaultAccess): Promise<Vault> {
  const encrypted = await localforage.getItem<string>(STORAGE_KEY);
  if (encrypted === null) {
    return { version: VERSION, keys: [] };
  }
  if (typeof encrypted !== 'string') {
    throw new Error('invalid_post_quantum_vault');
  }
  return await decryptVault(password, encrypted);
}

async function decryptVault(
  password: VaultAccess,
  encrypted: string,
): Promise<Vault> {
  const value = await decryptStored(password, encrypted);
  if (!value || typeof value !== 'object') {
    throw new Error('invalid_post_quantum_vault');
  }
  const vault = value as Vault;
  if (vault.version !== VERSION || !Array.isArray(vault.keys)) {
    throw new Error('unsupported_post_quantum_vault_version');
  }
  const ids = new Set<string>();
  const publicKeys = new Set<string>();
  for (const key of vault.keys) {
    if (
      !key ||
      typeof key !== 'object' ||
      typeof key.id !== 'string' ||
      ids.has(key.id) ||
      !['account', 'session'].includes(key.purpose) ||
      key.chainId !== HEGOTA_CHAIN_ID ||
      !Number.isSafeInteger(key.requestCount) ||
      key.requestCount < 0 ||
      key.requestCount > STANDARD_REQUEST_LIMIT ||
      !Number.isSafeInteger(key.createdAt) ||
      key.createdAt < 0 ||
      !/^0x[0-9a-f]{64}$/iu.test(key.seed) ||
      (key.boundAddress !== undefined &&
        !/^0x[0-9a-f]{40}$/iu.test(key.boundAddress))
    ) {
      throw new Error('invalid_post_quantum_vault');
    }
    // Untagged v1 entries were created exclusively by the 160-v1 STANDARD signer.
    if (key.parameterSet === undefined && key.profile === undefined) {
      key.parameterSet = PQ_PARAMETER_SET;
      key.profile = 'STANDARD';
    }
    if (key.parameterSet !== PQ_PARAMETER_SET || key.profile !== 'STANDARD') {
      throw new Error('unsupported_post_quantum_key_profile');
    }
    validatePostQuantumPublicKey(key.publicKey as `0x${string}`);
    if (key.sessionBinding) {
      validateSessionBinding(key, key.sessionBinding);
    }
    const identity = key.publicKey.toLowerCase();
    if (publicKeys.has(identity)) {
      throw new Error('duplicate_post_quantum_key');
    }
    publicKeys.add(identity);
    ids.add(key.id);
  }
  return vault;
}

function verifyKeyMaterial(vault: Vault): void {
  for (const key of vault.keys) {
    const seed = parseBytes(key.seed, 32, 'post_quantum_seed');
    let signer: ReturnType<typeof createStandardSigner> | undefined;
    try {
      signer = createStandardSigner(seed.slice());
      if (
        serialiseBytes(signer.publicKey).toLowerCase() !==
        key.publicKey.toLowerCase()
      ) {
        throw new Error('post_quantum_key_mismatch');
      }
    } finally {
      signer?.destroy();
      seed.fill(0);
    }
  }
}

/**
 * Export only the password-encrypted vault. The backup never contains plaintext seeds.
 * @param password
 */
export async function exportPostQuantumVault(
  password: string,
): Promise<string> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  return withLock(async () => {
    const encrypted = await localforage.getItem<string>(STORAGE_KEY);
    if (typeof encrypted !== 'string') {
      throw new Error('post_quantum_vault_empty');
    }
    const vault = await decryptVault(password, encrypted);
    if (vault.keys.length === 0) {
      throw new Error('post_quantum_vault_empty');
    }
    verifyKeyMaterial(vault);
    return encryptedBackup(encrypted);
  });
}

/**
 * Restore an encrypted backup without exposing seeds or replacing existing key bindings.
 * @param password
 * @param backupJson
 * @param deployment - When resuming, require the matching account key before writing anything.
 * @param deployment.address
 * @param deployment.publicKey
 */
export async function importPostQuantumVault(
  password: string,
  backupJson: string,
  deployment?: { address: string; publicKey: string },
): Promise<PostQuantumKeyMetadata[]> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  const encrypted = parseEncryptedBackup(backupJson);
  return withLock(async () => {
    const restored = await decryptVault(password, encrypted);
    if (restored.keys.length === 0) {
      throw new Error('post_quantum_vault_empty');
    }
    if (
      deployment &&
      !restored.keys.some(
        (key) =>
          key.purpose === 'account' &&
          key.publicKey.toLowerCase() === deployment.publicKey.toLowerCase() &&
          (key.boundAddress
            ? key.boundAddress.toLowerCase() ===
              deployment.address.toLowerCase()
            : key.requestCount === 0),
      )
    ) {
      throw new Error('post_quantum_deployment_key_mismatch');
    }
    verifyKeyMaterial(restored);
    // Reopening the just-exported backup verifies it without replacing local storage.
    if ((await localforage.getItem<string>(STORAGE_KEY)) === encrypted) {
      return restored.keys.map(metadata);
    }
    const current = await readVault(password);
    for (const existing of current.keys) {
      const incoming = restored.keys.find((key) => key.id === existing.id);
      if (
        !incoming ||
        JSON.stringify({ ...incoming, requestCount: 0 }) !==
          JSON.stringify({ ...existing, requestCount: 0 })
      ) {
        throw new Error('post_quantum_backup_conflict');
      }
      if (incoming.requestCount < existing.requestCount) {
        throw new Error('post_quantum_backup_stale');
      }
    }
    lockPostQuantumVault();
    await localforage.setItem(STORAGE_KEY, encrypted);
    if ((await localforage.getItem<string>(STORAGE_KEY)) !== encrypted) {
      throw new Error('post_quantum_vault_persist_failed');
    }
    return restored.keys.map(metadata);
  });
}

async function writeVault(password: VaultAccess, vault: Vault): Promise<void> {
  checkAccess(password);
  const encrypted =
    typeof password === 'string'
      ? await encryptor.encrypt(password, vault)
      : await encryptor.encrypt('', vault, password.key, password.salt);
  checkAccess(password);
  if (typeof password === 'string') {
    lockPostQuantumVault();
  }
  await localforage.setItem(STORAGE_KEY, encrypted);
  const persisted = await localforage.getItem<string>(STORAGE_KEY);
  if (persisted !== encrypted) {
    throw new Error('post_quantum_vault_persist_failed');
  }
  const verified = (await decryptStored(password, persisted)) as Vault;
  if (
    verified?.version !== VERSION ||
    !Array.isArray(verified.keys) ||
    verified.keys.length !== vault.keys.length ||
    verified.keys.some(
      (key, index) =>
        key.id !== vault.keys[index].id ||
        key.parameterSet !== vault.keys[index].parameterSet ||
        key.profile !== vault.keys[index].profile ||
        key.requestCount !== vault.keys[index].requestCount ||
        JSON.stringify(key.sessionBinding) !==
          JSON.stringify(vault.keys[index].sessionBinding) ||
        key.seed !== vault.keys[index].seed,
    )
  ) {
    throw new Error('post_quantum_vault_persist_failed');
  }
}

function withLock<Result>(callback: () => Promise<Result>): Promise<Result> {
  const next = operation.then(callback, callback);
  operation = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function metadata(key: StoredKey): PostQuantumKeyMetadata {
  return {
    id: key.id,
    parameterSet: key.parameterSet,
    profile: key.profile,
    purpose: key.purpose,
    chainId: key.chainId,
    publicKey: key.publicKey,
    requestCount: key.requestCount,
    createdAt: key.createdAt,
    ...(key.boundAddress ? { boundAddress: key.boundAddress } : {}),
    ...(key.sessionBinding
      ? { sessionBinding: structuredClone(key.sessionBinding) }
      : {}),
  };
}

export async function createPostQuantumKey(
  password: VaultAccess,
  purpose: PostQuantumKeyPurpose,
): Promise<PostQuantumKeyMetadata> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  if (!['account', 'session'].includes(purpose)) {
    throw new Error('invalid_post_quantum_purpose');
  }
  return withLock(async () => {
    const seed = randomBytes(32);
    let signer: ReturnType<typeof createStandardSigner> | undefined;
    try {
      signer = createStandardSigner(seed.slice());
      const publicKey = serialiseBytes(signer.publicKey);
      validatePostQuantumPublicKey(publicKey as `0x${string}`);
      const key: StoredKey = {
        id: randomId(),
        parameterSet: PQ_PARAMETER_SET,
        profile: 'STANDARD',
        purpose,
        chainId: HEGOTA_CHAIN_ID,
        publicKey,
        seed: serialiseBytes(seed),
        requestCount: 0,
        createdAt: Date.now(),
      };
      const vault = await readVault(password);
      vault.keys.push(key);
      await writeVault(password, vault);
      return metadata(key);
    } finally {
      signer?.destroy();
      seed.fill(0);
    }
  });
}

export async function listPostQuantumKeys(
  password: VaultAccess,
): Promise<PostQuantumKeyMetadata[]> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  return withLock(async () => (await readVault(password)).keys.map(metadata));
}

export async function bindPostQuantumAccountKey(
  password: string,
  keyId: string,
  address: string,
  publicKey: string,
): Promise<PostQuantumKeyMetadata> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  if (!/^0x[0-9a-f]{40}$/iu.test(address)) {
    throw new Error('invalid_post_quantum_account_address');
  }
  return withLock(async () => {
    const vault = await readVault(password);
    const key = vault.keys.find((candidate) => candidate.id === keyId);
    if (!key || key.purpose !== 'account') {
      throw new Error('post_quantum_key_policy_mismatch');
    }
    if (key.publicKey.toLowerCase() !== publicKey.toLowerCase()) {
      throw new Error('post_quantum_key_mismatch');
    }
    if (
      key.boundAddress &&
      key.boundAddress.toLowerCase() !== address.toLowerCase()
    ) {
      throw new Error('post_quantum_account_binding_mismatch');
    }
    key.boundAddress = address;
    await writeVault(password, vault);
    return metadata(key);
  });
}

type SigningOptions = {
  chainId?: number;
  purpose?: PostQuantumKeyPurpose;
  walletAddress?: string;
  expectedPublicKey?: string;
};

function validateSessionBinding(
  key: StoredKey,
  binding: PostQuantumSessionBinding,
) {
  if (
    key.purpose !== 'session' ||
    !/^0x[0-9a-f]{40}$/iu.test(binding.wallet) ||
    !/^0x[0-9a-f]{13544}$/iu.test(binding.selfSig) ||
    !/^(0|[1-9][0-9]*)$/u.test(binding.keyEpoch)
  ) {
    throw new Error('invalid_session_binding');
  }
  const derived = postQuantumSessionKey(key.publicKey as Hex, binding.nonce);
  if (
    derived.sessionKey.toLowerCase() !==
      binding.grant.sessionKey.toLowerCase() ||
    derived.salt !== binding.grant.salt
  ) {
    throw new Error('invalid_session_binding');
  }
  const typed = buildPostQuantumSessionGrantTypedData(
    binding.wallet,
    key.chainId,
    {
      ...binding.grant,
      spendLimit: BigInt(binding.grant.spendLimit),
      sessionExpiresAt: BigInt(binding.grant.sessionExpiresAt),
    },
  );
  if (
    hashStruct({
      types: typed.types,
      primaryType: typed.primaryType,
      data: typed.message,
    }) !== binding.sessionId
  ) {
    throw new Error('invalid_session_binding');
  }
}

/**
 * Persist public session recovery data inside the encrypted key backup.
 * @param password
 * @param keyId
 * @param binding
 */
export async function bindPostQuantumSessionKey(
  password: VaultAccess,
  keyId: string,
  binding: PostQuantumSessionBinding,
): Promise<void> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  const snapshot = structuredClone(binding);
  return withLock(async () => {
    const vault = await readVault(password);
    const key = vault.keys.find((candidate) => candidate.id === keyId);
    if (!key) {
      throw new Error('post_quantum_key_not_found');
    }
    validateSessionBinding(key, snapshot);
    if (
      key.sessionBinding &&
      JSON.stringify(key.sessionBinding) !== JSON.stringify(snapshot)
    ) {
      throw new Error('session_key_already_bound');
    }
    key.sessionBinding = snapshot;
    await writeVault(password, vault);
  });
}

export async function signWithPostQuantumKey(
  password: VaultAccess,
  keyId: string,
  digest: Uint8Array,
  options: SigningOptions = {},
): Promise<{ signature: Uint8Array; publicKey: string; requestCount: number }> {
  return signPostQuantumMessage(
    password,
    keyId,
    digest,
    'application',
    options,
  );
}

/**
 * Internal native-message signer. Callers must derive the canonical 40-byte frame
 * hash and confirm the decoded transaction before signing. No background RPC is
 * exposed until native transaction validation and confirmation are integrated.
 * Uses the same persisted request budget as application signatures.
 * @param password - The password for the encrypted vault.
 * @param keyId - The account key identifier.
 * @param message - The complete 40-byte frame signing message.
 * @param options - The confirmed account context.
 * @param options.chainId - The confirmed network identifier.
 * @param options.walletAddress - The account bound to this key.
 * @param options.expectedPublicKey - The expected 40-byte public key.
 */
export async function signPostQuantumFrameMessage(
  password: VaultAccess,
  keyId: string,
  message: Uint8Array,
  options: {
    chainId: number;
    walletAddress: string;
    expectedPublicKey: string;
  },
): Promise<{ signature: Uint8Array; publicKey: string; requestCount: number }> {
  if (!/^0x[0-9a-f]{40}$/iu.test(options.walletAddress)) {
    throw new Error('invalid_post_quantum_account_address');
  }
  validatePostQuantumPublicKey(options.expectedPublicKey as `0x${string}`);
  return signPostQuantumMessage(password, keyId, message, 'frame', {
    ...options,
    purpose: 'account',
  });
}

async function signPostQuantumMessage(
  password: VaultAccess,
  keyId: string,
  input: Uint8Array,
  mode: 'application' | 'frame',
  options: SigningOptions,
): Promise<{ signature: Uint8Array; publicKey: string; requestCount: number }> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  if (mode === 'application' && input.length !== 32) {
    throw new Error('invalid_post_quantum_digest');
  }
  if (mode === 'frame' && input.length !== 40) {
    throw new Error('invalid_post_quantum_frame_message');
  }
  // Snapshot before queueing so callers cannot change the message during a vault operation.
  const message = input.slice();
  const signingOptions = { ...options };
  if ((signingOptions.chainId ?? HEGOTA_CHAIN_ID) !== HEGOTA_CHAIN_ID) {
    throw new Error('post_quantum_hegota_only');
  }
  return withLock(async () => {
    const vault = await readVault(password);
    const key = vault.keys.find((candidate) => candidate.id === keyId);
    if (!key) {
      throw new Error('post_quantum_key_not_found');
    }
    if (
      key.chainId !== HEGOTA_CHAIN_ID ||
      (signingOptions.expectedPublicKey &&
        key.publicKey.toLowerCase() !==
          signingOptions.expectedPublicKey.toLowerCase()) ||
      (signingOptions.purpose && key.purpose !== signingOptions.purpose)
    ) {
      throw new Error('post_quantum_key_policy_mismatch');
    }
    if (
      key.purpose === 'account' &&
      (!key.boundAddress ||
        !signingOptions.walletAddress ||
        key.boundAddress.toLowerCase() !==
          signingOptions.walletAddress.toLowerCase())
    ) {
      throw new Error('post_quantum_account_binding_mismatch');
    }
    if (key.requestCount >= STANDARD_REQUEST_LIMIT) {
      throw new Error('post_quantum_request_limit_exceeded');
    }

    // Reserve and persist before deriving the secret or attempting a signature.
    key.requestCount += 1;
    await writeVault(password, vault);
    checkAccess(password);

    const seed = parseBytes(key.seed, 32, 'post_quantum_seed');
    let signer: ReturnType<typeof createStandardSigner> | undefined;
    try {
      signer = createStandardSigner(seed.slice());
      if (
        serialiseBytes(signer.publicKey).toLowerCase() !==
        key.publicKey.toLowerCase()
      ) {
        throw new Error('post_quantum_key_mismatch');
      }
      const signature =
        mode === 'frame' ? signer.signMessage(message) : signer.sign(message);
      if (signature.length !== PQ_SIGNATURE_BYTES) {
        throw new Error('invalid_post_quantum_signature');
      }
      return {
        signature,
        publicKey: key.publicKey,
        requestCount: key.requestCount,
      };
    } finally {
      signer?.destroy();
      seed.fill(0);
    }
  });
}

export async function removePostQuantumKey(
  password: string,
  keyId: string,
): Promise<void> {
  if (!password) {
    throw new Error('post_quantum_password_required');
  }
  return withLock(async () => {
    const vault = await readVault(password);
    const nextKeys = vault.keys.filter((key) => key.id !== keyId);
    if (nextKeys.length === vault.keys.length) {
      throw new Error('post_quantum_key_not_found');
    }
    vault.keys = nextKeys;
    await writeVault(password, vault);
  });
}

/**
 * Stage an encrypted binding only. No password or seed is needed while waiting for a receipt.
 * @param password
 * @param keyId
 * @param address
 * @param backup
 */
export async function stageAccountBinding(
  password: string,
  keyId: string,
  address: string,
  backup: string,
) {
  return withLock(async () => {
    const before = await localforage.getItem<string>(STORAGE_KEY);
    if (
      !before ||
      backup.length > BACKUP_LIMIT ||
      backup !== encryptedBackup(before)
    ) {
      throw new Error('post_quantum_backup_mismatch');
    }
    const vault = await decryptVault(password, before);
    verifyKeyMaterial(vault);
    const key = vault.keys.find((item) => item.id === keyId);
    if (
      !key ||
      key.purpose !== 'account' ||
      key.boundAddress ||
      key.requestCount !== 0 ||
      !/^0x[0-9a-f]{40}$/iu.test(address)
    ) {
      throw new Error('post_quantum_invalid_new_account');
    }
    key.boundAddress = address;
    return {
      before,
      after: await encryptor.encrypt(password, vault),
      publicKey: key.publicKey,
    };
  });
}

export async function commitAccountBinding(staged: {
  before: string;
  after: string;
}) {
  return withLock(async () => {
    if ((await localforage.getItem<string>(STORAGE_KEY)) !== staged.before) {
      throw new Error('post_quantum_vault_changed');
    }
    lockPostQuantumVault();
    await localforage.setItem(STORAGE_KEY, staged.after);
    if ((await localforage.getItem<string>(STORAGE_KEY)) !== staged.after) {
      throw new Error('post_quantum_vault_persist_failed');
    }
  });
}
