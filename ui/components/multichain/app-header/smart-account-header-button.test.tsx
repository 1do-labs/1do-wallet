import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import configureStore from '../../../store/store';
import { renderWithProvider } from '../../../../test/lib/render-helpers-navigate';
import { CONFIRM_TRANSACTION_ROUTE } from '../../../helpers/constants/routes';
import { SmartAccountHeaderButton } from './smart-account-header-button';

const MOCK_ADDRESS = '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc';
const MOCK_CHAIN_ID = '0xaa36a7';

const mockNavigate = jest.fn();
const mockUpgradeAccount = jest.fn();
const mockRefreshSmartAccountStatus = jest.fn();
const mockSetSmartAccountActive = jest.fn();
const mockUseOneDoSmartAccountStatus = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('../../../pages/confirmations/hooks/useEIP7702Account', () => ({
  useEIP7702Account: () => ({
    upgradeAccount: mockUpgradeAccount,
  }),
}));

jest.mock('../../../hooks/accounts/useOneDoSmartAccountStatus', () => ({
  ONE_DO_7702_DELEGATE: '0x90B7a4042238509789279546f4bB9886933Ae5a7',
  useOneDoSmartAccountStatus: () => mockUseOneDoSmartAccountStatus(),
}));

function renderComponent(
  chainId = MOCK_CHAIN_ID,
  props: React.ComponentProps<typeof SmartAccountHeaderButton> = {},
) {
  const store = configureStore({
    metamask: {
      selectedNetworkClientId: chainId === '0x1' ? 'mainnet' : 'sepolia',
      networkConfigurationsByChainId: {
        [chainId]: {
          chainId,
          name: 'Sepolia',
          nativeCurrency: 'ETH',
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              type: 'custom',
              url: 'https://sepolia.example',
              networkClientId: 'sepolia',
            },
          ],
          blockExplorerUrls: [],
        },
        '0x1': {
          chainId: '0x1',
          name: 'Ethereum',
          nativeCurrency: 'ETH',
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              type: 'custom',
              url: 'https://mainnet.example',
              networkClientId: 'mainnet',
            },
          ],
          blockExplorerUrls: [],
        },
      },
      internalAccounts: {
        accounts: {
          selected: {
            address: MOCK_ADDRESS,
            id: 'selected',
            metadata: {
              keyring: {
                type: 'HD Key Tree',
              },
            },
          },
        },
        selectedAccount: 'selected',
      },
    },
  });

  return renderWithProvider(<SmartAccountHeaderButton {...props} />, store);
}

describe('SmartAccountHeaderButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: false,
      isChecking: false,
      hasError: false,
      pendingUpgradeTransaction: undefined,
      refresh: mockRefreshSmartAccountStatus,
      setActive: mockSetSmartAccountActive,
    });
    mockRefreshSmartAccountStatus.mockResolvedValue(false);
  });

  it('renders the active 1Do logo when the current chain smart account is active', () => {
    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: true,
      isChecking: false,
      hasError: false,
      pendingUpgradeTransaction: undefined,
      refresh: mockRefreshSmartAccountStatus,
      setActive: mockSetSmartAccountActive,
    });

    renderComponent();

    expect(screen.getByLabelText('Smart account: Active')).toBeInTheDocument();
    expect(screen.queryByText('Smart account')).not.toBeInTheDocument();
  });

  it('navigates to the pending upgrade transaction instead of starting a new upgrade', () => {
    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: false,
      isChecking: false,
      hasError: false,
      pendingUpgradeTransaction: {
        id: 'pending-upgrade',
        status: 'unapproved',
      },
      refresh: mockRefreshSmartAccountStatus,
      setActive: mockSetSmartAccountActive,
    });

    renderComponent();

    fireEvent.click(screen.getByTestId('smart-account-header-button'));

    expect(mockNavigate).toHaveBeenCalledWith(
      `${CONFIRM_TRANSACTION_ROUTE}/pending-upgrade`,
    );
    expect(mockUpgradeAccount).not.toHaveBeenCalled();
  });

  it('does not start an upgrade when the account is already active', () => {
    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: true,
      isChecking: false,
      hasError: false,
      pendingUpgradeTransaction: undefined,
      refresh: mockRefreshSmartAccountStatus,
      setActive: mockSetSmartAccountActive,
    });

    renderComponent();

    fireEvent.click(screen.getByTestId('smart-account-header-button'));

    expect(mockUpgradeAccount).not.toHaveBeenCalled();
  });

  it('shows a loading state while checking the current network', () => {
    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: false,
      isChecking: true,
      hasError: false,
      pendingUpgradeTransaction: undefined,
      refresh: mockRefreshSmartAccountStatus,
      setActive: mockSetSmartAccountActive,
    });

    renderComponent();

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.getByTestId('smart-account-header-button')).toBeEnabled();
  });

  it('offers a retry when smart account status detection fails', () => {
    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: false,
      isChecking: false,
      hasError: true,
      pendingUpgradeTransaction: undefined,
      refresh: mockRefreshSmartAccountStatus,
      setActive: mockSetSmartAccountActive,
    });

    renderComponent();

    expect(screen.getByText('Try again')).toBeInTheDocument();
  });

  it('preserves the original Activate Runtime entry in the Runtime section', () => {
    const onStatusChange = jest.fn();
    renderComponent(MOCK_CHAIN_ID, { placement: 'runtime', onStatusChange });
    expect(screen.getByTestId('smart-account-header-button')).toHaveTextContent(
      /^Activate Runtime$/u,
    );
    expect(screen.getByTestId('smart-account-header-button')).toHaveClass(
      'smart-account-header-button--runtime',
    );
    expect(onStatusChange).toHaveBeenCalledWith({
      isActive: false,
      isChecking: false,
    });
  });

  it('omits the duplicate activation button when Runtime is active', () => {
    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: true,
      isChecking: false,
      hasError: false,
      pendingUpgradeTransaction: undefined,
      refresh: mockRefreshSmartAccountStatus,
      setActive: mockSetSmartAccountActive,
    });
    const onStatusChange = jest.fn();
    const { queryByTestId } = renderComponent(MOCK_CHAIN_ID, {
      placement: 'runtime',
      onStatusChange,
    });
    expect(
      queryByTestId('smart-account-header-button'),
    ).not.toBeInTheDocument();
    expect(onStatusChange).toHaveBeenCalledWith({
      isActive: true,
      isChecking: false,
    });
  });

  it('opens PQ settings on Hegota without upgrading the EOA', () => {
    renderComponent('0x29e15438');
    fireEvent.click(screen.getByTestId('smart-account-header-button'));
    expect(mockNavigate).toHaveBeenCalledWith(
      `/multichain-smart-account/${MOCK_ADDRESS}`,
    );
    expect(mockUpgradeAccount).not.toHaveBeenCalled();
  });

  it('opens setup on mainnet before authorizing', () => {
    renderComponent('0x1');

    expect(
      screen.getByTestId('smart-account-header-button'),
    ).toBeInTheDocument();
    expect(screen.getByText('Smart')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('smart-account-header-button'));

    expect(mockNavigate).toHaveBeenCalledWith(
      `/multichain-smart-account/${MOCK_ADDRESS}`,
    );
    expect(mockUpgradeAccount).not.toHaveBeenCalled();
  });
});
