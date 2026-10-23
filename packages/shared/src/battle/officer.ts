import { z } from 'zod';
import { MAX_ATTRIBUTE, type AttributeName, type Attributes } from '../attributes.js';
import { NO_SHEET_BONUS, type OfficerSheetBonus } from '../crew/leading.js';
import type { OfficerRole } from '../roles.js';
import type { UnitSpec, UnitStats } from '../units/index.js';

/**
 * An officer on the field (GDD §D, buildings-and-combat patch).
 *
 * Officers were a crew sheet and a book of perks: nineteen people whose thirty-five ratings were
 * cashed as district-wide percentages and never as a unit standing anywhere. This is the other
 * half. One officer may lead a battle or a mission, and when they do their own sheet is folded
 * into eleven combat numbers and they fight in the line like anything else in the roster.
 *
 * ## The mapping is a table, not a formula
 *
 * {@link OFFICER_STAT_FORMULAS} is the design surface: a weighted sum of named attributes per
 * battle stat, transcribed from the maintainer's table. Two properties are load-bearing and both are
 * pinned by `officer.test.ts`:
 *
 * - **Every capped stat reaches its cap.** The weights of each 0..100 stat sum to exactly 1.0, so
 *   an officer with a full sheet reads 100 in it. A stat whose weights summed to 0.85 would be a
 *   ceiling nobody could touch, which is a different (and worse) game than the one the table
 *   describes.
 * - **Armour and Range are the deliberate exceptions.** Their formulas would reach 100 and are
 *   held at {@link OFFICER_ARMOR_CAP} and {@link OFFICER_RANGE_CAP}. An officer is a person, not a
 *   Juggernaut, and they are not carrying a crew-served weapon.
 *
 * ## And the result is a unit
 *
 * {@link officerUnit} builds a one-unit `UnitSpec` so the engine needs no second code path: the
 * officer is allocated fire, takes damage, breaks or holds, and is read by the same matchup table
 * as everybody else. Two rules make them not-quite-a-unit and both live in `engine.ts`: they are
 * half as likely to be shot at while anybody else is standing (§D3), and they are excluded from
 * every casualty ledger because they never die (§D4).
 */

/** Points of armour an officer can reach, whatever their Toughness. A person, not a wall. */
export const OFFICER_ARMOR_CAP = 30;

/** ...and points of range. An officer carries a sidearm, not a crew-served weapon. */
export const OFFICER_RANGE_CAP = 20;

/** How a fractional result is turned into the integer `UnitStatsSchema` demands. */
export type OfficerRounding = 'ceil' | 'round';

export interface OfficerStatFormula {
  /** Attribute weights. The sum times {@link MAX_ATTRIBUTE} is the formula's ceiling. */
  weights: Partial<Record<AttributeName, number>>;
  /** The 0..100 clamp, or `null` for the two open figures (damage and hit points). */
  cap: number | null;
  rounding: OfficerRounding;
  /** A hard minimum applied after rounding. Only vitality has one: see the table. */
  floor?: number;
}

/** The battle stats an officer's sheet decides. The rest are constants: see {@link officerUnit}. */
export const OFFICER_STAT_KEYS = [
  'offense',
  'vitality',
  'speed',
  'armor',
  'range',
  'stealth',
  'morale',
  'penetration',
  'evasion',
  'intimidation',
] as const;
export type OfficerStatKey = (typeof OFFICER_STAT_KEYS)[number];

/**
 * The board's table, transcribed weight for weight.
 *
 * Read it as "how much of which attribute". `offense` and `vitality` are on the open scale the
 * roster's damage and hit points use, so their weights are greater than one and they carry no cap;
 * every other row is a 0..100 rating whose weights sum to exactly 1.0.
 */
