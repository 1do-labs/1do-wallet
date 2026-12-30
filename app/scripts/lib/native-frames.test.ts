import { ORIGIN_METAMASK } from '@metamask/controller-utils';
import { type Hex, fromRlp, sliceHex, numberToHex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { buildPostQuantumFrameMessage } from '../../../shared/lib/onedo-runtime/post-quantum-messages';
import {
  frameReview,
  type FrameMeta,
} from '../../../shared/lib/onedo-runtime/frame-review';
import { migrationTemplate } from '../../../shared/lib/onedo-runtime/pq-migration';
import { verifyWalletAccount } from '../../../shared/lib/onedo-runtime/pq-onboarding';
import {
  signPostQuantumFrameMessage,
  listPostQuantumKeys,
} from './post-quantum-vault';
import {
  classifyFrame,
  isPermanentSelfCall,
  beforeFrameSign,
  publishFrame,
  approveExecution,
  enrollmentData,
  prepareEnrollment,
  enrollmentGas,
} from './native-frames';

jest.mock('./post-quantum-vault');
jest.mock('../../../shared/lib/onedo-runtime/pq-onboarding');
const key = `0x${'12'.repeat(40)}` as Hex;
function setup(enroll: boolean) {
  const account = privateKeyToAccount(generatePrivateKey());
  const from = account.address;
  const code = enroll ? '0x' : `0xef0101${migrationTemplate.runtime.slice(2)}`;
  const send = jest.fn((raw: Hex) =>
    sliceHex(buildPostQuantumFrameMessage(raw), 0, 32),
  );
  const provider = {
    request: jest.fn(
      async ({ method, params }: { method: string; params: unknown[] }) => {
        if (method === 'eth_getCode') {
          return code;
        }
        if (method === 'eth_chainId') {
          return '0x29e15438';
        }
        if (method === 'eth_getTransactionCount') {
          return '0x3';
        }
        if (method === 'eth_estimateGas') {
          return '0x20000';
        }
        if (method === 'eth_getBalance') {
          return '0x1000000000000000';
        }
        if (method === 'eth_sendRawTransaction') {
          return send(params[0] as Hex);
        }
        throw Error(method);
      },
    ),
  };
  const tx = {
    id: from,
    chainId: '0x29e15438',
    status: 'unapproved',
    origin: enroll ? ORIGIN_METAMASK : 'https://app.1do.io',
    txParams: {
      from,
      to: from,
      data: enroll ? enrollmentData(key) : '0x12345678',
      value: '0x0',
      maxFeePerGas: '0xa',
      maxPriorityFeePerGas: '0x2',
    },
  } as unknown as FrameMeta;
  jest.mocked(verifyWalletAccount).mockResolvedValue({ key } as never);
  jest.mocked(listPostQuantumKeys).mockResolvedValue([
    {
      publicKey: key,
      id: 'key',
      boundAddress: from,
      purpose: 'account',
    } as never,
  ]);
  jest.mocked(signPostQuantumFrameMessage).mockResolvedValue({
    signature: new Uint8Array(6772).fill(1),
    publicKey: key,
    requestCount: 1,
  });
  const context = { provider, from, active: jest.fn(() => true) };
  const get = () => provider;
  const sign = jest.fn((_: string, hash: Hex) => account.sign({ hash }));
  const prepare = async () => {
    (await classifyFrame(tx, get)).updateTransaction?.(tx);
    if (enroll) {
      (
        await prepareEnrollment(
          context,
          'password',
          'key',
          key,
          enrollmentGas * 10n,
          2n,
        )
      )(tx.id);
    } else {
      await approveExecution(context, tx, 'password', frameReview(tx));
    }
    tx.txParams.nonce = numberToHex(3);
    (await beforeFrameSign(tx, get)).updateTransaction?.(tx);
  };
  return { context, tx, get, send, sign, prepare };
}

describe('Hegota native transaction approval', () => {
  it('recognizes only permanent Runtime self-calls on the pinned network', () => {
    const { tx } = setup(false);
    const { from } = tx.txParams;
    const code = `0xef0101${migrationTemplate.runtime.slice(2)}`;
    expect(
      isPermanentSelfCall(tx.chainId, from, from.toLowerCase(), code),
    ).toBe(true);
    expect(isPermanentSelfCall('0x1', from, from, code)).toBe(false);
    expect(
      isPermanentSelfCall(tx.chainId, from, migrationTemplate.runtime, code),
    ).toBe(false);
    expect(isPermanentSelfCall(tx.chainId, from, undefined, code)).toBe(false);
    expect(
      isPermanentSelfCall(tx.chainId, from, from, `0xef0101${from.slice(2)}`),
    ).toBe(false);
    expect(isPermanentSelfCall(tx.chainId, from, from, '0x')).toBe(false);
  });
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });
  it.each([true, false])(
    'publishes the reviewed 0x06 transaction once, enrollment=%s',
    async (enroll) => {
      const { tx, get, send, sign, prepare } = setup(enroll);
      await prepare();
      expect(tx.isExternalSign).toBe(true);
      const { transactionHash } = await publishFrame(tx, get, sign);
      expect(transactionHash).toMatch(/^0x[0-9a-f]{64}$/u);
      expect(sign).toHaveBeenCalledTimes(enroll ? 1 : 0);
      const raw = send.mock.calls[0][0];
      expect(raw.startsWith('0x06')).toBe(true);
      expect(fromRlp(sliceHex(raw, 1))[4]).toHaveLength(enroll ? 5 : 3);
      await expect(publishFrame(tx, get, sign)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(1);
    },
  );
  it.each(['nonce', 'gas', 'data', 'value'] as const)(
    'rejects changed %s before publishing',
    async (field) => {
      const { tx, get, send, sign, prepare } = setup(false);
      await prepare();
      tx.txParams[field] = '0x98';
      await expect(publishFrame(tx, get, sign)).rejects.toThrow();
      expect(send).not.toHaveBeenCalled();
      expect(sign).not.toHaveBeenCalled();
    },
  );
  it('does not sign a dapp enrollment, an expired proposal or an unmarked permanent account', async () => {
    const { tx, get, sign, send, prepare } = setup(true);
    tx.origin = 'https://app.1do.io';
    expect(await classifyFrame(tx, get)).toEqual({});
    tx.origin = ORIGIN_METAMASK;
    await prepare();
    jest.advanceTimersByTime(121000);
    await expect(publishFrame(tx, get, sign)).rejects.toThrow();
    expect(sign).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    const other = setup(false);
    await expect(beforeFrameSign(other.tx, other.get)).rejects.toThrow();
  });
  it('leaves ordinary transactions on other networks alone', async () => {
    const { tx, get, sign } = setup(false);
    tx.chainId = '0x1';
    expect(await classifyFrame(tx, get)).toEqual({});
    expect(await beforeFrameSign(tx, get)).toEqual({});
    expect((await publishFrame(tx, get, sign)).transactionHash).toBeUndefined();
    expect(get().request).not.toHaveBeenCalled();
  });
});
