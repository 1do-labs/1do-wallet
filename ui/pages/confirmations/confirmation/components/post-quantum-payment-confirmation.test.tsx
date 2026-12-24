import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { approvePostQuantumPayment } from '../../../../store/actions';
import { PostQuantumPaymentConfirmation } from './post-quantum-payment-confirmation';

jest.mock('../../../../store/actions', () => ({
  approvePostQuantumPayment: jest.fn(),
}));
const payment = {
  chainId: 705632405,
  wallet: '0x1111111111111111111111111111111111111111',
  asset: '0x0000000000000000000000000000000000000000',
  to: '0x2222222222222222222222222222222222222222',
  value: '123',
  nonce: '0',
  deadline: '4102444800',
  keyEpoch: '0',
  publicKey: `0x${'12'.repeat(40)}`,
} as const;
it('displays the payment and requires explicit password confirmation', async () => {
  jest.mocked(approvePostQuantumPayment).mockResolvedValue();
  render(
    <PostQuantumPaymentConfirmation
      approvalId="id"
      origin="https://pay.example"
      payment={payment}
    />,
  );
  expect(screen.getByText('https://pay.example')).toBeInTheDocument();
  expect(screen.getByText(payment.wallet)).toBeInTheDocument();
  expect(screen.getByText(payment.to)).toBeInTheDocument();
  expect(screen.getByText('123')).toBeInTheDocument();
  expect(approvePostQuantumPayment).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Wallet password'), {
    target: { value: 'test-password' },
  });
  fireEvent.click(screen.getByTestId('pq-payment-confirm'));
  await waitFor(() =>
    expect(approvePostQuantumPayment).toHaveBeenCalledWith(
      'id',
      'test-password',
    ),
  );
  expect(screen.getByLabelText('Wallet password')).toHaveValue('');
});
it('renders a far-future deadline without crashing', () => {
  render(
    <PostQuantumPaymentConfirmation
      approvalId="id"
      origin="https://pay.example"
      payment={{ ...payment, deadline: (2n ** 256n - 1n).toString() }}
    />,
  );
  expect(screen.getByText(/seconds since Unix epoch/u)).toBeInTheDocument();
});

for (const purpose of ['gift', 'redpacket'] as const) {
  it(`shows the ${purpose} type and bearer warning`, () => {
    jest.mocked(approvePostQuantumPayment).mockClear();
    render(
      <PostQuantumPaymentConfirmation
        approvalId="id"
        origin="https://claims.example"
        payment={{ ...payment, purpose, to: payment.asset }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Anyone holding the claim link',
    );
    expect(
      screen.getByText(
        purpose === 'gift' ? 'NFT token ID' : 'Amount in smallest units',
      ),
    ).toBeInTheDocument();
    expect(approvePostQuantumPayment).not.toHaveBeenCalled();
  });
}
