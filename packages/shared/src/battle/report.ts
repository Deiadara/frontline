import { z } from 'zod';
import { COMBAT_CONTEXT_LABELS, type UnitModifierId } from '../units/index.js';
import type { Battlefield } from './battlefield.js';
import { engagementMultiplier, exchange } from './matchup.js';
import { moraleState, MORALE_STATE_LABELS } from './morale.js';
import {
  asFormed,
  jamPercent,
  mendShare,
  openingJam,
  type Simulation,
  type SideState,
  type Stack,
} from './engine.js';

/**
 * Turning a simulation into something a player reads (GDD §A5).
 *
 * The design constraint is the interesting part: **not everything the engine knew may be shown.**
 * A report that prints every multiplier turns a fight into a spreadsheet and hands a player the
 * exact counter-list without their ever having spied on anything. A report that prints only the
 * result teaches nothing and reads as a coin flip.
 *
 * So each finding carries a visibility, and the three are used for different things:
 *
 * - `shared`: both sides saw it happen. The ground, the outcome, who broke.
 * - `own`: only the side it belongs to. Your own units' modifiers; the enemy's are theirs.
 * - `implied`: never stated as a number, only as its consequence. "Your Snipers never got a shot
 *   off" is the whole of what a player is told about an engagement multiplier of 0.4, and it is
 *   enough to act on without being enough to solve.
 */

export const FINDING_VISIBILITIES = ['shared', 'own', 'implied'] as const;
export const FindingVisibilitySchema = z.enum(FINDING_VISIBILITIES);

export const FINDING_KINDS = [
  'ground',
  'engagement',
  'resistance',
  'morale',
  /**
   * What somebody who never fired a shot did.
   *
   * The report could see damage, ground and nerve, and nothing else, so the one mechanic whose
   * whole point is "how many walk out of it" was invisible in the one place it is measured: a
   * player whose Stitchers saved forty units read a casualty list and concluded the medics did
   * nothing. A finding is what turns a support unit from an act of faith into a thing you can see
   * working.
   */
  'support',
] as const;
export const FindingKindSchema = z.enum(FINDING_KINDS);

export const BattleFindingSchema = z.object({
  side: z.enum(['attacker', 'defender']),
  /** What the finding is about, so a reader can group or filter without parsing the prose. */
  kind: FindingKindSchema,
  visibility: FindingVisibilitySchema,
  text: z.string(),
});
export type BattleFinding = z.infer<typeof BattleFindingSchema>;

/** An engagement multiplier at or above this was decisive enough to say something about. */
export const DOMINANT_ENGAGEMENT = 1.25;

/** ...and at or below this, the unit may as well not have been there. */
export const SMOTHERED_ENGAGEMENT = 1.02;

const sideOf = (simulation: Simulation, side: SideState): 'attacker' | 'defender' =>
  side === simulation.attacker ? 'attacker' : 'defender';

/** The average engagement a stack got across everything it was shooting at. */
function averageEngagement(stack: Stack, enemy: SideState): number {
  const targets = enemy.stacks.filter((target) => target.started > 0);
  if (targets.length === 0) return 1;
  // Through `engagementMultiplier`, not a second copy of its arithmetic: the report carried its
  // own `0.45` and `0.6` and would have silently drifted the first time either was tuned.
  const total = targets.reduce(
    (sum, target) => sum + engagementMultiplier(stack.effective, target.effective),
    0,
  );
  return total / targets.length;
}

/**
 * The one thing about each side's own force worth telling them.
 *
 * Deliberately one line per side rather than a table. A player who is told "the Reavers ran the
 * Snipers down" learns the rule; a player handed thirteen multipliers learns the spreadsheet, and
 * then plays the spreadsheet.
 */
