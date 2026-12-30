import React from 'react';
import { zeroAddress } from 'viem';
import { approvePostQuantumApp } from '../../../../store/actions';
import { useI18nContext } from '../../../../hooks/useI18nContext';
import {
  appApprovalRows,
  type PostQuantumAppApproval,
} from '../../../../../shared/lib/onedo-runtime/post-quantum-app-rpc';
import {
  getOneDoClearSigningForPayload,
  tokenAmountRow,
  type OneDoClearSigningRow,
} from '../../utils/onedo-clear-signing';
import { localExpiry, PostQuantumReview } from './post-quantum-review';

export function PostQuantumAppConfirmation({
  approvalId,
  origin,
  request,
}: {
  approvalId: string;
  origin: string;
  request: PostQuantumAppApproval;
}) {
  const t = useI18nContext();
  const account = { label: t('pqReviewAccount'), value: request.wallet };
  const details = appApprovalRows(request).map(([label, value]) => ({
    label,
    value,
  }));
  let title = t('pqReviewApp');
  let headline: OneDoClearSigningRow | undefined;
  let rows: OneDoClearSigningRow[] = [account];
  if (request.kind === 'app') {
    const info = getOneDoClearSigningForPayload(
      request.typedData,
      request.wallet,
    );
    if (info) {
      title = info.title;
      rows = info.rows;
      details.push({ label: 'ERC-7730', value: info.descriptorId });
      for (const item of info.advancedRows ?? []) {
        if (item.valueType === 'address') {
          rows.push(item);
        }
      }
    } else {
      rows = details;
    }
  } else if (
    request.kind === 'create-session' ||
    request.kind === 'sign-session'
  ) {
    const terms =
      request.kind === 'create-session' ? request.terms : request.grant;
    const limit = tokenAmountRow(
      t('pqReviewSpend'),
      terms.spendLimit,
      terms.token,
    );
    title = t(
      request.kind === 'create-session' ? 'pqReviewSpend' : 'pqReviewTotal',
    );
    headline =
      request.kind === 'create-session'
        ? limit
        : tokenAmountRow(title, request.newTotalPaid, terms.token);
    rows.push({ label: t('pqReviewPayee'), value: terms.payee });
    if (request.kind === 'sign-session') {
      rows.push(limit, {
        label: t('pqReviewSession'),
        value: request.grant.sessionKey,
      });
    }
    if (terms.token !== zeroAddress) {
      rows.push({ label: t('pqReviewAsset'), value: terms.token });
    }
    rows.push({
      label: t('pqReviewExpires'),
      value: localExpiry(terms.sessionExpiresAt, t),
    });
  } else {
    if (request.kind === 'revoke-session') {
      title = t('pqReviewRevoke');
      rows.push({ label: t('pqReviewSessionId'), value: request.sessionId });
    } else {
      if (request.kind === 'set-app-enabled') {
        title = t(request.enabled ? 'pqReviewEnable' : 'pqReviewDisable');
      }
      rows.push(
        ...details.filter(
          ({ label }) =>
            ![
              'Account',
              'Operation',
              'Key epoch',
              'Expires at',
              'Order nonce',
              'Order hash',
            ].includes(label),
        ),
      );
    }
    rows.push({
      label: t('pqReviewExpires'),
      value: localExpiry(request.deadline, t),
    });
  }
  return (
    <PostQuantumReview
      key={approvalId}
      approvalId={approvalId}
      origin={origin}
      chainId={request.chainId}
      title={title}
      headline={headline}
      rows={rows}
      details={details}
      notice={t('pqReviewAppNotice')}
      warning={
        request.kind === 'create-session' ? t('pqReviewBackup') : undefined
      }
      action={t(
        request.kind === 'create-session'
          ? 'pqReviewGrant'
          : 'pqReviewAuthorize',
      )}
      approve={approvePostQuantumApp}
      testId="pq-app-confirm"
    />
  );
}
