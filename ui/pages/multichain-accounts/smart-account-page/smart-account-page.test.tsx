import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProvider } from '../../../../test/lib/render-helpers-navigate';
import mockState from '../../../../test/data/mock-state.json';
import configureStore from '../../../store/store';
import { getCurrentChainId } from '../../../../shared/lib/selectors/networks';
import {
  exportAsFile,
  ExportableContentType,
} from '../../../helpers/utils/export-utils';
import {
  getRuntimeQuote,
  bindPostQuantumAccountKey,
  createPostQuantumKey,
  listPostQuantumKeys,
  exportPostQuantumVault,
  importPostQuantumVault,
  postQuantumSummary,
  migratePostQuantumAccount,
} from '../../../store/actions';
import { SmartAccountPage } from './smart-account-page';

const mockNavigate = jest.fn();
let mockSearch = '';
const mockUseParams = jest.fn();

// Use an address from mock-state that has HD Key Tree keyring (EIP-7702 supported)
const MOCK_ADDRESS = '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc';
const PQ_KEY = {
  id: 'test-key',
  parameterSet: 'leanSPHINCS:160-v1' as const,
  profile: 'STANDARD' as const,
  purpose: 'account' as const,
  chainId: 705632405,
  publicKey: `0x${'12'.repeat(40)}`,
  requestCount: 0,
  createdAt: 1,
};

jest.mock('../../../store/actions', () => ({
  ...jest.requireActual('../../../store/actions'),

  bindPostQuantumAccountKey: jest.fn(),
  createPostQuantumKey: jest.fn(),
  listPostQuantumKeys: jest.fn(),
  exportPostQuantumVault: jest.fn(),
  importPostQuantumVault: jest.fn(),
  postQuantumSummary: jest.fn(),
  getRuntimeQuote: jest.fn(),
  migratePostQuantumAccount: jest.fn(),
}));

jest.mock('../../../../shared/lib/selectors/networks', () => ({
  ...jest.requireActual('../../../../shared/lib/selectors/networks'),
  getCurrentChainId: jest.fn(() => '0x1'),
}));

jest.mock('../../../helpers/utils/export-utils', () => ({
  ...jest.requireActual('../../../helpers/utils/export-utils'),
  exportAsFile: jest.fn(),
}));

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useLocation: () => ({
    ...jest.requireActual('react-router-dom').useLocation(),
    search: mockSearch,
  }),
  useNavigate: () => mockNavigate,
  useParams: () => mockUseParams(),
}));

// This page owns key preparation. The toggle has its own provider integration tests.
jest.mock(
  '../../../components/multichain-accounts/smart-contract-account-toggle-section',
  () => ({
    NetworkDelegations: () => null,
    SmartContractAccountToggleSection: ({
      onSetup,
    }: {
      onSetup: () => void;
    }) => (
      <button
        type="button"
        onClick={onSetup}
        data-testid="ordinary-runtime-toggle"
      >
        Setup
      </button>
    ),
  }),
);

