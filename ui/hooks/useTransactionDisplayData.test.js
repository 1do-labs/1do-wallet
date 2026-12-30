import * as reactRedux from 'react-redux';
import sinon from 'sinon';
import mockState from '../../test/data/mock-state.json';
import transactions from '../../test/data/transaction-data.json';
import { enLocale as messages } from '../../test/lib/i18n-helpers';
import { ASSET_ROUTE, DEFAULT_ROUTE } from '../helpers/constants/routes';
import { KeyringType } from '../../shared/constants/keyring';
import { createMockInternalAccount } from '../../test/jest/mocks';
import { getMessage } from '../helpers/utils/i18n-helper';
import { mockNetworkState } from '../../test/stub/networks';
import { CHAIN_IDS } from '../../shared/constants/network';
import { renderHookWithProvider } from '../../test/lib/render-helpers-navigate';
import { ONE_DO_7702_DELEGATE } from '../../shared/lib/eip7702-utils';
import {
  migrationPlan,
  migrationTemplate,
} from '../../shared/lib/onedo-runtime/pq-migration';
import { PQ_SIGNATURE_BYTES } from '../../shared/lib/onedo-runtime/post-quantum';
import * as i18nhooks from './useI18nContext';
import * as useTokenFiatAmountHooks from './useTokenFiatAmount';
import { useTransactionDisplayData } from './useTransactionDisplayData';

const expectedResults = [
  {
    title: 'Sent',
    primaryCurrency: '-1 ETH',
    recipientAddress: '0xffe5bc4e8f1f969934d773fa67da095d2e491a97',
    secondaryCurrency: '-1 ETH',
    isPending: false,
  },
  {
    title: 'Sent',
    primaryCurrency: '-2 ETH',
    recipientAddress: '0x0ccc8aeeaf5ce790f3b448325981a143fdef8848',
    secondaryCurrency: '-2 ETH',
    isPending: false,
  },
  {
    title: 'Sent',
    primaryCurrency: '-2 ETH',
    recipientAddress: '0xffe5bc4e8f1f969934d773fa67da095d2e491a97',
    secondaryCurrency: '-2 ETH',
    isPending: false,
  },
  {
    title: 'Received',
    primaryCurrency: '18.75 ETH',
    recipientAddress: '0x9eca64466f257793eaa52fcfff5066894b76a149',
    secondaryCurrency: '18.75 ETH',
    isPending: false,
  },
  {
    title: 'Received',
    primaryCurrency: '0 ETH',
    recipientAddress: '0x9eca64466f257793eaa52fcfff5066894b76a149',
    secondaryCurrency: '0 ETH',
    isPending: false,
  },
  {
    title: 'Received',
    primaryCurrency: '1 ETH',
    recipientAddress: '0x9eca64466f257793eaa52fcfff5066894b76a149',
    secondaryCurrency: '1 ETH',
    isPending: false,
  },
  {
    title: 'Swap ETH to ABC',
    primaryCurrency: '+1 ABC',
    recipientAddress: '0xabca64466f257793eaa52fcfff5066894b76a149',
    isPending: false,
  },
  {
    title: 'Contract deployment',
    primaryCurrency: '-0 ETH',
    recipientAddress: undefined,
    secondaryCurrency: '-0 ETH',
    isPending: false,
  },
  {
    title: 'Safe transfer from',
    primaryCurrency: '-0 ETH',
    recipientAddress: '0xe7d522230eff653bb0a9b4385f0be0815420dd98',
    secondaryCurrency: '-0 ETH',
    isPending: false,
  },
  {
    title: 'Approve ABC spending cap',
    primaryCurrency: '0.00000000000005 ABC',
    recipientAddress: '0xabca64466f257793eaa52fcfff5066894b76a149',
    secondaryCurrency: undefined,
    isPending: false,
  },
  {
    title: 'Sent BAT as ETH',
    primaryCurrency: '-33.425656732428330864 BAT',
    recipientAddress: '0xc6f6ca03d790168758285264bcbf7fb30d27322b',
    secondaryCurrency: undefined,
    isPending: false,
  },
  {
    title: 'Sent USDC as DAI',
    primaryCurrency: '-5 USDC',
    recipientAddress: '0x141d32a89a1e0a5ef360034a2f60a4b917c18838',
    secondaryCurrency: undefined,
    isPending: false,
  },
  {
    title: 'Sent BNB as USDC',
    primaryCurrency: '-0.05 BNB',
    recipientAddress: '0x141d32a89a1e0a5ef360034a2f60a4b917c18838',
    secondaryCurrency: undefined,
    isPending: false,
  },
  {
    title: 'Sent ABC',
    primaryCurrency: '-1.234 ABC',
    recipientAddress: '0xabca64466f257793eaa52fcfff5066894b76a149',
    secondaryCurrency: undefined,
    isPending: false,
  },
];

