import type { PendingJsonRpcResponse } from '@metamask/utils';
import type {
  JsonRpcEngineEndCallback,
  JsonRpcEngineNextCallback,
} from '@metamask/json-rpc-engine';
import { rpcErrors } from '@metamask/rpc-errors';
import { MESSAGE_TYPE } from '../../../../../shared/constants/app';
import type { HandlerWrapper } from './types';

const postQuantumAccounts = {
  methodNames: [MESSAGE_TYPE.ONEDO_GET_PQ_ACCOUNTS],
  hookNames: { discoverPostQuantumAccount: true },
  implementation: async (
    req: { params?: unknown },
    res: PendingJsonRpcResponse<string[]>,
    _next: JsonRpcEngineNextCallback,
    end: JsonRpcEngineEndCallback,
    {
      discoverPostQuantumAccount,
    }: { discoverPostQuantumAccount: (from: string) => Promise<string[]> },
  ) => {
    if (
      !Array.isArray(req.params) ||
      req.params.length !== 1 ||
      typeof req.params[0] !== 'string' ||
      !/^0x[0-9a-f]{40}$/iu.test(req.params[0])
    ) {
      throw rpcErrors.invalidParams('Expected a connected account');
    }
    res.result = await discoverPostQuantumAccount(req.params[0]);
    end();
  },
} satisfies HandlerWrapper & { implementation: unknown };
export default postQuantumAccounts;
