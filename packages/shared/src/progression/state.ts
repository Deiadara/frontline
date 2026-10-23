import { z } from 'zod';
import { effortScaleSeconds } from './effort.js';
import { applyPlayerXp, playerXpToNextLevel, type PlayerLevelProgress } from './curve.js';
import { playerLevelGrants, type PlayerLevelGrants } from './grants.js';
import { playerUnlocksBetween, type PlayerLevelUnlock } from './unlocks.js';

/**
 * The stored half of player progression (GDD §I): progress towards the next level. The level
 * itself is `Base.level` and stays there (INTERFACES §2 R1): this never restates it.
 */
export const ProgressionStateSchema = z.object({
  /** XP banked towards the next level. Always below `playerXpToNextLevel(base.level)`. */
  xpIntoLevel: z.number().int().min(0),
});
export type ProgressionState = z.infer<typeof ProgressionStateSchema>;

export function startingProgression(): ProgressionState {
  return { xpIntoLevel: 0 };
}

/**
 * §I1: the four things that pay XP, and what each is worth.
 *
 * Placeholder tuning, in the same spirit as `INFAMY_PER_RAID_WON`: the GDD names the sources but
 * not the numbers. W6 owns these values outright (INTERFACES §2 R7): no other workstream decides
 * what its own events are worth.
 *
 * `raidLost` exists because §I1 pays for *fighting* other players, not for winning; a lost raid
 * still taught you something, just less.
 *
 * Not every entry fires yet, and the table deliberately does not say which do: §I1 enumerates the
 * sources, so pricing all of them is the deliverable, and a system that arrives later names its
 * source rather than reopening what it is worth. Only `questCompleted` has no system to fire it.
 * There is no quest system, and §I1 is the one place in the GDD that mentions quests at all. Do not
 * read a key here as evidence that something awards it, and do not add a second producer for a key
 * that already has one.
 *
 * ## Widened, because levels stopped having a ceiling
 *
 * Four sources paid XP while the level curve was quadratic and uncapped, and three of them were
 * things a player does a handful of times a session. That is a curve nobody climbs. The board's
 * words were "battles, quests and a lot of stuff really", so the rule now is: **anything with a
 * clock on it pays when the clock runs out.** Research, a batch off the muster bench and signing
 * somebody all take real time and all now pay, which turns levelling into a consequence of playing
 * rather than a separate errand.
 *
 * The new figures are priced against `missionCompleted` by how long the thing takes and how much of
 * it a player can have running at once: research is the longest single commitment in the game and
 * pays the most; a muster batch is cheap and frequent and pays least.
 */
export const PLAYER_XP_AWARDS = {
  missionCompleted: 120,
  buildingConstructed: 60,
  questCompleted: 200,
  raidWon: 80,
  raidLost: 25,
  /** A project off the Archive board. The longest clock in the game, and one at a time. */
  researchCompleted: 150,
  /** A batch off the bench. Small and frequent: the roster is meant to pay in a trickle. */
  unitMustered: 20,
  /** Signing somebody out of the Bar. Once a day at most, so it can be worth something. */
  officerHired: 70,
  /**
   * Three pages into the Lab with nothing left in the game to find (`REIMAGINING_COMPLETE_XP`).
   *
   * Far and away the largest entry here, and it is meant to be: it is only reachable by a crew
   * holding or having bound every page there is, it costs three pages a press, and it is the only
   * thing left that bench can do. Priced flat rather than off the sheets that went in, because
   * there is no payout on the other side of it for their rarity to steer.
   */
  pagesReimagined: 5000,
  /**
   * A press at the Scrapyard while the crew holds the Spoil Heap (maintainer, 2026-10-09). The
   * figure here is the Heap's level 1 pay; the award passes the held level's own (`scrapyardXp`).
   */
  scrapyardBuild: 200,
  /**
   * A trophy hall's day (the Trophy Hall or the Courtroom, maintainer 2026-10-18). The figure is a
   * hall's level 1 pay for one unit type; the grant passes the wall's own (`trophyXpFor`).
   */
  trophyHall: 250,
} as const;

