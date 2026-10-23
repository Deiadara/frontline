import { withScarecrow } from './scarecrow.js';
import {
  envLabel,
  labelEffectPercent,
  labelText,
  noTerritoryEffects,
  type CombinePower,
  type EnvLabelId,
  type TerritoryEffects,
} from '../city/index.js';
import {
  AD_HOC_ARMY_ID,
  adHocArmyAt,
  adHocArmyPerRound,
  capRating,
  findUnit,
  findUnitModification,
  fittedFor,
  upgradedStats,
  tagFigure,
  tagLevel,
  TAG_FIGURES,
  UNIT_RULES,
  type Army,
  type FittedUpgrades,
  type UnitLoadouts,
  type UnitSpec,
  type UnitStats,
  type UnitTier,
} from '../units/index.js';
import { bareBattlefield, type Battlefield } from './battlefield.js';
import {
  bareLineRules,
  fieldedUnit,
  fightingSlots,
  markedUnit,
  standsInLine,
  type LineRules,
} from './line.js';
import { packBonusPercent } from '../units/collective.js';
import {
  effectiveStats,
  outnumberedWeight,
  type Effective,
  type UnitFightContext,
} from './effects.js';
import { doorLevelOf, doorPerksFor, NO_DOOR_PERKS, type DoorPerks } from './doors.js';
// Kept exported from here because every caller in the game imports the engine's own names for
// these, and they are the engine's rules: the module split is about the import graph, not about
// where they belong.
export { bareLineRules, fieldedUnit, fightingSlots, markedUnit, standsInLine, type LineRules };
// Collective moved to a leaf so `raid.ts` can spend the same curve on carry without a cycle.
// Re-exported here because every caller of the offense half already imports it from the engine.
export { MAX_PACK_BONUS, PACK_HALF, packBonusPercent } from '../units/collective.js';
import { exchange, threatWeight } from './matchup.js';
import {
  moraleDelta,
  moraleFireShare,
  moraleState,
  PURSUIT_LOSS,
  type MoraleShock,
  type MoraleState,
  WINNING_RELIEF,
  MORALE_THRESHOLDS,
} from './morale.js';
import { drawLuck } from './luck.js';
import { softCap } from './soft-cap.js';
import type { TrapWire } from './traps.js';
import {
  officerTargetShare,
  officerUnit,
  type BattleOfficer,
  type OfficerOutcome,
} from './officer.js';
import { mulberry32, seedFrom } from '../rng.js';

/**
 * The fight itself.
 *
 * One commitment, one resolution, one report: the player sets a force and reads what happened,
 * the way Grepolis and Tribal Wars work. Underneath it is a **round simulation** rather than a
 * single formula, which is the split most auto-resolvers land on: a formula can tell you that you
 * lost and a simulation can tell you *that the Snipers never got a shot off*, and the second is
 * what makes a defeat worth reading and a roster worth thinking about.
 *
 * Four properties are load-bearing and each is pinned by a test:
 *
 * - **Deterministic.** Every draw comes from one seeded stream, so a fight replays from the string
 *   on its battle row for as long as the code is unchanged.
 * - **Simultaneous.** Both sides fire from the same snapshot, so nothing wins by being first in an
 *   array: the single most common way a round loop develops a silent bias.
 * - **Calibrated.** With counters, morale and terrain neutral it reproduces the industry reference
 *   curve in `attrition.ts`. That is what keeps tuning honest.
 * - **Bounded.** It always terminates, and it always terminates with somebody holding the ground.
 */

/**
 * A fight is decided on the day. Past this, the stronger remaining force takes it. 25 since
 * 2026-10-09 (maintainer), up from 12, so a slow fight between two good lines is fought out
 * rather than called on power.
 */
export const MAX_ROUNDS = 25;

/**
 * Fraction of a defender's health pool one round of a matched attacker's offense removes.
 *
 * Tuned by measurement, not derived. It sets how long a fight runs, and everything about how a
 * report reads follows from that, but it is also not a free dial. Too high and the loser is wiped
 * in one round before it fires back, which makes winning nearly free; too low and morale decides
 * the fight before casualties matter, which makes it a coin flip. Both failure modes were measured
 * on the way to a 4:1 running two rounds and a near-even fight running six or seven.
 *
 * **It has to move whenever damage and hit points are rescaled against each other**, because a
 * round removes `offense / vitality` of a pool and nothing else here reads either number in
 * absolute terms. Damage went to a 0..700 scale and hit points to 0..1000, which is three times
 * the damage per point of health the roster used to carry, so this is a third of the 0.2 it was
 * tuned to. Same fights, same lengths, bigger figures on the sheet.
 */
export const ROUND_DAMAGE_SCALE = 0.2 / 3;

/**
 * How much massing units is worth beyond the units themselves: Lanchester's square law, weighted
 * by how much of the force can actually concentrate its fire.
 *
 * Ranged units get the full edge and melee gets none, which is Lanchester's original observation:
 * aimed fire from a distance can be concentrated on one target, and men with blades can only fight
 * the man in front of them. It is also what makes the reference curve's `^1.5` come out of a round
 * loop that is otherwise linear.
 */
export const CONCENTRATION_EDGE = 0.28;

/** Concentration never turns a numbers advantage into a rout on its own. */
export const MAX_CONCENTRATION = 1.6;

/**
 * The share of a side that is actually in contact, given the ground's frontage.
 *
 * Combat width (`battlefield.ts`). Units past the frontage are queuing, not fighting: they cannot
 * shoot, though they are still there to absorb losses and to rotate forward as the front rank
 * falls. The rotation needs no code of its own and never did: this is recomputed every round off
 * who is *still fighting*, so as the front rank falls the queue behind it becomes the front rank
 * and the side goes on firing at the width of the ground. Measured on open ground (frontage 48),
 * 300 Razors against 60 won every seed and walked away with 287 of them.
 *
 * Which is worth knowing when tuning: depth is already staying power, so "bring five times as
 * many" is free. The cap holds a deep side's *output* at the width of the ground while its pool
 * goes on growing without limit. An attempt to price that was tried and reverted; the note below
 * this one says what happened and why the fire is the wrong lever.
 */
/**
 * How much of a queued body's fire still lands, per point of its range (maintainer, 2026-09-21).
 *
 * Combat width says a force past the frontage is queuing, not fighting. That was true of every
 * unit alike, so range bought nothing on narrow ground, which is backwards: a rifle line's second
 * rank shoots over the first. A stack with range 100 now fires `SECOND_RANK_FIRE` of its queued
 * share on top of its engaged share; a stack with range 0 fires none of it. This is the use range
 * has that no other rating does, and it is what the frontage mechanic always implied.
 */
export const SECOND_RANK_FIRE = 0.8;

export function engagedUnits(side: SideState, frontage: number): number {
  return Math.min(fighting(side), Math.max(1, effectiveFrontage(side, frontage)));
}

/**
 * How far a crew's own co-ordination widens the ground it is fighting on: in full up to the knee,
 * then less for every point after, closing on the ceiling and never reaching it.
 *
 * A corridor is a corridor. Cohesion is a real answer to combat width and deliberately not a
 * complete one: a crew that solves overstacking by hiring an organiser would put the mechanic back
 * where it was before frontage existed. It was a hard +50% until 2026-10-01, which two officers and
 * the Organiser signature passed, so every cohesion point after that bought nothing. The curve
 * keeps +50% at +49.4, takes +64 to +57.3 and +100 to +63.7, and never reaches +65.
 */
export const COHESION_KNEE = 45;
export const COHESION_CEILING = 65;

/** The share the front is widened by, as a percentage, after the curve. */
export function cohesionWidening(percent: number): number {
  return softCap(Math.max(0, percent), COHESION_KNEE, COHESION_CEILING);
}

/** This side's usable frontage: the ground's, widened by what the crew can co-ordinate. */
export function effectiveFrontage(side: SideState, frontage: number): number {
  return frontage * (1 + cohesionWidening(side.cohesionPercent) / 100);
}

/**
 * An overstack penalty was tried here and reverted (maintainer, 2026-09-18). Do not re-add it
 * without reading this.
 *
 * The idea was Hearts of Iron IV's: combat width caps output, so add a price for exceeding it.
 * What shipped took a share of the attacker's fire, 15 points per frontage-worth of excess to a
 * ceiling of 45, charged to the attacker alone so that a choke point would favour whoever held it.
 * Measured afterwards, it failed in both directions at once.
 *
 * **It did not make depth cost anything.** 300 attackers against 60 on open ground won all 60
 * seeds either way, losing 5.9 men with the penalty and 13 without. At 3000 against 60 the penalty
 * cost 1.4 men. Soak scales with the pool and has no ceiling, the fire cut has one, and a fight
 * ends on a morale cascade in two or three rounds before a fire cut can compound.
 *
 * **And it made even fights unwinnable.** Identical armies on identical ground, attacker wins out
 * of 60: 48 v 48 went 30, 96 v 96 went 9, and **150 v 150 and 300 v 300 both went 0**. On ground
 * narrower than the roster, no unit could win an even attack at all. Cohesion, the advertised
 * counter, does not reach it: past four times the width the penalty is pinned at its ceiling and
 * widening the ground by half cannot bring it back under.
 *
 * A symmetric version was measured too and is not the answer either: it restores fairness
 * (150 v 150 back to 14 of 60) and leaves depth exactly as free, while giving up the one thing the
 * attacker-only version bought, since a choke stops favouring its holder (40 v 40 in a corridor
 * went from 0 of 60 to 32).
 *
 * If depth is to cost something, the lever is not the fire. It is the soak, or a cap that grows
 * with the excess rather than stopping at a constant.
 */

/**
 * How much a side's fire is worth this round, as a fraction of what its whole strength would be.
 *
 * Applied to each stack's contribution rather than to the side's total, so a force that is over the
 * frontage loses output evenly across its stacks instead of arbitrarily silencing whichever
 * happened to be last in the array.
 */
export function frontageShare(side: SideState, frontage: number): number {
  const standing = fighting(side);
  return standing <= 0 ? 0 : engagedUnits(side, frontage) / standing;
}

/**
 * What an ambush is worth: one opening exchange before the defender is in position.
 *
 * The `ambush` sheet was, until now, a second `urban_bonus` with a different name: same context,
 * same arithmetic, no reason to prefer one over the other. This is what it was always supposed to
 * mean, and with the rout roll it is the combat use `stealth` has: a stack gets its opening strike
 * in proportion to how much of the force can hide and how badly the other side can see.
 *
 * Still a *fraction* of a round: the share is scaled by the stealth edge, which is never more than
 * one and in practice a quarter or less. A free round is a coin flip decided before the fight
 * starts, which is the thing every design note on first-strike mechanics warns about. One, from
 * 0.6, on 2026-09-21, as far as the eight-ratings ladder could push stealth (see
 * `STEALTH_UNTAGGED_SHARE` and `docs/BATTLE-ENGINE.md`, "The eight ratings").
 */
export const AMBUSH_ROUND_SHARE = 1;

/**
 * Where the ambush stops paying in full, and the share of a round it closes on and never reaches.
 *
 * The note above says a fraction of a round, never a whole one, and the product could reach one:
 * a Specter at stealth 100 against the Abomination, which sees nothing, opened with 1.000 of a
 * round (maintainer ruling P10-E, 2026-10-02: cap it below a round). A curve rather than a `min`,
 * by the 2026-09-29 rule (`softCap`): more stealth always buys a little more. Ordinary ambushes,
 * a quarter of a round or less, are under the knee and do not move; the Specter's reads 0.80.
 */
export const AMBUSH_KNEE = 0.6;
export const AMBUSH_CEILING = 0.85;

/**
 * How much a stack without the `ambush` mark still counts towards the opening strike, per body.
 *
 * Stealth was a rating that did nothing in a fight unless the sheet also carried the mark: every
 * other unit's stealth was read only on the way out (`rout.ts`). The maintainer's 2026-09-21 rule
 * that the eight ratings sit at set strengths against each other needs stealth to be worth
 * something to a line that has it, so an unmarked stack now hides at this share of a marked one.
 * Zero would be the old behaviour exactly.
 */
export const STEALTH_UNTAGGED_SHARE = 0.6;

/**
 * What an Opening Hit is worth, as a share of one round's fire (`UnitSpec.strikes_first`).
 *
 * Deliberately smaller than {@link AMBUSH_ROUND_SHARE}. An ambush is the attacker's alone, it is
 * paid for in stealth, and a side that can see gets most of it back; this one is on the sheet, both
 * sides get it, and nothing the enemy brings turns it off. A volley that cannot be prevented has to
 * be worth less than one that can, or the counterplay stops being worth buying.
 *
 * Sized against the strongest thing on the same surface. `bulwark` is +70% toughness on one sheet
 * and `tracking` takes half of every target's dodge, both of which are worth more than a third of
 * a round to the stacks that carry them; this is under both and it is unconditional.
 */
export const FIRST_STRIKE_SHARE = 0.35;

/**
 * The share of a line's unit slots that has to be jammers before the jam reaches {@link MAX_JAM}
 * (`UnitSpec.jammer`).
 *
 * A quarter, which is {@link MEND_FULL_COVER}'s ratio, and for the same reason: what a speciality
 * is worth depends on the size of the line it is working for. Four Netrunners (12 slots) in a
 * party of 48 slots jam the other side at the full figure; four in a party of 200 slots manage a
 * quarter of it.
 *
 * Counted in unit slots on both sides of the ratio since 2026-09-30 (maintainer, "jam by slots").
 * It was bodies against bodies, which charged a 3-slot Netrunner twice: three beds, and one body's
 * worth of jam. Twelve slots of them in a hundred-body line cut about 7% of the card gains.
 */
export const JAM_FULL_SHARE = 0.25;

/**
 * Where a jamming line past {@link JAM_FULL_SHARE} tops out, as a multiple of {@link MAX_JAM}:
 * 18.7 on nominal ground, approached and never reached.
 *
 * The maintainer's rule for unit effects (2026-09-29) is that nothing hard-caps, so the share is
 * exact up to the full quarter and then climbs slowly (`softCap`), the shape the taunt has
 * (`TAUNT_CEILING`). One more Netrunner is always worth a little, and a line of nothing but
 * Netrunners is still a line that cannot shoot.
 */
export const JAM_SHARE_CEILING = 1.1;

/**
 * The deepest jam a full jamming line reaches on nominal ground, in percent.
 *
 * Since 2026-09-27 (maintainer) the percent is what the enemy's modifications lose
 * (`jammedSheet`), not a cut to the whole line's armour and damage; Wonders of Engineering have
 * their own cut (`wonderJam`). The history below measured the old effect and set the number, which
 * the new one kept.
 *
 * **Measured, not reasoned to.** The first draft was 25, chosen against the old sapper's cut
 * on the argument that a jam buys two things at once (the enemy's armour *and* their damage) so
 * a point of it should be worth about two of a sapper's. That argument was wrong, and the way it
 * was wrong is worth keeping: 25 made a Netrunner a bad trade at every size. Equal slots a side,
 * one army spending some of them on Netrunners and the other spending all of them on the line,
 * over 200 seeds each way round, against a mirror baseline that sits at 49/51:
 *
 * | jam | 2 Netrunners in 60 slots of Snipers | 2 in 80 slots of Breakers |
 * | --- | --- | --- |
 * | 25 | 22% / 17% | 40% / 47% |
 * | 40 | **50% / 49%** | **56% / 59%** |
 * | 50 | 76% / 73% | 68% / 71% |
 * | 70 | 99% / 99% | 85% / 88% |
 *
 * Forty, where a small detachment pays for the slots it takes off the line and nothing more.
 * Over-investing still loses: four of them read 40/42 and six read 9/14, which is the shape this
 * should have. A jammer is somebody you bring a couple of, beside a line, and never the line.
 *
 * That table counted the share in bodies and cut the whole line's armour and damage, so neither
 * its figures nor its shape describe today's jam; the figure it set was kept through both changes.
 *
 * **Seventeen since 2026-09-30** (maintainer: Netrunners "about as good if a bit better than the
 * average unit against units with modifications", with their price raised). Measured in the
 * situational balance run, four Netrunners beside a line against normal units carrying two and
 * three cards each: at 40 they were worth 1.7 and 2.1 times the median fighter of equal cost, at
 * 17 with the new price and sheet 1.08 and 1.15.
 *
 * There is no counter to it on any sheet: no armour, no resistance, no saving roll. The only
 * answer is to kill them, and {@link jamPercent} is read fresh every round so killing them works
 * on the next one.
 */
export const MAX_JAM = 17;

/**
 * The ceiling on a jam once the ground has had its say, approached and never reached.
 *
 * {@link MAX_JAM} is what a full jamming line is worth *in nominal conditions*. The ground moves
 * it (see {@link jamCondition}), and a Netrunner in a crammed unlit basement with the Lab's
 * programmes behind it can be worth half again what the sheet says. This is the limit on that: the
 * jam answers to no stat on the receiving sheet, so an unbounded multiplier would eventually be a
 * unit that turns the other side's armour off. Half again the nominal maximum: a speciality is
 * allowed to be the answer to something and never allowed to be the end of it.
 *
 * A hard stop until 2026-09-30 (maintainer, "smooth both"). The jam is exact up to
 * {@link MAX_JAM_KNEE} and curves from there (`softCap`), so a better room is still worth a little
 * more than a worse one. Both are read off {@link MAX_JAM}, so a retune of it carries them along.
 */
export const MAX_JAM_CEILING = MAX_JAM * 1.5;
/** Where the ground-scaled jam stops being exact and starts to curve: a quarter over nominal. */
export const MAX_JAM_KNEE = MAX_JAM * 1.25;

/** A jam once the ground has scaled it: exact to the knee, then curving towards the ceiling. */
export function groundedJam(scaled: number): number {
  return softCap(scaled, MAX_JAM_KNEE, MAX_JAM_CEILING);
}

/** Per-round swing, the Grepolis "luck" idea at a tighter spread so it averages out over a fight. */
export const ROUND_LUCK = 0.12;

/** ...and a single roll for the whole fight, which does not average out. This one is the story. */
export const BATTLE_LUCK = 0.1;

