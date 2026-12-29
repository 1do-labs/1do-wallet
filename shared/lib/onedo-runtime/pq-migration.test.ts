import { keccak256, padHex, sliceHex, type Address, type Hex } from 'viem';
import {
  migrationDeploymentKey,
  migrationPlan,
  matchesMigrationTemplate,
  migrationPin,
  migrationTemplate as template,
} from './pq-migration';

const account = '0x1111111111111111111111111111111111111111';
const key = `0x${'12'.repeat(40)}` as Hex;
const { implementation } = migrationPlan(account, key);
function runtime(owner: Address = account) {
  let code = template.runtime;
  for (const [field, value] of Object.entries({
    account: padHex(owner),
    implementation: padHex(implementation),
    seed: padHex(sliceHex(key, 0, 20), { dir: 'right' }),
    root: padHex(sliceHex(key, 20), { dir: 'right' }),
  })) {
    for (const offset of template.fields[
      field as 'account' | 'implementation' | 'seed' | 'root'
    ]) {
      const pos = offset * 2 + 2;
      code = code.slice(0, pos) + value.slice(2) + code.slice(pos + 64);
    }
  }
  return code as Hex;
}

describe('same-address migration template', () => {
  it('binds deterministic deployment to both the EOA and PQ key', () => {
    expect(migrationPlan(account, key).implementation).toBe(implementation);
    expect(
      migrationPlan('0x2222222222222222222222222222222222222222', key)
        .implementation,
    ).not.toBe(implementation);
    expect(
      migrationPlan(account, `0x${'34'.repeat(40)}`).implementation,
    ).not.toBe(implementation);
    expect(() => migrationPlan(account, `0x${'12'.repeat(32)}`)).toThrow(
      'invalid_post_quantum_public_key',
    );
  });

  it('recovers the public key only from the exact deployment for this sender', () => {
    const { to, data } = migrationPlan(account, key);
    expect(migrationDeploymentKey(account, to, data)).toBe(key);
    expect(migrationDeploymentKey(account, account, data)).toBeUndefined();
    expect(migrationDeploymentKey(to, to, data)).toBeUndefined();
    expect(
      migrationDeploymentKey(account, to, data.slice(0, -2)),
    ).toBeUndefined();
    expect(
      migrationDeploymentKey(account, to, `0xff${data.slice(4)}`),
    ).toBeUndefined();
  });

  it('rejects runtime changes and account substitution', () => {
    expect(matchesMigrationTemplate(account, implementation, runtime())).toBe(
      true,
    );
    expect(
      matchesMigrationTemplate(
        account,
        implementation,
        runtime('0x2222222222222222222222222222222222222222'),
      ),
    ).toBe(false);
    expect(
      matchesMigrationTemplate(
        account,
        implementation,
        `${runtime().slice(0, -2)}00` as Hex,
      ),
    ).toBe(false);
  });

  it('admits only a committed permanent marker with reviewed code', async () => {
    const request = jest.fn().mockResolvedValue(runtime());
    await expect(
      migrationPin({ request }, account, `0xef0100${implementation.slice(2)}`),
    ).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
    await expect(
      migrationPin({ request }, account, `0xef0101${implementation.slice(2)}`),
    ).resolves.toStrictEqual({
      address: implementation,
      codeHash: keccak256(runtime()),
    });
    request.mockResolvedValue('0x6000');
    await expect(
      migrationPin({ request }, account, `0xef0101${implementation.slice(2)}`),
    ).rejects.toThrow('post_quantum_migration_code_mismatch');
  });
});
