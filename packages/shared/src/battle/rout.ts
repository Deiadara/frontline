import { COMBINE_LEADERS } from '../city/combine.js';
import type { Army } from '../units/index.js';
import { luckyFleeChance } from './luck.js';
import { perceptionShare } from './engine.js';
import type { SideState, Simulation, Stack } from './engine.js';

/**
 * Who gets away (GDD §A4).
 *
 * The board's rule was a coin flip per unit, and the coin flip is still the *base*: what changed
 * is that the sheet now tilts it. A Road Reaver on a bike and a Colossus that walks do not have
 * the same odds of leaving a lost fight, and a system where they do makes speed a stat that only
 * matters on the way in.
 *
 * Four things move it, and all four are things a player chose:
 *
 * - **Speed against the enemy's speed.** Outrunning the pursuit is most of getting clear.
 * - **Stealth.** Not being found is the other way.
 * - **Breaking early.** A stack that routed in round two walked away from a fight that was still
 *   happening; one that held to the end was still standing there when it ended.
 * - **Whose ground it is.** Withdrawing across a district you do not hold costs more.
 * - **The day's luck.** The one thing on this list nobody chose: see `luck.ts`.
 *
 * Clamped at both ends, so no unit is ever certain to escape and none is ever doomed. A certainty
 * either way would collapse the decision it exists to create.
 */

/** The board's coin flip, still the middle of the range. */
export const BASE_FLEE_CHANCE = 0.5;

export const MIN_FLEE_CHANCE = 0.12;
/** 0.95 from 0.88 on 2026-09-21: the escape terms below saturate here, and stealth had nowhere to go. */
export const MAX_FLEE_CHANCE = 0.95;

/**
 * A full speed advantage over the pursuit is worth this much flee chance.
 *
 * Both escape weights were retuned on 2026-09-21 against the eight-ratings ladder (they were
 * 0.3 and 0.15). Getting home is most of what speed and stealth are worth in a fight, and stealth
 * cannot go much further than this: the term is clamped at `MAX_FLEE_CHANCE`, and a weight past
 * about 0.6 puts a 50-stealth line on the cap already, so a better one gains nothing.
 */
export const SPEED_ESCAPE_WEIGHT = 0.45;

/** ...and being unfindable, this much. */
export const STEALTH_ESCAPE_WEIGHT = 0.6;

/** Breaking on the first round rather than the last is worth this much. */
export const EARLY_BREAK_WEIGHT = 0.12;

/** Losing on ground you do not hold costs this much. */
export const AWAY_PENALTY = 0.08;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/**
 * The fastest thing the other side still has *in the fight*: what a withdrawal has to outrun.
 *
 * Broken stacks are skipped (2026-09-17). A side can win a fight with one of its own stacks routed,
 * and men who ran are not chasing anybody: counting them let a winner's fastest unit set the
 * pursuit speed from halfway to its own rear. Measured on 10 Razors and 5 Road Reavers: routing the
 * Reavers left the chase at 65, their speed, rather than dropping to what the Razors can do.
 */
export function pursuitSpeed(enemy: SideState): number {
  return enemy.stacks.reduce(
    (fastest, stack) =>
      stack.alive > 0 && stack.brokeAt === null
        ? Math.max(fastest, stack.effective.speed)
        : fastest,
    0,
  );
}

export interface FleeContext {
  pursuit: number;
  /** The losing side's luck on the day, in percentage points. See `luck.ts`. */
  luck?: number;
  /** The round the fight ended on, so an early break can be told from a last stand. */
  lastRound: number;
  /** Whether the losing side was the one that came here. */
  away: boolean;
  /**
   * What the winner's PERCEPTION leaves of the runners' stealth (`perceptionShare`): a half, a
   * quarter at PERCEPTION II, whole without it.
   */
  perceived?: number;
}

/**
 * A side as the settle sees it: without the units that changed sides under Directive Xero
 * (`Stack.turncoat`). They are neither side's to rout nor to recover.
 */
export function loyalSide(side: SideState): SideState {
  return { ...side, stacks: side.stacks.filter((stack) => stack.turncoat !== true) };
}

/**
 * What the loser of a finished fight has to get away from: the settle's reading and the forecast's,
 * from one place, so the screen's "walk out" figure is rolled on the chance the rout will use.
 */
export function routContextOf(simulation: Simulation): FleeContext {
  const attackerWon = simulation.winner === 'attacker';
  return {
    pursuit: pursuitSpeed(loyalSide(attackerWon ? simulation.attacker : simulation.defender)),
    lastRound: simulation.rounds.length,
    away: !attackerWon,
    luck: (attackerWon ? simulation.defender : simulation.attacker).luck,
    perceived: perceptionShare(attackerWon ? simulation.attacker : simulation.defender),
  };
}

