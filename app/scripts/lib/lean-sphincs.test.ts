import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { createStandardSigner } from './lean-sphincs';

jest.setTimeout(120000);

describe('leanSPHINCS STANDARD upstream vectors', () => {
  const assertVector = (
    byte: number,
    key: string,
    digest: string,
    expected: string,
  ) => {
    const seed = new Uint8Array(32).fill(byte);
    const signer = createStandardSigner(seed);
    expect(bytesToHex(signer.publicKey)).toBe(key);
    expect(() => signer.sign(new Uint8Array(31))).toThrow('bytes32');
    expect(() => signer.signMessage(new Uint8Array(39))).toThrow('40-byte');
    const sig = signer.sign(hexToBytes(digest));
    expect(sig.length).toBe(6772);
    expect(bytesToHex(sha256(sig))).toBe(expected);
    signer.destroy();
    expect(seed.every((part) => part === 0)).toBe(true);
    expect(() => signer.sign(hexToBytes(digest))).toThrow('destroyed');
  };

  it('matches the Python signer vector for the account key', () => {
    assertVector(
      0x42,
      '24cb80037e58b6dd0463b88301aed59b47e85d11eb9103f406995aa5c2991e03b88add28cf56ce0c',
      '8cf2674ef73e5d9e7474480b91acedba1cd9458296c03fc909982acd90f0a3e0',
      '2583a7a023ca37bd035516ddb26b5515d052937d890069b77f2339f5ff0f153c',
    );
  });

  it('matches the Python signer vector for the session key', () => {
    assertVector(
      0x43,
      '1bc3ba1f328492fc9c470c7df1b54c12bfa39c9d480c68f77b0352d076084aa920f7d2ed94c26506',
      'd1719d1001260b14be2fd71a63e0c7bbf700793de253f430c1660ac6dc53c019',
      '05dec1fae0d78d21909b77115e822d696d4642a57eef600a604a25e7b7f0abb6',
    );
  });

  it('rejects invalid seed lengths', () => {
    expect(() => createStandardSigner(new Uint8Array(31))).toThrow(
      'seed length',
    );
  });

  it('matches the pinned Python signer for a native message with a nonzero tail', () => {
    // Reproduce with core test/fixtures/generate-native-post-quantum-vector.mts.
    const signer = createStandardSigner(new Uint8Array(32).fill(0x42));
    try {
      const message = Uint8Array.from({ length: 40 }, (_, i) => i);
      const signature = signer.signMessage(message);
      expect(signature).toHaveLength(6772);
      expect(bytesToHex(sha256(signature))).toBe(
        'd40802b323396c107e738c789d6487e54277d8bb6dca89d1b9cd4e04e2f07d33',
      );
      const paddedSignature = signer.sign(message.slice(0, 32));
      expect(bytesToHex(sha256(paddedSignature))).not.toBe(
        bytesToHex(sha256(signature)),
      );
    } finally {
      signer.destroy();
    }
    expect(() => signer.signMessage(new Uint8Array(40))).toThrow('destroyed');
  });
});
