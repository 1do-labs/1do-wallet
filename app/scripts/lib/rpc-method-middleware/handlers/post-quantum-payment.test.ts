import { MESSAGE_TYPE } from '../../../../../shared/constants/app';
import handler from './post-quantum-payment';

describe('post-quantum transfer RPC routing', () => {
  it('registers both payment and explicit transfer methods', () => {
    expect(handler.methodNames).toStrictEqual([
      MESSAGE_TYPE.ONEDO_SIGN_PAYMENT,
      MESSAGE_TYPE.ONEDO_SIGN_TRANSFER,
    ]);
  });

  it('requires a transfer purpose and keeps payment requests separate', async () => {
    const requestPostQuantumPayment = jest.fn().mockResolvedValue('0xab');
    const end = jest.fn();
    for (const [method, input] of [
      [MESSAGE_TYPE.ONEDO_SIGN_TRANSFER, {}],
      [MESSAGE_TYPE.ONEDO_SIGN_PAYMENT, { purpose: 'gift' }],
    ] as const) {
      await expect(
        handler.implementation(
          { method, params: [input] },
          {} as never,
          jest.fn(),
          end,
          { requestPostQuantumPayment },
        ),
      ).rejects.toThrow('Use structured transfer for gift or redpacket');
    }
    expect(requestPostQuantumPayment).not.toHaveBeenCalled();
    const res = {} as never;
    await handler.implementation(
      {
        method: MESSAGE_TYPE.ONEDO_SIGN_TRANSFER,
        params: [{ purpose: 'gift' }],
      },
      res,
      jest.fn(),
      end,
      { requestPostQuantumPayment },
    );
    expect(res).toStrictEqual({ result: '0xab' });
    expect(end).toHaveBeenCalledTimes(1);
  });
});
