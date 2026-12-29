import { act } from '@testing-library/react';
import React from 'react';

import {
  TransactionMeta,
  SimulationError,
  UserFeeLevel,
} from '@metamask/transaction-controller';
import { Hex } from '@metamask/utils';
import { getMockConfirmStateForTransaction } from '../../../../../../../../test/data/confirmations/helper';
import { renderWithConfirmContextProvider } from '../../../../../../../../test/lib/confirmations/render-helpers';
import { getGasFeeTimeEstimate } from '../../../../../../../store/actions';
import configureStore from '../../../../../../../store/store';
import { genUnapprovedContractInteractionConfirmation } from '../../../../../../../../test/data/confirmations/contract-interaction';
import { GasFeesDetails } from './gas-fees-details';

jest.mock('../../../../../../../store/actions', () => ({
  ...jest.requireActual('../../../../../../../store/actions'),
  getGasFeeTimeEstimate: jest.fn(),
}));

function getStore({
  isAdvanced,
  selectedGasFeeToken,
  simulationFails,
  userFeeLevel,
}: {
  isAdvanced?: boolean;
  selectedGasFeeToken?: Hex;
  simulationFails?: SimulationError;
  userFeeLevel?: UserFeeLevel;
} = {}) {
  return configureStore(
    getMockConfirmStateForTransaction(
      genUnapprovedContractInteractionConfirmation({
        selectedGasFeeToken,
        simulationFails,
        userFeeLevel,
      }),
      {
        metamask: {
          preferences: {
            showFiatInTestnets: true,
            showConfirmationAdvancedDetails: isAdvanced ?? false,
          },
        },
      },
    ),
  );
}

describe('<GasFeesDetails />', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    (getGasFeeTimeEstimate as jest.Mock).mockImplementation(() =>
      Promise.resolve({ upperTimeBound: '1000' }),
    );
  });

  it('shows the Hegota estimate and cap without waiting for a balance simulation', async () => {
    const tx = genUnapprovedContractInteractionConfirmation({
      chainId: '0x2a0f1895',
    }) as TransactionMeta;
    tx.origin = 'metamask';
    tx.estimatedBaseFee = '0x7';
    tx.gasLimitNoBuffer = '0x100000';
    tx.gasUsed = undefined;
    tx.simulationData = undefined;
    tx.txParams = {
      ...tx.txParams,
      gas: '0x133333',
      maxFeePerGas: '0x7735940e',
      maxPriorityFeePerGas: '0x77359400',
    };
    const store = configureStore(getMockConfirmStateForTransaction(tx));
    const { getByTestId, queryByTestId } = renderWithConfirmContextProvider(
      <GasFeesDetails />,
      store,
    );
    await act(async () => undefined);
    expect(getByTestId('edit-gas-fees-row')).toHaveTextContent('Estimated fee');
    expect(getByTestId('first-gas-field')).toHaveTextContent('0.002097');
    expect(getByTestId('gas-fee-details-max-fee')).toHaveTextContent(
      '0.002517 ETH',
    );
    expect(queryByTestId('native-icon')).not.toBeInTheDocument();
  });

  it('renders fiat gas fee', async () => {
    const { getByText, queryByTestId } = renderWithConfirmContextProvider(
      <GasFeesDetails />,
      getStore(),
    );

    await act(async () => {
      // Intentionally empty
    });

    expect(getByText('$0.07')).toBeInTheDocument();
    expect(queryByTestId('gas-fee-details-speed')).not.toBeInTheDocument();
    expect(getGasFeeTimeEstimate).not.toHaveBeenCalled();
  });

  it('renders max fee if advanced', async () => {
    const { getByTestId } = renderWithConfirmContextProvider(
      <GasFeesDetails />,
      getStore({ isAdvanced: true }),
    );

    await act(async () => {
      // Intentionally empty
    });

    expect(getByTestId('gas-fee-details-max-fee')).toBeInTheDocument();
  });

  it('does not render max fee if advanced and selected gas fee token', async () => {
    const { queryByTestId } = renderWithConfirmContextProvider(
      <GasFeesDetails />,
      getStore({ isAdvanced: true, selectedGasFeeToken: '0x123' }),
    );

    await act(async () => {
      // Intentionally empty
    });

    expect(queryByTestId('gas-fee-details-max-fee')).toBeNull();
  });

  it('does not render gas timing if selected gas fee token', async () => {
    const { queryByTestId } = renderWithConfirmContextProvider(
      <GasFeesDetails />,
      getStore({ isAdvanced: true, selectedGasFeeToken: '0x123' }),
    );

    await act(async () => {
      // Intentionally empty
    });

    expect(queryByTestId('gas-fee-details-speed')).not.toBeInTheDocument();
  });

  describe('when estimation failed', () => {
    it('does not render max fee if advanced and estimation failed', async () => {
      const { queryByTestId } = renderWithConfirmContextProvider(
        <GasFeesDetails />,
        getStore({
          isAdvanced: true,
          simulationFails: { debug: {} } as SimulationError,
          userFeeLevel: UserFeeLevel.MEDIUM,
        }),
      );

      await act(async () => {
        // Intentionally empty
      });

      expect(queryByTestId('gas-fee-details-max-fee')).toBeNull();
    });

    it('renders max fee if advanced and userFeeLevel is CUSTOM even with simulation failure', async () => {
      const { getByTestId } = renderWithConfirmContextProvider(
        <GasFeesDetails />,
        getStore({
          isAdvanced: true,
          simulationFails: { debug: {} } as SimulationError,
          userFeeLevel: UserFeeLevel.CUSTOM,
        }),
      );

      await act(async () => {
        // Intentionally empty
      });

      expect(getByTestId('gas-fee-details-max-fee')).toBeInTheDocument();
    });

    it('omits gas timing when estimation failed', async () => {
      const { queryByTestId } = renderWithConfirmContextProvider(
        <GasFeesDetails />,
        getStore({
          simulationFails: { debug: {} } as SimulationError,
          userFeeLevel: UserFeeLevel.MEDIUM,
        }),
      );

      await act(async () => {
        // Intentionally empty
      });

      expect(queryByTestId('gas-fee-details-speed')).not.toBeInTheDocument();
    });
  });
});
