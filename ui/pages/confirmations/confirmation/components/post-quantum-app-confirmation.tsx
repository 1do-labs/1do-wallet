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
import { approvePostQuantumApp } from '../../../../store/actions';
import {
  appApprovalRows,
  type PostQuantumAppApproval,
} from '../../../../../shared/lib/onedo-runtime/post-quantum-app-rpc';

/**
 * Show the exact business request held by the wallet approval service.
 * @param options0
 * @param options0.approvalId
 * @param options0.origin
 * @param options0.request
 */
export function PostQuantumAppConfirmation({
  approvalId,
  origin,
  request,
}: {
  approvalId: string;
  origin: string;
  request: PostQuantumAppApproval;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = [
    ['Website', origin],
    ['Network', 'Hegotá Devnet-0'],
    ['Signature algorithm', 'leanSPHINCS:160-v1'],
    ...appApprovalRows(request),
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
      await approvePostQuantumApp(approvalId, credential);
    } catch {
      setError(
        'Authorization failed. Check the password, bound key, network and request validity.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box flexDirection={BoxFlexDirection.Column} gap={3} padding={4}>
      <Text variant={TextVariant.HeadingSm}>
        Confirm post-quantum authorization
      </Text>
      {rows.map(([label, value]) => (
        <Box key={label}>
          <Text>{label}</Text>
          <Text style={{ overflowWrap: 'anywhere' }}>{value}</Text>
        </Box>
      ))}
      <Text>
        The website can submit this authorization. Each signing attempt consumes
        a signing request.
      </Text>
      <Text>
        Token amounts use the smallest unit. Timestamps use Unix seconds. Check
        the account and asset addresses.
      </Text>
      {request.kind === 'create-session' && (
        <Text>
          A new session key will be stored in the encrypted wallet. Export an
          updated encrypted backup after creating the session.
        </Text>
      )}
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
        data-testid="pq-app-confirm"
      >
        {busy ? 'Signing…' : 'Authorize'}
      </Button>
    </Box>
  );
}
