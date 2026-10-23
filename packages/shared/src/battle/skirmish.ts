import { z } from 'zod';
import type { CombinePower, TerritoryEffects } from '../city/index.js';
import type { Army, UnitLoadouts } from '../units/index.js';
import { analyseBattle, BattleAnalysisSchema } from './analysis.js';
import { breakOut, perimeterFights, type Breakout, type BreakoutSide } from './perimeter.js';
import { bareBattlefield, BattlefieldSchema, type Battlefield } from './battlefield.js';
import {
  officerOutcomeOf,
  openingJam,
  simulate,
  type RatingFlats,
  type SideSetup,
  type SideState,
  type Simulation,
} from './engine.js';
import { OfficerOutcomeSchema, type BattleOfficer } from './officer.js';
import {
  BattleFindingSchema,
  findingsFor,
  narrate,
  standingReport,
  type BattleFinding,
} from './report.js';
import { mulberry32, seedFrom } from '../rng.js';
import { loyalSide, routContextOf, routSurvivors, winnerCasualties } from './rout.js';
import type { TrapWire } from './traps.js';

/**
 * Taking a location (GDD §A4): the seam every caller depends on.
 *
 * `SkirmishEngine` is an interface and the result shape is stable, so the model behind it can be
 * replaced without touching a route, a repository or a screen. It has been replaced once already:
 * the coin flip the maintainer asked for first is still here as {@link CoinFlipSkirmishEngine}, kept
 * because a test that wants a decided outcome should not have to construct a whole army to get one.
 *
 * The real model is {@link TacticalSkirmishEngine}, and it lives in the modules beside this file.
 * Everything that matters is seeded from `input.seed`, so a fight replays from the string on its
 * battle row.
 */

export const SkirmishSideSchema = z.enum(['attacker', 'defender']);

/** The board's coin flip. Still the middle of the range `rout.ts` tilts around. */
export const UNIT_FLEE_CHANCE = 0.5;

export interface SkirmishInput {
  /** Persisted on the row, so the fight replays from it. */
  seed: string;
  attackerName: string;
  defenderName: string;
  locationName: string;
  attacking: Army;
  defending: Army;
  /** The ground. Omitted means open ground and nothing dug in. */
  battlefield?: Battlefield;
  /** What each side's held territory is worth to its units (§A4). */
  attackerTerritory?: TerritoryEffects;
  defenderTerritory?: TerritoryEffects;
  /** What each side has slotted onto each of its units (`units/loadout.ts`). */
  attackerUpgrades?: UnitLoadouts;
  defenderUpgrades?: UnitLoadouts;
  /** §A5 teamwork: how much of an oversized force each side can actually deploy. */
  attackerCohesionPercent?: number;
  defenderCohesionPercent?: number;
  /**
   * The ring the defender left outside the fight (`battle/perimeter.ts`).
   *
   * Never enters the round loop, and only the defender may have one (maintainer, 2026-09-23). It
   * does something only when the defender wins: it cuts down the attacker's runners, which is how
   * a defence denies a beaten attacker their report.
   */
  defenderPerimeter?: Army;
  /** Names the row this fight belongs to, so the report can be filed against it. */
  battleId?: string;
  /**
   * §D1: the one officer leading each side, when there is one. Leading is always optional.
   *
   * At most one per side, and the type says so: a second officer would be a second set of perks
   * applying to the same crew, which is the thing the board capped at one.
   */
  attackerOfficer?: BattleOfficer;
  defenderOfficer?: BattleOfficer;
  /** The balance harness's flat points per side (`RatingFlats`). Never set by the game. */
  attackerFlat?: RatingFlats;
  defenderFlat?: RatingFlats;
  /**
   * The Combine legendary whose power the defence carries (`city/combine.ts`), when the ground is
   * the regime's and its leader for that district still lives. Defender-only: the Combine never
   * attacks. See `SideSetup.presence` in the engine for what each power does.
   */
  defenderPresence?: CombinePower;
  /**
   * The Razor Wire the attack walked through, when the defence set one (`battle/traps.ts`).
   * Attacker-only, for the reason every trap is: it is laid under a fight by whoever holds it.
   */
  attackerSlowed?: TrapWire;
  /** Which side, if either, is the Combine's: the other side's ANTI-COMBINE pays against it. */
  attackerGovernment?: boolean;
  defenderGovernment?: boolean;
  /** The faction mates' parts of each force, with what each sender's Rose Window pays them. */
  attackerAllies?: SideSetup['allies'];
  defenderAllies?: SideSetup['allies'];
}

