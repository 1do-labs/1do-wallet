import type { TransactionMeta } from '@metamask/transaction-controller';

export type FrameMeta = TransactionMeta & { oneDoFrame?: 'enroll' | 'execute' };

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
