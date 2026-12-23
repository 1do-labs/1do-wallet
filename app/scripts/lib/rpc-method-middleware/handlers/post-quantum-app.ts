import type { PendingJsonRpcResponse } from '@metamask/utils';
import type {
  JsonRpcEngineEndCallback,
  JsonRpcEngineNextCallback,
} from '@metamask/json-rpc-engine';
import { rpcErrors } from '@metamask/rpc-errors';
import { MESSAGE_TYPE } from '../../../../../shared/constants/app';
import type { HandlerWrapper } from './types';

const postQuantumApp = {
  methodNames: [MESSAGE_TYPE.ONEDO_SIGN_APP],
  hookNames: { requestPostQuantumApp: true },
  implementation: async (
    req: { params?: unknown },
    res: PendingJsonRpcResponse<string>,
    _next: JsonRpcEngineNextCallback,
    end: JsonRpcEngineEndCallback,
    {
      requestPostQuantumApp,
    }: { requestPostQuantumApp: (input: unknown) => Promise<string> },
  ) => {
    if (!Array.isArray(req.params) || req.params.length !== 1) {
      throw rpcErrors.invalidParams(
        'Expected one structured application request',
      );
    }
    res.result = await requestPostQuantumApp(req.params[0]);
    end();
  },
} satisfies HandlerWrapper & { implementation: unknown };
export default postQuantumApp;
