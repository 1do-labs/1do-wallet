import type { Hex } from 'viem';
import { migrationTemplate as template } from '../../shared/lib/onedo-runtime/pq-migration';

export function migrationMarker(permanent: boolean): Hex {
  const target = permanent ? template.runtime : template.migrator;
  return `0xef010${permanent ? 1 : 0}${target.slice(2)}`;
}
