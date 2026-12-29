import React, { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import type { Hex } from '@metamask/utils';
import {
  HEGOTA_CHAIN_ID,
  type PostQuantumKeyMetadata,
} from '../../../../shared/lib/onedo-runtime/post-quantum';
import { getIsUnlocked } from '../../../ducks/metamask/metamask';
import { ACCOUNT_LIST_PAGE_ROUTE } from '../../../helpers/constants/routes';
import {
  ExportableContentType,
  exportAsFile,
} from '../../../helpers/utils/export-utils';
import { useI18nContext } from '../../../hooks/useI18nContext';
import { runtimeQuoteMessage } from '../../../hooks/accounts/runtime-quote-message';
import { useRuntimeQuote } from '../../../hooks/accounts/useRuntimeQuote';
import {
  createPostQuantumKey,
  migratePostQuantumAccount,
  exportPostQuantumVault,
  getRuntimeQuote,
  importPostQuantumVault,
  listPostQuantumKeys,
  toggleNetworkMenu,
} from '../../../store/actions';
import {
  BackupInput,
  type BackupSource,
  readBackup,
  backupError,
} from './backup-input';
import { SetupHeading } from './setup-heading';

type Stage = 'import' | 'unlock' | 'choose' | 'verify';
type Props = {
  address: string;
  chainId: Hex;
  resumeKey: string;
  deployedKey?: string;
  onBack: () => void;
  onPending: (id: string, keyId: string) => void;
  onManage: () => void;
};
const short = (value: string) => `${value.slice(0, 8)}…${value.slice(-6)}`;

function eligible(keys: PostQuantumKeyMetadata[], address: string) {
  return keys.filter(
    (key) =>
      key.purpose === 'account' &&
      key.chainId === HEGOTA_CHAIN_ID &&
      (key.boundAddress
        ? key.boundAddress.toLowerCase() === address.toLowerCase()
        : key.requestCount === 0),
  );
}

export function PostQuantumSetup({
  address,
  chainId,
  resumeKey,
  deployedKey,
  onBack,
  onManage,
  onPending,
}: Props) {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const unlocked = useSelector(getIsUnlocked);
  const [resumePublicKey, setResumePublicKey] = useState(deployedKey);
  const [stage, setStage] = useState<Stage>('unlock');
  const [password, setPassword] = useState('');
  const [askAgain, setAskAgain] = useState(false);
  const [keys, setKeys] = useState<PostQuantumKeyMetadata[]>([]);
  const [choice, select] = useState('create');
  const [file, setFile] = useState<BackupSource>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [verifiedBackup, setVerifiedBackup] = useState('');
  const alive = useRef(true);
  const selected = keys.find((key) => key.id === choice);
  const deploying = stage === 'verify' && selected;
  const [consent, setConsent] = useState(false);
  const [needsGas, setNeedsGas] = useState(false);
  const { quote, recheck } = useRuntimeQuote(
    address,
    chainId,
    deploying ? selected?.publicKey : undefined,
  );
  const reason =
    quote &&
    (needsGas || quote.insufficient
      ? 'runtimeFund'
      : runtimeQuoteMessage[quote.state]);
  const blocked = Boolean(reason);
  const finalStep = deploying && quote?.step === 'authorize';
  const needsFile =
    (Boolean(deploying) && !verifiedBackup) || stage === 'import';
  const choosing = stage === 'choose';

  const isImport = stage === 'import';

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // Keep the password local to the current interaction. Never persist it or pass it through navigation.
  useEffect(() => {
    if (!unlocked) {
      setPassword('');
      setConsent(false);
      setFile(undefined);
      setVerifiedBackup('');
      setAskAgain(true);
      return undefined;
    }
    if (!password) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setPassword('');
      setAskAgain(true);
      setConsent(false);
    }, 90000);
    return () => window.clearTimeout(timer);
  }, [password, unlocked]);

  async function saveBackup() {
    const encrypted = await exportPostQuantumVault(password);
    if (!alive.current) {
      return;
    }
    await exportAsFile(
      '1do-hegota-pq-encrypted-backup.json',
      encrypted,
      ExportableContentType.JSON,
      { useFilePicker: false },
    );
  }

  function matchingKeys(items: PostQuantumKeyMetadata[]) {
    const usable = eligible(items, address);
    return resumePublicKey
      ? usable.filter(
          (key) =>
            key.publicKey.toLowerCase() === resumePublicKey.toLowerCase(),
        )
      : usable;
  }

  function showKeys(items: PostQuantumKeyMetadata[], fromBackup: boolean) {
    const usable = matchingKeys(items);
    if (resumePublicKey && !usable.length) {
      setStage('import');
      setFile(undefined);
      setError(
        t(fromBackup ? 'runtimeResumeMismatch' : 'runtimeResumeMissing'),
      );
      return;
    }
    setKeys(usable);
    setFile(undefined);
    const previous = resumePublicKey
      ? usable[0]
      : usable.find((item) => item.id === resumeKey);
    select(previous?.id ?? usable[0]?.id ?? 'create');
    if ((fromBackup && usable.length === 1) || (previous && !fromBackup)) {
      setStage('verify');
      return;
    }
    setStage('choose');
    if (fromBackup && !usable.length) {
      setError(t('runtimeFresh'));
    }
  }

  async function requestReview(
    key: PostQuantumKeyMetadata,
    backup: string,
    step: Parameters<typeof migratePostQuantumAccount>[4],
  ) {
    const result = await migratePostQuantumAccount(
      password,
      key.id,
      address,
      backup,
      step,
    );
    if (!alive.current) {
      return;
    }
    if (result.id) {
      setPassword('');
      setVerifiedBackup('');
      setFile(undefined);
      onPending(result.id, key.id);
    } else {
      setError(t('pqTxUnknown'));
      recheck();
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !quote || !unlocked) {
      return;
    }
    if (blocked) {
      setNeedsGas(false);
      if (quote.state === 'network') {
        dispatch(toggleNetworkMenu());
      } else if (['other', 'account', 'contract'].includes(quote.state)) {
        navigate(ACCOUNT_LIST_PAGE_ROUTE);
      } else {
        recheck();
      }
      return;
    }
    if (!password || (needsFile && !file) || (finalStep && !consent)) {
      return;
    }
    setBusy(true);
    setError('');
    let failure = t('postQuantumWalletLoadError');
    try {
      if (stage === 'unlock') {
        const items = await listPostQuantumKeys(password);
        if (alive.current) {
          showKeys(items, false);
          setAskAgain(false);
        }
        return;
      }
      if (isImport && file) {
        failure = t('postQuantumWalletBackupImportError');
        const backup = await readBackup(file);
        if (!alive.current) {
          return;
        }
        const items = resumePublicKey
          ? await importPostQuantumVault(password, backup, {
              address,
              publicKey: resumePublicKey,
            })
          : await importPostQuantumVault(password, backup);
        if (!alive.current) {
          return;
        }
        const usable = matchingKeys(items);
        const key = usable.length === 1 ? usable[0] : undefined;
        setAskAgain(false);
        setVerifiedBackup(usable.length ? backup : '');
        if (key && !key.requestCount && !key.boundAddress) {
          failure = t('pqMigrateError');
          const latest = await getRuntimeQuote(address, chainId, key.publicKey);
          if (!alive.current) {
            return;
          }
          // Only open a deployment review. Authorization always requires separate consent.
          if (
            ['active', 'provisional'].includes(latest.state) &&
            latest.state === quote.state &&
            !latest.insufficient &&
            (latest.step === 'implementation' || latest.step === 'finalizer')
          ) {
            await requestReview(key, backup, latest.step);
            return;
          }
        }
        showKeys(items, true);
        return;
      }
      if (choosing) {
        if (choice === 'import') {
          setVerifiedBackup('');
          setStage('import');
          return;
        }
        if (choice === 'create') {
          failure = t('postQuantumWalletCreateError');
          const key = await createPostQuantumKey(password, 'account');
          if (!alive.current) {
            return;
          }
          setKeys((current) => [key, ...current]);
          select(key.id);
          setStage('verify');
          setVerifiedBackup('');
          failure = t('postQuantumWalletBackupExportError');
          await saveBackup();
        } else if (selected) {
          setStage('verify');
        }
        return;
      }
      if (!selected) {
        return;
      }
      if ((!file && !verifiedBackup) || !deploying || !quote.step) {
        return;
      }
      failure = t('runtimeBackupMismatch');
      const backup = verifiedBackup || (file ? await readBackup(file) : '');
      if (!alive.current) {
        return;
      }
      const current = await exportPostQuantumVault(password);
      if (!alive.current) {
        return;
      }
      if (current !== backup) {
        setVerifiedBackup('');
        setConsent(false);
        setError(failure);
        return;
      }
      failure = t('pqMigrateError');
      const latest = await getRuntimeQuote(
        address,
        chainId,
        selected.publicKey,
      );
      if (!alive.current) {
        return;
      }
      if (
        !['active', 'provisional'].includes(latest.state) ||
        latest.state !== quote.state ||
        latest.insufficient ||
        latest.step !== quote.step
      ) {
        recheck();
        setError(t('runtimeChanged'));
        return;
      }
      await requestReview(selected, backup, quote.step);
    } catch (err) {
      if (alive.current) {
        if (String(err).includes('post_quantum_insufficient_gas')) {
          setNeedsGas(true);
        }
        if (String(err).includes('post_quantum_fee_unavailable')) {
          failure = t('pqTxFeeUnavailable');
        }
        const message = String(err).includes(
          'post_quantum_deployment_key_mismatch',
        )
          ? 'runtimeResumeMismatch'
          : backupError(err);
        if (message === 'runtimeBackupMismatch') {
          setVerifiedBackup('');
          setFile(undefined);
        }
        setError(message ? t(message) : failure);
        setPassword('');
        setAskAgain(true);
      }
    } finally {
      if (alive.current) {
        if (stage === 'verify') {
          setConsent(false);
        }
        setBusy(false);
      }
    }
  }

  function action() {
    if (busy && isImport) {
      return t('runtimeImportBusy');
    }
    if (busy || !quote) {
      return t('loading');
    }
    if (blocked) {
      if (quote.state === 'network') {
        return t('runtimeSwitch');
      }
      if (['other', 'account', 'contract'].includes(quote.state)) {
        return t('runtimeSwitchAccount');
      }
      return t('tryAgain');
    }
    if (isImport) {
      return t('runtimeImportReview');
    }
    if (choosing && choice === 'create') {
      return t('runtimeGenerate');
    }
    if (deploying) {
      return t(finalStep ? 'modeAuthorize' : 'runtimeDeployAction');
    }
    return t('continue');
  }
  if (quote && ['ready', 'fund', 'permanent'].includes(quote.state)) {
    const complete = quote.state === 'permanent';
    return (
      <>
        <SetupHeading
          title={t(complete ? 'pqManage' : 'runtimeMode')}
          description={t(complete ? 'modePermanent' : 'modeFirst')}
        />
        <button
          className="runtime-setup__primary"
          type="button"
          onClick={complete ? onManage : onBack}
        >
          {t(complete ? 'runtimeSettings' : 'runtimeMode')}
        </button>
      </>
    );
  }
  function heading() {
    if (isImport) {
      return [t('runtimeImport'), t('runtimeImportDescription')];
    }
    if (finalStep) {
      return [t('modeAuthorize'), t('modeFinalHint')];
    }
    if (deploying) {
      return [
        t(verifiedBackup ? 'runtimeDeployAction' : 'runtimeVerify'),
        verifiedBackup
          ? t('runtimeVerifiedHint')
          : t(
              quote?.step === 'finalizer' ? 'modeHelper' : 'modeImplementation',
            ),
      ];
    }
    if (resumePublicKey && stage === 'unlock') {
      return [t('runtimeResumeTitle'), t('runtimeResumeHint')];
    }
    return [t('pqManage'), t(choosing ? 'runtimeChooseHint' : 'modeUnlock')];
  }
  const [title, description] = heading();
  const options = [
    ...keys.map((key) => ({
      id: key.id,
      title: key.boundAddress ? t('runtimeExisting') : t('runtimeLocal'),
      hint: short(key.publicKey),
    })),
    { id: 'create', title: t('runtimeNew'), hint: t('runtimeNewHint') },
    { id: 'import', title: t('runtimeImport'), hint: t('runtimeImportHint') },
  ];
  return (
    <form className="runtime-setup__form" onSubmit={submit} autoComplete="off">
      <SetupHeading title={title} description={description} />
      {!blocked && (
        <>
          {choosing && (
            <div
              className="runtime-setup__card"
              role="radiogroup"
              aria-label={t('runtimeChooseHint')}
            >
              {options.map((option) => (
                <label className="runtime-setup__row" key={option.id}>
                  <span>
                    <strong>{option.title}</strong>
                    <small>{option.hint}</small>
                  </span>
                  <input
                    type="radio"
                    name="keyOrigin"
                    data-testid={`runtime-key-${option.id}`}
                    checked={choice === option.id}
                    disabled={busy}
                    onChange={() => {
                      select(option.id);
                      setFile(undefined);
                      setError('');
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          {(stage === 'unlock' || isImport || deploying) && (
            <div className="runtime-setup__payer">
              <span className="runtime-setup__tag">Hegotá</span>{' '}
              <span title={address}>
                {finalStep ? address : short(address)}
              </span>
              {deploying && (
                <div className="mt-2" title={deploying.publicKey}>
                  {t('postQuantumWalletAccountKey')} ·{' '}
                  {short(deploying.publicKey)}
                </div>
              )}
            </div>
          )}
          {stage === 'unlock' && !resumePublicKey && (
            <p className="runtime-setup__caption">{t('runtimeUnlock')}</p>
          )}
          {needsFile && (
            <BackupInput
              key={stage}
              testId={isImport ? 'runtime-import-file' : 'pq-check-backup'}
              value={file}
              disabled={busy}
              onChange={(next, tooLarge) => {
                setConsent(false);
                setFile(next);
                setError(tooLarge ? t('runtimeSize') : '');
              }}
            />
          )}
          {(stage === 'unlock' || askAgain || !password) && (
            <label className="runtime-setup__password">
              {t('postQuantumWalletPassword')}
              <input
                type="password"
                autoComplete="off"
                value={password}
                disabled={busy}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
              />
            </label>
          )}
          {finalStep && (
            <>
              <p className="runtime-setup__notice">{t('pqMigrateWarning')}</p>
              <label className="runtime-setup__consent">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy || (!file && !verifiedBackup)}
                  onChange={(e) => setConsent(e.target.checked)}
                  data-testid="pq-migration-consent"
                />
                {t('pqMigrateConsent')}
              </label>
            </>
          )}
          {(isImport || verifiedBackup || choosing) && (
            <p className="runtime-setup__caption">
              {isImport || verifiedBackup
                ? t('runtimeImportWarning')
                : t('runtimeShortWarning')}
            </p>
          )}
          {deploying && !verifiedBackup && (
            <details className="runtime-setup__caption">
              <summary className="cursor-pointer">
                {t('runtimeBackupOptions')}
              </summary>
              <p className="mt-2">{t('postQuantumWalletBackupWarning')}</p>

              <button
                className="runtime-setup__link"
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (!password) {
                    setError(t('runtimePasswordRequired'));
                    return;
                  }
                  setBusy(true);
                  setError('');
                  try {
                    await saveBackup();
                    setConsent(false);
                    setFile(undefined);
                    setError(t('postQuantumWalletBackupExported'));
                  } catch {
                    setError(t('postQuantumWalletBackupExportError'));
                    setPassword('');
                    setAskAgain(true);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t('postQuantumWalletExportBackup')}
              </button>
            </details>
          )}
        </>
      )}
      <div role="status" className="runtime-setup__notice">
        {blocked && reason ? t(reason) : error}
      </div>
      {reason === 'runtimeFund' && (
        <button
          type="button"
          className="runtime-setup__link"
          onClick={() => navigator.clipboard.writeText(address)}
        >
          {t('runtimeCopy')} · {short(address)}
        </button>
      )}
      <div className="runtime-setup__bottom">
        <button
          type="submit"
          data-testid={deploying ? 'pq-deploy' : 'runtime-next'}
          className="runtime-setup__primary"
          disabled={
            busy ||
            !unlocked ||
            !quote ||
            (!blocked &&
              (!password ||
                (needsFile && !file) ||
                (finalStep && !consent) ||
                (deploying && !quote.step)))
          }
        >
          {action()}
        </button>
        {stage === 'unlock' && !blocked && (
          <button
            type="button"
            className="runtime-setup__link"
            data-testid="runtime-direct-import"
            disabled={busy}
            onClick={() => {
              setAskAgain(!password);
              setError('');
              setStage('import');
            }}
          >
            {t('runtimeImport')}
          </button>
        )}
        {(isImport || deploying) && (
          <button
            className="runtime-setup__link"
            type="button"
            disabled={busy}
            onClick={() => {
              setConsent(false);
              setNeedsGas(false);
              setStage(
                resumePublicKey || (isImport && !keys.length)
                  ? 'unlock'
                  : 'choose',
              );
              setResumePublicKey(undefined);
              setVerifiedBackup('');
              setAskAgain(true);
              setFile(undefined);
              setError('');
              setPassword('');
            }}
          >
            {t(resumePublicKey ? 'runtimeResumePick' : 'runtimeChangeKey')}
          </button>
        )}
      </div>
    </form>
  );
}