let useI18nContext, useTokenFiatAmount;
const ADDRESS_MOCK = '0xabc';
const NAME_MOCK = 'Account 1';

const MOCK_INTERNAL_ACCOUNT = createMockInternalAccount({
  address: ADDRESS_MOCK,
  name: NAME_MOCK,
  keyringType: KeyringType.hd,
});

const getMockState = () => ({
  ...mockState,
  metamask: {
    ...mockState.metamask,
    completeOnboarding: true,
    ...mockNetworkState({ chainId: CHAIN_IDS.MAINNET }),
    currentCurrency: 'ETH',
    useCurrencyRateCheck: false, // to force getShouldShowFiat to return false
    preferences: {
      getShowFiatInTestnets: false,
    },
    allNfts: [],
    internalAccounts: {
      accounts: { [MOCK_INTERNAL_ACCOUNT.id]: MOCK_INTERNAL_ACCOUNT },
      selectedAccount: MOCK_INTERNAL_ACCOUNT.id,
    },
    allTokens: {
      [CHAIN_IDS.MAINNET]: {
        [ADDRESS_MOCK]: [
          {
            address: '0xabca64466f257793eaa52fcfff5066894b76a149',
            symbol: 'ABC',
            decimals: 18,
          },
        ],
      },
    },
    tokensChainsCache: {
      '0x4': {
        data: {
          '0xabca64466f257793eaa52fcfff5066894b76a149': {
            address: '0xabca64466f257793eaa52fcfff5066894b76a149',
            symbol: 'ABC',
            decimals: 18,
          },
        },
      },
    },
  },
});

