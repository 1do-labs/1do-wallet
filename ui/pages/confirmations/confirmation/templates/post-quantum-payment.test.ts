import { providerErrors } from '@metamask/rpc-errors';
import postQuantumPayment from './post-quantum-payment';

it('serializes cancellation errors for the UI/background transport', () => {
  const rejectPendingApproval = jest.fn();
  const pending = {
    id: 'pq-approval',
    origin: 'https://merchant.example',
    requestData: {} as Parameters<
      typeof postQuantumPayment.getValues
    >[0]['requestData'],
  };
  const values = postQuantumPayment.getValues(pending, (key) => key, {
    rejectPendingApproval,
  });
  values.onCancel();
  const error = rejectPendingApproval.mock.calls[0][1];
  expect(rejectPendingApproval.mock.calls[0][0]).toBe(pending.id);
  expect(error).toMatchObject({
    code: 4001,
    message: providerErrors.userRejectedRequest().message,
  });
  expect(error).not.toBeInstanceOf(Error);
  expect(JSON.parse(JSON.stringify(error))).toMatchObject({ code: 4001 });
  expect(values.hideSubmitButton).toBe(true);
});
