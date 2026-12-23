import { providerErrors } from '@metamask/rpc-errors';
import type { PostQuantumAppApproval } from '../../../../../shared/lib/onedo-runtime/post-quantum-app-rpc';

const postQuantumApp = {
  getValues: (
    pending: {
      id: string;
      origin: string;
      requestData: PostQuantumAppApproval;
    },
    t: (key: string) => string,
    actions: { rejectPendingApproval: (id: string, error: unknown) => unknown },
  ) => ({
    content: [
      {
        element: 'PostQuantumAppConfirmation',
        key: pending.id,
        props: {
          approvalId: pending.id,
          origin: pending.origin,
          request: pending.requestData,
        },
      },
    ],
    hideSubmitButton: true,
    cancelText: t('cancel'),
    onCancel: () =>
      actions.rejectPendingApproval(
        pending.id,
        providerErrors.userRejectedRequest().serialize(),
      ),
  }),
};

export default postQuantumApp;
