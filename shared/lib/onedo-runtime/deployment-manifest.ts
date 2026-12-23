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
export const ONE_DO_RUNTIME_DEPLOYMENT_MANIFEST: OneDoRuntimeDeploymentManifest =
  {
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

// Hegota uses a different deterministic factory and a session-aware Account.
export const HEGOTA_RUNTIME: OneDoRuntimeDeploymentManifest = {
  accountImplementation: {
    address: '0x7CCF368690d64Ffea66487e8A9619E4770cdbd86',
    codeHash:
      '0x370ece2ab61ab3fca61f86c90e8985a8537bc240dd5272d4df72d724161bc772',
  },
  postQuantumDelegate: {
    account: '0xd9Cb05fb2db88ec84ef3F8207A8Be0E9d4c0f78f',
    publicKey:
      '0x5b174a0ae49a9ff7b5833b2f1de75d5f7a30b86f2673a55386e264e9c0c530381cca76024843da6a',
    address: '0x4B2129d9bE1802c28569E6e0b5924A227c1d15FE',
    codeHash:
      '0xe2ceda5af827f868284f8a2688a78ab089aa536dca6de054d788db69884372a1',
  },
  logicRegistry: {
    implementationSlot:
      ONE_DO_RUNTIME_DEPLOYMENT_MANIFEST.logicRegistry.implementationSlot,
    address: '0x79ff450171628665c9bA5a1226485f909BC3339b',
    codeHash:
      '0xba4e80ee0a0c375dabf6abf657da335cc0087bef1cd14505c4e1a04a81807e3a',
    implementationAddress: '0xdb9fa0a5e4381ec0d6eeafa3f2b87700242c3fa0',
    implementationCodeHash:
      '0xadfe7afe1096aa8ef776c2ca1245e1fef6afd165e7bcc10dcc03b5f148738b0d',
  },
};

export const runtimeManifestForChain = (chainId?: string) =>
  Number(chainId) === 705632405
    ? HEGOTA_RUNTIME
    : ONE_DO_RUNTIME_DEPLOYMENT_MANIFEST;
