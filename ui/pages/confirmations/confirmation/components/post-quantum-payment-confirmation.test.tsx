import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  hasPostQuantumSigningSession,
  approvePostQuantumPayment,
} from '../../../../store/actions';
import { PostQuantumPaymentConfirmation } from './post-quantum-payment-confirmation';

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
  approvePostQuantumPayment: jest.fn(),
}));
const payment = {
  chainId: 702633016,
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
  expect(screen.getByText('0.000000000000000123 ETH')).toBeInTheDocument();
  expect(approvePostQuantumPayment).not.toHaveBeenCalled();
  fireEvent.change(await screen.findByLabelText('Wallet password'), {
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
it('renders a far-future deadline without crashing', async () => {
  render(
    <PostQuantumPaymentConfirmation
      approvalId="id"
      origin="https://pay.example"
      payment={{ ...payment, deadline: (2n ** 256n - 1n).toString() }}
    />,
  );
  await screen.findByLabelText('Wallet password');
  expect(screen.getByText(/seconds since Unix epoch/u)).toBeInTheDocument();
});

for (const purpose of ['gift', 'redpacket'] as const) {
  it(`shows the ${purpose} type and bearer warning`, async () => {
    jest.mocked(approvePostQuantumPayment).mockClear();
    render(
      <PostQuantumPaymentConfirmation
        approvalId="id"
        origin="https://claims.example"
        payment={{ ...payment, asset: payment.to, purpose, to: payment.asset }}
      />,
    );
    await screen.findByLabelText('Wallet password');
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

it('shows exact ETH, human labels and full addresses on demand', async () => {
  render(
    <PostQuantumPaymentConfirmation
      approvalId="p"
      origin="https://app.1do.io"
      payment={{ ...payment, value: '1000000000000000000' }}
    />,
  );
  expect(screen.getByText('1 ETH')).toBeVisible();
  expect(screen.getByText('Amount in smallest units')).not.toBeVisible();
  expect(screen.getByTestId('pq-payment-confirm')).toBeDisabled();
  expect(await screen.findByLabelText('Wallet password')).toHaveAttribute(
    'type',
    'password',
  );
  fireEvent.click(screen.getByLabelText('Show password'));
  expect(screen.getByLabelText('Wallet password')).toHaveAttribute(
    'type',
    'text',
  );
  fireEvent.click(screen.getByTitle(payment.to));
  expect(screen.getByTitle(payment.to)).toHaveTextContent(payment.to);
  fireEvent.click(screen.getByText('Advanced details'));
  expect(screen.getByText('1000000000000000000')).toBeVisible();
});
it.each([
  ['0x612Ec0b5Dda84e5E9Ef90E05029B892e3439CF6b', '1.000001 tUSDC'],
  ['0x215AEE46587D167C6FBaEAA6ec62d2178F37ca97', '1.000001 tUSDT'],
  ['0x6D3155BE4b640A56e3Ec9f233edEA5BFC8661505', '0.000000000001000001 1DO'],
  ['0x3333333333333333333333333333333333333333', '1000001 raw units'],
] as const)('formats only recognized assets for %s', async (asset, amount) => {
  render(
    <PostQuantumPaymentConfirmation
      approvalId="p"
      origin="https://app.1do.io"
      payment={{ ...payment, asset, value: '1000001' }}
    />,
  );
  await screen.findByLabelText('Wallet password');
  expect(screen.getByText(amount)).toBeVisible();
  expect(screen.getByTitle(asset)).toBeVisible();
});

it('needs only a deliberate click in an unlocked signing session', async () => {
  jest.mocked(hasPostQuantumSigningSession).mockResolvedValueOnce(true);
  jest.mocked(approvePostQuantumPayment).mockClear();
  render(
    <PostQuantumPaymentConfirmation
      approvalId="ok"
      origin="https://pay.example"
      payment={payment}
    />,
  );
  const confirm = screen.getByTestId('pq-payment-confirm');
  await waitFor(() => expect(confirm).toBeEnabled());
  expect(screen.queryByLabelText('Wallet password')).not.toBeInTheDocument();
  expect(approvePostQuantumPayment).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(approvePostQuantumPayment).toHaveBeenCalledWith('ok', ''),
  );
});
