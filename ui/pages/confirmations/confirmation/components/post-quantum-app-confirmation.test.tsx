import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { approvePostQuantumApp } from '../../../../store/actions';
import { PostQuantumAppConfirmation } from './post-quantum-app-confirmation';

jest.mock('../../../../store/actions', () => ({
  approvePostQuantumApp: jest.fn(),
}));
const request = {
  kind: 'create-session',
  chainId: 705632405,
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
  expect(screen.getByText('100')).toBeInTheDocument();
  expect(screen.getByText(/updated encrypted backup/u)).toBeInTheDocument();
  expect(approvePostQuantumApp).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Wallet password'), {
    target: { value: 'test-password' },
  });
  fireEvent.click(screen.getByTestId('pq-app-confirm'));
  await waitFor(() =>
    expect(approvePostQuantumApp).toHaveBeenCalledWith('id', 'test-password'),
  );
  expect(screen.getByLabelText('Wallet password')).toHaveValue('');
});