export function fleeChance(stack: Stack, context: FleeContext): number {
  const speedEdge = clamp((stack.effective.speed - context.pursuit) / 100, -1, 1);
  const stealth = (stack.effective.stealth * (context.perceived ?? 1)) / 100;
  const brokeAt = stack.brokeAt ?? context.lastRound;
  const early = context.lastRound <= 1 ? 0 : 1 - (brokeAt - 1) / Math.max(1, context.lastRound - 1);

  return clamp(
    BASE_FLEE_CHANCE +
      SPEED_ESCAPE_WEIGHT * speedEdge +
      STEALTH_ESCAPE_WEIGHT * stealth +
      EARLY_BREAK_WEIGHT * early +
      luckyFleeChance(context.luck ?? 0) -
      (context.away ? AWAY_PENALTY : 0),
    MIN_FLEE_CHANCE,
    MAX_FLEE_CHANCE,
  );
}

/** The unit ids that never leave their plot: the Combine's three legendaries. */
const STANDS_AND_DIES: ReadonlySet<string> = new Set(
  COMBINE_LEADERS.map((leader) => leader.unitId),
);

/**
 * The chance each standing body of this losing stack gets away: {@link fleeChance}, except that a
 * Combine legendary does not run (bug pass, 2026-09-29): he stands on one plot and nowhere else,
 * and the plot falling is his death (`city/combine.ts`). A leader in `fled` was gone from the
 * world with no kill on anybody's ledger.
 */
export function escapeChance(stack: Stack, context: FleeContext): number {
  return STANDS_AND_DIES.has(stack.unit.id) ? 0 : fleeChance(stack, context);
}

/**
 * Splits the losing side into those who ran and those who did not.
 *
 * Rolled per *individual*, not per stack: one roll for a stack of twenty would mean twenty Razors
 * all live or all die, which is a very different game from the one the numbers describe. Draws come
 * from the shared stream, so the whole fight is still one seed.
 */
export function routSurvivors(
  losing: SideState,
  context: FleeContext,
  next: () => number,
): { fled: Army; killed: Army } {
  const fled: Army = {};
  const killed: Army = {};

  for (const stack of losing.stacks) {
    /*
     * §D4: the officer is not on this list, whichever way the fight went.
     *
     * They never die, so they are never in `killed`, and they always come home, so putting them in
     * `fled` would be a lie the server would then act on: both maps are `Army` records the settler
     * merges straight back into a roster, and a synthesised officer id landing in one would credit
     * a crew a unit that does not exist. Their fate is `officerOutcomeOf` and nothing else.
     */
    if (stack.officer !== undefined) continue;
    // Everything that fell during the fight is already dead; only the standing get a roll.
    const dead = stack.started - stack.alive;
    if (dead > 0) killed[stack.unit.id] = (killed[stack.unit.id] ?? 0) + dead;

    // A Combine legendary's draws are still taken at a chance of zero (`escapeChance`), so every
    // other roll in the rout lands where it always did.
    const chance = escapeChance(stack, context);
    let ran = 0;
    for (let i = 0; i < stack.alive; i += 1) if (next() < chance) ran += 1;
    if (ran > 0) fled[stack.unit.id] = (fled[stack.unit.id] ?? 0) + ran;
    const caught = stack.alive - ran;
    if (caught > 0) killed[stack.unit.id] = (killed[stack.unit.id] ?? 0) + caught;
  }

  return { fled, killed };
}

/** What the winning side lost. Every unit that fell is gone; the standing ones simply stand. */
export function winnerCasualties(winning: SideState): Army {
  const killed: Army = {};
  for (const stack of winning.stacks) {
    // The officer is never a casualty: see `routSurvivors`, same reason.
    if (stack.officer !== undefined) continue;
    const dead = stack.started - stack.alive;
    // Accumulated, not assigned (bug pass, 2026-09-23). Every sibling that builds an army out of
    // stacks uses `+=`, and this one did not. No winner's side holds two stacks with the same unit
    // id today, because `loyal()` strips the turncoats before this runs, but `changeOfHeart` is
    // the one thing in the engine that makes such a pair and `breakOut` calls this on sides it did
    // not build that invariant for.
    if (dead > 0) killed[stack.unit.id] = (killed[stack.unit.id] ?? 0) + dead;
  }
  return killed;
}
