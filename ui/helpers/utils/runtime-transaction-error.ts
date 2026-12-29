// Map known node errors to user-facing guidance without displaying raw requests.
export function runtimeTransactionError(message = '') {
  if (/insufficient funds|insufficient balance/iu.test(message)) {
    return 'runtimeFund';
  }
  if (/nonce|already known/iu.test(message)) {
    return 'pqTxNonce';
  }
  if (
    /underpriced|fee cap|base fee|priority fee|gas price|tip too low/iu.test(
      message,
    )
  ) {
    return 'pqTxFee';
  }
  if (/execution reverted/iu.test(message)) {
    return 'pqTxReverted';
  }
  return 'pqTxUnknown';
}
