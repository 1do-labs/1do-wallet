import localforage from 'localforage';
import { hashStruct, type Hex } from 'viem';
import {
  postQuantumSessionKey,
  buildPostQuantumSessionGrantTypedData,
  HEGOTA_CHAIN_ID,
} from '../../../shared/lib/onedo-runtime/post-quantum';

import { encryptorFactory } from './encryptor-factory';
import { createStandardSigner, STANDARD_REQUEST_LIMIT } from './lean-sphincs';
import {
  verifyCurrentBackup,
  backupStatus,
  bindPostQuantumSessionKey,
  createPostQuantumKey,
  exportPostQuantumVault,
  importPostQuantumVault,
  bindPostQuantumAccountKey,
  listPostQuantumKeys,
  removePostQuantumKey,
  signWithPostQuantumKey,
  signPostQuantumFrameMessage,
} from './post-quantum-vault';

jest.mock('localforage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('./encryptor-factory', () => ({
  encryptorFactory: jest.fn(() => ({ encrypt: jest.fn(), decrypt: jest.fn() })),
}));
jest.mock('./lean-sphincs', () => ({
  STANDARD_REQUEST_LIMIT: 130687,
  createStandardSigner: jest.fn(),
}));

const publicKey = `0x${'12'.repeat(40)}`;
const address = `0x${'ab'.repeat(20)}`;
const digest = new Uint8Array(32).fill(1);
const encryptor = jest.mocked(encryptorFactory).mock.results[0].value;
const getItem = jest.mocked(localforage.getItem);
const setItem = jest.mocked(localforage.setItem);
const makeSigner = jest.mocked(createStandardSigner);
const sign = jest.fn();
const signMessage = jest.fn();
const destroy = jest.fn();
let stored: string | null;

function storedVault(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    keys: [
      {
        id: 'key1',
        purpose: 'session',
        chainId: HEGOTA_CHAIN_ID,
        publicKey,
        seed: `0x${'34'.repeat(32)}`,
        requestCount: 0,
        createdAt: 1,
        ...overrides,
      },
    ],
  };
}

