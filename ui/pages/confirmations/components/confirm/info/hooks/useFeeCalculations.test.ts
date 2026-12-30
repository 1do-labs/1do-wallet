import { toHex } from '@metamask/controller-utils';
import { TransactionMeta } from '@metamask/transaction-controller';
import { merge } from 'lodash';

import {
  CONTRACT_INTERACTION_SENDER_ADDRESS,
  genUnapprovedContractInteractionConfirmation,
} from '../../../../../../../test/data/confirmations/contract-interaction';
import { renderHookWithConfirmContextProvider } from '../../../../../../../test/lib/confirmations/render-helpers';
import baseState from '../../../../../../../test/data/mock-state.json';
import { useFeeCalculations } from './useFeeCalculations';

// The priority-only cases below model an RPC without a base-fee quote.
// The shared fixture includes a live-style 50 Gwei estimate for Goerli.
const mockState = {
  ...baseState,
  metamask: { ...baseState.metamask, gasFeeEstimatesByChainId: {} },
};

describe('useFeeCalculations', () => {
  it('caps the effective price on networks with a high base fee', () => {
    const tx =
      genUnapprovedContractInteractionConfirmation() as TransactionMeta;
    const { result } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(tx),
      baseState,
    );
    expect(result.current.estimatedFeeNativeHex).toBe('0x720087dcfc95');
    expect(result.current.estimatedFeeNativeHex).toBe(result.current.maxFeeHex);
  });

  it('keeps the Hegota deployment estimate separate from its buffered cap', () => {
    const tx = genUnapprovedContractInteractionConfirmation({
      chainId: '0x29e15438',
    }) as TransactionMeta;
    tx.origin = 'metamask';
    tx.estimatedBaseFee = '0x7';
    tx.gasLimitNoBuffer = toHex(20583333);
    tx.gasUsed = undefined;
    tx.txParams = {
      ...tx.txParams,
      gas: toHex(24699999),
      maxFeePerGas: '0x7735940e',
      maxPriorityFeePerGas: '0x77359400',
    };
    const { result } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(tx),
      baseState,
    );
    expect(BigInt(result.current.estimatedFeeNativeHex)).toBe(
      20583333n * 2000000007n,
    );
    expect(BigInt(result.current.maxFeeHex)).toBe(24699999n * 2000000014n);
    expect(result.current.estimatedFeeNative).toBe('0.041167');
    expect(result.current.maxFeeNative).toBe('0.0494');
  });

  it('returns no estimates for empty txParams', () => {
    const transactionMeta = genUnapprovedContractInteractionConfirmation({
      address: CONTRACT_INTERACTION_SENDER_ADDRESS,
    }) as TransactionMeta;

    const { result } = renderHookWithConfirmContextProvider(
      () =>
        useFeeCalculations({ ...transactionMeta, txParams: { from: '0x' } }),
      mockState,
    );

    expect(result.current).toMatchInlineSnapshot(`
      {
        "calculateGasEstimate": [Function],
        "estimatedFeeFiat": "< $0.01",
        "estimatedFeeFiatWith18SignificantDigits": "0",
        "estimatedFeeNative": "0",
        "estimatedFeeNativeHex": "0x0",
        "maxFeeFiat": "< $0.01",
        "maxFeeFiatWith18SignificantDigits": "0",
        "maxFeeHex": "0x0",
        "maxFeeNative": "0",
      }
    `);
  });

  it('returns the correct estimate for a transaction', () => {
    const transactionMeta = genUnapprovedContractInteractionConfirmation({
      address: CONTRACT_INTERACTION_SENDER_ADDRESS,
    }) as TransactionMeta;

    const { result } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(transactionMeta),
      mockState,
    );

    expect(result.current).toMatchInlineSnapshot(`
      {
        "calculateGasEstimate": [Function],
        "estimatedFeeFiat": "$0.04",
        "estimatedFeeFiatWith18SignificantDigits": null,
        "estimatedFeeNative": "0.0001",
        "estimatedFeeNativeHex": "0x3be226d2d900",
        "maxFeeFiat": "$0.07",
        "maxFeeFiatWith18SignificantDigits": null,
        "maxFeeHex": "0x720087dcfc95",
        "maxFeeNative": "0.0001",
      }
    `);

    const mockStateWithBNBNetwork = merge({}, mockState, {
      metamask: {
        networkConfigurationsByChainId: {
          '0x38': {
            chainId: '0x38',
            name: 'BNB Smart Chain',
            nativeCurrency: 'BNB',
            defaultRpcEndpointIndex: 0,
            ticker: 'BNB',
            rpcEndpoints: [
              {
                type: 'custom',
                url: 'https://bsc-rpc.com',
                networkClientId: 'bsc-test',
              },
            ],
            blockExplorerUrls: [],
          },
        },
      },
    });

    const transactionOnBNB = genUnapprovedContractInteractionConfirmation({
      address: CONTRACT_INTERACTION_SENDER_ADDRESS,
      chainId: '0x38',
    }) as TransactionMeta;

    const { result: resultOnBNB } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(transactionOnBNB),
      mockStateWithBNBNetwork,
    );

    expect(resultOnBNB.current).toMatchInlineSnapshot(`
      {
        "calculateGasEstimate": [Function],
        "estimatedFeeFiat": "",
        "estimatedFeeFiatWith18SignificantDigits": null,
        "estimatedFeeNative": "0.0001",
        "estimatedFeeNativeHex": "0x3be226d2d900",
        "maxFeeFiat": "",
        "maxFeeFiatWith18SignificantDigits": null,
        "maxFeeHex": "0x720087dcfc95",
        "maxFeeNative": "0.0001",
      }
    `);
  });

  it('picks up gasLimitNoBuffer for estimations', () => {
    const transactionMeta = genUnapprovedContractInteractionConfirmation({
      address: CONTRACT_INTERACTION_SENDER_ADDRESS,
    }) as TransactionMeta;

    // txParams.gas is 0xab77 or 43895 in decimals
    transactionMeta.gasLimitNoBuffer = toHex(39799);

    const { result } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(transactionMeta),
      mockState,
    );

    // The following assertions are meant as a snapshot test. These are
    // currently unavailable after the prettier upgrade to v3, so I'm asserting
    // each property individually instead.
    expect(result.current.estimatedFeeFiat).toBe('$0.03');
    expect(result.current.estimatedFeeFiatWith18SignificantDigits).toBe(null);
    expect(result.current.estimatedFeeNative).toBe('0.0001');
    expect(result.current.estimatedFeeNativeHex).toBe('0x364ba3e2d900');
    expect(result.current.maxFeeFiat).toBe('$0.06');
    expect(result.current.maxFeeFiatWith18SignificantDigits).toBe(null);
    expect(result.current.maxFeeNative).toBe('0.0001');
  });

  it('picks up gasUsed for network fee on estimations', () => {
    const transactionMeta = genUnapprovedContractInteractionConfirmation({
      address: CONTRACT_INTERACTION_SENDER_ADDRESS,
    }) as TransactionMeta;

    // txParams.gas is 0xab77 or 43895 in decimals
    // gas used is lower than the gasLimitNoBuffer in the test above
    // so the estimates should be lower
    transactionMeta.gasUsed = toHex(37000);

    const { result } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(transactionMeta),
      mockState,
    );

    // The following assertions are meant as a snapshot test. These are
    // currently unavailable after the prettier upgrade to v3, so I'm asserting
    // each property individually instead.
    expect(result.current.estimatedFeeFiat).toBe('$0.03');
    expect(result.current.estimatedFeeFiatWith18SignificantDigits).toBe(null);
    expect(result.current.estimatedFeeNative).toBe('0.0001');
    expect(result.current.estimatedFeeNativeHex).toBe('0x327a19c8f800');
    expect(result.current.maxFeeFiat).toBe('$0.06');
    expect(result.current.maxFeeFiatWith18SignificantDigits).toBe(null);
    expect(result.current.maxFeeNative).toBe('0.0001');
  });

  it('returns the correct estimate for a transaction with layer1GasFee', () => {
    const transactionMeta = genUnapprovedContractInteractionConfirmation({
      address: CONTRACT_INTERACTION_SENDER_ADDRESS,
    }) as TransactionMeta;

    transactionMeta.layer1GasFee = '0x10000000000000';

    const { result } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(transactionMeta),
      mockState,
    );

    // The following assertions are meant as a snapshot test. These are
    // currently unavailable after the prettier upgrade to v3, so I'm asserting
    // each property individually instead.
    expect(result.current.estimatedFeeFiat).toBe('$2.54');
    expect(result.current.estimatedFeeFiatWith18SignificantDigits).toBe(null);
    expect(result.current.estimatedFeeNative).toBe('0.0046');
    expect(result.current.estimatedFeeNativeHex).toBe('0x103be226d2d900');
    expect(result.current.maxFeeFiat).toBe('$2.57');
    expect(result.current.maxFeeFiatWith18SignificantDigits).toBe(null);
    expect(result.current.maxFeeNative).toBe('0.0046');
  });

  it('displays "< 0.0001" for very small non-zero estimated and max fees', () => {
    const transactionMeta = genUnapprovedContractInteractionConfirmation({
      address: CONTRACT_INTERACTION_SENDER_ADDRESS,
    }) as TransactionMeta;

    transactionMeta.txParams.gas = '0x1';
    transactionMeta.gasLimitNoBuffer = undefined;

    const { result } = renderHookWithConfirmContextProvider(
      () => useFeeCalculations(transactionMeta),
      mockState,
    );

    expect(result.current.estimatedFeeNative).toBe('< 0.0001');
    expect(result.current.maxFeeNative).toBe('< 0.0001');
  });
});
