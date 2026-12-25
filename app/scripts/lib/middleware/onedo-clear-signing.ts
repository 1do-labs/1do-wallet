import { createWalletMiddleware } from '@metamask/eth-json-rpc-middleware';
import { rpcErrors } from '@metamask/rpc-errors';

type Options = Parameters<typeof createWalletMiddleware>[0];
type Context = { call: { target: string; value: string; data: string } };

function parseContext(input: unknown): Context {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw rpcErrors.invalidParams('Invalid 1Do clear signing context');
  }
  const context = input as Record<string, unknown>;
  const call = context.call as Record<string, unknown> | undefined;
  if (
    Object.keys(context).join() !== 'call' ||
    !call ||
    typeof call !== 'object' ||
    Array.isArray(call) ||
    Object.keys(call).sort().join() !== 'data,target,value' ||
    typeof call.target !== 'string' ||
    !/^0x[\da-f]{40}$/iu.test(call.target) ||
    typeof call.value !== 'string' ||
    !/^\d{1,78}$/u.test(call.value) ||
    BigInt(call.value) >= 2n ** 256n ||
    typeof call.data !== 'string' ||
    call.data.length > 32_770 ||
    !/^0x(?:[\da-f]{2})*$/iu.test(call.data)
  ) {
    throw rpcErrors.invalidParams('Invalid 1Do clear signing context');
  }
  return { call: { target: call.target, value: call.value, data: call.data } };
}

/**
 * Carry bounded display metadata around the standard EIP-712 RPC validator.
 * The original wallet middleware still validates the signer and typed data.
 * Confirmation code must verify the preimage against the signed data hash.
 * @param options - Standard wallet middleware hooks.
 * @returns Wallet middleware with request-local, unsigned display context.
 */
export function createOneDoWalletMiddleware(
  options: Options,
): ReturnType<typeof createWalletMiddleware> {
  const standard = createWalletMiddleware(options);
  return async (params) => {
    const { request } = params;
    if (
      request.method !== 'eth_signTypedData_v4' ||
      !Array.isArray(request.params)
    ) {
      return standard(params);
    }
    const [signer, input, ...rest] = request.params;
    let typed: Record<string, unknown>;
    try {
      typed = typeof input === 'string' ? JSON.parse(input) : input;
    } catch {
      return standard(params);
    }
    if (
      !typed ||
      typeof typed !== 'object' ||
      !Object.hasOwn(typed, 'clearSigningContext')
    ) {
      return standard(params);
    }
    const { clearSigningContext, ...signed } = typed;
    const context = parseContext(clearSigningContext);
    const process = options.processTypedMessageV4;
    // This closure belongs to this request. Concurrent origins cannot share it.
    const middleware = createWalletMiddleware({
      ...options,
      processTypedMessageV4:
        process &&
        ((message, ...args) =>
          process(
            {
              ...message,
              data: JSON.stringify({
                ...JSON.parse(message.data),
                clearSigningContext: context,
              }),
            },
            ...args,
          )),
    });
    return middleware({
      ...params,
      request: {
        ...request,
        params: [signer, JSON.stringify(signed), ...rest],
      },
    });
  };
}
