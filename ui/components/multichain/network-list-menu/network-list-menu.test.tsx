/* eslint-disable jest/require-top-level-describe */
import React from 'react';
import { RpcEndpointType } from '@metamask/network-controller';
import { fireEvent, waitFor } from '@testing-library/react';
import configureStore from '../../../store/store';
import mockState from '../../../../test/data/mock-state.json';
import {
  CHAIN_IDS,
  HEGOTA_DEVNET_1_DISPLAY_NAME,
  MAINNET_DISPLAY_NAME,
  SEPOLIA_DISPLAY_NAME,
  NETWORK_TYPES,
  LINEA_MAINNET_DISPLAY_NAME,
  BNB_DISPLAY_NAME,
  LINEA_SEPOLIA_DISPLAY_NAME,
  MONAD_DISPLAY_NAME,
  MONAD_TESTNET_DISPLAY_NAME,
} from '../../../../shared/constants/network';
import { hexToDecimal } from '../../../../shared/lib/conversion.utils';
import { renderWithProvider } from '../../../../test/lib/render-helpers-navigate';
import { enLocale as messages } from '../../../../test/lib/i18n-helpers';
import { NetworkListMenu } from '.';

const mockSetShowTestNetworks = jest.fn();
const mockToggleNetworkMenu = jest.fn();
const mockSetNetworkClientIdForDomain = jest.fn();
const mockSetActiveNetwork = jest.fn();
const mockUpdateCustomNonce = jest.fn();
const mockSetNextNonce = jest.fn();
const mockSetTokenNetworkFilter = jest.fn();
const mockDetectNfts = jest.fn();
const mockAddPermittedChain = jest.fn();
const mockShowPermittedNetworkToast = jest.fn();
const mockSetEnabledNetworks = jest.fn();
const mockSetEnabledAllPopularNetworks = jest.fn();

jest.mock('../../../store/actions.ts', () => ({
  setShowTestNetworks: () => {
    mockSetShowTestNetworks();
    return { type: 'SET_SHOW_TEST_NETWORKS' };
  },
  setActiveNetwork: () => {
    mockSetActiveNetwork();
    return { type: 'SET_ACTIVE_NETWORK' };
  },
  toggleNetworkMenu: () => {
    mockToggleNetworkMenu();
    return { type: 'TOGGLE_NETWORK_MENU' };
  },
  updateCustomNonce: () => {
    mockUpdateCustomNonce();
    return { type: 'UPDATE_CUSTOM_NONCE' };
  },
  setNextNonce: () => {
    mockSetNextNonce();
    return { type: 'SET_NEXT_NONCE' };
  },
  setNetworkClientIdForDomain: jest.fn((network, id) => {
    mockSetNetworkClientIdForDomain(network, id);
    return { type: 'SET_NETWORK_CLIENT_ID_FOR_DOMAIN', network, id };
  }),
  setTokenNetworkFilter: () => {
    mockSetTokenNetworkFilter();
    return { type: 'SET_TOKEN_NETWORK_FILTER' };
  },
  detectNfts: () => {
    mockDetectNfts();
    return { type: 'DETECT_NFTS' };
  },
  addPermittedChain: (...args: unknown[]) => {
    mockAddPermittedChain(...args);
    return { type: 'MOCK_ADD_PERMITTED_CHAIN' };
  },
  showPermittedNetworkToast: () => {
    mockShowPermittedNetworkToast();
    return { type: 'MOCK_SHOW_PERMITTED_NETWORK_TOAST' };
  },
  setEnabledNetworks: () => {
    mockSetEnabledNetworks();
    return { type: 'SET_ENABLED_NETWORKS' };
  },
  setEnabledAllPopularNetworks: () => {
    mockSetEnabledAllPopularNetworks();
    return { type: 'SET_ENABLED_ALL_POPULAR_NETWORKS' };
  },
}));

const MOCK_ORIGIN = 'https://app.metamask.io';

