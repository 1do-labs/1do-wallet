import { renderHookWithProvider } from '../../../../../test/lib/render-helpers-navigate';
import mockState from '../../../../../test/data/mock-state.json';
import { MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE } from '../../../../helpers/constants/routes';
import { useTransactionConfirm } from './useTransactionConfirm';

const mockSubmit = jest.fn();
jest.mock('../../../../store/actions', () => ({
  ...jest.requireActual('../../../../store/actions'),
  updateAndApproveTx: () => mockSubmit,
}));
jest.mock('../../context/confirm', () => ({
  useConfirmContext: () => ({ currentConfirmation: { id: 'migration' } }),
}));
jest.mock('../../../../contexts/hardware-wallets', () => ({
  ...jest.requireActual('../../../../contexts/hardware-wallets'),
  useHardwareWalletError: () => ({ showErrorModal: jest.fn() }),
}));

function renderRequest(id: string) {
  return renderHookWithProvider(useTransactionConfirm, {
    ...mockState,
    history: {
      redirectAfterDefaultPage: {
        shouldRedirect: true,
        path: `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/account?setup=migrate&deployment=${id}`,
      },
    },
  });
}

describe('Runtime transaction confirmation', () => {
  it.each([
    ['transaction underpriced', 'network rejected the fee'],
    ['nonce too low', 'nonce conflict'],
    ['insufficient funds', 'Insufficient gas balance'],
    ['unrecognized response', 'could not be verified'],
  ])(
    'displays actionable feedback for %s without leaking RPC details',
    async (reason, expected) => {
      mockSubmit.mockRejectedValueOnce(
        new Error(`${reason} raw transaction data`),
      );
      const { result, store } = renderRequest('migration');
      await expect(result.current.onTransactionConfirm()).resolves.toBe(false);
      const state = store?.getState().appState;
      expect(state?.alertOpen).toBe(true);
      expect(state?.alertMessage).toContain(expected);
      expect(state?.alertMessage).not.toContain('raw transaction data');
    },
  );

  it('does not handle a different transaction using the upgrade redirect', async () => {
    mockSubmit.mockRejectedValueOnce(new Error('different transaction'));
    const { result } = renderRequest('other');
    await expect(result.current.onTransactionConfirm()).rejects.toThrow(
      'different transaction',
    );
  });
});
