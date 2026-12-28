import React, { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { KeyringTypes } from '@metamask/keyring-controller';
import {
  Button,
  ButtonSize,
  ButtonVariant,
  Box,
  BoxFlexDirection,
  ButtonIcon,
  ButtonIconSize,
  IconName,
  Text,
  TextVariant as DesignTextVariant,
} from '@metamask/design-system-react';
import { getCurrentChainId } from '../../../../shared/lib/selectors/networks';
import {
  TextField,
  TextFieldSize,
  TextFieldType,
} from '../../../components/component-library';
import {
  Content,
  Header,
  Page,
} from '../../../components/multichain/pages/page';
import { TextVariant } from '../../../helpers/constants/design-system';
import {
  exportAsFile,
  ExportableContentType,
} from '../../../helpers/utils/export-utils';
import { useI18nContext } from '../../../hooks/useI18nContext';
import { SmartContractAccountToggleSection } from '../../../components/multichain-accounts/smart-contract-account-toggle-section';
import { accountPlan } from '../../../../shared/lib/onedo-runtime/pq-onboarding';
import { useConfirmationNavigation } from '../../confirmations/hooks/useConfirmationNavigation';
import { PREVIOUS_ROUTE } from '../../../helpers/constants/routes';
import { KEYRING_TYPES_SUPPORTING_7702 } from '../../../../shared/constants/keyring';
import { getInternalAccountByAddress } from '../../../selectors';
import {
  HEGOTA_CHAIN_ID,
  STANDARD_SIGNING_REQUEST_LIMIT,
  type PostQuantumKeyMetadata,
} from '../../../../shared/lib/onedo-runtime/post-quantum';
import {
  enrollPostQuantumAccount,
  migratePostQuantumAccount,
  postQuantumSummary,
  clearPostQuantumSelection,
  bindPostQuantumAccountKey,
  createPostQuantumKey,
  listPostQuantumKeys,
  exportPostQuantumVault,
  importPostQuantumVault,
  verifyPassword,
} from '../../../store/actions';

export const SmartAccountPage = () => {
  const t = useI18nContext();
  const [pqPassword, setPqPassword] = React.useState('');
  const [pqStatus, setPqStatus] = React.useState('');
  const [pqPublicKey, setPqPublicKey] = React.useState('');
  const [pqBusy, setPqBusy] = React.useState(false);
  const [pqKeyId, setPqKeyId] = React.useState('');
  const [pqContractAddress, setPqContractAddress] = React.useState('');
  const [pqKeys, setPqKeys] = React.useState<PostQuantumKeyMetadata[]>([]);
  const [migrationConsent, setMigrationConsent] = React.useState(false);
  const [backupFile, setBackupFile] = React.useState<File>();
  const [pendingId, setPendingId] = React.useState<string>();
  const { confirmations, navigateToId } = useConfirmationNavigation();
  useEffect(() => {
    if (pendingId && confirmations.some((item) => item.id === pendingId)) {
      navigateToId(pendingId);
    }
  }, [pendingId, confirmations, navigateToId]);
  const navigate = useNavigate();
  const { address } = useParams<{ address: string }>();

  const decodedAddress = address ? decodeURIComponent(address) : null;
  const chainIdHex = useSelector(getCurrentChainId);
  const selectedKey = pqKeys.find((key) => key.id === pqKeyId);
  const onHegota = Number(chainIdHex) === HEGOTA_CHAIN_ID;
  const [authority, setAuthority] = React.useState<
    'checking' | 'ordinary' | 'permanent'
  >('checking');
  useEffect(() => {
    let stopped = false;
    setAuthority('checking');
    if (!onHegota || !decodedAddress) {
      setAuthority('ordinary');
      return undefined;
    }
    postQuantumSummary(decodedAddress)
      .then((summary) => {
        if (!stopped) {
          setAuthority(summary?.ecdsaDisabled ? 'permanent' : 'ordinary');
        }
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [onHegota, decodedAddress]);
  const predicted =
    onHegota && selectedKey?.purpose === 'account' && !selectedKey.boundAddress
      ? accountPlan(selectedKey.publicKey as `0x${string}`).account
      : null;
  const account = useSelector((state) =>
    decodedAddress ? getInternalAccountByAddress(state, decodedAddress) : null,
  );
  const keyringType = account?.metadata?.keyring?.type;
  const isEip7702SupportedKeyring =
    keyringType &&
    KEYRING_TYPES_SUPPORTING_7702.includes(keyringType as KeyringTypes);

  useEffect(() => {
    // This is added to prevent users from accessing the smart account page
    // by directly accessing the URL if the account does not support EIP-7702.
    if (decodedAddress && !isEip7702SupportedKeyring) {
      navigate(PREVIOUS_ROUTE);
    }
  }, [decodedAddress, isEip7702SupportedKeyring, navigate]);

  if (!decodedAddress) {
    return null;
  }

  if (!isEip7702SupportedKeyring) {
    return null;
  }

  return (
    <Page>
      <Header
        textProps={{
          variant: TextVariant.headingSm,
        }}
        startAccessory={
          <ButtonIcon
            size={ButtonIconSize.Md}
            ariaLabel={t('back')}
            iconName={IconName.ArrowLeft}
            onClick={() => navigate(PREVIOUS_ROUTE)}
            data-testid="smart-account-page-back-button"
          />
        }
      >
        {t('smartAccount')}
      </Header>
      <Content>
        <Box flexDirection={BoxFlexDirection.Column}>
          {(!onHegota || authority === 'ordinary') && (
            <SmartContractAccountToggleSection address={decodedAddress} />
          )}
          {onHegota && authority === 'permanent' && (
            <Text data-testid="pq-migration-authority-disabled">
              {t('pqOldKeyDisabled')}
            </Text>
          )}
          <Box
            className="mt-6 rounded-lg border border-muted p-4"
            aria-label={t('postQuantumWalletTitle')}
          >
            <Text variant={DesignTextVariant.HeadingSm}>
              {t('postQuantumWalletTitle')}
            </Text>
            <Text>{t('postQuantumWalletDescription')}</Text>
            <Text>{t('postQuantumWalletBackupWarning')}</Text>
            {onHegota && (
              <Box className="mt-3 gap-2 rounded-lg bg-background-alternative p-3">
                <Text variant={DesignTextVariant.HeadingSm}>
                  {t('pqSetupSteps')}
                </Text>
                <Text>{t('pqSharing')}</Text>
                <Button
                  variant={ButtonVariant.Secondary}
                  disabled={pqBusy}
                  onClick={async () => {
                    try {
                      await clearPostQuantumSelection(decodedAddress);
                      setPqStatus(t('pqSharingOff'));
                    } catch {
                      setPqStatus(t('postQuantumWalletBindError'));
                    }
                  }}
                >
                  {t('pqDisconnect')}
                </Button>
              </Box>
            )}
            <TextField
              inputProps={{ 'aria-label': t('postQuantumWalletPassword') }}
              type={TextFieldType.Password}
              size={TextFieldSize.Lg}
              value={pqPassword}
              onChange={(event) => setPqPassword(event.target.value)}
              autoComplete={false}
            />
            <Button
              variant={ButtonVariant.Secondary}
              disabled={!pqPassword || pqBusy}
              data-testid="export-post-quantum-backup"
              onClick={async () => {
                setPqBusy(true);
                setPqStatus('');
                try {
                  const backup = await exportPostQuantumVault(pqPassword);
                  await exportAsFile(
                    '1do-hegota-pq-encrypted-backup.json',
                    backup,
                    ExportableContentType.JSON,
                    // Key validation can outlast the file picker's user activation.
                    { useFilePicker: false },
                  );
                  setPqStatus(t('postQuantumWalletBackupExported'));
                } catch {
                  setPqStatus(t('postQuantumWalletBackupExportError'));
                } finally {
                  setPqPassword('');
                  setPqBusy(false);
                }
              }}
            >
              {t('postQuantumWalletExportBackup')}
            </Button>
            <label>
              <Text>{t('postQuantumWalletImportBackup')}</Text>
              <input
                type="file"
                accept=".json,application/json"
                aria-label={t('postQuantumWalletImportBackup')}
                disabled={!pqPassword || pqBusy}
                data-testid="import-post-quantum-backup"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) {
                    return;
                  }
                  setPqBusy(true);
                  setPqStatus('');
                  try {
                    if (file.size > 5_000_000) {
                      throw new Error('post_quantum_backup_too_large');
                    }
                    const keys = await importPostQuantumVault(
                      pqPassword,
                      await file.text(),
                    );
                    setPqKeys(keys);
                    setPqKeyId('');
                    setPqPublicKey('');
                    setPqContractAddress('');
                    setPqStatus(t('postQuantumWalletBackupImported'));
                  } catch {
                    setPqStatus(t('postQuantumWalletBackupImportError'));
                  } finally {
                    setPqPassword('');
                    setPqBusy(false);
                  }
                }}
              />
            </label>
            <Button
              variant={ButtonVariant.Primary}
              size={ButtonSize.Md}
              disabled={!pqPassword || pqBusy}
              onClick={async () => {
                setPqBusy(true);
                setPqStatus('');
                try {
                  await verifyPassword(pqPassword);
                  const key = await createPostQuantumKey(pqPassword, 'account');
                  setBackupFile(undefined);
                  setPqKeyId(key.id);
                  setPqPublicKey(key.publicKey);
                  setPqContractAddress('');
                  setPqKeys((keys) => [...keys, key]);
                  setPqPassword('');
                  setPqStatus(t('postQuantumWalletCreated'));
                } catch {
                  setPqStatus(t('postQuantumWalletCreateError'));
                } finally {
                  setPqBusy(false);
                }
              }}
              data-testid="create-post-quantum-key"
            >
              {t('postQuantumWalletCreateKey')}
            </Button>
            <Button
              variant={ButtonVariant.Secondary}
              disabled={!pqPassword || pqBusy}
              onClick={async () => {
                setPqBusy(true);
                setPqStatus('');
                try {
                  const keys = await listPostQuantumKeys(pqPassword);
                  setPqKeys(keys);
                  setPqPassword('');
                } catch {
                  setPqStatus(t('postQuantumWalletLoadError'));
                } finally {
                  setPqBusy(false);
                }
              }}
              data-testid="load-post-quantum-keys"
            >
              {t('postQuantumWalletLoadKeys')}
            </Button>
            {pqKeys.map((key) => (
              <Box key={key.id} className="break-all">
                <Text>
                  {t(
                    key.purpose === 'account'
                      ? 'postQuantumWalletAccountKey'
                      : 'postQuantumWalletSessionKey',
                  )}
                  {' · '}
                  {key.parameterSet} · {key.profile} · {key.requestCount} /{' '}
                  {STANDARD_SIGNING_REQUEST_LIMIT}
                </Text>
                <Text>{key.publicKey}</Text>
                {key.boundAddress && <Text>{key.boundAddress}</Text>}
                {key.purpose === 'account' && (
                  <Button
                    variant={ButtonVariant.Secondary}
                    disabled={pqBusy}
                    onClick={() => {
                      setBackupFile(undefined);
                      setPqKeyId(key.id);
                      setPqPublicKey(key.publicKey);
                      setPqContractAddress(key.boundAddress ?? '');
                    }}
                    data-testid={`select-post-quantum-key-${key.id}`}
                  >
                    {t('postQuantumWalletSelectKey')}
                  </Button>
                )}
              </Box>
            ))}
            {onHegota &&
              selectedKey?.purpose === 'account' &&
              (!selectedKey.boundAddress ||
                selectedKey.boundAddress.toLowerCase() ===
                  decodedAddress.toLowerCase()) && (
                <Box
                  className="mt-3 gap-3 rounded-lg border border-warning p-3"
                  data-testid="post-quantum-migration-panel"
                >
                  <Text variant={DesignTextVariant.HeadingSm}>
                    {t('pqMigrateTitle')}
                  </Text>
                  <Text className="break-all">{decodedAddress}</Text>
                  <Text>{t('pqMigrateWarning')}</Text>
                  <label>
                    <input
                      type="checkbox"
                      checked={migrationConsent}
                      onChange={(event) =>
                        setMigrationConsent(event.target.checked)
                      }
                      data-testid="pq-migrate-consent"
                    />
                    {t('pqMigrateConsent')}
                  </label>
                  <input
                    type="file"
                    accept=".json,application/json"
                    aria-label={t('pqCheckBackup')}
                    data-testid="pq-migrate-backup"
                    disabled={pqBusy}
                    onChange={(event) => setBackupFile(event.target.files?.[0])}
                  />
                  <Button
                    variant={ButtonVariant.Primary}
                    disabled={
                      !migrationConsent || !backupFile || !pqPassword || pqBusy
                    }
                    data-testid="migrate-post-quantum-account"
                    onClick={async () => {
                      if (!backupFile) {
                        return;
                      }
                      setPqBusy(true);
                      try {
                        if (backupFile.size > 5000000) {
                          throw new Error('invalid_backup');
                        }
                        const result = await migratePostQuantumAccount(
                          pqPassword,
                          selectedKey.id,
                          decodedAddress,
                          (await backupFile.text()).trim(),
                        );
                        if (result.id) {
                          setPendingId(result.id);
                        }
                        if (result.step === 'authorize') {
                          setBackupFile(undefined);
                        }
                        setPqStatus(
                          t(
                            result.step === 'complete'
                              ? 'pqMigrateComplete'
                              : 'pqMigrateNext',
                          ),
                        );
                      } catch (error) {
                        const message =
                          error instanceof Error ? error.message : '';
                        setPqStatus(
                          t(
                            message.includes('ordinary_7702_required')
                              ? 'pqMigrateRequires7702'
                              : 'pqMigrateError',
                          ),
                        );
                      } finally {
                        setPqPassword('');
                        setPqBusy(false);
                      }
                    }}
                  >
                    {t('pqMigrateButton')}
                  </Button>
                </Box>
              )}
            {predicted && selectedKey && (
              <Box className="mt-3 gap-3 rounded-lg border border-muted p-3">
                <Text variant={DesignTextVariant.HeadingSm}>
                  {t('pqDeployTitle')}
                </Text>
                <Text className="break-all">{predicted}</Text>
                <Text>{t('pqDeployInstructions')}</Text>
                <Text className="break-all">
                  {t('pqGasPayer')} {decodedAddress}
                </Text>
                <input
                  className="w-full"
                  type="file"
                  accept=".json,application/json"
                  aria-label={t('pqCheckBackup')}
                  data-testid="pq-check-backup"
                  disabled={pqBusy}
                  onChange={(event) => setBackupFile(event.target.files?.[0])}
                />
                <Button
                  data-testid="pq-deploy"
                  disabled={
                    !pqPassword ||
                    !backupFile ||
                    pqBusy ||
                    selectedKey.requestCount !== 0
                  }
                  onClick={async () => {
                    if (!backupFile) {
                      return;
                    }
                    setPqBusy(true);
                    setPqStatus(t('pqChecking'));
                    try {
                      if (backupFile.size > 5000000) {
                        throw new Error('invalid_backup');
                      }
                      const result = await enrollPostQuantumAccount(
                        pqPassword,
                        selectedKey.id,
                        decodedAddress,
                        (await backupFile.text()).trim(),
                      );
                      if (result.id) {
                        setPendingId(result.id);
                        setPqStatus(t('pqDeployPending'));
                      } else {
                        setPqKeys(await listPostQuantumKeys(pqPassword));
                        setPqContractAddress(result.account);
                        setPqStatus(t('postQuantumWalletBound'));
                      }
                    } catch {
                      setPqStatus(t('pqDeployError'));
                    } finally {
                      setPqBusy(false);
                      setPqPassword('');
                    }
                  }}
                >
                  {t('pqDeploy')}
                </Button>
              </Box>
            )}
            {pqKeyId && (
              <>
                <TextField
                  inputProps={{
                    'aria-label': t('postQuantumWalletContractAddress'),
                  }}
                  value={pqContractAddress}
                  onChange={(event) => setPqContractAddress(event.target.value)}
                  autoComplete={false}
                />
                <Button
                  variant={ButtonVariant.Secondary}
                  disabled={
                    !pqPassword ||
                    pqBusy ||
                    !/^0x[0-9a-f]{40}$/iu.test(pqContractAddress)
                  }
                  onClick={async () => {
                    setPqBusy(true);
                    try {
                      const boundKey = await bindPostQuantumAccountKey(
                        pqPassword,
                        pqKeyId,
                        pqContractAddress as `0x${string}`,
                        decodedAddress,
                      );
                      setPqKeys((keys) =>
                        keys.map((key) =>
                          key.id === boundKey.id ? boundKey : key,
                        ),
                      );
                      setPqStatus(t('postQuantumWalletBound'));
                      setPqPassword('');
                    } catch {
                      setPqStatus(t('postQuantumWalletBindError'));
                    } finally {
                      setPqBusy(false);
                    }
                  }}
                  data-testid="bind-post-quantum-account"
                >
                  {t('postQuantumWalletBindAccount')}
                </Button>
              </>
            )}
            <Button
              variant={ButtonVariant.Secondary}
              size={ButtonSize.Md}
              disabled={!pqPassword || pqBusy}
              onClick={async () => {
                setPqBusy(true);
                setPqStatus('');
                try {
                  await verifyPassword(pqPassword);
                  const key = await createPostQuantumKey(pqPassword, 'session');
                  setPqKeyId('');
                  setPqPublicKey(key.publicKey);
                  setPqKeys((keys) => [...keys, key]);
                  setPqPassword('');
                  setPqStatus(t('postQuantumWalletSessionKeyCreated'));
                } catch {
                  setPqStatus(t('postQuantumWalletCreateError'));
                } finally {
                  setPqBusy(false);
                }
              }}
              data-testid="create-post-quantum-session-key"
            >
              {t('postQuantumWalletCreateSessionKey')}
            </Button>
            {pqStatus && (
              <div role="status">
                <Text>{pqStatus}</Text>
              </div>
            )}
            {pqPublicKey && (
              <Text data-testid="post-quantum-public-key" className="break-all">
                {pqPublicKey}
              </Text>
            )}
          </Box>
        </Box>
      </Content>
    </Page>
  );
};
