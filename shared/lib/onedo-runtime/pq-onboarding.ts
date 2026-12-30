import { getAddress, keccak256, type Address, type Hex } from 'viem';
import { migrationTemplate } from './pq-migration';
import { readPostQuantumPolicy } from './post-quantum';

type Provider = {
  request(request: { method: string; params: unknown[] }): Promise<unknown>;
};

async function verifyCode(
  provider: Provider,
  address: Address,
  expected: string,
) {
  const code = await provider.request({
    method: 'eth_getCode',
    params: [address, 'latest'],
  });
  if (
    typeof code !== 'string' ||
    code === '0x' ||
    keccak256(code as Hex) !== expected
  ) {
    throw new Error('post_quantum_code_mismatch');
  }
}

export async function verifyWalletAccount(
  provider: Provider,
  address: Address,
) {
  const code = await provider.request({
    method: 'eth_getCode',
    params: [address, 'latest'],
  });
  if (typeof code !== 'string' || !/^0xef0101[0-9a-f]{40}$/iu.test(code)) {
    throw new Error('post_quantum_code_mismatch');
  }
  // readPostQuantumPolicy derives the implementation pin from the embedded,
  // reviewed migration template and requires the permanent ef0101 indicator.
  const policy = await readPostQuantumPolicy(provider, address);
  const pin = migrationTemplate;
  await verifyCode(
    provider,
    getAddress(pin.verifier),
    pin.verifierCodeHash as Hex,
  );
  if (
    !policy.delegation?.ecdsaDisabled ||
    policy.verifier.toLowerCase() !== pin.verifier.toLowerCase() ||
    !/^0x0{40}$/iu.test(policy.ecdsaSigner)
  ) {
    throw new Error('post_quantum_policy_mismatch');
  }
  return policy;
}
