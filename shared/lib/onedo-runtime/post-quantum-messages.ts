import { shake256 } from '@noble/hashes/sha3';
import {
  bytesToHex,
  concatHex,
  fromRlp,
  hexToBytes,
  numberToHex,
  size,
  sliceHex,
  toRlp,
  type Hex,
} from 'viem';

export const PQ_PUBLIC_KEY_BYTES = 40;
export const PQ_SECRET_SEED_BYTES = 32;
export const PQ_MESSAGE_BYTES = 40;

function requireBytes(value: Hex, length: number, error: string): void {
  if (!/^0x(?:[0-9a-f]{2})*$/iu.test(value) || size(value) !== length) {
    throw new Error(error);
  }
}

/**
 * Application digest is already domain-separated by the account or app.
 * @param digest - The domain-separated 32-byte application digest.
 */
export function buildPostQuantumApplicationMessage(digest: Hex): Hex {
  requireBytes(digest, 32, 'invalid_post_quantum_digest');
  return concatHex([digest, '0x0000000000000000']);
}

/**
 * Preserve a canonical compute_sig_hash_40 result, including its final eight bytes.
 * @param message - The complete 40-byte frame signing message.
 */
export function validatePostQuantumFrameMessage(message: Hex): Hex {
  requireBytes(message, PQ_MESSAGE_BYTES, 'invalid_post_quantum_frame_message');
  return message;
}

/**
 * EIP-8141 draft compute_sig_hash_40 for its type-0x06 seven-field encoding.
 * This computes the signing message only. It does not validate transaction policy,
 * resolve zero-message claims, authorize execution, or submit a frame transaction.
 * Proof bytes are elided while the original claim and proof length remain committed.
 * @param transaction - The serialized type-0x06 transaction.
 */
export function buildPostQuantumFrameMessage(transaction: Hex): Hex {
  if (!/^0x06(?:[0-9a-f]{2})+$/iu.test(transaction)) {
    throw new Error('invalid_post_quantum_frame_transaction');
  }
  const payload = sliceHex(transaction, 1);
  const tx = fromRlp(payload);
  if (
    !Array.isArray(tx) ||
    tx.length !== 7 ||
    !Array.isArray(tx[4]) ||
    toRlp(tx).toLowerCase() !== payload.toLowerCase()
  ) {
    throw new Error('invalid_post_quantum_frame_transaction');
  }
  const frames = tx[4].map((frame) => {
    if (
      !Array.isArray(frame) ||
      frame.length !== 6 ||
      typeof frame[0] !== 'string' ||
      !['0x', '0x01', '0x02', '0x03'].includes(frame[0].toLowerCase()) ||
      typeof frame[5] !== 'string'
    ) {
      throw new Error('invalid_post_quantum_frame_transaction');
    }
    if (frame[0] !== '0x03') {
      return frame;
    }
    const data = hexToBytes(frame[5] as Hex);
    const [k, m] = data;
    const end = 2 + k + m;
    if (
      data.length < 2 ||
      k < 32 ||
      k > 64 ||
      m < 32 ||
      m > 64 ||
      end > data.length ||
      !data.slice(2, 2 + k).some((byte) => byte !== 0)
    ) {
      throw new Error('invalid_post_quantum_frame_claim');
    }
    if (frame[1] === '0x40' && data.length === end + 4) return frame;
    if (frame[1] !== '0x') throw new Error('invalid_post_quantum_frame_claim');
    // Hegotá devnet-1, EIP-8141 @19ca3abf. The elided proof still has a
    // byte-string payload and commits to the original length as uint32be.
    const length = numberToHex(data.length - end, { size: 4 });
    const claim = bytesToHex(data.slice(0, end));
    return [
      frame[0],
      '0x40' as Hex,
      ...frame.slice(2, 5),
      concatHex([claim, length]),
    ];
  });
  const elided = [...tx];
  elided[4] = frames;
  const preimage = hexToBytes(concatHex(['0x06', toRlp(elided)]));
  return bytesToHex(shake256(preimage, { dkLen: PQ_MESSAGE_BYTES }));
}
