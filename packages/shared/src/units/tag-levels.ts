import { UNIT_RULES, type UnitRuleId } from './rules.js';

/**
 * A tag held twice (maintainer, 2026-10-17): whenever a unit gets the same tag from two held
 * locations, the tag is level II and its effect doubled, GOOD BOY II off the Kennels and the
 * Doghouse together. It reads II only while both sources are held, and the card never draws the II
 * as a locked tag of its own: it is the tag as held.
 *
 * What "doubled" means is a decision per tag, and every one of them is here so the engine, the
 * card and the review read one table. Each figure is `[level I, level II]`.
 *
 * - Holds the Line (`stalwart`): its morale does not drop, and at II intimidation cannot silence
 *   it either. "Does not drop" has no double, so II closes the other way morale is taken.
 * - Safe Distance: intimidation half as effective, a quarter at II; shooters with range below 50
 *   cannot target them while they have cover, below 70 at II.
 * - Drunk: +10% against the Rabble, +20% at II. Still goes for the Rabble first.
 * - Good Boy: +10 morale on each covered Rabble unit, +20 at II, and a dog covers twice its own
 *   unit slots at II (maintainer, 2026-10-17).
 * - Perception: enemy stealth halved in the fight, quartered at II.
 * - Radioactive: a dead body's vitality as damage on its killer over five rounds, twice its
 *   vitality at II.
 * - Taunt (batch A12, 2026-10-23, the Juggernauts off the Ascension Clinic): the wall's slots count
 *   twice towards its share of the line, so a wall a quarter of the line pulls what half did.
 * - Blowout (batch A12): a dying body bursts over twice its own unit slots.
 * - A granted modifier (the Psychic Ward's Terror): its percentage counted twice, so Terror II is
 *   +32% on a shaken target and +80% on a wavering one.
 */
export const TAG_FIGURES = {
  /** How many of its own unit slots a GOOD BOY dog covers: its size, twice that at II. */
  goodBoyCover: [1, 2],
  safeDistanceCost: [2, 4],
  safeDistanceReach: [50, 70],
  drunkPercent: [10, 20],
  goodBoyMorale: [10, 20],
  perceptionShare: [0.5, 0.25],
  radioactiveShare: [1, 2],
  /** How many times a TAUNT wall's slots count towards its share of the line. */
  tauntWeight: [1, 2],
  /** How many of its own unit slots a BLOWOUT burst covers. */
  blowoutCover: [1, 2],
} as const satisfies Record<string, readonly [number, number]>;

/** The tags a held location can grant, with what each card says at level II. */
export const TAG_LEVEL_II: Readonly<Partial<Record<UnitRuleId, string>>> = {
  stalwart:
    "This unit's morale does not drop during the fight, and intimidation cannot silence it.",
  safe_distance:
    'Intimidation is a quarter as effective against them, and while anybody else on their side is still in the fight, enemy units with range below 70 cannot target them.',
  drunk: 'Goes for the Rabble first whenever there are any to go for, and hits them 20% harder.',
  good_boy:
    'Each one lifts the morale of your Rabble by +20, as many of them as fit in twice its own unit slots: four one-slot Rabble or two two-slot. Every unit is lifted once at most.',
  perception: 'While she is alive in a battle, every enemy unit’s stealth is a quarter of itself.',
  radioactive:
    'Whenever one of these dies, it deals twice its vitality as damage to the stack that killed it, spread over the next 5 rounds.',
  taunts:
    "Draws the enemy's fire as a wall twice its size would: a wall a quarter of the line takes three quarters of their shots before anything behind it.",
  blowout:
    'When one dies it bursts, dealing its damage to as many enemy unit slots as twice what it had.',
};

/**
 * The tags that can become II today (maintainer, 2026-10-17): GOOD BOY, DRUNK and HOLDS THE LINE.
 * Every other row above keeps its definition for when the maintainer opens it, and is held at I
 * however many places grant it.
 */
export const TAGS_WITH_LEVEL_II: ReadonlySet<string> = new Set<UnitRuleId>([
  'good_boy',
  'drunk',
  'stalwart',
  // Opened at II by a doubling door (batch A12, 2026-10-23): the Juggernauts off the Ascension Clinic.
  'taunts',
  'blowout',
]);

/** The level a unit holds a rule at: 2 when two held locations grant it, else 1. */
export function tagLevel(
  unit: { ruleLevels?: Partial<Record<UnitRuleId, number>> | undefined },
  rule: UnitRuleId,
): 1 | 2 {
  return (unit.ruleLevels?.[rule] ?? 1) >= 2 ? 2 : 1;
}

/** One figure off {@link TAG_FIGURES} at the level this unit holds the rule. */
export function tagFigure(
  unit: { ruleLevels?: Partial<Record<UnitRuleId, number>> | undefined },
  rule: UnitRuleId,
  figure: keyof typeof TAG_FIGURES,
): number {
  const [one, two] = TAG_FIGURES[figure];
  return tagLevel(unit, rule) === 2 ? two : one;
}

/** How a card names and explains a rule at the level it is held: "Good Boy II" and its sentence. */
export function ruleAtLevel(
  rule: UnitRuleId,
  level: number,
): { label: string; description: string } {
  const spec = UNIT_RULES[rule];
  const doubled = level >= 2 ? TAG_LEVEL_II[rule] : undefined;
  return doubled === undefined
    ? { label: spec.label, description: spec.description }
    : { label: `${spec.label} II`, description: doubled };
}

/** The key a granted modifier is counted under in `tagSources`, beside the rule ids. */
export const modifierTagKey = (modifier: string): string => `modifier:${modifier}`;
