import React from 'react';
import { act } from '@testing-library/react';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers-navigate';
import configureStore from '../../../../../store/store';
import { enLocale as messages } from '../../../../../../test/lib/i18n-helpers';
import { useGasFeeEstimates } from '../../../../../hooks/useGasFeeEstimates';
import { getNetworkFeeHistory } from '../../../../../store/actions';
import { useConfirmContext } from '../../../context/confirm';
import NetworkStatistics from './network-statistics';

jest.mock('../../../../../store/actions', () => ({
  ...jest.requireActual('../../../../../store/actions'),
  getNetworkFeeHistory: jest.fn(),
}));

jest.mock('../../../../../hooks/useGasFeeEstimates', () => ({
  useGasFeeEstimates: jest.fn(),
}));

jest.mock('../../../context/confirm', () => ({
  useConfirmContext: jest.fn(),
}));

const mockUseGasFeeEstimates = jest.mocked(useGasFeeEstimates);
const mockUseConfirmContext = jest.mocked(useConfirmContext);

const renderComponent = ({
  gasFeeEstimates,
  networkClientId = 'sepolia',
} = {}) => {
  mockUseConfirmContext.mockReturnValue({
    currentConfirmation: { networkClientId },
  });
  mockUseGasFeeEstimates.mockReturnValue({
    gasFeeEstimates: gasFeeEstimates ?? undefined,
  });
  const store = configureStore({});
  return renderWithProvider(<NetworkStatistics />, store);
};