function engagementFindings(
  simulation: Simulation,
  side: SideState,
  enemy: SideState,
): BattleFinding[] {
  const live = side.stacks.filter((stack) => stack.started > 0);
  if (live.length === 0) return [];

  const scored = live
    .map((stack) => ({ stack, score: averageEngagement(stack, enemy) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  const worst = scored[scored.length - 1];
  const findings: BattleFinding[] = [];
  const which = sideOf(simulation, side);

  if (best && best.score >= DOMINANT_ENGAGEMENT) {
    findings.push({
      side: which,
      kind: 'engagement',
      visibility: 'implied',
      text: `The ${best.stack.unit.name} were fighting the battle they were built for.`,
    });
  }
  if (worst && worst.score <= SMOTHERED_ENGAGEMENT && worst !== best) {
    findings.push({
      side: which,
      kind: 'engagement',
      visibility: 'implied',
      text: `The ${worst.stack.unit.name} never got to do what they are for.`,
    });
  }
  return findings;
}

/** Resistances that mattered: stated as an effect, never as the percentage on the sheet. */
function resistanceFindings(
  simulation: Simulation,
  side: SideState,
  enemy: SideState,
): BattleFinding[] {
  const findings: BattleFinding[] = [];
  for (const stack of side.stacks) {
    if (stack.started === 0) continue;
    for (const target of enemy.stacks) {
      if (target.started === 0) continue;
      const modifiers: readonly UnitModifierId[] = stack.unit.modifiers;
      const { parts } = exchange(stack.effective, modifiers, target.effective, target.morale);
      if (parts.type <= 0.5) {
        findings.push({
          side: sideOf(simulation, side),
          kind: 'resistance',
          visibility: 'implied',
          text: `Whatever the ${stack.unit.name} were shooting, the ${target.unit.name} were built to walk through it.`,
        });
      } else if (parts.type >= 1.3) {
        findings.push({
          side: sideOf(simulation, side),
          kind: 'resistance',
          visibility: 'implied',
          text: `The ${target.unit.name} had no answer at all to what the ${stack.unit.name} carry.`,
        });
      }
    }
  }
  // One is a lesson; six is a table. Keep the sharpest, and never the same sentence twice: the
  // loop walks every pair, so two stacks of the same kind used to produce the line twice over.
  const seen = new Set<string>();
  return findings
    .filter((finding) => !seen.has(finding.text) && seen.add(finding.text))
    .slice(0, 2);
}

/** What the ground was worth. Shared: both sides stood on it. */
function groundFindings(battlefield: Battlefield): BattleFinding[] {
  const named = battlefield.contexts
    .filter((context) => context !== 'defending' && context !== 'outnumbered')
    .map((context) => COMBAT_CONTEXT_LABELS[context].when);
  if (named.length === 0) return [];
  return [
    {
      side: 'defender',
      kind: 'ground',
      visibility: 'shared',
      text: `Fought ${named.join(', ')}.`,
    },
  ];
}

/**
 * What the field hospital was worth, stated as units rather than as a percentage.
 *
 * `own`, not `shared`: how well the other side's medics did is not something you can see from
 * across a street, and telling the attacker would hand them the counter for free.
 */
function supportFindings(simulation: Simulation, side: SideState): BattleFinding[] {
  /*
   * The share as the lines formed, the way `jamFindings` reads the jam (bug pass, 2026-09-29).
   *
   * Read off the side as it ended, the share was zero whenever the line the medics were treating
   * had broken or died, which is every lost fight: the finding was missing from all 135 losses in
   * a 400-seed sweep, and the "overrun" line below it could never be reached, because dead medics
   * also read zero.
   */
  const share = mendShare(asFormed(side));
  if (share <= 0) return [];

  const medics = side.stacks.filter((stack) => stack.unit.mends === true);
  if (medics.length === 0) return [];
  const name = medics[0]!.unit.name;
  const standing = medics.reduce((total, stack) => total + stack.alive, 0);
  const saved = `roughly ${Math.round(share * 100)}% of what came at the line never counted`;

  return [
    {
      side: sideOf(simulation, side),
      kind: 'support',
      visibility: 'own',
      text:
        standing === 0
          ? `The ${name} were overrun. Until they fell, ${saved}.`
          : `The ${name} kept working: ${saved}.`,
    },
  ];
}

/**
 * What the jammers did, and what it felt like on the other end (maintainer, 2026-09-18).
 *
 * The same argument `supportFindings` makes for medics, and the jam needed it more: a Netrunner
 * deals twenty damage, so a player reading a casualty list saw a unit that killed nobody and
 * concluded it had done nothing, when it may have taken forty per cent off what every card on the
 * other side's sheets was worth for the whole fight.
 *
 * Two findings, because a jam is the one mechanic in the report that happens *to* somebody:
 *
 * - the jammer's own side gets the number, the way it gets its medics' number;
 * - the other side gets it `implied`, with no figure at all. That is what `implied` is for, and
 *   it is the right reading here: a crew that has just been jammed knows their shots landed
 *   soft, and telling them exactly how soft would hand them the counter-list for free.
 */
function jamFindings(simulation: Simulation, side: SideState, enemy: SideState): BattleFinding[] {
  const opened = openingJam(side);
  if (opened <= 0) return [];

  const jammers = side.stacks.filter((stack) => stack.unit.jammer === true);
  const name = jammers[0]?.unit.name ?? 'The jammers';
  const alive = jammers.reduce((total, stack) => total + stack.alive, 0);
  const held = jamPercent(side);
  const figure = Math.round(opened);
  // What the jam does since 2026-09-27 (`jammedSheet`): it strips that share of what the enemy's
  // modifications add. The line said "off their armour and their damage", the effect it replaced.
  const took = `${figure}% off what their modifications give them`;

  /*
   * Four endings, and the difference between two of them is the point.
   *
   * A jam stops when `jamPercent` reads zero, and there are two ways to get there that a player
   * would act on differently: the jammers were killed, or they broke and ran. `alive` separates
   * them, and the first draft of this did not, so a stack that routed with every one of its
   * units standing was reported as "the last of them went down".
   */
  const ending = (): string => {
    if (held <= 0 && alive === 0)
      return `The ${name} were inside them for a while: ${took}, until the last of them went down and it stopped.`;
    if (held <= 0)
      return `The ${name} were inside them for a while: ${took}, until they broke and ran and it stopped.`;
    if (held < opened - 1)
      return `The ${name} stayed in their systems: ${took} at the start, ${Math.round(held)}% by the end.`;
    return `The ${name} stayed in their systems the whole way: ${took}.`;
  };

  return [
    {
      side: sideOf(simulation, side),
      kind: 'support',
      visibility: 'own',
      text: ending(),
    },
    {
      side: sideOf(simulation, enemy),
      kind: 'support',
      visibility: 'implied',
      text: 'Something was riding your augmentations. Your plate felt thin and your shots landed soft.',
    },
  ];
}

function moraleFindings(simulation: Simulation, side: SideState): BattleFinding[] {
  const broken = side.stacks.filter((stack) => stack.brokeAt !== null);
  if (broken.length === 0) return [];
  const first = broken.reduce((a, b) => ((a.brokeAt ?? 0) <= (b.brokeAt ?? 0) ? a : b));
  return [
    {
      side: sideOf(simulation, side),
      kind: 'morale',
      visibility: 'shared',
      text: `The ${first.unit.name} went first, in round ${first.brokeAt}. ${
        broken.length > 1 ? `${broken.length - 1} more followed them.` : 'The rest held.'
      }`,
    },
  ];
}

export function findingsFor(simulation: Simulation): BattleFinding[] {
  return [
    ...groundFindings(simulation.battlefield),
    ...engagementFindings(simulation, simulation.attacker, simulation.defender),
    ...engagementFindings(simulation, simulation.defender, simulation.attacker),
    ...resistanceFindings(simulation, simulation.attacker, simulation.defender),
    ...resistanceFindings(simulation, simulation.defender, simulation.attacker),
    ...supportFindings(simulation, simulation.attacker),
    ...supportFindings(simulation, simulation.defender),
    ...jamFindings(simulation, simulation.attacker, simulation.defender),
    ...jamFindings(simulation, simulation.defender, simulation.attacker),
    ...moraleFindings(simulation, simulation.attacker),
    ...moraleFindings(simulation, simulation.defender),
  ];
}

const standing = (side: SideState): number =>
  side.stacks.reduce((total, stack) => total + stack.alive, 0);
/**
 * A side's force as the analysis counts it (`committed`): the officer is not one of the units, and
 * a unit that changed sides under Directive Xero is counted with the side that marched it in. The
 * log's opening line counted every stack, so it said 21 where the report beside it said 20 for a
 * crew with an officer, and moved the turned from one side's figure to the other's.
 */
const started = (side: SideState): number =>
  side.stacks.reduce(
    (total, stack) =>
      total + (stack.officer === undefined && stack.turncoat !== true ? stack.started : 0),
    0,
  );

/**
 * The narrative log: the part a player actually reads.
 *
 * Written as events rather than as figures. The numbers are all on the report beside it; this is
 * the thing that has to make a defeat legible in four lines.
 */
export function narrate(simulation: Simulation, findings: readonly BattleFinding[]): string[] {
  const { attacker, defender, battlefield, winner } = simulation;
  const log: string[] = [];
  const turned = Object.values(simulation.turned).reduce((total, count) => total + count, 0);
  const moving = started(attacker) + turned;

  log.push(
    started(defender) === 0
      ? `${moving} moving on ${battlefield.locationName}. It is standing empty, or looks it.`
      : `${moving} moving on ${battlefield.locationName}. ${defender.name} has ${started(defender)} on the ground.`,
  );

  const ground = findings.find((finding) => finding.kind === 'ground');
  if (ground) log.push(ground.text);

  for (const record of simulation.rounds) {
    // UNDEAD (2026-10-19): a death that did not take.
    for (const { name, vitality } of record.rose ?? []) {
      log.push(
        `Round ${record.round}: ${name} fell and rose again, with ${Math.round(vitality)} vitality.`,
      );
    }
    const broke = [...record.attackerBroke, ...record.defenderBroke];
    if (broke.length > 0) log.push(`Round ${record.round}: ${broke.join(' and ')} broke.`);
  }

  log.push(
    winner === 'attacker'
      ? `${battlefield.locationName} changes hands. ${attacker.name} holds it.`
      : `The push on ${battlefield.locationName} breaks. ${defender.name} still holds it.`,
  );

  if (simulation.settledBy === 'cap') {
    // Not "neither side broke": `cap` means both lines still had somebody fighting at the round
    // limit, and in 81 of 83 cap fights in a 5,000-fight sweep a stack had broken, often on a line
    // the log had just printed (bug pass, 2026-09-29).
    log.push(
      'Both lines were still in it when time ran out. It was called on who was left standing.',
    );
  } else if (simulation.settledBy === 'collapse') {
    // Both lines went down in the same round, so there was nobody left standing to call it on and
    // the ground went to whoever had more of a force left on the field. Said out loud, because a
    // mutual wipeout reported as an ordinary win is a result a player cannot account for.
    log.push('Both lines went down together. The ground went to whoever had more left on it.');
  }

  for (const finding of findings) {
    if (finding.visibility === 'implied') log.push(finding.text);
  }

  return log;
}

/** The state each side finished in, for the readout beside the log. */
export function standingReport(side: SideState): { name: string; state: string; left: number }[] {
  return side.stacks
    .filter((stack) => stack.started > 0)
    .map((stack) => ({
      name: stack.unit.name,
      state: MORALE_STATE_LABELS[stack.brokeAt === null ? moraleState(stack.morale) : 'routed'],
      left: stack.alive,
    }));
}

export { standing, started };
