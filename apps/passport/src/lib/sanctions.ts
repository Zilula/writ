import type { PrincipalRecord } from '@passport/core';

/**
 * Sanctions screen. Stub interface for the MVP (SPEC §3, §8): returns clear for
 * everyone except a demo denylist. A production build routes this to an OFAC /
 * sanctions-list provider behind the same boolean contract.
 */
const DENYLIST = new Set(
  (process.env.SANCTIONS_DENYLIST ?? '').split(',').map((s) => s.trim()).filter(Boolean),
);

export async function screenSanctions(principal: PrincipalRecord): Promise<boolean> {
  // true = clear to proceed.
  return !DENYLIST.has(principal.id);
}
