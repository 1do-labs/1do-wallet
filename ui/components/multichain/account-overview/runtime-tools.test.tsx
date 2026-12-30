import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import configureStore from '../../../store/store';
import mockState from '../../../../test/data/mock-state.json';
import { renderWithProvider } from '../../../../test/lib/render-helpers-navigate';
import { getRuntimeQuote, toggleNetworkMenu } from '../../../store/actions';
import { RuntimeTools } from './runtime-tools';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

jest.mock('../../../store/actions', () => ({
  ...jest.requireActual('../../../store/actions'),
  getRuntimeQuote: jest.fn(),
  toggleNetworkMenu: jest.fn(),
}));

const chainId = '0x29e15438';
const address = '0x1111111111111111111111111111111111111111';

function renderTools(transactions: unknown[] = []) {
  const store = configureStore({
    metamask: {
      ...mockState.metamask,
      transactions,
      internalAccounts: {
        selectedAccount: 'selected',
        accounts: {
          selected: {
            id: 'selected',
            address,
            metadata: { keyring: { type: 'HD Key Tree' } },
          },
        },
      },
      selectedNetworkClientId: 'hegota',
      networkConfigurationsByChainId: {
        ...mockState.metamask.networkConfigurationsByChainId,
        [chainId]: {
          chainId,
          name: 'Hegotá Devnet-1',
          nativeCurrency: 'ETH',
          rpcEndpoints: [
            {
              type: 'custom',
              networkClientId: 'hegota',
              url: 'https://rpc.example.org',
            },
          ],
          defaultRpcEndpointIndex: 0,
          blockExplorerUrls: [],
        },
      },
    },
  });
  renderWithProvider(<RuntimeTools />, store);
  return store;
}

