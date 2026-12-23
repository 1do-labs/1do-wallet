import { Messenger } from '@metamask/messenger';
import { getRootMessenger } from '../lib/messenger';
import { OneDoRuntimeMcpInit } from './onedo-runtime-mcp-init';

describe('OneDoRuntimeMcpInit', () => {
  it('registers all Runtime MCP actions', async () => {
    const messenger = getRootMessenger<{
      type: 'OneDoRuntimeMcpController:getChainId';
      handler: () => Promise<number>;
    }>();
    const register = jest.spyOn(Messenger.prototype, 'registerActionHandler');
    const controller = OneDoRuntimeMcpInit({
      controllerMessenger: messenger,
      provider: {
        request: async ({ method }) => (method === 'eth_chainId' ? '0x1' : []),
      },
    });
    expect(register).toHaveBeenCalledTimes(7);
    expect(await messenger.call('OneDoRuntimeMcpController:getChainId')).toBe(
      1,
    );
    expect(controller).toBeDefined();
    register.mockRestore();
  });
});
