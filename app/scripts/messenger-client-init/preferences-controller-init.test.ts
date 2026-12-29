import {
  PreferencesController,
  PreferencesControllerMessenger,
  getDefaultPreferencesControllerState,
} from '../controllers/preferences-controller';
import { getRootMessenger } from '../lib/messenger';
import { MessengerClientInitRequest } from './types';
import { buildControllerInitRequestMock } from './test/utils';
import { getPreferencesControllerMessenger } from './messengers';
import { PreferencesControllerInit } from './preferences-controller-init';

jest.mock('../controllers/preferences-controller', () => ({
  ...jest.requireActual('../controllers/preferences-controller'),
  PreferencesController: jest.fn(),
}));

function getInitRequestMock(): jest.Mocked<
  MessengerClientInitRequest<PreferencesControllerMessenger>
> {
  const baseMessenger = getRootMessenger<never, never>();

  const requestMock = {
    ...buildControllerInitRequestMock(),
    controllerMessenger: getPreferencesControllerMessenger(baseMessenger),
    initMessenger: undefined,
    initLangCode: 'en-US',
  };

  return requestMock;
}

describe('PreferencesControllerInit', () => {
  it('initializes the controller', () => {
    const { messengerClient } = PreferencesControllerInit(getInitRequestMock());
    expect(messengerClient).toBeInstanceOf(PreferencesController);
  });

  it('passes the proper arguments to the controller', () => {
    PreferencesControllerInit(getInitRequestMock());

    const controllerMock = jest.mocked(PreferencesController);
    expect(controllerMock).toHaveBeenCalledWith({
      messenger: expect.any(Object),
      state: {
        currentLocale: 'en-US',
        preferences: getDefaultPreferencesControllerState().preferences,
      },
    });
  });

  it('preserves persisted external services preference', () => {
    const requestMock = getInitRequestMock();
    requestMock.persistedState.PreferencesController = {
      useExternalServices: true,
    };

    PreferencesControllerInit(requestMock);

    const controllerMock = jest.mocked(PreferencesController);
    expect(controllerMock).toHaveBeenLastCalledWith({
      messenger: expect.any(Object),
      state: {
        currentLocale: 'en-US',
        preferences: getDefaultPreferencesControllerState().preferences,
        useExternalServices: true,
      },
    });
  });

  it.each([true, false])(
    'preserves showTestNetworks=%s',
    (showTestNetworks) => {
      const requestMock = getInitRequestMock();
      requestMock.persistedState.PreferencesController = {
        preferences: {
          ...getDefaultPreferencesControllerState().preferences,
          showTestNetworks,
        },
      };

      PreferencesControllerInit(requestMock);

      const controllerMock = jest.mocked(PreferencesController);
      expect(
        controllerMock.mock.calls.at(-1)?.[0].state?.preferences
          ?.showTestNetworks,
      ).toBe(showTestNetworks);
    },
  );
});
