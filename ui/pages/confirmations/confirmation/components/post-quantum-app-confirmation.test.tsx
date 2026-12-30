import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { approvePostQuantumApp } from '../../../../store/actions';
import { PostQuantumAppConfirmation } from './post-quantum-app-confirmation';

jest.mock('../../../../hooks/useI18nContext', () => ({
  useI18nContext: () => (key: string) => {
    const en = jest.requireActual(
      '../../../../../app/_locales/en/messages.json',
    );
    return en[key]?.message ?? key;
  },
}));
jest.mock('../../../../store/actions', () => ({
  hasPostQuantumSigningSession: jest.fn(async () => false),
  approvePostQuantumApp: jest.fn(),
}));
const request = {
  kind: 'create-session',
  chainId: 702633016,
  wallet: '0x1111111111111111111111111111111111111111',
  keyEpoch: '3',
  accountPublicKey: `0x${'ab'.repeat(40)}`,
  terms: {
    payee: '0x2222222222222222222222222222222222222222',
    token: '0x0000000000000000000000000000000000000000',
    spendLimit: '100',
    sessionExpiresAt: '4102444800',
  },
} as const;
it('shows session permissions and requires explicit confirmation', async () => {
  jest.mocked(approvePostQuantumApp).mockResolvedValue(undefined);
  render(
    <PostQuantumAppConfirmation
      approvalId="id"
      origin="https://app.example"
      request={request}
    />,
  );
  expect(screen.getByText('https://app.example')).toBeInTheDocument();
  expect(screen.getByText(request.terms.payee)).toBeInTheDocument();
  expect(screen.getByText('0.0000000000000001 ETH')).toBeInTheDocument();
  expect(screen.getByText(/updated encrypted backup/u)).toBeInTheDocument();
  expect(approvePostQuantumApp).not.toHaveBeenCalled();
  fireEvent.change(await screen.findByLabelText('Wallet password'), {
    target: { value: 'test-password' },
  });
  fireEvent.click(screen.getByTestId('pq-app-confirm'));
  await waitFor(() =>
    expect(approvePostQuantumApp).toHaveBeenCalledWith('id', 'test-password'),
  );
  expect(screen.getByLabelText('Wallet password')).toHaveValue('');
});

it('uses the existing Clear Signing order rows and keeps raw amounts in details', async () => {
  const message = {
    erc20: '0x612Ec0b5Dda84e5E9Ef90E05029B892e3439CF6b',
    nativeAmount: '1000000000000000000',
    tokenAmount: '1000001',
    expiry: '4102444800',
    nonce: '0',
  };
  const typedData = {
    primaryType: 'NativeForTokenOrder',
    domain: {
      name: 'Dex Order on 1Do',
      version: '1',
      chainId: request.chainId,
      verifyingContract: request.wallet,
    },
    types: {
      NativeForTokenOrder: Object.keys(message).map((name) => ({
        name,
        type: name === 'erc20' ? 'address' : 'uint256',
      })),
    },
    message,
  };
  render(
    <PostQuantumAppConfirmation
      approvalId="dex"
      origin="https://app.example"
      request={{ ...request, kind: 'app', typedData }}
    />,
  );
  await screen.findByLabelText('Wallet password');
  expect(screen.getByText('Create Dex native order on 1Do')).toBeVisible();
  expect(screen.getByText('1 ETH')).toBeVisible();
  expect(screen.getByText('1.000001 tUSDC')).toBeVisible();
  expect(screen.getByText(message.nativeAmount)).not.toBeVisible();
  fireEvent.click(screen.getByText('Advanced details'));
  expect(screen.getByText(message.nativeAmount)).toBeVisible();
  expect(screen.getByText('ERC-7730')).toBeVisible();
});

it('does not offer signing on another network', async () => {
  render(
    <PostQuantumAppConfirmation
      approvalId="wrong-chain"
      origin="https://app.example"
      request={{ ...request, chainId: 11155111 }}
    />,
  );
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByTestId('pq-app-confirm')).not.toBeInTheDocument();
});
