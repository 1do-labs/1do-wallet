import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Hex } from '@metamask/utils';
import { renderWithProvider } from '../../../../test/lib/render-helpers-navigate';
import { enLocale as messages } from '../../../../test/lib/i18n-helpers';
import baseMockState from '../../../../test/data/mock-state.json';
import configureStore from '../../../store/store';
import {
  useEIP7702Networks,
  EIP7702NetworkConfiguration,
} from '../../../pages/confirmations/hooks/useEIP7702Networks';
import { useEIP7702Account } from '../../../pages/confirmations/hooks/useEIP7702Account';
import { useBatchAuthorizationRequests } from '../../../pages/confirmations/hooks/useBatchAuthorizationRequests';
import { useOneDoSmartAccountStatus } from '../../../hooks/accounts/useOneDoSmartAccountStatus';
import {
  NetworkDelegations,
  SmartContractAccountToggleSection,
} from './smart-contract-account-toggle-section';

let mockChain = '0x29e15438';
let mockQuote: {
  state: string;
  backup?: string;
  pqInsufficient?: boolean;
  pqFeeUnavailable?: boolean;
} = { state: 'ready' };
jest.mock('../../../../shared/lib/selectors/networks', () => ({
  ...jest.requireActual('../../../../shared/lib/selectors/networks'),
  getCurrentChainId: () => mockChain,
}));
jest.mock('../../../store/actions', () => ({
  ...jest.requireActual('../../../store/actions'),
  getRuntimeQuote: jest.fn(async () => mockQuote),
}));
jest.mock('../../../hooks/accounts/useRuntimeQuote', () => ({
  useRuntimeQuote: () => ({
    quote: mockQuote,
    recheck: jest.fn(),
  }),
}));
// Mock the hooks
jest.mock('../../../pages/confirmations/hooks/useEIP7702Networks');
jest.mock('../../../pages/confirmations/hooks/useEIP7702Account');
jest.mock('../../../pages/confirmations/hooks/useBatchAuthorizationRequests');
jest.mock('../../../hooks/accounts/useOneDoSmartAccountStatus');

// Mock global.platform.openTab
const mockOpenTab = jest.fn();
// @ts-expect-error mocking platform
global.platform = {
  openTab: mockOpenTab,
  closeCurrentWindow: jest.fn(),
};

const mockUseEIP7702Networks = useEIP7702Networks as jest.MockedFunction<
  typeof useEIP7702Networks
>;
const mockUseEIP7702Account = useEIP7702Account as jest.MockedFunction<
  typeof useEIP7702Account
>;
const mockUseBatchAuthorizationRequests =
  useBatchAuthorizationRequests as jest.MockedFunction<
    typeof useBatchAuthorizationRequests
  >;
const mockUseOneDoSmartAccountStatus =
  useOneDoSmartAccountStatus as jest.MockedFunction<
    typeof useOneDoSmartAccountStatus
  >;

// Mock functions for the toggle hooks
const mockDowngradeAccount = jest.fn();
const mockUpgradeAccount = jest.fn();
const mockIsUpgraded = jest.fn();
const mockGetDelegationAddress = jest.fn();
const mockGetRuntimeDeploymentStatus = jest.fn();

const mockAddress = '0x742d35Cc6634C0532925a3b8D4E8f3c9B26e6e6e';

const mockState = {
  ...baseMockState,
  appState: {
    ...baseMockState.appState,
    accountDetailsAddress: mockAddress,
  },
};

const mockNetworksData: EIP7702NetworkConfiguration[] = [
  {
    chainId: 'eip155:1' as const,
    chainIdHex: '0x1' as Hex,
    name: 'Ethereum Mainnet',
    isSupported: true,
    upgradeContractAddress: '0x63c0c19a282a1B52b07dD5a65b58948A07DAE32B' as Hex,
    nativeCurrency: 'ETH',
    blockExplorerUrls: ['https://etherscan.io'],
    defaultBlockExplorerUrlIndex: 0,
    isEvm: true,
  },
  {
    chainId: 'eip155:11155111' as const,
    chainIdHex: '0xaa36a7' as Hex,
    name: 'Sepolia',
    isSupported: false,
    upgradeContractAddress: '0x63c0c19a282a1B52b07dD5a65b58948A07DAE32B' as Hex,
    nativeCurrency: 'SepoliaETH',
    blockExplorerUrls: ['https://sepolia.etherscan.io'],
    defaultBlockExplorerUrlIndex: 0,
    isEvm: true,
  },
];

const openSetup = jest.fn();
const openManage = jest.fn();
const render = (management = true) => {
  const store = configureStore({
    ...mockState,
  });
  return renderWithProvider(
    management ? (
      <NetworkDelegations address={mockAddress} />
    ) : (
      <SmartContractAccountToggleSection
        address={mockAddress}
        onSetup={openSetup}
        onManage={openManage}
      />
    ),
    store,
  );
};

