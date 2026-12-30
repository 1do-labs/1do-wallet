import {
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbi,
  parseAbiParameters,
  sliceHex,
  stringToHex,
  type Address,
  type Hex,
} from 'viem';
import template from './pq-migration-template.json';

type Provider = {
  request(input: { method: string; params: unknown[] }): Promise<unknown>;
};

export const migrationTemplate = template;
export const migrationAbi = parseAbi([
  'function migrate(bytes20 seed,bytes20 root,uint256 deadline,bytes proof)',
]);

export function migrationPlan(account: Address, key: Hex) {
  if (!/^0x[0-9a-f]{80}$/iu.test(key) || /^0x0{40}|0{40}$/iu.test(key))
    throw new Error('invalid_post_quantum_public_key');
  const migrator = getAddress(template.migrator);
  const implementation = getAddress(template.runtime);
  const seed = sliceHex(key, 0, 20);
  const root = sliceHex(key, 20);
  return {
    migrator,
    implementation,
    digest: (deadline: bigint) =>
      keccak256(
        encodeAbiParameters(
          parseAbiParameters(
            'bytes32,uint256,address,address,address,address,bytes20,bytes20,uint256',
          ),
          [
            keccak256(stringToHex('1do.shared-pq.migration.v1')),
            BigInt(template.chainId),
            getAddress(account),
            migrator,
            implementation,
            getAddress(template.verifier),
            seed,
            root,
            deadline,
          ],
        ),
      ),
    data: (deadline: bigint, proof: Hex) =>
      encodeFunctionData({
        abi: migrationAbi,
        functionName: 'migrate',
        args: [seed, root, deadline, proof],
      }),
  };
}

export function matchesMigrator(address: Address, code: Hex) {
  return (
    address.toLowerCase() === template.migrator.toLowerCase() &&
    keccak256(code) === template.migratorCodeHash
  );
}

export async function migrationPin(
  provider: Provider,
  account: Address,
  code: unknown,
) {
  if (typeof code !== 'string' || !/^0xef0101[0-9a-f]{40}$/iu.test(code))
    return undefined;
  const address = getAddress(template.runtime);
  if (
    code.slice(8).toLowerCase() !== address.slice(2).toLowerCase() ||
    account.toLowerCase() === address.toLowerCase()
  )
    throw new Error('post_quantum_migration_code_mismatch');
  const gate = await provider.request({
    method: 'eth_getCode',
    params: [template.frameGate, 'latest'],
  });
  if (
    typeof gate !== 'string' ||
    keccak256(gate as Hex) !== template.frameGateCodeHash
  )
    throw new Error('post_quantum_migration_code_mismatch');
  // readDelegatedContext checks this pin and the EOA context before reading the current key.
  return { address, codeHash: template.runtimeCodeHash as Hex };
}
