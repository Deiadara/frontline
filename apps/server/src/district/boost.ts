import {
  BUILD_BOOST_MS,
  boostedQueue,
  burnPercent,
  buildBoostActive,
  buildBoostOilCost,
  canAfford,
  spendResources,
  type Base,
  type BuildBoostRefusal,
  type PartialResources,
} from '@frontline/shared';
import type { Repositories } from '../db/repos/index.js';
import { standingEffectsFor } from '../crew/standing.js';

/**
 * What the burn costs this crew right now: the Generator's price with the ground's cut off it
 * (Shaft Nine). The one figure the purchase charges, its refusal quotes and `/me` hands the
 * dialog, so the button, its tooltip and the bill cannot disagree.
 */
export function buildBoostOilFor(repos: Repositories, base: Base, now: Date = new Date()): number {
  return buildBoostOilCost(
    base.buildings,
    standingEffectsFor(repos, base, now).buildBoostOilPercent,
  );
}

/**
 * What one burn takes off this crew's build queue: 25%, or 30% with Furnace Row Pumps at level 5
 * (2026-10-17). The figure the purchase re-times with, `/me` hands the dialog and the notice
 * prints, so the three cannot disagree.
 */
export function buildBoostPercentFor(
  repos: Repositories,
  base: Base,
  now: Date = new Date(),
): number {
  return burnPercent(standingEffectsFor(repos, base, now).buildBoostExtraPercent);
}

/**
 * Buying the Generator's two-hour burn (§B4).
 *
 * One write, and it does three things at once because they have to happen together: it takes the
 * oil, it stamps the district's `buildBoostUntil`, and it re-times everything already in the build
 * queue. The third is the part that would be easy to leave out and is exactly what the maintainer asked
 * for: "the boost applies to work already in the queue as well as work queued during it".
 *
 * Buying a second burn while one runs is **refused**, not stacked and not extended. The refusal is
 * a rule about arithmetic rather than a balance decision: `boostedQueue` shortens what is left of
 * each order, so running it twice would take a quarter off a quarter and a player who bought two
 * hours twice would get a bigger discount than one who bought four.
 */

export type BoostResult =
  | { kind: 'refused'; reason: BuildBoostRefusal }
  | { kind: 'lit'; base: Base; paid: PartialResources };

export function buyBuildBoost(
  repos: Repositories,
  base: Base,
  now: Date,
  admin = false,
): BoostResult {
  const oil = buildBoostOilFor(repos, base, now);
  if (oil <= 0) return { kind: 'refused', reason: 'no_generator' };
  if (buildBoostActive(base.economy.buildBoostUntil, now)) {
    return { kind: 'refused', reason: 'already_running' };
  }

  const price: PartialResources = admin ? {} : { oil };
  if (!canAfford(base.resources, price)) return { kind: 'refused', reason: 'cannot_afford' };

  const lit: Base = {
    ...base,
    resources: spendResources(base.resources, price),
    // Re-timed once, here. Every later read of the queue sees ordinary frozen durations, so
    // nothing else in the game has to learn that a burn exists.
    // Deeper for a crew holding Furnace Row Pumps at level 5 (`buildBoostExtraPercent`).
    buildQueue: boostedQueue(base.buildQueue, now, buildBoostPercentFor(repos, base, now)),
    economy: {
      ...base.economy,
      buildBoostUntil: new Date(now.getTime() + BUILD_BOOST_MS).toISOString(),
    },
  };

  repos.bases.updateResources(lit.id, lit.resources);
  repos.bases.updateDistrict(lit.id, lit.buildings, lit.buildQueue);
  repos.bases.updateEconomy(lit.id, lit.economy);
  return { kind: 'lit', base: lit, paid: price };
}