describe('RuntimeTools', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    // @ts-expect-error mock platform
    global.platform = { openTab: jest.fn() };
  });

  it('keeps the original Activate Runtime entry before activation', async () => {
    jest.mocked(getRuntimeQuote).mockResolvedValue({ state: 'ready' });
    renderTools();
    expect(await screen.findByText('Activate Runtime')).toBeInTheDocument();
    expect(screen.getByText('Runtime')).toBeInTheDocument();
    expect(screen.queryByText(/EOA/u)).not.toBeInTheDocument();
    expect(getRuntimeQuote).toHaveBeenCalledWith(
      address,
      chainId,
      undefined,
      true,
    );
    expect(
      screen.queryByTestId('runtime-tools-toggle'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('runtime-tool-redpacket'),
    ).not.toBeInTheDocument();
  });

  it('explains the network choice and opens the picker only on click', async () => {
    jest.mocked(getRuntimeQuote).mockResolvedValue({ state: 'network' });
    jest
      .mocked(toggleNetworkMenu)
      .mockReturnValue({ type: 'open-menu' } as ReturnType<
        typeof toggleNetworkMenu
      >);
    renderTools();
    const button = await screen.findByRole('button', {
      name: /Activate Runtime.*supported network/u,
    });
    expect(screen.queryByText('Switch network')).not.toBeInTheDocument();
    expect(toggleNetworkMenu).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(toggleNetworkMenu).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['active', '1Do Runtime', 'smart-account-header-button'],
    ['permanent', 'Post-quantum', 'runtime-quantum-mark'],
  ] as const)(
    'shows the minimal %s account icon and the active app shortcuts',
    async (state, label, iconTestId) => {
      jest
        .mocked(getRuntimeQuote)
        .mockResolvedValue({ state, enabledApps: ['dex'] });
      renderTools();
      await screen.findByTestId('runtime-tool-dex');
      const icon = screen.getByTestId(iconTestId);
      const button = icon.closest('button');
      expect(button).toHaveAttribute('aria-label', label);
      expect(screen.queryByText('Active')).not.toBeInTheDocument();
      expect(screen.queryByText('Post-quantum')).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('runtime-tools-toggle'),
      ).not.toBeInTheDocument();
      expect(screen.getAllByTestId(/^runtime-tool-/u)).toHaveLength(4);
      expect(
        screen.queryByTestId('runtime-tool-nftmarket'),
      ).not.toBeInTheDocument();
      fireEvent.click(button as HTMLElement);
      expect(mockNavigate).toHaveBeenCalledWith(
        `/multichain-smart-account/${address}`,
      );
      fireEvent.click(screen.getByTestId('runtime-tool-dex'));
      expect(global.platform.openTab).toHaveBeenCalledWith({
        url: 'https://app.1do.io/dex',
      });
    },
  );

  it('shows built-ins and only the optional apps enabled on this account', async () => {
    jest.mocked(getRuntimeQuote).mockResolvedValue({
      state: 'active',
      enabledApps: ['will', 'sessionpay'],
    });
    renderTools();
    await screen.findByTestId('runtime-tool-will');
    for (const app of ['redpacket', 'gift', 'pay', 'will', 'sessionpay']) {
      expect(
        screen
          .getByTestId(`runtime-tool-${app}`)
          .querySelector('svg.runtime-app-icon'),
      ).toBeInTheDocument();
    }
    expect(screen.queryByTestId('runtime-tool-dex')).not.toBeInTheDocument();
    expect(screen.queryByText('All')).not.toBeInTheDocument();
  });

  it('links to the app catalog until all apps are enabled', async () => {
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValue({ state: 'active', enabledApps: [] });
    renderTools();
    fireEvent.click(await screen.findByRole('button', { name: 'Add app' }));
    expect(global.platform.openTab).toHaveBeenCalledWith({
      url: 'https://app.1do.io',
    });
    expect(screen.getAllByTestId(/^runtime-tool-/u)).toHaveLength(3);
  });

  it('uses all eight slots for apps once all are enabled', async () => {
    jest.mocked(getRuntimeQuote).mockResolvedValue({
      state: 'permanent',
      enabledApps: ['dex', 'will', 'sessionpay', 'flashloan', 'nftmarket'],
    });
    renderTools();
    await screen.findByTestId('runtime-tool-dex');
    expect(screen.queryByTestId('runtime-add-app')).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^runtime-tool-/u)).toHaveLength(8);
  });

  it('drops the previous mode and apps when switching networks', async () => {
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValueOnce({ state: 'permanent', enabledApps: ['dex'] })
      .mockResolvedValueOnce({ state: 'ready' });
    const store = renderTools();
    await screen.findByTestId('runtime-quantum-mark');
    act(() => {
      store.dispatch({
        type: 'UPDATE_METAMASK_STATE',
        value: { selectedNetworkClientId: 'goerli' },
      });
    });
    expect(screen.queryByText('Post-quantum')).not.toBeInTheDocument();
    expect(screen.queryByTestId('runtime-tool-dex')).not.toBeInTheDocument();
    expect(await screen.findByText('Activate Runtime')).toBeInTheDocument();
  });

  it('keeps a partial upgrade distinct from permanent mode and allows retry after a failed check', async () => {
    jest
      .mocked(getRuntimeQuote)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ state: 'provisional' });
    renderTools();
    fireEvent.click(await screen.findByText('Try again'));
    expect(await screen.findByText('Resume upgrade')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('runtime-tools-message'));
    expect(mockNavigate).toHaveBeenCalledWith(
      `/multichain-smart-account/${address}`,
    );
    expect(screen.queryByText('Post-quantum')).not.toBeInTheDocument();
    expect(screen.queryByTestId('runtime-tool-pay')).not.toBeInTheDocument();
  });

  it.each([
    { transactions: [] },
    {
      transactions: [
        {
          id: 'partial',
          chainId,
          origin: 'metamask',
          status: 'confirmed',
          txParams: {
            from: address,
            to: address,
          },
        },
      ],
    },
  ])(
    'keeps the PQ entry with missing activity %#',
    async ({ transactions }) => {
      jest.mocked(getRuntimeQuote).mockResolvedValue({ state: 'active' });
      const store = renderTools(transactions);
      fireEvent.click(await screen.findByText('Upgrade to PQ'));
      expect(mockNavigate).toHaveBeenCalledWith(
        `/multichain-smart-account/${address}?setup=resume`,
      );
      expect(
        screen.queryByTestId('runtime-quantum-mark'),
      ).not.toBeInTheDocument();
      act(() => {
        store.dispatch({
          type: 'UPDATE_METAMASK_STATE',
          value: { selectedNetworkClientId: 'goerli' },
        });
      });
      await screen.findByTestId('runtime-tool-pay');
      expect(
        screen.queryByTestId('runtime-resume-deployment'),
      ).not.toBeInTheDocument();
    },
  );

  it('shows the shield only after verification and hides upgrade', async () => {
    jest.mocked(getRuntimeQuote).mockResolvedValue({ state: 'permanent' });
    renderTools();
    await screen.findByTestId('runtime-quantum-mark');
    expect(
      screen.queryByTestId('runtime-resume-deployment'),
    ).not.toBeInTheDocument();
  });
  it('does not use a third-party authorization as a Runtime setup request', async () => {
    jest.mocked(getRuntimeQuote).mockResolvedValue({ state: 'ready' });
    renderTools([
      {
        chainId,
        id: 'external',
        status: 'unapproved',
        origin: 'https://example.org',
        txParams: { from: address, authorizationList: [{ address }] },
      },
    ]);
    fireEvent.click(await screen.findByText('Activate Runtime'));
    expect(mockNavigate).toHaveBeenCalledWith(
      `/multichain-smart-account/${address}`,
    );
  });

  it('reopens a pending authorization for the current address', () => {
    renderTools([
      {
        chainId,
        id: 'request',
        origin: 'metamask',
        status: 'unapproved',
        txParams: { from: address, authorizationList: [{ address }] },
      },
    ]);
    fireEvent.click(screen.getByTestId('smart-account-header-button'));
    expect(mockNavigate).toHaveBeenCalledWith('/confirm-transaction/request');
    expect(getRuntimeQuote).not.toHaveBeenCalled();
  });
});
