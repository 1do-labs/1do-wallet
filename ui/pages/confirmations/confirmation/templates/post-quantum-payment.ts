import { providerErrors } from '@metamask/rpc-errors';
import type { PaymentApproval } from '../../../../../shared/lib/onedo-runtime/post-quantum-payment-rpc';

const postQuantumPayment = {
  getValues: (
    pending: { id: string; origin: string; requestData: PaymentApproval },
    t: (key: string) => string,
    actions: { rejectPendingApproval: (id: string, error: unknown) => unknown },
  ) => ({
    content: [
      {
        element: 'PostQuantumPaymentConfirmation',
        key: pending.id,
        props: {
          approvalId: pending.id,
          origin: pending.origin,
          payment: pending.requestData,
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

export default postQuantumPayment;
