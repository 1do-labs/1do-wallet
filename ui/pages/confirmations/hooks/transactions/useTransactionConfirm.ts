import { TransactionMeta } from '@metamask/transaction-controller';
import { cloneDeep } from 'lodash';
import { useCallback, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { getErrorMessage } from '../../../../../shared/lib/error';
import { getCustomNonceValue } from '../../../../selectors';
import { useConfirmContext } from '../../context/confirm';
import { getRedirectAfterDefaultPage } from '../../../../ducks/history/history';
import { MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE } from '../../../../helpers/constants/routes';
import { runtimeTransactionError } from '../../../../helpers/utils/runtime-transaction-error';
import { useI18nContext } from '../../../../hooks/useI18nContext';
import { showAlert, updateAndApproveTx } from '../../../../store/actions';
import {
  isHardwareWalletError,
  isUserRejectedHardwareWalletError,
  useHardwareWalletError,
} from '../../../../contexts/hardware-wallets';

export function useTransactionConfirm() {
  const dispatch = useDispatch();
  const { showErrorModal } = useHardwareWalletError();
  const t = useI18nContext();
  const redirect = useSelector(getRedirectAfterDefaultPage);
  const customNonceValue = useSelector(getCustomNonceValue);
  const { currentConfirmation: transactionMeta } =
    useConfirmContext<TransactionMeta>();

  const newTransactionMeta = useMemo(
    () => cloneDeep(transactionMeta),
    [transactionMeta],
  );

  const onTransactionConfirm = useCallback(async (): Promise<boolean> => {
    newTransactionMeta.customNonceValue = customNonceValue;

    try {
      await dispatch(updateAndApproveTx(newTransactionMeta, true, ''));
      return true;
    } catch (error) {
      if (!isHardwareWalletError(error)) {
        // The approval thunk returns home on failure, even if no transaction
        // was published. Surface the reason for this specific Runtime request.
        if (
          redirect?.shouldRedirect &&
          redirect.path?.startsWith(
            `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/`,
          ) &&
          new URLSearchParams(redirect.path.split('?')[1]).get('deployment') ===
            newTransactionMeta.id
        ) {
          const message = getErrorMessage(error);
          dispatch(showAlert(t(runtimeTransactionError(message))));
          return false;
        }
        throw error;
      }
      if (isUserRejectedHardwareWalletError(error)) {
        // User intentionally rejected on device; do not show hardware error modal.
        return false;
      }
      showErrorModal(error);
      return false;
    }
  }, [
    newTransactionMeta,
    customNonceValue,
    dispatch,
    redirect,
    showErrorModal,
    t,
  ]);

  return {
    onTransactionConfirm,
  };
}
