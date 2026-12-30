import React from 'react';
import { zeroAddress } from 'viem';
import { approvePostQuantumPayment } from '../../../../store/actions';
import { useI18nContext } from '../../../../hooks/useI18nContext';
import {
  paymentWithEpoch,
  type PaymentApproval,
} from '../../../../../shared/lib/onedo-runtime/post-quantum-payment-rpc';
import { buildPostQuantumPaymentAuthorization } from '../../../../../shared/lib/onedo-runtime/post-quantum-payment';
import { getOneDoClearSigningForPayload } from '../../utils/onedo-clear-signing';
import { localExpiry, PostQuantumReview } from './post-quantum-review';

function paymentInfo(payment: PaymentApproval) {
  try {
    const { typedData } = buildPostQuantumPaymentAuthorization(
      paymentWithEpoch(payment, BigInt(payment.keyEpoch)),
    );
    return getOneDoClearSigningForPayload(typedData, payment.wallet);
  } catch {
    return undefined;
  }
}

export function PostQuantumPaymentConfirmation({
  approvalId,
  origin,
  payment,
}: {
  approvalId: string;
  origin: string;
  payment: PaymentApproval;
}) {
  const t = useI18nContext();
  const info = React.useMemo(() => paymentInfo(payment), [payment]);
  const nft = payment.purpose === 'gift';
  const packet = payment.purpose === 'redpacket';
  const headline = info?.rows.find((item) =>
    nft ? item.label === 'Token ID' : item.valueType === 'tokenAmount',
  );
  if (!info || !headline) {
    return <div role="alert">{t('pqReviewInvalid')}</div>;
  }
  const bearer = payment.to.toLowerCase() === zeroAddress;
  const [title, action] = {
    gift: ['pqReviewGift', 'pqReviewSignGift'],
    redpacket: ['pqReviewRedpacket', 'pqReviewSignPacket'],
    payment: ['pqReviewPayment', 'pqReviewSign'],
  }[payment.purpose ?? 'payment'];
  const rows = [
    { label: t('pqReviewTo'), value: bearer ? t('pqReviewClaim') : payment.to },
    { label: t('pqReviewFrom'), value: payment.wallet },
    ...(payment.asset.toLowerCase() === zeroAddress
      ? []
      : [
          {
            label: t(nft ? 'pqReviewNFT' : 'pqReviewAsset'),
            value: payment.asset,
          },
        ]),
    { label: t('pqReviewExpires'), value: localExpiry(payment.deadline, t) },
  ];
  const details = [
    { label: 'From', value: payment.wallet },
    { label: 'To', value: payment.to },
    { label: 'Asset contract', value: payment.asset },
    {
      label: nft ? 'NFT token ID' : 'Amount in smallest units',
      value: payment.value,
    },
    { label: 'Payment nonce', value: payment.nonce },
    {
      label: 'Expires (UTC)',
      value:
        info.rows.find((item) => item.label === 'Expires')?.value ??
        payment.deadline,
    },
    { label: 'Key epoch', value: payment.keyEpoch },
    { label: 'ERC-7730', value: info.descriptorId },
  ];
  return (
    <PostQuantumReview
      key={approvalId}
      approvalId={approvalId}
      origin={origin}
      chainId={payment.chainId}
      title={t(title)}
      headline={
        nft ? { label: 'NFT', value: `NFT #${headline.value}` } : headline
      }
      rows={rows}
      details={details}
      notice={t(nft || packet ? 'pqReviewGiftNotice' : 'pqReviewNotice')}
      warning={bearer ? t('pqReviewClaimWarning') : undefined}
      action={t(action)}
      approve={approvePostQuantumPayment}
      testId="pq-payment-confirm"
    />
  );
}
