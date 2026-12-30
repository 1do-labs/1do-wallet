import React, { useState } from 'react';
import { Icon, IconName, IconSize } from '@metamask/design-system-react';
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
  listPostQuantumKeys,
  exportPostQuantumVault,
  verifyPostQuantumBackup,
  importPostQuantumVault,
} from '../../../store/actions';
import {
  BackupInput,
  type BackupSource,
  readBackup,
  backupError,
  backupCode,
} from './backup-input';
import { SetupHeading } from './setup-heading';

export type ManagementView = 'menu' | 'backup' | 'restore' | 'keys';

function short(value: string) {
  return `${value.slice(0, 8)}…${value.slice(-6)}`;
}

export function RuntimeManagement({
  address,
  permanent,
  linked,
  view,
  onOpen,
  onRefresh,
}: {
  address: string;
  permanent: boolean;
  linked: boolean;
  view: ManagementView;
  onOpen: (view: ManagementView) => void;
  onRefresh: () => void;
}) {
  const t = useI18nContext();
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState('');
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<BackupSource>();
  const [keys, setKeys] = useState<PostQuantumKeyMetadata[]>();
  const [selected, setSelected] = useState<PostQuantumKeyMetadata>();
  const actions = [
    {
      id: 'backup',
      submitId: 'export-post-quantum-backup',
      icon: IconName.Download,
      title: t('runtimeBackupTitle'),
      hint: t('runtimeBackupHint'),
    },
    {
      id: 'restore',
      submitId: 'restore-post-quantum-backup',
      icon: IconName.Upload,
      title: t('postQuantumWalletImportBackup'),
      hint: t('runtimeRestoreHint'),
    },
    {
      id: 'keys',
      submitId: 'load-post-quantum-keys',
      icon: IconName.Key,
      title: t('runtimeSavedTitle'),
      hint: t('runtimeSavedHint'),
    },
  ] as const;

  async function disconnect() {
    setBusy(true);
    try {
      await clearPostQuantumSelection(address);
      onRefresh();
      setStatus(t('pqSharingOff'));
    } catch {
      setStatus(t('postQuantumWalletBindError'));
    } finally {
      setBusy(false);
    }
  }

  if (view === 'menu') {
    return (
      <>
        <SetupHeading
          title={t('runtimeKeySettings')}
          description={t('runtimeShortWarning')}
        />
        <div className="runtime-setup__card" data-testid="runtime-key-settings">
          {actions.map(({ id, icon, title, hint }) => (
            <button
              type="button"
              className="runtime-setup__row w-full cursor-pointer hover:bg-background-default-hover"
              data-testid={`runtime-open-${id}`}
              key={id}
              onClick={() => onOpen(id)}
            >
              <span
                className="runtime-setup__tag flex shrink-0 items-center justify-center"
                aria-hidden="true"
              >
                <Icon name={icon} size={IconSize.Md} />
              </span>
              <span className="flex-1 text-left">
                <strong>{title}</strong>
                <small>{hint}</small>
              </span>
              <Icon
                name={IconName.ArrowRight}
                size={IconSize.Sm}
                className="text-icon-alternative"
              />
            </button>
          ))}
        </div>
        {linked && (
          <div className="runtime-setup__notice">
            {t('pqSharing')}
            <button
              type="button"
              className="runtime-setup__link"
              disabled={busy}
              onClick={disconnect}
            >
              {t('pqDisconnect')}
            </button>
          </div>
        )}
        {status && (
          <p role="status" className="runtime-setup__notice">
            {status}
          </p>
        )}
      </>
    );
  }

  const reconnect = Boolean(permanent && !linked && selected);
  const restore = view === 'restore';
  const backup = view === 'backup';
  const action = actions.find(({ id }) => id === view);
  const showForm = !keys || reconnect;
  function submitLabel() {
    if (busy) {
      return t('loading');
    }
    if (reconnect) {
      return t('postQuantumWalletBindAccount');
    }
    if (backup) {
      return t('postQuantumWalletExportBackup');
    }
    return restore
      ? t('postQuantumWalletImportBackup')
      : t('postQuantumWalletLoadKeys');
  }

  async function submit(copy = false) {
    if (busy || !password || !showForm) {
      return;
    }
    setBusy(true);
    setStatus('');
    let failure = t('postQuantumWalletLoadError');
    try {
      if (checking) {
        if (!file) {
          return;
        }
        failure = t('pqStateMismatch');
        await verifyPostQuantumBackup(
          address,
          password,
          await readBackup(file),
        );
        setStatus(t('pqStateChecked'));
        setFile(undefined);
        setChecking(false);
        onRefresh();
      } else if (reconnect && selected) {
        failure = t('postQuantumWalletBindError');
        const bound = await bindPostQuantumAccountKey(
          password,
          selected.id,
          address,
        );
        setKeys((current) =>
          current?.map((key) => (key.id === bound.id ? bound : key)),
        );
        setSelected(undefined);
        setStatus(t('postQuantumWalletBound'));
        onRefresh();
      } else if (backup) {
        failure = t('postQuantumWalletBackupExportError');
        const data = await exportPostQuantumVault(password);
        if (copy) {
          failure = t('runtimeCodeCopyFailed');
          await navigator.clipboard.writeText(backupCode(data));
          setStatus(t('runtimeCodeCopied'));
          return;
        }
        await exportAsFile(
          '1do-hegota-pq-encrypted-backup.json',
          data,
          ExportableContentType.JSON,
          { useFilePicker: false },
        );
        setStatus(t('postQuantumWalletBackupExported'));
      } else if (restore) {
        failure = t('postQuantumWalletBackupImportError');
        if (!file) {
          return;
        }
        setKeys(await importPostQuantumVault(password, await readBackup(file)));
        setFile(undefined);
        setStatus(t('postQuantumWalletBackupImported'));
      } else {
        setKeys(await listPostQuantumKeys(password));
      }
    } catch (err) {
      const message =
        (restore || checking) && !reconnect ? backupError(err) : undefined;
      setStatus(message ? t(message) : failure);
    } finally {
      setPassword('');
      setBusy(false);
    }
  }

  function description() {
    if (restore) {
      return t('runtimeImportWarning');
    }
    if (backup) {
      return t('runtimeShortWarning');
    }
    return keys ? t('runtimeSavedHint') : t('runtimeUnlock');
  }

  return (
    <form
      className="runtime-setup__form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      autoComplete="off"
    >
      <SetupHeading
        title={
          checking
            ? t('pqStateCheck')
            : (action?.title ?? t('runtimeKeySettings'))
        }
        description={checking ? t('pqStateHint') : description()}
      />
      {(restore || checking) && !keys && (
        <BackupInput
          testId={checking ? 'pq-check-current' : 'import-post-quantum-backup'}
          value={file}
          disabled={busy}
          onChange={(next, tooLarge) => {
            setFile(next);
            if (tooLarge) {
              setPassword('');
            }
            setStatus(tooLarge ? t('runtimeSize') : '');
          }}
        />
      )}
      {status && (
        <p className="runtime-setup__notice" role="status">
          {status}
        </p>
      )}
      {keys?.length === 0 && (
        <p className="runtime-setup__notice">{t('runtimeNoKeys')}</p>
      )}
      {keys?.map((key) => {
        const owner = key.purpose === 'account';
        const bound = key.boundAddress ?? key.sessionBinding?.wallet;
        const canConnect =
          owner &&
          permanent &&
          !linked &&
          (!bound || bound.toLowerCase() === address.toLowerCase());
        return (
          <div className="runtime-setup__card p-3" key={key.id}>
            <details>
              <summary className="cursor-pointer">
                <strong>
                  {t(
                    owner
                      ? 'postQuantumWalletAccountKey'
                      : 'postQuantumWalletSessionKey',
                  )}
                </strong>
                <span className="runtime-setup__badge">
                  {key.requestCount} / {STANDARD_SIGNING_REQUEST_LIMIT}
                </span>
                <small className="mt-1 block text-alternative">
                  {short(key.publicKey)}
                </small>
              </summary>
              <div className="runtime-setup__caption mt-2 break-all">
                <p>
                  {key.parameterSet} · {key.profile}
                </p>
                <p>{key.publicKey}</p>
                {bound && <p>{bound}</p>}
                {!owner && <p>{t('runtimeSessionHint')}</p>}
              </div>
            </details>
            {canConnect && key.id !== selected?.id && (
              <button
                type="button"
                className="runtime-setup__link"
                disabled={busy}
                data-testid={`select-post-quantum-key-${key.id}`}
                onClick={() => {
                  setSelected(key);
                  setPassword('');
                  setStatus('');
                }}
              >
                {t('postQuantumWalletSelectKey')}
              </button>
            )}
          </div>
        );
      })}
      {reconnect && selected && (
        <div className="runtime-setup__notice">
          <strong>
            {short(selected.publicKey)} → {short(address)}
          </strong>
          <p>{t('runtimeReconnectHint')}</p>
        </div>
      )}
      {showForm && (
        <>
          <label className="runtime-setup__password">
            {t('postQuantumWalletPassword')}
            <input
              type="password"
              autoComplete="off"
              disabled={busy}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {!reconnect && (backup || restore) && (
            <details className="runtime-setup__caption">
              <summary className="cursor-pointer">
                {t('modeBackupDetails')}
              </summary>
              <p className="mt-2">{t('postQuantumWalletBackupWarning')}</p>
            </details>
          )}
          <div className="runtime-setup__bottom">
            <button
              type="submit"
              className="runtime-setup__primary"
              data-testid={
                reconnect ? 'bind-post-quantum-account' : action?.submitId
              }
              disabled={
                busy || !password || ((checking || restore) && !keys && !file)
              }
            >
              {checking && !busy ? t('pqStateCheck') : submitLabel()}
            </button>
            {backup && permanent && (
              <button
                type="button"
                data-testid="pq-verify-mode"
                className="runtime-setup__link"
                disabled={busy}
                onClick={() => {
                  setStatus('');
                  setFile(undefined);
                  setChecking(!checking);
                }}
              >
                {t(checking ? 'runtimeBackupTitle' : 'pqStateCheck')}
              </button>
            )}
            {backup && !checking && (
              <button
                type="button"
                className="runtime-setup__link"
                disabled={busy || !password}
                onClick={() => submit(true)}
              >
                {t('runtimeCopyCode')}
              </button>
            )}
          </div>
        </>
      )}
    </form>
  );
}
