import type { TransactionMeta } from '@metamask/transaction-controller';

import { toFunctionSelector } from 'viem';
import { ORIGIN_METAMASK } from '../../constants/app';
import { PQ_SIGNATURE_BYTES } from './post-quantum';
import template from './pq-migration-template.json';

export type FrameMeta = TransactionMeta & { oneDoFrame?: 'enroll' | 'execute' };

const migrationSelector = toFunctionSelector(
  'migrate(bytes20,bytes20,uint256,bytes)',
);
// Four argument words, proof length and the ABI-padded signature.
const migrationDataLength =
  migrationSelector.length + (5 + Math.ceil(PQ_SIGNATURE_BYTES / 32)) * 64;

// Match only wallet-originated, zero-value upgrades. A retry after the
// migrator was installed no longer includes an authorization tuple.
export function isPqUpgrade(tx: FrameMeta) {
  const p = tx.txParams;
  if (
    tx.origin !== ORIGIN_METAMASK ||
    Number(tx.chainId) !== template.chainId ||
    !p?.from ||
    p.from.toLowerCase() !== p.to?.toLowerCase() ||
    !/^0x0+$/iu.test(p.value ?? '0x0')
  ) {
    return false;
  }
  if (tx.oneDoFrame === 'enroll') {
    return !p.authorizationList?.length;
  }
  const auth = p.authorizationList;
  // migrate(bytes20,bytes20,uint256,bytes) with the padded STANDARD proof.
  return (
    !tx.oneDoFrame &&
    (!auth?.length ||
      (auth.length === 1 &&
        auth[0].address?.toLowerCase() === template.migrator.toLowerCase())) &&
    p.data?.length === migrationDataLength &&
    p.data.toLowerCase().startsWith(migrationSelector)
  );
}

export function frameReview(tx: FrameMeta) {
  const p = tx.txParams;
  return JSON.stringify([
    tx.id,
    tx.chainId,
    tx.networkClientId,
    tx.origin,
    tx.oneDoFrame,
    p.from,
    p.to,
    p.data,
    p.value,
    p.gas,
    p.maxFeePerGas,
    p.maxPriorityFeePerGas,
    p.gasPrice,
    p.nonce,
  ]);
}
