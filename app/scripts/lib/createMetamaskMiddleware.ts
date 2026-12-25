import { createWalletMiddleware } from '@metamask/eth-json-rpc-middleware';
import {
  asLegacyMiddleware,
  createScaffoldMiddleware,
  JsonRpcEngineV2,
} from '@metamask/json-rpc-engine/v2';

import {
  createPendingNonceMiddleware,
  createPendingTxMiddleware,
  type GetPendingNonce,
  type GetPendingTransactionByHash,
} from './middleware/pending';
import { createOneDoWalletMiddleware } from './middleware/onedo-clear-signing';

type Options = Parameters<typeof createWalletMiddleware>[0] & {
  version: string;
  getPendingNonce: GetPendingNonce;
  getPendingTransactionByHash: GetPendingTransactionByHash;
};

export default function createMetamaskMiddleware({
  version,
  getAccounts,
  processTransaction,
  processTypedMessage,
  processTypedMessageV3,
  processTypedMessageV4,
  processPersonalMessage,
  processDecryptMessage,
  processEncryptionPublicKey,
  getPendingNonce,
  getPendingTransactionByHash,
}: Options) {
  const engine = JsonRpcEngineV2.create({
    middleware: [
      /* eslint-disable @typescript-eslint/naming-convention */
      createScaffoldMiddleware({
        eth_syncing: false,
        web3_clientVersion: `1Do/v${version}`,
      }),
      /* eslint-enable @typescript-eslint/naming-convention */
      createOneDoWalletMiddleware({
        getAccounts,
        processTransaction,
        processTypedMessage,
        processTypedMessageV3,
        processTypedMessageV4,
        processPersonalMessage,
        processDecryptMessage,
        processEncryptionPublicKey,
      }),
      createPendingNonceMiddleware({ getPendingNonce }),
      createPendingTxMiddleware({ getPendingTransactionByHash }),
    ],
  });
  return asLegacyMiddleware(engine);
}