export const SkirmishOutcomeSchema = z.object({
  winner: SkirmishSideSchema,
  log: z.array(z.string()),
  /** Losing units that ran. They go back to their owner's army. */
  fled: z.record(z.string(), z.number().int().nonnegative()),
  /** Losing units that did not. They are gone. */
  killed: z.record(z.string(), z.number().int().nonnegative()),
  /** What the *winner* paid. Dead outright: a winner does not rout. */
  winnerLosses: z.record(z.string(), z.number().int().nonnegative()).default({}),
  /**
   * The attacker's units that changed sides under Directive Xero (`changeOfHeart`), by unit id.
   *
   * Not in `killed` and not in `fled`: they are neither, and the settle has to know the
   * difference. A turned unit is taken off the attacker's books for good: it fights for him in
   * this fight only and is dead afterwards, on a plot as at a gate (maintainer, 2026-09-29).
   */
  turned: z.record(z.string(), z.number().int().nonnegative()).default({}),
  /** Units the Executioner finished after an exchange. Already inside `killed`; this is the count. */
  executed: z.number().int().nonnegative().default(0),
  /**
   * The same bodies by unit id, so the settle can keep them out of an Infirmary's recovery.
   *
   * `.default({})` rather than a required field: a stub engine writes an outcome by hand and has
   * no Executioner in it, and an empty force is the truthful answer for every fight he was not
   * over. Sums to `executed` in every fight the real engine ran.
   */
  executedForce: z.record(z.string(), z.number().int().nonnegative()).default({}),
  /** How many rounds it took. One means it was over before it started. */
  /**
   * Arca's ledgers of the dead, by the side that lost them and the unit id of the fallen:
   * the bodies that were too intimidated to fire when they fell (the Fight Pit pays them over),
   * those credited to a SPECTACLE shooter (paid twice) and those credited to the side's Wonders
   * of Engineering (the Robot Pit pays them over). Defaulted, because a stub engine
   * runs no fight and an empty ledger is the truthful answer for one.
   */
  kills: z
    .object({
      attacker: z.object({
        intimidated: z.record(z.string(), z.number().int().nonnegative()).default({}),
        spectacle: z.record(z.string(), z.number().int().nonnegative()).default({}),
        wonders: z.record(z.string(), z.number().int().nonnegative()).default({}),
      }),
      defender: z.object({
        intimidated: z.record(z.string(), z.number().int().nonnegative()).default({}),
        spectacle: z.record(z.string(), z.number().int().nonnegative()).default({}),
        wonders: z.record(z.string(), z.number().int().nonnegative()).default({}),
      }),
    })
    .default({
      attacker: { intimidated: {}, spectacle: {}, wonders: {} },
      defender: { intimidated: {}, spectacle: {}, wonders: {} },
    }),
  rounds: z.number().int().nonnegative().default(0),
  /** Per-side, per-visibility notes: see `report.ts`. */
  findings: z.array(BattleFindingSchema).default([]),
  /** What each side had left standing, and what state it was in. */
  standing: z
    .object({
      attacker: z.array(z.object({ name: z.string(), state: z.string(), left: z.number().int() })),
      defender: z.array(z.object({ name: z.string(), state: z.string(), left: z.number().int() })),
    })
    .default({ attacker: [], defender: [] }),
  /**
   * Losing runners the winning side's ring stopped on the way out. Already counted inside
   * {@link SkirmishOutcome.killed}. This is the breakdown, not a second set of casualties.
   */
  perimeterCaught: z.record(z.string(), z.number().int().nonnegative()).default({}),
  /**
   * What the winner's ring paid to stop them.
   *
   * A ring is a fight now rather than a toll, so it is no longer free to have set one: these come
   * off the perimeter that marches home. Nothing was ever deducted before, because nothing could
   * kill a ring.
   */
  perimeterLosses: z.record(z.string(), z.number().int().nonnegative()).default({}),
  /**
   * Whether the withdrawal came through the ring rather than being turned back by it.
   *
   * True when there was no ring at all, which is the honest answer to "were they stopped": nobody
   * was. Reports read it to tell a ring that held from a ring that was ridden through.
   */
  brokeThrough: z.boolean().default(true),
  battlefield: BattlefieldSchema.optional(),
  /**
   * §D1: what each side's officer did, and whether they were taken off the field.
   *
   * Null on a side nobody led, which is most fights. The settler reads `fell` to decide the
   * stretcher (§D4); nothing here says whether they were injured, because that needs a roll and a
   * margin the engine does not have.
   */
  officers: z
    .object({
      attacker: OfficerOutcomeSchema.nullable().default(null),
      defender: OfficerOutcomeSchema.nullable().default(null),
    })
    .default({ attacker: null, defender: null }),
  /**
   * §E: what each side's jammers laid on the other, as the lines formed (`UnitSpec.jammer`).
   *
   * The *opening* figure rather than the closing one, because that is what this crew brought:
   * the number falls as the jammers are killed, and a feat paid on the end state would pay less
   * for winning harder. `openingJam` is the one implementation, shared with the report.
   *
   * Each key is the jam that side **applied**, so `attacker` is what the attacker's Netrunners
   * did to the defender. Defaulted, because a stub engine has no stacks to read it off and every
   * stub in the tree would otherwise have to write two zeroes to say what absent already says.
   */
  jam: z
    .object({ attacker: z.number().min(0).default(0), defender: z.number().min(0).default(0) })
    .default({ attacker: 0, defender: 0 }),
  /**
   * UNDEAD (2026-10-19): how many times each side's units rose again in this fight. Defaulted, so a
   * stub engine with no stacks need not write two zeroes.
   */
  risen: z
    .object({
      attacker: z.number().int().min(0).default(0),
      defender: z.number().int().min(0).default(0),
    })
    .default({ attacker: 0, defender: 0 }),
  /**
   * The Geppetto's robots on each side (AD HOC ARMY, 2026-10-09): how many he made and how many
   * were destroyed. Never in `fled`, `killed` or `winnerLosses`, which are mustered units only.
   * Optional so a stub engine, which has no robots, need not write two zeroes.
   */
  adHocArmy: z
    .object({
      attacker: z.object({
        made: z.number().int().nonnegative(),
        lost: z.number().int().nonnegative(),
      }),
      defender: z.object({
        made: z.number().int().nonnegative(),
        lost: z.number().int().nonnegative(),
      }),
    })
    .optional(),
  /**
   * The full ledger (`battle/analysis.ts`), when the engine that ran this was the real one.
   *
   * Optional because a stub engine has no simulation behind it to analyse, and a stub is exactly
   * what half the server suite injects. A caller that wants the ledger checks for it rather than
   * every test double having to fabricate one.
   */
  analysis: BattleAnalysisSchema.optional(),
});
export type SkirmishOutcome = z.infer<typeof SkirmishOutcomeSchema>;