type TestRenderProps = Partial<{
  currentChainId?: string;
  showTestNetworks?: boolean;
  selectedNetworkClientId?: string;
  isUnlocked?: boolean;
  origin?: string;
  selectedTabOriginInDomainsState?: boolean;
  isAddingNewNetwork?: boolean;
  isAccessedFromDappConnectedSitePopover?: boolean;
  editedNetwork?: { chainId: string };
}>;

const render = ({
  showTestNetworks = false,
  selectedNetworkClientId = 'goerli',
  isUnlocked = true,
  origin = MOCK_ORIGIN,
  selectedTabOriginInDomainsState = true,
  isAddingNewNetwork = false,
  isAccessedFromDappConnectedSitePopover = false,
  editedNetwork = undefined,
}: TestRenderProps = {}) => {
  const state = {
    appState: {
      isAddingNewNetwork,
      editedNetwork,
      isAccessedFromDappConnectedSitePopover,
    },
    metamask: {
      ...mockState.metamask,
      networkConfigurationsByChainId: {
        '0x1': {
          nativeCurrency: 'ETH',
          chainId: '0x1',
          name: MAINNET_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: NETWORK_TYPES.MAINNET,
            },
          ],
        },
        '0xe708': {
          nativeCurrency: 'ETH',
          chainId: '0xe708',
          name: LINEA_MAINNET_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: 'linea-mainnet',
            },
          ],
        },
        '0x38': {
          nativeCurrency: 'BNB',
          chainId: '0x38',
          name: BNB_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: 'bnb-network',
            },
          ],
        },
        '0x5': {
          nativeCurrency: 'ETH',
          chainId: '0x5',
          name: 'Chain 5',
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: 'goerli',
            },
          ],
        },
        [CHAIN_IDS.HEGOTA_DEVNET_1]: {
          nativeCurrency: 'ETH',
          chainId: CHAIN_IDS.HEGOTA_DEVNET_1,
          name: HEGOTA_DEVNET_1_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'https://rpc.hegota-devnet-1.ethpandaops.io',
              type: RpcEndpointType.Custom,
              networkClientId: NETWORK_TYPES.HEGOTA_DEVNET_1,
            },
          ],
        },
        '0x539': {
          nativeCurrency: 'ETH',
          chainId: '0x539',
          name: SEPOLIA_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: 'sepolia',
            },
          ],
        },
        '0xe705': {
          nativeCurrency: 'ETH',
          chainId: '0xe705',
          name: LINEA_SEPOLIA_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: 'linea-sepolia',
            },
          ],
        },
        '0x14a34': {
          nativeCurrency: 'ETH',
          chainId: '0x14a34',
          name: 'Base Sepolia',
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: 'base-sepolia-alchemy',
            },
          ],
        },
        '0x8f': {
          nativeCurrency: 'MON',
          chainId: '0x8f',
          name: MONAD_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: 'monad',
            },
          ],
        },
        '0x279f': {
          nativeCurrency: 'MON',
          chainId: '0x279f',
          name: MONAD_TESTNET_DISPLAY_NAME,
          defaultRpcEndpointIndex: 0,
          rpcEndpoints: [
            {
              url: 'http://localhost/rpc',
              type: RpcEndpointType.Custom,
              networkClientId: NETWORK_TYPES.MONAD_TESTNET,
            },
          ],
        },
      },
      isUnlocked,
      selectedNetworkClientId: NETWORK_TYPES.MAINNET,
      preferences: {
        showTestNetworks,
        tokenNetworkFilter: {
          [CHAIN_IDS.MAINNET]: true,
          [CHAIN_IDS.LINEA_MAINNET]: true,
          [CHAIN_IDS.MONAD]: true,
        },
      },
      domains: {
        ...(selectedTabOriginInDomainsState
          ? { [origin]: selectedNetworkClientId }
          : {}),
      },
      remoteFeatureFlags: {
        neNetworkDiscoverButton: {},
      },
    },
    activeTab: {
      origin: selectedTabOriginInDomainsState ? origin : undefined,
    },
  };

  const store = configureStore(state);
  return renderWithProvider(<NetworkListMenu onClose={jest.fn()} />, store);
};