describe('NetworkStatistics', () => {
  beforeEach(() => {
    getNetworkFeeHistory
      .mockReset()
      .mockResolvedValue({ expiresAt: Date.now() + 30000 });
    mockUseConfirmContext.mockReturnValue({ currentConfirmation: {} });
    mockUseGasFeeEstimates.mockReturnValue({ gasFeeEstimates: undefined });
  });

  it('should render the latest base fee rounded to no decimal places', () => {
    const { getByText } = renderComponent({
      gasFeeEstimates: {
        estimatedBaseFee: '50.0112',
      },
    });
    expect(getByText('50 GWEI')).toBeInTheDocument();
  });

  it('should not render the latest base fee if it is not present', async () => {
    const { queryByTestId, findByText } = renderComponent({
      gasFeeEstimates: {
        estimatedBaseFee: null,
      },
    });
    expect(await findByText('Details unavailable')).toBeInTheDocument();
    expect(queryByTestId('formatted-latest-base-fee')).not.toBeInTheDocument();
  });

  it('should not render the latest base fee if no gas fee estimates are available', async () => {
    const { queryByTestId, findByText } = renderComponent({
      gasFeeEstimates: null,
    });
    expect(await findByText('Details unavailable')).toBeInTheDocument();
    expect(queryByTestId('formatted-latest-base-fee')).not.toBeInTheDocument();
  });

  it('should render the latest priority fee range, with the low end of the range rounded to 1 decimal place and the high end rounded to no decimal places', () => {
    const { getByText } = renderComponent({
      gasFeeEstimates: {
        latestPriorityFeeRange: ['1.100001668', '2.5634234'],
      },
    });
    expect(getByText('1.1 - 3 GWEI')).toBeInTheDocument();
  });

  it('should not render the latest priority fee range if it is not present', async () => {
    const { queryByTestId, findByText } = renderComponent({
      gasFeeEstimates: {
        latestPriorityFeeRange: null,
      },
    });
    expect(await findByText('Details unavailable')).toBeInTheDocument();
    expect(
      queryByTestId('formatted-latest-priority-fee-range'),
    ).not.toBeInTheDocument();
  });

  it('should not render the latest priority fee range if no gas fee estimates are available', async () => {
    const { queryByTestId, findByText } = renderComponent({
      gasFeeEstimates: null,
    });
    expect(await findByText('Details unavailable')).toBeInTheDocument();
    expect(
      queryByTestId('formatted-latest-priority-fee-range'),
    ).not.toBeInTheDocument();
  });

  it('should render the network status slider', () => {
    const { getByText } = renderComponent({
      gasFeeEstimates: {
        networkCongestion: 0.5,
      },
    });
    expect(getByText(messages.stable.message)).toBeInTheDocument();
  });

  it('should not render the network status slider if the network congestion is not available', async () => {
    const { queryByTestId, findByText } = renderComponent({
      gasFeeEstimates: {
        networkCongestion: null,
      },
    });
    expect(await findByText('Details unavailable')).toBeInTheDocument();
    expect(queryByTestId('status-slider-label')).not.toBeInTheDocument();
  });

  it('should not render the network status slider if no gas fee estimates are available', async () => {
    const { queryByTestId, findByText } = renderComponent({
      gasFeeEstimates: null,
    });
    expect(await findByText('Details unavailable')).toBeInTheDocument();
    expect(queryByTestId('status-slider-label')).not.toBeInTheDocument();
  });

  it('uses existing detailed estimates without starting another poller', () => {
    renderComponent({
      networkClientId: 'mainnet',
      gasFeeEstimates: {
        estimatedBaseFee: '50',
        latestPriorityFeeRange: ['1', '3'],
        networkCongestion: 0.5,
      },
    });

    expect(mockUseGasFeeEstimates).toHaveBeenCalledWith('mainnet', false);
    expect(getNetworkFeeHistory).not.toHaveBeenCalled();
  });

  it('renders fees in wei for small values and never labels block usage as congestion', async () => {
    getNetworkFeeHistory.mockResolvedValue({
      expiresAt: Date.now() + 30000,
      baseFeeWei: '7',
      medianTipWei: '2000000000',
      blockUsage: 0.02705116,
    });
    const { getByText, findByText, queryByTestId } = renderComponent({
      networkClientId: 'hegota-devnet-1',
      gasFeeEstimates: { gasPrice: '2.000000007' },
    });
    expect(await findByText('7 wei')).toBeInTheDocument();
    expect(getByText('2 Gwei')).toBeInTheDocument();
    expect(getByText('2.71%')).toBeInTheDocument();
    expect(queryByTestId('status-slider-label')).not.toBeInTheDocument();
    expect(getNetworkFeeHistory).toHaveBeenCalledWith('hegota-devnet-1');
  });

  it('retains the network price when details are unavailable', async () => {
    const { getByText, findByText } = renderComponent({
      gasFeeEstimates: { gasPrice: '0.05' },
    });
    expect(getByText('0.05 Gwei')).toBeInTheDocument();
    expect(await findByText('Details unavailable')).toBeInTheDocument();
    expect(getByText('0.05 Gwei')).toBeInTheDocument();
  });

  it('ignores a late response after changing networks', async () => {
    let finish;
    getNetworkFeeHistory.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    getNetworkFeeHistory.mockResolvedValueOnce({
      baseFeeWei: '0',
      expiresAt: Date.now() + 30000,
    });
    const { rerender, findByText, queryByText } = renderComponent({
      networkClientId: 'first',
      gasFeeEstimates: { gasPrice: '1' },
    });
    mockUseConfirmContext.mockReturnValue({
      currentConfirmation: { networkClientId: 'second' },
    });
    rerender(<NetworkStatistics />);
    expect(await findByText('0 Gwei')).toBeInTheDocument();
    await act(async () =>
      finish({ baseFeeWei: '7', expiresAt: Date.now() + 30000 }),
    );
    expect(queryByText('7 wei')).not.toBeInTheDocument();
    expect(getNetworkFeeHistory).toHaveBeenLastCalledWith('second');
  });

  it('refreshes only while mounted and respects the original cache expiry', async () => {
    jest.useFakeTimers();
    try {
      getNetworkFeeHistory
        .mockResolvedValueOnce({
          baseFeeWei: '7',
          expiresAt: Date.now() + 12000,
        })
        .mockImplementation(async () => ({
          baseFeeWei: '8',
          expiresAt: Date.now() + 30000,
        }));
      const { unmount } = renderComponent({
        gasFeeEstimates: { gasPrice: '2' },
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(11999);
      });
      expect(getNetworkFeeHistory).toHaveBeenCalledTimes(1);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1);
      });
      expect(getNetworkFeeHistory).toHaveBeenCalledTimes(2);
      unmount();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(60000);
      });
      expect(getNetworkFeeHistory).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('pauses while hidden and resumes when the page is visible again', async () => {
    jest.useFakeTimers();
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    try {
      const { unmount } = renderComponent({
        gasFeeEstimates: { gasPrice: '2' },
      });
      expect(getNetworkFeeHistory).not.toHaveBeenCalled();
      hidden.mockReturnValue(false);
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(getNetworkFeeHistory).toHaveBeenCalledTimes(1);
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      await act(async () => {
        await jest.advanceTimersByTimeAsync(60000);
      });
      expect(getNetworkFeeHistory).toHaveBeenCalledTimes(1);
      unmount();
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(getNetworkFeeHistory).toHaveBeenCalledTimes(1);
    } finally {
      hidden.mockRestore();
      jest.useRealTimers();
    }
  });
});
