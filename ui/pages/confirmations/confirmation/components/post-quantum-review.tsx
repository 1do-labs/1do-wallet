import React, { useState } from 'react';
import { Button, ButtonIcon, IconName } from '@metamask/design-system-react';
import { formatUnits, zeroAddress } from 'viem';
import { hasPostQuantumSigningSession } from '../../../../store/actions';
import { QuantumShield } from '../../../../components/multichain/account-overview/quantum-shield';
import { useI18nContext } from '../../../../hooks/useI18nContext';
import { HEGOTA_DEVNET_1_DISPLAY_NAME } from '../../../../../shared/constants/network';
import { HEGOTA_CHAIN_ID } from '../../../../../shared/lib/onedo-runtime/post-quantum';
import { HEGOTA_DEVNET_1_ASSETS } from '../../../../../shared/lib/onedo-runtime/deployment-manifest';
import type { OneDoClearSigningRow } from '../../utils/onedo-clear-signing';

type Row = OneDoClearSigningRow;
type Translate = ReturnType<typeof useI18nContext>;

export function localExpiry(seconds: string, t: Translate) {
  if (BigInt(seconds) > 8640000000000n) {
    return `${seconds} ${t('pqReviewExpireLong')}`;
  }
  return new Date(Number(seconds) * 1000).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
}

function displayValue(row: Row, t: Translate) {
  const { rawValue, tokenAddress, valueType, value } = row;
  if (
    (valueType === 'nativeAmount' || valueType === 'tokenAmount') &&
    rawValue
  ) {
    const token =
      valueType === 'nativeAmount' ? zeroAddress : tokenAddress?.toLowerCase();
    if (token === zeroAddress) {
      return `${formatUnits(BigInt(rawValue), 18)} ETH`;
    }
    const meta = token && HEGOTA_DEVNET_1_ASSETS[token];
    return meta
      ? `${formatUnits(BigInt(rawValue), meta[0])} ${meta[1]}`
      : `${rawValue} ${t('pqReviewRaw')}`;
  }
  return value;
}

export function ReviewAddress({ value }: { value: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      dir="ltr"
      aria-expanded={open}
      title={value}
      className="cursor-pointer text-right font-medium"
      style={{ overflowWrap: 'anywhere' }}
      onClick={() => setOpen(!open)}
    >
      {open ? value : `${value.slice(0, 8)}…${value.slice(-6)}`}
    </button>
  );
}

