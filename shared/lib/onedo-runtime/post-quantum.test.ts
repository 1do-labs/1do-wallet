import { encodeAbiParameters } from 'viem';
import {
  buildPostQuantumSessionGrantTypedData,
  buildPostQuantumSettlementTypedData,
  parsePostQuantumDigest,
  prepareOwnerProof,
  postQuantumERC7913Signer,
  readPostQuantumAccountPublicKey,
  postQuantumDigest,
  postQuantumExecutionDigest,
  postQuantumExecutionCalldata,
  postQuantumSessionEnvelope,
  postQuantumSessionKey,
  validatePostQuantumPublicKey,
} from './post-quantum';

const wallet = '0x2413d83cd1bfb45eb033e656fb5c98b04838dd19' as const;
const publicKey =
  '0x24cb80037e58b6dd0463b88301aed59b47e85d11eb9103f406995aa5c2991e03b88add28cf56ce0c' as const;
const signature = `0x${'ab'.repeat(6772)}` as const;

describe('leanSPHINCS runtime protocol helpers', () => {
  const verifier = `0x${'ab'.repeat(20)}` as const;
  function mockProvider(
    signer = postQuantumERC7913Signer(verifier, publicKey),
    code = '0x6000',
    policy = '0x',
  ) {
    const seed = `0x${publicKey.slice(2, 42)}${'00'.repeat(12)}` as const;
    const root = `0x${publicKey.slice(42)}${'00'.repeat(12)}` as const;
    return jest
      .fn()
      .mockResolvedValueOnce('0x2a0f1895')
      .mockResolvedValueOnce('0x6000')
      .mockResolvedValueOnce(
        encodeAbiParameters(
          [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
          [seed, root, 0n],
        ),
      )
      .mockResolvedValueOnce(encodeAbiParameters([{ type: 'bytes' }], [signer]))
      .mockResolvedValueOnce(
        encodeAbiParameters([{ type: 'address' }], [verifier]),
      )
      .mockResolvedValueOnce(
        encodeAbiParameters(
          [{ type: 'address' }],
          ['0x1a642f0E3c3aF545E7AcBD38b07251B3990914F1'],
        ),
      )
      .mockResolvedValueOnce(code)
      .mockResolvedValueOnce(policy)
      .mockResolvedValueOnce('0x2a0f1895');
  }

  it('reads account keys only from a direct contract on the current Hegota provider', async () => {
    const request = mockProvider();
    expect(postQuantumERC7913Signer(verifier, publicKey)).toBe(
      verifier + publicKey.slice(2),
    );
    await expect(
      readPostQuantumAccountPublicKey({ request }, wallet),
    ).resolves.toBe(publicKey);
    request.mockResolvedValueOnce('0x1');
    await expect(
      readPostQuantumAccountPublicKey({ request }, wallet),
    ).rejects.toThrow('hegota_only');
    request
      .mockResolvedValueOnce('0x2a0f1895')
      .mockResolvedValueOnce('0xef0100abcd');
    await expect(
      readPostQuantumAccountPublicKey({ request }, wallet),
    ).rejects.toThrow('direct_account_required');
  });
  it('rejects inconsistent ERC-7913 signer data and missing or delegated verifier code', async () => {
    await expect(
      readPostQuantumAccountPublicKey(
        { request: mockProvider('0xab') },
        wallet,
      ),
    ).rejects.toThrow('signer_mismatch');
    for (const code of ['0x', '0xef0100abcd', '0xef0101abcd']) {
      await expect(
        readPostQuantumAccountPublicKey(
          { request: mockProvider(undefined, code) },
          wallet,
        ),
      ).rejects.toThrow('direct_account_required');
    }
  });

  it('uses either owner proof independently when the account explicitly permits it', async () => {
    const input = {
      wallet,
      chainId: 705632405,
      hash: `0x${'12'.repeat(32)}` as const,
      keyEpoch: 0n,
    };
    const digest = postQuantumDigest(input);
    const ecdsa =
      '0x713608d59db4d526afca166e55e4066e0ed8e7f93fca662685e7f9c270e75fd63c2507f81e1c8d4df7e3c215f6b3c9203fd407a75302c5a73be101ce893a526e1c';
    const provider = () => ({
      request: mockProvider(
        undefined,
        undefined,
        encodeAbiParameters([{ type: 'bool' }], [true]),
      ),
    });
    const pq = await prepareOwnerProof(provider(), input, digest);
    expect(pq.signature).toBeUndefined();
    expect(pq.assemble(signature)).toBe(signature);
    expect(() => pq.assemble('0xab')).toThrow('policy_mismatch');
    const classical = await prepareOwnerProof(provider(), input, digest, ecdsa);
    expect(classical.signature).toBe(ecdsa);
    expect(() => classical.assemble(signature)).toThrow('policy_mismatch');
    await expect(
      prepareOwnerProof(provider(), input, digest, '0x'),
    ).rejects.toThrow('invalid_hybrid_cosignature');
  });

  it('checks the live co-signer and epoch before combining both proofs', async () => {
    const input = {
      wallet,
      chainId: 705632405,
      hash: `0x${'12'.repeat(32)}` as const,
      keyEpoch: 0n,
    };
    const digest = postQuantumDigest(input);
    const classical =
      '0x713608d59db4d526afca166e55e4066e0ed8e7f93fca662685e7f9c270e75fd63c2507f81e1c8d4df7e3c215f6b3c9203fd407a75302c5a73be101ce893a526e1c';
    const result = await prepareOwnerProof(
      { request: mockProvider() },
      input,
      digest,
      classical,
    );
    expect(result.publicKey).toBe(publicKey);
    expect(result.assemble(signature)).toBe(classical + signature.slice(2));
    await expect(
      prepareOwnerProof({ request: mockProvider() }, input, digest),
    ).rejects.toThrow('policy_mismatch');
    await expect(
      prepareOwnerProof(
        { request: mockProvider() },
        { ...input, keyEpoch: 1n },
        digest,
        classical,
      ),
    ).rejects.toThrow('stale_authorization');
    const different = { ...input, hash: `0x${'13'.repeat(32)}` as const };
    await expect(
      prepareOwnerProof(
        { request: mockProvider() },
        different,
        postQuantumDigest(different),
        classical,
      ),
    ).rejects.toThrow('invalid_hybrid_cosignature');
  });

  it('parses only complete 32-byte authorization digests', () => {
    expect(parsePostQuantumDigest(`0x${'ab'.repeat(32)}`)).toStrictEqual(
      new Uint8Array(32).fill(0xab),
    );
    expect(() => parsePostQuantumDigest('0xabc')).toThrow(
      'invalid_post_quantum_digest',
    );
  });

  it('binds session identifiers to the full public key and nonce', () => {
    const first = postQuantumSessionKey(publicKey, `0x${'00'.repeat(31)}01`);
    const second = postQuantumSessionKey(publicKey, `0x${'00'.repeat(31)}02`);
    expect(first.sessionKey).toMatch(/^0x[0-9a-f]{40}$/iu);
    expect(first.salt).not.toBe(second.salt);
    expect(first.salt).toHaveLength(66);
  });

  it('checks public key structure and signature envelope length', () => {
    expect(() => validatePostQuantumPublicKey(`0x${'00'.repeat(40)}`)).toThrow(
      'invalid_post_quantum_public_key',
    );
    expect(() =>
      postQuantumSessionEnvelope(publicKey, `0x${'00'.repeat(32)}`, signature),
    ).not.toThrow();
    expect(() =>
      postQuantumSessionEnvelope(publicKey, `0x${'00'.repeat(32)}`, '0xab'),
    ).toThrow('invalid_post_quantum_signature');
  });

  it('builds owner and settlement payloads only for Hegota', () => {
    expect(
      buildPostQuantumSessionGrantTypedData(wallet, 705632405, {
        sessionKey: wallet,
        payee: wallet,
        token: wallet,
        spendLimit: 2n,
        sessionExpiresAt: 3n,
        salt: `0x${'00'.repeat(32)}`,
      }).domain.version,
    ).toBe('2');
    expect(
      buildPostQuantumSettlementTypedData(wallet, 705632405, {
        sessionId: `0x${'00'.repeat(32)}`,
        newTotalPaid: 2n,
      }).domain.version,
    ).toBe('2');
    expect(() =>
      buildPostQuantumSettlementTypedData(wallet, 1, {
        sessionId: `0x${'00'.repeat(32)}`,
        newTotalPaid: 2n,
      }),
    ).toThrow('post_quantum_hegota_only');
  });

  it('wraps account authorization and prepares executeWithSig calldata', () => {
    const digest = postQuantumDigest({
      wallet,
      chainId: 705632405,
      hash: `0x${'12'.repeat(32)}`,
      keyEpoch: 0n,
    });
    expect(digest).toMatch(/^0x[0-9a-f]{64}$/iu);
    const execution = {
      wallet,
      target: wallet,
      value: 0n,
      data: '0x' as const,
      chainId: 705632405,
      nonce: 1n,
      keyEpoch: 0n,
      deadline: 1n,
    };
    expect(postQuantumExecutionDigest(execution)).toMatch(/^0x[0-9a-f]{64}$/iu);
    expect(postQuantumExecutionCalldata(execution, signature)).toMatch(
      /^0x[0-9a-f]+$/iu,
    );
    expect(() => postQuantumExecutionCalldata(execution, '0xab')).toThrow(
      'invalid_post_quantum_signature',
    );
  });
});
