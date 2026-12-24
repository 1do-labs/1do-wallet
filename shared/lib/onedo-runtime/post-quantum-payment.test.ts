import {
  encodeAbiParameters,
  encodeFunctionData,
  hashTypedData,
  parseAbi,
} from 'viem';
import {
  buildPostQuantumPaymentAuthorization,
  preflightPostQuantumPayment,
  type PostQuantumPayment,
} from './post-quantum-payment';
import * as postQuantum from './post-quantum';
import { HEGOTA_CHAIN_ID, postQuantumDigest } from './post-quantum';

const payment = {
  chainId: HEGOTA_CHAIN_ID,
  wallet: '0x1111111111111111111111111111111111111111',
  asset: '0x4444444444444444444444444444444444444444',
  to: '0x3333333333333333333333333333333333333333',
  value: 1000000n,
  nonce: 2n,
  deadline: 4102444800n,
  keyEpoch: 4n,
} as const;

describe('post-quantum ERC-8112 payment authorization', () => {
  it('matches the existing ERC-8112 vector and binds the account epoch', () => {
    const result = buildPostQuantumPaymentAuthorization(payment);
    expect(result.authorizationHash).toBe(hashTypedData(result.typedData));
    const vectorHash = hashTypedData({
      ...result.typedData,
      domain: { ...result.typedData.domain, chainId: 11155111 },
    });
    expect(vectorHash).toBe(
      '0xb6f12a61aae82e404188f95b559182c4e684c64b008a6addccccded0b6430e29',
    );
    expect(result.signingDigest).toBe(
      postQuantumDigest({
        wallet: payment.wallet,
        chainId: payment.chainId,
        hash: result.authorizationHash,
        keyEpoch: payment.keyEpoch,
      }),
    );
    const next = buildPostQuantumPaymentAuthorization({
      ...payment,
      keyEpoch: 5n,
    });
    expect(next.authorizationHash).toBe(result.authorizationHash);
    expect(next.signingDigest).not.toBe(result.signingDigest);
  });

  it('binds every payment field to the signature', () => {
    const baseline =
      buildPostQuantumPaymentAuthorization(payment).signingDigest;
    const changes = [
      { wallet: '0x2222222222222222222222222222222222222222' as const },
      { asset: '0x5555555555555555555555555555555555555555' as const },
      { to: '0x6666666666666666666666666666666666666666' as const },
      { value: payment.value + 1n },
      { nonce: payment.nonce + 1n },
      { deadline: payment.deadline + 1n },
    ];
    for (const change of changes) {
      expect(
        buildPostQuantumPaymentAuthorization({ ...payment, ...change })
          .signingDigest,
      ).not.toBe(baseline);
    }
  });

  it('rejects unsupported chains, unsafe addresses and invalid integers', () => {
    expect(() =>
      buildPostQuantumPaymentAuthorization({ ...payment, chainId: 1 }),
    ).toThrow('hegota_only');
    for (const change of [
      { wallet: '0x0000000000000000000000000000000000000000' as const },
      { asset: '0x1234' as `0x${string}` },
    ]) {
      expect(() =>
        buildPostQuantumPaymentAuthorization({ ...payment, ...change }),
      ).toThrow('invalid_payment_address');
    }
    for (const change of [
      { value: -1n },
      { nonce: -1n },
      { deadline: 2n ** 256n },
      { keyEpoch: -1n },
    ]) {
      expect(() =>
        buildPostQuantumPaymentAuthorization({ ...payment, ...change }),
      ).toThrow('invalid_payment_integer');
    }
    expect(
      buildPostQuantumPaymentAuthorization({
        ...payment,
        asset: '0x0000000000000000000000000000000000000000',
        to: '0x0000000000000000000000000000000000000000',
        value: 0n,
        deadline: 0n,
      }).authorizationHash,
    ).toMatch(/^0x[0-9a-f]{64}$/u);
  });
});

describe('NFT gift authorization', () => {
  it('uses ERC-8114 fields for NFT gifts including token ID zero', () => {
    const gift = buildPostQuantumPaymentAuthorization({
      ...payment,
      purpose: 'gift',
      value: 0n,
    });
    expect(gift.typedData.domain.name).toBe('ERC8114 NFT Transfer');
    expect(gift.typedData.primaryType).toBe('NFTTransferWithSig');
    expect(gift.typedData.message).toHaveProperty('tokenId', 0n);
    expect(gift.authorizationHash).toBe(hashTypedData(gift.typedData));
    expect(gift.authorizationHash).not.toBe(
      buildPostQuantumPaymentAuthorization({ ...payment, value: 0n })
        .authorizationHash,
    );
  });
});

