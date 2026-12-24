import React, { useState } from 'react';

import {
  Box,
  BoxFlexDirection,
  Button,
  Text,
  TextVariant,
} from '@metamask/design-system-react';

import {
  TextField,
  TextFieldType,
} from '../../../../components/component-library';

import { approvePostQuantumPayment } from '../../../../store/actions';

import type { PaymentApproval } from '../../../../../shared/lib/onedo-runtime/post-quantum-payment-rpc';

/**
 * Render the exact structured payment held by the background approval service.
 *
 * @param props - Wallet-owned approval details.
 *
 * @param props.approvalId - Pending request identifier.
 *
 * @param props.origin - Requesting website origin.
 *
 * @param props.payment - Validated on-chain payment fields.
 *
 */

export function PostQuantumPaymentConfirmation({
  approvalId,
  origin,
  payment,
}: {
  approvalId: string;
  origin: string;
  payment: PaymentApproval;
}) {
  const [password, setPassword] = useState('');

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState('');

  const nft = payment.purpose === 'gift';
  const bearer = /^0x0{40}$/iu.test(payment.to);
  const transferLabel = payment.purpose
    ? ({ gift: 'NFT gift', redpacket: 'redpacket' } as const)[payment.purpose]
    : 'payment';
  const rows = [
    ['Authorization', transferLabel],
    ['Website', origin],
    ['Network', `Hegotá Devnet-0 (${payment.chainId})`],

    ['Paying account', payment.wallet],
    ['Recipient', bearer ? 'Anyone holding the claim link' : payment.to],

    ['Asset contract (zero address means ETH)', payment.asset],

    [nft ? 'NFT token ID' : 'Amount in smallest units', payment.value],
    ['Payment nonce', payment.nonce],

    [
      'Expires at (UTC)',
      BigInt(payment.deadline) <= 8640000000000n
        ? new Date(Number(payment.deadline) * 1000).toISOString()
        : `${payment.deadline} seconds since Unix epoch`,
    ],

    ['Key epoch', payment.keyEpoch],
    ['Signature algorithm', 'leanSPHINCS:160-v1'],
  ];

  const confirm = async () => {
    if (busy || !password) {
      return;
    }

    setBusy(true);

    setError('');

    const credential = password;

    setPassword('');

    try {
      await approvePostQuantumPayment(approvalId, credential);
    } catch {
      setError(
        'Payment was not signed. Check the password, bound key, network, and payment expiry.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box flexDirection={BoxFlexDirection.Column} gap={3} padding={4}>
      <Text variant={TextVariant.HeadingSm}>
        Confirm post-quantum {transferLabel}
      </Text>

      {rows.map(([label, value]) => (
        <Box key={label}>
          <Text>{label}</Text>
          <Text style={{ overflowWrap: 'anywhere' }}>{value}</Text>
        </Box>
      ))}

      {bearer && (
        <div role="alert">
          <Text>
            Anyone holding the claim link can receive this asset. Share it only
            with the intended recipient.
          </Text>
        </div>
      )}
      <Text>
        The website can submit this payment after signing. A signing request is
        consumed even if settlement fails.
      </Text>

      <TextField
        type={TextFieldType.Password}
        value={password}
        disabled={busy}
        inputProps={{ 'aria-label': 'Wallet password' }}
        autoComplete={false}
        onChange={(event) => setPassword(event.target.value)}
      />

      {error && (
        <div role="alert">
          <Text>{error}</Text>
        </div>
      )}

      <Button
        disabled={busy || !password}
        onClick={confirm}
        data-testid="pq-payment-confirm"
      >
        {busy ? 'Signing…' : `Sign ${transferLabel}`}
      </Button>
    </Box>
  );
}
