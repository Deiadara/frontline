import {
  markIndex,
  markFromPoints,
  featMeasureKey,
  FEATS,
  evaluateFeats,
  findFeat,
  readyCount,
  liftedFeatReward,
  splitFeatReward,
  type FeatReward,
  type Base,
  type FeatProgress,
  type FeatSnapshot,
  type FeatWaste,
  type FeatsResponse,
} from '@frontline/shared';
import type { Repositories } from '../db/repos/index.js';
import { featSnapshot, overseerSnapshot } from './snapshot.js';
import { featClaimRoom } from './room.js';
import { officerLiftRoom, standingEffectsFor } from '../crew/standing.js';

/**
 * Every threshold the catalogue asks the Overseer's sheet about.
 *
 * Computed once at module load rather than on every read. The set is decided by the catalogue,
 * which is a constant, so recomputing it per request would be the same answer a few thousand times
 * a minute. See `overseerSnapshot` for why these are not simply enumerated.
 */
const OVERSEER_THRESHOLDS: readonly number[] = [
  ...new Set(
    FEATS.filter((feat) => feat.measure === 'overseer_skills_at').map((feat) => Number(feat.scope)),
  ),
].filter((threshold) => Number.isFinite(threshold));

/**
 * Everything a feat could ask about this crew, including the half that lives on their Overseer.
 *
 * Split out from `featSnapshot` because the Overseer is on the *account* and not on the crew, so
 * it needs a second lookup that the pure state walk has no business doing.
 */
export function snapshotFor(repos: Repositories, base: Base): FeatSnapshot {
  const user = repos.users.findById(base.ownerId);
  const overseer = user?.overseerId ? repos.overseers.findById(user.overseerId) : undefined;
  const grade = officerLiftRoom(repos, base).overseerPoints;
  return {
    ...featSnapshot(repos, base),
    ...overseerSnapshot(overseer?.attributes, OVERSEER_THRESHOLDS),
    // The Overseer's own grade, on the sheet the crew screen grades (2026-10-04).
    [featMeasureKey('overseer_grade')]: grade === null ? 0 : markIndex(markFromPoints(grade)),
  };
}

export function progressFor(repos: Repositories, base: Base): FeatProgress[] {
  return evaluateFeats(FEATS, snapshotFor(repos, base), repos.feats.claimed(base.id));
}

/**
 * The whole feats screen.
 *
 * Progress only, never the catalogue: see `api.feats.ts` for why the descriptions stay on the
 * client. Locked rows are sent too, rather than filtered out, because the screen draws them as
 * shut doors and a ladder that simply stopped would read as a bug.
 */
export function projectFeats(repos: Repositories, base: Base, now: Date): FeatsResponse {
  const progress = progressFor(repos, base);
  return {
    progress,
    waste: wasteQuotes(repos, base, progress, now),
    rewardPercent: featRewardPercentFor(repos, base, now),
    ready: readyCount(progress),
    claimed: progress.filter((one) => one.state === 'claimed').length,
    serverNow: now.toISOString(),
  };
}

/**
 * What each waiting rung would throw away if it were collected now (maintainer ruling, 2026-09-23).
 *
 * Ready rungs only, and nothing at all when none is waiting. That is not a micro-optimisation:
 * `featClaimRoom` walks the garrisons, the columns, the missions, the sleepers and the allied
 * postings to count beds, and the feats screen is refetched on almost every nudge the live channel
 * sends. A crew with an empty backlog is the common case and pays none of it.
 *
 * Only the rungs that lose something are in the map, so the usual answer is `{}` and the client's
 * test for "does this need a dialog" is a lookup that misses.
 */
/** Chrome Row's lift on every feat this crew collects (`feat_reward`, 2026-10-18). */
export function featRewardPercentFor(repos: Repositories, base: Base, now: Date): number {
  return standingEffectsFor(repos, base, now).featRewardPercent;
}

/** What collecting this feat pays this crew now: the catalogue's reward with the crew's lift. */
export function featRewardFor(featId: string, percent: number): FeatReward | undefined {
  const reward = findFeat(featId)?.reward;
  return reward === undefined ? undefined : liftedFeatReward(reward, percent);
}

function wasteQuotes(
  repos: Repositories,
  base: Base,
  progress: readonly FeatProgress[],
  now: Date,
): Record<string, FeatWaste> {
  const ready = progress.filter((one) => one.state === 'ready');
  if (ready.length === 0) return {};

  const room = featClaimRoom(repos, base, now);
  const percent = featRewardPercentFor(repos, base, now);
  const quotes: Record<string, FeatWaste> = {};
  for (const one of ready) {
    const reward = featRewardFor(one.id, percent);
    if (reward === undefined) continue;
    /*
     * Each rung against the **whole** room, not against what the ones above it left.
     *
     * A quote answers "what happens if I press this one", and only one of them is ever pressed:
     * the claim route pays a single feat against the room it reads for itself. Spending the
     * ceiling down across the list, the way Collect All has to, would quote a waste on rungs that
     * would land in full if the player took them in any other order.
     */
    const { wasted } = splitFeatReward(reward, room);
    if (wasted !== undefined) quotes[one.id] = wasted;
  }
  return quotes;
}

/**
 * How many are waiting, for the badge on the bottom bar.
 *
 * The same evaluation the screen does, which is deliberate: a badge saying three over a screen
 * showing two would be two answers to one question. It is a handful of indexed reads plus a walk
 * over a constant array, and it rides on the `/me` poll the shell already runs.
 */
export function featsReadyCount(repos: Repositories, base: Base): number {
  return readyCount(progressFor(repos, base));
}
