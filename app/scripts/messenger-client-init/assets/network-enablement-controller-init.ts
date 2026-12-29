import {
  NetworkEnablementController,
  NetworkEnablementControllerState,
} from '@metamask/network-enablement-controller';
import { NetworkState } from '@metamask/network-controller';
import { Hex, KnownCaipNamespace } from '@metamask/utils';
import {
  NetworkEnablementControllerMessenger,
  NetworkEnablementControllerInitMessenger,
} from '../messengers/assets';
import { MessengerClientInitFunction } from '../types';
import { CHAIN_IDS } from '../../../../shared/constants/network';

/**
 * Generates a map of EVM chain IDs to their enabled status based on NetworkController state.
 *
 * @param networkConfigurationsByChainId - The network configurations from NetworkController
 * @param enabledChainIds - Array of chain IDs that should be enabled
 * @returns Record mapping chain IDs to boolean enabled status
 */
const generateEVMNetworkMap = (
  networkConfigurationsByChainId: NetworkState['networkConfigurationsByChainId'],
  enabledChainIds: string[],
): Record<KnownCaipNamespace.Eip155, Record<Hex, boolean>> => {
  const networkMap: Record<KnownCaipNamespace.Eip155, Record<Hex, boolean>> = {
    [KnownCaipNamespace.Eip155]: {},
  };

  (Object.keys(networkConfigurationsByChainId) as Hex[]).forEach((chainId) => {
    networkMap[KnownCaipNamespace.Eip155][chainId] =
      enabledChainIds.includes(chainId);
  });

  return networkMap;
};

const generateDefaultNetworkEnablementControllerState = (
  networkControllerState: NetworkState,
): NetworkEnablementControllerState => {
  const { networkConfigurationsByChainId } = networkControllerState;

  // Keep the initial asset filter and the selected provider in sync. Existing
  // wallet filters take precedence when the controller restores its state.
  const selected = Object.values(networkConfigurationsByChainId).find(
    ({ rpcEndpoints }) =>
      rpcEndpoints.some(
        ({ networkClientId }) =>
          networkClientId === networkControllerState.selectedNetworkClientId,
      ),
  );
  return {
    enabledNetworkMap: generateEVMNetworkMap(networkConfigurationsByChainId, [
      selected?.chainId ?? CHAIN_IDS.MAINNET,
    ]),
    nativeAssetIdentifiers: {},
  };
};

export const NetworkEnablementControllerInit: MessengerClientInitFunction<
  NetworkEnablementController,
  NetworkEnablementControllerMessenger,
  NetworkEnablementControllerInitMessenger
> = ({ controllerMessenger, persistedState, getMessengerClient }) => {
  const networkControllerState = getMessengerClient('NetworkController').state;

  const previous = persistedState.NetworkEnablementController;
  const previousMap = previous?.enabledNetworkMap;
  const enabledIds = Object.entries(
    previousMap?.[KnownCaipNamespace.Eip155] ?? {},
  )
    .filter(
      ([id, enabled]) =>
        enabled &&
        networkControllerState.networkConfigurationsByChainId[id as Hex],
    )
    .map(([id]) => id);
  const defaults = generateDefaultNetworkEnablementControllerState(
    networkControllerState,
  );
  const messengerClient = new NetworkEnablementController({
    messenger: controllerMessenger,
    state: {
      ...defaults,
      ...previous,
      enabledNetworkMap: {
        ...previousMap,
        ...(enabledIds.length > 0
          ? generateEVMNetworkMap(
              networkControllerState.networkConfigurationsByChainId,
              enabledIds,
            )
          : defaults.enabledNetworkMap),
      },
    },
  });

  // Initialize native asset identifiers from network configurations.
  // This reads from NetworkController and MultichainNetworkController to populate
  // the nativeAssetIdentifiers state with CAIP-19-like identifiers for each network.
  // We intentionally don't await this - it will complete in the background.
  messengerClient.init();

  return {
    messengerClient,
  };
};
