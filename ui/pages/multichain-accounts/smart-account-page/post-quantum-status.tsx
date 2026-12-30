import React, { useState } from 'react';
import { Icon, IconName, IconSize } from '@metamask/design-system-react';
import { useI18nContext } from '../../../hooks/useI18nContext';
import { QuantumShield } from '../../../components/multichain/account-overview/quantum-shield';
import { HEGOTA_DEVNET_1_DISPLAY_NAME } from '../../../../shared/constants/network';
import type { getRuntimeQuote } from '../../../store/actions';
import type { ManagementView } from './runtime-management';

type BackupStatus = NonNullable<
  Awaited<ReturnType<typeof getRuntimeQuote>>['backup']
>;
const backupLabels = {
  verified: 'pqStateVerified',
  stale: 'pqStateStale',
  missing: 'pqStateMissing',
  unchecked: 'pqStateUnchecked',
  unknown: 'pqStateUnknown',
} as const;
const actions = [
  ['backup', IconName.Download, 'pqStateSave'],
  ['restore', IconName.Upload, 'pqStateRestore'],
  ['keys', IconName.Key, 'pqStateDetails'],
] as const;

export function PostQuantumStatus({
  address,
  backup = 'unknown',
  onOpen,
}: {
  address: string;
  backup?: BackupStatus;
  onOpen: (view: ManagementView) => void;
}) {
  const t = useI18nContext();
  const [copy, setCopy] = useState<'pqStateCopied' | 'pqStateFail'>();
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopy('pqStateCopied');
    } catch {
      setCopy('pqStateFail');
    }
  }
  const needsRestore = backup === 'missing';
  const stale = backup === 'stale';
  const verified = backup === 'verified';
  const rows = [
    ['pqStateKey', t('pqStateProtected')],
    ['pqStateBackup', t(backupLabels[backup])],
    ['runtime', t('pqStateActive')],
  ] as const;
  return (
    <>
      <div
        data-testid="pq-account-status"
        className="runtime-setup__card flex flex-col items-center gap-2 text-center"
        style={{ background: 'var(--runtime-blush)', padding: '16px 12px' }}
      >
        <QuantumShield label={t('runtimePqTitle')} size={50} />
        <h2 className="text-heading-md">{t('runtimePqTitle')}</h2>
        <div className="flex flex-wrap items-center justify-center gap-2 text-body-sm text-alternative">
          <span>{HEGOTA_DEVNET_1_DISPLAY_NAME}</span> ·
          <button
            type="button"
            title={address}
            aria-label={t('pqStateCopy')}
            onClick={copyAddress}
            className="flex items-center gap-1 cursor-pointer"
          >
            {address.slice(0, 8)}…{address.slice(-6)}
            <Icon name={IconName.Copy} size={IconSize.Sm} />
          </button>
        </div>
        {copy && (
          <span role="status" className="text-body-xs">
            {t(copy)}
          </span>
        )}
      </div>
      <div className="runtime-setup__card" data-testid="pq-security">
        {rows.map(([label, value]) => (
          <div
            className="runtime-setup__row"
            key={label}
            style={{ minHeight: 42, padding: '10px 16px' }}
          >
            <span className="text-alternative">{t(label)}</span>
            <strong className="flex items-center gap-1">
              {label === 'runtime' ||
              (label === 'pqStateBackup' && verified) ? (
                <Icon
                  name={IconName.Check}
                  className="text-success-default"
                  size={IconSize.Sm}
                />
              ) : null}
              {value}
            </strong>
          </div>
        ))}
      </div>
      {(needsRestore || stale) && (
        <div className="runtime-setup__notice" role="status">
          {t(needsRestore ? 'pqStateEmptyHint' : 'pqStateStaleHint')}
        </div>
      )}
      <div className="runtime-setup__card">
        {actions.map(([view, icon, title]) => (
          <button
            type="button"
            className="runtime-setup__row w-full cursor-pointer hover:bg-background-default-hover"
            style={{ minHeight: 50, padding: '10px 14px' }}
            key={view}
            data-testid={`runtime-open-${view}`}
            onClick={() => onOpen(view)}
          >
            <span className="runtime-setup__tag">
              <Icon name={icon} size={IconSize.Md} />
            </span>
            <strong className="flex-1 text-left">{t(title)}</strong>
            <Icon
              name={IconName.ArrowRight}
              size={IconSize.Sm}
              className="text-icon-alternative"
            />
          </button>
        ))}
      </div>
      <p className="runtime-setup__caption text-center">{t('pqStateFoot')}</p>
    </>
  );
}
