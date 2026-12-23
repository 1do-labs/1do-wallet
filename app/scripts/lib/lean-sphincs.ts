// SPDX-License-Identifier: MIT OR Apache-2.0
// Experimental STANDARD profile port of ethereum/lean-sphincs evm/sphincs.py
// at 27c690a43fef4df2077002ab50bbbd0fd5c79f49. Test network only.
import { keccak_256 as keccak, shake256 } from '@noble/hashes/sha3';
import { concatBytes as join, utf8ToBytes } from '@noble/hashes/utils';

const N = 20;
const FRAME = join(Uint8Array.of(0, 18), utf8ToBytes('leanSPHINCS:160-v1'));
const SEARCH_LIMIT = 2 ** 32;
export const STANDARD_REQUEST_LIMIT = 130687;

type Bytes = Uint8Array;
type NodeHash = (height: number, index: number, data: Bytes) => Bytes;

function word(value: number): Bytes {
  const result = new Uint8Array(4);
  new DataView(result.buffer).setUint32(0, value);
  return result;
}

function address(
  layer: number,
  tree: number,
  type: number,
  leaf = 0,
  a = 0,
  b = 0,
): Bytes {
  const result = new Uint8Array(22);
  const view = new DataView(result.buffer);
  result[0] = layer;
  // All tree indices fit in the low 25 bits of the eight-byte field.
  view.setUint32(5, tree);
  result[9] = type;
  view.setUint32(10, leaf);
  view.setUint32(14, a);
  view.setUint32(18, b);
  return result;
}

function merkle(input: Bytes[], hash: NodeHash): Bytes[][] {
  let leaves = input;
  const levels = [leaves];
  while (leaves.length > 1) {
    const parents: Bytes[] = [];
    for (let i = 0; i < leaves.length; i += 2) {
      parents.push(hash(levels.length, i / 2, join(leaves[i], leaves[i + 1])));
    }
    levels.push(parents);
    leaves = parents;
  }
  return levels;
}

function path(levels: Bytes[][], leaf: number): Bytes[] {
  return levels.slice(0, -1).map((level, z) => {
    const index = Math.floor(leaf / 2 ** z);
    return level[index % 2 === 0 ? index + 1 : index - 1];
  });
}

function selectLeaf(prf: Bytes, seed: Bytes, root: Bytes, message: Bytes) {
  const randomizer = keccak(join(prf, seed, FRAME, message)).slice(0, N);
  for (let attempt = 0; attempt < SEARCH_LIMIT; attempt++) {
    const d = keccak(join(randomizer, seed, root, FRAME, message));
    const index =
      (new DataView(d.buffer, d.byteOffset).getUint32(22) % 2 ** 25) * 32 +
      (d[26] % 32);
    if (index < 2 ** 20) {
      const indices = Array.from({ length: 17 }, (_, i) => {
        const offset = Math.floor((10 * i) / 8);
        const divisor = 2 ** (6 - ((10 * i) % 8));
        return Math.floor((d[offset] * 256 + d[offset + 1]) / divisor) % 1024;
      });
      return { randomizer, index, indices };
    }
    for (let j = N - 1; j >= 0; j--) {
      randomizer[j] += 1;
      if (randomizer[j] !== 0) {
        break;
      }
    }
  }
  throw new Error('leanSPHINCS randomizer search exhausted');
}

