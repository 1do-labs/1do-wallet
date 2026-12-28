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
  bindPostQuantumAccountKey,
  createPostQuantumKey,
  listPostQuantumKeys,
  exportPostQuantumVault,
  importPostQuantumVault,
  verifyPassword,
  postQuantumSummary,
  migratePostQuantumAccount,
} from '../../../store/actions';
import { SmartAccountPage } from './smart-account-page';

const mockNavigate = jest.fn();
const mockUseParams = jest.fn();

// Use an address from mock-state that has HD Key Tree keyring (EIP-7702 supported)
const MOCK_ADDRESS = '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc';
const PQ_ADDRESS = '0x1111111111111111111111111111111111111111';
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
  verifyPassword: jest.fn(),
  postQuantumSummary: jest.fn(),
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
  useNavigate: () => mockNavigate,
  useParams: () => mockUseParams(),
}));

// This page owns key preparation. The toggle has its own provider integration tests.
jest.mock(
  '../../../components/multichain-accounts/smart-contract-account-toggle-section',
  () => ({
    SmartContractAccountToggleSection: () => (
      <div data-testid="ordinary-runtime-toggle" />
    ),
  }),
);

describe('SmartAccountPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getCurrentChainId).mockReturnValue('0x1');
    jest.mocked(postQuantumSummary).mockResolvedValue(null);
    mockUseParams.mockReturnValue({
      address: encodeURIComponent(MOCK_ADDRESS),
    });
    jest.mocked(createPostQuantumKey).mockResolvedValue(PQ_KEY);
    jest.mocked(bindPostQuantumAccountKey).mockResolvedValue({
      ...PQ_KEY,
      boundAddress: PQ_ADDRESS,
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

  it('requires consent, a backup file and password before requesting migration', async () => {
    jest.mocked(getCurrentChainId).mockReturnValue('0x2a0f1895');
    jest.mocked(migratePostQuantumAccount).mockResolvedValue({
      account: MOCK_ADDRESS,
      step: 'implementation',
    });
    renderBackupPage();
    fireEvent.click(screen.getByTestId('load-post-quantum-keys'));
    fireEvent.click(
      await screen.findByTestId(`select-post-quantum-key-${PQ_KEY.id}`),
    );
    const button = screen.getByTestId('migrate-post-quantum-account');
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.click(screen.getByTestId('pq-migrate-consent'));
    expect(button).toBeDisabled();
    const file = new File(['encrypted backup'], 'backup.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', {
      value: async () => 'encrypted backup',
    });
    fireEvent.change(screen.getByTestId('pq-migrate-backup'), {
      target: { files: [file] },
    });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() =>
      expect(migratePostQuantumAccount).toHaveBeenCalledWith(
        'test-password',
        PQ_KEY.id,
        MOCK_ADDRESS,
        'encrypted backup',
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Wallet password')).toHaveValue(''),
    );
  });

  it('hides ordinary delegation controls after permanent migration', async () => {
    jest.mocked(getCurrentChainId).mockReturnValue('0x2a0f1895');
    jest.mocked(postQuantumSummary).mockResolvedValue({
      address: MOCK_ADDRESS,
      balance: '0',
      ecdsaDisabled: true,
    });
    renderBackupPage();
    expect(
      await screen.findByTestId('pq-migration-authority-disabled'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('ordinary-runtime-toggle'),
    ).not.toBeInTheDocument();
  });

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
    await screen.findByTestId(`select-post-quantum-key-${PQ_KEY.id}`);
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

  it('creates an unbound account key and binds it to a deployed contract', async () => {
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.click(screen.getByTestId('create-post-quantum-key'));
    await waitFor(() =>
      expect(
        screen.getByTestId('bind-post-quantum-account'),
      ).toBeInTheDocument(),
    );
    expect(verifyPassword).toHaveBeenCalledWith('test-password');
    expect(createPostQuantumKey).toHaveBeenCalledWith(
      'test-password',
      'account',
    );
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.change(
      screen.getByLabelText('Deployed Hegota post-quantum contract address'),
      { target: { value: PQ_ADDRESS } },
    );
    fireEvent.click(screen.getByTestId('bind-post-quantum-account'));
    await waitFor(() =>
      expect(bindPostQuantumAccountKey).toHaveBeenCalledWith(
        'test-password',
        PQ_KEY.id,
        PQ_ADDRESS,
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
    expect(
      screen.queryByTestId('bind-post-quantum-account'),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.click(screen.getByTestId('load-post-quantum-keys'));
    fireEvent.click(
      await screen.findByTestId(`select-post-quantum-key-${PQ_KEY.id}`),
    );
    expect(listPostQuantumKeys).toHaveBeenCalledWith('test-password');
    expect(screen.getByTestId('bind-post-quantum-account')).toBeDisabled();
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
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
    expect(screen.getByTestId('create-post-quantum-key')).toBeInTheDocument();
    expect(
      screen.getByTestId('create-post-quantum-session-key'),
    ).toBeInTheDocument();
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