describe('NetworkListMenu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders properly', () => {
    const { baseElement } = render();
    expect(baseElement).toMatchSnapshot();
  });

  it('should match snapshot when adding a network', async () => {
    const { baseElement } = render({
      isAddingNewNetwork: true,
    });
    expect(baseElement).toMatchSnapshot();
  });

  it('should match snapshot when editing a network', async () => {
    const { baseElement } = render({
      editedNetwork: { chainId: 'eip155:1' },
    });
    expect(baseElement).toMatchSnapshot();
  });

  it('displays important controls', () => {
    const { getByText, getByPlaceholderText } = render();

    expect(getByText(messages.addACustomNetwork.message)).toBeInTheDocument();
    expect(getByText(messages.showTestnetNetworks.message)).toBeInTheDocument();
    expect(getByPlaceholderText(messages.search.message)).toBeInTheDocument();
  });

  it('renders mainnet item', () => {
    const { getByText } = render();
    expect(getByText(MAINNET_DISPLAY_NAME)).toBeInTheDocument();
  });

  it('hides Hegota and retired presets by default', () => {
    const { queryByText } = render();
    expect(queryByText(HEGOTA_DEVNET_1_DISPLAY_NAME)).not.toBeInTheDocument();
    expect(queryByText(/megaeth|robinhood chain/iu)).not.toBeInTheDocument();
  });

  it('renders test networks when it should', () => {
    const { getByText } = render({ showTestNetworks: true });
    expect(getByText(HEGOTA_DEVNET_1_DISPLAY_NAME)).toBeInTheDocument();
    expect(getByText(SEPOLIA_DISPLAY_NAME)).toBeInTheDocument();
  });

  it('toggles showTestNetworks when toggle is clicked', () => {
    const { queryAllByRole } = render();
    const [testNetworkToggle] = queryAllByRole('checkbox');
    fireEvent.click(testNetworkToggle);
    expect(mockSetShowTestNetworks).toHaveBeenCalled();
  });

  it('disables toggle when on test network', () => {
    render({ currentChainId: CHAIN_IDS.GOERLI });
    expect(document.querySelector('.toggle-button--disabled')).toBeDefined();
  });

  it('switches networks when an item is clicked', async () => {
    const origin = 'https://app.metamask.io';
    const { getByText } = render({
      selectedTabOriginInDomainsState: true,
      isUnlocked: true,
      isAccessedFromDappConnectedSitePopover: true,
      origin,
    });
    const mainnetItem = getByText(MAINNET_DISPLAY_NAME);
    expect(mainnetItem).toBeInTheDocument();
    fireEvent.click(mainnetItem);
    await waitFor(() => expect(mockToggleNetworkMenu).toHaveBeenCalled());
    await waitFor(() => expect(mockSetActiveNetwork).toHaveBeenCalled());
    await waitFor(() => expect(mockUpdateCustomNonce).toHaveBeenCalled());
    await waitFor(() => expect(mockSetNextNonce).toHaveBeenCalled());
    await waitFor(() => expect(mockDetectNfts).toHaveBeenCalled());
  });

  it('shows the correct selected network when networks share the same chain ID', () => {
    const { queryByText } = render({
      showTestNetworks: false,
      currentChainId: CHAIN_IDS.MAINNET,
      selectedNetworkClientId: NETWORK_TYPES.MAINNET,
      selectedTabOriginInDomainsState: true,
      isUnlocked: true,
      isAccessedFromDappConnectedSitePopover: true,
      origin: 'https://app.metamask.io',
    });

    // Hegota, Base Sepolia, Linea Sepolia and the local test chain stay hidden.
    const networkItems = document.querySelectorAll(
      '.multichain-network-list-item',
    );
    expect(networkItems).toHaveLength(6);
    expect(queryByText(HEGOTA_DEVNET_1_DISPLAY_NAME)).not.toBeInTheDocument();

    const selectedNodes = document.querySelectorAll(
      '.multichain-network-list-item--selected',
    );
    expect(selectedNodes).toHaveLength(1);

    expect(
      queryByText(messages.networkNameEthereum.message),
    ).toBeInTheDocument();
  });

  it('narrows down search results', () => {
    const { queryByText, getByPlaceholderText } = render();

    expect(queryByText('Chain 5')).toBeInTheDocument();

    const searchBox = getByPlaceholderText(messages.search.message);
    fireEvent.focus(searchBox);
    fireEvent.change(searchBox, { target: { value: 'Main' } });

    expect(queryByText('Chain 5')).not.toBeInTheDocument();
  });

  it('enables the "Add a custom network" button when MetaMask is locked', () => {
    const { queryByText } = render({ isUnlocked: false });
    expect(queryByText(messages.addACustomNetwork.message)).toBeEnabled();
  });

  it('enables the "Add a custom network" button when MetaMask is true', () => {
    const { queryByText } = render({ isUnlocked: true });
    expect(queryByText(messages.addACustomNetwork.message)).toBeEnabled();
  });

  it('does not allow deleting networks when locked', () => {
    render({ isUnlocked: false });
    expect(
      document.querySelectorAll('multichain-network-list-item__delete'),
    ).toHaveLength(0);
  });

  describe('selectedTabOrigin is connected to wallet', () => {
    it('fires setNetworkClientIdForDomain when network item is clicked', async () => {
      const state = {
        appState: {
          isAddingNewNetwork: false,
          editedNetwork: undefined,
          isAccessedFromDappConnectedSitePopover: true,
        },
        metamask: {
          ...mockState.metamask,
          networkConfigurationsByChainId: {
            '0x1': {
              nativeCurrency: 'ETH',
              chainId: '0x1',
              name: MAINNET_DISPLAY_NAME,
              defaultRpcEndpointIndex: 0,
              rpcEndpoints: [
                {
                  url: 'http://localhost/rpc',
                  type: RpcEndpointType.Custom,
                  networkClientId: NETWORK_TYPES.MAINNET,
                },
              ],
            },
          },
          isUnlocked: true,
          selectedNetworkClientId: NETWORK_TYPES.MAINNET,
          preferences: {
            showTestNetworks: false,
            tokenNetworkFilter: {
              [CHAIN_IDS.MAINNET]: true,
            },
          },
          domains: {
            [MOCK_ORIGIN]: NETWORK_TYPES.MAINNET,
          },
          remoteFeatureFlags: {
            '0x531': true,
            '0xe708': true,
          },
        },
        activeTab: {
          origin: MOCK_ORIGIN,
        },
      };
      const store = configureStore(state);
      jest.spyOn(store, 'dispatch');
      const { getByText } = renderWithProvider(
        <NetworkListMenu onClose={jest.fn()} />,
        store,
      );
      fireEvent.click(getByText(MAINNET_DISPLAY_NAME));
      await waitFor(() =>
        expect(mockAddPermittedChain).toHaveBeenCalledWith(
          MOCK_ORIGIN,
          'eip155:1',
        ),
      );
      await waitFor(() =>
        expect(mockShowPermittedNetworkToast).toHaveBeenCalled(),
      );
      await waitFor(() =>
        expect(mockSetNetworkClientIdForDomain).toHaveBeenCalledWith(
          MOCK_ORIGIN,
          NETWORK_TYPES.MAINNET,
        ),
      );
    });

    it('fires setNetworkClientIdForDomain when test network item is clicked', async () => {
      const state = {
        appState: {
          isAddingNewNetwork: false,
          editedNetwork: undefined,
          isAccessedFromDappConnectedSitePopover: true,
        },
        metamask: {
          ...mockState.metamask,
          networkConfigurationsByChainId: {
            '0x539': {
              nativeCurrency: 'ETH',
              chainId: '0x539',
              name: SEPOLIA_DISPLAY_NAME,
              defaultRpcEndpointIndex: 0,
              rpcEndpoints: [
                {
                  url: 'http://localhost/rpc',
                  type: RpcEndpointType.Custom,
                  networkClientId: NETWORK_TYPES.SEPOLIA,
                },
              ],
            },
          },
          isUnlocked: true,
          selectedNetworkClientId: NETWORK_TYPES.SEPOLIA,
          preferences: {
            showTestNetworks: true,
            tokenNetworkFilter: {
              [CHAIN_IDS.SEPOLIA]: true,
            },
          },
          domains: {
            [MOCK_ORIGIN]: NETWORK_TYPES.SEPOLIA,
          },
          remoteFeatureFlags: {
            '0x531': true,
            '0xe708': true,
          },
        },
        activeTab: {
          origin: MOCK_ORIGIN,
        },
      };
      const store = configureStore(state);
      jest.spyOn(store, 'dispatch');
      const { getByText } = renderWithProvider(
        <NetworkListMenu onClose={jest.fn()} />,
        store,
      );
      fireEvent.click(getByText(SEPOLIA_DISPLAY_NAME));
      await waitFor(() =>
        expect(mockAddPermittedChain).toHaveBeenCalledWith(
          MOCK_ORIGIN,
          'eip155:1337',
        ),
      );
      await waitFor(() =>
        expect(mockShowPermittedNetworkToast).toHaveBeenCalled(),
      );
      await waitFor(() =>
        expect(mockSetNetworkClientIdForDomain).toHaveBeenCalledWith(
          MOCK_ORIGIN,
          NETWORK_TYPES.SEPOLIA,
        ),
      );
    });
  });

  describe('selectedTabOrigin is not connected to wallet', () => {
    it('does not fire setNetworkClientIdForDomain when network item is clicked', () => {
      const { getByText } = render({ selectedTabOriginInDomainsState: false });
      fireEvent.click(getByText(MAINNET_DISPLAY_NAME));
      expect(mockSetNetworkClientIdForDomain).not.toHaveBeenCalled();
    });
  });

  describe('NetworkListMenu with ENABLE_NETWORK_UI_REDESIGN', () => {
    it('should display "Arbitrum" when ENABLE_NETWORK_UI_REDESIGN is true', async () => {
      const { queryByText, getByPlaceholderText } = render();

      // Now "Arbitrum" should be in the document if PopularNetworkList is rendered
      expect(queryByText('Arbitrum')).toBeInTheDocument();

      // Simulate typing "Optimism" into the search box
      const searchBox = getByPlaceholderText(messages.search.message);
      fireEvent.focus(searchBox);
      fireEvent.change(searchBox, { target: { value: 'OP' } });

      // "Optimism" should be visible, but "Arbitrum" should not
      expect(queryByText('OP')).toBeInTheDocument();
      expect(queryByText('Arbitrum')).not.toBeInTheDocument();
    });

    it('should filter testNets when ENABLE_NETWORK_UI_REDESIGN is true', async () => {
      const { queryByText, getByPlaceholderText } = render({
        showTestNetworks: true,
      });

      // Check if all testNets are available
      expect(queryByText('Linea Sepolia')).toBeInTheDocument();
      expect(queryByText('Sepolia')).toBeInTheDocument();
      expect(queryByText('Base Sepolia')).toBeInTheDocument();

      // Simulate typing "Linea Sepolia" into the search box
      const searchBox = getByPlaceholderText(messages.search.message);
      fireEvent.focus(searchBox);
      fireEvent.change(searchBox, { target: { value: 'Linea Sepolia' } });

      // "Linea Sepolia" should be visible, but "Sepolia" should not
      expect(queryByText('Linea Sepolia')).toBeInTheDocument();
      expect(queryByText('Sepolia')).not.toBeInTheDocument();
    });
  });

  describe('NetworkListMenu network switching behavior', () => {
    it('enables all networks from the header menu', async () => {
      const { getByText } = render({ selectedTabOriginInDomainsState: false });

      fireEvent.click(getByText(messages.allNetworks.message));

      await waitFor(() =>
        expect(mockSetEnabledAllPopularNetworks).toHaveBeenCalled(),
      );
      expect(mockSetTokenNetworkFilter).toHaveBeenCalled();
      expect(mockDetectNfts).toHaveBeenCalled();
    });

    it('should switch networks when clicking network items in wallet view', async () => {
      const { getByText } = render({ selectedTabOriginInDomainsState: false });
      fireEvent.click(getByText(MAINNET_DISPLAY_NAME));

      await waitFor(() => expect(mockToggleNetworkMenu).toHaveBeenCalled());
      await waitFor(() => expect(mockSetActiveNetwork).toHaveBeenCalled());
      await waitFor(() => expect(mockSetEnabledNetworks).toHaveBeenCalled());
      await waitFor(() => expect(mockUpdateCustomNonce).toHaveBeenCalled());
      await waitFor(() => expect(mockSetNextNonce).toHaveBeenCalled());
      await waitFor(() => expect(mockDetectNfts).toHaveBeenCalled());
    });

    it('should show the current network as selected in wallet view', () => {
      render({ selectedTabOriginInDomainsState: false });
      const selectedNodes = document.querySelectorAll(
        '.multichain-network-list-item--selected',
      );
      expect(selectedNodes).toHaveLength(1);
    });

    it('should still allow searching networks even when switching is disabled', () => {
      const { getByPlaceholderText, queryByText } = render();

      const searchBox = getByPlaceholderText(messages.search.message);
      fireEvent.focus(searchBox);
      fireEvent.change(searchBox, { target: { value: 'Ethereum' } });

      // Search should still work
      expect(queryByText(MAINNET_DISPLAY_NAME)).toBeInTheDocument();
      expect(queryByText('Chain 5')).not.toBeInTheDocument();
    });

    it('should fire network switch when isAccessedFromDappConnectedSitePopover is false', async () => {
      const { getByText } = render({
        isAccessedFromDappConnectedSitePopover: false,
      });
      fireEvent.click(getByText(MAINNET_DISPLAY_NAME));

      await waitFor(() => expect(mockToggleNetworkMenu).toHaveBeenCalled());
      await waitFor(() => expect(mockSetActiveNetwork).toHaveBeenCalled());
      await waitFor(() => expect(mockUpdateCustomNonce).toHaveBeenCalled());
      await waitFor(() => expect(mockSetNextNonce).toHaveBeenCalled());
      await waitFor(() => expect(mockDetectNfts).toHaveBeenCalled());
    });

    it('should fire network switch when isAccessedFromDappConnectedSitePopover is true', async () => {
      const { getByText } = render({
        isAccessedFromDappConnectedSitePopover: true,
      });
      fireEvent.click(getByText(MAINNET_DISPLAY_NAME));

      await waitFor(() => expect(mockToggleNetworkMenu).toHaveBeenCalled());
      await waitFor(() => expect(mockSetActiveNetwork).toHaveBeenCalled());
      await waitFor(() => expect(mockUpdateCustomNonce).toHaveBeenCalled());
      await waitFor(() => expect(mockSetNextNonce).toHaveBeenCalled());
      await waitFor(() => expect(mockDetectNfts).toHaveBeenCalled());
    });

    it('should not fire network switch in connected-site popover when the site is not connected', () => {
      const { getByText } = render({
        isAccessedFromDappConnectedSitePopover: true,
        selectedTabOriginInDomainsState: false,
      });
      fireEvent.click(getByText(MAINNET_DISPLAY_NAME));

      expect(mockToggleNetworkMenu).not.toHaveBeenCalled();
      expect(mockSetActiveNetwork).not.toHaveBeenCalled();
      expect(mockUpdateCustomNonce).not.toHaveBeenCalled();
      expect(mockSetNextNonce).not.toHaveBeenCalled();
      expect(mockDetectNfts).not.toHaveBeenCalled();
    });
  });
});
