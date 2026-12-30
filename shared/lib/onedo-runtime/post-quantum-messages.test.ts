import { concatHex, fromRlp, sliceHex, toRlp, type Hex } from 'viem';
import { it as jestIt } from '@jest/globals';
import vectors from './frame-hash-vectors.json';
import {
  buildPostQuantumApplicationMessage,
  buildPostQuantumFrameMessage,
  validatePostQuantumFrameMessage,
  PQ_PUBLIC_KEY_BYTES,
  PQ_SECRET_SEED_BYTES,
} from './post-quantum-messages';

function requireFixture<Value>(value: Value | undefined): Value {
  if (value === undefined) {
    throw new Error('Missing official transaction fixture');
  }
  return value;
}

// ethereum/EIPs assets/eip-8141/transaction-hash-vectors.json, Devnet-1 pin 19ca3abf.
describe('post-quantum signing messages', () => {
  it('preserves the 40-byte key and 32-byte seed formats', () => {
    expect(PQ_PUBLIC_KEY_BYTES).toBe(40);
    expect(PQ_SECRET_SEED_BYTES).toBe(32);
  });

  jestIt.each(vectors)(
    'matches the official EIP-8141 wide hash for $name',
    (vector) => {
      if (!vector.wideSigHash) {
        expect(vector.name).toBe('elided-flag-set');
        expect(() =>
          buildPostQuantumFrameMessage(vector.rawTransaction as Hex),
        ).toThrow('frame_claim');
        return;
      }
      const message = buildPostQuantumFrameMessage(
        vector.rawTransaction as Hex,
      );
      expect(message).toBe(vector.wideSigHash);
      expect(buildPostQuantumFrameMessage(vector.signingPreimage as Hex)).toBe(
        message,
      );
      expect(sliceHex(message, 0, 32)).toBe(vector.sigHash);
      expect(validatePostQuantumFrameMessage(message)).toBe(message);
      expect(message).not.toBe(
        buildPostQuantumApplicationMessage(vector.sigHash as Hex),
      );
    },
  );

  it('keeps application digest padding separate and rejects wrong lengths', () => {
    const digest = `0x${'ab'.repeat(32)}` as Hex;
    expect(buildPostQuantumApplicationMessage(digest)).toBe(
      `${digest}0000000000000000`,
    );
    for (const invalid of ['0x', '0x0', '0xzz', `${digest}00`]) {
      expect(() => buildPostQuantumApplicationMessage(invalid as Hex)).toThrow(
        'invalid_post_quantum_digest',
      );
    }
    expect(() => validatePostQuantumFrameMessage(digest)).toThrow(
      'frame_message',
    );
    expect(() => buildPostQuantumFrameMessage('0x02c0')).toThrow(
      'frame_transaction',
    );
    expect(() => buildPostQuantumFrameMessage('0x06c0')).toThrow(
      'frame_transaction',
    );
  });

  it('commits to proof lengths and claim contents while eliding only proof bytes', () => {
    const vector = requireFixture(
      vectors.find((item) => item.name === 'mixed'),
    );
    type Frame = [Hex, Hex, Hex, Hex[], Hex, Hex];
    type Transaction = [Hex, Hex[], Hex, Hex, Frame[], Hex[], Hex[]];
    const tx = fromRlp(
      sliceHex(vector.rawTransaction as Hex, 1),
    ) as Transaction;
    const proof = requireFixture(tx[4].find((frame) => frame[0] === '0x03'));
    const data = proof[5];
    proof[5] =
      `${data.slice(0, -2)}${data.endsWith('00') ? '01' : '00'}` as Hex;
    const encode = () => concatHex(['0x06', toRlp(tx)]);
    expect(buildPostQuantumFrameMessage(encode())).toBe(vector.wideSigHash);
    proof[5] = `${data}00`;
    expect(buildPostQuantumFrameMessage(encode())).not.toBe(vector.wideSigHash);
    proof[5] = '0x282801';
    expect(() => buildPostQuantumFrameMessage(encode())).toThrow('frame_claim');
  });
});
