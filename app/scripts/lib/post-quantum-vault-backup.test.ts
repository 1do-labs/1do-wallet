import { webcrypto } from 'crypto';
import localforage from 'localforage';
import { HEGOTA_CHAIN_ID } from '../../../shared/lib/onedo-runtime/post-quantum';
import { encryptorFactory } from './encryptor-factory';
import {
  unlockPostQuantumVault,
  lockPostQuantumVault,
  requireSigningSession,
  hasSigningSession,
  stageAccountBinding,
  commitAccountBinding,
  bindPostQuantumAccountKey,
  createPostQuantumKey,
  exportPostQuantumVault,
  importPostQuantumVault,
  listPostQuantumKeys,
  signWithPostQuantumKey,
} from './post-quantum-vault';

// Exercise real WebCrypto encryption and the real STANDARD signer. Storage alone
// is in memory, so this test never accesses a browser wallet or real user keys.
jest.mock('localforage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

// Real STANDARD key generation and WebCrypto can exceed three minutes on Windows CI.
jest.setTimeout(600000);

describe('Post quantum encrypted backup round trip', () => {
  let stored: string | null;
  const getItem = jest.mocked(localforage.getItem);
  const setItem = jest.mocked(localforage.setItem);

  beforeEach(async () => {
    stored = null;
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: webcrypto,
    });
    Object.defineProperty(globalThis, 'CryptoKey', {
      configurable: true,
      value: (
        await webcrypto.subtle.importKey(
          'raw',
          new Uint8Array(32),
          'AES-GCM',
          false,
          ['encrypt'],
        )
      ).constructor,
    });
    getItem.mockImplementation(async () => stored);
    setItem.mockImplementation(async (_key, value) => {
      stored = value as string;
      return value;
    });
  });

  it('requires the latest encrypted export and never overwrites a changed vault', async () => {
    const password = 'only-for-backup-test';
    const address = `0x${'12'.repeat(20)}`;
    const key = await createPostQuantumKey(password, 'account');
    const backup = await exportPostQuantumVault(password);
    const stage = () => stageAccountBinding(password, key.id, address, backup);
    const staged = await stage();
    expect(staged.publicKey).toBe(key.publicKey);
    await createPostQuantumKey(password, 'account');
    await expect(stage()).rejects.toThrow('backup_mismatch');
    await expect(commitAccountBinding(staged)).rejects.toThrow('vault_changed');
    const fresh = await exportPostQuantumVault(password);
    await commitAccountBinding(
      await stageAccountBinding(password, key.id, address, fresh),
    );
    const keys = await listPostQuantumKeys(password);
    expect(keys).toHaveLength(2);
    expect(keys.find((item) => item.id === key.id)?.boundAddress).toBe(address);
  });

  it('restores real encrypted key material, binding and count and produces the same signature', async () => {
    const password = 'disposable-backup-roundtrip-test-password';
    const walletAddress = `0x${'ab'.repeat(20)}`;
    const digest = new Uint8Array(32).fill(0x73);
    const options = {
      chainId: HEGOTA_CHAIN_ID,
      purpose: 'account' as const,
      walletAddress,
    };
    const key = await createPostQuantumKey(password, 'account');
    await bindPostQuantumAccountKey(
      password,
      key.id,
      walletAddress,
      key.publicKey,
    );
    await expect(unlockPostQuantumVault(password, () => true)).resolves.toBe(
      true,
    );
    const access = requireSigningSession();
    expect(access.key.key.extractable).toBe(false);
    const original = await signWithPostQuantumKey(
      access,
      key.id,
      digest,
      options,
    );
    expect(original.signature).toHaveLength(6772);
    expect(original.requestCount).toBe(1);
    expect((await listPostQuantumKeys(access))[0].requestCount).toBe(1);
    lockPostQuantumVault();
    expect(hasSigningSession()).toBe(false);
    expect(requireSigningSession).toThrow();
    await expect(
      signWithPostQuantumKey(access, key.id, digest, options),
    ).rejects.toThrow('wallet_locked');
    const pendingUnlock = unlockPostQuantumVault(password, () => true);
    lockPostQuantumVault();
    await expect(pendingUnlock).resolves.toBe(false);
    expect(hasSigningSession()).toBe(false);

    const backup = await exportPostQuantumVault(password);
    const envelope = JSON.parse(backup);
    expect(envelope.encryptedVault).toBe(stored);
    const vault = await encryptorFactory(600000).decrypt(
      password,
      envelope.encryptedVault,
    );
    const { seed } = (vault as { keys: { seed: string }[] }).keys[0];
    expect(seed).toMatch(/^0x[0-9a-f]{64}$/u);
    expect(backup).not.toContain(seed);
    expect(backup).not.toContain(seed.slice(2));
    expect(backup).not.toContain('"seed"');

    await expect(
      importPostQuantumVault(password, backup),
    ).resolves.toMatchObject([{ id: key.id, requestCount: 1 }]);
    expect(stored).toBe(envelope.encryptedVault);

    // Simulate a new empty wallet storage, keeping only its encrypted backup.
    stored = null;
    await expect(
      importPostQuantumVault('incorrect-password', backup),
    ).rejects.toThrow();
    expect(stored).toBeNull();
    const ciphertext = JSON.parse(envelope.encryptedVault);
    ciphertext.data = `${ciphertext.data.startsWith('A') ? 'B' : 'A'}${ciphertext.data.slice(1)}`;
    await expect(
      importPostQuantumVault(
        password,
        JSON.stringify({
          ...envelope,
          encryptedVault: JSON.stringify(ciphertext),
        }),
      ),
    ).rejects.toThrow();
    expect(stored).toBeNull();

    const restored = await importPostQuantumVault(password, backup);
    expect(restored).toEqual([
      {
        ...key,
        boundAddress: walletAddress,
        requestCount: 1,
      },
    ]);
    expect(restored[0]).not.toHaveProperty('seed');
    expect(await listPostQuantumKeys(password)).toEqual(restored);
    const afterRestore = await signWithPostQuantumKey(
      password,
      key.id,
      digest,
      options,
    );
    expect(afterRestore.publicKey).toBe(original.publicKey);
    expect(afterRestore.signature).toEqual(original.signature);
    expect(afterRestore.requestCount).toBe(2);
    expect((await listPostQuantumKeys(password))[0].requestCount).toBe(2);
  });
});
