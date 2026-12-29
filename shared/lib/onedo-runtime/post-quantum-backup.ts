// SPDX-License-Identifier: MIT OR Apache-2.0
const backupFormat = '1do-lean-sphincs-encrypted-backup';
export const BACKUP_LIMIT = 5_000_000;

export function encryptedBackup(encryptedVault: string) {
  return JSON.stringify({ format: backupFormat, version: 1, encryptedVault });
}

export function parseEncryptedBackup(text: string): string {
  if (
    text.length > BACKUP_LIMIT ||
    new TextEncoder().encode(text).length > BACKUP_LIMIT
  ) {
    throw new Error('post_quantum_backup_too_large');
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('invalid_post_quantum_backup');
  }
  if (
    data?.format !== backupFormat ||
    data.version !== 1 ||
    typeof data.encryptedVault !== 'string' ||
    !data.encryptedVault
  ) {
    throw new Error('invalid_post_quantum_backup');
  }
  return data.encryptedVault;
}