describe('SmartContractAccountToggleSection', () => {
  beforeEach(() => {
    mockChain = '0x29e15438';
    jest.clearAllMocks();
    mockQuote = { state: 'ready' };

    // Mock the hooks used by SmartContractAccountToggle
    mockUseEIP7702Account.mockReturnValue({
      isUpgraded: mockIsUpgraded,
      getDelegationAddress: mockGetDelegationAddress,
      getRuntimeDeploymentStatus: mockGetRuntimeDeploymentStatus,
      downgradeAccount: mockDowngradeAccount,
      upgradeAccount: mockUpgradeAccount,
    });

    mockUseBatchAuthorizationRequests.mockReturnValue({
      hasPendingRequests: false,
    });

    mockUseOneDoSmartAccountStatus.mockReturnValue({
      isActive: false,
      isChecking: false,
      hasError: false,
      pendingUpgradeTransaction: undefined,
      refresh: jest.fn().mockResolvedValue(false),
      setActive: jest.fn(),
    });
  });

  describe('Loading State', () => {
    it('shows loading spinner while fetching networks', () => {
      mockUseEIP7702Networks.mockReturnValue({
        network7702List: [],
        networkSupporting7702Present: false,
        pending: true,
      });

      const { container } = render();

      expect(screen.getByTestId('network-loader')).toBeInTheDocument();
      expect(
        screen.getByText(messages.runtimeManage.message),
      ).toBeInTheDocument();
      expect(container).toMatchSnapshot();
    });

    it('renders preloader element during loading', () => {
      mockUseEIP7702Networks.mockReturnValue({
        network7702List: [],
        networkSupporting7702Present: false,
        pending: true,
      });

      const { container } = render();

      const preloader = container.querySelector('.preloader__icon');
      expect(preloader).toBeInTheDocument();
    });
  });

  describe('Network Integration', () => {
    it('displays toggle for each available network', () => {
      mockUseEIP7702Networks.mockReturnValue({
        network7702List: mockNetworksData,
        networkSupporting7702Present: true,
        pending: false,
      });

      const { container } = render();

      expect(screen.getByText('Ethereum Mainnet')).toBeInTheDocument();
      expect(screen.getByText('Sepolia')).toBeInTheDocument();
      // Check that the network toggles and Runtime upgrade action are rendered.
      expect(screen.getAllByRole('checkbox')).toHaveLength(2);
      expect(
        screen.queryByTestId('smart-account-upgrade-button'),
      ).not.toBeInTheDocument();
      expect(container).toMatchSnapshot();
    });

    it('clicking toggle calls correct account function', async () => {
      mockUseEIP7702Networks.mockReturnValue({
        network7702List: mockNetworksData,
        networkSupporting7702Present: true,
        pending: false,
      });

      render();

      // Find all toggle checkboxes
      const toggleCheckboxes = screen.getAllByRole('checkbox');

      expect(toggleCheckboxes).toHaveLength(2);

      // Click first toggle (Ethereum Mainnet - supported, should downgrade)
      fireEvent.click(toggleCheckboxes[0]);

      await waitFor(() => {
        expect(mockDowngradeAccount).toHaveBeenCalledWith(mockAddress);
      });
    });
  });

  it('opens confirmation even if the batch support list is empty', async () => {
    mockUseEIP7702Networks.mockReturnValue({
      network7702List: [],
      networkSupporting7702Present: false,
      pending: false,
    });
    render(false);
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    await waitFor(() => expect(mockUpgradeAccount).toHaveBeenCalled());
  });
  it('switches back to Runtime only and skips key setup', async () => {
    render(false);
    const [basic, pq] = screen.getAllByRole('radio');
    expect(basic).toBeChecked();
    fireEvent.click(pq);
    fireEvent.click(basic);
    fireEvent.click(
      screen.getByRole('button', { name: messages.runtimeEnable.message }),
    );
    await waitFor(() => expect(mockUpgradeAccount).toHaveBeenCalledTimes(1));
    expect(openSetup).not.toHaveBeenCalled();
  });
  it('only offers ordinary Runtime on other networks', async () => {
    mockChain = '0xaa36a7';
    render(false);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(
      screen.queryByText(messages.runtimePqTitle.message),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    await waitFor(() => expect(mockUpgradeAccount).toHaveBeenCalledTimes(1));
  });
  it('offers two Runtime options on Hegota and opens direct PQ enrollment for an EOA', async () => {
    const { container } = render(false);
    const options = screen.getAllByRole('radio');
    expect(options).toHaveLength(2);
    expect(options[0]).toBeChecked();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(
      screen.queryByText(messages.runtimeManage.message),
    ).not.toBeInTheDocument();
    fireEvent.click(options[1]);
    expect(container).toMatchSnapshot();
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    await waitFor(() => expect(openSetup).toHaveBeenCalledTimes(1));
    expect(mockUpgradeAccount).not.toHaveBeenCalled();
  });
  it('revokes the current Runtime only after explicitly requesting revocation', async () => {
    mockQuote = { state: 'active' };
    render(false);
    fireEvent.click(screen.getByText(messages.modeRevoke.message));
    expect(mockDowngradeAccount).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    await waitFor(() =>
      expect(mockDowngradeAccount).toHaveBeenCalledWith(mockAddress),
    );
    expect(mockUpgradeAccount).not.toHaveBeenCalled();
  });
  it('offers key preparation directly for an active Runtime', async () => {
    mockQuote = { state: 'active' };
    render(false);
    fireEvent.click(screen.getAllByRole('radio')[1]);
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    await waitFor(() => expect(openSetup).toHaveBeenCalledTimes(1));
    expect(mockUpgradeAccount).not.toHaveBeenCalled();
  });
  it('resumes a partially migrated account without offering revocation', async () => {
    mockQuote = { state: 'provisional' };
    render(false);
    const options = screen.getAllByRole('radio');
    expect(options[1]).toBeChecked();
    expect(options[0]).toBeDisabled();
    expect(screen.getByText(messages.modeResume.message)).toBeVisible();
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    await waitFor(() => expect(openSetup).toHaveBeenCalledTimes(1));
    expect(mockDowngradeAccount).not.toHaveBeenCalled();
  });
  it.each([
    ['verified', 'Verified'],
    ['missing', 'Restore needed'],
    ['unchecked', 'Not verified'],
    ['stale', 'Update needed'],
    ['unknown', 'Unavailable'],
  ])(
    'shows a permanent account with %s backup status and direct key actions',
    (backup, label) => {
      mockQuote = { state: 'permanent', backup };
      render(false);
      expect(screen.queryByRole('radio')).toBeNull();
      expect(screen.queryByTestId('smart-account-upgrade-button')).toBeNull();
      expect(screen.getByTestId('pq-security')).toHaveTextContent(label);
      expect(screen.getByText(messages.pqStateFoot.message)).toBeVisible();
      fireEvent.click(screen.getByTestId('runtime-open-backup'));
      fireEvent.click(screen.getByTestId('runtime-open-restore'));
      fireEvent.click(screen.getByTestId('runtime-open-keys'));
      expect(openManage.mock.calls).toEqual([
        ['backup'],
        ['restore'],
        ['keys'],
      ]);
      expect(mockUpgradeAccount).not.toHaveBeenCalled();
      expect(mockDowngradeAccount).not.toHaveBeenCalled();
    },
  );
  it('explains a submitted authorization without reopening signing', () => {
    mockUseBatchAuthorizationRequests.mockReturnValue({
      hasPendingRequests: true,
    });
    render(false);
    expect(screen.getByText(messages.pqDeployPending.message)).toBeVisible();
    expect(screen.getByTestId('smart-account-upgrade-button')).toBeEnabled();
    expect(
      screen.getByTestId('smart-account-upgrade-button'),
    ).toHaveTextContent(messages.done.message);
  });
  it('keeps ordinary activation available if only PQ gas is insufficient', async () => {
    mockQuote = { state: 'ready', pqInsufficient: true };
    render(false);
    const [basic, pq] = screen.getAllByRole('radio');
    fireEvent.click(pq);
    expect(screen.getByText(messages.runtimeFund.message)).toBeVisible();
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    expect(openSetup).not.toHaveBeenCalled();
    fireEvent.click(basic);
    expect(screen.queryByText(messages.runtimeFund.message)).toBeNull();
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    await waitFor(() => expect(mockUpgradeAccount).toHaveBeenCalledTimes(1));
  });
  it('allows a retry before key generation if the PQ fee is unavailable', () => {
    mockQuote = { state: 'ready', pqFeeUnavailable: true };
    render(false);
    fireEvent.click(screen.getAllByRole('radio')[1]);
    expect(screen.getByText(messages.pqTxFeeUnavailable.message)).toBeVisible();
    fireEvent.click(screen.getByTestId('smart-account-upgrade-button'));
    expect(openSetup).not.toHaveBeenCalled();
  });
  it('explains low gas and offers funding and retry', () => {
    mockQuote = { state: 'fund' };
    render(false);
    expect(screen.getByText(messages.runtimeFund.message)).toBeVisible();
    expect(screen.getByText(messages.runtimeCopy.message)).toBeVisible();
    expect(screen.getByTestId('smart-account-upgrade-button')).toBeEnabled();
  });
  describe('Disabled State Handling', () => {
    it('disables all toggles when requests are pending', () => {
      mockUseBatchAuthorizationRequests.mockReturnValue({
        hasPendingRequests: true,
      });

      mockUseEIP7702Networks.mockReturnValue({
        network7702List: mockNetworksData,
        networkSupporting7702Present: true,
        pending: false,
      });

      const { container } = render();

      const toggleCheckboxes = screen.getAllByRole('checkbox');

      toggleCheckboxes.forEach((checkbox) => {
        expect(checkbox.closest('.toggle-button')).toHaveClass(
          'toggle-button--disabled',
        );
      });
      expect(container).toMatchSnapshot();
    });
  });
});
