import { ORIGIN_METAMASK } from '@metamask/controller-utils';
import type { TransactionMeta } from '@metamask/transaction-controller';
import { CHAIN_IDS } from '../../../../shared/constants/network';

// Internal migration quotes carry the block base fee in hex wei separately
// from the request's EIP-1559 caps. Never infer one from a dapp's calldata.
export function hasRuntimeFeeQuote(tx?: TransactionMeta) {
  return Boolean(
    tx?.origin === ORIGIN_METAMASK &&
      tx.chainId === CHAIN_IDS.HEGOTA_DEVNET_1 &&
      tx.txParams?.maxFeePerGas &&
      tx.txParams.maxPriorityFeePerGas &&
      tx.txParams.gas &&
      tx.gasLimitNoBuffer &&
      /^0x[0-9a-f]+$/iu.test(tx.estimatedBaseFee ?? ''),
  );
}
