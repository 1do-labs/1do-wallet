import {
  accountPlan,
  directDeployment,
  prepareDeployment,
} from './pq-onboarding';

describe('Hegota PQ onboarding', () => {
  const key = `0x${'11'.repeat(40)}` as `0x${string}`;
  it('matches the factory simulation and pins address-specific runtime code', () => {
    const { account } = accountPlan(key);
    expect(account).toBe('0x8332aD395e44744866991797824FB332AdbF3a8D');
    const other = accountPlan(`0x${'22'.repeat(40)}` as `0x${string}`).account;
    expect(directDeployment(account).codeHash).not.toBe(
      directDeployment(other).codeHash,
    );
  });
  it('stops on a different network before any contract call', async () => {
    const request = jest.fn().mockResolvedValue('0x1');
    await expect(
      prepareDeployment({ request }, accountPlan(key).account, key),
    ).rejects.toThrow('post_quantum_hegota_only');
    expect(request).toHaveBeenCalledTimes(1);
  });
});
