/* eslint jest/expect-expect: ["error", { "assertFunctionNames": ["expectApp"] }] */
import {
  describe as describeApp,
  expect as expectApp,
  it as itApp,
} from '@jest/globals';
import { encodeFunctionData, parseAbi } from 'viem';
import managementVectors from './runtime-management-vectors.json';
import {
  PQ_MANAGED_APPS,
  PQ_BUYER_APPS,
  appApprovalRows,
  appRequestDigest,
  parseAppRequest,
  managementApprovalRows,
} from './post-quantum-app-rpc';

describeApp('management clear signing', () => {
  for (const vector of managementVectors) {
    itApp(`displays the same ${vector.name} intent for a PQ account`, () => {
      const rows = managementApprovalRows(
        vector.app as `0x${string}`,
        vector.inner as `0x${string}`,
        vector.message.wallet as `0x${string}`,
      );
      expectApp(rows).toContainEqual([
        'Action',
        vector.name === 'resetWill' ? 'Reset Will' : 'Cancel order',
      ]);
      expectApp(rows.filter(([label]) => label === 'Order hash')).toStrictEqual(
        vector.orderHash ? [['Order hash', vector.orderHash]] : [],
      );
      expectApp(() =>
        managementApprovalRows(
          vector.app as `0x${string}`,
          `${vector.inner}00` as `0x${string}`,
          vector.message.wallet as `0x${string}`,
        ),
      ).toThrow('invalid_management_data');
    });
  }
});

