import { createWalletMiddleware } from '@metamask/eth-json-rpc-middleware';
import { MiddlewareContext } from '@metamask/json-rpc-engine/v2';
import { TypedDataUtils, SignTypedDataVersion } from '@metamask/eth-sig-util';
import { it } from '@jest/globals';
import vectors from '../../../../shared/lib/onedo-runtime/runtime-management-vectors.json';
import { createOneDoWalletMiddleware } from './onedo-clear-signing';

const { wallet } = vectors[0].message;
const parameters = (input: unknown) => ({
  request: {
    id: 1,
    jsonrpc: '2.0' as const,
    method: 'eth_signTypedData_v4',
    params: [wallet, JSON.stringify(input)],
  },
  context: new MiddlewareContext({
    origin: 'https://example.test',
    networkClientId: 'hegota',
  }),
  next: jest.fn(),
});

describe('1Do clear signing middleware', () => {
  it('keeps standard EIP-712 validation and restores unsigned metadata after validation', async () => {
    const processTypedMessageV4 = jest.fn().mockResolvedValue('0xsigned');
    const options = {
      getAccounts: async () => [wallet],
      processTypedMessageV4,
    };
    await expect(
      createWalletMiddleware(options)(parameters(vectors[0])),
    ).rejects.toThrow('Invalid input');
    const {
      clearSigningContext,
      digest: _digest,
      app: _app,
      inner: _inner,
      order: _order,
      orderHash: _orderHash,
      name: _name,
      ...signed
    } = vectors[0];
    const input = { ...signed, clearSigningContext };
    await expect(
      createOneDoWalletMiddleware(options)(parameters(input)),
    ).resolves.toBe('0xsigned');
    const restored = JSON.parse(processTypedMessageV4.mock.calls[0][0].data);
    expect(restored.clearSigningContext).toEqual(clearSigningContext);
    expect(
      TypedDataUtils.eip712Hash(restored, SignTypedDataVersion.V4),
    ).toEqual(
      TypedDataUtils.eip712Hash(
        { ...signed, primaryType: 'ExecuteWithSig' },
        SignTypedDataVersion.V4,
      ),
    );
  });

  it('does not relax unknown typed-data keys or account permission checks', async () => {
    const processTypedMessageV4 = jest.fn();
    const middleware = createOneDoWalletMiddleware({
      getAccounts: async () => [],
      processTypedMessageV4,
    });
    await expect(middleware(parameters(vectors[0]))).rejects.toThrow('account');
    expect(processTypedMessageV4).not.toHaveBeenCalled();
    const allowed = createOneDoWalletMiddleware({
      getAccounts: async () => [wallet],
      processTypedMessageV4,
    });
    await expect(allowed(parameters(vectors[0]))).rejects.toThrow(
      'Invalid input',
    );
    expect(processTypedMessageV4).not.toHaveBeenCalled();
  });

  it.each([
    null,
    { call: {} },
    { call: { ...vectors[0].clearSigningContext.call, extra: 'untrusted' } },
  ])('rejects malformed display context %#', async (clearSigningContext) => {
    const middleware = createOneDoWalletMiddleware({
      getAccounts: async () => [wallet],
    });
    await expect(
      middleware(parameters({ ...vectors[0], clearSigningContext })),
    ).rejects.toThrow('Invalid 1Do clear signing context');
  });

  it('leaves ordinary requests unchanged', async () => {
    const processTypedMessageV4 = jest.fn().mockResolvedValue('0xsigned');
    const vector = vectors[0];
    const input = {
      types: vector.types,
      domain: vector.domain,
      primaryType: vector.primaryType,
      message: vector.message,
    };
    await createOneDoWalletMiddleware({
      getAccounts: async () => [wallet],
      processTypedMessageV4,
    })(parameters(input));
    expect(JSON.parse(processTypedMessageV4.mock.calls[0][0].data)).toEqual(
      input,
    );
  });
});
