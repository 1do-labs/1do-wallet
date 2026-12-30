import {
  concatHex,
  encodeFunctionData,
  getAddress,
  numberToHex,
  padHex,
  parseAbi,
  sliceHex,
  toRlp,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import {
  HEGOTA_CHAIN_ID,
  PQ_SIGNATURE_BYTES,
  validatePostQuantumPublicKey,
} from './post-quantum';
import { buildPostQuantumFrameMessage } from './post-quantum-messages';
import { migrationTemplate } from './pq-migration';

// Serialization only. The caller verifies the sender's current code and key, obtains approval,
// checks funding and simulates before broadcasting. maxFee is a total in wei, not a gas price.
type FrameRequest = {
  chainId: number;
  sender: Address;
  publicKey: Hex;
  nonce: bigint;
  maxFee: bigint;
  priorityFeePerGas: bigint;
};
type Call = {
  target: Address;
  value: bigint;
  data: Hex;
  executionGas: bigint;
  stateGas: bigint;
};
type Frame = [Hex, Hex, Hex, [Hex, Hex], Hex, Hex];
const runtime = getAddress(migrationTemplate.runtime);
const abi = parseAbi([
  'function initializeNative(bytes20,bytes20)',
  'function verifyFrame()',
]);
const zero = (length: number) => padHex('0x', { size: length });
const uint = (n: bigint, bits = 256): Hex => {
  if (n < 0n || n >= 2n ** BigInt(bits)) {
    throw Error('invalid_frame_integer');
  }
  return n === 0n ? '0x' : numberToHex(n);
};
function proofFrame(
  target: Hex,
  claim: Hex,
  proof: Hex,
  length: number,
  gas: bigint,
): Frame {
  if (!/^0x[0-9a-f]+$/iu.test(proof) || proof.length !== 2 + length * 2) {
    throw Error('invalid_proof_size');
  }
  return [
    '0x03',
    '0x',
    padHex(target, { size: 20 }),
    [uint(gas), '0x'],
    '0x',
    concatHex([claim, proof]),
  ];
}

function encode(
  request: FrameRequest,
  pqProof: Hex,
  call?: Call,
  eoaProof?: Hex,
) {
  const { sender, publicKey, chainId, nonce, maxFee, priorityFeePerGas } =
    request;
  if (
    chainId !== HEGOTA_CHAIN_ID ||
    getAddress(sender) === zeroAddress ||
    nonce >= 2n ** 64n - 1n ||
    maxFee <= 0n ||
    priorityFeePerGas > maxFee
  ) {
    throw Error('invalid_frame_request');
  }
  validatePostQuantumPublicKey(publicKey);
  const frames: Frame[] = [];
  if (!call) {
    if (!eoaProof || !/^0x0[01]/iu.test(eoaProof)) {
      throw Error('expected_parity_r_s');
    }
    frames.push(
      proofFrame(
        '0x81a1',
        concatHex(['0x2020', padHex(sender), zero(32)]),
        eoaProof,
        65,
        8000n,
      ),
    );
  }
  frames.push(
    proofFrame(
      '0x81a3',
      concatHex(['0x2828', publicKey, zero(40)]),
      pqProof,
      PQ_SIGNATURE_BYTES,
      30000n,
    ),
  );
  frames.push([
    '0x01',
    '0x03',
    '0x',
    [uint(60000n), '0x'],
    '0x',
    call ? encodeFunctionData({ abi, functionName: 'verifyFrame' }) : '0x',
  ]);
  if (call) {
    if (
      !/^0x(?:[0-9a-f]{2})*$/iu.test(call.data) ||
      call.executionGas === 0n ||
      (getAddress(call.target) === getAddress(sender) &&
        /^0x0[01]/iu.test(call.data))
    ) {
      throw Error('invalid_frame_call');
    }
    frames.push([
      '0x02',
      '0x',
      getAddress(call.target),
      [uint(call.executionGas, 64), uint(call.stateGas, 64)],
      uint(call.value),
      call.data,
    ]);
  } else {
    // EIP-8141 example 1c. The delegation and key enrollment revert together.
    frames.push([
      '0x02',
      '0x04',
      '0x',
      [uint(60000n), uint(500000n)],
      '0x',
      concatHex(['0x00', runtime]),
    ]);
    frames.push([
      '0x02',
      '0x',
      '0x',
      [uint(200000n), uint(1500000n)],
      '0x',
      encodeFunctionData({
        abi,
        functionName: 'initializeNative',
        args: [sliceHex(publicKey, 0, 20), sliceHex(publicKey, 20)],
      }),
    ]);
  }
  return concatHex([
    '0x06',
    toRlp([
      uint(BigInt(chainId)),
      [],
      uint(nonce),
      sender,
      frames,
      [uint(maxFee, 128), uint(priorityFeePerGas, 128)],
      [],
    ]),
  ]);
}

/**
 * Only for a sender with empty code. Existing 7702 accounts use the shared migrator.
 * @param request
 */
export function prepareNativeEnrollment(request: FrameRequest) {
  const input = { ...request };
  const message = buildPostQuantumFrameMessage(
    encode(input, zero(PQ_SIGNATURE_BYTES), undefined, zero(65)),
  );
  return {
    message,
    eoaDigest: sliceHex(message, 0, 32),
    serialize: (parityRS: Hex, proof: Hex) =>
      encode(input, proof, undefined, parityRS),
  };
}

/**
 * Permanent shared Runtime. The verifier uses all 40 bytes of the transaction hash preimage digest.
 * @param request
 * @param call
 */
export function prepareNativeExecution(request: FrameRequest, call: Call) {
  const input = { ...request };
  const action = { ...call };
  const message = buildPostQuantumFrameMessage(
    encode(input, zero(PQ_SIGNATURE_BYTES), action),
  );
  return { message, serialize: (proof: Hex) => encode(input, proof, action) };
}