const appRequest = {
  kind: 'app',
  chainId: 705632405,
  wallet: '0x1111111111111111111111111111111111111111',
  typedData: {
    domain: {
      name: 'Dex Order on 1Do',
      version: '1',
      chainId: 705632405,
      verifyingContract: '0x1111111111111111111111111111111111111111',
    },
    primaryType: 'TokenForTokenOrder',
    types: {
      TokenForTokenOrder: [
        { name: 'tokenIn', type: 'address' },
        { name: 'tokenOut', type: 'address' },
        { name: 'amountIn', type: 'uint256' },
        { name: 'amountOut', type: 'uint256' },
        { name: 'expiry', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
      ],
    },
    message: {
      tokenIn: '0x2222222222222222222222222222222222222222',
      tokenOut: '0x3333333333333333333333333333333333333333',
      amountIn: '1',
      amountOut: '2',
      expiry: '4102444800',
      nonce: '0',
    },
  },
};
describeApp('structured PQ application request', () => {
  itApp(
    'displays only canonical order cancellations for the selected market',
    () => {
      const data = encodeFunctionData({
        abi: parseAbi([
          'function cancelSignedTokenForNativeOrder((address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order)',
        ]),
        functionName: 'cancelSignedTokenForNativeOrder',
        args: [
          {
            erc20: PQ_MANAGED_APPS[0].address,
            nativeAmount: 1n,
            tokenAmount: 2n,
            expiry: 3n,
            nonce: 4n,
          },
        ],
      });
      const input = {
        kind: 'manage-app',
        chainId: appRequest.chainId,
        wallet: appRequest.wallet,
        app: PQ_MANAGED_APPS[0].address,
        deadline: '4102444800',
        data,
      };
      const parsed = parseAppRequest(input);
      expectApp(
        appApprovalRows({ ...parsed, keyEpoch: '0', accountPublicKey: '0xab' }),
      ).toContainEqual(['Order nonce', '4']);
      expectApp(() => parseAppRequest({ ...input, data: `${data}00` })).toThrow(
        Error,
      );
      expectApp(() =>
        parseAppRequest({ ...input, app: PQ_MANAGED_APPS[1].address }),
      ).toThrow(Error);
    },
  );
  itApp('accepts only canonical buyer asset-pull calls', () => {
    const data = encodeFunctionData({
      abi: PQ_BUYER_APPS[0].abi,
      functionName: 'fillSignedNativeForTokenOrderAsBuyer',
      args: [
        {
          erc20: appRequest.typedData.message.tokenIn as `0x${string}`,
          nativeAmount: 1n,
          tokenAmount: 2n,
          expiry: 4102444800n,
          nonce: 4n,
        },
        `0x${'11'.repeat(65)}`,
      ],
    });
    const input = {
      kind: 'buyer-execution',
      chainId: appRequest.chainId,
      wallet: appRequest.wallet,
      app: PQ_BUYER_APPS[0].address,
      target: '0x2222222222222222222222222222222222222222',
      data,
      asset: appRequest.typedData.message.tokenIn,
      pullKind: 'token',
      amountOrTokenId: '2',
      deadline: '4102444800',
    };
    const parsed = parseAppRequest(input);
    expectApp(parsed.kind).toBe('buyer-execution');
    for (const changes of [
      { target: input.wallet },
      { amountOrTokenId: '3' },
      { pullKind: 'nft' },
      { asset: appRequest.typedData.message.tokenOut },
      { data: `${data}00` },
    ]) {
      expectApp(() => parseAppRequest({ ...input, ...changes })).toThrow(Error);
    }
    const native = encodeFunctionData({
      abi: PQ_BUYER_APPS[0].abi,
      functionName: 'fillSignedTokenForNativeOrderAsBuyer',
      args: [
        {
          erc20: input.asset as `0x${string}`,
          nativeAmount: 1n,
          tokenAmount: 2n,
          expiry: 4102444800n,
          nonce: 4n,
        },
        '0x11',
      ],
    });
    expectApp(
      parseAppRequest({
        ...input,
        data: native,
        pullKind: 'native',
        asset: `0x${'00'.repeat(20)}`,
        amountOrTokenId: '1',
      }).kind,
    ).toBe('buyer-execution');
    expectApp(
      appApprovalRows({ ...parsed, keyEpoch: '0', accountPublicKey: '0xab' }),
    ).toContainEqual(['Maker account', input.target]);
    expectApp(() =>
      parseAppRequest({
        ...input,
        data: encodeFunctionData({
          abi: PQ_MANAGED_APPS[0].abi,
          functionName: 'cancelSignedTokenForNativeOrder',
          args: [
            {
              erc20: input.asset,
              nativeAmount: 1n,
              tokenAmount: 2n,
              expiry: 3n,
              nonce: 4n,
            },
          ],
        }),
      }),
    ).toThrow(Error);
  });
  itApp(
    'limits Will management to known actions and displays both timing parameters',
    () => {
      const app = PQ_MANAGED_APPS[2];
      const data = encodeFunctionData({
        abi: app.abi,
        functionName: 'configureInactivity',
        args: [100n, 20n],
      });
      const input = {
        kind: 'manage-app',
        chainId: appRequest.chainId,
        wallet: appRequest.wallet,
        app: app.address,
        deadline: '4102444800',
        data,
      };
      const rows = appApprovalRows({
        ...parseAppRequest(input),
        keyEpoch: '0',
        accountPublicKey: '0xab',
      });
      expectApp(rows).toContainEqual(['Inactivity delay (seconds)', '100']);
      expectApp(rows).toContainEqual(['Grace period (seconds)', '20']);
      expectApp(() =>
        parseAppRequest({ ...input, data: '0xdeadbeef' }),
      ).toThrow(Error);
    },
  );
  itApp('rebuilds the supported schema and digest from business fields', () => {
    const parsed = parseAppRequest(appRequest);
    expectApp(parsed).toStrictEqual(appRequest);
    if (parsed.kind !== 'app') {
      throw new Error('unexpected kind');
    }
    expectApp(appRequestDigest(parsed.typedData)).toMatch(/^0x[0-9a-f]{64}$/u);
  });
  itApp.each([
    'chain',
    'wallet',
    'types',
    'message',
    'digest',
    'unknown',
    'integer',
  ])('rejects invalid %s input', (change) => {
    const value = JSON.parse(JSON.stringify(appRequest));
    if (change === 'chain') {
      value.chainId = 1;
    }
    if (change === 'wallet') {
      value.typedData.domain.verifyingContract =
        value.typedData.message.tokenIn;
    }
    if (change === 'types') {
      value.typedData.types.TokenForTokenOrder[2].type = 'int256';
    }
    if (change === 'message') {
      value.typedData.message.recipient = value.wallet;
    }
    if (change === 'digest') {
      value.digest = `0x${'ab'.repeat(32)}`;
    }
    if (change === 'unknown') {
      value.typedData.primaryType = 'ExecuteWithSig';
    }
    if (change === 'integer') {
      value.typedData.message.amountIn = '-1';
    }
    expectApp(() => parseAppRequest(value)).toThrow(Error);
  });
  itApp('accepts session creation terms without a private key', () => {
    expectApp(
      parseAppRequest({
        kind: 'create-session',
        chainId: appRequest.chainId,
        wallet: appRequest.wallet,
        terms: {
          payee: appRequest.wallet,
          token: appRequest.wallet,
          spendLimit: '100',
          sessionExpiresAt: '4102444800',
        },
      }).kind,
    ).toBe('create-session');
  });
  itApp(
    'shows the exact application toggle and rejects ambiguous boolean values',
    () => {
      const request = {
        kind: 'set-app-enabled',
        chainId: appRequest.chainId,
        wallet: appRequest.wallet,
        app: appRequest.wallet,
        enabled: false,
        deadline: '4102444800',
      };
      const parsed = parseAppRequest(request);
      expectApp(
        appApprovalRows({
          ...parsed,
          keyEpoch: '0',
          accountPublicKey: `0x${'ab'.repeat(40)}`,
        }),
      ).toContainEqual(['Action', 'Disable application']);
      expectApp(() =>
        parseAppRequest({ ...request, enabled: 'false' }),
      ).toThrow('invalid_app_enabled');
    },
  );
});
