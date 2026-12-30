import { migrationMarker } from '../../../test/lib/pq-migration-runtime';
import { verifyWalletAccount } from './pq-onboarding';
import { migrationTemplate } from './pq-migration';

describe('Hegota PQ onboarding', () => {
  const wallet = '0x1111111111111111111111111111111111111111';
  it.each([
    '0x',
    '0x6000',
    migrationMarker(false),
    '0xef0100' + migrationTemplate.runtime.slice(2),
  ])('rejects non-permanent code %s', async (code) => {
    const request = jest.fn().mockResolvedValue(code);
    await expect(verifyWalletAccount({ request }, wallet)).rejects.toThrow(
      'post_quantum_code_mismatch',
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
});
