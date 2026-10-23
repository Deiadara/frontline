import { envLabel, mergeLabels } from '../city/labels.js';
import { findUnit, type Army } from '../units/index.js';
import type { Battlefield } from './battlefield.js';
import { markedUnit, type LineRules } from './line.js';

/**
 * SCARECROW (the Quiet Ward at level 5, maintainer 2026-10-19): the ground a side's Twins fight on
 * turns Eerie by how many of them stand on that side, allies' counted, and never lowers a tier
 * the ground already had.
 *
 * Worked out once, on the battlefield `simulate` is handed, before a line forms: the engine, the
 * forecast (which runs `simulate`) and the report all read the one ground that comes out.
 */

/** The counts that reach each Eerie tier, highest first. */
export const SCARECROW_TIERS: readonly (readonly [count: number, tier: number])[] = [
  [500, 4],
  [200, 3],
  [50, 2],
  [10, 1],
];

/** The Eerie tier one side's SCARECROW units lay, or 0. */
export function scarecrowTier(army: Army, rules: LineRules): number {
  let count = 0;
  for (const [unitId, units] of Object.entries(army)) {
    const spec = findUnit(unitId);
    if (spec && (units ?? 0) > 0 && markedUnit(spec, rules).scarecrow === true) count += units ?? 0;
  }
  return SCARECROW_TIERS.find(([at]) => count >= at)?.[1] ?? 0;
}

/** The battlefield with both sides' SCARECROW on it: max(existing, laid), never lower. */
export function withScarecrow(
  battlefield: Battlefield,
  sides: readonly { army: Army; rules: LineRules }[],
): Battlefield {
  const tier = Math.max(0, ...sides.map(({ army, rules }) => scarecrowTier(army, rules)));
  if (tier === 0) return battlefield;
  return { ...battlefield, labels: mergeLabels(battlefield.labels, [envLabel('eerie', tier)]) };
}