export const OFFICER_STAT_FORMULAS: Readonly<Record<OfficerStatKey, OfficerStatFormula>> = {
  /** `ceil(Strength * 1.5 + Dexterity)`. Open scale: a full sheet reads 250. */
  offense: { weights: { strength: 1.5, dexterity: 1 }, cap: null, rounding: 'ceil' },
  /**
   * `Toughness * 2 + Stamina * 0.5`. Open scale: a full sheet reads 250.
   *
   * Floored at 1 because `UnitStatsSchema.vitality` is a positive integer and a sheet of zeroes is
   * a legal `Attributes`. A one-hit-point officer is a schema guard rather than a design: the
   * recruitment mean of 15 already produces 38.
   */
  vitality: { weights: { toughness: 2, stamina: 0.5 }, cap: null, rounding: 'round', floor: 1 },
  speed: { weights: { speed: 0.75, stamina: 0.25 }, cap: 100, rounding: 'round' },
  /** Toughness, held at {@link OFFICER_ARMOR_CAP}. One of the two deliberate exceptions. */
  armor: { weights: { toughness: 1 }, cap: OFFICER_ARMOR_CAP, rounding: 'round' },
  /** ...and the other, held at {@link OFFICER_RANGE_CAP}. */
  range: {
    weights: { dexterity: 0.75, improvisation: 0.25 },
    cap: OFFICER_RANGE_CAP,
    rounding: 'round',
  },
  stealth: {
    weights: { stealth: 0.65, improvisation: 0.15, deception: 0.1, reflexes: 0.1 },
    cap: 100,
    rounding: 'round',
  },
  morale: {
    weights: { resolve: 0.5, composure: 0.25, leadership: 0.25 },
    cap: 100,
    rounding: 'round',
  },
  penetration: {
    weights: { intuition: 0.15, strength: 0.5, logic: 0.15, strategy: 0.1, analysis: 0.1 },
    cap: 100,
    rounding: 'round',
  },
  evasion: {
    weights: { reflexes: 0.6, intuition: 0.1, composure: 0.3 },
    cap: 100,
    rounding: 'round',
  },
  intimidation: { weights: { intimidation: 0.75, authority: 0.25 }, cap: 100, rounding: 'round' },
};

/**
 * The two stats deliberately held below the rating they could reach.
 *
 * Named rather than inferred, so the "every capped stat reaches its cap" test has something to
 * exempt them *by name*. Inferring the exceptions from the numbers would make the test agree with
 * whatever the table happened to say, which is the one thing it exists not to do.
 */
export const OFFICER_HELD_BACK_STATS: readonly OfficerStatKey[] = ['armor', 'range'];

/** What a formula produces at {@link MAX_ATTRIBUTE} across the board, before its cap is applied. */
export function officerStatCeiling(stat: OfficerStatKey): number {
  const { weights } = OFFICER_STAT_FORMULAS[stat];
  const sum = Object.values(weights).reduce((total, weight) => total + (weight ?? 0), 0);
  return sum * MAX_ATTRIBUTE;
}

/** One stat, from a sheet. Rounded and clamped, because `UnitStatsSchema` takes integers only. */
export function officerStat(stat: OfficerStatKey, attributes: Attributes): number {
  const formula = OFFICER_STAT_FORMULAS[stat];
  let raw = 0;
  for (const [name, weight] of Object.entries(formula.weights)) {
    /*
     * `?? 0` on the attribute too (bug pass, 2026-09-23).
     *
     * A sheet missing a key gave `undefined * w = NaN`, and NaN then walked through every guard
     * downstream because a NaN comparison is false: `nerve` NaN, `intimidatePlan`'s `budget <= 0`
     * not firing, `changeOfHeart`'s `whole <= 0` not firing, and finally `turned[unitId] = NaN`,
     * which `takeFromArmy` reads as "not greater than zero" and deletes the crew's whole stack of
     * that unit. `Commander.attributes` is schema-validated, so this is the belt rather than the
     * braces, and it costs nothing.
     */
    raw += (attributes[name as AttributeName] ?? 0) * (weight ?? 0);
  }
  const whole = formula.rounding === 'ceil' ? Math.ceil(raw) : Math.round(raw);
  const capped = formula.cap === null ? whole : Math.min(formula.cap, whole);
  return Math.max(formula.floor ?? 0, capped);
}

