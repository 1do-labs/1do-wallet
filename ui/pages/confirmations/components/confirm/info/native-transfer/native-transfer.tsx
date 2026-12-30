import React from 'react';
import { TransactionMeta } from '@metamask/transaction-controller';
import {
  Box,
  Text,
  TextVariant,
  TextColor,
} from '@metamask/design-system-react';
import { isPqUpgrade } from '../../../../../../../shared/lib/onedo-runtime/frame-review';
import { useI18nContext } from '../../../../../../hooks/useI18nContext';
import { useConfirmContext } from '../../../../context/confirm';
import { SimulationDetails } from '../../../simulation-details';
import { AdvancedDetails } from '../shared/advanced-details/advanced-details';
import { GasFeesSection } from '../shared/gas-fees-section/gas-fees-section';
import NativeSendHeading from '../shared/native-send-heading/native-send-heading';
import { TokenDetailsSection } from '../token-transfer/token-details-section';
import { TransactionFlowSection } from '../token-transfer/transaction-flow-section';
import { useMaxValueRefresher } from '../hooks/useMaxValueRefresher';
import { OneDoTransactionClearSigningSection } from '../shared/onedo-clear-signing/onedo-clear-signing';

const NativeTransferInfo = () => {
  const { currentConfirmation: transactionMeta } =
    useConfirmContext<TransactionMeta>();
  useMaxValueRefresher();

  const t = useI18nContext();
  if (isPqUpgrade(transactionMeta)) {
    return (
      <>
        <Box
          padding={4}
          style={{
            borderRadius: 16,
            background: 'linear-gradient(110deg, #eab7c72b, #edc8d21a)',
          }}
        >
          <Text variant={TextVariant.HeadingSm}>{t('pqUpgradeActivity')}</Text>
          <Text
            variant={TextVariant.BodySm}
            style={{ overflowWrap: 'anywhere' }}
          >
            {transactionMeta.txParams.from}
          </Text>
          <Text variant={TextVariant.BodySm} color={TextColor.TextAlternative}>
            {t('pqUpgradeConfirmation')}
          </Text>
        </Box>
        <TokenDetailsSection />
        <GasFeesSection />
        <AdvancedDetails />
      </>
    );
  }
  const isWalletInitiated = transactionMeta.origin === 'metamask';
  return (
    <>
      <NativeSendHeading />
      <TransactionFlowSection />
      <SimulationDetails
        transaction={transactionMeta}
        isTransactionsRedesign
        hideDetails={isWalletInitiated}
      />
      <OneDoTransactionClearSigningSection />
      <TokenDetailsSection />
      <GasFeesSection />
      <AdvancedDetails />
    </>
  );
};

export default NativeTransferInfo;
