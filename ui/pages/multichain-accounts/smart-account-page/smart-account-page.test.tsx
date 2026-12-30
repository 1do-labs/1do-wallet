import React from 'react';
import { act, screen, fireEvent, waitFor } from '@testing-library/react';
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
  verifyPostQuantumBackup,
  exportPostQuantumVault,
  importPostQuantumVault,
  postQuantumSummary,
  migratePostQuantumAccount,
} from '../../../store/actions';
import { backupCode, readBackup } from './backup-input';
import { SmartAccountPage } from './smart-account-page';

const BACKUP =
  '{"format":"1do-lean-sphincs-encrypted-backup","version":1,"encryptedVault":"ciphertext"}';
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
  chainId: 702633016,
  publicKey: `0x${'12'.repeat(40)}`,
  requestCount: 0,
  createdAt: 1,
};

jest.mock('../../../store/actions', () => ({
  ...jest.requireActual('../../../store/actions'),

  bindPostQuantumAccountKey: jest.fn(),
  createPostQuantumKey: jest.fn(),
  listPostQuantumKeys: jest.fn(),
  verifyPostQuantumBackup: jest.fn(),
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
      .mockResolvedValue({ state: 'active', step: 'authorize' });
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
    jest.mocked(exportPostQuantumVault).mockResolvedValue(BACKUP);
    jest.mocked(importPostQuantumVault).mockResolvedValue([PQ_KEY]);
  });

  function renderBackupPage(view = 'backup') {
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(screen.getByTestId('runtime-management'));
    fireEvent.click(screen.getByTestId(`runtime-open-${view}`));
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
  }

  function chooseBackup(size = 20) {
    const file = new File([BACKUP], 'backup.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(file, 'text', {
      value: async () => BACKUP,
    });
    fireEvent.change(screen.getByTestId('import-post-quantum-backup'), {
      target: { files: [file] },
    });
    if (size <= 5_000_000) {
      fireEvent.click(screen.getByTestId('restore-post-quantum-backup'));
    }
  }

  it('opens one action at a time and clears the password on back', () => {
    jest.mocked(getCurrentChainId).mockReturnValue('0x29e15438');
    renderBackupPage();
    expect(
      screen.queryByTestId('import-post-quantum-backup'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('smart-account-page-back-button'));
    expect(screen.queryByLabelText('Wallet password')).not.toBeInTheDocument();
    expect(
      screen.getByText(/Your recovery phrase cannot restore these keys/u),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Create Session Pay key/u),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('runtime-open-restore'));
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
    expect(screen.getByTestId('restore-post-quantum-backup')).toBeDisabled();
    expect(postQuantumSummary).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId('export-post-quantum-backup'),
    ).not.toBeInTheDocument();
  });

  it('shows saved session keys without a manual grant or reconnect action', async () => {
    jest
      .mocked(listPostQuantumKeys)
      .mockResolvedValueOnce([{ ...PQ_KEY, purpose: 'session' }]);
    renderBackupPage('keys');
    fireEvent.click(screen.getByTestId('load-post-quantum-keys'));
    expect(await screen.findByText('Session Pay key')).toBeInTheDocument();
    expect(
      screen.queryByTestId('create-post-quantum-session-key'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('select-post-quantum-key-test-key'),
    ).not.toBeInTheDocument();
    expect(createPostQuantumKey).not.toHaveBeenCalled();
  });

  it('validates a saved backup without restoring or replacing keys', async () => {
    jest.mocked(getCurrentChainId).mockReturnValue('0x29e15438');
    jest.mocked(postQuantumSummary).mockResolvedValue({
      address: MOCK_ADDRESS,
      ecdsaDisabled: true,
      sharing: false,
      balance: '0',
    });
    renderBackupPage();
    fireEvent.click(await screen.findByTestId('pq-verify-mode'));
    expect(screen.getByTestId('export-post-quantum-backup')).toBeDisabled();
    const file = new File([BACKUP], 'current.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', { value: async () => BACKUP });
    fireEvent.change(screen.getByTestId('pq-check-current'), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByTestId('export-post-quantum-backup'));
    await waitFor(() =>
      expect(verifyPostQuantumBackup).toHaveBeenCalledWith(
        MOCK_ADDRESS,
        'test-password',
        BACKUP,
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Backup verified');
    expect(importPostQuantumVault).not.toHaveBeenCalled();
    expect(exportPostQuantumVault).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
  });

  it('downloads only encrypted backup data and clears the password', async () => {
    renderBackupPage();
    fireEvent.click(screen.getByTestId('export-post-quantum-backup'));
    await waitFor(() =>
      expect(exportAsFile).toHaveBeenCalledWith(
        '1do-hegota-pq-encrypted-backup.json',
        BACKUP,
        ExportableContentType.JSON,
        { useFilePicker: false },
      ),
    );
    expect(exportPostQuantumVault).toHaveBeenCalledWith('test-password');
    await waitFor(() =>
      expect(screen.getByLabelText('Wallet password')).toHaveValue(''),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Backup downloaded');
  });

  it('restores encrypted keys and clears the password without selecting a key', async () => {
    renderBackupPage('restore');
    chooseBackup();
    await screen.findByText(PQ_KEY.publicKey);
    expect(importPostQuantumVault).toHaveBeenCalledWith(
      'test-password',
      BACKUP,
    );
    expect(screen.queryByLabelText('Wallet password')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('bind-post-quantum-account'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('import-post-quantum-backup'),
    ).not.toBeInTheDocument();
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
    renderBackupPage('restore');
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
    renderBackupPage('restore');
    chooseBackup(5_000_001);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'no larger than 5 MB',
      ),
    );
    expect(importPostQuantumVault).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
  });

  it('only reconnects the current address', async () => {
    jest.mocked(getCurrentChainId).mockReturnValue('0x29e15438');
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
    fireEvent.click(screen.getByTestId('runtime-open-keys'));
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
    expect(screen.queryByLabelText('Wallet password')).not.toBeInTheDocument();
  });

  it('loads saved keys after revisiting the page', async () => {
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(screen.getByTestId('runtime-management'));
    fireEvent.click(screen.getByTestId('runtime-open-keys'));
    expect(
      screen.queryByTestId('bind-post-quantum-account'),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    fireEvent.click(screen.getByTestId('load-post-quantum-keys'));
    await screen.findByText(PQ_KEY.publicKey);
    expect(screen.queryByLabelText('Wallet password')).not.toBeInTheDocument();
    expect(listPostQuantumKeys).toHaveBeenCalledWith('test-password');
    expect(
      screen.queryByTestId('bind-post-quantum-account'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('create-post-quantum-session-key'),
    ).not.toBeInTheDocument();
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
    fireEvent.click(screen.getByTestId('runtime-open-keys'));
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
  function renderMigration(status: string, details = {}, keyId = 'test-key') {
    jest.mocked(getCurrentChainId).mockReturnValue('0x29e15438');
    mockSearch = `?setup=migrate&deployment=migration&keyId=${keyId}`;
    const transaction = {
      id: 'migration',
      chainId: '0x29e15438',
      txParams: { from: MOCK_ADDRESS },
      status,
      ...details,
    };
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({
        metamask: { ...mockState.metamask, transactions: [transaction] },
      }),
    );
  }

  it('allows a plain EOA to review the same-address upgrade directly', async () => {
    mockSearch = '?setup=resume';
    jest.mocked(getCurrentChainId).mockReturnValue('0x29e15438');
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValue({ state: 'ready', step: 'authorize' });
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: { ...mockState.metamask, transactions: [] } }),
    );
    fireEvent.change(await screen.findByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    await waitFor(() =>
      expect(screen.getByTestId('runtime-next')).toBeEnabled(),
    );
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('runtime-key-test-key');
    fireEvent.click(screen.getByTestId('runtime-next'));
    expect(await screen.findByTestId('pq-migration-consent')).not.toBeChecked();
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });
  it('shows a submission fee failure instead of reporting a pending upgrade', () => {
    renderMigration('failed', {
      error: { message: 'transaction underpriced' },
    });
    expect(screen.getByText(/network rejected the fee/u)).toBeVisible();
    expect(screen.queryByText(/Waiting for/u)).not.toBeInTheDocument();
  });

  it('shows an upgrade hash only after submission', () => {
    renderMigration('submitted', { hash: `0x${'ab'.repeat(32)}` });
    expect(screen.getByText(/Transaction submitted/u)).toBeVisible();
    expect(screen.getByText(/Copy transaction ID/u)).toBeVisible();
  });

  it('refreshes live Runtime status without another password after confirmation', () => {
    renderMigration('confirmed', { txReceipt: { status: '0x1' } });
    expect(screen.getByTestId('ordinary-runtime-toggle')).toBeVisible();
    expect(mockNavigate).toHaveBeenCalledWith(
      `/multichain-smart-account/${MOCK_ADDRESS}`,
      { replace: true },
    );
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });

  it('does not advance after a failed on-chain receipt', () => {
    renderMigration('confirmed', { txReceipt: { status: '0x0' } });
    expect(screen.getByText(/transaction reverted/u)).toBeVisible();
    expect(screen.queryByTestId('runtime-next')).not.toBeInTheDocument();
  });

  it('can reopen the existing unapproved transaction without creating a second request', () => {
    renderMigration('unapproved');
    fireEvent.click(screen.getByText('Review transaction'));
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.stringContaining('/migration'),
    );
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });

  async function startSetup() {
    jest.mocked(getCurrentChainId).mockReturnValue('0x29e15438');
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
    Object.defineProperty(file, 'text', {
      value: async () => BACKUP.replace('ciphertext', 'different'),
    });
    fireEvent.change(screen.getByTestId('pq-check-backup'), {
      target: { files: [file] },
    });
    fireEvent.click(await screen.findByTestId('pq-migration-consent'));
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
    expect(screen.queryByLabelText('Wallet password')).not.toBeInTheDocument();
    expect(exportAsFile).toHaveBeenCalledTimes(1);
    expect(createPostQuantumKey).toHaveBeenCalledTimes(1);
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });
  function chooseVerifiedFile(id = 'pq-check-backup') {
    const backup = BACKUP;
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
  it('uses one unlock for key creation, export and upgrade review', async () => {
    jest.mocked(listPostQuantumKeys).mockResolvedValue([]);
    jest.mocked(migratePostQuantumAccount).mockResolvedValue({
      account: MOCK_ADDRESS,
      step: 'authorize',
      id: 'review',
    });
    await startSetup();
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('pq-check-backup');
    const backup = chooseVerifiedFile();
    fireEvent.click(await screen.findByTestId('pq-migration-consent'));
    await waitFor(() => expect(screen.getByTestId('pq-deploy')).toBeEnabled());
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

  it('requires a new unlock when the short setup window expires', async () => {
    jest.useFakeTimers();
    try {
      await startSetup();
      fireEvent.click(screen.getByTestId('runtime-next'));
      await screen.findByTestId('pq-check-backup');
      chooseVerifiedFile();
      act(() => {
        jest.advanceTimersByTime(90001);
      });
      expect(screen.getByLabelText('Wallet password')).toHaveValue('');
      expect(screen.getByTestId('pq-deploy')).toBeDisabled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops when the account state changes before confirmation', async () => {
    await startSetup();
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByTestId('pq-check-backup');
    chooseVerifiedFile();
    fireEvent.click(await screen.findByTestId('pq-migration-consent'));
    await waitFor(() => expect(screen.getByTestId('pq-deploy')).toBeEnabled());
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValue({ state: 'provisional', step: 'authorize' });
    fireEvent.click(screen.getByTestId('pq-deploy'));
    await waitFor(() =>
      expect(screen.getByTestId('pq-migration-consent')).not.toBeChecked(),
    );
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });
  async function directImport() {
    jest.mocked(getCurrentChainId).mockReturnValue('0x29e15438');
    renderWithProvider(
      <SmartAccountPage />,
      configureStore({ metamask: mockState.metamask }),
    );
    fireEvent.click(await screen.findByTestId('ordinary-runtime-toggle'));
    fireEvent.click(await screen.findByTestId('runtime-direct-import'));
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'test-password' },
    });
    await screen.findByTestId('runtime-import-file');
  }

  it('opens upgrade review for a fresh imported key without reselecting the file', async () => {
    jest.mocked(migratePostQuantumAccount).mockResolvedValue({
      account: MOCK_ADDRESS,
      id: 'review',
      step: 'authorize',
    });
    await startSetup();
    fireEvent.click(screen.getByTestId('runtime-key-import'));
    fireEvent.click(screen.getByTestId('runtime-next'));
    const backup = chooseVerifiedFile('runtime-import-file');
    fireEvent.click(screen.getByTestId('runtime-next'));
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('pq-migration-consent'));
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
    expect(importPostQuantumVault).toHaveBeenCalledWith(
      'test-password',
      backup,
    );
    expect(createPostQuantumKey).not.toHaveBeenCalled();
    expect(exportAsFile).not.toHaveBeenCalled();
    expect(screen.queryByTestId('pq-check-backup')).not.toBeInTheDocument();
  });

  it('accepts a pasted code on the first screen but waits for authorization consent', async () => {
    jest
      .mocked(getRuntimeQuote)
      .mockResolvedValue({ state: 'active', step: 'authorize' });
    await directImport();
    fireEvent.click(screen.getByText('Paste a backup instead'));
    fireEvent.change(screen.getByLabelText('Encrypted backup code or JSON'), {
      target: { value: backupCode(BACKUP) },
    });
    await waitFor(() =>
      expect(screen.getByTestId('runtime-next')).toBeEnabled(),
    );
    fireEvent.click(screen.getByTestId('runtime-next'));
    const consent = await screen.findByTestId('pq-migration-consent');
    expect(importPostQuantumVault).toHaveBeenCalledWith(
      'test-password',
      BACKUP,
    );
    expect(listPostQuantumKeys).not.toHaveBeenCalled();
    expect(screen.queryByTestId('pq-check-backup')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Wallet password')).not.toBeInTheDocument();
    expect(screen.getByTestId('pq-deploy')).toBeDisabled();
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
    fireEvent.click(consent);
    expect(screen.getByTestId('pq-deploy')).toBeEnabled();
  });

  it('keeps the imported backup while the user picks between two keys', async () => {
    jest
      .mocked(importPostQuantumVault)
      .mockResolvedValueOnce([
        PQ_KEY,
        { ...PQ_KEY, id: 'another', publicKey: `0x${'34'.repeat(40)}` },
      ]);
    await directImport();
    chooseVerifiedFile('runtime-import-file');
    await waitFor(() =>
      expect(screen.getByTestId('runtime-next')).toBeEnabled(),
    );
    fireEvent.click(screen.getByTestId('runtime-next'));
    fireEvent.click(await screen.findByTestId('runtime-key-another'));
    fireEvent.click(screen.getByTestId('runtime-next'));
    fireEvent.click(await screen.findByTestId('pq-migration-consent'));
    await waitFor(() => expect(screen.getByTestId('pq-deploy')).toBeEnabled());
    expect(screen.queryByTestId('pq-check-backup')).not.toBeInTheDocument();
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });

  it.each([
    ['post_quantum_backup_stale', 'older signing count'],
    ['post_quantum_backup_conflict', 'missing local keys'],
    ['Incorrect password', 'Could not unlock'],
  ])(
    'explains %s without submitting a transaction',
    async (reason, message) => {
      jest
        .mocked(importPostQuantumVault)
        .mockRejectedValueOnce(new Error(reason));
      renderBackupPage('restore');
      chooseBackup();
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent(message),
      );
      expect(migratePostQuantumAccount).not.toHaveBeenCalled();
    },
  );

  it('allows pasting formatted JSON and rejects bare keys and damaged codes', async () => {
    expect(await readBackup(JSON.stringify(JSON.parse(BACKUP), null, 2))).toBe(
      BACKUP,
    );
    await expect(readBackup(`0x${'12'.repeat(32)}`)).rejects.toThrow(
      'invalid_post_quantum_backup',
    );
    await expect(readBackup(`${backupCode(BACKUP)}?`)).rejects.toThrow(
      'invalid_post_quantum_backup',
    );
  });
  it('blocks deployment when the key-specific quote reports insufficient funds', async () => {
    jest
      .mocked(getRuntimeQuote)
      .mockImplementation(async (_account, _chain, key) => ({
        state: 'active' as const,
        step: 'authorize' as const,
        insufficient: Boolean(key),
      }));
    await directImport();
    chooseVerifiedFile('runtime-import-file');
    await waitFor(() =>
      expect(screen.getByTestId('runtime-next')).toBeEnabled(),
    );
    fireEvent.click(screen.getByTestId('runtime-next'));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(/gas/iu),
    );
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
  });

  it('can retry import with the original file after correcting a password', async () => {
    jest
      .mocked(importPostQuantumVault)
      .mockRejectedValueOnce(new Error('Incorrect password'));
    jest.mocked(migratePostQuantumAccount).mockResolvedValue({
      account: MOCK_ADDRESS,
      id: 'review',
      step: 'authorize',
    });
    await directImport();
    chooseVerifiedFile('runtime-import-file');
    await waitFor(() =>
      expect(screen.getByTestId('runtime-next')).toBeEnabled(),
    );
    fireEvent.click(screen.getByTestId('runtime-next'));
    await screen.findByText(/Could not unlock/u);
    expect(screen.getByLabelText('Wallet password')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Wallet password'), {
      target: { value: 'corrected-password' },
    });
    fireEvent.click(screen.getByTestId('runtime-next'));
    expect(migratePostQuantumAccount).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('pq-migration-consent'));
    fireEvent.click(screen.getByTestId('pq-deploy'));
    await waitFor(() =>
      expect(migratePostQuantumAccount).toHaveBeenCalledWith(
        'corrected-password',
        PQ_KEY.id,
        MOCK_ADDRESS,
        BACKUP,
        'authorize',
      ),
    );
    expect(migratePostQuantumAccount).toHaveBeenCalledTimes(1);
  });

  it('copies only an encrypted backup code on explicit request and clears the password', async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    try {
      renderBackupPage();
      expect(writeText).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('Copy encrypted backup code'));
      await screen.findByText(/Encrypted code copied/u);
      expect(writeText).toHaveBeenCalledWith(backupCode(BACKUP));
      expect(screen.getByLabelText('Wallet password')).toHaveValue('');
      expect(exportAsFile).not.toHaveBeenCalled();
    } finally {
      if (previous) {
        Object.defineProperty(navigator, 'clipboard', previous);
      } else {
        Reflect.deleteProperty(navigator, 'clipboard');
      }
    }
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
