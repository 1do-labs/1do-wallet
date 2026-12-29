import { act } from '@testing-library/react';
import {
  TransactionEnvelopeType,
  TransactionType,
} from '@metamask/transaction-controller';
import { useDispatch } from 'react-redux';
import { HEGOTA_RUNTIME } from '../../../../shared/lib/onedo-runtime/deployment-manifest';
import {
  addTransactionAndRouteToConfirmationPage,
  getCode,
  verifyOneDoRuntimeDeployment,
} from '../../../store/actions';
import {
  EIP_7702_REVOKE_ADDRESS,
  ONE_DO_7702_DELEGATE,
} from '../../../../shared/lib/eip7702-utils';
import { renderHookWithProvider } from '../../../../test/lib/render-helpers-navigate';
import { useConfirmationNavigation } from './useConfirmationNavigation';
import { useEIP7702Account } from './useEIP7702Account';

jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useDispatch: jest.fn(),
}));

jest.mock('../../../store/actions', () => ({
  ...jest.requireActual('../../../store/actions'),
  addTransactionAndRouteToConfirmationPage: jest.fn(),
  getCode: jest.fn(),
  verifyOneDoRuntimeDeployment: jest.fn(),
}));

jest.mock('./useConfirmationNavigation', () => ({
  useConfirmationNavigation: jest.fn(),
}));

const ADDRESS_MOCK = '0x1234';
const UPGRADE_CONTRACT_ADDRESS_MOCK = ONE_DO_7702_DELEGATE;
const CODE_MOCK = '0xabcd';
const TRANSACTION_ID_MOCK = '1234-5678';
const SEPOLIA_CHAINID = '0xaa36a7';

function runHook({
  onRedirect,
  chainId = SEPOLIA_CHAINID,
}: { onRedirect?: () => void; chainId?: string } = {}) {
  const { result } = renderHookWithProvider(
    () => useEIP7702Account({ onRedirect, chainId: chainId as `0x${string}` }),
    {
      metamask: {
        networkConfigurationsByChainId: {
          [SEPOLIA_CHAINID]: {
            defaultRpcEndpointIndex: 0,
            rpcEndpoints: [
              {
                networkClientId: 'sepolia',
              },
            ],
          },
          '0x2a0f1895': {
            defaultRpcEndpointIndex: 0,
            rpcEndpoints: [{ networkClientId: 'hegota' }],
          },
          '0x1': {
            defaultRpcEndpointIndex: 0,
            rpcEndpoints: [{ networkClientId: 'mainnet' }],
          },
        },
      },
    },
  );
  return result.current;
}