export interface SkirmishEngine {
  resolve(input: SkirmishInput): SkirmishOutcome;
}

/** The ledgers of a fight nobody fought: see `SkirmishOutcome.kills`. */
const emptyKills = (): SkirmishOutcome['kills'] => ({
  attacker: { intimidated: {}, spectacle: {}, wonders: {} },
  defender: { intimidated: {}, spectacle: {}, wonders: {} },
});

const total = (force: Army): number => Object.values(force).reduce((sum, count) => sum + count, 0);

/**
 * The real model.
 *
 * Runs the round simulation in `engine.ts`, then resolves the losers into those who ran and those
 * who did not. The two use the **same** stream in a fixed order: simulation first, rout second,
 * so the seed reproduces the whole thing and not just the first half.
 */
export class TacticalSkirmishEngine implements SkirmishEngine {
  resolve(input: SkirmishInput): SkirmishOutcome {
    const battlefield = input.battlefield ?? bareBattlefield(input.locationName);
    const simulation = simulate({
      seed: input.seed,
      battlefield: { ...battlefield, locationName: input.locationName },
      attacker: {
        name: input.attackerName,
        army: input.attacking,
        defending: false,
        ...(input.attackerTerritory ? { territory: input.attackerTerritory } : {}),
        ...(input.attackerUpgrades ? { upgrades: input.attackerUpgrades } : {}),
        ...(input.attackerCohesionPercent !== undefined
          ? { cohesionPercent: input.attackerCohesionPercent }
          : {}),
        ...(input.attackerOfficer ? { officer: input.attackerOfficer } : {}),
        ...(input.attackerFlat ? { flat: input.attackerFlat } : {}),
        ...(input.attackerSlowed ? { slowed: input.attackerSlowed } : {}),
        ...(input.attackerGovernment ? { government: true } : {}),
        ...(input.attackerAllies ? { allies: input.attackerAllies } : {}),
      },
      defender: {
        name: input.defenderName,
        army: input.defending,
        defending: true,
        ...(input.defenderTerritory ? { territory: input.defenderTerritory } : {}),
        ...(input.defenderUpgrades ? { upgrades: input.defenderUpgrades } : {}),
        ...(input.defenderCohesionPercent !== undefined
          ? { cohesionPercent: input.defenderCohesionPercent }
          : {}),
        ...(input.defenderOfficer ? { officer: input.defenderOfficer } : {}),
        ...(input.defenderPresence ? { presence: input.defenderPresence } : {}),
        ...(input.defenderFlat ? { flat: input.defenderFlat } : {}),
        ...(input.defenderGovernment ? { government: true } : {}),
        ...(input.defenderAllies ? { allies: input.defenderAllies } : {}),
      },
    });

    return outcomeFrom(simulation, input);
  }
}

