import React, { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import type { Hex } from '@metamask/utils';
import {
  HEGOTA_CHAIN_ID,
  type PostQuantumKeyMetadata,
} from '../../../../shared/lib/onedo-runtime/post-quantum';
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
import { SetupHeading } from './setup-heading';

type Stage = 'import' | 'unlock' | 'choose' | 'verify';
type Props = {
  address: string;
  chainId: Hex;
  resumeKey: string;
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
  onBack,
  onManage,
  onPending,
}: Props) {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [stage, setStage] = useState<Stage>('unlock');
  const [password, setPassword] = useState('');
  const [askAgain, setAskAgain] = useState(false);
  const [keys, setKeys] = useState<PostQuantumKeyMetadata[]>([]);
  const [choice, select] = useState('create');
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [imported, setImported] = useState(false);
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
  const needsFile = Boolean(deploying) || stage === 'import';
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
    if (!password) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setPassword('');
      setAskAgain(true);
    }, 90000);
    return () => window.clearTimeout(timer);
  }, [password]);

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

  function showKeys(items: PostQuantumKeyMetadata[], fromBackup: boolean) {
    const usable = eligible(items, address);
    setKeys(usable);
    setImported(fromBackup);
    setAskAgain(fromBackup);
    const previous = usable.find((item) => item.id === resumeKey);
    select(previous?.id ?? usable[0]?.id ?? 'create');
    if ((fromBackup && usable.length === 1) || (previous && !fromBackup)) {
      setStage('verify');
      return;
    }
    setFile(undefined);
    setStage('choose');
    if (fromBackup && !usable.length) {
      setError(t('runtimeFresh'));
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !quote) {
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
        }
        return;
      }
      if (isImport && file) {
        failure = t('postQuantumWalletBackupImportError');
        const backup = await file.text();
        if (!alive.current) {
          return;
        }
        const items = await importPostQuantumVault(password, backup);
        if (alive.current) {
          showKeys(items, true);
          setPassword('');
        }
        return;
      }
      if (choosing) {
        if (choice === 'import') {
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
          setImported(false);
          failure = t('postQuantumWalletBackupExportError');
          await saveBackup();
          if (alive.current) {
            setPassword('');
          }
        } else if (selected) {
          setStage('verify');
        }
        return;
      }
      if (!selected) {
        return;
      }
      if (!file || !deploying || !quote.step) {
        return;
      }
      failure = t('runtimeBackupMismatch');
      const backup = (await file.text()).trim();
      if (!alive.current) {
        return;
      }
      const current = await exportPostQuantumVault(password);
      if (!alive.current) {
        return;
      }
      if (current !== backup) {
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
      const result = await migratePostQuantumAccount(
        password,
        selected.id,
        address,
        backup,
        quote.step,
      );
      if (!alive.current) {
        return;
      }
      if (result.id) {
        onPending(result.id, selected.id);
      } else {
        recheck();
      }
    } catch (err) {
      if (alive.current) {
        if (String(err).includes('post_quantum_insufficient_gas')) {
          setNeedsGas(true);
        }
        setError(failure);
        setPassword('');
        setAskAgain(true);
      }
    } finally {
      if (alive.current) {
        if (stage === 'verify') {
          setConsent(false);
          setPassword('');
        }
        setBusy(false);
      }
    }
  }

  function action() {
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
      return t('runtimeImport');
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
      return [t('runtimeImport'), t('runtimeImportHint')];
    }
    if (finalStep) {
      return [t('modeAuthorize'), t('modeFinalHint')];
    }
    if (deploying) {
      return [
        t('runtimeVerify'),
        t(quote?.step === 'finalizer' ? 'modeHelper' : 'modeImplementation'),
      ];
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
          {(stage === 'unlock' || deploying) && (
            <div className="runtime-setup__payer">
              {finalStep ? address : short(address)} · Hegotá{' '}
              {deploying && (
                <div>
                  {t('postQuantumWalletAccountKey')} ·{' '}
                  {short(deploying.publicKey)}
                </div>
              )}
            </div>
          )}
          {stage === 'unlock' && (
            <p className="runtime-setup__caption">{t('runtimeUnlock')}</p>
          )}
          {needsFile && (
            <label className="runtime-setup__file">
              <input
                key={stage}
                type="file"
                accept=".json,application/json"
                aria-label={t('pqCheckBackup')}
                data-testid={
                  isImport ? 'runtime-import-file' : 'pq-check-backup'
                }
                disabled={busy}
                onChange={(e) => {
                  setConsent(false);
                  const next = e.target.files?.[0];
                  e.target.value = '';
                  if (next && next.size > 5000000) {
                    setFile(undefined);
                    setError(t('runtimeSize'));
                    return;
                  }
                  setFile(next);
                  setError('');
                }}
              />
              {file?.name ?? t('runtimePick')}
            </label>
          )}
          {(stage === 'unlock' || deploying || askAgain) && (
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
          {deploying && (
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
                } finally {
                  setPassword('');
                  setBusy(false);
                }
              }}
            >
              {t('postQuantumWalletExportBackup')}
            </button>
          )}
          {finalStep && (
            <>
              <p className="runtime-setup__notice">{t('pqMigrateWarning')}</p>
              <label className="runtime-setup__consent">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy || !file}
                  onChange={(e) => setConsent(e.target.checked)}
                  data-testid="pq-migration-consent"
                />
                {t('pqMigrateConsent')}
              </label>
            </>
          )}
          <p className="runtime-setup__caption">
            {isImport || imported
              ? t('runtimeImportWarning')
              : t('runtimeShortWarning')}
          </p>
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
        {(isImport || deploying) && (
          <button
            className="runtime-setup__link"
            type="button"
            disabled={busy}
            onClick={() => {
              setConsent(false);
              setNeedsGas(false);
              setStage('choose');
              setAskAgain(true);
              setFile(undefined);
              setError('');
              setPassword('');
            }}
          >
            {t('runtimeChangeKey')}
          </button>
        )}
      </div>
    </form>
  );
}
