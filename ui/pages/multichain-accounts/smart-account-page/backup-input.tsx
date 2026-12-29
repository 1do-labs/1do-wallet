import React, { useState } from 'react';
import { Icon, IconName, IconSize } from '@metamask/design-system-react';
import {
  BACKUP_LIMIT,
  encryptedBackup,
  parseEncryptedBackup,
} from '../../../../shared/lib/onedo-runtime/post-quantum-backup';
import { useI18nContext } from '../../../hooks/useI18nContext';

export type BackupSource = File | string;
const prefix = '1do-pq-v1:';

export function backupCode(json: string) {
  const canonical = encryptedBackup(parseEncryptedBackup(json));
  return prefix + Buffer.from(canonical, 'utf8').toString('base64');
}

export async function readBackup(source: BackupSource) {
  if (typeof source !== 'string' && source.size > BACKUP_LIMIT) {
    throw new Error('post_quantum_backup_too_large');
  }
  let text = (typeof source === 'string' ? source : await source.text()).trim();
  if (text.startsWith(prefix)) {
    const code = text.slice(prefix.length);
    if (code.length > 4 * Math.ceil(BACKUP_LIMIT / 3)) {
      throw new Error('post_quantum_backup_too_large');
    }
    const bytes = Buffer.from(code, 'base64');
    if (bytes.toString('base64') !== code) {
      throw new Error('invalid_post_quantum_backup');
    }
    text = bytes.toString('utf8');
  }
  // Formatting or field order may change on copy. Keep the ciphertext byte-for-byte.
  return encryptedBackup(parseEncryptedBackup(text));
}

export function backupError(error: unknown) {
  const message = String(error);
  if (message.includes('post_quantum_backup_too_large')) {
    return 'runtimeSize';
  }
  if (message.includes('post_quantum_backup_stale')) {
    return 'runtimeBackupStale';
  }
  if (message.includes('post_quantum_backup_conflict')) {
    return 'runtimeBackupConflict';
  }
  if (message.includes('post_quantum_backup_mismatch')) {
    return 'runtimeBackupMismatch';
  }
  if (
    /invalid_post_quantum|unsupported_post_quantum|duplicate_post_quantum|post_quantum_vault_empty/u.test(
      message,
    )
  ) {
    return 'runtimeBackupInvalid';
  }
  if (/password|decrypt/iu.test(message)) {
    return 'runtimeBackupPassword';
  }
  return undefined;
}

export function BackupInput({
  value,
  disabled,
  onChange,
  testId,
}: {
  value?: BackupSource;
  disabled: boolean;
  onChange: (value?: BackupSource, tooLarge?: boolean) => void;
  testId: string;
}) {
  const t = useI18nContext();
  const [paste, setPaste] = useState(false);
  return (
    <div className="runtime-backup">
      {paste ? (
        <label className="runtime-setup__password">
          {t('runtimeCodeLabel')}
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onChange={(event) =>
              onChange(event.target.value.trim() || undefined)
            }
          />
        </label>
      ) : (
        <label className="runtime-setup__file flex items-center justify-center gap-2">
          <Icon
            name={IconName.Upload}
            size={IconSize.Md}
            className="shrink-0"
          />
          <span
            className="min-w-0 truncate"
            title={value instanceof File ? value.name : undefined}
          >
            {value instanceof File ? value.name : t('runtimePick')}
          </span>
          <input
            type="file"
            accept=".json,application/json"
            aria-label={t('pqCheckBackup')}
            data-testid={testId}
            disabled={disabled}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file && file.size > BACKUP_LIMIT) {
                onChange(undefined, true);
              } else if (file) {
                onChange(file);
              }
            }}
          />
        </label>
      )}
      <button
        type="button"
        className="runtime-backup__switch"
        disabled={disabled}
        onClick={() => {
          setPaste(!paste);
          onChange();
        }}
      >
        {t(paste ? 'runtimePick' : 'runtimePaste')}
      </button>
    </div>
  );
}
