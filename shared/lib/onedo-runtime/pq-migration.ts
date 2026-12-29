import {
  concatHex,
  encodeAbiParameters,
  getAddress,
  getCreate2Address,
  keccak256,
  padHex,
  sliceHex,
  type Address,
  type Hex,
} from 'viem';
import template from './pq-migration-template.json';

type Provider = {
  request(input: { method: string; params: unknown[] }): Promise<unknown>;
};

export function migrationPlan(account: Address, key: Hex) {
  if (!/^0x[0-9a-f]{80}$/iu.test(key)) {
    throw new Error('invalid_post_quantum_public_key');
  }
  const args = encodeAbiParameters(
    [
      { type: 'address' },
      { type: 'address' },
      { type: 'address' },
      { type: 'bytes32' },
      { type: 'bytes32' },
      { type: 'address' },
    ],
    [
      getAddress(template.registry),
      getAddress(template.verifier),
      account,
      padHex(sliceHex(key, 0, 20), { dir: 'right' }),
      padHex(sliceHex(key, 20), { dir: 'right' }),
      getAddress(template.finalizer),
    ],
  );
  const bytecode = concatHex([template.creationCode as Hex, args]);
  const factory = getAddress(template.factory);
  const salt = template.salt as Hex;
  return {
    implementation: getCreate2Address({ from: factory, salt, bytecode }),
    to: factory,
    data: concatHex([salt, bytecode]),
    value: '0x0' as Hex,
  };
}

// Only recognize our exact deterministic deployment. A successful factory
// transaction is a resume hint, never evidence of a change in signing authority.
export function migrationDeploymentKey(
  account: string,
  to?: string,
  data?: string,
): Hex | undefined {
  if (
    to?.toLowerCase() !== template.factory.toLowerCase() ||
    !/^0x[0-9a-f]{40}$/iu.test(account) ||
    !data ||
    data.length !== template.creationCode.length + 64 + 6 * 64
  ) {
    return undefined;
  }
  // The two public key halves are right-padded bytes32 constructor arguments.
  const args = data.slice(-6 * 64);
  const key =
    `0x${args.slice(3 * 64, 3 * 64 + 40)}${args.slice(4 * 64, 4 * 64 + 40)}` as Hex;
  if (!/^0x[0-9a-f]{80}$/iu.test(key)) {
    return undefined;
  }
  const plan = migrationPlan(account.toLowerCase() as Address, key);
  return plan.data.toLowerCase() === data.toLowerCase() ? key : undefined;
}

export function matchesMigrationTemplate(
  account: Address,
  implementation: Address,
  code: Hex,
) {
  if (code.length !== 2 + template.size * 2) {
    return false;
  }
  let normalized = code.toLowerCase();
  for (const [field, expected] of [
    ['account', padHex(account)],
    ['implementation', padHex(implementation)],
    ['seed', undefined],
    ['root', undefined],
  ] as const) {
    let value: string | undefined;
    for (const offset of template.fields[field]) {
      const start = 2 + offset * 2;
      const current = normalized.slice(start, start + 64);
      if (
        (expected && current !== expected.slice(2).toLowerCase()) ||
        (value && value !== current)
      ) {
        return false;
      }
      if (
        !expected &&
        (!/^[0-9a-f]{40}0{24}$/u.test(current) || /^0{64}$/u.test(current))
      ) {
        return false;
      }
      value = current;
      normalized = `${normalized.slice(0, start)}${'0'.repeat(64)}${normalized.slice(start + 64)}`;
    }
  }
  return keccak256(normalized as Hex) === template.templateHash;
}

// Only a committed EIP-7851 marker is eligible for ordinary wallet signing.
// The migration coordinator checks provisional ef0100 separately.
export async function migrationPin(
  provider: Provider,
  account: Address,
  code: unknown,
) {
  if (typeof code !== 'string' || !/^0xef0101[0-9a-f]{40}$/iu.test(code)) {
    return undefined;
  }
  const implementation = getAddress(`0x${code.slice(8)}`);
  const runtime = await provider.request({
    method: 'eth_getCode',
    params: [implementation, 'latest'],
  });
  if (
    typeof runtime !== 'string' ||
    !matchesMigrationTemplate(account, implementation, runtime as Hex)
  ) {
    throw new Error('post_quantum_migration_code_mismatch');
  }
  return { address: implementation, codeHash: keccak256(runtime as Hex) };
}

export { template as migrationTemplate };