/**
 * The rout roll and the report, from a finished simulation.
 *
 * Split out from the engine class so a test can drive a simulation directly and still get the
 * shape a caller sees, and so the two halves stay separately reviewable.
 */
export function outcomeFrom(simulation: Simulation, input: SkirmishInput): SkirmishOutcome {
  // A second stream, seeded from the same string with a suffix. Reusing the simulation's stream
  // would make the rout depend on exactly how many draws the round loop happened to take, so any
  // tuning pass would silently change every historical fight's survivors.
  const next = mulberry32(seedFrom(`${input.seed}:rout`));

  /*
   * The two sides as the settle sees them: without the turncoats (`Stack.turncoat`).
   *
   * A unit that changed sides under Directive Xero is neither side's to rout nor to recover. If
   * it stood in the losing line it does not walk home to the attacker it left, and it is not a
   * Combine body for the kill ledger; if it stood in the winning line it is not a loss an
   * infirmary brings back. The ones still standing at the end are dead with the fight.
   */
  const winnerSide = loyalSide(
    simulation.winner === 'attacker' ? simulation.attacker : simulation.defender,
  );
  const loserSide = loyalSide(
    simulation.winner === 'attacker' ? simulation.defender : simulation.attacker,
  );
  const lastRound = simulation.rounds.length;

  const routContext = routContextOf(simulation);
  const { fled, killed } = routSurvivors(loserSide, routContext, next);

  // The ring, and only the defender's, and only when the defence held: a beaten defender's
  // perimeter walks away without fighting, which is the whole gamble of setting one. Meeting it
  // is a second battle on the same ground (`perimeter.ts`), drawn from the rout's stream after the
  // rout itself, so a battle nobody ringed produces the exact stream it always did.
  const winnerRing = perimeterFights('defender', simulation.winner)
    ? (input.defenderPerimeter ?? {})
    : {};
  /*
   * The same two books the first fight ran on, so the second one is not fought bare.
   *
   * `breakOut` used to be handed an army and a battlefield and nothing else, which switched off
   * every crew effect, every fitted card and cohesion for both sides of it. The runners are the
   * losing side and the ring is the winner's, so the mapping is the simulation's own verdict.
   */
  const attackerBook: BreakoutSide = {
    ...(input.attackerTerritory ? { territory: input.attackerTerritory } : {}),
    ...(input.attackerUpgrades ? { upgrades: input.attackerUpgrades } : {}),
    ...(input.attackerCohesionPercent !== undefined
      ? { cohesionPercent: input.attackerCohesionPercent }
      : {}),
  };
  const defenderBook: BreakoutSide = {
    ...(input.defenderTerritory ? { territory: input.defenderTerritory } : {}),
    ...(input.defenderUpgrades ? { upgrades: input.defenderUpgrades } : {}),
    ...(input.defenderCohesionPercent !== undefined
      ? { cohesionPercent: input.defenderCohesionPercent }
      : {}),
  };
  const attackerWonIt = simulation.winner === 'attacker';
  const breakout = breakOut(
    {
      fleeing: fled,
      ring: winnerRing,
      battlefield: simulation.battlefield,
      seed: input.seed,
      context: routContext,
      runners: attackerWonIt ? defenderBook : attackerBook,
      guards: attackerWonIt ? attackerBook : defenderBook,
    },
    next,
  );
  const gotHome = breakout.escaped;
  const dead = mergeArmies(killed, breakout.caught);

  const findings: BattleFinding[] = findingsFor(simulation);
  const winnerLosses = winnerCasualties(winnerSide);
  // One narrative, two readers: the battle log and the report's prose section are the same lines.
  // They were not, and the report was the shorter of the two: it ended where the fight did and said
  // nothing about the withdrawal or the ring.
  const robots = simulation.adHocArmy ?? {
    attacker: { made: 0, lost: 0 },
    defender: { made: 0, lost: 0 },
  };
  const log = [
    ...narrate(simulation, findings),
    ...robotLines(robots),
    lossLine(gotHome, dead),
    ...ringLines(breakout),
  ];
  return {
    winner: simulation.winner,
    log,
    fled: gotHome,
    killed: dead,
    winnerLosses,
    turned: simulation.turned,
    executed: simulation.executed,
    executedForce: simulation.executedForce,
    kills: simulation.kills,
    rounds: lastRound,
    findings,
    standing: {
      attacker: standingReport(simulation.attacker),
      defender: standingReport(simulation.defender),
    },
    perimeterCaught: breakout.caught,
    perimeterLosses: breakout.ringLosses,
    brokeThrough: breakout.brokeThrough,
    officers: {
      attacker: officerOutcomeOf(simulation.attacker),
      defender: officerOutcomeOf(simulation.defender),
    },
    // What each side's jammers laid on the other as the lines formed. See the schema's note for
    // why it is the opening figure and not the closing one.
    jam: {
      attacker: openingJam(simulation.attacker),
      defender: openingJam(simulation.defender),
    },
    risen: {
      attacker: risenIn(simulation.attacker),
      defender: risenIn(simulation.defender),
    },
    battlefield: simulation.battlefield,
    adHocArmy: robots,
    analysis: analyseBattle({
      battleId: input.battleId ?? input.seed,
      locationName: input.locationName,
      simulation,
      log,
      fled: gotHome,
      winnerLosses,
      perimeter: {
        attacker: {},
        defender: input.defenderPerimeter ?? {},
      },
      perimeterCaught: breakout.caught,
      perimeterLosses: breakout.ringLosses,
      brokeThrough: breakout.brokeThrough,
      trap: null,
      // Who the defence stood under, so the report can name them. See `BattleAnalysis.underLeader`.
      ...(input.defenderPresence ? { underLeader: input.defenderPresence } : {}),
      infamy: { attacker: 0, defender: 0 },
    }),
  };
}