/**
 * An officer's sheet as eleven combat numbers.
 *
 * The three fields the table does not mention are constants and say why here rather than in ten
 * call sites: an officer hits with a sidearm (`ballistic`, the roster's own default), resists
 * nothing in particular, and carries nothing home. Loot is a truck's job and the officer is not
 * counted in the force that fills one.
 */
/**
 * The floor an officer's morale sits on, in the roster's units.
 *
 * `OFFICER_STAT_FORMULAS.morale` is the maintainer's table and it is right as a *rating*: half resolve,
 * a quarter composure, a quarter leadership, 0..100. What was wrong was spending that rating
 * directly as battle morale, because the two numbers are not on the same scale.
 *
 * Attributes are recruited around a mean of 15. Roster morale runs 30 to 100 with a median of 70,
 * and `MORALE_THRESHOLDS` puts `wavering` at 15 and `routed` below it. So an officer of ordinary
 * attributes walked onto the field at morale 15: below the steadiest thing in the game by 85 points,
 * below the *shakiest* by 15, and one bad round from breaking. An officer who breaks is a broken
 * ally, and a broken ally is `ROUT_CASCADE` morale off every stack they were leading. Measured on a
 * 40-v-40 mirror once targeting stopped hiding it: attaching an average officer took the side they
 * led from winning 51.5% of the time to winning **none**.
 *
 * So the rating is mapped onto the band the roster occupies rather than read as if it were already
 * there. A leader of no particular distinction is steady, and the table's rating buys the rest of
 * the way to 100. Nothing about the board's weights changes; what changes is the unit they are
 * spent in.
 */
export const OFFICER_BASE_MORALE = 60;

/** The board's 0..100 rating, placed on the roster's morale scale. */
export function officerMorale(rating: number): number {
  const within = Math.min(100, Math.max(0, rating));
  return Math.round(OFFICER_BASE_MORALE + (within / 100) * (100 - OFFICER_BASE_MORALE));
}

/**
 * `bonus` is what the officer's own chair does for them (`crew/leading.ts`): damage and hit
 * points as percentages of the table's figure and then a seat multiplier on the result (the Raid
 * Boss's doubling), armour as flat points on top of it. The armour lands *after*
 * {@link OFFICER_ARMOR_CAP}, on purpose: the cap says a person is not a wall, and a Raid Boss who
 * has bought a plate carrier is a person wearing one. Rounded the way the table rounds, so the
 * schema still gets integers.
 */
export function officerBattleStats(
  attributes: Attributes,
  bonus: Readonly<OfficerSheetBonus> = NO_SHEET_BONUS,
): UnitStats {
  return {
    speed: officerStat('speed', attributes),
    vitality: Math.max(
      1,
      Math.round(
        officerStat('vitality', attributes) *
          (1 + bonus.vitalityPercent / 100) *
          bonus.vitalityTimes,
      ),
    ),
    morale: officerMorale(officerStat('morale', attributes)),
    armor: officerStat('armor', attributes) + bonus.armorFlat,
    damageType: 'ballistic',
    resistances: {},
    penetration: officerStat('penetration', attributes),
    range: officerStat('range', attributes),
    offense: Math.ceil(
      officerStat('offense', attributes) * (1 + bonus.offensePercent / 100) * bonus.offenseTimes,
    ),
    evasion: officerStat('evasion', attributes),
    stealth: officerStat('stealth', attributes),
    lootCapacity: 0,
    intimidation: officerStat('intimidation', attributes),
  };
}

/** The officer a side sent, as the engine is handed them. */
export interface BattleOfficer {
  officerId: string;
  name: string;
  attributes: Attributes;
  /**
   * What their chair's rungs do to their sheet and to how much fire they draw (`crew/leading.ts`).
   * Absent for the Overseer, who has no chair, and for a fight settled before the rungs existed.
   */
  sheetBonus?: OfficerSheetBonus;
}

