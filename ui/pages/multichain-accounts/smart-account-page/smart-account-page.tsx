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
import { useEIP7702Account } from '../../confirmations/hooks/useEIP7702Account';
import { getOneDoPostQuantum7702Delegate } from '../../../../shared/lib/eip7702-utils';
import { runtimeManifestForChain } from '../../../../shared/lib/onedo-runtime/deployment-manifest';
import { PREVIOUS_ROUTE } from '../../../helpers/constants/routes';
import { KEYRING_TYPES_SUPPORTING_7702 } from '../../../../shared/constants/keyring';
import { getInternalAccountByAddress } from '../../../selectors';
import {
  STANDARD_SIGNING_REQUEST_LIMIT,
  type PostQuantumKeyMetadata,
} from '../../../../shared/lib/onedo-runtime/post-quantum';
import {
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
  const [pqMigrationBusy, setPqMigrationBusy] = React.useState(false);
  const navigate = useNavigate();
  const { address } = useParams<{ address: string }>();

  const decodedAddress = address ? decodeURIComponent(address) : null;
  const chainIdHex = useSelector(getCurrentChainId);
  const postQuantumDelegate = getOneDoPostQuantum7702Delegate(chainIdHex);
  const enrollment = runtimeManifestForChain(chainIdHex).postQuantumDelegate;
  const selectedKey = pqKeys.find((key) => key.id === pqKeyId);
  const matchesEnrollment =
    enrollment &&
    selectedKey?.purpose === 'account' &&
    selectedKey.chainId === Number(chainIdHex) &&
    selectedKey.publicKey.toLowerCase() ===
      enrollment.publicKey.toLowerCase() &&
    (!selectedKey.boundAddress ||
      selectedKey.boundAddress.toLowerCase() ===
        enrollment.account.toLowerCase());
  const { upgradeAccount: upgradePostQuantumAccount } = useEIP7702Account({
    chainId: chainIdHex as `0x${string}`,
    onRedirect: () => null,
  });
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
          <SmartContractAccountToggleSection address={decodedAddress} />
          <Box
            className="mt-6 rounded-lg border border-muted p-4"
            aria-label={t('postQuantumWalletTitle')}
          >
            <Text variant={DesignTextVariant.HeadingSm}>
              {t('postQuantumWalletTitle')}
            </Text>
            <Text>{t('postQuantumWalletDescription')}</Text>
            <Text>{t('postQuantumWalletBackupWarning')}</Text>
            {postQuantumDelegate &&
              enrollment &&
              decodedAddress.toLowerCase() ===
                enrollment.account.toLowerCase() && (
                <Box
                  className="mt-3 rounded border border-warning p-3"
                  data-testid="post-quantum-migration-panel"
                >
                  <Text variant={DesignTextVariant.BodyMd}>
                    Devnet-0 PQ delegate: {postQuantumDelegate}
                  </Text>
                  <Text variant={DesignTextVariant.BodySm}>
                    Code hash: {enrollment.codeHash}. Test account only.
                    EIP-7702 retains EOA signing authority. Renew SessionPay
                    grants after migration.
                  </Text>
                  <Button
                    variant={ButtonVariant.Primary}
                    disabled={
                      !matchesEnrollment ||
                      !pqPassword ||
                      pqMigrationBusy ||
                      pqBusy
                    }
                    data-testid="migrate-post-quantum-account"
                    onClick={async () => {
                      if (
                        !matchesEnrollment ||
                        !selectedKey ||
                        !postQuantumDelegate
                      ) {
                        return;
                      }
                      setPqMigrationBusy(true);
                      setPqStatus('');
                      try {
                        await verifyPassword(pqPassword);
                        await upgradePostQuantumAccount(
                          enrollment.account,
                          postQuantumDelegate,
                          selectedKey.publicKey,
                        );
                        setPqStatus(
                          'Check the wallet confirmation. After confirmation, verify the delegation and renew SessionPay grants.',
                        );
                      } catch {
                        setPqStatus(t('postQuantumWalletCreateError'));
                      } finally {
                        setPqPassword('');
                        setPqMigrationBusy(false);
                      }
                    }}
                  >
                    Migrate account to PQ Runtime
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
                {key.purpose === 'account' && (
                  <Button
                    variant={ButtonVariant.Secondary}
                    disabled={pqBusy}
                    onClick={() => {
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
