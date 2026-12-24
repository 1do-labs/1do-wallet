import type { PendingJsonRpcResponse } from '@metamask/utils';
import type {
  JsonRpcEngineEndCallback,
  JsonRpcEngineNextCallback,
} from '@metamask/json-rpc-engine';
import { rpcErrors } from '@metamask/rpc-errors';
import { MESSAGE_TYPE } from '../../../../../shared/constants/app';
import type { HandlerWrapper } from './types';

const postQuantumPayment = {
  methodNames: [
    MESSAGE_TYPE.ONEDO_SIGN_PAYMENT,
    MESSAGE_TYPE.ONEDO_SIGN_TRANSFER,
  ],
  hookNames: { requestPostQuantumPayment: true },
  implementation: async (
    req: { method?: string; params?: unknown },
    res: PendingJsonRpcResponse<string>,
    _next: JsonRpcEngineNextCallback,
    end: JsonRpcEngineEndCallback,
    {
      requestPostQuantumPayment,
    }: { requestPostQuantumPayment: (input: unknown) => Promise<string> },
  ) => {
    if (!Array.isArray(req.params) || req.params.length !== 1) {
      throw rpcErrors.invalidParams('Expected one structured payment');
    }
    const input = req.params[0];
    const purpose =
      input && typeof input === 'object' && 'purpose' in input
        ? input.purpose
        : undefined;
    if (
      req.method === MESSAGE_TYPE.ONEDO_SIGN_TRANSFER
        ? !purpose
        : purpose !== undefined
    ) {
      throw rpcErrors.invalidParams(
        'Use structured transfer for gift or redpacket',
      );
    }
    res.result = await requestPostQuantumPayment(req.params[0]);
    end();
  },
} satisfies HandlerWrapper & { implementation: unknown };
export default postQuantumPayment;