function mergeArmies(into: Army, extra: Army): Army {
  const merged: Army = { ...into };
  for (const [unitId, count] of Object.entries(extra)) {
    if (count > 0) merged[unitId] = (merged[unitId] ?? 0) + count;
  }
  return merged;
}

/** One line, and only when a ring actually caught somebody. Silence is the usual case. */
/**
 * What happened at the ring, when there was one.
 *
 * Two lines rather than one, because the second fight has two outcomes worth telling apart: a ring
 * that held and a ring that was ridden through are the same number of casualties and completely
 * different information about whether to set one again.
 */
function ringLines(breakout: Breakout): string[] {
  if (breakout.rounds === 0) return [];
  const stopped = total(breakout.caught);
  const ringDead = total(breakout.ringLosses);
  const lines = [
    breakout.brokeThrough
      ? 'The withdrawal came through the ring rather than stopping at it.'
      : 'The ring held, and the withdrawal broke against it.',
  ];
  if (stopped > 0)
    lines.push(`${stopped} got out of the fight and no further. The ring was waiting.`);
  if (ringDead > 0) lines.push(`Holding the ring cost ${ringDead}.`);
  return lines;
}

/** The Geppetto's robots in a line of the log, one per side that had any. */
function robotLines(robots: NonNullable<Simulation['adHocArmy']>): string[] {
  return (['attacker', 'defender'] as const)
    .filter((side) => robots[side].made > 0)
    .map((side) => {
      const { made, lost } = robots[side];
      return `The Geppetto made ${made} robot${made === 1 ? '' : 's'} for the ${side}, and ${lost} of them ${lost === 1 ? 'was' : 'were'} destroyed.`;
    });
}

