import { waitFor } from '@testing-library/react';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import thunk from 'redux-thunk';
import {
  SimulationErrorCode,
  type TransactionMeta,
  TransactionStatus,
  TransactionType,
} from '@metamask/transaction-controller';

import {
  getMockConfirmStateForTransaction,
  getMockContractInteractionConfirmState,
} from '../../../../../../../test/data/confirmations/helper';
import { renderWithConfirmContextProvider } from '../../../../../../../test/lib/confirmations/render-helpers';
import { genUnapprovedContractInteractionConfirmation } from '../../../../../../../test/data/confirmations/contract-interaction';
import BaseTransactionInfo from './base-transaction-info';

const DNS_STATE = {
  chainId: null,
  domainName: null,
  error: null,
  resolutions: null,
  stage: 'UNINITIALIZED',
  warning: null,
};

const createMockStore = (state: Record<string, unknown>) =>
  configureMockStore([thunk])({
    ...state,
    DNS: DNS_STATE,
  });

jest.mock('../../../simulation-details/useBalanceChanges', () => ({
  useBalanceChanges: jest.fn(() => ({ pending: false, value: [] })),
}));

jest.mock('../hooks/useBatchApproveBalanceChanges', () => ({
  useBatchApproveBalanceChanges: jest.fn(),
}));

jest.mock('../../../../../../store/actions', () => ({
  ...jest.requireActual('../../../../../../store/actions'),
  getGasFeeTimeEstimate: jest.fn().mockResolvedValue({
    lowerTimeBound: 0,
    upperTimeBound: 60000,
  }),
}));

describe('<BaseTransactionInfo />', () => {
  it('renders component for contract interaction request', async () => {
    const state = getMockContractInteractionConfirmState();
    const mockStore = createMockStore(state);

    const { container } = renderWithConfirmContextProvider(
      <BaseTransactionInfo />,
      mockStore,
    );

    await waitFor(() => {
      expect(container).toMatchSnapshot();
    });
  });

  it('does not render if required data is not present in the transaction', () => {
    const state = getMockConfirmStateForTransaction({
      id: '0050d5b0-c023-11ee-a0cb-3390a510a0ab',
      status: TransactionStatus.unapproved,
      time: new Date().getTime(),
      type: TransactionType.contractInteraction,
    });
    const mockStore = createMockStore(state);
    const { container } = renderWithConfirmContextProvider(
      <BaseTransactionInfo />,
      mockStore,
    );
    expect(container).toMatchSnapshot();
  });

  it.each([SimulationErrorCode.InvalidResponse, SimulationErrorCode.Reverted])(
    'separates a %s simulation from the internal deployment gas quote',
    async (code) => {
      const tx = genUnapprovedContractInteractionConfirmation({
        origin: 'metamask',
        chainId: '0x2a0f1895',
        simulationData: { error: { code }, tokenBalanceChanges: [] },
      }) as TransactionMeta;
      tx.estimatedBaseFee = '0x7';
      tx.gasLimitNoBuffer = '0x100000';
      tx.txParams = {
        ...tx.txParams,
        gas: '0x133333',
        maxFeePerGas: '0x7735940e',
        maxPriorityFeePerGas: '0x77359400',
      };
      const { getByTestId, findByTestId } = renderWithConfirmContextProvider(
        <BaseTransactionInfo />,
        createMockStore(getMockConfirmStateForTransaction(tx)),
      );
      const simulation = await findByTestId('simulation-details-layout');
      expect(getByTestId('transaction-details-origin-row')).toHaveTextContent(
        '1Do Wallet',
      );
      expect(getByTestId('gas-fee-details-max-fee')).toHaveTextContent(
        '0.002517 ETH',
      );
      if (code === SimulationErrorCode.Reverted) {
        expect(simulation).toHaveTextContent(/likely to fail/iu);
        expect(simulation).not.toHaveTextContent(/estimated separately/u);
      } else {
        expect(simulation).toHaveTextContent(/Gas is estimated separately/u);
      }
    },
  );
});
