import React from 'react';
import {
  Box,
  Button,
  ButtonSize,
  ButtonVariant,
  Text,
} from '@metamask/design-system-react';
import {
  TextField,
  TextFieldSize,
  TextFieldType,
} from '../../../components/component-library';
import {
  exportAsFile,
  ExportableContentType,
} from '../../../helpers/utils/export-utils';
import { useI18nContext } from '../../../hooks/useI18nContext';
import {
  STANDARD_SIGNING_REQUEST_LIMIT,
  type PostQuantumKeyMetadata,
} from '../../../../shared/lib/onedo-runtime/post-quantum';
import {
  clearPostQuantumSelection,
  bindPostQuantumAccountKey,
  createPostQuantumKey,
  listPostQuantumKeys,
  exportPostQuantumVault,
  importPostQuantumVault,
  verifyPassword,
} from '../../../store/actions';

export function RuntimeManagement({
  address: decodedAddress,
  permanent,
  linked,
  onRefresh,
}: {
  address: string;
  permanent: boolean;
  linked: boolean;
  onRefresh: () => void;
}) {
  const t = useI18nContext();
  const [pqPassword, setPqPassword] = React.useState('');
  const [pqStatus, setPqStatus] = React.useState('');
  const [pqPublicKey, setPqPublicKey] = React.useState('');
  const [pqBusy, setPqBusy] = React.useState(false);
  const [pqKeyId, setPqKeyId] = React.useState('');
  const [pqKeys, setPqKeys] = React.useState<PostQuantumKeyMetadata[]>([]);
  const selectedKey = pqKeys.find((key) => key.id === pqKeyId);

  return (
    <div className="runtime-management">
      <details
        open={permanent || undefined}
        className="runtime-setup__card"
        data-testid="runtime-key-settings"
      >
        <summary className="runtime-setup__row">
          {t('runtimeKeySettings')}
        </summary>
        <Box className="gap-3 p-3">
          <Text>{t('runtimeShortWarning')}</Text>
          <details>
            <summary>{t('modeBackupDetails')}</summary>
            <Text>{t('postQuantumWalletBackupWarning')}</Text>
          </details>
          {linked && (
            <Box className="mt-3 gap-2 rounded-lg bg-background-alternative p-3">
              <Text>{t('pqSharing')}</Text>
              <Button
                variant={ButtonVariant.Secondary}
                disabled={pqBusy}
                onClick={async () => {
                  try {
                    await clearPostQuantumSelection(decodedAddress);
                    onRefresh();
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
          <Text>{t('postQuantumWalletPassword')}</Text>
          <TextField
            inputProps={{ 'aria-label': t('postQuantumWalletPassword') }}
            type={TextFieldType.Password}
            size={TextFieldSize.Lg}
            value={pqPassword}
            onChange={(event) => setPqPassword(event.target.value)}
            autoComplete={false}
          />
          <Button
            variant={ButtonVariant.Primary}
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
          <details>
            <summary className="cursor-pointer text-sm">
              {t('postQuantumWalletImportBackup')}
            </summary>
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
          </details>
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
              <details>
                <summary className="cursor-pointer text-sm">
                  {key.publicKey.slice(0, 10)}…{key.publicKey.slice(-6)}
                </summary>
                <Text className="break-all">{key.publicKey}</Text>
              </details>
              {key.boundAddress && <Text>{key.boundAddress}</Text>}
              {permanent && key.purpose === 'account' && key.id !== pqKeyId && (
                <Button
                  variant={ButtonVariant.Secondary}
                  disabled={pqBusy}
                  onClick={() => {
                    setPqKeyId(key.id);
                    setPqPublicKey(key.publicKey);
                  }}
                  data-testid={`select-post-quantum-key-${key.id}`}
                >
                  {t('postQuantumWalletSelectKey')}
                </Button>
              )}
            </Box>
          ))}

          <details>
            <summary className="cursor-pointer text-sm">
              {t('runtimeAdvanced')}
            </summary>
            {permanent && pqKeyId && (
              <>
                <Text>{decodedAddress}</Text>
                <Button
                  variant={ButtonVariant.Secondary}
                  disabled={!pqPassword || pqBusy}
                  onClick={async () => {
                    setPqBusy(true);
                    try {
                      const boundKey = await bindPostQuantumAccountKey(
                        pqPassword,
                        pqKeyId,
                        decodedAddress,
                      );
                      setPqKeys((keys) =>
                        keys.map((key) =>
                          key.id === boundKey.id ? boundKey : key,
                        ),
                      );
                      onRefresh();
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
          </details>
          {pqStatus && (
            <div role="status">
              <Text>{pqStatus}</Text>
            </div>
          )}
          {pqPublicKey && !selectedKey && (
            <Text data-testid="post-quantum-public-key" className="break-all">
              {pqPublicKey}
            </Text>
          )}
        </Box>
      </details>
    </div>
  );
}
