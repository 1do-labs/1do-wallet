import {
  getEip7702DelegationAddress,
  getOneDo7702Delegate,
  getOneDoPostQuantum7702Delegate,
  isOneDo7702SupportedChain,
  isOneDo7702DelegationCode,
  ONE_DO_7702_DELEGATE,
  runtimeAuthorizationGas,
} from './eip7702-utils';

describe('eip7702-utils', () => {
  it('limits the gas override to the known Devnet-0 authorization', () => {
    const hegota = '0x2a0f1895';
    const target = getOneDo7702Delegate(hegota);
    expect(runtimeAuthorizationGas(hegota, target?.toLowerCase() ?? '')).toBe(
      '0x13880',
    );
    expect(
      runtimeAuthorizationGas('0x1', ONE_DO_7702_DELEGATE),
    ).toBeUndefined();
    expect(
      runtimeAuthorizationGas(hegota, ONE_DO_7702_DELEGATE),
    ).toBeUndefined();
  });

  it('recognizes 1Do EIP-7702 delegation code', () => {
    const code = `0xef0100${ONE_DO_7702_DELEGATE.slice(2).toLowerCase()}`;
    expect(getEip7702DelegationAddress(code)).toBe(
      ONE_DO_7702_DELEGATE.toLowerCase(),
    );
    expect(isOneDo7702DelegationCode(code)).toBe(true);
  });

  it('does not recognize non-1Do delegation code', () => {
    expect(
      isOneDo7702DelegationCode(
        '0xef01001111111111111111111111111111111111111111',
      ),
    ).toBe(false);
  });

  it('configures the 1Do runtime delegate for every EVM network', () => {
    expect(getOneDo7702Delegate('0xaa36a7')).toBe(ONE_DO_7702_DELEGATE);
    expect(getOneDo7702Delegate('0x14a34')).toBe(ONE_DO_7702_DELEGATE);
    expect(getOneDo7702Delegate('0x1')).toBe(ONE_DO_7702_DELEGATE);
    expect(isOneDo7702SupportedChain('0x1')).toBe(true);
    expect(isOneDo7702SupportedChain('eip155:1')).toBe(false);
  });

  it('reads the Hegota post-quantum delegate from the manifest', () => {
    expect(getOneDoPostQuantum7702Delegate('0x2a0f1895')).toBe(
      '0x4B2129d9bE1802c28569E6e0b5924A227c1d15FE',
    );
  });
});
