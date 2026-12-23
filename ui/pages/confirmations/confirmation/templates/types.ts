import { ApprovalType } from '@metamask/controller-utils';
import { PQ_APP_APPROVAL } from '../../../../../shared/lib/onedo-runtime/post-quantum-app-rpc';
import { PQ_PAYMENT_APPROVAL } from '../../../../../shared/lib/onedo-runtime/post-quantum-payment-rpc';

export const TEMPLATED_CONFIRMATION_APPROVAL_TYPES: string[] = [
  PQ_PAYMENT_APPROVAL,
  PQ_APP_APPROVAL,
  ApprovalType.SwitchEthereumChain,
  ApprovalType.ResultSuccess,
  ApprovalType.ResultError,
];