describe('useTransactionDisplayData', () => {
  const dispatch = sinon.spy();

  beforeAll(() => {
    useTokenFiatAmount = sinon.stub(
      useTokenFiatAmountHooks,
      'useTokenFiatAmount',
    );
    useTokenFiatAmount.returns(undefined);
    useI18nContext = sinon.stub(i18nhooks, 'useI18nContext');
    useI18nContext.returns((key, variables) =>
      getMessage('en', messages, key, variables),
    );
    sinon.stub(reactRedux, 'useDispatch').returns(dispatch);
  });

  afterAll(() => {
    sinon.restore();
  });

  transactions.forEach((transactionGroup, idx) => {
    describe(`when called with group containing primaryTransaction id ${transactionGroup.primaryTransaction.id}`, () => {
      const expected = expectedResults[idx];
      const tokenAddress =
        transactionGroup.primaryTransaction?.destinationTokenAddress;
      const pathname = tokenAddress
        ? `${ASSET_ROUTE}/${tokenAddress}`
        : DEFAULT_ROUTE;

      it(`should return a title of ${expected.title}`, () => {
        const { result } = renderHookWithProvider(
          () => useTransactionDisplayData(transactionGroup),
          getMockState(),
          pathname,
        );
        expect(result.current.title).toStrictEqual(expected.title);
      });

      it(`should return a primaryCurrency of ${expected.primaryCurrency}`, () => {
        const { result } = renderHookWithProvider(
          () => useTransactionDisplayData(transactionGroup),
          getMockState(),
          pathname,
        );
        expect(result.current.primaryCurrency).toStrictEqual(
          expected.primaryCurrency,
        );
      });

      it(`should return a secondaryCurrency of ${expected.secondaryCurrency} for ${transactionGroup.primaryTransaction.type}`, () => {
        const { result } = renderHookWithProvider(
          () => useTransactionDisplayData(transactionGroup),
          getMockState(),
          pathname,
        );
        expect(result.current.secondaryCurrency).toStrictEqual(
          expected.secondaryCurrency,
        );
      });

      it(`should return a recipientAddress of ${expected.recipientAddress}`, () => {
        const { result } = renderHookWithProvider(
          () => useTransactionDisplayData(transactionGroup),
          getMockState(),
          pathname,
        );
        expect(result.current.recipientAddress).toStrictEqual(
          expected.recipientAddress,
        );
      });
    });
  });

  it('should return an appropriate object', () => {
    const { result } = renderHookWithProvider(
      () => useTransactionDisplayData(transactions[0]),
      getMockState(),
      DEFAULT_ROUTE,
    );
    expect(result.current).toStrictEqual(expectedResults[0]);
  });

  function renderUpgrade(kind) {
    const from = '0x9eca64466f257793eaa52fcfff5066894b76a149';
    const plan = migrationPlan(from, `0x${'11'.repeat(40)}`);
    const tx = {
      id: 'pq-activity',
      time: 1700000000000,
      status: 'confirmed',
      chainId: CHAIN_IDS.HEGOTA_DEVNET_1,
      type: 'simpleSend',
      origin: kind === 'external' ? 'https://app.1do.io' : 'metamask',
      oneDoFrame: kind === 'enroll' ? 'enroll' : undefined,
      txParams: {
        from,
        to: from,
        value: '0x0',
        data:
          kind === 'enroll'
            ? '0x1234'
            : plan.data(100n, `0x${'11'.repeat(PQ_SIGNATURE_BYTES)}`),
        authorizationList:
          kind === 'migrate'
            ? [{ address: migrationTemplate.migrator }]
            : undefined,
      },
    };
    const group = {
      initialTransaction: tx,
      primaryTransaction: tx,
      transactions: [tx],
      nonce: '0x1',
      hasRetried: false,
      hasCancelled: false,
    };
    const { result } = renderHookWithProvider(
      () => useTransactionDisplayData(group),
      getMockState(),
      DEFAULT_ROUTE,
    );
    return result.current;
  }

  it.each(['enroll', 'migrate', 'retry'])(
    'labels PQ activity for %s',
    (kind) => {
      const data = renderUpgrade(kind);
      expect(data.title).toBe(messages.pqUpgradeActivity.message);
      expect(data.primaryCurrency).toBe('');
      expect(data.secondaryCurrency).toBeUndefined();
    },
  );

  it('never labels a dapp request as an internal upgrade', () => {
    expect(renderUpgrade('external').title).not.toBe(
      messages.pqUpgradeActivity.message,
    );
  });

  it('returns smart account upgrade display data for a 1Do 7702 authorization transaction', () => {
    const smartAccountUpgradeGroup = {
      nonce: '0x1',
      initialTransaction: {
        id: 'smart-account-upgrade-test',
        time: 1700000000000,
        status: 'submitted',
        chainId: CHAIN_IDS.SEPOLIA,
        txParams: {
          from: '0x9eca64466f257793eaa52fcfff5066894b76a149',
          to: '0x9eca64466f257793eaa52fcfff5066894b76a149',
          value: '0x0',
          authorizationList: [{ address: ONE_DO_7702_DELEGATE }],
        },
        type: 'batch',
      },
      primaryTransaction: {
        id: 'smart-account-upgrade-test',
        time: 1700000000000,
        status: 'submitted',
        chainId: CHAIN_IDS.SEPOLIA,
        txParams: {
          from: '0x9eca64466f257793eaa52fcfff5066894b76a149',
          to: '0x9eca64466f257793eaa52fcfff5066894b76a149',
          value: '0x0',
          authorizationList: [{ address: ONE_DO_7702_DELEGATE }],
        },
        type: 'batch',
      },
      transactions: [],
      hasRetried: false,
      hasCancelled: false,
    };

    const { result } = renderHookWithProvider(
      () => useTransactionDisplayData(smartAccountUpgradeGroup),
      getMockState(),
      DEFAULT_ROUTE,
    );

    expect(result.current.title).toBe(messages.upgradeSmartAccount.message);
    expect(result.current.primaryCurrency).toBe('');
    expect(result.current.secondaryCurrency).toBeUndefined();
  });
});