export interface Stack {
  unit: UnitSpec;
  effective: Effective;
  /** Units still standing. */
  alive: number;
  /**
   * UNDEAD (2026-10-19): the vitality it rose with each time it fell, in order. Absent until it
   * first rises. See {@link settle}.
   */
  risen?: number[];
  /** Health pool, `alive × vitality` at full strength. The sum of {@link Stack.bodies}. */
  pool: number;
  /**
   * The same health, one entry per standing body, front to back.
   *
   * This is the ledger the damage walk runs on (`takeDamage`) and the one any per-body rule reads.
   * The first entry is the body taking fire now and the only one that is ever part-hurt; every
   * body behind it is whole. `alive` is this array's length and `pool` is its sum, and both are
   * rebuilt from it by `settle` after every write, so nothing writes to either directly.
   *
   * Introduced 2026-09-21 for the Executioner, whose rule is about a body's own health rather than
   * a stack's total, and kept as the model for anything else that wants to be: a unit that hits
   * harder when it is low, a medic that treats the worst-hurt first, a report that says who came
   * home carrying a wound.
   */
  bodies: number[];
  morale: number;
  /** The round it broke, or null while it is still fighting. */
  brokeAt: number | null;
  /** Units that started the fight: the denominator for every casualty figure. */
  started: number;
  /**
   * The net casualty deficit this stack has already been charged morale for (`moralePhase`).
   *
   * The casualty shock is charged on the *increase* in a stack's cumulative net deficit (its own
   * losses so far less `WINNING_RELIEF` of the enemy's), not on each round's losses netted
   * against each round's. Netting round by round made the shock depend on whether your body fell
   * in the same round as theirs, which for a six-body stack is a coin flip: measured 2026-09-21,
   * +15% vitality on the attacker of a small skirmish lost twelve points of win rate because it
   * moved one death from round three to round four. This ledger is what makes the charge
   * path-independent.
   */
  charged: number;
  /**
   * This stack's offense on its own sheet, refits folded in and the ground left out.
   *
   * The denominator {@link jamPercent} measures a situation against: `effective.offense` over
   * this is exactly what the ground, the weather and the crew's percentages did to the unit, and
   * nothing else. Stored rather than recomputed because the fitted list is only in hand while
   * the stack is being built.
   *
   * It has to be the *upgraded* sheet, not the catalogue's, and that is the whole reason this
   * field exists. The workshop's refits are flat points of offense (Guided Rounds is +72), which
   * is a rounding error on a Sniper's 350 and a **4.6x multiplier** on a Netrunner's 20. Read
   * against the catalogue figure, the cheapest scope in the game took a jamming line from 40% to
   * the hard ceiling on its own, and the three refits that fit the sheet were indistinguishable
   * from one another. Read against the upgraded sheet the refit cancels, which is the honest
   * answer: a better gunsight makes a unit shoot better, and how well it is *jamming* is a
   * question about where it is standing.
   *
   * The whole sheet rather than the one figure, because `noiseOnEnemy` needs the rest of it:
   * what a racket costs a unit is decided by its armour and its morale as well
   * (`labelEffectPercent`), and those have to be the fitted numbers for the same reason the
   * offense does.
   */
  sheet: UnitStats;
  /**
   * What this stack's fitted modifications add to the numbers a round reads, against the same unit
   * unfitted on the same ground (maintainer, 2026-09-27). The enemy's jam strips its percentage of
   * exactly this and nothing else (`jammedSheet`). Positive where a card helps, negative where it
   * costs, so a jam softens a trade-off as well as a gain.
   */
  modGain: ModGain;
  /**
   * How many tiers of `noisy` this stack puts on the enemies it is fighting, or 0 (`UnitSpec.loud`).
   *
   * On the stack rather than read off the unit, because a refit can deepen it: the Stereo Rig
   * takes the Anodics from Noisy II to Noisy IV, and a refit is a fact about *these* Anodics
   * rather than about the sheet. See {@link noiseOnEnemy}.
   */
  loudTier: number;
  /**
   * Units too intimidated to fight, set once before the first shot and never revisited (§D3).
   *
   * See {@link intimidate}. They are still *present*: they stand in the line, they take their share of
   * incoming fire, they count for frontage and for the roster that walks home. What they do not do
   * is shoot. That is the whole of the mechanic, and it is deliberately not a morale penalty or a
   * damage multiplier: those already exist and this is meant to read as men who would not advance.
   */
  suppressed: number;
  /**
   * Damage this stack has put out across the whole fight, opening strike included.
   *
   * Accumulated rather than derived, because there is nowhere to derive it from: fire is split
   * across every enemy stack and applied from a shared snapshot, so by the time the round is over
   * the only record of who did what is the one kept while it was happening. It is what
   * `battle/analysis.ts` reads to say which of your units actually earned their unit slots.
   */
  dealt: number;
  /**
   * §D1: this stack is the officer leading the side, not a unit off the roster.
   *
   * One unit, and three rules follow from the flag. They draw {@link OFFICER_TARGET_SHARE} of the
   * fire an equally threatening unit would (§D3); they are skipped by every casualty ledger, so no
   * synthesised id ever reaches an `Army` map the server writes back to a roster; and falling here
   * means injured rather than dead (§D4, settled by `officerInjured`).
   */
  officer?: BattleOfficer;
  /**
   * A stack of the *attacker's* units fighting for the defender under Directive Xero
   * (`changeOfHeart`). Two rules follow from the flag: it is not the winner's to recover and it is
   * not the loser's to rout. It fights this fight and no other (maintainer, 2026-09-29), so
   * whatever is left of it at the end goes nowhere.
   */
  turncoat?: boolean;
  /**
   * The ladder of the door the crew holds for this unit (`battle/doors.ts`). Optional, like
   * `officer`, so a stack written by hand in a test is a unit with no door, which pays nothing.
   */
  door?: DoorPerks;
  /**
   * What a legend's aura put on this stack's sheet at the start (`legendAuras`), so it can be taken
   * off again once the legend is down. Vitality is not listed: it is already in the bodies, and
   * a body does not lose health because somebody else fell. Offense and penetration do stop.
   */
  aura?: { offensePercent: number; penetration: number; from: string[] };
  /**
   * Set on the Geppetto's robots (`UnitSpec.spawned`): the sheet they formed up with, which every
   * robot made later in the fight is built off, so a PAPERCUT on the first ones does not reach the
   * next. They are taken off the side before `simulate` returns (`AdHocArmyTally`).
   */
  spawned?: { formed: Effective };
  /**
   * Damage percent this stack deals against each tier it shoots at (`offenseVsTierPercent`, the
   * Holding Pens' Rabble, 2026-10-13). Off the crew's effects at formation; absent for none.
   */
  vsTier?: Partial<Record<UnitTier, number>>;
}

/** A stack's door perks, or none: see {@link Stack.door}. */
export const doorOf = (stack: Stack): DoorPerks => stack.door ?? NO_DOOR_PERKS;
const NO_AURA: NonNullable<Stack['aura']> = { offensePercent: 0, penetration: 0, from: [] };
const auraOf = (stack: Stack): NonNullable<Stack['aura']> => stack.aura ?? NO_AURA;

/**
 * Flat points added to every unit's ratings on one side, after the sheet and the ground are read.
 *
 * The balance harness's hook (`docs/BATTLE-ENGINE.md`, "The eight ratings"): it is how a test
 * builds a unit with every rating at 50 and raises one of them, without a roster entry for it.
 * Negative values are allowed and every result goes through `capRating`. Not a game bonus and
 * not reachable from anything a player does; nothing in `apps/` sets it.
 */
export type RatingFlats = Partial<
  Record<
    'speed' | 'stealth' | 'range' | 'armor' | 'penetration' | 'morale' | 'evasion' | 'intimidation',
    number
  >
>;

export interface SideSetup {
  name: string;
  army: Army;
  defending: boolean;
  /**
   * The crew's effects, with the two crew-only lists the engine reads widened on the way the
   * `effectiveStats` parameter is: no piece of ground grants them, and every fight passes a
   * `CrewEffects`, which carries both.
   */
  territory?: TerritoryEffects & {
    pamphletUnits?: readonly string[];
    ignoredLabels?: readonly EnvLabelId[];
  };
  flat?: RatingFlats;
  /**
   * What this side has bolted to each unit, three slots apiece (`units/loadout.ts`).
   *
   * Per unit rather than per side: two crews with the same nine upgrades built can field very
   * different Razors, and folding one flat list onto every sheet would throw that away.
   */
  upgrades?: UnitLoadouts;
  /** §A5 teamwork: how much of a force too big for the ground can be brought to bear anyway. */
  cohesionPercent?: number;
  /**
   * §D1: the one officer leading this side, or absent. Leading is optional and never more than one.
   *
   * Handed over as a sheet rather than as stats, so the attribute table in `battle/officer.ts` is
   * the only place a sheet is ever turned into combat numbers.
   */
  officer?: BattleOfficer;
  /**
   * The Combine legendary this side fights under (`city/combine.ts`, maintainer 2026-09-19).
   *
   * The leader's *power*, not the leader: he is a unit in `army` on the one plot he stands on,
   * and this is the shadow he casts over every Combine defence in his district while he lives.
   * Three powers, and each is applied at the one place in the fight it belongs to:
   *
   *   * `syndic` in {@link applyPresence}, as flat points on the Combine's own sheets and nothing
   *     on the attacker's, because it is a fact about the units as they stand on this ground.
   *   * `executioner` after every {@link applyDamage} on the enemy, because it is a fact about
   *     what an exchange leaves behind ({@link execute}).
   *   * `directive_xero` where §D3 settles who is intimidated, because it *is* §D3 with the sign turned
   *     round ({@link changeOfHeart}).
   */
  presence?: CombinePower;
  /**
   * The Razor Wire this side walked through on the way in, or absent (`battle/traps.ts`).
   *
   * Only an attack ever has one: a trap is set under a fight by whoever is defending it. See
   * {@link SideState.slowed} for how the speed half is read and `simulate` for the morale half.
   */
  slowed?: TrapWire;
  /** This side is the Combine's: the other side's ANTI-COMBINE levels pay against it. */
  government?: boolean;
  /**
   * The parts of `army` that faction mates sent (Arca's Rose Window, `allyFightPercent`),
   * each with the percent its sender's own ground pays. The engine weighs the percent per unit
   * id by how many of that id each mate sent, so one stack per id still stands. `offensePercent`
   * is damage alone, the same way (the Blacksite's gate assault, batch A11).
   */
  allies?: readonly { army: Army; fightPercent: number; offensePercent?: number }[];
}