export function ReviewRows({
  rows,
  raw = false,
}: {
  rows: Row[];
  raw?: boolean;
}) {
  const t = useI18nContext();
  return (
    <dl
      className="flex flex-col gap-2 text-body-sm"
      style={{ overflowWrap: 'anywhere' }}
    >
      {rows.map((item, index) => {
        const address = /^0x[0-9a-f]{40}$/iu.test(item.value);
        const text = raw ? item.value : displayValue(item, t);
        return (
          <div
            key={`${item.label}-${index}`}
            className="flex justify-between gap-2"
          >
            <dt className="text-alternative" style={{ maxWidth: '43%' }}>
              {item.label}
            </dt>
            <dd
              dir="auto"
              className="text-right font-medium"
              style={{ minWidth: 0, maxWidth: '69%' }}
            >
              {address && !raw ? <ReviewAddress value={item.value} /> : text}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function useSigningSession(id?: string) {
  const [ready, setReady] = useState<boolean | undefined>();
  React.useEffect(() => {
    let current = true;
    setReady(undefined);
    if (id) {
      hasPostQuantumSigningSession()
        .then((available) => {
          if (current) {
            setReady(available);
          }
        })
        .catch(() => {
          if (current) {
            setReady(false);
          }
        });
    }
    return () => {
      current = false;
    };
  }, [id]);
  const refresh = React.useCallback(
    async () =>
      setReady(await hasPostQuantumSigningSession().catch(() => false)),
    [],
  );
  return { ready, refresh };
}

export function WalletSigningPassword({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const t = useI18nContext();
  const id = 'wallet-signing-password';
  const [visible, setVisible] = useState(false);
  React.useEffect(() => {
    if (disabled) {
      setVisible(false);
    }
  }, [disabled]);
  return (
    <div className="flex flex-col gap-1 w-full">
      <label htmlFor={id} className="text-body-sm font-medium">
        {t('postQuantumWalletPassword')}
      </label>
      <div
        className="flex items-center rounded-xl border border-default px-3"
        style={{ minHeight: 44 }}
      >
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          className="flex-1 text-body-sm"
          style={{
            width: 0,
            background: 'transparent',
            color: 'inherit',
            padding: '9px 0',
          }}
          placeholder={t('pqReviewPassword')}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <ButtonIcon
          type="button"
          disabled={disabled}
          iconName={visible ? IconName.EyeSlash : IconName.Eye}
          ariaLabel={t(visible ? 'passwordToggleHide' : 'passwordToggleShow')}
          onClick={() => setVisible(!visible)}
        />
      </div>
    </div>
  );
}

export function PostQuantumReview({
  approvalId,
  origin,
  chainId,
  title,
  headline,
  rows,
  details,
  notice,
  warning,
  action,
  approve,
  testId,
}: {
  approvalId: string;
  origin: string;
  chainId: number;
  title: string;
  headline?: Row;
  rows: Row[];
  details: Row[];
  notice: string;
  warning?: string;
  action: string;
  approve: (id: string, password: string) => Promise<unknown>;
  testId: string;
}) {
  const t = useI18nContext();
  const { ready, refresh } = useSigningSession(approvalId);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (chainId !== HEGOTA_CHAIN_ID) {
    return <div role="alert">{t('pqReviewInvalid')}</div>;
  }
  const confirm = async () => {
    if (ready === undefined || (!ready && !password) || busy) {
      return;
    }
    setBusy(true);
    setError(false);
    setPassword('');
    try {
      await approve(approvalId, ready ? '' : password);
    } catch {
      await refresh();
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className="flex flex-col gap-3 px-1 py-1 text-default"
      style={{
        overflowWrap: 'anywhere',
        fontSize: '0.875rem',
        lineHeight: 1.36,
      }}
      data-testid="pq-clear-signing"
    >
      <div
        className="flex flex-col items-center gap-1 rounded-2xl border border-muted text-center px-3 py-2"
        style={{
          background:
            'linear-gradient(118deg,rgba(224,134,168,.15),rgba(238,175,198,.04))',
        }}
      >
        <div className="flex items-center gap-1 text-body-sm font-medium">
          <QuantumShield label={t('runtimePqTitle')} size={23} />
          {title}
        </div>
        {headline && (
          <div
            dir="auto"
            className="text-heading-lg"
            style={{
              fontWeight: 600,
              fontSize: '1.65rem',
              lineHeight: 1.2,
              maxWidth: '100%',
            }}
          >
            {displayValue(headline, t)}
          </div>
        )}
        <div
          dir="ltr"
          className="text-body-sm text-alternative"
          style={{ maxWidth: '100%' }}
        >
          {origin}
        </div>
      </div>
      <div className="flex flex-col gap-2 rounded-2xl border border-muted px-3 py-2">
        <ReviewRows
          rows={[
            ...rows,
            {
              label: t('pqReviewNetwork'),
              value: HEGOTA_DEVNET_1_DISPLAY_NAME,
            },
          ]}
        />
        <details className="text-body-sm border-t border-muted pt-2">
          <summary className="cursor-pointer text-alternative">
            {t('pqReviewDetails')}
          </summary>
          <div className="pt-2">
            <ReviewRows
              raw
              rows={[
                ...details,
                { label: 'Chain ID', value: String(chainId) },
                { label: 'Signature algorithm', value: 'leanSPHINCS:160-v1' },
              ]}
            />
          </div>
        </details>
      </div>
      {warning && (
        <div role="alert" className="text-body-sm font-medium">
          {warning}
        </div>
      )}
      <p
        className="text-body-xs text-alternative"
        style={{ fontSize: '0.8125rem', lineHeight: 1.4 }}
      >
        {notice}
      </p>
      {ready === false && (
        <WalletSigningPassword
          value={password}
          onChange={setPassword}
          disabled={busy}
        />
      )}
      {error && (
        <div role="alert" className="text-body-sm text-error-default">
          {t('pqReviewError')}
        </div>
      )}
      <Button
        disabled={busy || ready === undefined || (!ready && !password)}
        onClick={confirm}
        data-testid={testId}
      >
        {busy ? t('pqReviewSigning') : action}
      </Button>
    </div>
  );
}