describe('useEIP7702Account', () => {
  const addTransactionAndRouteToConfirmationPageMock = jest.mocked(
    addTransactionAndRouteToConfirmationPage,
  );

  const useDispatchMock = jest.mocked(useDispatch);
  const getCodeMock = jest.mocked(getCode);
  const verifyOneDoRuntimeDeploymentMock = jest.mocked(
    verifyOneDoRuntimeDeployment,
  );
  const useConfirmationNavigationMock = jest.mocked(useConfirmationNavigation);

  beforeEach(() => {
    jest.resetAllMocks();

    const mockDispatch = jest.fn().mockResolvedValue({
      hash: TRANSACTION_ID_MOCK,
      id: TRANSACTION_ID_MOCK,
      type: 'MockAction',
    });
    useDispatchMock.mockReturnValue(mockDispatch);

    useConfirmationNavigationMock.mockReturnValue({
      confirmations: [],
      navigateToId: jest.fn(),
    } as unknown as ReturnType<typeof useConfirmationNavigationMock>);
    getCodeMock.mockResolvedValue(CODE_MOCK);
    verifyOneDoRuntimeDeploymentMock.mockResolvedValue({ status: 'trusted' });
  });

  it('rejects a different EOA, key or implementation for a pinned PQ enrollment', async () => {
    const pin = HEGOTA_RUNTIME.postQuantumDelegate;
    if (!pin) {
      throw new Error('Missing Hegota delegate fixture');
    }
    const { upgradeAccount } = runHook({ chainId: '0x2a0f1895' });
    await expect(
      upgradeAccount(ADDRESS_MOCK, pin.address, pin.publicKey),
    ).rejects.toThrow('account or key mismatch');
    await expect(
      upgradeAccount(pin.account, pin.address, '0xab'),
    ).rejects.toThrow('account or key mismatch');
    await expect(
      upgradeAccount(pin.account, pin.address, pin.publicKey),
    ).rejects.toThrow('implementation mismatch');
    expect(addTransactionAndRouteToConfirmationPageMock).not.toHaveBeenCalled();
  });

  it('reserves authorization gas for Hegota activation and revocation without pinning fees', async () => {
    const hook = runHook({ chainId: '0x2a0f1895' });
    const delegate = HEGOTA_RUNTIME.accountImplementation.address;
    await act(async () => {
      await hook.upgradeAccount(ADDRESS_MOCK, delegate);
      await hook.downgradeAccount(ADDRESS_MOCK);
    });
    for (const target of [delegate, EIP_7702_REVOKE_ADDRESS]) {
      expect(addTransactionAndRouteToConfirmationPageMock).toHaveBeenCalledWith(
        {
          from: ADDRESS_MOCK,
          to: ADDRESS_MOCK,
          type: TransactionEnvelopeType.setCode,
          authorizationList: [{ address: target }],
          gas: '0x13880',
        },
        expect.objectContaining({ networkClientId: 'hegota' }),
      );
    }
  });

  describe('isUpgraded', () => {
    it('returns true if account has code', async () => {
      getCodeMock.mockResolvedValue(CODE_MOCK);
      const result = await runHook().isUpgraded(ADDRESS_MOCK);
      expect(result).toBe(true);
    });

    for (const code of [undefined, '', '0x']) {
      it(`returns false if code is "${String(code)}"`, async () => {
        if (code === undefined) {
          getCodeMock.mockReset();
        } else {
          getCodeMock.mockResolvedValue(code);
        }
        const result = await runHook().isUpgraded(ADDRESS_MOCK);
        expect(result).toBe(false);
      });
    }
  });

  describe('downgradeAccount', () => {
    it('adds transaction', async () => {
      const { downgradeAccount } = runHook();

      await downgradeAccount(ADDRESS_MOCK);

      expect(addTransactionAndRouteToConfirmationPageMock).toHaveBeenCalledWith(
        {
          authorizationList: [
            {
              address: EIP_7702_REVOKE_ADDRESS,
            },
          ],
          from: ADDRESS_MOCK,
          to: ADDRESS_MOCK,
          type: TransactionEnvelopeType.setCode,
        },
        {
          networkClientId: 'sepolia',
          type: TransactionType.revokeDelegation,
        },
      );
    });

    it('navigates to confirmation', async () => {
      const navigateToIdMock = jest.fn();

      useConfirmationNavigationMock.mockReturnValue({
        confirmations: [{ id: TRANSACTION_ID_MOCK }],
        navigateToId: navigateToIdMock,
      } as unknown as ReturnType<typeof useConfirmationNavigationMock>);

      useDispatchMock.mockReturnValue(
        jest.fn().mockResolvedValue({
          hash: TRANSACTION_ID_MOCK,
          id: TRANSACTION_ID_MOCK,
        }),
      );

      const { downgradeAccount } = runHook();

      await act(async () => {
        await downgradeAccount(ADDRESS_MOCK);
      });

      expect(navigateToIdMock).toHaveBeenCalledTimes(1);
      expect(navigateToIdMock).toHaveBeenCalledWith(TRANSACTION_ID_MOCK);
    });

    it('calls onRedirect', async () => {
      const onRedirect = jest.fn();

      useConfirmationNavigationMock.mockReturnValue({
        confirmations: [{ id: TRANSACTION_ID_MOCK }],
        navigateToId: jest.fn(),
      } as unknown as ReturnType<typeof useConfirmationNavigationMock>);

      useDispatchMock.mockReturnValue(
        jest.fn().mockResolvedValue({
          hash: TRANSACTION_ID_MOCK,
          id: TRANSACTION_ID_MOCK,
        }),
      );

      const { downgradeAccount } = runHook({ onRedirect });

      await act(async () => {
        await downgradeAccount(ADDRESS_MOCK);
      });

      expect(onRedirect).toHaveBeenCalledTimes(1);
    });
  });

  describe('upgradeAccount', () => {
    it('adds transaction', async () => {
      const { upgradeAccount } = runHook();

      await upgradeAccount(ADDRESS_MOCK, UPGRADE_CONTRACT_ADDRESS_MOCK);

      expect(addTransactionAndRouteToConfirmationPageMock).toHaveBeenCalledWith(
        {
          authorizationList: [
            {
              address: UPGRADE_CONTRACT_ADDRESS_MOCK,
            },
          ],
          from: ADDRESS_MOCK,
          to: ADDRESS_MOCK,
          type: TransactionEnvelopeType.setCode,
        },
        {
          networkClientId: 'sepolia',
          type: TransactionType.batch,
        },
      );
    });

    it('navigates to confirmation', async () => {
      const navigateToIdMock = jest.fn();

      useConfirmationNavigationMock.mockReturnValue({
        confirmations: [{ id: TRANSACTION_ID_MOCK }],
        navigateToId: navigateToIdMock,
      } as unknown as ReturnType<typeof useConfirmationNavigationMock>);

      useDispatchMock.mockReturnValue(
        jest.fn().mockResolvedValue({
          hash: TRANSACTION_ID_MOCK,
          id: TRANSACTION_ID_MOCK,
        }),
      );

      const { upgradeAccount } = runHook();

      await act(async () => {
        await upgradeAccount(ADDRESS_MOCK, UPGRADE_CONTRACT_ADDRESS_MOCK);
      });

      expect(navigateToIdMock).toHaveBeenCalledTimes(1);
      expect(navigateToIdMock).toHaveBeenCalledWith(TRANSACTION_ID_MOCK);
    });

    it('calls onRedirect', async () => {
      const onRedirect = jest.fn();

      useConfirmationNavigationMock.mockReturnValue({
        confirmations: [{ id: TRANSACTION_ID_MOCK }],
        navigateToId: jest.fn(),
      } as unknown as ReturnType<typeof useConfirmationNavigationMock>);

      useDispatchMock.mockReturnValue(
        jest.fn().mockResolvedValue({
          hash: TRANSACTION_ID_MOCK,
          id: TRANSACTION_ID_MOCK,
        }),
      );

      const { upgradeAccount } = runHook({ onRedirect });

      await act(async () => {
        await upgradeAccount(ADDRESS_MOCK, UPGRADE_CONTRACT_ADDRESS_MOCK);
      });

      expect(onRedirect).toHaveBeenCalledTimes(1);
    });

    it('activates the 1Do runtime on mainnet', async () => {
      const { upgradeAccount } = runHook({ chainId: '0x1' });

      await act(async () => {
        await upgradeAccount(ADDRESS_MOCK, UPGRADE_CONTRACT_ADDRESS_MOCK);
      });

      expect(getCodeMock).toHaveBeenCalledWith(
        UPGRADE_CONTRACT_ADDRESS_MOCK,
        'mainnet',
      );
      expect(addTransactionAndRouteToConfirmationPageMock).toHaveBeenCalled();
    });

    it('rejects activation when the runtime has no code', async () => {
      getCodeMock.mockResolvedValueOnce('0x');
      const { upgradeAccount } = runHook();

      await expect(
        upgradeAccount(ADDRESS_MOCK, UPGRADE_CONTRACT_ADDRESS_MOCK),
      ).rejects.toThrow('1Do runtime is not deployed on this network');
      expect(
        addTransactionAndRouteToConfirmationPageMock,
      ).not.toHaveBeenCalled();
    });
  });
});
