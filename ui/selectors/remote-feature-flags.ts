import {
  getManifestFlags,
  ManifestFlags,
} from '../../shared/lib/manifestFlags';

export type RemoteFeatureFlagsState = {
  metamask: {
    remoteFeatureFlags?: ManifestFlags['remoteFeatureFlags'];
  };
};

const EMPTY_FLAGS = Object.freeze({});

/**
 * Returns manifest flags only. Keep the empty fallback stable for selectors.
 *
 * @param _state - Remote state is disabled.
 * @returns The local feature flags.
 */
export const getRemoteFeatureFlags = (
  _state?: RemoteFeatureFlagsState,
): ManifestFlags['remoteFeatureFlags'] =>
  getManifestFlags().remoteFeatureFlags ?? EMPTY_FLAGS;
