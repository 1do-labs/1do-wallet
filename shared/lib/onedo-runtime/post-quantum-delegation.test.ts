import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbi,
  type Address,
  type Hex,
} from 'viem';
import {
  HEGOTA_CHAIN_ID,
  postQuantumERC7913Signer,
  readPostQuantumPolicy,
} from './post-quantum';

const wallet = '0x1111111111111111111111111111111111111111' as const;
const implementation = '0x2222222222222222222222222222222222222222' as const;
const verifier = '0x3333333333333333333333333333333333333333' as const;
const key = `0x${'12'.repeat(40)}` as const;
const runtime = '0x60006000' as const;
const pin = {
  delegatedImplementation: {
    address: implementation,
    codeHash: keccak256(runtime),
  },
};
const abi = parseAbi([
  'function delegatedAccount() view returns (address)',
  'function implementation() view returns (address)',
  'function postQuantumPublicKey() view returns (bytes32,bytes32,uint256)',
  'function verifier() view returns (address)',
  'function ecdsaSigner() view returns (address)',
  'function erc7913Signer() view returns (bytes)',
]);

function makeProvider(
  options: {
    prefix?: string;
    targetRuntime?: Hex;
    boundAccount?: Address;
    changed?: boolean;
    wrongImplementation?: boolean;
  } = {},
) {
  const indicator = `${options.prefix ?? '0xef0101'}${implementation.slice(2)}`;
  let accountCodeReads = 0;
  const returns: Record<string, Hex> = {};
  const addressResult = (address: Address) =>
    encodeAbiParameters([{ type: 'address' }], [address]);
  for (const [functionName, result] of [
    ['delegatedAccount', addressResult(options.boundAccount ?? wallet)],
    [
      'implementation',
      addressResult(options.wrongImplementation ? verifier : implementation),
    ],
    [
      'postQuantumPublicKey',
      encodeAbiParameters(
        [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
        [
          `0x${'12'.repeat(20)}${'00'.repeat(12)}`,
          `0x${'12'.repeat(20)}${'00'.repeat(12)}`,
          1n,
        ],
      ),
    ],
    ['verifier', addressResult(verifier)],
    [
      'ecdsaSigner',
      addressResult('0x0000000000000000000000000000000000000000'),
    ],
    [
      'erc7913Signer',
      encodeAbiParameters(
        [{ type: 'bytes' }],
        [postQuantumERC7913Signer(verifier, key)],
      ),
    ],
  ] as const) {
    returns[encodeFunctionData({ abi, functionName })] = result;
  }
  return {
    request: jest.fn(
      async ({ method, params }: { method: string; params: unknown[] }) => {
        if (method === 'eth_chainId') {
          return `0x${HEGOTA_CHAIN_ID.toString(16)}`;
        }
        if (method === 'eth_getCode') {
          if (params[0] === wallet) {
            accountCodeReads += 1;
            return options.changed && accountCodeReads > 1 ? '0x' : indicator;
          }
          return params[0] === implementation
            ? (options.targetRuntime ?? runtime)
            : runtime;
        }
        if (method === 'eth_call') {
          const { data } = params[0] as { data: Hex };
          if (returns[data]) {
            return returns[data];
          }
        }
        throw new Error('unexpected RPC request');
      },
    ),
  };
}

describe('pinned PQ delegation policy', () => {
  it('requires a wallet-owned pin and returns protocol ECDSA status separately', async () => {
    await expect(readPostQuantumPolicy(makeProvider(), wallet)).rejects.toThrow(
      'direct_account_required',
    );
    await expect(
      readPostQuantumPolicy(makeProvider(), wallet, pin),
    ).resolves.toMatchObject({
      key,
      keyEpoch: 1n,
      delegation: { implementation, ecdsaDisabled: true },
    });
    await expect(
      readPostQuantumPolicy(makeProvider({ prefix: '0xef0100' }), wallet, pin),
    ).resolves.toMatchObject({
      delegation: { implementation, ecdsaDisabled: false },
    });
  });

  it('rejects wrong target, malformed indicator, missing code and runtime changes', async () => {
    await expect(
      readPostQuantumPolicy(makeProvider(), wallet, {
        delegatedImplementation: {
          ...pin.delegatedImplementation,
          address: verifier,
        },
      }),
    ).rejects.toThrow('delegation_mismatch');
    for (const prefix of ['0xef0102', '0xef01', '0x']) {
      await expect(
        readPostQuantumPolicy(makeProvider({ prefix }), wallet, pin),
      ).rejects.toThrow('delegation_mismatch');
    }
    await expect(
      readPostQuantumPolicy(makeProvider({ targetRuntime: '0x' }), wallet, pin),
    ).rejects.toThrow('direct_account_required');
    await expect(
      readPostQuantumPolicy(
        makeProvider({ targetRuntime: '0x6001' }),
        wallet,
        pin,
      ),
    ).rejects.toThrow('delegate_code_mismatch');
    await expect(
      readPostQuantumPolicy(
        makeProvider({ targetRuntime: `0xef0100${verifier.slice(2)}` }),
        wallet,
        pin,
      ),
    ).rejects.toThrow('direct_account_required');
  });

  it('rejects incorrect immutable bindings and delegation changes during reading', async () => {
    await expect(
      readPostQuantumPolicy(
        makeProvider({ boundAccount: verifier }),
        wallet,
        pin,
      ),
    ).rejects.toThrow('binding_mismatch');
    await expect(
      readPostQuantumPolicy(
        makeProvider({ wrongImplementation: true }),
        wallet,
        pin,
      ),
    ).rejects.toThrow('binding_mismatch');
    await expect(
      readPostQuantumPolicy(makeProvider({ changed: true }), wallet, pin),
    ).rejects.toThrow('delegation_changed');
  });
});
