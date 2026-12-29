import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  TransactionEnvelopeType,
  TransactionMeta,
  TransactionType,
} from '@metamask/transaction-controller';
import { Hex } from '@metamask/utils';
import { keccak256 } from 'viem';
import { runtimeManifestForChain } from '../../../../shared/lib/onedo-runtime/deployment-manifest';
import {
  isAccountUpgraded,
  EIP_7702_REVOKE_ADDRESS,
  getAccountDelegationAddress,
  getOneDo7702Delegate,
} from '../../../../shared/lib/eip7702-utils';
import {
  addTransactionAndRouteToConfirmationPage,
  getCode,
  verifyOneDoRuntimeDeployment,
} from '../../../store/actions';
import { selectDefaultRpcEndpointByChainId } from '../../../selectors';
import { useConfirmationNavigation } from './useConfirmationNavigation';

export function useEIP7702Account(
  {
    chainId,
    onRedirect,
    clientId,
  }: { chainId: Hex; onRedirect?: (id: string) => void; clientId?: string } = {
    chainId: '0x',
  },
) {
  const dispatch = useDispatch();
  const [transactionId, setTransactionId] = useState<string | undefined>();
  const { confirmations, navigateToId } = useConfirmationNavigation();
  const defaultRpcEndpoint = useSelector((state) =>
    selectDefaultRpcEndpointByChainId(state, chainId),
  ) ?? { defaultRpcEndpoint: {} };
  const networkClientId =
    clientId ??
    (defaultRpcEndpoint as { networkClientId: string }).networkClientId;

  const isRedirectPending = confirmations.some(
    (conf) => conf.id === transactionId,
  );

  const downgradeAccount = useCallback(
    async (address: Hex) => {
      const transactionMeta = (await dispatch(
        addTransactionAndRouteToConfirmationPage(
          {
            authorizationList: [
              {
                address: EIP_7702_REVOKE_ADDRESS,
              },
            ],
            from: address,
            to: address,
            type: TransactionEnvelopeType.setCode,
          },
          {
            networkClientId,
            type: TransactionType.revokeDelegation,
          },
        ),
      )) as unknown as TransactionMeta;

      if (!transactionMeta?.id) {
        throw new Error('Transaction ID is missing from transaction metadata');
      }

      setTransactionId(transactionMeta.id);
    },
    [dispatch, networkClientId],
  );

  const upgradeAccount = useCallback(
    async (address: Hex, upgradeContractAddress: Hex, publicKey?: string) => {
      const enrollment = runtimeManifestForChain(chainId).postQuantumDelegate;
      const isPq =
        enrollment &&
        upgradeContractAddress.toLowerCase() ===
          enrollment.address.toLowerCase();
      if (
        isPq &&
        (enrollment.account.toLowerCase() !== address.toLowerCase() ||
          enrollment.publicKey.toLowerCase() !== publicKey?.toLowerCase())
      ) {
        throw new Error('Post-quantum account or key mismatch');
      }
      const configuredDelegate = getOneDo7702Delegate(chainId);
      if (
        !isPq &&
        (!configuredDelegate ||
          configuredDelegate.toLowerCase() !==
            upgradeContractAddress.toLowerCase())
      ) {
        throw new Error('1Do smart accounts are not available on this network');
      }

      const deployment = await verifyOneDoRuntimeDeployment(networkClientId);
      if (deployment.status !== 'trusted') {
        throw new Error(
          deployment.status === 'unavailable'
            ? 'Unable to verify 1Do Runtime deployment'
            : '1Do Runtime deployment is not trusted on this network',
        );
      }

      const runtimeCode = await getCode(
        upgradeContractAddress,
        networkClientId,
      );
      if (!runtimeCode || runtimeCode === '0x') {
        throw new Error('1Do runtime is not deployed on this network');
      }
      if (isPq) {
        if (keccak256(runtimeCode as Hex) !== enrollment.codeHash) {
          throw new Error('Post-quantum implementation mismatch');
        }
        const existingCode = await getCode(address, networkClientId);
        if (existingCode !== '0x') {
          throw new Error('This test enrollment requires an undelegated EOA');
        }
      }

      const transactionMeta = (await dispatch(
        addTransactionAndRouteToConfirmationPage(
          {
            authorizationList: [
              {
                address: upgradeContractAddress,
              },
            ],
            from: address,
            to: address,
            type: TransactionEnvelopeType.setCode,
          },
          {
            networkClientId,
            type: TransactionType.batch,
          },
        ),
      )) as unknown as TransactionMeta;

      if (!transactionMeta?.id) {
        throw new Error('Transaction ID is missing from transaction metadata');
      }

      setTransactionId(transactionMeta.id);
    },
    [chainId, dispatch, networkClientId],
  );

  const isUpgraded = useCallback(
    async (address: Hex) => {
      return isAccountUpgraded(address, networkClientId, getCode);
    },
    [networkClientId],
  );

  const getDelegationAddress = useCallback(
    async (address: Hex) => {
      return getAccountDelegationAddress(address, networkClientId, getCode);
    },
    [networkClientId],
  );

  const getRuntimeDeploymentStatus = useCallback(async () => {
    return await verifyOneDoRuntimeDeployment(networkClientId);
  }, [networkClientId]);

  useEffect(() => {
    if (isRedirectPending && transactionId) {
      onRedirect?.(transactionId);
      navigateToId(transactionId);
    }
  }, [isRedirectPending, navigateToId, transactionId, onRedirect]);

  return {
    isUpgraded,
    getDelegationAddress,
    getRuntimeDeploymentStatus,
    downgradeAccount,
    upgradeAccount,
  };
}

export { EIP_7702_REVOKE_ADDRESS };