export interface SideState {
  name: string;
  stacks: Stack[];
  defending: boolean;
  /** The battle-wide damage swing (`BATTLE_LUCK`). Not the same thing as {@link SideState.luck}. */
  swing: number;
  /**
   * The day's luck, −5.0 … +5.0 in tenths (`luck.ts`).
   *
   * Drawn *after* both forces are built, so it cannot be planned around. Distinct from `swing`,
   * which is a damage multiplier: this one moves critical strikes and who gets away, and nothing
   * else.
   */
  luck: number;
  /**
   * §A5: the teamwork channel (`crew/effects.ts`), as a percentage on this side's usable frontage.
   *
   * The only bonus in the game whose worth depends on how many people you brought: it does nothing
   * at all to a force that already fits on the ground, and it is the difference between a hundred
   * and a hundred *fighting* when the ground is a corridor.
   */
  cohesionPercent: number;
  /**
   * Whether a stack breaking on this side can shake the ones beside it (`steady_nerve`).
   *
   * On the side rather than on the sheet, because that is what it is: the cascade is a fact about a
   * line watching itself come apart, and a rule that made one stack immune while the stack next to
   * it caught the panic would be describing something else. Lifted off `TerritoryEffects` in
   * `simulate`, beside `cohesionPercent`, which reaches the engine the same way and for the same
   * reason.
   */
  steadyNerve: boolean;
  /**
   * Points of speed off every sheet on this side for the round being fought, 0 once the side is
   * out of the wire (`SideSetup.slowed`).
   *
   * Applied to copies of the sheets inside `fireRound`, the same way the jam is, so it reaches
   * reach and closing both when this side fires and when it is fired at, and nothing is left on
   * `effective` once the wire is behind them.
   */
  slowed: number;
  /**
   * The Transit Clinic (2026-10-14): the share of a dead body's vitality that heals this side's
   * most hurt body, per death (`transitClinic`). Optional, so a side built by hand is a side
   * without one.
   */
  deathHealPercent?: number;
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/**
 * Units still willing to fight: a broken stack is on the field but not in the battle.
 *
 * There used to be a `standingUnits` beside this that counted the routed too. Its last two callers
 * were the outnumbered ratio in `moralePhase`, and both of them were the 2026-09-17 bug: nothing
 * in the engine wants that reading, so the function went with the fix rather than sitting here
 * inviting the next one.
 */
export const fighting = (side: SideState): number =>
  side.stacks.reduce((total, stack) => total + (stack.brokeAt === null ? stack.alive : 0), 0);

/**
 * A side's standing, used to break a fight that runs out of rounds and to feed the reference curve.
 *
 * The geometric mean of what it can deal and what it can take. Either alone is a bad summary: raw
 * offense says a stack of Snipers beats a shield wall, raw health says the shield wall beats
 * everything, and the geometric mean is the smallest thing that says neither.
 */
export function sidePower(side: SideState): number {
  let offense = 0;
  let durability = 0;
  for (const stack of side.stacks) {
    if (stack.brokeAt !== null) continue;
    offense += stack.alive * stack.effective.offense;
    durability += stack.pool;
  }
  return Math.sqrt(Math.max(0, offense) * Math.max(0, durability));
}

/** The share of a side that can concentrate its fire, 0..1: see {@link CONCENTRATION_EDGE}. */
function rangedShare(side: SideState): number {
  let weighted = 0;
  let total = 0;
  for (const stack of side.stacks) {
    if (stack.brokeAt !== null) continue;
    // Clamped, because this function promises a share. `upgradedStats` holds range to 100 so a
    // sheet cannot arrive above it, and this is the engine refusing to produce a fraction greater
    // than one whatever it is handed: they are different statements and both are worth making.
    weighted += stack.alive * (Math.min(100, Math.max(0, stack.effective.range)) / 100);
    total += stack.alive;
  }
  return total === 0 ? 0 : weighted / total;
}

/**
 * Enemy unit slots each intimidating unit slot can frighten (maintainer, 2026-09-29).
 *
 * "Make it so that the intimidation can frighten about 1.5 times the unit slot count of each
 * unit." The pressure used to be the enemy's mean intimidation with no term for numbers, so two
 * Juggernauts (12 slots, intimidation 75) broke 40 Razors every time and 100 Razors 99% of the
 * time: fear that one terrifying unit spreads over a legion, which is exactly what the §D3 note on
 * `nerve` refuses for the pre-fight silencing.
 */
export const INTIMIDATION_REACH = 1.5;

/**
 * The share of a line reached at which each further intimidating slot starts to add less.
 *
 * Past it the fear closes on the whole line rather than stopping at it (`softCap`): the
 * maintainer's rule, 2026-09-29, is that no unit effect hard-caps.
 */
export const INTIMIDATION_KNEE = 0.8;

/**
 * How much of `side`'s line the enemy's menace reaches, 0..1: its unit slots times
 * {@link INTIMIDATION_REACH} over `side`'s, eased past {@link INTIMIDATION_KNEE}.
 *
 * Slots, standing and unbroken, on both sides, the same count `outnumberedBy` weighs a line in.
 * Every unit reaches, not only the loud ones: the mean below already carries how loud they are,
 * and this carries how many. A mirror is reached in full, so even fights are unchanged.
 */
export function intimidationReach(enemy: SideState, side: SideState): number {
  const line = slotsInTheFight(side);
  if (line <= 0) return 1;
  return softCap((slotsInTheFight(enemy) * INTIMIDATION_REACH) / line, INTIMIDATION_KNEE, 1);
}

/** Average intimidation across a side's live units: what the other side has to look at. */
function intimidation(side: SideState): number {
  let weighted = 0;
  let total = 0;
  for (const stack of side.stacks) {
    if (stack.brokeAt !== null) continue;
    weighted += stack.alive * stack.effective.intimidation;
    total += stack.alive;
  }
  return total === 0 ? 0 : weighted / total;
}

/**
 * §D3: the men who will not advance, decided before a shot is fired.
 *
 * A side's total nerve is the morale of every unit in it; the pressure against it is the
 * intimidation of every unit opposite. Where the pressure is the greater, the difference is spent
 * buying silence, cheapest first: the steadiest troops hold, and it is the ones who were already
 * wavering who put their heads down.
 *
 * Worked example, which is the board's own. One side fields two units at 10 morale and one at 20,
 * so its nerve is 40. The other side fields one unit at 60 intimidation. The excess is 20, and 20
 * buys exactly the two units at 10: they do not fire. The unit at 20 would cost the whole
 * remaining budget and there is none left, so it fights.
 *
 * Three things this is not, each of them a thing it was tempting to make it:
 *
 *   * Not a *rate*. Both quantities are sums over units, so a big army has proportionally more
 *     nerve and a big army projects proportionally more menace. Averaging either would make one
 *     terrifying unit intimidate a legion.
 *   * Not per round. It is settled once, from the opening rosters, so it cannot spiral: a side
 *     that loses units does not become progressively easier to intimidate by the same enemy.
 *   * Not symmetric-in-sequence. Both sides are measured against the *starting* numbers before
 *     either is silenced, so the order the two are computed in cannot change the answer.
 *
 * Units are silenced whole. Fractional suppression would be a damage multiplier wearing a
 * costume, and the maintainer asked for men who do not attack.
 */
export function nerve(side: SideState): number {
  return side.stacks.reduce(
    (total, stack) => total + stack.alive * Math.max(0, stack.effective.morale),
    0,
  );
}

/** The menace a side projects: the intimidation of every unit in it. See {@link intimidate}. */
export function menace(side: SideState): number {
  return side.stacks.reduce(
    (total, stack) => total + stack.alive * Math.max(0, stack.effective.intimidation),
    0,
  );
}

/**
 * Silences the shakiest units on `side`, given the menace opposite it.
 *
 * Returns how many units were silenced, which is what the report needs to explain the round to a
 * player who is wondering why half their line did nothing.
 */
/**
 * The most of a line §D3 can silence, however loud the other side is.
 *
 * Three quarters, and the number is chosen against the doc above rather than picked round: its
 * worked example silences two units of three, so anything under 0.67 would have made the design's
 * own illustration impossible. At 0.75 that example still lands and a quarter of every line always
 * shoots back, which is what "the steadiest troops hold" has to mean to be worth writing down.
 */
export const MAX_INTIMIDATED_SHARE = 0.75;

/**
 * What it costs to silence a unit carrying SAFE DISTANCE, as a multiple of its morale (Box Nine
 * at level 5, maintainer 2026-10-09): "intimidation is half as effective against them".
 */
export const SAFE_DISTANCE_COST = TAG_FIGURES.safeDistanceCost[0];

/**
 * The menace it takes to silence one unit of this stack: its morale, doubled at a safe distance
 * and quadrupled at SAFE DISTANCE II (`units/tag-levels.ts`).
 */
function silenceCost(stack: Stack): number {
  const morale = Math.max(0, stack.effective.morale);
  return stack.unit.safe_distance === true
    ? morale * tagFigure(stack.unit, 'safe_distance', 'safeDistanceCost')
    : morale;
}

/**
 * The range an attacker needs to reach a unit at SAFE DISTANCE while it has cover (maintainer,
 * 2026-10-09): anything shorter cannot target it.
 */
export const SAFE_DISTANCE_REACH = TAG_FIGURES.safeDistanceReach[0];

/**
 * The enemy stacks this attacker may target once SAFE DISTANCE has had its say.
 *
 * A shooter with range under {@link SAFE_DISTANCE_REACH} cannot pick a SAFE DISTANCE stack while
 * any stack without the rule is still in the fight on that side. "Anybody else" is read as anybody
 * without the rule, so two Sniper stacks do not screen each other into a line nobody can touch,
 * and as anybody still fighting, so a line that has broken and run leaves them open.
 */
function withinReach(attacker: Stack, standing: readonly Stack[]): readonly Stack[] {
  const cover = standing.filter((enemy) => enemy.unit.safe_distance !== true);
  if (cover.length === 0) return standing;
  // Each SAFE DISTANCE stack keeps out what its own level says: 50, or 70 at II.
  return standing.filter(
    (enemy) =>
      enemy.unit.safe_distance !== true ||
      attacker.effective.range >= tagFigure(enemy.unit, 'safe_distance', 'safeDistanceReach'),
  );
}

/** How much harder a DRUNK unit hits a Rabble-tier one (the Mess Room at level 5, 2026-10-09). */
export const DRUNK_RABBLE_PERCENT = TAG_FIGURES.drunkPercent[0];

/**
 * Who §D3 silences on `side` against this much menace, and how many of each, before it is done.
 *
 * The plan and the doing are split because two callers want the plan and only one wants the
 * doing: {@link intimidate} silences the units it names, and {@link changeOfHeart} moves them across the
 * line instead. Both read the same ceiling and the same cheapest-first order, so what Directive
 * Xero takes is exactly what any other menace would have silenced, no more.
 */
function intimidatePlan(side: SideState, against: number): Map<Stack, number> {
  const plan = new Map<Stack, number>();
  let budget = against - nerve(side);
  // `!(x > 0)` rather than `x <= 0`, so a NaN budget stops here instead of walking through a
  // comparison that is false for NaN and ending as a NaN unit count (bug pass, 2026-09-23).
  if (!(budget > 0)) return plan;

  // Cheapest nerve first. A unit with no morale at all costs nothing to silence, so it is taken
  // before anything that has to be paid for, and the loop cannot stall on it.
  const order = [...side.stacks]
    .filter((stack) => stack.alive > 0 && !cannotBeSilenced(stack))
    .sort((a, b) => silenceCost(a) - silenceCost(b));

  /*
   * §D3's ceiling: however loud the other side is, some of this one shoots back (2026-09-17).
   *
   * Both quantities are sums over units, so the comparison scales with the *difference* in size
   * rather than the ratio, and past about three to one the budget stops being a budget. Measured
   * on the shipped sheets, a force of 745 against 220 with a +30 intimidation bonus silenced 220 of
   * 220: the whole defending army, for the whole fight, settled from the opening rosters before a
   * shot, with nothing the defender could do about it after the fact.
   *
   * That is the shape every other ceiling in this engine exists to prevent. `MAX_MEND_SHARE` says
   * a hospital may not cancel a round; `heldDefense` says no amount of building makes a
   * district untakeable; `MAX_CONCENTRATION` says a numbers edge may not compound into
   * annihilation. This was the one lever with no such line, and the doc above already promises the
   * behaviour a ceiling gives: "the steadiest troops hold".
   *
   * Counted over the units standing rather than per stack, so which stacks a force is written in
   * cannot change how much of it can be silenced.
   */
  const ceiling = Math.floor(
    order.reduce((total, stack) => total + stack.alive, 0) * MAX_INTIMIDATED_SHARE,
  );

  let silenced = 0;
  for (const stack of order) {
    if (budget <= 0 || silenced >= ceiling) break;
    const each = silenceCost(stack);
    const affordable = each === 0 ? stack.alive : Math.floor(budget / each);
    const take = Math.min(stack.alive, affordable, ceiling - silenced);
    if (take <= 0) continue;
    plan.set(stack, take);
    budget -= take * each;
    silenced += take;
  }
  return plan;
}

export function intimidate(side: SideState, against: number): number {
  let silenced = 0;
  for (const [stack, take] of intimidatePlan(side, against)) {
    stack.suppressed = take;
    silenced += take;
  }
  return silenced;
}

/**
 * Directive Xero's Change of Heart (`city/combine.ts`, maintainer 2026-09-19).
 *
 * The units §D3 would have intimidated on `side` do not stand in their own line with their heads down.
 * They walk across it. Each is taken off its stack (alive, started and pool alike, so nothing
 * downstream counts it as a casualty of the side it left) and stood on `to` as a stack of its own,
 * flagged `turncoat`, at the morale ceiling he gives everybody else. It keeps its own sheet: the
 * Syndic's points are not his to give, and a turned Razor is still a Razor.
 *
 * Returns how many crossed, which is the figure the report prints where it would have printed
 * the intimidated. `ledger` is the by-unit count the settle takes them off the attacker's books with.
 * They fight for him in this fight only and are dead afterwards, whichever way it goes.
 */
function changeOfHeart(
  side: SideState,
  to: SideState,
  against: number,
  morale: number,
  ledger: Army,
): number {
  let turned = 0;
  // Held inside the bar here rather than trusted from the caller, for the reason `applyPresence`
  // gives: this figure comes off the power's own field and a turncoat's morale is a 0..100 rating
  // like everybody else's.
  const standAt = capRating(morale);
  for (const [stack, take] of intimidatePlan(side, against)) {
    if (stack.officer) continue; // §D1: an officer is one person, and not one who changes sides.
    if (stack.spawned) continue; // A robot is the Geppetto's, and has no side to change to.
    const vitality = stack.effective.vitality;
    // The whole bodies leave first; the wounded one at the front stays with its own side.
    const whole = Math.min(take, Math.max(0, Math.floor(stack.pool / vitality)));
    // The same NaN-safe shape as `intimidatePlan`'s budget guard above.
    if (!(whole > 0)) continue;
    // The whole bodies stand at the back of the ledger; the wounded one at the front stays.
    const crossing = stack.bodies.splice(stack.bodies.length - whole, whole);
    stack.started -= whole;
    settle(stack);
    to.stacks.push({
      ...stack,
      effective: {
        ...stack.effective,
        morale: standAt,
        reasons: [...stack.effective.reasons, 'Changed sides'],
      },
      alive: whole,
      started: whole,
      pool: whole * vitality,
      bodies: crossing,
      morale: standAt,
      charged: 0,
      brokeAt: null,
      suppressed: 0,
      dealt: 0,
      turncoat: true,
    });
    ledger[stack.unit.id] = (ledger[stack.unit.id] ?? 0) + whole;
    turned += whole;
  }
  return turned;
}

/**
 * The leader's power on the **defence's** sheets (`SideSetup.presence`), applied once, before §D3.
 *
 * Syndic: flat points on the Combine's own penetration and armour, and nothing at all on the
 * attacker's sheet (maintainer, 2026-09-20). The opening power also carried +20 morale and took 20
 * armour off everything sent against the ground; both are gone, and the second is why this takes
 * one side rather than two. Directive Xero: the Combine's line at the morale ceiling.
 * The Executioner changes no sheet; he is applied per exchange in {@link execute}. A reason is
 * pushed on every sheet touched, so the report can say why a Greycoat held where a Greycoat
 * would not have.
 *
 * `capRating` rather than a local `Math.min(100, ...)`: the maintainer's rule of 2026-09-15 is a
 * hard 100 on every rating whatever adds to it, and `units/stats.ts` is the one place that rule
 * is written down.
 */
function applyPresence(defender: SideState, presence: CombinePower | undefined): void {
  if (!presence) return;
  if (presence.kind === 'syndic') {
    for (const stack of defender.stacks) {
      stack.effective.penetration = capRating(stack.effective.penetration + presence.penetration);
      stack.effective.armor = capRating(stack.effective.armor + presence.armor);
      stack.effective.reasons = [...stack.effective.reasons, 'The Syndic'];
    }
  }
  if (presence.kind === 'blood_priest') {
    // His congregation only. The Eerie half of Blood Baptism is the ground's, not a sheet's, and
    // is laid on the battlefield by `combineLeaderLabels` so that it bites both sides.
    for (const stack of defender.stacks) {
      stack.effective.intimidation = capRating(
        stack.effective.intimidation + presence.intimidation,
      );
      stack.effective.reasons = [...stack.effective.reasons, 'The Blood Priest'];
    }
  }
  if (presence.kind === 'hierarch') {
    for (const stack of defender.stacks) {
      stack.effective.evasion = capRating(stack.effective.evasion + presence.evasion);
      // Damage is not a rating and has no 100 ceiling, so it is a share rather than a capped sum.
      stack.effective.offense = Math.round(
        stack.effective.offense * (1 + presence.damagePercent / 100),
      );
      // Added to whatever the sheet already resists: a unit with no blunt resistance gains it,
      // and one that had some is better at the thing he drills hardest.
      stack.effective.resistances = {
        ...stack.effective.resistances,
        blunt: (stack.effective.resistances.blunt ?? 0) + presence.bluntResistance,
      };
      stack.effective.reasons = [...stack.effective.reasons, 'The Hierarch'];
    }
  }
  if (presence.kind === 'directive_xero') {
    // Through `capRating` like the Syndic's two lines above, and for the same rule. His figure is
    // an assignment rather than a sum, which is exactly why the ceiling is easy to leave off it:
    // a power written at 140 would have stood a line 40 points past the end of the morale bar,
    // and §D3, `moraleState` and the report all read that number as a 0..100 rating.
    const morale = capRating(presence.morale);
    for (const stack of defender.stacks) {
      stack.effective.morale = morale;
      stack.effective.reasons = [...stack.effective.reasons, 'Directive Xero'];
      stack.morale = morale;
    }
  }
}

/**
 * The least an UNDEAD unit rises with (maintainer, 2026-10-19). A rise that would leave it under
 * this much vitality does not happen, and it stays dead.
 */
export const UNDEAD_FLOOR = 100;

/**
 * Rebuilds the two summaries from the ledger. Every write to a stack's health ends here, which is
 * why UNDEAD is read here too: whatever killed the last body (a volley, a dying strike, fallout),
 * an UNDEAD stack wiped out rises again with half its current vitality and half its damage, until
 * the half would be under {@link UNDEAD_FLOOR}. One body rises: the only UNDEAD unit is unique.
 * The bodies that fell are not counted lost, so one standing at the end is a unit that never fell.
 */
function settle(stack: Stack): void {
  if (stack.bodies.length === 0 && stack.unit.undead === true) rise(stack);
  stack.alive = stack.bodies.length;
  stack.pool = stack.bodies.reduce((total, hp) => total + hp, 0);
}

function rise(stack: Stack): void {
  const vitality = stack.effective.vitality / 2;
  if (vitality < UNDEAD_FLOOR) return;
  stack.effective = {
    ...stack.effective,
    vitality,
    offense: stack.effective.offense / 2,
  };
  stack.bodies.push(vitality);
  stack.risen = [...(stack.risen ?? []), vitality];
}

/** The rises since the last round's record, for the round's `rose` line. */
function risenSince(
  seen: Map<Stack, number>,
  stacks: readonly Stack[],
): { rose?: { name: string; vitality: number }[] } {
  const rose: { name: string; vitality: number }[] = [];
  for (const stack of stacks) {
    const all = stack.risen ?? [];
    const from = seen.get(stack) ?? 0;
    for (const vitality of all.slice(from)) rose.push({ name: stack.unit.name, vitality });
    seen.set(stack, all.length);
  }
  return rose.length > 0 ? { rose } : {};
}

/**
 * A ledger cut from a pool: the remainder at the front, whole bodies behind it.
 *
 * A pool the engine produced always has at least `(alive - 1) × vitality` in it, so the cut is
 * exact. A pool that does not (a hand-built stack of ten bodies all at 40%, say) has no front and
 * back to speak of, and is spread evenly instead, which keeps the one thing such a stack can
 * still be asked about, its health per body, where it was.
 */
function bodiesFromPool(alive: number, pool: number, vitality: number): number[] {
  if (alive <= 0 || pool <= 0) return [];
  const remainder = pool - (alive - 1) * vitality;
  if (remainder <= 0) return new Array<number>(alive).fill(pool / alive);
  const bodies = new Array<number>(alive).fill(vitality);
  bodies[0] = Math.min(vitality, remainder);
  return bodies;
}

/**
 * The Executioner's line, as `takeDamage` needs it: where a body dies, and who to tell.
 *
 * `floor` is the share of a life at which a body under him is finished (`EXECUTIONER_THRESHOLD`),
 * and `count` takes the bodies for the report and the settle (`Simulation.executedForce`).
 */
export interface Execution {
  floor: number;
  count: (unitId: string, finished: number) => void;
}

/**
 * Walks one round's damage down a stack's bodies, front to back, and takes the dead off it.
 *
 * Without a line, this is the arithmetic the engine has always done, written body by body: the
 * front body absorbs what it can, dies at zero, the remainder passes to the next, and whatever is
 * left when the last body falls is lost. Overkill on a stack is not carried anywhere.
 *
 * With a line, which is the Executioner (`city/combine.ts`), a body is finished the moment it
 * would fall *to* the line rather than to zero, and what it had left below the line is forfeited:
 * neither spent on that body nor carried to the next. The maintainer's worked example, 2026-09-21:
 * ten bodies of 10 hp, a line at 20%, 20 damage. The first dies after 8 (it reaches 2), the
 * second after another 8, and the last 4 leave the third at 6. The stack has 76 left, not 80, and
 * two bodies have been finished. So under him every body is worth the top four fifths of itself.
 *
 * Returns how many bodies fell and how many of those fell on the line. Under him that is all of
 * them, which is what No Survivors means: nobody in his fights dies at zero.
 */
export function takeDamage(
  bodies: number[],
  damage: number,
  vitality: number,
  floor = 0,
): { fell: number; executed: number } {
  const line = vitality * floor;
  let left = damage;
  let fell = 0;
  let executed = 0;
  while (left > 0 && bodies.length > 0) {
    const toKill = bodies[0]! - line;
    // A hair of tolerance, so a body brought exactly to the line by floating-point arithmetic
    // is on it rather than a rounding error above it.
    if (left + 1e-9 >= toKill) {
      left -= Math.max(0, toKill);
      bodies.shift();
      fell += 1;
      if (line > 0) executed += 1;
    } else {
      bodies[0] = bodies[0]! - left;
      left = 0;
    }
  }
  return { fell, executed };
}

/**
 * Whether this attacking force brings a Wall Breaker into the line (`UnitSpec.wall_breaker`).
 *
 * The Colossus's rule (maintainer, 2026-09-26): with one in the line the defender's gates count for
 * nothing in this fight, which is `gatePercent` taken off their territory in {@link simulate}. The
 * traps and the gate's lost level are the settler's (`battle/resolve.ts`), because they are writes
 * and this function writes nothing.
 *
 * Read off the raw roster rather than the built stacks, for the reason every roster reading here
 * gives: the two sides are built in sequence. Porters are skipped, they are not on the line.
 */
export function breaksWalls(army: Army, rules: LineRules = bareLineRules()): boolean {
  return Object.entries(army).some(([unitId, count]) => {
    const found = findUnit(unitId);
    if (!found || (count ?? 0) <= 0 || !standsInLine(found, rules)) return false;
    return markedUnit(found, rules).wall_breaker === true;
  });
}

/**
 * How hard this side is jamming the other **this round**, in percentage points.
 *
 * Read off the stacks still standing rather than off the roster, which is the whole difference
 * between this and {@link breaksWalls}: a wall stays down once it is down, and a hijacked
 * augmentation comes back the moment the person holding it is dead. A side that has lost its
 * Netrunners is jamming nobody by the next round, and a side whose Netrunners have broken and run
 * (`brokeAt`) is not jamming either, because they are not there.
 *
 * The share is of the line, not of the roster: the units standing in this fight, counted in unit
 * slots on both sides of the ratio (see {@link JAM_FULL_SHARE}). Suppressed units still count,
 * because an intimidated jammer is still inside the enemy's systems even if it is not shooting,
 * and `suppressed` is about fire.
 */
/**
 * The per-round figures a modification can move, and so the ones a jam can weaken.
 *
 * Speed is one of them: `exchange` reads both sheets' speed every round for reach, closing and
 * the dodge, and 17 of the 35 cards move it. It was left off this list, so the jam passed over
 * the most common figure on the cards it is sold against (bug pass, 2026-09-29).
 */
export const MOD_GAIN_KEYS = [
  'offense',
  'armor',
  'penetration',
  'evasion',
  'range',
  'speed',
] as const;

/**
 * ...and the figures a modification adds that the engine reads once, as the lines form: morale is
 * where each stack's running morale starts, intimidation and stealth are spent before the first
 * shot (§D3 and the ambush), and hit points are the bodies' pools. A jam reaches every figure a card
 * adds (maintainer, 2026-09-29), so these take the opening jam's share once, in `jamAtFormation`.
 * The Stereo Rig (intimidation +12, morale +8) and Composite Carapace (hit points +40) kept all of
 * it under a full jam before.
 */
export const FORMATION_GAIN_KEYS = ['morale', 'intimidation', 'stealth', 'vitality'] as const;
export type ModGain = Partial<
  Record<(typeof MOD_GAIN_KEYS)[number] | (typeof FORMATION_GAIN_KEYS)[number], number>
>;

/**
 * The opening jam on the once-read figures: `jam` percent of what each stack's cards add to its
 * morale, intimidation, stealth and hit points, taken off before anything reads them. Every body
 * is whole at this point, so the pools are simply refilled at the lower figure.
 */
export function jamAtFormation(side: SideState, jam: number): void {
  if (jam <= 0) return;
  for (const stack of side.stacks) {
    for (const key of FORMATION_GAIN_KEYS) {
      const cut = (stack.modGain[key] ?? 0) * (jam / 100);
      if (cut === 0) continue;
      stack.effective[key] -= cut;
      if (key === 'morale') stack.morale = clamp(stack.morale - cut, 0, 100);
    }
    if ((stack.modGain.vitality ?? 0) !== 0) {
      stack.effective.vitality = Math.max(1, stack.effective.vitality);
      stack.bodies = stack.bodies.map(() => stack.effective.vitality);
      settle(stack);
    }
  }
}

/**
 * What each covered Wonder of Engineering loses, per step of Netrunners (maintainer, 2026-09-27).
 *
 * A Wonder is cut only once the jammers standing cover its unit slots, and each jammer slot covers
 * {@link WONDER_COVER_PER_SLOT} slots of machine: one 3-slot Netrunner covers a 9-slot machine, and
 * a 12-slot one needs two. Covering it takes 55% off its damage and armour, and each further
 * jammer's worth of cover deepens it, curving towards 75 and never reaching it (`wonderCutPercent`),
 * so two Netrunners on one machine take 73.7% and three 74.9%. Several Wonders
 * are covered as many as possible first, smallest first, and only then do extra jammers deepen the
 * cuts, one step at a time round the covered ones. The ground, the weather and the Lab scale the
 * result the way they scale the jam (`jamCondition`), and may carry it past 75%, towards
 * {@link WONDER_JAM_CEILING}.
 *
 * Fifty-five a step since the maintainer's retune of 2026-09-30: Netrunners "better than the
 * average unit by about 50% vs Wonders", with their price raised and their power in the ability
 * rather than the sheet. At 30 a step and 420 caps-equivalent a body they measured 1.19 times the
 * median fighter of equal cost against a line half in Wonders; at 55, 519 a body and their
 * range-and-offense sheet, 1.53.
 */
export const WONDER_JAM_STEP = 55;
/**
 * Slots of machine one jammer slot covers.
 *
 * Three since 2026-09-30 (maintainer, "stronger vs Wonders"). Measured in the situational
 * balance run: at one to one, with 10% steps, four Netrunners beside a line against an enemy half
 * in Wonders were worth 0.42 of the median fighter per cost, barely above the 0.26 they are worth
 * against a plain line, because four of them reached only a few machines.
 */
export const WONDER_COVER_PER_SLOT = 3;
/**
 * Where the steps stop paying in full and start to curve (`softCap`): the first step, exactly.
 *
 * The cut was a hard stop at 50 until the maintainer's ruling of 2026-09-30 ("smooth curve"),
 * under the standing rule that no unit effect hard-caps: the sixth Netrunner on a machine did
 * nothing.
 */
export const WONDER_JAM_KNEE = 55;
/**
 * What the cut closes on, on nominal ground, and never reaches: 73.7 at two steps. A machine under
 * any number of jammers still keeps a quarter of its damage and armour before the ground has its
 * say.
 */
export const WONDER_JAM_NOMINAL_CEILING = 75;
/**
 * What the cut closes on once the ground has scaled it, the Wonders' twin of
 * {@link MAX_JAM_CEILING}. A soft limit since 2026-09-30 (maintainer, "smooth both"): a cut the
 * ground has scaled is exact to the nominal ceiling and curves from there towards 90.
 */
export const WONDER_JAM_CEILING = 90;

/** The cut on nominal ground from this many steps of cover: 55 for the first, then a curve. */
export function wonderCutPercent(steps: number): number {
  return softCap(steps * WONDER_JAM_STEP, WONDER_JAM_KNEE, WONDER_JAM_NOMINAL_CEILING);
}

/** A Wonder cut once the ground has scaled it: exact to 75, then curving towards 90. */
export function groundedWonderCut(scaled: number): number {
  return softCap(scaled, WONDER_JAM_NOMINAL_CEILING, WONDER_JAM_CEILING);
}

/** How deep the jam on `target` is cut into each of its Wonders this round, by stack. */
export function wonderJam(jamming: SideState, target: SideState): Map<Stack, number> {
  const cuts = new Map<Stack, number>();
  let slots = 0;
  let bodies = 0;
  let condition = 0;
  for (const stack of jamming.stacks) {
    if (stack.brokeAt !== null || stack.alive <= 0 || stack.unit.jammer !== true) continue;
    slots += stack.alive * stack.unit.unitSlots * WONDER_COVER_PER_SLOT;
    bodies += stack.alive;
    condition += stack.alive * jamCondition(stack);
  }
  if (slots <= 0 || bodies <= 0) return cuts;
  const perJammer = slots / bodies;
  const factor = condition / bodies;

  const wonders: { stack: Stack; slots: number; steps: number }[] = [];
  for (const stack of target.stacks) {
    if (stack.brokeAt !== null || stack.alive <= 0 || stack.unit.tier !== 'wonder') continue;
    for (let body = 0; body < stack.alive; body += 1) {
      wonders.push({ stack, slots: stack.unit.unitSlots, steps: 0 });
    }
  }
  if (wonders.length === 0) return cuts;
  wonders.sort((a, b) => a.slots - b.slots);

  let pool = slots;
  const covered = wonders.filter((wonder) => {
    if (pool < wonder.slots) return false;
    pool -= wonder.slots;
    wonder.steps = 1;
    return true;
  });
  // Round the covered machines one step at a time, smallest first: an even share each, with the
  // remainder going to the smallest.
  const extra = Math.floor(pool / perJammer + 1e-9);
  covered.forEach((wonder, at) => {
    wonder.steps += Math.floor(extra / covered.length) + (at < extra % covered.length ? 1 : 0);
  });

  for (const wonder of wonders) {
    const cut = groundedWonderCut(wonderCutPercent(wonder.steps) * factor);
    // A stack of several machines is cut by the average of its members'.
    cuts.set(wonder.stack, (cuts.get(wonder.stack) ?? 0) + cut / wonder.stack.alive);
  }
  return cuts;
}

/**
 * A sheet as the enemy's jam leaves it this round (maintainer, 2026-09-27).
 *
 * Two effects that stack. The jam percent strips that share of what the stack's modifications add
 * (`Stack.modGain`), and a Wonder the jammers cover loses its cut off damage and armour on top.
 * A copy: `stack.effective` is what the unit is, and this is what is being done to it this round.
 */
export function jammedSheet(stack: Stack, jam: number, wonderCut = 0): Effective {
  if (jam <= 0 && wonderCut <= 0) return stack.effective;
  const out = { ...stack.effective };
  if (jam > 0) {
    for (const key of MOD_GAIN_KEYS) {
      const gain = stack.modGain[key] ?? 0;
      if (gain !== 0) out[key] = out[key] - gain * (jam / 100);
    }
  }
  if (wonderCut > 0) {
    out.offense *= 1 - wonderCut / 100;
    out.armor *= 1 - wonderCut / 100;
  }
  return out;
}

export function jamPercent(side: SideState): number {
  let jammers = 0;
  let condition = 0;
  let line = 0;
  for (const stack of side.stacks) {
    if (stack.brokeAt !== null || stack.alive <= 0) continue;
    const slots = stack.alive * stack.unit.unitSlots;
    line += slots;
    if (stack.unit.jammer !== true) continue;
    jammers += slots;
    condition += slots * jamCondition(stack);
  }
  if (jammers <= 0 || line <= 0) return 0;
  const share = softCap(jammers / (line * JAM_FULL_SHARE), 1, JAM_SHARE_CEILING);
  // The mean across the jamming stacks, weighted by the slots each has standing, so two different
  // jamming sheets on one side average rather than the last one read winning.
  return groundedJam(MAX_JAM * share * (condition / jammers));
}

/**
 * The jam as it stood when the lines formed, before anybody had been shot off it.
 *
 * `jamPercent` reads the stacks *now*, which is what a round wants and the wrong question for a
 * report or a feat: both are asking what this crew brought, not what was left of it at the end.
 * Built by handing `jamPercent` a copy of the side with everybody back on their feet rather than
 * by keeping a second copy of the arithmetic, so the figure a player is shown and the figure a
 * feat is paid on are the one the rounds were actually fought at.
 */
export function openingJam(side: SideState): number {
  return jamPercent(asFormed(side));
}

/** A copy of the side with everybody back on their feet, as the lines formed. */
export function asFormed(side: SideState): SideState {
  return {
    ...side,
    stacks: side.stacks.map((stack) => ({ ...stack, alive: stack.started, brokeAt: null })),
  };
}

/**
 * How well this jamming stack is doing where it is standing, as a multiplier on its jam
 * (maintainer, 2026-09-18).
 *
 * "Make sure the eerie and crammed bonuses apply to the Netrunners' tag too, not just their
 * attack and defence, as this is their main form of hitting the enemy."
 *
 * A jammer's offense is twenty. Every percentage the game spends on making a unit hit harder was
 * therefore landing on a number that does not matter, which would have made a Netrunner the one
 * sheet in the roster that a crammed room, an unlit night or a finished Lab programme did
 * nothing for. So the jam is scaled by exactly the factor those things moved its offense by:
 * `effective.offense` over {@link Stack.sheetOffense}, which is one ratio carrying the ground's
 * labels, this unit's affinities to them (`crammed: 5`, `eerie: -4`), the weather, its Night
 * Operations and the crew's percentage channels. Nothing has to be listed here, and nothing
 * added to any of those tables tomorrow will be forgotten.
 *
 * Two things are deliberately **not** in it. `tracking` and the other `vs_` modifiers are
 * decided against a particular target inside `matchup.ts`, and a jam is laid on the whole enemy
 * line at once, so there is no one target to read them against. The workshop's refits are
 * excluded by the denominator rather than by a rule here: see {@link Stack.sheetOffense} for the
 * measurement that made that necessary.
 */
function jamCondition(stack: Stack): number {
  // A sheet with no offense at all has no ratio to take. Nominal is the honest reading of that,
  // and no jammer in the catalogue is in that position today.
  const sheet = stack.sheet.offense;
  return sheet > 0 ? Math.max(0, stack.effective.offense / sheet) : 1;
}

/**
 * How loud a side with the Anodics in it makes the round, in tiers of `noisy`.
 *
 * Two, which is what a stormy sky puts on every location in the city (`WEATHER_LABELS.stormy`
 * carries `noisy 2`). The right size for a comparison: the Anodics turn the fight around them
 * into the sort of racket the weather manages on a bad day, and the label's own machinery decides
 * what that is worth to each sheet on the other side.
 */
export const LOUD_NOISE_TIER = 2;

/**
 * A per-round effect one side lays on the enemy stacks it is **actually fighting**.
 *
 * The general mechanic, and it is general on purpose (maintainer, 2026-09-19: "make it so that
 * the engine can apply effects for a round only if certain units participate, because I want to
 * make this a mechanic for other units too"). `loud` is the first user of it and is not meant to
 * be the last, so what follows is written as machinery rather than as the Anodics' rule.
 *
 * ## What "actually fighting" means here
 *
 * Every stack spreads its fire across every live enemy stack (`allocate`), weighted by threat, so
 * there is no binary "these two are engaged" in this engine and inventing one would be a second
 * targeting model running beside the first. What there *is* is a share: how much of a stack's
 * attention lands on each enemy.
 *
 * So exposure is the fraction of the fire coming at an enemy stack that is coming from the units
 * producing the effect. A stack the Anodics are pouring everything into is deep in the noise; a
 * stack off fighting the rest of the line barely hears it; a stack nobody is shooting at, or one
 * facing a side whose Anodics are dead, suppressed or broken, hears nothing at all. That is the
 * scoping the maintainer asked for, expressed in the terms the engine already has.
 *
 * ## Why it is not the battlefield
 *
 * It used to be: the label went onto the copy of the battlefield the enemy's stacks were built
 * against, once, for the whole fight. That is wrong in exactly the way the maintainer named. It
 * reached a stack that never traded a shot with an Anodic, it went on reaching it after every
 * Anodic was dead, and it could not vary round to round as the fight moved.
 */
export interface FieldEffect {
  /** Percentage points off the stack's offense, for this round only. */
  readonly percent: number;
  /** What did it, for the report and for anybody debugging a number. */
  readonly reason: string;
}

/**
 * How many tiers of `noisy` a loud unit puts out with these refits fitted.
 *
 * The base is {@link LOUD_NOISE_TIER} and a card may raise it: `UnitModificationSpec.noiseTier`
 * is the ceiling that card sets, not an amount added, so fitting two of them is the deeper of the
 * two rather than the sum. That matches how the tier reads on the field (see `loudestTier`): two
 * sets of speakers in one room is one loud room.
 */
export function loudTierFor(fitted: FittedUpgrades): number {
  return fitted.reduce(
    (tier, card) => Math.max(tier, findUnitModification(card)?.noiseTier ?? 0),
    LOUD_NOISE_TIER,
  );
}

/**
 * Whether a stack is in the fight this round at all: alive, unbroken, and not wholly intimidated.
 *
 * One predicate, used by everything in this section, and that is deliberate rather than tidy.
 * The liveness test was written twice for a while, once in `fieldExposure` and once in the walk
 * that takes the tier, and the two covered each other so completely that deleting either one
 * changed no behaviour and broke no test. A rule nothing can be shown to depend on is a rule
 * nobody can be sure is still there.
 */
function inTheFight(stack: Stack): boolean {
  if (stack.brokeAt !== null || stack.alive <= 0) return false;
  return Math.max(0, stack.alive - stack.suppressed) > 0;
}

/** What one stack of a producing unit is worth as a round effect, or 0 if it produces none. */
function fieldTierOf(stack: Stack): number {
  return stack.unit.loud === true ? stack.loudTier : 0;
}

/**
 * How much of the fire landing on each enemy stack comes from units producing a field effect.
 *
 * Returns the *exposure* (0..1) per enemy stack, keyed the way `fireRound` keys its own maps. The
 * weights are the same ones the damage loop spends (`firing x share`), so a stack's exposure and
 * the damage it is taking come out of one model rather than two that agree by inspection.
 */
export function fieldExposure(side: SideState, enemy: SideState): Map<Stack, number> {
  const from = new Map<Stack, number>();
  const all = new Map<Stack, number>();
  let producing = false;

  for (const stack of side.stacks) {
    if (!inTheFight(stack)) continue;
    const firing = Math.max(0, stack.alive - stack.suppressed);
    const tier = fieldTierOf(stack);
    if (tier > 0) producing = true;
    for (const { target, share } of allocate(stack, enemy.stacks)) {
      const weight = firing * share;
      all.set(target, (all.get(target) ?? 0) + weight);
      if (tier > 0) from.set(target, (from.get(target) ?? 0) + weight);
    }
  }

  const exposure = new Map<Stack, number>();
  // Nothing on this side is producing, which is almost every fight: no allocation, no map walk.
  if (!producing) return exposure;
  for (const [target, total] of all) {
    if (total <= 0) continue;
    const mine = from.get(target) ?? 0;
    if (mine <= 0) continue;
    exposure.set(target, Math.min(1, mine / total));
  }
  return exposure;
}

/**
 * The deepest racket any *live* producing stack on this side is making, in tiers.
 *
 * The maximum rather than a sum: two stacks of Anodics in one line are not twice as loud as one,
 * they are the same room. What a refit buys is depth (`Stack.loudTier`), and the loudest thing
 * on the field is what everybody hears.
 */
function loudestTier(side: SideState): number {
  let tier = 0;
  for (const stack of side.stacks) {
    if (!inTheFight(stack)) continue;
    tier = Math.max(tier, fieldTierOf(stack));
  }
  return tier;
}

/**
 * This round's noise, as percentage points off each enemy stack's offense.
 *
 * Two readings multiplied: what `noisy` at this tier is worth to *that sheet*
 * (`labelEffectPercent`, so a Cyber Dog on -7 a tier suffers and a Colossus barely notices), and
 * how much of the fight that sheet is having with the units making the noise.
 *
 * Only the negative half is taken. A sheet that *likes* noise, which is the Anodics' own Noisy
 * advantage (`affinities.noisy: 1`), must not be handed a bonus by an enemy turning up with speakers: a
 * field effect is something done *to* the other side, and one that healed half the roster would
 * be a weapon nobody would bring.
 */
export function noiseOnEnemy(side: SideState, enemy: SideState): Map<Stack, FieldEffect> {
  const tier = loudestTier(side);
  const out = new Map<Stack, FieldEffect>();
  if (tier <= 0) return out;
  const label = envLabel('noisy', tier);
  for (const [target, exposure] of fieldExposure(side, enemy)) {
    const worth = labelEffectPercent(target.sheet, target.unit, label);
    if (worth >= 0) continue;
    // `-worth` rather than `Math.abs(worth)`: the guard above has already established the sign,
    // and an abs here would quietly turn a *liked* label into a penalty of the same size if that
    // guard ever went. Measured: the Anodics read +26 at Noisy II, so the masking version would
    // have hit an enemy Anodic for 26 points for enjoying itself.
    const percent = -worth * exposure;
    if (percent <= 0) continue;
    out.set(target, { percent, reason: `${labelText(label)} (${Math.round(exposure * 100)}%)` });
  }
  return out;
}

/**
 * Whether this stack's morale is held where it stands (`stalwart`, Holds the Line). Since
 * 2026-10-13 (maintainer) the rule is "this unit's morale does not drop during the fight": nothing
 * in the fight takes a point off it, however many of it are left. It was "never breaks while more
 * than half of it stands".
 */
export function holdsTheLine(stack: Stack): boolean {
  return stack.unit.stalwart === true;
}

/** HOLDS THE LINE II (`units/tag-levels.ts`): intimidation cannot silence this stack either. */
export function cannotBeSilenced(stack: Stack): boolean {
  return stack.unit.stalwart === true && tagLevel(stack.unit, 'stalwart') === 2;
}

/** Whether anything on this side gets a shot away before the lines form (`strikes_first`). */
export function opensFire(side: SideState): boolean {
  return side.stacks.some(
    (stack) => stack.unit.strikes_first === true && stack.alive > 0 && stack.brokeAt === null,
  );
}

/** A sheet with {@link RatingFlats} added, each rating held inside 0..100 by `capRating`. */
function withFlats(effective: Effective, flat: RatingFlats): Effective {
  const keys = Object.keys(flat) as (keyof RatingFlats)[];
  if (keys.length === 0) return effective;
  const out = { ...effective };
  for (const key of keys) out[key] = capRating(effective[key] + (flat[key] ?? 0));
  return out;
}

function buildStacks(
  army: Army,
  battlefield: Battlefield,
  defending: boolean,
  /** How far the line is outnumbered, 0 to 1 (`outnumberedWeight`). */
  outnumbered: number,
  territory: TerritoryEffects,
  upgrades: UnitLoadouts,
  /** §D1: the officer leading, appended as a one-unit stack after the roster. */
  officer?: BattleOfficer,
  flat: RatingFlats = {},
  /** Who this side is fighting, for the rules that read the other side's sheet or ground. */
  against: Pick<SideSetup, 'government' | 'territory'> = {},
  allies: SideSetup['allies'] = [],
  /** Unit slots the enemy side fields, for CROWD CONTROL (batch A12, 2026-10-23). */
  enemySlots = 0,
): Stack[] {
  const stacks: Stack[] = [];
  const doorOf = (unitId: string): DoorPerks =>
    doorPerksFor(
      unitId,
      doorLevelOf(territory.doorLevels, unitId),
      doorLevelOf(territory.doorDoubleLevels, unitId),
    );
  // INSPIRATION is a fact about the whole force: read once off the roster before any sheet is built.
  const inspired = Object.entries(army).some(
    ([unitId, count]) => count > 0 && doorOf(unitId).inspiration,
  );
  const slotsInForce = fightingSlots(army, territory);
  const pinned = new Set(against.territory?.pamphletUnits ?? []);
  const allyWeighted = (
    unitId: string,
    count: number,
    percentOf: (ally: NonNullable<SideSetup['allies']>[number]) => number,
  ): number => {
    let weighted = 0;
    for (const ally of allies ?? []) weighted += (ally.army[unitId] ?? 0) * percentOf(ally);
    return count > 0 ? weighted / count : 0;
  };
  const allyPercentOf = (unitId: string, count: number): number =>
    allyWeighted(unitId, count, (ally) => ally.fightPercent);
  const auraFor = (unitId: string): NonNullable<Stack['aura']> => {
    const aura: NonNullable<Stack['aura']> = { offensePercent: 0, penetration: 0, from: [] };
    for (const legend of territory.legendAuras ?? []) {
      if (legend.unitId === unitId || (army[legend.unitId] ?? 0) <= 0) continue;
      if (legend.stat === 'offense_vitality') aura.offensePercent += legend.amount;
      else aura.penetration += legend.amount;
      aura.from.push(legend.unitId);
    }
    return aura;
  };
  const robotLevel = territory.adHocArmyLevel ?? 0;
  for (const [unitId, count] of Object.entries(withAdHocArmy(army, territory))) {
    // The robots fight off the sheet the Crate Ring's level makes them (`adHocArmyAt`).
    const found = unitId === AD_HOC_ARMY_ID ? adHocArmyAt(robotLevel) : findUnit(unitId);
    /*
     * The porters are not in the line, and the rule lives **here** rather than at the doors.
     *
     * `combat: false` is a hard rule: a Scavenger is never put in a battle line, never draws fire
     * and contributes nothing to either side of an exchange. Three server doors already refuse to
     * *send* one (`isFightingForce`, and `isCombatUnit` in `deploy.ts`), and every one of them
     * guards a force the attacker chose. Nothing guarded the side that does not choose: a defender
     * fights with whatever is standing in their district, so a raided crew put its porters in the
     * rank and buried them. Measured before this line existed: 25 Breakers against a crew holding
     * 20 Razors, 40 Scavengers and 30 Haulers killed 24 of the Scavengers and 23 of the Haulers.
     *
     * At the engine there is no door to forget. A force that is *only* porters simply has no line,
     * which is the correct reading of the rule rather than a special case: there is nobody there to
     * fight, so the other side walks in.
     */
    if (!found || count <= 0 || !standsInLine(found, territory)) continue;
    const door = doorOf(unitId);
    // The same fold the roster prints the card through (`fieldedUnit`), so the two cannot differ.
    const unit = fieldedUnit(found, territory);
    const fitted = fittedFor(upgrades, unitId);
    const fittedSheet = upgradedStats(unit.stats, fitted);
    const aura = auraFor(unitId);
    const fight: UnitFightContext = {
      door,
      againstCombine: against.government === true,
      pamphleted: pinned.has(unitId),
      inspired: inspired && !door.inspiration,
      slotsBeside: slotsInForce - unit.unitSlots * count,
      allyPercent: allyPercentOf(unitId, count),
      allyOffensePercent: allyWeighted(unitId, count, (ally) => ally.offensePercent ?? 0),
      enemySlots,
    };
    const bare = withAura(
      withFlats(
        effectiveStats(unit, battlefield, { defending, outnumbered }, territory, fitted, fight),
        flat,
      ),
      aura,
    );
    /*
     * `pack` is the one bonus that cannot be worked out from a sheet (`UnitSpec.pack`).
     *
     * `effectiveStats` is handed one unit and the ground it is standing on; it has no idea how many
     * of them turned up, and giving it the count would make every other caller invent one. So it is
     * folded here, where the roster row is, and it lands on the same `Effective` struct as
     * everything else so the report can name it beside the terrain reasons.
     */
    /*
     * §A5: Collective pays both halves, to every sheet that carries it (maintainer, 2026-09-25).
     *
     * It used to be gated on `isCombatUnit`, so a carrier with the mark spent it on carry alone
     * while a fighter spent it on offense alone. That was defensible and it was not what the card
     * says: "Carriers can carry more loot **and** combat units fight harder when there is more of
     * them" reads as one tag with two effects, and the Sparks were already collecting both anyway
     * because they are a combat unit that also carries fifteen kilos. So the rule is now what the
     * card is: a unit with the tag gets the percentage on whichever of the two it has, and a sheet
     * that has both gets both.
     *
     * The carry half lives in `carriedBy` (`raid.ts`) and never had the gate, which is why this is
     * a change to one side only.
     */
    // The same unit on the same ground with nothing fitted, so what the cards add can be told apart.
    const plain = withAura(
      withFlats(
        effectiveStats(unit, battlefield, { defending, outnumbered }, territory, [], {
          ...fight,
          fittedCount: 0,
        }),
        flat,
      ),
      aura,
    );
    const packed = unit.pack === true ? packBonusPercent(count) : 0;
    // A porter turned out under `carriers_fight` fights at its full sheet (maintainer, 2026-09-27):
    // its own numbers are what hold it back, not a second cut on top of them. It was halved.
    const effective =
      packed > 0
        ? {
            ...bare,
            offense: bare.offense * (1 + packed / 100),
            reasons: [...bare.reasons, UNIT_RULES.pack.label],
          }
        : bare;
    stacks.push({
      unit,
      effective,
      alive: count,
      pool: count * effective.vitality,
      bodies: new Array<number>(count).fill(effective.vitality),
      morale: effective.morale,
      brokeAt: null,
      started: count,
      charged: 0,
      suppressed: 0,
      dealt: 0,
      // The sheet as the workshop left it, before the ground is read: see `Stack.sheet`.
      sheet: fittedSheet,
      // What the cards add, which is what the enemy's jam weakens (`jammedSheet`).
      modGain: Object.fromEntries(
        [...MOD_GAIN_KEYS, ...FORMATION_GAIN_KEYS].map((key) => [
          key,
          (bare[key] - plain[key]) * (key === 'offense' ? 1 + packed / 100 : 1),
        ]),
      ),
      // §A5: how loud this particular stack is, refits included (`UnitSpec.loud`).
      loudTier: unit.loud === true ? loudTierFor(fitted) : 0,
      door,
      aura,
      ...(unit.spawned === true ? { spawned: { formed: effective } } : {}),
      ...(Object.keys(territory.offenseVsTierPercent ?? {}).length > 0
        ? { vsTier: territory.offenseVsTierPercent }
        : {}),
    });
  }

  /*
   * And the officer, last, so a side's own roster keeps the order it was written in.
   *
   * Built through `effectiveStats` like everything else: the ground, the weather, the crew's own
   * offense channel and a tier bonus for specialists all reach them, which is what "fights as a
   * normal unit" has to mean if it means anything. Fitted upgrades do not, because the id is not a
   * roster id and nothing is bolted to a person.
   */
  if (officer) {
    const unit = officerUnit(officer);
    const effective = withFlats(
      effectiveStats(unit, battlefield, { defending, outnumbered }, territory),
      flat,
    );
    stacks.push({
      unit,
      effective,
      alive: 1,
      pool: effective.vitality,
      bodies: [effective.vitality],
      morale: effective.morale,
      brokeAt: null,
      started: 1,
      charged: 0,
      suppressed: 0,
      dealt: 0,
      // Nothing is bolted to a person, so an officer's sheet is its own (see the note above).
      sheet: unit.stats,
      // An officer is a person, not a PA system.
      modGain: {},
      loudTier: 0,
      officer,
    });
  }
  goodBoys(stacks);
  coldStore(stacks, territory.stitcherVitality ?? 0);
  // The robots' formed sheet, read after the Cold Store so the ones made later get its points too.
  for (const stack of stacks) if (stack.spawned) stack.spawned = { formed: { ...stack.effective } };
  return stacks;
}

/**
 * The roster with the Geppetto's opening robots in it (AD HOC ARMY, maintainer 2026-10-09): one
 * beside him at the start, two at a level-5 Crate Ring. A roster that names the robots itself is
 * not given more; nothing a player sends can.
 */
function withAdHocArmy(army: Army, territory: TerritoryEffects): Army {
  const roster: Army = Object.fromEntries(
    Object.entries(army).filter(([unitId]) => unitId !== AD_HOC_ARMY_ID),
  );
  const makers = Object.entries(roster).filter(
    ([unitId, count]) => count > 0 && findUnit(unitId)?.ad_hoc_army === true,
  ).length;
  if (makers === 0) return roster;
  return { ...roster, [AD_HOC_ARMY_ID]: makers * adHocArmyPerRound(territory.adHocArmyLevel ?? 0) };
}

/**
 * AD HOC ARMY, round by round: at the start of every round after the first, each maker still in
 * the fight puts more robots beside him, whether or not the earlier ones are standing. Added to a
 * robot stack that has not broken, so the new ones share its nerve, or formed up as a fresh stack
 * off the formed sheet when every robot stack has run.
 */
export function makeAdHocArmy(side: SideState, level: number): void {
  const makers = side.stacks.filter(
    (stack) => stack.unit.ad_hoc_army === true && stack.alive > 0 && stack.brokeAt === null,
  );
  if (makers.length === 0) return;
  const made = makers.length * adHocArmyPerRound(level);
  const template = side.stacks.find((stack) => stack.spawned !== undefined);
  if (!template?.spawned) return;
  const formed = template.spawned.formed;
  const holding = side.stacks.find(
    (stack) => stack.spawned !== undefined && stack.brokeAt === null,
  );
  if (holding) {
    holding.alive += made;
    holding.started += made;
    holding.bodies.push(...new Array<number>(made).fill(holding.effective.vitality));
    holding.pool += made * holding.effective.vitality;
    return;
  }
  side.stacks.push({
    ...template,
    effective: { ...formed },
    alive: made,
    started: made,
    pool: made * formed.vitality,
    bodies: new Array<number>(made).fill(formed.vitality),
    morale: formed.morale,
    brokeAt: null,
    charged: 0,
    suppressed: 0,
    dealt: 0,
    spawned: { formed },
  });
}

/**
 * The Transit Clinic (maintainer, 2026-10-14): every body of this side that died since `before`
 * heals the side's most hurt living body by `deathHealPercent` of the dead one's vitality, one
 * death at a time, never past the healed body's own full vitality.
 *
 * Health is kept per body (`Stack.bodies`), so "most hurt" is the single body, in any stack still
 * in the fight, with the most vitality missing. The officer and the Geppetto's robots neither pay
 * into it nor take from it: neither is a unit the crew fields. Returns the vitality restored.
 */
export function transitClinic(side: SideState, before: ReadonlyMap<Stack, number>): number {
  const percent = side.deathHealPercent ?? 0;
  if (percent <= 0) return 0;
  const counts = (stack: Stack): boolean =>
    stack.officer === undefined && stack.spawned === undefined;
  let restored = 0;
  for (const [dead, was] of before) {
    if (!counts(dead)) continue;
    const died = Math.max(0, was - dead.alive);
    for (let death = 0; death < died; death += 1) {
      let worst: { stack: Stack; body: number; missing: number } | null = null;
      for (const stack of side.stacks) {
        if (!counts(stack) || stack.alive <= 0 || stack.brokeAt !== null) continue;
        for (let body = 0; body < stack.bodies.length; body += 1) {
          const missing = stack.effective.vitality - (stack.bodies[body] ?? 0);
          if (missing > 0 && (worst === null || missing > worst.missing)) {
            worst = { stack, body, missing };
          }
        }
      }
      if (worst === null) return restored;
      const { stack, body, missing } = worst;
      const healed = Math.min(missing, (dead.effective.vitality * percent) / 100);
      stack.bodies[body] = (stack.bodies[body] ?? 0) + healed;
      stack.pool += healed;
      restored += healed;
    }
  }
  return restored;
}

/**
 * Who put the most damage on each stack in one volley: the stack RADIOACTIVE burns when one of
 * them dies (maintainer, 2026-10-14). A volley is split across many shooters, so "the stack that
 * killed it" is read as the one that put the most on it.
 */
export type Killers = Map<Stack, { shooter: Stack; damage: number }>;

/** How many rounds a RADIOACTIVE death burns its killer for, the dead body's vitality spread over them. */
export const RADIOACTIVE_ROUNDS = 5;

/** One dead body's fallout, still burning: so much a round on one stack, for so many rounds more. */
export interface Fallout {
  stack: Stack;
  perRound: number;
  left: number;
}

/**
 * RADIOACTIVE's deaths this volley: every body of a RADIOACTIVE stack on `victims` that died since
 * `before` puts its vitality on the stack that killed it, a fifth a round for the next five rounds
 * (`Fallout`), whether or not its own stack has broken since. Deaths with no shooter on record
 * (the ambush, a dying strike) burn nobody.
 */
export function radioactiveDeaths(
  victims: SideState,
  before: ReadonlyMap<Stack, number>,
  killers: Killers,
  into: Fallout[],
): void {
  for (const stack of victims.stacks) {
    if (stack.unit.radioactive !== true) continue;
    const died = Math.max(0, (before.get(stack) ?? stack.alive) - stack.alive);
    const killer = killers.get(stack)?.shooter;
    if (died === 0 || killer === undefined) continue;
    for (let body = 0; body < died; body += 1) {
      into.push({
        stack: killer,
        // Twice its vitality at RADIOACTIVE II (`units/tag-levels.ts`).
        perRound:
          (stack.effective.vitality * tagFigure(stack.unit, 'radioactive', 'radioactiveShare')) /
          RADIOACTIVE_ROUNDS,
        left: RADIOACTIVE_ROUNDS,
      });
    }
  }
}

/** This round's fallout, added to what lands on the burning side and counted off. Not mended. */
export function burnFallout(fallout: Fallout[], incoming: Map<Stack, number>): void {
  for (const burn of fallout) {
    if (burn.left <= 0) continue;
    incoming.set(burn.stack, (incoming.get(burn.stack) ?? 0) + burn.perRound);
    burn.left -= 1;
  }
}

/** What the Geppetto made in a fight and how many of them were destroyed, per side. */
export interface AdHocArmyTally {
  made: number;
  lost: number;
}

/**
 * Takes the robots off a side once the fight is decided, and says how many there were.
 *
 * Off the stacks, so nothing that reads a result (casualties, the rout, the perimeter, loot, the
 * report's unit rows) ever meets a unit nobody mustered; off the kill ledgers, so no infamy is paid
 * for one; and off the Executioner's ledger, so no robot is "executed" off a roster it was never on.
 */
function stripAdHocArmy(
  side: SideState,
  kills: KillLedger,
  executed: Army,
): AdHocArmyTally & { executed: number } {
  const robots = side.stacks.filter((stack) => stack.spawned !== undefined);
  side.stacks = side.stacks.filter((stack) => stack.spawned === undefined);
  delete kills.intimidated[AD_HOC_ARMY_ID];
  delete kills.spectacle[AD_HOC_ARMY_ID];
  delete kills.wonders[AD_HOC_ARMY_ID];
  const executedRobots = executed[AD_HOC_ARMY_ID] ?? 0;
  delete executed[AD_HOC_ARMY_ID];
  const made = robots.reduce((total, stack) => total + stack.started, 0);
  const standing = robots.reduce((total, stack) => total + stack.alive, 0);
  return { made, lost: made - standing, executed: executedRobots };
}

/** The unit whose head count the Cold Store reads (`stitcher_vitality`). */
export const COLD_STORE_UNIT = 'stitchers';

/**
 * The Cold Store (maintainer, 2026-10-09): every Stitcher in the line puts `perStitcher` vitality on
 * every other unit of the side, so a level-2 store and three Stitchers is +6 on each body.
 *
 * On the finished sheet, after every percentage, so the figure the card prints is the figure the
 * body gets. Counted once at formation: a Stitcher who falls later does not take it back. The
 * officer is a person rather than a unit and is left out, as GOOD BOY leaves them out.
 */
function coldStore(stacks: Stack[], perStitcher: number): void {
  if (perStitcher <= 0) return;
  const stitchers = stacks
    .filter((stack) => stack.unit.id === COLD_STORE_UNIT && stack.officer === undefined)
    .reduce((total, stack) => total + stack.alive, 0);
  const lift = perStitcher * stitchers;
  if (lift <= 0) return;
  for (const stack of stacks) {
    if (stack.unit.id === COLD_STORE_UNIT || stack.officer !== undefined) continue;
    const vitality = stack.effective.vitality + lift;
    stack.effective = {
      ...stack.effective,
      vitality,
      reasons: [...stack.effective.reasons, 'Cold Store'],
    };
    stack.bodies = stack.bodies.map(() => vitality);
    stack.pool = stack.alive * vitality;
  }
}

/** The morale a GOOD BOY lends each Rabble unit it covers (the Kennels at level 5, 2026-10-09). */
export const GOOD_BOY_MORALE = TAG_FIGURES.goodBoyMorale[0];

/**
 * GOOD BOY: each Cyberhound carrying the rule covers Rabble units whose unit slots add up to its
 * own, and every covered unit's morale is +10, once (maintainer, 2026-10-09).
 *
 * Coverage does not pool: a dog's slots are its own, so two two-slot dogs cannot cover one
 * four-slot unit, and a Rabble sheet bigger than a dog covers nothing. Assigned the largest units
 * first, each into the first dog with the room (first fit, decreasing), so the same line always
 * comes out the same.
 *
 * Morale is a stack's, not a body's, so a stack partly covered takes its share: ten covered of
 * twenty is +5 on the stack. The nerve a side brings (`nerve`) is a sum over bodies, so it moves by
 * exactly ten for every covered unit either way.
 */
function goodBoys(stacks: Stack[]): void {
  // Each dog's room and the lift it gives: +10, or +20 at GOOD BOY II (`units/tag-levels.ts`).
  const room = stacks
    .filter((stack) => stack.unit.good_boy === true && stack.officer === undefined)
    .flatMap((stack) =>
      Array.from({ length: stack.alive }, () => ({
        // Twice its own slots at GOOD BOY II (maintainer, 2026-10-17).
        left: stack.unit.unitSlots * tagFigure(stack.unit, 'good_boy', 'goodBoyCover'),
        lift: tagFigure(stack.unit, 'good_boy', 'goodBoyMorale'),
      })),
    );
  if (room.length === 0) return;
  const rabble = stacks
    .filter((stack) => stack.unit.tier === 'rabble' && stack.officer === undefined)
    .sort((a, b) => b.unit.unitSlots - a.unit.unitSlots);
  for (const stack of rabble) {
    const size = stack.unit.unitSlots;
    let covered = 0;
    let lifted = 0;
    for (let body = 0; body < stack.alive; body += 1) {
      const dog = room.find((one) => one.left >= size);
      // Every body in a stack is the same size, so one that fits nowhere means none do.
      if (dog === undefined) break;
      dog.left -= size;
      covered += 1;
      lifted += dog.lift;
    }
    if (covered === 0) continue;
    const lift = lifted / stack.alive;
    stack.morale = capRating(stack.morale + lift);
    stack.effective = {
      ...stack.effective,
      morale: capRating(stack.effective.morale + lift),
      reasons: [...stack.effective.reasons, UNIT_RULES.good_boy.label],
    };
  }
}

/** A legend's aura on a sheet, added like every other bonus (`legendAuras`). */
function withAura(effective: Effective, aura: NonNullable<Stack['aura']>): Effective {
  if (aura.offensePercent === 0 && aura.penetration === 0) return effective;
  return {
    ...effective,
    offense: effective.offense * (1 + aura.offensePercent / 100),
    vitality: effective.vitality * (1 + aura.offensePercent / 100),
    penetration: capRating(effective.penetration + aura.penetration),
    reasons: [...effective.reasons, 'A legend beside them'],
  };
}

/** The same sheet with the aura's offense and penetration taken back off: the legend is down. */
function withoutAura(effective: Effective, aura: NonNullable<Stack['aura']>): Effective {
  if (aura.offensePercent === 0 && aura.penetration === 0) return effective;
  return {
    ...effective,
    offense: effective.offense / (1 + aura.offensePercent / 100),
    penetration: Math.max(0, effective.penetration - aura.penetration),
  };
}

/** Whether every legend whose aura this stack carries is still fighting beside it. */
function auraHolds(stack: Stack, side: SideState): boolean {
  return auraOf(stack).from.every((id) =>
    side.stacks.some((other) => other.unit.id === id && other.alive > 0 && other.brokeAt === null),
  );
}

/** The sheet this stack fires with now: the aura kept while its legend stands, gone after. */
export function auraSheet(stack: Stack, side: SideState, sheet: Effective): Effective {
  return auraHolds(stack, side) ? sheet : withoutAura(sheet, auraOf(stack));
}

/** The officer's stack on this side, or undefined when nobody led. */
export function officerStackOf(side: SideState): Stack | undefined {
  return side.stacks.find((stack) => stack.officer !== undefined);
}

/**
 * What the officer on this side did, for the settler that has to decide about a stretcher (§D4).
 *
 * `fell` is the whole question: a unit taken off the field is somebody who *would have died*, and
 * the maintainer's rule is that the worst thing that happens to an officer is an injury.
 */
export function officerOutcomeOf(side: SideState): OfficerOutcome | null {
  const stack = officerStackOf(side);
  if (!stack?.officer) return null;
  return {
    officerId: stack.officer.officerId,
    name: stack.officer.name,
    fell: stack.alive <= 0,
    damage: Math.round(stack.dealt),
  };
}

/**
 * The share of a stack's fire a taunting wall of {@link TAUNT_FULL_SHARE} of its line pulls.
 *
 * Not all of it, deliberately. "Attack them first" is the promise, and three quarters keeps it:
 * the wall is what the enemy is dealing with, and the quarter that leaks past is forty people
 * making their own decisions under fire, which is the same reason `allocate` splits at all. Total
 * focus would make a single Ironside a wall of invulnerability for everything behind it, and a
 * taunt that cannot be played around is not a tactic, it is a tax.
 *
 * A smaller wall takes less and a bigger one a little more; see {@link tauntPull}.
 */
export const TAUNT_PULL = 0.75;

/**
 * The share of a stack's fire that goes where it does the most harm (maintainer, 2026-10-13); the
 * rest goes to whoever is in front of it, by bodies. One in two: the counter system still decides
 * where a line leans, at half its old weight, and nothing on the field is ignored for being a poor
 * target. A FOCUS sheet aims all of it (`UnitSpec.focus`). The split is a blend of shares, not a
 * roll, so a fight replays the same from its seed and a lucky side does not pick different
 * targets: it is the expected outcome of every body flipping the coin.
 */
export const AIMED_FIRE_SHARE = 0.5;

/**
 * The taunters' share of their line's unit slots at the knee of the pull (`k` in the ruling).
 *
 * The maintainer's ruling, 2026-09-29, option (a) of the bug pass. The pull used to be a flat 75%
 * whatever the wall's size, so one Ironside (3 slots) screened any line: 36 Razors and 1 Ironside
 * beat 40 Razors in 300 of 300 fights, and 200 and 1 beat 203 every time. Scaled by share, a wall
 * has to be half the line to take three quarters of the fire, and a token Ironside takes about
 * what its size says it should.
 */
export const TAUNT_FULL_SHARE = 0.5;

/**
 * Where a wall past {@link TAUNT_FULL_SHARE} of its line tops out, as a multiple of
 * {@link TAUNT_PULL}: 0.825 of the fire, approached and never reached.
 *
 * The ruling's pull is `min(1, share / k)`, and the maintainer's rule for unit effects
 * (2026-09-29) is that nothing hard-caps: one more Ironside is always worth a little. So the pull
 * is the ruling's exactly up to the knee and then climbs slowly (`softCap`). Softening the knee
 * itself was tried first and cost the anchors: a p-norm curve that sat at 86% of the line at 0.9
 * of the knee took 22 Razors and 6 Ironsides against 40 Razors from 70% to 39%, because a wall
 * that is winning grows past the knee as the line in front of it thins.
 */
export const TAUNT_CEILING = 1.1;

/**
 * The share of the fire the taunting stacks in `live` pull, off their share of its unit slots.
 *
 * `TAUNT_PULL x softCap(taunt slots / (TAUNT_FULL_SHARE x line slots))`. Slots rather than
 * bodies, because a unit slot is what the game prices a force in everywhere, and a 3-slot Ironside
 * is three Razors' worth of line. Read off who is standing now, so a wall that is shot down to a
 * sliver screens like a sliver. Measured over 1,000 seeds against 40 Razors: 36 Razors and 1
 * Ironside win 33% (39 Razors win 30%), 30+3 win 26%, 22+6 win 70%.
 */
export function tauntPull(live: readonly Stack[]): number {
  let taunt = 0;
  let line = 0;
  for (const stack of live) {
    const slots = stack.alive * stack.unit.unitSlots;
    line += slots;
    // TAUNT II counts the wall twice (`tauntWeight`, batch A12).
    if (stack.unit.taunts === true) taunt += slots * tagFigure(stack.unit, 'taunts', 'tauntWeight');
  }
  if (line <= 0) return 0;
  return TAUNT_PULL * softCap(taunt / (TAUNT_FULL_SHARE * line), 1, TAUNT_CEILING);
}

/**
 * How one stack splits its fire across the enemy's stacks.
 *
 * Weighted by {@link threatWeight}, so the counter system decides targeting rather than a rule
 * saying it should. Fire is *split* rather than focused on the single best target, because a stack
 * of forty is forty people making their own decisions: total focus would make every fight a
 * sequence of clean executions and would reward a single hard counter far past what it is worth.
 *
 * **A taunting stack breaks that split** (`UnitSpec.taunts`). It takes {@link tauntPull} of the
 * incoming fire off the top and the rest of the enemy line divides what is left, which is what
 * makes a shield wall a shield wall: threat weight is damage per point of enemy health, so a unit
 * built to have no damage and a lot of health is otherwise the *least* attractive thing on the
 * field and gets ignored while the people behind it are shot.
 */
export function allocate(
  attacker: Stack,
  enemies: readonly Stack[],
): { target: Stack; share: number }[] {
  /*
   * A stack that has broken is out of the fight, on both sides of the exchange.
   *
   * The maintainer's rule, 2026-09-16: "if a stack died or fled they no longer count for the
   * fight, only the perimeter if they fled and nothing if they died". It already did not *shoot*
   * (`fireRound` skips it), and `fighting` already excluded it from every reading the engine takes
   * of a side's strength. It was still a **target**, and that is the half that was wrong twice
   * over: the line kept spending its fire on people who had stopped fighting, and a routing stack
   * stood between the enemy and the units still holding, soaking rounds it had no business
   * soaking. A crew whose flank broke was therefore better protected than one whose flank held.
   *
   * What happens to the broken is decided elsewhere and is unchanged: `pursue` runs them down as
   * they disengage, and `routSurvivors` rolls flee-or-die on whoever is left when the fight ends.
   * Only the exchange of fire stops.
   */
  const standing = withinReach(
    attacker,
    enemies.filter((enemy) => enemy.alive > 0 && enemy.pool > 0 && enemy.brokeAt === null),
  );
  if (standing.length === 0) return [];
  /*
   * DRUNK (the Mess Room at level 5, maintainer 2026-10-09): the Rabble first, while there is any
   * Rabble standing. Everything below then weighs and taunts inside that narrower line, so a
   * Rabble shield wall still pulls its share and nothing else changes.
   */
  const rabble = standing.filter((enemy) => enemy.unit.tier === 'rabble');
  const live = attacker.unit.drunk === true && rabble.length > 0 ? rabble : standing;

  /*
   * §D3: an officer is half as likely to be shot at, while there is anybody else to shoot at.
   *
   * A weight, not a rule of its own, so it composes with everything targeting already does: a
   * taunting shield line still pulls its share off the top, and an officer standing behind one is
   * half of what is left rather than half of the whole fight. The condition is the board's, and it
   * is the reason this is not simply a stat: a crew that sends an officer in alone has nobody for
   * them to hide behind, and the discount is off.
   */
  const cover = live.some((enemy) => enemy.officer === undefined);
  const weigh = (of: readonly Stack[]): number[] =>
    of.map((enemy) =>
      Math.max(
        0,
        threatWeight(attacker.effective, attacker.unit.modifiers, enemy.effective, enemy.morale) *
          enemy.alive *
          (cover && enemy.officer !== undefined ? officerTargetShare(enemy.officer) : 1),
      ),
    );
  /**
   * `budget` split two ways and added (maintainer, 2026-10-13): {@link AIMED_FIRE_SHARE} of it by
   * threat weight, the rest by bodies, so a stack is shot in proportion to how many of it are
   * standing in front of the line whatever it is worth as a target. A FOCUS sheet (`unit.focus`)
   * aims the whole of it. Either half falls back to the other when its weights sum to nothing.
   */
  const aimed = attacker.unit.focus === true ? 1 : AIMED_FIRE_SHARE;
  const spread = (of: readonly Stack[], budget: number): { target: Stack; share: number }[] => {
    const byThreat = weigh(of);
    const byBodies = of.map((enemy) =>
      Math.max(
        0,
        enemy.alive *
          (cover && enemy.officer !== undefined ? officerTargetShare(enemy.officer) : 1),
      ),
    );
    const threatTotal = byThreat.reduce((sum, weight) => sum + weight, 0);
    const bodiesTotal = byBodies.reduce((sum, weight) => sum + weight, 0);
    const shareOf = (weights: number[], total: number, index: number): number =>
      total <= 0 ? 1 / of.length : weights[index]! / total;
    return of.map((target, index) => ({
      target,
      share:
        budget *
        (aimed * shareOf(byThreat, threatTotal, index) +
          (1 - aimed) * shareOf(byBodies, bodiesTotal, index)),
    }));
  };

  const taunting = live.filter((enemy) => enemy.unit.taunts === true);
  // Nothing taunting, or *everything* taunting, is the same question as before: one split.
  if (taunting.length === 0 || taunting.length === live.length) return spread(live, 1);

  const behind = live.filter((enemy) => enemy.unit.taunts !== true);
  const pull = tauntPull(live);
  return [...spread(taunting, pull), ...spread(behind, 1 - pull)];
}

/**
 * Medics per fighting unit that count as full cover: the unit of the cover ratio `mendShare` reads.
 *
 * One in four. Past about {@link MEND_KNEE} of that the extra medics are mostly standing behind
 * people who are already being treated, which is why this is a ratio and not a rate: how much a
 * hospital is worth depends on how many casualties there are to work on, and casualties come from
 * the size of the line rather than from the size of the hospital.
 *
 * It was an absolute figure in hit points first (`MEND_PER_MEDIC`), and that was measurably the
 * wrong model. In every fight short of a bloodbath the {@link MAX_MEND_SHARE} ceiling bound before
 * the rate did, so two medics and twelve medics did exactly the same thing: sweeping the rate from
 * 55 to 800 moved not one figure in the trial table. A support unit whose second copy is worth
 * nothing is a support unit with one correct quantity, which is not a decision.
 */
export const MEND_FULL_COVER = 0.25;

/**
 * The share of one round's incoming damage a field hospital approaches, and never reaches.
 *
 * Strictly under 1 on purpose, and not by a little: a side whose medics could cancel a whole round
 * would end every fight on the round cap with both lines intact, which is the failure mode of every
 * healing mechanic that was written without one of these. Under a ceiling, medics change *how many
 * walk out*, which is what the sheet promises, and never who holds the ground.
 *
 * 0.3, from a hard 0.45, on 2026-09-29 (maintainer: "medics are still a strong unit ... but they
 * should not be OP, so nerf them"). At 0.45, 30 Razors and 6 Stitchers beat 38 Razors every time
 * while 36 Razors, the same slots spent on the line, won 10%.
 */
export const MAX_MEND_SHARE = 0.3;

/**
 * The cover ratio up to which every medic pays in full; past it each one adds less (`softCap`).
 *
 * The maintainer's rule, 2026-09-29: no hard caps on unit effects, "sending 12 medics rather than
 * 10 should always be better". Below the knee the share is linear in cover at
 * {@link MAX_MEND_SHARE} per full cover; above it the rest of the way to the ceiling closes
 * exponentially. Six Stitchers behind thirty (cover 0.8) undo about 24% of a round.
 */
export const MEND_KNEE = 0.7;

/**
 * The share of incoming damage this side's medics undo, under {@link MAX_MEND_SHARE}.
 *
 * Linear in cover up to {@link MEND_KNEE}, then rising ever more slowly. Broken medics do not
 * work, and the denominator is the line they are treating rather than the whole force, so a
 * hospital does not get credit for covering itself.
 *
 * **A broken stack is not in the denominator either**, and that half was missing (2026-09-17). The
 * 2026-09-16 rule is that a stack which died or fled no longer counts for the fight, and `allocate`
 * already stops firing at one: a routed stack takes no damage, so there is nothing on it for the
 * medics to undo. Counting it anyway diluted the hospital exactly as the line collapsed, which is
 * backwards. Measured on a side of 20 Wardens, 20 Razors and 5 Stitchers: routing the Razors left
 * the mend share pinned at 0.225 when the five medics now cover the twenty who are left in full.
 */
export function mendShare(side: SideState): number {
  let medics = 0;
  let line = 0;
  for (const stack of side.stacks) {
    if (stack.alive <= 0 || stack.brokeAt !== null) continue;
    if (stack.unit.mends === true) medics += stack.alive;
    else line += stack.alive;
  }
  if (medics <= 0 || line <= 0) return 0;
  return MAX_MEND_SHARE * softCap(medics / (line * MEND_FULL_COVER), MEND_KNEE, 1);
}

/**
 * Casualties the medics caught, taken off the round's damage before anybody counts it.
 *
 * Applied to `incoming` rather than after the fact, so the saved units are still standing when
 * `moralePhase` asks the line how it is doing. Healing that only moved a number after the morale
 * check would be healing nobody in the line could feel.
 *
 * Two rules, both load-bearing:
 *
 * - **Medics do not mend medics.** See `UnitSpec.mends`. A stack that carries the flag is skipped
 *   as a recipient, so a force of nothing but Stitchers gets nothing at all.
 * - **Split by what each stack is actually bleeding.** The medics go where the casualties are, so
 *   a focused stack is the one that gets the attention, which is also the stack whose morale was
 *   about to break.
 *
 * The opening ambush is deliberately not mended. An ambush lands before anybody is in position and
 * the medics are somebody, so a force that is walked into is the one case where bringing a hospital
 * does not help, and that is a real answer to a line built around one.
 */
export function mend(side: SideState, incoming: Map<Stack, number>): Map<Stack, number> {
  const kept = 1 - mendShare(side);
  if (kept >= 1) return incoming;

  const out = new Map(incoming);
  for (const [stack, damage] of incoming) {
    if (stack.unit.mends === true || damage <= 0) continue;
    out.set(stack, damage * kept);
  }
  return out;
}

/** This round's jam, both ways. See `fireRound`. */
export interface RoundJam {
  onShooter: number;
  onTarget: number;
  wondersOnShooter: ReadonlyMap<Stack, number>;
  wondersOnTarget: ReadonlyMap<Stack, number>;
}

const NO_JAM: RoundJam = {
  onShooter: 0,
  onTarget: 0,
  wondersOnShooter: new Map(),
  wondersOnTarget: new Map(),
};

/**
 * Out of the wire: the speed comes back from the next round on, and the morale it took is handed
 * back to every stack still in the fight. A stack that broke in the wire stays broken; the wire
 * did that, and the rout has already been run.
 */
function clearTheWire(side: SideState, took: ReadonlyMap<Stack, number>): void {
  side.slowed = 0;
  for (const [stack, points] of took) {
    if (stack.brokeAt === null) stack.morale = clamp(stack.morale + points, 0, 100);
  }
}

/** A sheet with the wire's speed cut on it, for the rounds its side is still in the wire. */
function inTheWire(effective: Effective, slowed: number): Effective {
  return slowed > 0 ? { ...effective, speed: Math.max(0, effective.speed - slowed) } : effective;
}

/** A field effect's percentage off a shooter's damage (`noiseOnEnemy`). */
function withField(effective: Effective, percent: number): Effective {
  return percent > 0
    ? { ...effective, offense: effective.offense * (1 - percent / 100) }
    : effective;
}

/** Damage each stack on `side` deals this round, as a map from enemy stack index to damage. */
function fireRound(
  side: SideState,
  enemy: SideState,
  concentration: number,
  swing: number,
  frontage: number,
  only?: (stack: Stack) => boolean,
  /**
   * §E: this round's electronic warfare (`UnitSpec.jammer`, `jammedSheet`).
   *
   * `onShooter` and `wondersOnShooter` are what the *enemy's* jammers are doing to the people
   * firing here; `onTarget` and `wondersOnTarget` are what this side's jammers are doing to the
   * people being fired at. Passed in rather than read from the sides, because both have to be
   * taken once per round from a snapshot: read inside the loop they would fall as this round's
   * casualties landed, and both sides have to fire into the same moment.
   */
  jam: RoundJam = NO_JAM,
  /**
   * §A5: what the *other* side's field effects are doing to the people firing here, per stack.
   *
   * Keyed by shooter rather than a single figure, which is the whole difference between this and
   * the jam above it: a jam is laid on the enemy line at once and this is laid only on the
   * stacks actually fighting whatever is producing it (`noiseOnEnemy`). A stack with no entry is
   * a stack that is not in it, and pays nothing.
   */
  field: ReadonlyMap<Stack, FieldEffect> = new Map(),
  /** Where the round's door effects are written: see {@link RoundDoors}. */
  doors?: RoundDoors,
  /** Who put the most damage on each target this volley, for RADIOACTIVE (`Killers`). */
  killers?: Killers,
): Map<Stack, number> {
  const incoming = new Map<Stack, number>();
  const deployed = frontageShare(side, frontage);
  /*
   * The jam is folded onto copies of the two sheets rather than onto the stacks (`jammedSheet`), so
   * nothing carries into the next round, the morale phase or the report.
   *
   * `allocate` below still picks targets off the *unjammed* sheets. Deliberate: a jam that shaved
   * a candidate's armour would move it up the queue, and the queue is the enemy's judgement of the
   * line as they see it, not of what the jammers are doing to it this second.
   */
  for (const stack of side.stacks) {
    if (stack.brokeAt !== null || stack.alive <= 0) continue;
    if (only && !only(stack)) continue;
    /*
     * §D3: the intimidated do not shoot, but they are still here.
     *
     * Taken off the *firing* count only. They keep their place in `frontageShare`, they soak their
     * share of what is incoming, and they walk home if the side wins. Removing them from `alive`
     * instead would have made intimidation quietly lethal, which is not what it is for.
     */
    const firing = Math.max(0, stack.alive - stack.suppressed);
    if (firing <= 0) continue;
    // A legend's aura stops when the legend is down (`legendAuras`): read per round, like the jam.
    const shooter = auraSheet(
      stack,
      side,
      jammedSheet(stack, jam.onShooter, jam.wondersOnShooter.get(stack) ?? 0),
    );
    if (doors && doorOf(stack).papercutArmor > 0) doors.papercut += doorOf(stack).papercutArmor;
    for (const { target, share } of allocate(stack, enemy.stacks)) {
      const { perBody } = exchange(
        // The jam first (what it leaves of the cards, and a covered Wonder's cut), then the field
        // effect off whatever damage is left.
        withField(inTheWire(shooter, side.slowed), field.get(stack)?.percent ?? 0),
        stack.unit.modifiers,
        inTheWire(
          jammedSheet(target, jam.onTarget, jam.wondersOnTarget.get(target) ?? 0),
          enemy.slowed,
        ),
        target.morale,
        side.luck,
      );
      // Range fires from the second rank: the bodies this stack has queued behind the frontage
      // still contribute, at `SECOND_RANK_FIRE` of their output scaled by how far they can shoot.
      const engaged = deployed + (1 - deployed) * SECOND_RANK_FIRE * (stack.effective.range / 100);
      // DRUNK hits the Rabble harder (`DRUNK_RABBLE_PERCENT`, twice that at DRUNK II).
      const drunk =
        stack.unit.drunk === true && target.unit.tier === 'rabble'
          ? 1 + tagFigure(stack.unit, 'drunk', 'drunkPercent') / 100
          : 1;
      // The Holding Pens: more against the target's tier (`Stack.vsTier`).
      const vsTier = 1 + (stack.vsTier?.[target.unit.tier] ?? 0) / 100;
      const damage =
        perBody *
        drunk *
        vsTier *
        firing *
        engaged *
        share *
        // The rung of the ladder the shooters are on: see `moraleFireShare`.
        moraleFireShare(stack.morale) *
        ROUND_DAMAGE_SCALE *
        concentration *
        swing;
      incoming.set(target, (incoming.get(target) ?? 0) + damage);
      stack.dealt += damage;
      if (killers && damage > (killers.get(target)?.damage ?? 0)) {
        killers.set(target, { shooter: stack, damage });
      }
      if (doors && doorOf(stack).spectacle) {
        doors.spectacle.set(target, (doors.spectacle.get(target) ?? 0) + damage);
      }
      if (doors && stack.unit.tier === 'wonder') {
        doors.wonders.set(target, (doors.wonders.get(target) ?? 0) + damage);
      }
    }
  }
  return incoming;
}

/**
 * What one side's door rules did in one round of fire, for the side that takes it.
 *
 * `spectacle` is the damage a SPECTACLE shooter put on each enemy stack, so `applyDamage` can
 * credit her share of the bodies that fall. `papercut` is the armour every enemy stack loses after
 * this round for the rest of the fight: one PAPERCUT shooter firing is one strip. `wonders` is
 * the damage Wonders of Engineering put on each enemy stack, for the Robot Pit's share (2026-10-22).
 */
export interface RoundDoors {
  spectacle: Map<Stack, number>;
  wonders: Map<Stack, number>;
  papercut: number;
}

export const freshRoundDoors = (): RoundDoors => ({
  spectacle: new Map(),
  wonders: new Map(),
  papercut: 0,
});

/**
 * The bodies a side lost that the ledgers care about, by unit id: those that were too intimidated
 * to fire (the Fight Pit pays extra for them), those a SPECTACLE shooter is credited with, and
 * those the side's Wonders of Engineering are credited with (the Robot Pit, 2026-10-22).
 */
export interface KillLedger {
  intimidated: Army;
  spectacle: Army;
  wonders: Army;
}

/** PAPERCUT, applied: every stack on this side loses `armor` points of plate, to the floor. */
export function stripArmor(side: SideState, armor: number): void {
  if (armor <= 0) return;
  for (const stack of side.stacks) {
    stack.effective = { ...stack.effective, armor: Math.max(0, stack.effective.armor - armor) };
  }
}

/**
 * Applies a round's damage and reports what each stack lost, as a fraction of what it had.
 *
 * `execution` is the Executioner's line, present only on the side he is fighting against: it is
 * applied inside the walk (`takeDamage`), in the same pass as the damage, because his rule is
 * about the moment a body reaches the line and not about what is left after the exchange.
 */
export function applyDamage(
  side: SideState,
  incoming: Map<Stack, number>,
  execution?: Execution,
  /** Where the fallen are filed for the infamy rules; the round's door effects name the shooters. */
  ledger?: { kills: KillLedger; doors: RoundDoors },
): Map<Stack, number> {
  const lost = new Map<Stack, number>();
  for (const stack of side.stacks) {
    const damage = incoming.get(stack) ?? 0;
    if (damage <= 0 || stack.alive <= 0) continue;
    const before = stack.alive;
    const suppressedBefore = stack.suppressed;
    // §D4: the worst that happens to an officer is an injury, so the line is not drawn for them.
    const floor = execution !== undefined && stack.officer === undefined ? execution.floor : 0;
    const { executed } = takeDamage(stack.bodies, damage, stack.effective.vitality, floor);
    settle(stack);
    if (executed > 0) execution?.count(stack.unit.id, executed);
    // §D3: the intimidated stand in the line and take their share of what lands on it, so the men who
    // fall come from the whole stack rather than from the shooters first. Held constant, the
    // silenced count ate the firing count as the stack thinned: ten units with six intimidated lost
    // five and had nobody left shooting, when three of the five who fell should have been intimidated.
    if (stack.suppressed > 0) {
      stack.suppressed = Math.min(
        stack.alive,
        Math.round((stack.suppressed * stack.alive) / before),
      );
    }
    lost.set(stack, before === 0 ? 0 : (before - stack.alive) / before);
    if (ledger && stack.officer === undefined && before > stack.alive) {
      const fell = before - stack.alive;
      // The same proportional rule that thins `suppressed` above: the dead come from the whole
      // stack, so the intimidated among them are their share of it.
      const intimidated = suppressedBefore - stack.suppressed;
      if (intimidated > 0) {
        ledger.kills.intimidated[stack.unit.id] =
          (ledger.kills.intimidated[stack.unit.id] ?? 0) + intimidated;
      }
      const hers = ledger.doors.spectacle.get(stack) ?? 0;
      const credited = hers > 0 ? Math.round((fell * hers) / damage) : 0;
      if (credited > 0) {
        ledger.kills.spectacle[stack.unit.id] =
          (ledger.kills.spectacle[stack.unit.id] ?? 0) + credited;
      }
      // The Wonders' share of the fallen, by the same rule: their part of the damage that landed.
      const theirs = ledger.doors.wonders.get(stack) ?? 0;
      const byWonders = theirs > 0 ? Math.round((fell * theirs) / damage) : 0;
      if (byWonders > 0) {
        ledger.kills.wonders[stack.unit.id] =
          (ledger.kills.wonders[stack.unit.id] ?? 0) + byWonders;
      }
    }
  }
  return lost;
}

/**
 * LAST CHANCE and BLOWOUT: what a side's dead did on the way down, this round.
 *
 * Both read the stacks before and after the round's damage, so they are called with a snapshot
 * of `alive` taken before `applyDamage`. Each is one strike per body, drawn or dealt in stack
 * order off the fight's own stream so a fight still replays from its seed. The damage lands on
 * the enemy at once, through the same body walk as a volley, and is not mended: the medics were
 * already counted for the round that killed these people.
 */
export function dyingStrikes(
  side: SideState,
  enemy: SideState,
  aliveBefore: ReadonlyMap<Stack, number>,
  next: () => number,
): void {
  for (const stack of side.stacks) {
    const fell = (aliveBefore.get(stack) ?? stack.alive) - stack.alive;
    if (fell <= 0) continue;
    const door = doorOf(stack);
    if (door.lastChancePercent > 0) {
      let strikes = 0;
      for (let body = 0; body < fell; body += 1) {
        if (next() * 100 < door.lastChancePercent) strikes += 1;
      }
      if (strikes > 0) strikeOnce(stack, enemy, strikes);
    }
    if (door.blowout) for (let body = 0; body < fell; body += 1) blowOut(stack, enemy);
  }
}

/** One body's worth of a round's fire, `strikes` times, on the first enemy stack still fighting. */
function strikeOnce(stack: Stack, enemy: SideState, strikes: number): void {
  const target = enemy.stacks.find((other) => other.alive > 0 && other.brokeAt === null);
  if (!target) return;
  const { perBody } = exchange(
    stack.effective,
    stack.unit.modifiers,
    target.effective,
    target.morale,
    0,
  );
  const damage = perBody * strikes * ROUND_DAMAGE_SCALE;
  takeDamage(target.bodies, damage, target.effective.vitality);
  settle(target);
  stack.dealt += damage;
}

/**
 * BLOWOUT: a dying body deals its offense to the enemy units it can cover, smallest units first,
 * up to its own unit slots and only units it covers whole. Ten slots burst over a line of
 * three-slot Razors cover three of them; a six-slot legend beside them is covered only if the
 * budget still has six left when the walk reaches it.
 */
function blowOut(stack: Stack, enemy: SideState): void {
  // BLOWOUT II bursts over twice its own slots (`blowoutCover`, batch A12).
  let budget = stack.unit.unitSlots * tagFigure(stack.unit, 'blowout', 'blowoutCover');
  const targets = enemy.stacks
    .filter((other) => other.alive > 0 && other.officer === undefined)
    .sort((a, b) => a.unit.unitSlots - b.unit.unitSlots);
  for (const target of targets) {
    const covered = Math.min(target.alive, Math.floor(budget / target.unit.unitSlots));
    if (covered <= 0) continue;
    budget -= covered * target.unit.unitSlots;
    // Each covered body takes the burst; the walk is capped at those bodies so the overkill of
    // the front one does not reach somebody the budget did not cover.
    const atMost = target.bodies.slice(0, covered).reduce((sum, hp) => sum + hp, 0);
    const damage = Math.min(stack.effective.offense * covered, atMost);
    takeDamage(target.bodies, damage, target.effective.vitality);
    settle(target);
    stack.dealt += damage;
    if (budget <= 0) break;
  }
}

/**
 * The morale phase. Returns the stacks that broke this round.
 *
 * Cascade is computed off the *previous* round's breaks rather than this one's, so a collapse
 * spreads over rounds instead of taking a whole side apart in a single pass. That one detail is
 * the difference between a fight that turns and a fight that detonates.
 */
/**
 * How badly `side` is outnumbered by `enemy`, as a ratio of the unit slots still in the fight.
 *
 * Counted off who is still fighting rather than off who is still on the field (2026-09-17). This
 * was `standingUnits` on both halves, which counts the routed: a line felt outnumbered by men who
 * had already run, and felt *less* outnumbered because its own routed stacks were still in the
 * count. It is the same 2026-09-16 rule `allocate` applies, and every other reading the engine
 * takes of a side's strength (`fighting`, `sidePower`, `rangedShare`, `intimidation`) already
 * skipped them. This was the one that did not.
 *
 * Its own function rather than two lines in `moralePhase`, because "how outnumbered am I" is a
 * question worth being able to ask, and a private expression inside a loop is a rule nothing can
 * put a number on.
 */
export function outnumberedBy(side: SideState, enemy: SideState): number {
  /*
   * In unit slots (maintainer, 2026-10-02), as the formation's rule and intimidation already count:
   * by heads, 20 Wardens (40 slots) felt outnumbered 2 to 1 by 40 Razors (40 slots) every round.
   */
  return slotsInTheFight(enemy) / Math.max(1, slotsInTheFight(side));
}

/** Slots still in the fight, unbroken: what `outnumberedBy` and the reach weigh a line in. */
function slotsInTheFight(of: SideState): number {
  return of.stacks.reduce(
    (total, stack) => total + (stack.brokeAt === null ? stack.alive * stack.unit.unitSlots : 0),
    0,
  );
}

/**
 * How much of a side just ran, as a share of the bodies standing on it: the cascade's size.
 *
 * Bodies rather than stacks (2026-09-21). `MoraleShock.alliesBroken` carries the reasoning and
 * the measurement; the short version is that counting stacks charged a line the same panic for
 * losing two men as for losing half of itself, and that made adding a small fragile unit to an
 * army a way to lose fights it had been winning.
 *
 * The broken stacks are still in `side.stacks` and still count towards the denominator: they are
 * bodies on the field running away, which is exactly what the rest of the line can see.
 */
export function brokenShare(side: SideState, broke: readonly Stack[]): number {
  if (broke.length === 0) return 0;
  const standing = side.stacks.reduce((total, stack) => total + stack.alive, 0);
  if (standing <= 0) return 0;
  const ran = broke.reduce((total, stack) => total + stack.alive, 0);
  return Math.min(1, ran / standing);
}

/** What a side's morale test reads off the enemy line: its menace and how outnumbered we are. */
export type MoraleOutlook = Pick<MoraleShock, 'enemyIntimidation' | 'outnumberedRatio'>;

/**
 * Both sides' readings of each other, taken from one moment, before either side's morale test.
 *
 * The morale tests run one side after the other, and each marks the stacks that break. Read inside
 * the second test, the enemy had already lost whatever broke in the first: the defender, tested
 * second, counted fewer attackers and took the attackers' mean intimidation over whoever had not
 * broken, while the attacker's test saw the defender whole. Measured on mirrors over 3,000 seeds
 * (bug pass, 2026-09-29): Juggernauts won 44.8% attacking, Breakers 46.8%, Razors 48.3%, all
 * 50.0% once both tests read the same snapshot. It is the rule the round loop states for fire,
 * applied to nerve.
 */
export function moraleOutlook(side: SideState, enemy: SideState): MoraleOutlook {
  return {
    enemyIntimidation: intimidation(enemy) * intimidationReach(enemy, side),
    outnumberedRatio: outnumberedBy(side, enemy),
  };
}

/** A stack's health when it walked in: every body at its sheet's vitality. */
function startedHealth(stack: Stack): number {
  return stack.started * stack.effective.vitality;
}

function moralePhase(
  side: SideState,
  enemy: SideState,
  outlook: MoraleOutlook,
  round: number,
  cascadeFrom: number,
): Stack[] {
  const shockBase: Omit<MoraleShock, 'casualtyFraction'> = {
    /*
     * Always zero, and the field stays on {@link MoraleShock} for `moraleDelta`'s own tests.
     *
     * The netting moved inside `casualtyFraction` below when the charge became cumulative: what
     * the enemy has lost is already subtracted there, at `WINNING_RELIEF`, over the whole fight
     * rather than over one round. This used to be handed the round's figure as well and then
     * overridden with zero at the one call, which is two ways of saying the same thing with only
     * one of them switched on. The round's own loss maps went with it: `moralePhase` never read
     * them (2026-09-21).
     */
    enemyCasualtyFraction: 0,
    ...outlook,
    // `steady_nerve` cuts exactly this term and nothing else: the line still breaks from its own
    // losses, from being outnumbered and from what is opposite it, and never from the panic beside
    // it. See `SideState.steadyNerve`.
    alliesBroken: side.steadyNerve ? 0 : cascadeFrom,
  };

  /*
   * The casualty term, netted on the whole fight so far rather than on this round.
   *
   * What the enemy has lost is read off its bodies (every stack, broken ones included: a routed
   * body is still alive), and what this stack has lost off its own. The shock is charged on the
   * increase in `own − WINNING_RELIEF × enemy` since the last time it was charged, floored at
   * zero, so a body that falls a round late costs exactly what it would have cost on time. See
   * `Stack.charged`.
   */
  /*
   * Read off health, not bodies (maintainer, 2026-10-05, P2-A). A wounded front body counted for
   * nothing until it died, then the whole shock landed at once, so a long fight between hardy sheets
   * turned on the round one body happened to fall, and adding units to a mixed line could lose
   * fights it used to win. The share of starting health gone moves with every wound.
   */
  const enemyStartedHealth = enemy.stacks.reduce((n, stack) => n + startedHealth(stack), 0);
  const enemyHealth = enemy.stacks.reduce((n, stack) => n + stack.pool, 0);
  const enemyLostSoFar =
    enemyStartedHealth <= 0 ? 0 : Math.max(0, 1 - enemyHealth / enemyStartedHealth);

  /*
   * The Saint's presence (`steadies`, maintainer 2026-10-05): read once for the round, before any
   * stack's morale moves, so the order the stacks are walked in cannot decide who it reaches.
   */
  const steadied = side.stacks.some(
    (stack) => stack.unit.steadies === true && stack.brokeAt === null && stack.alive > 0,
  );
  const broke: Stack[] = [];
  for (const stack of side.stacks) {
    if (stack.brokeAt !== null || stack.alive <= 0) continue;
    const full = startedHealth(stack);
    const ownLostSoFar = full <= 0 ? 0 : Math.max(0, 1 - stack.pool / full);
    const deficit = Math.max(0, ownLostSoFar - WINNING_RELIEF * enemyLostSoFar);
    const casualtyFraction = Math.max(0, deficit - stack.charged);
    stack.charged = Math.max(stack.charged, deficit);
    const held = stack.morale;
    // `enemyCasualtyFraction` is already inside `casualtyFraction`; passed as zero so
    // `moraleDelta` does not net it a second time.
    stack.morale = clamp(
      stack.morale + moraleDelta({ ...shockBase, casualtyFraction }, stack.morale),
      0,
      100,
    );
    // Holds the Line: the round can lift it and never lower it.
    if (holdsTheLine(stack)) stack.morale = Math.max(stack.morale, held);
    // Held at wavering beside the Saint: shaken, never running. The Saint himself is not.
    if (steadied && stack.unit.steadies !== true) {
      stack.morale = Math.max(stack.morale, MORALE_THRESHOLDS.wavering);
    }
    // A held stack's morale never fell in the fight, so it breaks only if it formed up routed.
    if (moraleState(stack.morale) === 'routed') {
      stack.brokeAt = round;
      broke.push(stack);
    }
  }
  return broke;
}

/**
 * A broken stack is run down while it disengages.
 *
 * Each body is caught with `PURSUIT_LOSS` odds on its own seeded draw (maintainer, 2026-09-29).
 * It was the stack's share, rounded, so one body rounded to one and two to two: a legendary, a
 * lone officer's escort and a pair of Juggernauts walked away from every break untouched, while
 * three lost a third of themselves. The draws come off the fight's own stream, so a fight still
 * replays from its seed; they are taken in stack order, one per body.
 *
 * The health pool is scaled by the share of units that got clear, **not** rebuilt from the
 * survivors at full vitality. Rebuilding it was a real bug: a stack at 40% health that routed came
 * out of the pursuit at full health of a smaller number, which made losing your nerve the most
 * reliable way to survive a fight.
 */
export function pursue(broke: readonly Stack[], next: () => number): void {
  for (const stack of broke) {
    const before = stack.alive;
    if (before <= 0) continue;
    let caught = 0;
    for (let body = 0; body < before; body += 1) if (next() < PURSUIT_LOSS) caught += 1;
    const after = before - caught;
    stack.bodies = bodiesFromPool(after, stack.pool * (after / before), stack.effective.vitality);
    settle(stack);
    // The run-down takes the intimidated with the rest, the same way `applyDamage` does.
    if (stack.suppressed > 0) {
      stack.suppressed = Math.min(after, Math.round((stack.suppressed * after) / before));
    }
  }
}

export interface RoundRecord {
  round: number;
  attackerLost: number;
  defenderLost: number;
  attackerBroke: string[];
  defenderBroke: string[];
  /** UNDEAD rises this round, both sides, as `{ name, vitality }` (2026-10-19). Absent with none. */
  rose?: { name: string; vitality: number }[];
}

export interface Simulation {
  attacker: SideState;
  defender: SideState;
  rounds: RoundRecord[];
  winner: 'attacker' | 'defender';
  /**
   * True when the round cap decided it with both lines still fighting, which is `settledBy` of
   * `cap`. Stacks may have broken on either side; what did not happen is a whole side breaking.
   */
  decidedOnPower: boolean;
  /**
   * How the fight ended: somebody was left standing, the round cap ran out, or both sides fell.
   *
   * The third was invisible before (2026-09-17). `decidedOnPower` is false for it, correctly, since
   * the line it drives says both lines were still in it, and both had gone; so a fight where everyone
   * went down and the winner was picked on residual power was reported as an ordinary win.
   */
  settledBy: 'standing' | 'cap' | 'collapse';
  /** What the attacker's opening strike was worth, as a share of a round. 0 when there was none. */
  openingStrike: number;
  /**
   * The attacker's units that changed sides under Directive Xero, by unit id (`changeOfHeart`).
   * Empty in every fight he is not over. They fought on the defender's side from the first round
   * and whatever is left of them is in the defender's stacks, not the attacker's.
   */
  turned: Army;
  /** Units the Executioner finished after an exchange ({@link execute}). Zero without him. */
  executed: number;
  /**
   * The same bodies, by unit id, so the settle can tell them apart from the rest of the dead.
   *
   * His card says they were finished where they stood, and an Infirmary that hands them back
   * makes that false: `recoverCasualties` works off the winner's losses, an attacker who wins
   * carries every executed body inside those losses, and 129 of 447 winner losses across 400
   * winning attacks on the Blacksite were his (measured 2026-09-21). Sums to {@link executed}.
   */
  executedForce: Army;
  /** The day's luck each side drew, −5.0 … +5.0. */
  luck: { attacker: number; defender: number };
  /**
   * §D3: units on each side too intimidated to fire, settled before the first shot. See {@link intimidate}.
   *
   * Reported rather than kept private, because a mechanic the player cannot see reads as a bug: a
   * line that did a third of the damage it should have, with every unit still standing and no
   * casualties to explain it, is indistinguishable from a broken engine. The report is what turns
   * it into a thing that happened.
   */
  intimidated: { attacker: number; defender: number };
  /**
   * The bodies each side lost that the infamy rules price differently (Arca): those that
   * were too intimidated to fire when they fell (the Fight Pit pays them over) and those credited
   * to a SPECTACLE shooter (paid twice). By the unit id of the dead, on the side that lost them.
   */
  kills: { attacker: KillLedger; defender: KillLedger };
  /**
   * The Geppetto's robots on each side: how many he made and how many were destroyed. They are
   * not on the stacks above, which hold only what was mustered (`stripAdHocArmy`). Optional so a
   * simulation written by hand in a test or a fixture needs none.
   */
  adHocArmy?: { attacker: AdHocArmyTally; defender: AdHocArmyTally };
  battlefield: Battlefield;
}

export interface SimulateInput {
  seed: string;
  battlefield?: Battlefield;
  attacker: SideSetup;
  defender: SideSetup;
}

/**
 * Runs the fight.
 *
 * The loop is deliberately flat and readable: fire, apply, morale, pursue, check. Every rule that
 * could have been an `if` in here lives in one of the modules beside this one instead, so this
 * function stays something a person can hold in their head while balancing.
 */
export function simulate(input: SimulateInput): Simulation {
  const next = mulberry32(seedFrom(input.seed));
  // SCARECROW (2026-10-19): the Twins' Eerie goes on the ground here, once, before any line forms,
  // so every reader of the fight (the engine, the forecast, the report) has the same ground.
  const battlefield = withScarecrow(input.battlefield ?? bareBattlefield(), [
    { army: input.attacker.army, rules: input.attacker.territory ?? bareLineRules() },
    { army: input.defender.army, rules: input.defender.territory ?? bareLineRules() },
  ]);

  /*
   * How big each side is, in **unit slots**, off the line that actually forms.
   *
   * Two rules, and they were added a year apart. The line that forms is the older one: `buildStacks`
   * skips an id it cannot resolve and leaves the porters out, so counting the raw record could tell
   * a side it was outnumbered by units that never reached the field. Forty Scavengers behind twenty
   * Razors were handing every Warden and Juggernaut sent against them a last stand it had not
   * earned.
   *
   * Slots rather than heads is the newer one (maintainer, 2026-09-25). This counted heads, and two
   * comments elsewhere in the codebase asserted it did not: `line.ts` and `resolve.ts` both say
   * "`simulate` has counted its own sides this way since the day the rule was written", meaning the
   * slots `fightingSlots` returns. They were half right, because the *predicate* was shared and the
   * *unit* was not, and the half that was wrong ran the other way from the bug it was written
   * against. Measured before the change: eight Juggernauts (48 slots) against sixteen Razors
   * (16 slots) collected the outnumbered bonus, so a side with three times the enemy's weight was
   * paid for being outnumbered while the feats board simultaneously recorded it as the larger
   * force.
   *
   * A Juggernaut is not one body, and unit slots are what the game prices a force in everywhere a
   * player can see one: the beds a district finds, the deployment screen, `supply_deployed`. Off
   * `fightingSlots`, which is the same function the feats board asks, so the engine and the board
   * can no longer disagree about which side was outnumbered.
   */
  const rulesFor = (setup: SideSetup): LineRules => setup.territory ?? bareLineRules();
  const attackerCount = fightingSlots(input.attacker.army, rulesFor(input.attacker));
  const defenderCount = fightingSlots(input.defender.army, rulesFor(input.defender));

  /*
   * The Wall Breaker (`UnitSpec.wall_breaker`, maintainer 2026-09-26): with one in the attacking
   * line the defender's gates add nothing to this fight. Taken off the defender's territory here,
   * once, because it is a fact about the force that came and not about any one defending unit.
   */
  const defenderSetup: SideSetup =
    input.defender.territory && breaksWalls(input.attacker.army, rulesFor(input.attacker))
      ? { ...input.defender, territory: { ...input.defender.territory, gatePercent: 0 } }
      : input.defender;

  const build = (
    setup: SideSetup,
    against: SideSetup,
    otherCount: number,
    ownCount: number,
    ground: Battlefield,
  ): SideState => ({
    name: setup.name,
    defending: setup.defending,
    swing: 1 + (next() * 2 - 1) * BATTLE_LUCK,
    // Filled in below: every force is registered before any luck is drawn.
    luck: 0,
    cohesionPercent: setup.cohesionPercent ?? 0,
    steadyNerve: setup.territory?.steadyNerve ?? false,
    slowed: setup.slowed?.speedCut ?? 0,
    deathHealPercent: setup.territory?.deathHealPercent ?? 0,
    stacks: buildStacks(
      setup.army,
      ground,
      setup.defending,
      outnumberedWeight(otherCount, ownCount),
      setup.territory ?? noTerritoryEffects(),
      setup.upgrades ?? {},
      setup.officer,
      setup.flat ?? {},
      against,
      setup.allies ?? [],
      otherCount,
    ),
  });

  /*
   * §A5: the racket is **not** folded in here (`UnitSpec.loud`).
   *
   * It was, for one revision, as a label on the copy of the battlefield each side was built
   * against. That is wrong in three ways the maintainer named on 2026-09-19: it reached a stack
   * that never traded a shot with an Anodic, it went on reaching it after every Anodic was dead,
   * and being baked into `effective` at build time it could not vary as the fight moved. It is a
   * per-round effect on whoever is actually fighting them now: see `noiseOnEnemy`.
   */
  const attacker = build(input.attacker, defenderSetup, defenderCount, attackerCount, battlefield);
  const defender = build(defenderSetup, input.attacker, attackerCount, defenderCount, battlefield);

  // Both forces are on the field; now the day decides. Drawn here rather than inside `build` so
  // that neither side's luck can depend on how the other side's roster happened to be shaped.
  attacker.luck = drawLuck(next);
  defender.luck = drawLuck(next);
  const rounds: RoundRecord[] = [];
  // UNDEAD rises already written to a round's record (`risenSince`).
  const risenSeen = new Map<Stack, number>();

  /*
   * The Combine's leader, on the sheets (`SideSetup.presence`, `city/combine.ts`).
   *
   * Applied after both forces are built and before anything reads them: the Syndic's points and
   * Directive Xero's morale both have to be in `effective` before §D3 measures nerve. It reaches
   * the defence and nothing else, twice over: the Combine never attacks, so `SkirmishInput` only
   * carries a presence for the defence, and no power of the three touches the other side's sheet.
   */
  const presence = input.defender.presence;
  applyPresence(defender, presence);
  /*
   * §E: the jam on what the cards add to the figures read once (`jamAtFormation`), before §D3 and
   * the ambush read them. Both sides' jams are measured before either is laid, for the reason the
   * round loop gives.
   */
  const formationJamOnDefender = jamPercent(attacker);
  const formationJamOnAttacker = jamPercent(defender);
  jamAtFormation(defender, formationJamOnDefender);
  jamAtFormation(attacker, formationJamOnAttacker);
  // The Combine's two ledgers. Filled in by `changeOfHeart` and by `takeDamage` under his line.
  const turnedUnits: Army = {};
  const executedForce: Army = {};
  let executedUnits = 0;
  /** One place both of the Executioner's ledgers are written, so they cannot drift apart. */
  const finish = (unitId: string, bodies: number): void => {
    executedForce[unitId] = (executedForce[unitId] ?? 0) + bodies;
    executedUnits += bodies;
  };
  // His line, for every application of damage to the attacker and to nothing else: the Combine
  // never attacks, so there is no other side for him to stand against.
  const execution: Execution | undefined =
    presence?.kind === 'executioner' ? { floor: presence.threshold, count: finish } : undefined;
  // Arca's two ledgers of the dead, one per side, and the round's door effects on each.
  const kills: { attacker: KillLedger; defender: KillLedger } = {
    attacker: { intimidated: {}, spectacle: {}, wonders: {} },
    defender: { intimidated: {}, spectacle: {}, wonders: {} },
  };
  let doorsOnDefender = freshRoundDoors();
  let doorsOnAttacker = freshRoundDoors();
  const aliveNow = (side: SideState): Map<Stack, number> =>
    new Map(side.stacks.map((stack) => [stack, stack.alive]));

  /*
   * §D3: who is too intimidated to fight, settled before anything is fired.
   *
   * Both budgets are computed before either is spent, so the two sides are measured against each
   * other's *opening* rosters. Doing it in sequence would let the first side's silencing shrink the
   * second side's menace, and the answer would then depend on which of them we happened to look at
   * first, which is not a property a battle should have.
   */
  const onAttacker = menace(defender);
  const onDefender = menace(attacker);
  /*
   * Directive Xero (`changeOfHeart`): §D3 with the sign turned round.
   *
   * His side is not intimidated at all: its sheets are at the morale ceiling (`applyPresence`), and the
   * budget is not spent against it even so, because "immune" has to mean immune and not merely
   * expensive. The attackers §D3 *would* have silenced are not silenced either. They cross the
   * line. Both are decided from the same opening rosters as the ordinary case, so the order the
   * two sides are looked at in still cannot change the answer.
   */
  const zero = presence?.kind === 'directive_xero' ? presence : undefined;
  /*
   * Under Directive Xero the attacker's intimidated count is **zero**, not the number who crossed.
   *
   * They are the same men either way, and the report draws both figures: a "Too intimidated to fire"
   * row off `intimidated` and a "changed sides" line off `turned`. Counting the crossing under
   * `intimidated` as well told a player that thirty of their twenty units were affected, and the first
   * of those rows was the false one: nobody put their head down, they picked up their weapons and
   * walked. `changeOfHeart` still returns the count, which is what `turnedUnits` carries out.
   */
  if (zero) changeOfHeart(attacker, defender, onAttacker, zero.morale, turnedUnits);
  const attackerIntimidated = zero ? 0 : intimidate(attacker, onAttacker);
  const defenderIntimidated = zero ? 0 : intimidate(defender, onDefender);

  /*
   * The wire's morale half, as the lines meet (`SideSetup.slowed`).
   *
   * After §D3 on purpose: who is too intimidated to advance was settled on the sheets the two
   * sides formed up with, and the wire is something that happens on the way across. Taken off the
   * fight's running morale rather than the sheet, and handed back with the speed once the attack
   * is out of it (`clearTheWire`), so it shakes the opening rounds and not the whole fight. Kept
   * per stack, because a stack already near the floor loses less than the full cut.
   */
  const wire = input.attacker.slowed;
  const wireTook = new Map<Stack, number>();
  if (wire) {
    for (const stack of attacker.stacks) {
      // Holds the Line: the wire takes nothing off a held stack's morale either.
      const took = holdsTheLine(stack) ? 0 : Math.min(stack.morale, wire.moraleCut);
      stack.morale -= took;
      wireTook.set(stack, took);
    }
  }

  // Who stood before anything was fired, for the Transit Clinic's count of the opening's dead.
  const formedAttacker = aliveNow(attacker);
  const formedDefender = aliveNow(defender);

  // The opening strike, before either side is in position. Only the attacker can take one: an
  // ambush is something you set, and the side standing on the ground it already holds is not
  // setting it. This is also the only location `stealth` matters once a fight has started.
  const ambush = ambushShare(attacker, defender);
  // Carried into the first round's morale rather than discarded. The opening hit was applied to
  // health and then dropped on the floor: units fell and nothing was shaken by it, so an ambush
  // was worth strictly less than the damage it dealt.
  const ambushed =
    ambush > 0
      ? applyDamage(
          defender,
          // Everyone who hid fires, and how much of the force that is has already been paid for
          // in `ambushShare`. No `only` filter: the one that was here read
          // `marked || STEALTH_UNTAGGED_SHARE > 0`, which is a constant `true` at any share above
          // zero, so it selected the whole force while reading as though it selected a part of it.
          fireRound(attacker, defender, 1, ambush, battlefield.frontage),
        )
      : new Map<Stack, number>();

  /*
   * The Opening Hit (`UnitSpec.strikes_first`), after the ambush and before the exchange.
   *
   * Both sides' volleys are *computed* before either is applied, for the reason the round loop
   * gives: fire from a shared snapshot, or whichever side is written first shoots at units that
   * are already down. Taken after the ambush on purpose, so a force that is walked into is already
   * short of people when it gets its own shot away, which is the one thing that makes bringing an
   * ambush worth more than bringing this.
   */
  // RADIOACTIVE's ledgers: who hit whom hardest in a volley, and what each side is burning with.
  const falloutOnAttacker: Fallout[] = [];
  const falloutOnDefender: Fallout[] = [];
  let killersOnDefender: Killers = new Map();
  let killersOnAttacker: Killers = new Map();
  const openingOnDefender = opensFire(attacker)
    ? fireRound(
        attacker,
        defender,
        1,
        FIRST_STRIKE_SHARE,
        battlefield.frontage,
        (stack) => stack.unit.strikes_first === true,
        undefined,
        undefined,
        doorsOnDefender,
        killersOnDefender,
      )
    : new Map<Stack, number>();
  const openingOnAttacker = opensFire(defender)
    ? fireRound(
        defender,
        attacker,
        1,
        FIRST_STRIKE_SHARE,
        battlefield.frontage,
        (stack) => stack.unit.strikes_first === true,
        undefined,
        undefined,
        undefined,
        killersOnAttacker,
      )
    : new Map<Stack, number>();
  const openedDefender = applyDamage(defender, openingOnDefender, undefined, {
    kills: kills.defender,
    doors: doorsOnDefender,
  });
  // The Executioner's line runs through the opening hit like any other damage: see `takeDamage`.
  const openedAttacker = applyDamage(attacker, openingOnAttacker, execution, {
    kills: kills.attacker,
    doors: doorsOnAttacker,
  });
  // PAPERCUT off the opening hit, and the rounds below: her attacks strip for the rest of it.
  stripArmor(defender, doorsOnDefender.papercut);
  transitClinic(attacker, formedAttacker);
  transitClinic(defender, formedDefender);
  radioactiveDeaths(defender, formedDefender, killersOnDefender, falloutOnAttacker);
  radioactiveDeaths(attacker, formedAttacker, killersOnAttacker, falloutOnDefender);

  let attackerCascade = 0;
  let defenderCascade = 0;
  let round = 0;

  while (round < MAX_ROUNDS && fighting(attacker) > 0 && fighting(defender) > 0) {
    round += 1;
    // AD HOC ARMY: the first robots formed up with the line; every round after, more of them.
    if (round > 1) {
      makeAdHocArmy(attacker, input.attacker.territory?.adHocArmyLevel ?? 0);
      makeAdHocArmy(defender, defenderSetup.territory?.adHocArmyLevel ?? 0);
    }

    const attackerConcentration = concentrationFor(attacker, defender, battlefield.frontage);
    const defenderConcentration = concentrationFor(defender, attacker, battlefield.frontage);
    const attackerSwing = attacker.swing * (1 + (next() * 2 - 1) * ROUND_LUCK);
    const defenderSwing = defender.swing * (1 + (next() * 2 - 1) * ROUND_LUCK);

    // Both sides fire from the same snapshot, then both take it. Sequential rounds hand the side
    // that happens to go first a free volley against a stack that is already dead.
    //
    // Each side's own medics take their share off what is landing on them, before it lands: see
    // `mend`. Wrapped here rather than inside `fireRound` because it is the *receiving* side's
    // sheet that decides it, and `fireRound` only knows who is shooting.
    /*
     * §E: the jam, taken once, before either side fires (`UnitSpec.jammer`).
     *
     * Here rather than inside `fireRound` because both calls below read the same moment: a
     * Netrunner that dies to the attacker's volley was still jamming when the defender's went
     * out. Read fresh each round off the stacks still standing, so killing them turns it off on
     * the next one, which is the whole of the counterplay.
     */
    const jamOnDefender = jamPercent(attacker);
    const jamOnAttacker = jamPercent(defender);
    // ...and what each side's jammers are doing to the other's Wonders, from the same snapshot.
    const wondersOnDefender = wonderJam(attacker, defender);
    const wondersOnAttacker = wonderJam(defender, attacker);

    /*
     * §A5: this round's field effects, taken from the same snapshot as the jam.
     *
     * `noiseOnDefender` is what the attacker's loud units are doing to the defenders they are
     * fighting, so it comes off the *defenders'* damage when they fire, which is why it is
     * passed to the second call below and not the first.
     */
    const noiseOnDefender = noiseOnEnemy(attacker, defender);
    const noiseOnAttacker = noiseOnEnemy(defender, attacker);
    doorsOnDefender = freshRoundDoors();
    doorsOnAttacker = freshRoundDoors();
    killersOnDefender = new Map();
    killersOnAttacker = new Map();
    const attackerAlive = aliveNow(attacker);
    const defenderAlive = aliveNow(defender);

    const ontoDefender = mend(
      defender,
      fireRound(
        attacker,
        defender,
        attackerConcentration,
        attackerSwing,
        battlefield.frontage,
        undefined,
        {
          onShooter: jamOnAttacker,
          onTarget: jamOnDefender,
          wondersOnShooter: wondersOnAttacker,
          wondersOnTarget: wondersOnDefender,
        },
        noiseOnAttacker,
        doorsOnDefender,
        killersOnDefender,
      ),
    );
    const ontoAttacker = mend(
      attacker,
      fireRound(
        defender,
        attacker,
        defenderConcentration,
        defenderSwing,
        battlefield.frontage,
        undefined,
        {
          onShooter: jamOnDefender,
          onTarget: jamOnAttacker,
          wondersOnShooter: wondersOnDefender,
          wondersOnTarget: wondersOnAttacker,
        },
        noiseOnDefender,
        doorsOnAttacker,
        killersOnAttacker,
      ),
    );
    // RADIOACTIVE's earlier dead, on top of the volley and past the medics (`burnFallout`).
    burnFallout(falloutOnDefender, ontoDefender);
    burnFallout(falloutOnAttacker, ontoAttacker);
    // Round one carries whatever happened before it: the ambush and either side's opening hit.
    // `mergeLosses` composes fractions of different starting numbers, so chaining is exact.
    const defenderLost = mergeLosses(
      mergeLosses(
        applyDamage(defender, ontoDefender, undefined, {
          kills: kills.defender,
          doors: doorsOnDefender,
        }),
        round === 1 ? ambushed : undefined,
      ),
      round === 1 ? openedDefender : undefined,
    );
    const attackerLost = mergeLosses(
      applyDamage(attacker, ontoAttacker, execution, {
        kills: kills.attacker,
        doors: doorsOnAttacker,
      }),
      round === 1 ? openedAttacker : undefined,
    );
    /*
     * The doors' rules on what just happened (`battle/doors.ts`): PAPERCUT strips the plate the
     * next round reads, and the dead strike back. Both sides' dying strikes are taken off the
     * round's snapshot, so a body killed by a Condemned's last swing is not itself a Condemned
     * getting one, and the attacker's strikes landing first cannot change whether the defender's
     * fell. Not fed back into the loss figures: morale was charged for the volley that killed them.
     */
    stripArmor(defender, doorsOnDefender.papercut);
    stripArmor(attacker, doorsOnAttacker.papercut);
    dyingStrikes(attacker, defender, attackerAlive, next);
    dyingStrikes(defender, attacker, defenderAlive, next);
    // The Transit Clinic on this round's dead, after the dying strikes have landed too.
    transitClinic(attacker, attackerAlive);
    transitClinic(defender, defenderAlive);
    // RADIOACTIVE: this round's dead start burning their killers from the next round on.
    radioactiveDeaths(defender, defenderAlive, killersOnDefender, falloutOnAttacker);
    radioactiveDeaths(attacker, attackerAlive, killersOnAttacker, falloutOnDefender);

    // Both tests read the enemy as it stood before either broke: see `moraleOutlook`.
    const attackerOutlook = moraleOutlook(attacker, defender);
    const defenderOutlook = moraleOutlook(defender, attacker);
    const brokeAttacker = moralePhase(attacker, defender, attackerOutlook, round, attackerCascade);
    const brokeDefender = moralePhase(defender, attacker, defenderOutlook, round, defenderCascade);
    pursue(brokeAttacker, next);
    pursue(brokeDefender, next);
    attackerCascade = brokenShare(attacker, brokeAttacker);
    defenderCascade = brokenShare(defender, brokeDefender);
    if (wire && round === wire.rounds) clearTheWire(attacker, wireTook);

    rounds.push({
      round,
      // A share of the side, not a sum of per-stack fractions. Added up, three stacks each losing
      // half of themselves reported 1.5, which is not a figure a field called `attackerLost` can
      // hold: `integration.test.ts` asserts it stays inside 0..1 and passed only because its own
      // case is single-stack. `meanLoss` weighs each stack by what it marched with, so this is
      // the same number `winnerLosses` is a count of (2026-09-21).
      attackerLost: meanLoss(attackerLost),
      defenderLost: meanLoss(defenderLost),
      attackerBroke: brokeAttacker.map((stack) => stack.unit.name),
      defenderBroke: brokeDefender.map((stack) => stack.unit.name),
      ...risenSince(risenSeen, [...attacker.stacks, ...defender.stacks]),
    });
  }

  const attackerStanding = fighting(attacker);
  const defenderStanding = fighting(defender);
  // Three endings, and the third is the one the first draft got wrong. One side still fighting
  // takes the ground. *Neither* side still fighting is a mutual collapse, and it has to be settled
  // on who is left standing: handing it to the defender by default made a mirror unwinnable.
  /*
   * How the fight was settled, when it was not settled by somebody still standing.
   *
   * `cap` is the round limit running out with both lines intact. `collapse` is both sides going
   * down together, which is also decided on residual power and used to be reported as nothing at
   * all: a mutual wipeout read as a clean win, with no line explaining how the winner was picked.
   */
  const settledBy: 'standing' | 'cap' | 'collapse' =
    attackerStanding > 0 && defenderStanding > 0
      ? 'cap'
      : attackerStanding === 0 && defenderStanding === 0
        ? 'collapse'
        : 'standing';
  const decidedOnPower = settledBy === 'cap';
  const winner =
    attackerStanding > 0 && defenderStanding === 0
      ? 'attacker'
      : defenderStanding > 0 && attackerStanding === 0
        ? 'defender'
        : residualPower(attacker) > residualPower(defender)
          ? 'attacker'
          : 'defender';

  // The robots leave with the fight: see `stripAdHocArmy`.
  const attackerRobots = stripAdHocArmy(attacker, kills.attacker, executedForce);
  const defenderRobots = stripAdHocArmy(defender, kills.defender, {});
  executedUnits -= attackerRobots.executed;

  return {
    attacker,
    defender,
    rounds,
    winner,
    decidedOnPower,
    settledBy,
    battlefield,
    openingStrike: ambush,
    turned: turnedUnits,
    executed: executedUnits,
    executedForce,
    adHocArmy: {
      attacker: { made: attackerRobots.made, lost: attackerRobots.lost },
      defender: { made: defenderRobots.made, lost: defenderRobots.lost },
    },
    luck: { attacker: attacker.luck, defender: defender.luck },
    intimidated: { attacker: attackerIntimidated, defender: defenderIntimidated },
    kills,
  };
}

/**
 * How much of an opening strike a side gets, as a share of one round's fire.
 *
 * Two things have to be true for it to be worth anything: some of the force has to be built to set
 * an ambush, and it has to be able to hide from the people it is ambushing. Neither alone is enough,
 * which is why this is a product: Ghosts on open ground against a Cartographer get very little, and
 * Ghosts in a sewer against Sparks get most of it.
 *
 * Returns 0 when nothing on the side carries the sheet, so the common case costs nothing and adds
 * no draw to the stream.
 */
export function ambushShare(side: SideState, enemy: SideState): number {
  let bodies = 0;
  let hidden = 0;
  let stealth = 0;
  // PERCEPTION on the other side halves the stealth this side hides with (`perceptionShare`).
  const seen = perceptionShare(enemy);
  for (const stack of side.stacks) {
    if (stack.brokeAt !== null || stack.alive <= 0) continue;
    bodies += stack.alive;
    const weight = stack.unit.modifiers.includes('ambush') ? 1 : STEALTH_UNTAGGED_SHARE;
    if (weight <= 0) continue;
    hidden += stack.alive * weight;
    stealth += stack.alive * weight * stack.effective.stealth * seen;
  }
  if (hidden <= 0 || bodies <= 0) return 0;

  /*
   * How big a share of the force can hide is **not** a term here (2026-09-17 consistency pass).
   *
   * It used to be, as `min(1, hidden / engagedUnits(side, frontage))`, and it was counted twice:
   * the volley is fired through `fireRound`'s `only` filter, which already restricts it to the
   * stacks carrying the sheet, so six Ghosts in a force of thirty were scaled to a fifth and then
   * fired a fifth of a round. Measured at the numbers then: `AMBUSH_ROUND_SHARE` was 0.6 and the
   * mechanic delivered 0.09, so a maxed stealth bonus moved the outcome of none of 150 seeded
   * fights and the whole opening strike was worth two points of damage out of six hundred.
   *
   * `FIRST_STRIKE_SHARE`, the sibling mechanic on the same `fireRound(..., only)` call, passes its
   * constant bare for exactly this reason, and its own doc says an ambush is meant to be worth
   * *more* than it. This is that, now.
   */
  const spotted = watchfulness(enemy);
  const edge = clamp(stealth / hidden - spotted, 0, 100) / 100;
  /*
   * ...and how much of the force is actually hidden, which is the term the note above says is not
   * here and, until 2026-09-21, genuinely was not (MOU bugpass).
   *
   * The note's reasoning was that `fireRound`'s `only` filter already restricts the volley to the
   * stacks carrying the sheet, so scaling by the hidden share would count it twice. That stopped
   * being true the day an unmarked stack started hiding at {@link STEALTH_UNTAGGED_SHARE}: the
   * predicate became `marked || 0.35 > 0`, a constant `true`, so the filter selects the whole
   * force and there is nothing to double-count. The visible consequence was that the `ambush`
   * mark bought **nothing**: `stealth / hidden` is a weighted mean, so for a force whose stacks
   * are all marked the same way the weight cancels exactly, and Scrapers (marked, stealth 40) got
   * `(40 - 10) / 100` against Razors' (unmarked, stealth 30) `(30 - 10) / 100`, which is the bare
   * difference in the rating and not a penny for the sheet.
   *
   * With the share here the weight bites once, in the place the note's own sentence puts it:
   * everyone who hid fires, the marked at full weight and the rest at a third. A line built to
   * set an ambush opens at nearly three times what a line that merely happens to be quiet does.
   */
  return softCap(AMBUSH_ROUND_SHARE * edge * (hidden / bodies), AMBUSH_KNEE, AMBUSH_CEILING);
}

/** What PERCEPTION leaves of an enemy unit's stealth in a fight (maintainer, 2026-10-09). */
export const PERCEPTION_STEALTH_SHARE = TAG_FIGURES.perceptionShare[0];

/**
 * Whether a unit with PERCEPTION is alive on this side (the Cartographer from a level-5 Old Dome).
 * Read where the enemy's stealth is spent in a fight: the ambush here and the getaway in
 * `rout.ts`. Spying is not a fight and does not read it.
 */
export function perceives(side: SideState): boolean {
  return side.stacks.some((stack) => stack.unit.perception === true && stack.alive > 0);
}

/**
 * What PERCEPTION on `side` leaves of the other side's stealth: a half, a quarter at PERCEPTION II
 * (`units/tag-levels.ts`), the deepest of its living holders; whole with none alive.
 */
export function perceptionShare(side: SideState): number {
  return side.stacks
    .filter((stack) => stack.unit.perception === true && stack.alive > 0)
    .reduce(
      (share, stack) => Math.min(share, tagFigure(stack.unit, 'perception', 'perceptionShare')),
      1,
    );
}

/** How hard a side is to sneak up on: its own stealth is what it knows to look for. */
function watchfulness(side: SideState): number {
  let weighted = 0;
  let total = 0;
  for (const stack of side.stacks) {
    if (stack.alive <= 0) continue;
    weighted += stack.alive * stack.effective.stealth;
    total += stack.alive;
  }
  return total === 0 ? 0 : weighted / total;
}

/**
 * Two rounds' worth of losses on one stack, combined the way the survivors experienced them.
 *
 * Fractions of *different* starting numbers, so they do not add: losing a fifth and then a fifth of
 * what is left is 36% gone, not 40%. Only used to fold the opening strike into round one.
 */
export function mergeLosses(
  round: Map<Stack, number>,
  earlier: Map<Stack, number> | undefined,
): Map<Stack, number> {
  if (earlier === undefined) return round;
  const merged = new Map(round);
  for (const [stack, before] of earlier) {
    const after = merged.get(stack) ?? 0;
    merged.set(stack, 1 - (1 - before) * (1 - after));
  }
  return merged;
}

/**
 * The share of a side's bodies lost this round, weighted by what each stack marched with.
 *
 * The round log's figure, and nothing else reads it: the morale phase nets its own losses over
 * the whole fight off `Stack.charged` rather than round by round. It briefly fed morale as well,
 * as an unweighted mean, where one Sniper dying beside twenty Razors that lost one read as "the
 * enemy lost 52%" and handed the other side `WINNING_RELIEF` for a victory it had not had. The
 * weighting is kept because the log is a report a reader divides by nothing: a stack's weight is
 * what it started with rather than what it has now, so a stack ground down does not stop counting
 * as it shrinks.
 */
function meanLoss(lost: Map<Stack, number>): number {
  let bodies = 0;
  let fallen = 0;
  for (const [stack, fraction] of lost) {
    bodies += stack.started;
    fallen += fraction * stack.started;
  }
  return bodies === 0 ? 0 : fallen / bodies;
}

/**
 * Power counting broken stacks too, at {@link BROKEN_WEIGHT}.
 *
 * Only used to settle a fight nobody won outright. A stack that has broken is not fighting, but it
 * is still a hundred people standing on the ground, and "who has more left" is the only honest way
 * to call a mutual collapse.
 */
export const BROKEN_WEIGHT = 0.25;

export function residualPower(side: SideState): number {
  let offense = 0;
  let durability = 0;
  for (const stack of side.stacks) {
    const weight = stack.brokeAt === null ? 1 : BROKEN_WEIGHT;
    offense += stack.alive * stack.effective.offense * weight;
    durability += stack.pool * weight;
  }
  return Math.sqrt(Math.max(0, offense) * Math.max(0, durability));
}

/**
 * The numbers advantage, weighted by how much of the side can bring it to bear.
 *
 * This doc had come adrift and was sitting above `mergeLosses`, which is a paragraph about
 * something else entirely and already had one of its own; the function it describes had none.
 *
 * A shield wall gets nothing for being twice as many, because {@link rangedShare} is what buys the
 * exponent and a melee line has none of it. A firing line gets a *fraction* of Lanchester's square
 * law rather than most of it, which is what this used to claim: the square law says the per-unit
 * multiplier scales as n, so a force at two-to-one would fire at twice the rate, and
 * {@link CONCENTRATION_EDGE} at 0.28 gives it 2^0.28, which is 1.21. About a fifth of the way.
 *
 * That is deliberate and the clamp is the reason. Under the real square law a small edge compounds
 * into annihilation, and this engine already has a morale cascade doing that job; stacking an
 * undamped concentration term on top of it would let a large enough force simply delete a small one
 * before it acts.
 */
export function concentrationFor(side: SideState, enemy: SideState, frontage: number): number {
  const own = engagedUnits(side, frontage);
  const other = engagedUnits(enemy, frontage);
  if (own <= 0 || other <= 0) return 1;
  const edge = CONCENTRATION_EDGE * rangedShare(side);
  return clamp((own / other) ** edge, 1 / MAX_CONCENTRATION, MAX_CONCENTRATION);
}

export type { MoraleState };