// One ephemeral instance per operation. The encrypted vault reserves a request
// before calling sign, including failed and repeated requests.
export function createStandardSigner(secret: Bytes) {
  if (secret.length !== 32) {
    throw new Error('Invalid leanSPHINCS seed length');
  }
  const material = shake256(
    join(
      utf8ToBytes('leanSPHINCS'),
      new Uint8Array(8),
      Uint8Array.of(10),
      address(0, 0, 9),
      secret,
    ),
    { dkLen: N + 32 },
  );
  const seed = material.subarray(0, N);
  const prf = material.subarray(N);
  const hash = (addr: Bytes, data: Bytes) =>
    keccak(join(seed, addr, data)).slice(0, N);
  const secrets = (addr: Bytes, count: number) =>
    shake256(join(seed, addr, secret), { dkLen: count * N });
  const node =
    (layer: number, tree: number): NodeHash =>
    (z, i, data) =>
      hash(address(layer, tree, 2, 0, z, i), data);

  function chains(
    layer: number,
    tree: number,
    leaf: number,
    digits?: number[],
  ) {
    const starts = secrets(address(layer, tree, 5, leaf), 40);
    try {
      const ends = new Uint8Array(40 * N);
      for (let i = 0; i < 40; i++) {
        let value: Bytes = starts.subarray(i * N, (i + 1) * N);
        const addr = address(layer, tree, 0, leaf, i);
        for (let j = 0; j < (digits?.[i] ?? 15); j++) {
          addr[21] = j;
          value = hash(addr, value);
        }
        ends.set(value, i * N);
      }
      return ends;
    } finally {
      starts.fill(0);
    }
  }

  function treeLevels(layer: number, tree: number, count: number) {
    return merkle(
      Array.from({ length: count }, (_, leaf) =>
        hash(address(layer, tree, 1, leaf), chains(layer, tree, leaf)),
      ),
      node(layer, tree),
    );
  }

  function wots(layer: number, tree: number, leaf: number, message: Bytes) {
    const prefix = join(seed, address(layer, tree, 7, leaf), message);
    for (let c = 0; c < SEARCH_LIMIT; c++) {
      const digest = keccak(join(prefix, word(c)));
      const digits: number[] = [];
      let sum = 0;
      for (const byte of digest.subarray(0, N)) {
        const high = Math.floor(byte / 16);
        const low = byte % 16;
        digits.push(high, low);
        sum += high + low;
      }
      if (sum === 375) {
        return join(word(c), chains(layer, tree, leaf, digits));
      }
    }
    throw new Error('leanSPHINCS WOTS search exhausted');
  }

  const kept = treeLevels(2, 0, 1024);
  const surrogates = secrets(address(2, 0, 8), 10);
  let destroyed = false;
  let root = kept[10][0];
  for (let i = 0; i < 10; i++) {
    root = node(2, 0)(
      11 + i,
      0,
      join(root, surrogates.subarray(i * N, (i + 1) * N)),
    );
  }

  function sign(digest: Bytes): Bytes {
    if (digest.length !== 32) {
      throw new Error('Expected bytes32 digest');
    }
    return signMessage(join(digest, new Uint8Array(8)));
  }

  // Native messages contain all 40 bytes, including the final eight bytes.
  // Frame transaction encoders supply compute_sig_hash_40(tx) directly.
  function signMessage(nativeMessage: Bytes): Bytes {
    if (destroyed) {
      throw new Error('leanSPHINCS signer destroyed');
    }
    if (nativeMessage.length !== 40) {
      throw new Error('Expected 40-byte leanSPHINCS message');
    }
    const { randomizer, index, indices } = selectLeaf(
      prf,
      seed,
      root,
      nativeMessage,
    );
    const tree = Math.floor(index / 32);
    const leaf = index % 32;
    const parts: Bytes[] = [randomizer];
    const roots = indices.map((selected, c) => {
      const forsNode: NodeHash = (z, i, data) =>
        hash(address(0, tree, 3, leaf, z, c * 2 ** (10 - z) + i), data);
      const sk = secrets(address(0, tree, 6, leaf, 0, c * 1024), 1024);
      try {
        const levels = merkle(
          Array.from({ length: 1024 }, (_, i) =>
            forsNode(0, i, sk.subarray(i * N, (i + 1) * N)),
          ),
          forsNode,
        );
        parts.push(
          sk.slice(selected * N, (selected + 1) * N),
          ...path(levels, selected),
        );
        return levels[10][0];
      } finally {
        sk.fill(0);
      }
    });
    let message: Bytes = hash(address(0, tree, 4, leaf), join(...roots));
    for (let layer = 0; layer < 3; layer++) {
      const position = Math.floor(index / 32 ** layer);
      const subtree = layer === 2 ? 0 : Math.floor(position / 32);
      const selected = layer === 2 ? position : position % 32;
      parts.push(wots(layer, subtree, selected, message));
      const levels = layer === 2 ? kept : treeLevels(layer, subtree, 32);
      parts.push(...path(levels, selected));
      message = levels[levels.length - 1][0];
    }
    return join(...parts, surrogates);
  }

  return {
    publicKey: join(seed, root),
    sign,
    signMessage,
    destroy: () => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      material.fill(0);
      secret.fill(0);
      surrogates.fill(0);
      for (const level of kept) {
        for (const nodeValue of level) {
          nodeValue.fill(0);
        }
      }
    },
  };
}
