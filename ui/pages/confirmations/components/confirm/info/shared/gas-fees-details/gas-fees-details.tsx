import { TransactionMeta } from '@metamask/transaction-controller';
import React from 'react';
import { useSelector } from 'react-redux';
import { useI18nContext } from '../../../../../../../hooks/useI18nContext';
import { selectConfirmationAdvancedDetailsOpen } from '../../../../../selectors/preferences';
import { useConfirmContext } from '../../../../../context/confirm';
import { useFeeCalculations } from '../../hooks/useFeeCalculations';
import { EditGasFeesRow } from '../edit-gas-fees-row/edit-gas-fees-row';
import { GasFeesRow } from '../gas-fees-row/gas-fees-row';
import { useAutomaticGasFeeTokenSelect } from '../../../../../hooks/useAutomaticGasFeeTokenSelect';
import { hasRuntimeFeeQuote } from '../../../../../utils/runtime-fees';
import { useEstimationFailed } from '../../../../../hooks/gas/useEstimationFailed';

export const GasFeesDetails = (): JSX.Element | null => {
  const t = useI18nContext();
  useAutomaticGasFeeTokenSelect();

  const { currentConfirmation: transactionMeta } =
    useConfirmContext<TransactionMeta>();

  const {
    estimatedFeeFiat,
    estimatedFeeFiatWith18SignificantDigits,
    estimatedFeeNative,
    maxFeeFiat,
    maxFeeFiatWith18SignificantDigits,
    maxFeeNative,
  } = useFeeCalculations(transactionMeta);

  const showAdvancedDetails = useSelector(
    selectConfirmationAdvancedDetailsOpen,
  );

  const estimationFailed = useEstimationFailed();
  const runtimeQuote = hasRuntimeFeeQuote(transactionMeta);

  if (!transactionMeta?.txParams) {
    return null;
  }

  return (
    <>
      <EditGasFeesRow
        fiatFee={estimatedFeeFiat}
        fiatFeeWith18SignificantDigits={estimatedFeeFiatWith18SignificantDigits}
        nativeFee={estimatedFeeNative}
      />
      {(showAdvancedDetails || runtimeQuote) &&
        !transactionMeta.selectedGasFeeToken &&
        !transactionMeta.isGasFeeSponsored &&
        !estimationFailed && (
          <GasFeesRow
            data-testid="gas-fee-details-max-fee"
            label={t('maxFee')}
            tooltipText={t('maxFeeTooltip')}
            fiatFee={maxFeeFiat}
            fiatFeeWith18SignificantDigits={maxFeeFiatWith18SignificantDigits}
            nativeFee={runtimeQuote ? `${maxFeeNative} ETH` : maxFeeNative}
          />
        )}
    </>
  );
};