export type PlayerXpSource = keyof typeof PLAYER_XP_AWARDS;

/**
 * What one finished clock is worth: the source's anchor, moved by how long the thing actually took.
 *
 * The table above is a set of **anchors**, not a set of values, and until this existed only missions
 * read theirs that way. Everything else paid its anchor flat, which meant a fifty-five-second first
 * Gauntlet and a nine-hour level 20 both paid 60, a two-minute research project and a twelve-hour
 * one both paid 150, and the module note's own rule ("priced against `missionCompleted` by how long
 * the thing takes") was true of exactly one source.
 *
 * `effortScale` is the same sub-linear curve the mission board pays on, floor included, so the
 * relationship a player learns on one screen holds on the others: longer is worth more in total and
 * less per hour.
 */
export function xpForClock(source: PlayerXpSource, seconds: number): number {
  return Math.max(1, Math.round(PLAYER_XP_AWARDS[source] * effortScaleSeconds(seconds)));
}

/** The outcome of one XP award: the new position on the curve, plus what a level-up handed over. */
export interface PlayerXpAward {
  source: PlayerXpSource;
  xpGained: number;
  /** `Base.level` after the award. */
  level: number;
  progression: ProgressionState;
  /**
   * What clearing `level` costs in total: the denominator of a progress bar, not the remainder.
   * XP still to go is `xpToNextLevel - progression.xpIntoLevel`.
   */
  xpToNextLevel: number;
  levelsGained: number;
  /** §I2 grants at the new level. Unchanged when no level was gained. */
  grants: PlayerLevelGrants;
  /** §I3 unlocks crossed by this award: empty until the board files the catalogue. */
  unlocks: PlayerLevelUnlock[];
}

/**
 * An XP figure with the crew's percentage points on it, rounded the one way the award rounds.
 *
 * Exported so a screen quoting a job's XP and the report printing what it paid say the number the
 * award banks, rather than the figure before the district and the crew had their say.
 */
export function boostedXp(base: number, bonusPercent: number): number {
  return Math.round(base * (1 + Math.max(0, bonusPercent) / 100));
}

/**
 * Resolves one XP award end to end. Pure: the caller decides whether to persist it.
 *
 * This is the only place that turns an XP *source* into a level change, so a caller never has to
 * know the curve: it names what happened and gets back the new state.
 */
export function resolvePlayerXpAward(
  current: PlayerLevelProgress,
  source: PlayerXpSource,
  catalogue?: readonly PlayerLevelUnlock[],
  /**
   * Percentage points on the award, from the district and from whoever ran the thing.
   *
   * `factionXpBonus` off the structures and, on a finished project, `factionXpFromLeadership` off
   * the lead's charisma. Passed in as a plain number so this module never has to know what a
   * building or an Overseer is.
   */
  bonusPercent = 0,
  /**
   * The figure to pay instead of this source's table entry.
   *
   * For sources whose worth is not a constant: a mission is priced off its own clock, its kind
   * and the grade it was dealt (`missionXp`), so the table entry is its *anchor* rather than its
   * value.
   * `bonusPercent` still applies on top, because the district's contribution is a fact about the
   * crew rather than about the job.
   */
  amount?: number,
): PlayerXpAward {
  const base = amount ?? PLAYER_XP_AWARDS[source];
  const xpGained = boostedXp(base, bonusPercent);
  const advance = applyPlayerXp(current, xpGained);
  return {
    source,
    xpGained,
    level: advance.level,
    progression: { xpIntoLevel: advance.xpIntoLevel },
    xpToNextLevel: playerXpToNextLevel(advance.level),
    levelsGained: advance.levelsGained,
    grants: playerLevelGrants(advance.level),
    unlocks: playerUnlocksBetween(current.level, advance.level, catalogue),
  };
}
