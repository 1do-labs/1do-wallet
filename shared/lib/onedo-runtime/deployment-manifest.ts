import type { Hex } from '@metamask/utils';

export type OneDoRuntimeDeploymentManifest = {
  postQuantumDelegate?: {
    account: Hex;
    publicKey: Hex;
    address: Hex;
    codeHash: Hex;
  };
  accountImplementation: {
    address: Hex;
    codeHash: Hex;
  };
  logicRegistry: {
    address: Hex;
    codeHash: Hex;
    implementationAddress: Hex;
    implementationCodeHash: Hex;
    implementationSlot: Hex;
  };
};

/**
 * Deterministic 1Do Core deployment identity.
 *
 * The original deployment uses the same addresses across its networks. Runtime availability is
 * established by verifying the contracts deployed at these addresses, not by
 * checking the current chain ID against a network allowlist.
 */
export const LEGACY_RUNTIME: OneDoRuntimeDeploymentManifest = {
  accountImplementation: {
    address: '0x90B7a4042238509789279546f4bB9886933Ae5a7',
    codeHash:
      '0x2abd14380f13c9b92ac215f2244535b41e56661d97fb6e7de50b5140f2a00b08',
  },
  logicRegistry: {
    address: '0xC0916B7B043650665Cc7329D29e0d73Bf1758816',
    codeHash:
      '0x1f2c51a88859d9c40ce571b00bd6cd668e248062225f4573ba078804fb18846c',
    implementationAddress: '0x7b5A50c70aA8a45e63Ea0971c719aA91f493bb40',
    implementationCodeHash:
      '0x0ea362dcce6740093e5394a0cefc8b227c303f72fc1c101237f87afca0813a74',
    implementationSlot:
      '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  },
};

// Shared EIP-7997 identity, including the session-aware Account.
export const ONE_DO_RUNTIME_DEPLOYMENT_MANIFEST: OneDoRuntimeDeploymentManifest =
  {
    accountImplementation: {
      address: '0x7CCF368690d64Ffea66487e8A9619E4770cdbd86',
      codeHash:
        '0x370ece2ab61ab3fca61f86c90e8985a8537bc240dd5272d4df72d724161bc772',
    },
    logicRegistry: {
      implementationSlot: LEGACY_RUNTIME.logicRegistry.implementationSlot,
      address: '0x79ff450171628665c9bA5a1226485f909BC3339b',
      codeHash:
        '0xba4e80ee0a0c375dabf6abf657da335cc0087bef1cd14505c4e1a04a81807e3a',
      implementationAddress: '0xdb9fa0a5e4381ec0d6eeafa3f2b87700242c3fa0',
      implementationCodeHash:
        '0xadfe7afe1096aa8ef776c2ca1245e1fef6afd165e7bcc10dcc03b5f148738b0d',
    },
  };

export const HEGOTA_RUNTIME = ONE_DO_RUNTIME_DEPLOYMENT_MANIFEST;
export const runtimeManifestForChain = (_chainId?: string) =>
  ONE_DO_RUNTIME_DEPLOYMENT_MANIFEST;
export const isLegacyRuntime = (chainId?: string, delegate?: string) =>
  [97, 46630, 84532, 11155111].includes(Number(chainId)) &&
  delegate?.toLowerCase() ===
    LEGACY_RUNTIME.accountImplementation.address.toLowerCase();

// OneDo app contracts from 1do-core/packages/deployments/*.json.
// Only query app permissions on networks with a published deployment.
export const legacyApps = {
  dex: '0x3C7618FdAb069e8888E5587cA2766497B866afD5',
  nftmarket: '0x7942Ea25F57409450edffc8019bC996cf70f40DF',
  flashloan: '0x537848EBFCF09D9947B8863A09A400fED71Ba0a2',
  will: '0xB07aF534da045558d27C2388b1253f85bAb146ab',
  sessionpay: '0x982589B354bc749d385836913a599F703DD63aB8',
} as const;
const standardApps = {
  dex: '0x5E9d62a5B9E6607A6F7203fBdEc6097143a4718A',
  nftmarket: '0x0c5D744Bca354Dfd274EaB02C1562018d6d1892D',
  flashloan: '0xDDB066fD5A977Ea0C35cdd7115a22196854c777a',
  will: '0x8cFd90a5D6A66f6f402E8E6006c33777E52FfdeC',
  sessionpay: '0xB94945c3e55421723434DB3c3a7B8bBAe688B99c',
} as const;

export const runtimeAppsByChain: Record<
  number,
  Record<keyof typeof standardApps, Hex> | undefined
> = {
  97: standardApps,
  46630: standardApps,
  84532: standardApps,
  11155111: standardApps,
  702633016: standardApps,
};

// Display metadata from 1do-core/packages/deployments/hegota-devnet-1.json.
export const HEGOTA_DEVNET_1_ASSETS: Record<string, readonly [number, string]> =
  {
    '0x612ec0b5dda84e5e9ef90e05029b892e3439cf6b': [6, 'tUSDC'],
    '0x215aee46587d167c6fbaeaa6ec62d2178f37ca97': [6, 'tUSDT'],
    '0x6d3155be4b640a56e3ec9f233edea5bfc8661505': [18, '1DO'],
  };