describe('SmartAccountPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearch = '';
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValue({ state: 'active', step: 'implementation' });
    jest.mocked(getCurrentChainId).mockReturnValue('0x1');
    jest.mocked(postQuantumSummary).mockResolvedValue(null);
    mockUseParams.mockReturnValue({
      address: encodeURIComponent(MOCK_ADDRESS),
    });
    jest.mocked(createPostQuantumKey).mockResolvedValue(PQ_KEY);
    jest.mocked(bindPostQuantumAccountKey).mockResolvedValue({
      ...PQ_KEY,
      boundAddress: MOCK_ADDRESS,
    });
    jest.mocked(listPostQuantumKeys).mockResolvedValue([PQ_KEY]);
    jest
      .mocked(exportPostQuantumVault)
      .mockResolvedValue('{"encryptedVault":"ciphertext"}');
    jest.mocked(importPostQuantumVault).mockResolvedValue([PQ_KEY]);
  });

  function renderBackupPage() {
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(screen.getByTestId('runtime-management'));
    fireEvent.click(screen.getByText('Post-quantum key management'));
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
  }

  function chooseBackup(size = 20) {
    const file = new File(['encrypted backup'], 'backup.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(file, 'text', {
      value: async () => 'encrypted backup',
    });
    fireEvent.change(screen.getByTestId('import-post-quantum-backup'), {
      target: { files: [file] },
    });
  }

  it('downloads only encrypted backup data and clears the password', async () => {
    renderBackupPage();
    fireEvent.click(screen.getByTestId('export-post-quantum-backup'));
    await waitFor(() =>
      expect(exportAsFile).toHaveBeenCalledWith(
        '1do-hegota-pq-encrypted-backup.json',
        '{"encryptedVault":"ciphertext"}',
        ExportableContentType.JSON,
        { useFilePicker: false },
      ),
    );
    expect(exportPostQuantumVault).toHaveBeenCalledWith('test-password');
    await waitFor(() =>
      expect(screen.getByLabelText('Wallet password')).toHaveValue(''),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Encrypted backup download requested',
    );
  });

  it('restores encrypted keys and clears the password without selecting a key', async () => {
    renderBackupPage();
    chooseBackup();
    await screen.findByText(PQ_KEY.publicKey);
    expect(importPostQuantumVault).toHaveBeenCalledWith(
      'test-password',
      'encrypted backup',
    );
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
    expect(
      screen.queryByTestId('bind-post-quantum-account'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('import-post-quantum-backup')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    expect(screen.getByTestId('import-post-quantum-backup')).toBeEnabled();
  });

  it('reports download failure and clears the password', async () => {
    jest
      .mocked(exportPostQuantumVault)
      .mockRejectedValueOnce(new Error('wrong_password'));
    renderBackupPage();
    fireEvent.click(screen.getByTestId('export-post-quantum-backup'));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Could not export the backup',
      ),
    );
    expect(exportAsFile).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
  });

  it('reports restore failure and clears the password', async () => {
    jest
      .mocked(importPostQuantumVault)
      .mockRejectedValueOnce(new Error('invalid_backup'));
    renderBackupPage();
    chooseBackup();
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Could not restore the backup',
      ),
    );
    expect(
      screen.queryByTestId(`select-post-quantum-key-${PQ_KEY.id}`),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
  });

  it('rejects a backup larger than five megabytes before reading or importing it', async () => {
    renderBackupPage();
    chooseBackup(5_000_001);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'maximum file size is 5 MB',
      ),
    );
    expect(importPostQuantumVault).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
  });

  it('only reconnects the current address', async () => {
    jest.mocked(getCurrentChainId).mockReturnValue('0x2a0f1895');
    jest.mocked(postQuantumSummary).mockResolvedValue({
      address: MOCK_ADDRESS,
      ecdsaDisabled: true,
      balance: '0',
      sharing: false,
    });
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(screen.getByTestId('runtime-management'));
    fireEvent.click(screen.getByText('Post-quantum key management'));
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.click(screen.getByTestId('load-post-quantum-keys'));
    fireEvent.click(
      await screen.findByTestId('select-post-quantum-key-test-key'),
    );
    expect(screen.getByTestId('bind-post-quantum-account')).toBeDisabled();
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.click(screen.getByTestId('bind-post-quantum-account'));
    await waitFor(() =>
      expect(bindPostQuantumAccountKey).toHaveBeenCalledWith(
        'test-password',
        PQ_KEY.id,
        MOCK_ADDRESS,
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'On-chain public key verified',
      ),
    );
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
  });

  it('loads saved keys after revisiting the page', async () => {
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(screen.getByTestId('runtime-management'));
    fireEvent.click(screen.getByText('Post-quantum key management'));
    expect(
      screen.queryByTestId('bind-post-quantum-account'),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.click(screen.getByTestId('load-post-quantum-keys'));
    await waitFor(() =>
      expect(screen.getByLabelText('Wallet password')).toHaveValue(''),
    );
    expect(listPostQuantumKeys).toHaveBeenCalledWith('test-password');
    expect(
      screen.queryByTestId('bind-post-quantum-account'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Your recovery phrase cannot restore these keys/u),
    ).toBeInTheDocument();
  });

  it('reports a key-loading failure without displaying saved keys', async () => {
    jest
      .mocked(listPostQuantumKeys)
      .mockRejectedValueOnce(new Error('invalid_password'));
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(screen.getByTestId('runtime-management'));
    fireEvent.click(screen.getByText('Post-quantum key management'));
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'wrong-password' },
    });
    fireEvent.click(screen.getByTestId('load-post-quantum-keys'));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Could not load keys',
      ),
    );
    expect(
      screen.queryByTestId(`select-post-quantum-key-${PQ_KEY.id}`),
    ).not.toBeInTheDocument();
  });

  it('renders the page with correct title provided', () => {
    mockUseParams.mockReturnValue({
      address: encodeURIComponent(MOCK_ADDRESS),
    });

    const store = configureStore({
      metamask: {
        ...mockState.metamask,
      },
    });

    renderWithProvider(<SmartAccountPage />, store);

    expect(screen.getByText(/Smart account/u)).toBeInTheDocument();
    expect(
      screen.queryByTestId('create-post-quantum-key'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('load-post-quantum-keys'),
    ).not.toBeInTheDocument();
  });
  async function startSetup() {
    jest.mocked(getCurrentChainId).mockReturnValue('0x2a0f1895');
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(await screen.findByTestId('ordinary-runtime-toggle'));
    fireEvent.change(await screen.findByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    await waitFor(() =>
      expect(screen.getByTestId('runtime-next')).toBeEnabled(),
    );
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('runtime-key-create');
  }
  it('selects a saved key and checks the file before submitting a deployment', async () => {
    await startSetup();
    expect(screen.getByTestId('runtime-key-test-key')).toBeChecked();
    fireEvent.click(screen.getByTestId('runtime-next'));
    expect(await screen.findByTestId('pq-deploy')).toBeDisabled();
    expect(screen.queryByText(/0.002 ETH/u)).not.toBeInTheDocument();
    expect(createPostQuantumKey).not.toHaveBeenCalled();
    const file = new File(['wrong'], 'backup.json');
    Object.defineProperty(file, 'text', { value: async () => 'wrong' });
    fireEvent.change(screen.getByTestId('pq-check-backup'), {
      target: { files: [file] },
    });
    await waitFor(() => expect(screen.getByTestId('pq-deploy')).toBeEnabled());
    fireEvent.click(screen.getByTestId('pq-deploy'));
    await screen.findByText(/Choose the latest encrypted backup/u);
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });
  it('generates and exports once and waits for verification', async () => {
    jest.mocked(listPostQuantumKeys).mockResolvedValue([]);
    await startSetup();
    expect(screen.getByTestId('runtime-key-create')).toBeChecked();
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('pq-check-backup');
    expect(exportAsFile).toHaveBeenCalledTimes(1);
    expect(createPostQuantumKey).toHaveBeenCalledTimes(1);
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });
  function chooseVerifiedFile(id = 'pq-check-backup') {
    const backup = '{"encryptedVault":"ciphertext"}';
    const file = new File([backup], 'backup.json');
    Object.defineProperty(file, 'text', { value: async () => backup });
    fireEvent.change(screen.getByTestId(id), { target: { files: [file] } });
    return backup;
  }
  it('requires a verified backup and explicit consent to authorize the same address', async () => {
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValue({ state: 'active', step: 'authorize' });
    jest.mocked(migratePostQuantumAccount).mockResolvedValue({
      account: MOCK_ADDRESS,
      step: 'authorize',
      id: 'final',
    });
    await startSetup();
    fireEvent.click(screen.getByTestId('runtime-next'));
    const box = await screen.findByTestId('pq-migration-consent');
    expect(box).toBeDisabled();
    const backup = chooseVerifiedFile();
    expect(screen.getByTestId('pq-deploy')).toBeDisabled();
    fireEvent.click(box);
    chooseVerifiedFile();
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByTestId('pq-deploy'));
    await waitFor(() =>
      expect(migratePostQuantumAccount).toHaveBeenCalledWith(
        'test-password',
        PQ_KEY.id,
        MOCK_ADDRESS,
        backup,
        'authorize',
      ),
    );
  });
  it('stops when the deployment changes into the authorization step', async () => {
    await startSetup();
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('pq-check-backup');
    chooseVerifiedFile();
    await waitFor(() => expect(screen.getByTestId('pq-deploy')).toBeEnabled());
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValue({ state: 'active', step: 'authorize' });
    fireEvent.click(screen.getByTestId('pq-deploy'));
    expect(await screen.findByTestId('pq-migration-consent')).not.toBeChecked();
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });
  it('accepts an imported backup without generating another key', async () => {
    await startSetup();
    fireEvent.click(screen.getByTestId('runtime-key-import'));
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('runtime-import-file');
    const backup = chooseVerifiedFile('runtime-import-file');
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('pq-check-backup');
    expect(importPostQuantumVault).toHaveBeenCalledWith(
      'test-password',
      backup,
    );
    expect(createPostQuantumKey).not.toHaveBeenCalled();
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });
  it('handles back button click', () => {
    mockUseParams.mockReturnValue({
      address: encodeURIComponent(MOCK_ADDRESS),
    });

    const store = configureStore({
      metamask: {
        ...mockState.metamask,
      },
    });

    renderWithProvider(<SmartAccountPage />, store);

    const backButton = screen.getByTestId('smart-account-page-back-button');
    fireEvent.click(backButton);

    expect(mockNavigate).toHaveBeenCalledWith(-1);
  });

  it('redirects to previous route when account does not support EIP-7702 (e.g. hardware wallet)', () => {
    const ledgerAccountAddress = '0xc42edfcc21ed14dda456aa0756c153f7985d8813';
    mockUseParams.mockReturnValue({
      address: encodeURIComponent(ledgerAccountAddress),
    });

    const store = configureStore({
      metamask: {
        ...mockState.metamask,
      },
    });

    renderWithProvider(<SmartAccountPage />, store);

    expect(mockNavigate).toHaveBeenCalledWith(-1);
    expect(screen.queryByText(/Smart account/u)).not.toBeInTheDocument();
  });
});
