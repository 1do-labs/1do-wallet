import type { PostQuantumAppApproval } from '../../../../../shared/lib/onedo-runtime/post-quantum-app-rpc';
import postQuantumApp from './post-quantum-app';

it('cancels without signing or resolving a signature', () => {
  const rejectPendingApproval = jest.fn();
  const values = postQuantumApp.getValues(
    {
      id: 'id',
      origin: 'https://app.example',
      requestData: {} as PostQuantumAppApproval,
    },
    (key) => key,
    { rejectPendingApproval },
  );
  expect(values.hideSubmitButton).toBe(true);
  values.onCancel();
  expect(rejectPendingApproval).toHaveBeenCalledWith(
    'id',
    expect.objectContaining({
      code: 4001,
      message: 'User rejected the request.',
    }),
  );
});