describe('payment state preflight', () => {
  const key = `0x${'12'.repeat(40)}` as const;
  const zero = '0x0000000000000000000000000000000000000000' as const;
  const policy = {
    key,
    keyEpoch: payment.keyEpoch,
    verifier: payment.asset,
    ecdsaSigner: zero,
    acceptsEitherSignature: false,
  };
  let readPolicy: jest.SpyInstance;

  beforeEach(() => {
    readPolicy = jest
      .spyOn(postQuantum, 'readPostQuantumPolicy')
      .mockResolvedValue(policy);
  });
  afterEach(() => jest.restoreAllMocks());

  function provider(
    nonce: bigint = payment.nonce,
    timestamp = 100n,
    chainId = HEGOTA_CHAIN_ID,
  ) {
    return {
      request: jest.fn(
        async ({ method }: { method: string; params: unknown[] }) => {
          if (method === 'eth_call') {
            return encodeAbiParameters([{ type: 'uint256' }], [nonce]);
          }
          if (method === 'eth_getBlockByNumber') {
            return { timestamp: `0x${timestamp.toString(16)}` };
          }
          if (method === 'eth_chainId') {
            return `0x${chainId.toString(16)}`;
          }
          throw new Error('unexpected RPC request');
        },
      ),
    };
  }

  it('checks the policy, current nonce and block time before returning the digest', async () => {
    const activeProvider = provider();
    await expect(
      preflightPostQuantumPayment(activeProvider, payment, key),
    ).resolves.toStrictEqual(buildPostQuantumPaymentAuthorization(payment));
    expect(activeProvider.request).toHaveBeenCalledWith({
      method: 'eth_call',
      params: [
        {
          to: payment.wallet,
          data: encodeFunctionData({
            abi: parseAbi([
              'function tokenTransferNonce(address asset,address to) view returns (uint256)',
            ]),
            functionName: 'tokenTransferNonce',
            args: [payment.asset, payment.to],
          }),
        },
        'latest',
      ],
    });
    await expect(
      preflightPostQuantumPayment(provider(3n), payment, key),
    ).rejects.toThrow('nonce_mismatch');
    await expect(
      preflightPostQuantumPayment(
        provider(2n, payment.deadline + 1n),
        payment,
        key,
      ),
    ).rejects.toThrow('expired');
    await expect(
      preflightPostQuantumPayment(provider(2n, 100n, 1), payment, key),
    ).rejects.toThrow('hegota_only');
  });

  it('rejects a different key, epoch or an account with ECDSA enabled', async () => {
    await expect(
      preflightPostQuantumPayment(provider(), payment, `0x${'13'.repeat(40)}`),
    ).rejects.toThrow('key_mismatch');
    readPolicy.mockResolvedValueOnce({ ...policy, keyEpoch: 5n });
    await expect(
      preflightPostQuantumPayment(provider(), payment, key),
    ).rejects.toThrow('key_mismatch');
    readPolicy.mockResolvedValueOnce({ ...policy, ecdsaSigner: payment.to });
    await expect(
      preflightPostQuantumPayment(provider(), payment, key),
    ).rejects.toThrow('only_account_required');
  });

  it('accepts a zero deadline and fails closed on invalid RPC data', async () => {
    await expect(
      preflightPostQuantumPayment(
        provider(),
        { ...payment, deadline: 0n },
        key,
      ),
    ).resolves.toBeDefined();
    const badNonce = provider();
    badNonce.request.mockImplementation(async ({ method }) =>
      method === 'eth_call' ? '0x' : { timestamp: '0x64' },
    );
    await expect(
      preflightPostQuantumPayment(badNonce, payment, key),
    ).rejects.toThrow('invalid_nonce_response');
    const badBlock = provider();
    badBlock.request.mockImplementation(async ({ method }) =>
      method === 'eth_call'
        ? encodeAbiParameters([{ type: 'uint256' }], [payment.nonce])
        : { timestamp: '100' },
    );
    await expect(
      preflightPostQuantumPayment(badBlock, payment, key),
    ).rejects.toThrow('invalid_block');
  });

  it('rejects residual EOA authority and permits a pinned ECDSA-disabled delegation', async () => {
    const options = {
      delegatedImplementation: {
        address: payment.to,
        codeHash: `0x${'ab'.repeat(32)}` as const,
      },
    };
    readPolicy.mockResolvedValueOnce({
      ...policy,
      delegation: { implementation: payment.to, ecdsaDisabled: false },
    });
    await expect(
      preflightPostQuantumPayment(provider(), payment, key, options),
    ).rejects.toThrow('protocol_ecdsa_still_enabled');
    readPolicy.mockResolvedValueOnce({
      ...policy,
      delegation: { implementation: payment.to, ecdsaDisabled: true },
    });
    await expect(
      preflightPostQuantumPayment(provider(), payment, key, options),
    ).resolves.toBeDefined();
    expect(readPolicy).toHaveBeenLastCalledWith(
      expect.anything(),
      payment.wallet,
      options,
    );
  });

  it('keeps the validated fields fixed while chain reads are pending', async () => {
    const input: PostQuantumPayment = { ...payment };
    const expected = buildPostQuantumPaymentAuthorization(input);
    readPolicy.mockImplementationOnce(async () => {
      input.nonce = 999n;
      input.deadline = 1n;
      input.value = 2n;
      return policy;
    });
    await expect(
      preflightPostQuantumPayment(provider(), input, key),
    ).resolves.toStrictEqual(expected);
  });
});