/**
 * The prefix on a synthesised officer's unit id.
 *
 * Deliberately a string `findUnit` can never resolve, so an officer id that leaks into a casualty
 * map or a roster write is inert rather than silently crediting somebody a unit. Every ledger in
 * the engine skips officer stacks; this is the second lock on the same door.
 */
export const OFFICER_UNIT_PREFIX = 'officer:';

export function isOfficerUnitId(unitId: string): boolean {
  return unitId.startsWith(OFFICER_UNIT_PREFIX);
}

/**
 * The officer as a one-unit unit.
 *
 * `specialist` rather than `legendary`, so a tier-scoped bonus a crew bought for its specialists
 * reaches the person leading them, and so an officer never lands in the report's legend paragraph,
 * which is about one-of-a-kind machines. No modifiers: an officer brings perks (§D5), and a
 * modifier is a thing a *sheet* carries.
 */
export function officerUnit(officer: BattleOfficer): UnitSpec {
  return {
    id: `${OFFICER_UNIT_PREFIX}${officer.officerId}`,
    name: officer.name,
    tier: 'specialist',
    blurb: 'Leading from the line.',
    musteredAt: 'gauntlet',
    unique: false,
    requires: [],
    cost: {},
    musterSeconds: 0,
    unitSlots: 0,
    stats: officerBattleStats(officer.attributes, officer.sheetBonus ?? NO_SHEET_BONUS),
    modifiers: [],
  };
}

/**
 * The share of incoming fire an officer draws, against a unit of equal threat (§D3).
 *
 * Half, and only while somebody else on their side is still standing. A crew that sends its Head
 * of Security in alone does not get to hide them behind nobody.
 */
export const OFFICER_TARGET_SHARE = 0.5;

/**
 * The share this officer draws, with their chair's taunt on it (`leader_taunt`).
 *
 * A Raid Boss who has made himself the loudest thing on the field draws fire the way a unit of
 * his threat would, or more: +100% is a full share, and the rung can carry him past it. Still a
 * weight on the same targeting arithmetic, so a shield line still pulls its share off the top.
 */
export function officerTargetShare(officer: BattleOfficer): number {
  return OFFICER_TARGET_SHARE * (1 + (officer.sheetBonus?.targetSharePercent ?? 0) / 100);
}

// --- injury (§D4) ---

/**
 * How long an injured officer is out: twelve hours (maintainer, 2026-09-23; it was 24).
 *
 * "Out" is total, and that is the other half of the same ruling. While this clock runs the person
 * contributes **nothing**: not their ratings, not their perks, not their lift on anybody else's
 * sheet, and not the services their chair unlocks. See `workingOfficers` in `crew/roster.ts`,
 * which is the one place that decides who is working, and `officerLiftRoom`, which is the one
 * place that decides whose sheet is in the fold.
 */
export const OFFICER_INJURY_HOURS = 12;

/** Injury odds at an even fight, before the day's margin moves them. */
export const OFFICER_INJURY_BASE_CHANCE = 0.45;

/** How far a decisive result moves them, per point of margin. */
export const OFFICER_INJURY_MARGIN_WEIGHT = 0.45;

export const MIN_OFFICER_INJURY_CHANCE = 0.02;
export const MAX_OFFICER_INJURY_CHANCE = 0.9;

/**
 * How decisively a side came out, −1 (wiped by an untouched enemy) to +1 (untouched, enemy wiped).
 *
 * The difference of the two surviving shares rather than one side's casualties, because injury is
 * about how the fight *went*, not about how big it was: a crew that lost a third of its people
 * while wiping the other side had a good day, and a crew that lost a third against an enemy who
 * lost nothing did not.
 */
export function battleMargin(ownSurvivingShare: number, enemySurvivingShare: number): number {
  const margin = ownSurvivingShare - enemySurvivingShare;
  return Math.min(1, Math.max(-1, margin));
}

