import { setEnvironmentVariables } from './set-environment-variables';

describe('Alchemy configuration for locally loaded wallets', () => {
  function configure(key) {
    const variables = {
      get: jest.fn(),
      getMaybe: (name) => (name === 'ALCHEMY_API_KEY' ? key : undefined),
      set: jest.fn(),
    };
    setEnvironmentVariables({
      isTestBuild: true,
      buildType: 'main',
      environment: 'testing',
      variables,
    });
    return variables.set.mock.calls[0][0].ALCHEMY_API_KEY;
  }

  it('rejects an RPC placeholder before packaging', () => {
    expect(() => configure('hegota-public-rpc-only')).toThrow(
      'ALCHEMY_API_KEY',
    );
  });

  it('uses the supplied client key in test builds', () => {
    expect(configure('test-client-key')).toBe('test-client-key');
  });
});