function lossLine(fled: Army, killed: Army): string {
  const ran = total(fled);
  const dead = total(killed);
  if (ran === 0 && dead === 0) return 'Nobody was lost on the ground.';
  if (ran === 0) return `${dead} did not make it out.`;
  return `${ran} broke and ran; ${dead} did not.`;
}

/**
 * The board's original coin flip, kept.
 *
 * It reads none of the sheet and is not a model of anything: what it is good for is a test that
 * needs a decided outcome without an army behind it, and a fallback that cannot fail.
 */
export class CoinFlipSkirmishEngine implements SkirmishEngine {
  resolve(input: SkirmishInput): SkirmishOutcome {
    const next = mulberry32(seedFrom(input.seed));
    const attackerWins = next() < 0.5;
    const losers = attackerWins ? input.defending : input.attacking;

    const fled: Army = {};
    const killed: Army = {};
    for (const [unitId, count] of Object.entries(losers)) {
      let ran = 0;
      for (let i = 0; i < count; i += 1) if (next() < UNIT_FLEE_CHANCE) ran += 1;
      if (ran > 0) fled[unitId] = ran;
      if (count - ran > 0) killed[unitId] = count - ran;
    }

    return {
      winner: attackerWins ? 'attacker' : 'defender',
      kills: emptyKills(),
      log: [
        attackerWins
          ? `${input.locationName} changes hands. ${input.attackerName} holds it.`
          : `The push on ${input.locationName} breaks. ${input.defenderName} still holds it.`,
        lossLine(fled, killed),
      ],
      fled,
      killed,
      winnerLosses: {},
      turned: {},
      executed: 0,
      executedForce: {},
      rounds: 1,
      findings: [],
      standing: { attacker: [], defender: [] },
      // The coin flip has no ring: it reads no sheet, so there is nothing for a second fight to be
      // fought with. Nobody is stopped, nothing is paid for stopping them, and everybody who ran got
      // through, which is what `brokeThrough` means when there was no ring in the way.
      perimeterCaught: {},
      perimeterLosses: {},
      brokeThrough: true,
      // The coin flip reads no sheet, so it has no officer to report on either, and nobody
      // jammed anybody: there were no stacks to read a jam off.
      officers: { attacker: null, defender: null },
      jam: { attacker: 0, defender: 0 },
      risen: { attacker: 0, defender: 0 },
    };
  }
}

/** UNDEAD rises on one side of a fight, every stack summed (`Stack.risen`). */
function risenIn(side: SideState): number {
  return side.stacks.reduce((total, stack) => total + (stack.risen?.length ?? 0), 0);
}

/** The engine the server injects. Depend on the interface, never on this. */
export const defaultSkirmishEngine: SkirmishEngine = new TacticalSkirmishEngine();