describe('Post quantum encrypted vault', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stored = null;
    getItem.mockImplementation(async () => stored);
    setItem.mockImplementation(async (_key, value) => {
      stored = value as string;
      return value;
    });
    encryptor.encrypt.mockImplementation(
      async (password: string, value: unknown) =>
        JSON.stringify({ password, value }),
    );
    encryptor.decrypt.mockImplementation(
      async (password: string, value: string) => {
        const parsed = JSON.parse(value);
        if (password !== parsed.password) {
          throw new Error('wrong_password');
        }
        return parsed.value;
      },
    );
    sign.mockReturnValue(new Uint8Array(6772));
    signMessage.mockReset().mockReturnValue(new Uint8Array(6772));
    makeSigner.mockImplementation(() => ({
      publicKey: new Uint8Array(40).fill(0x12),
      sign,
      signMessage,
      destroy,
    }));
  });

  it('only verifies the current vault for this bound key and expires on a signing attempt', async () => {
    const receipts = new Map<string, string>();
    getItem.mockImplementation(
      async (k) =>
        receipts.get(k) ?? (k.includes('.verified.') ? null : stored),
    );
    setItem.mockImplementation(async (k, v) => {
      if (k.includes('.verified.')) {
        receipts.set(k, v as string);
      } else {
        stored = v as string;
      }
      return v;
    });
    expect(await backupStatus(address, publicKey)).toBe('missing');
    await seedVault({ purpose: 'account', boundAddress: address });
    const backup = await exportPostQuantumVault('password');
    expect(await backupStatus(address, publicKey)).toBe('unchecked');
    await expect(
      verifyCurrentBackup('password', backup, address, '0x1234'),
    ).rejects.toThrow('key_mismatch');
    await expect(
      verifyCurrentBackup('wrong', backup, address, publicKey),
    ).rejects.toThrow('wrong_password');
    await verifyCurrentBackup('password', backup, address, publicKey);
    expect(await backupStatus(address, publicKey)).toBe('verified');
    expect(await backupStatus(address, '0x1234')).toBe('unchecked');
    expect(await backupStatus('0x1234', publicKey)).toBe('unchecked');
    await signWithPostQuantumKey('password', 'key1', digest, {
      purpose: 'account',
      walletAddress: address,
    });
    expect(await backupStatus(address, publicKey)).toBe('stale');
    await expect(
      verifyCurrentBackup('password', backup, address, publicKey),
    ).rejects.toThrow('backup_mismatch');
    expect((await listPostQuantumKeys('password'))[0].requestCount).toBe(1);
  });
  async function seedVault(overrides: Record<string, unknown> = {}) {
    stored = await encryptor.encrypt('password', storedVault(overrides));
  }

  it('preserves native message tails and shares the persisted application request counter', async () => {
    await seedVault({ purpose: 'account', boundAddress: address });
    const options = {
      chainId: HEGOTA_CHAIN_ID,
      walletAddress: address,
      expectedPublicKey: publicKey,
    };
    const native = Uint8Array.from({ length: 40 }, (_, i) => i + 1);
    signMessage.mockImplementation((message) => {
      expect(JSON.parse(stored as string).value.keys[0].requestCount).toBe(2);
      expect(message).toEqual(native);
      return new Uint8Array(6772);
    });
    await signWithPostQuantumKey('password', 'key1', digest, options);
    expect(
      (await signPostQuantumFrameMessage('password', 'key1', native, options))
        .requestCount,
    ).toBe(2);
    expect(signMessage).toHaveBeenCalledTimes(1);
    expect(sign).toHaveBeenCalledTimes(1);
    await expect(
      signPostQuantumFrameMessage('password', 'key1', digest, options),
    ).rejects.toThrow('frame_message');
    await expect(
      signWithPostQuantumKey('password', 'key1', native, options),
    ).rejects.toThrow('digest');
    expect((await listPostQuantumKeys('password'))[0].requestCount).toBe(2);
  });

  it('requires a bound account key and Devnet-1 for native signing and counts failures', async () => {
    const native = new Uint8Array(40).fill(1);
    const options = {
      chainId: HEGOTA_CHAIN_ID,
      walletAddress: address,
      expectedPublicKey: publicKey,
    };
    await seedVault();
    await expect(
      signPostQuantumFrameMessage('password', 'key1', native, options),
    ).rejects.toThrow('policy_mismatch');
    await seedVault({ purpose: 'account', boundAddress: address });
    await expect(
      signPostQuantumFrameMessage('password', 'key1', native, {
        ...options,
        chainId: 1,
      }),
    ).rejects.toThrow('hegota_only');
    signMessage.mockImplementationOnce(() => {
      throw new Error('native_failed');
    });
    await expect(
      signPostQuantumFrameMessage('password', 'key1', native, options),
    ).rejects.toThrow('native_failed');
    expect((await listPostQuantumKeys('password'))[0].requestCount).toBe(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('returns metadata without exposing the secret seed', async () => {
    const key = await createPostQuantumKey('password', 'session');
    expect(key.publicKey).toBe(publicKey);
    expect(key.profile).toBe('STANDARD');
    expect(key.parameterSet).toBe('leanSPHINCS:160-v1');
    expect(key).not.toHaveProperty('seed');
    expect(await listPostQuantumKeys('password')).toEqual([key]);
    expect(destroy).toHaveBeenCalledTimes(1);
    await removePostQuantumKey('password', key.id);
    expect(await listPostQuantumKeys('password')).toEqual([]);
  });

  it('exports encrypted data and restores it into an empty vault', async () => {
    await seedVault({
      requestCount: 42,
      purpose: 'account',
      boundAddress: address,
    });
    const backup = await exportPostQuantumVault('password');
    const envelope = JSON.parse(backup);
    expect(Object.keys(envelope).sort()).toEqual([
      'encryptedVault',
      'format',
      'version',
    ]);
    expect(envelope.encryptedVault).toBe(stored);
    stored = null;
    const keys = await importPostQuantumVault('password', backup);
    expect(keys[0]).toMatchObject({ requestCount: 42, boundAddress: address });
    expect(keys[0]).not.toHaveProperty('seed');
    expect((await listPostQuantumKeys('password'))[0]).toEqual(keys[0]);
  });

  it('only accepts an extension preserving all keys and counters', async () => {
    await seedVault({ requestCount: 12 });
    const original = stored;
    const backup = JSON.parse(await exportPostQuantumVault('password'));
    const restore = async (count: number, id = 'key1') => {
      const vault = storedVault({ id, requestCount: count });
      vault.keys.push({
        ...vault.keys[0],
        id: 'key2',
        seed: `0x${'55'.repeat(32)}`,
        publicKey: `0x${'56'.repeat(40)}`,
      });
      backup.encryptedVault = await encryptor.encrypt('password', vault);
      return importPostQuantumVault('password', JSON.stringify(backup));
    };
    makeSigner.mockImplementation((seed) => ({
      publicKey: new Uint8Array(40).fill(seed[0] === 0x55 ? 0x56 : 0x12),
      sign,
      signMessage,
      destroy,
    }));
    await expect(restore(11)).rejects.toThrow('backup_stale');
    await expect(restore(13, 'key3')).rejects.toThrow('backup_conflict');
    expect(stored).toBe(original);
    expect(await restore(13)).toHaveLength(2);
    expect((await listPostQuantumKeys('password'))[0].requestCount).toBe(13);
  });

  it('accepts a higher counter for the same keys but rejects stale and changed bindings', async () => {
    await seedVault({ requestCount: 10 });
    const stale = await exportPostQuantumVault('password');
    const original = stored;
    await seedVault({ requestCount: 11 });
    const current = await exportPostQuantumVault('password');
    const latest = stored;
    await seedVault({ requestCount: 11, boundAddress: address });
    const changed = await exportPostQuantumVault('password');
    stored = original;
    await expect(
      importPostQuantumVault('password', current),
    ).resolves.toMatchObject([{ requestCount: 11 }]);
    await expect(importPostQuantumVault('password', stale)).rejects.toThrow(
      'backup_stale',
    );
    await expect(importPostQuantumVault('password', changed)).rejects.toThrow(
      'backup_conflict',
    );
    expect(stored).toBe(latest);
  });

  it('checks the deployment key and address before importing into empty storage', async () => {
    await seedVault({ purpose: 'account', boundAddress: address });
    const backup = await exportPostQuantumVault('password');
    stored = null;
    const wrong = `0x${'23'.repeat(20)}`;
    await expect(
      importPostQuantumVault('password', backup, { address: wrong, publicKey }),
    ).rejects.toThrow('deployment_key_mismatch');
    await expect(
      importPostQuantumVault('password', backup, { address, publicKey: wrong }),
    ).rejects.toThrow('deployment_key_mismatch');
    expect(stored).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    await expect(
      importPostQuantumVault('password', backup, { address, publicKey }),
    ).resolves.toHaveLength(1);
  });

  it('rejects backup errors and preserves an existing vault', async () => {
    await seedVault({ requestCount: 12 });
    const backup = await exportPostQuantumVault('password');
    const original = stored;
    await expect(
      importPostQuantumVault('password', backup),
    ).resolves.toHaveLength(1);
    expect(setItem).not.toHaveBeenCalled();
    expect(stored).toBe(original);
    await expect(exportPostQuantumVault('wrong')).rejects.toThrow(
      'wrong_password',
    );
    stored = null;
    await expect(importPostQuantumVault('wrong', backup)).rejects.toThrow(
      'wrong_password',
    );
    for (const invalid of [
      'null',
      '{}',
      'invalid',
      JSON.stringify({
        format: '1do-lean-sphincs-encrypted-backup',
        version: 2,
      }),
    ]) {
      await expect(importPostQuantumVault('password', invalid)).rejects.toThrow(
        'invalid_post_quantum_backup',
      );
    }
    expect(stored).toBeNull();
    await expect(
      importPostQuantumVault('password', 'x'.repeat(5_000_001)),
    ).rejects.toThrow('too_large');
    await expect(exportPostQuantumVault('password')).rejects.toThrow(
      'vault_empty',
    );
    await expect(exportPostQuantumVault('')).rejects.toThrow(
      'password_required',
    );
    await expect(importPostQuantumVault('', backup)).rejects.toThrow(
      'password_required',
    );
  });

  it('keeps the count for untagged v1 keys and refuses unsupported signing profiles', async () => {
    await seedVault({ requestCount: 42 });
    expect((await listPostQuantumKeys('password'))[0]).toMatchObject({
      parameterSet: 'leanSPHINCS:160-v1',
      profile: 'STANDARD',
      requestCount: 42,
    });
    for (const fields of [
      { parameterSet: 'unknown', profile: 'STANDARD' },
      { parameterSet: 'leanSPHINCS:160-v1', profile: 'AUTOMATED' },
      { profile: 'STANDARD' },
    ]) {
      await seedVault(fields);
      await expect(
        signWithPostQuantumKey('password', 'key1', digest),
      ).rejects.toThrow('unsupported_post_quantum_key_profile');
    }
    expect(makeSigner).not.toHaveBeenCalled();
  });

  it('persists each signing request before signing and serialises concurrency', async () => {
    await seedVault();
    sign.mockImplementation(() => {
      expect(JSON.parse(stored as string).value.keys[0].requestCount).toBe(
        sign.mock.calls.length,
      );
      return new Uint8Array(6772);
    });
    const results = await Promise.all([
      signWithPostQuantumKey('password', 'key1', digest),
      signWithPostQuantumKey('password', 'key1', digest),
    ]);
    expect(results.map((result) => result.requestCount)).toEqual([1, 2]);
    expect(destroy).toHaveBeenCalledTimes(2);
  });

  it('counts failed signatures and continues after an error', async () => {
    await seedVault();
    sign.mockImplementationOnce(() => {
      throw new Error('sign_failed');
    });
    await expect(
      signWithPostQuantumKey('password', 'key1', digest),
    ).rejects.toThrow('sign_failed');
    expect(
      (await signWithPostQuantumKey('password', 'key1', digest)).requestCount,
    ).toBe(2);
  });

  it('refuses signing when persistence fails or readback differs', async () => {
    await seedVault();
    setItem.mockRejectedValueOnce(new Error('disk_failure'));
    await expect(
      signWithPostQuantumKey('password', 'key1', digest),
    ).rejects.toThrow('disk_failure');
    setItem.mockImplementationOnce(async (_key, value) => value);
    await expect(
      signWithPostQuantumKey('password', 'key1', digest),
    ).rejects.toThrow('persist_failed');
    expect(makeSigner).not.toHaveBeenCalled();
  });

  it('enforces the official request limit', async () => {
    await seedVault({ requestCount: STANDARD_REQUEST_LIMIT - 1 });
    expect(
      (await signWithPostQuantumKey('password', 'key1', digest)).requestCount,
    ).toBe(STANDARD_REQUEST_LIMIT);
    await expect(
      signWithPostQuantumKey('password', 'key1', digest),
    ).rejects.toThrow('limit_exceeded');
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it('enforces chain, purpose and account binding', async () => {
    await seedVault({ purpose: 'account', boundAddress: address });
    await expect(
      signWithPostQuantumKey('password', 'key1', digest, { chainId: 1 }),
    ).rejects.toThrow('hegota_only');
    await expect(
      signWithPostQuantumKey('password', 'key1', digest, {
        purpose: 'session',
      }),
    ).rejects.toThrow('policy_mismatch');
    await expect(
      signWithPostQuantumKey('password', 'key1', digest),
    ).rejects.toThrow('binding_mismatch');
    await expect(
      signWithPostQuantumKey('password', 'key1', digest, {
        walletAddress: address,
      }),
    ).resolves.toHaveProperty('requestCount', 1);
  });

  it('binds an unbound account key once after matching its on-chain public key', async () => {
    await seedVault({ purpose: 'account' });
    await expect(
      signWithPostQuantumKey('password', 'key1', digest, {
        walletAddress: address,
      }),
    ).rejects.toThrow('binding_mismatch');
    await expect(
      bindPostQuantumAccountKey(
        'password',
        'key1',
        address,
        `0x${'56'.repeat(40)}`,
      ),
    ).rejects.toThrow('key_mismatch');
    const key = await bindPostQuantumAccountKey(
      'password',
      'key1',
      address,
      publicKey,
    );
    expect(key.boundAddress).toBe(address);
    await expect(
      signWithPostQuantumKey('password', 'key1', digest, {
        walletAddress: address,
        purpose: 'account',
        expectedPublicKey: `0x${'56'.repeat(40)}`,
      }),
    ).rejects.toThrow('policy_mismatch');
    expect(key).not.toHaveProperty('seed');
    await expect(
      bindPostQuantumAccountKey(
        'password',
        'key1',
        `0x${'cd'.repeat(20)}`,
        publicKey,
      ),
    ).rejects.toThrow('binding_mismatch');
    await expect(
      signWithPostQuantumKey('password', 'key1', digest, {
        walletAddress: address,
      }),
    ).resolves.toHaveProperty('requestCount', 1);
  });

  it('rejects corrupt vaults, unsafe counters and wrong passwords', async () => {
    for (const requestCount of [-1, 1.5, STANDARD_REQUEST_LIMIT + 1]) {
      await seedVault({ requestCount });
      await expect(listPostQuantumKeys('password')).rejects.toThrow(
        'invalid_post_quantum_vault',
      );
    }
    await seedVault();
    await expect(listPostQuantumKeys('wrong')).rejects.toThrow(
      'wrong_password',
    );
    getItem.mockResolvedValueOnce(1 as never);
    await expect(listPostQuantumKeys('password')).rejects.toThrow(
      'invalid_post_quantum_vault',
    );
  });

  it('rejects a seed that derives a different public key and consumes the request', async () => {
    await seedVault({ publicKey: `0x${'56'.repeat(40)}` });
    await expect(
      signWithPostQuantumKey('password', 'key1', digest),
    ).rejects.toThrow('key_mismatch');
    expect(sign).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect((await listPostQuantumKeys('password'))[0].requestCount).toBe(1);
  });

  it('preserves the session nonce and grant in encrypted backups', async () => {
    await seedVault();
    const nonce = `0x${'ab'.repeat(32)}` as Hex;
    const wallet = address as Hex;
    const grant = {
      ...postQuantumSessionKey(publicKey as Hex, nonce),
      payee: wallet,
      token: wallet,
      spendLimit: '100',
      sessionExpiresAt: '4102444800',
    };
    const typed = buildPostQuantumSessionGrantTypedData(
      wallet,
      HEGOTA_CHAIN_ID,
      { ...grant, spendLimit: 100n, sessionExpiresAt: 4102444800n },
    );
    const binding = {
      wallet,
      grant,
      nonce,
      keyEpoch: '0',
      selfSig: `0x${'11'.repeat(6772)}` as Hex,
      sessionId: hashStruct({
        types: typed.types,
        primaryType: typed.primaryType,
        data: typed.message,
      }),
    };
    await bindPostQuantumSessionKey('password', 'key1', binding);
    const backup = await exportPostQuantumVault('password');
    stored = null;
    await importPostQuantumVault('password', backup);
    expect((await listPostQuantumKeys('password'))[0].sessionBinding).toEqual(
      binding,
    );
    await expect(
      bindPostQuantumSessionKey('password', 'key1', {
        ...binding,
        nonce: `0x${'cd'.repeat(32)}`,
      }),
    ).rejects.toThrow('invalid_session_binding');
  });
});
