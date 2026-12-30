import { migrationPlan, migrationPin, migrationTemplate } from './pq-migration';
const owner = '0x1111111111111111111111111111111111111111';
const key = `0x${'12'.repeat(40)}` as const;
it('uses shared targets with distinct account, key and expiry commitments', () => {
  const first = migrationPlan(owner, key);
  const second = migrationPlan(
    '0x2222222222222222222222222222222222222222',
    key,
  );
  expect(first.migrator).toBe(second.migrator);
  expect(first.implementation).toBe(second.implementation);
  expect(first.digest(10n)).not.toBe(second.digest(10n));
  expect(first.digest(10n)).not.toBe(first.digest(11n));
  expect(first.digest(10n)).not.toBe(
    migrationPlan(owner, `0x${'13'.repeat(40)}`).digest(10n),
  );
});
it('requires the permanent shared target and pinned frame gate', async () => {
  const request = jest.fn().mockResolvedValue('0x');
  await expect(
    migrationPin(
      { request },
      owner,
      '0xef0100' + migrationTemplate.migrator.slice(2),
    ),
  ).resolves.toBeUndefined();
  await expect(
    migrationPin({ request }, owner, '0xef0101' + owner.slice(2)),
  ).rejects.toThrow('code_mismatch');
  await expect(
    migrationPin(
      { request },
      owner,
      '0xef0101' + migrationTemplate.runtime.slice(2),
    ),
  ).rejects.toThrow('code_mismatch');
});