/**
 * The chance the officer leading this side comes home hurt, given the margin.
 *
 * Falls as the win gets more decisive and rises as the loss does, which is the maintainer's rule in one
 * line. Never zero and never certain: a stray round is always possible, and an officer who is
 * guaranteed to be hurt by a bad day is an officer nobody sends twice.
 */
export function officerInjuryChance(margin: number): number {
  const raw = OFFICER_INJURY_BASE_CHANCE - OFFICER_INJURY_MARGIN_WEIGHT * margin;
  return Math.min(MAX_OFFICER_INJURY_CHANCE, Math.max(MIN_OFFICER_INJURY_CHANCE, raw));
}

/**
 * Whether the officer comes home injured.
 *
 * Two ways in, and the first is not a roll. An officer whose unit was taken off the field *would
 * have died*, and the maintainer's rule is that the worst thing that happens to them is a stretcher, so
 * that case is settled rather than chanced. Everybody else rolls against the margin.
 */
export function officerInjured(fell: boolean, margin: number, roll: number): boolean {
  return fell || roll < officerInjuryChance(margin);
}

/**
 * When an officer hurt now is back on their feet. `healingPercent` is Saint Ferrous's plain share
 * off the twelve hours (`officer_healing`), stamped once, at the moment they are hurt.
 */
export function officerRecoveryAt(now: Date, healingPercent = 0): string {
  const share = 1 - Math.min(100, Math.max(0, healingPercent)) / 100;
  return new Date(now.getTime() + OFFICER_INJURY_HOURS * 3_600_000 * share).toISOString();
}

/**
 * Whether this officer is currently out (§D4).
 *
 * A lazily settled timestamp, like every other clock in the game: nothing has to run for an
 * officer to come back, and a crew nobody has looked at for a week is exactly as recovered as one
 * that was watched.
 */
export function officerIsInjured(injuredUntil: string | null | undefined, now: Date): boolean {
  return injuredUntil != null && Date.parse(injuredUntil) > now.getTime();
}

/** An officer in a chair. What {@link officerIsWorking} narrows a roster to. */
export type SeatedOfficer<T extends { role: OfficerRole | null }> = T & { role: OfficerRole };

/**
 * Whether this officer is working: in a chair and out of bed.
 *
 * The bench is out in the same way a bed is (maintainer, 2026-09-28): somebody signed and given no
 * chair puts no rating, no perk and no lift on the crew, leads nothing and fills nothing until they
 * are seated. They still train, since a drill is spent *on* a person and asks nothing of them.
 * One predicate for both, so the fold that decides whose sheet counts and the doors that decide who
 * can be sent cannot disagree about who is in the room.
 */
export function officerIsWorking<
  T extends { role: OfficerRole | null; injuredUntil: string | null },
>(officer: T, now: Date): officer is SeatedOfficer<T> {
  return officer.role !== null && !officerIsInjured(officer.injuredUntil, now);
}

/** Seconds until they are back, floored at zero. What a countdown reads off. */
export function officerRecoverySeconds(injuredUntil: string | null | undefined, now: Date): number {
  if (injuredUntil == null) return 0;
  return Math.max(0, Math.round((Date.parse(injuredUntil) - now.getTime()) / 1000));
}

/** What one side's officer did, and what it cost them. Null on a side nobody led. */
export const OfficerOutcomeSchema = z.object({
  officerId: z.string().min(1),
  name: z.string(),
  /** Taken off the field. They do not die: this is what {@link officerInjured} settles on. */
  fell: z.boolean(),
  /** Damage they put out across the fight, rounded. */
  damage: z.number().nonnegative(),
});
export type OfficerOutcome = z.infer<typeof OfficerOutcomeSchema>;

/** What the report says about the officer who led, once injury has been settled. */
export const OfficerReportSchema = OfficerOutcomeSchema.extend({
  /** §D4: they came home hurt, and this side gets no report because of it. */
  injured: z.boolean(),
});
