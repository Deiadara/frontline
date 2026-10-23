import type { EnvLabelId } from '../city/labels.js';
import type { UnitSpec } from '../units/catalog.js';
import type { UnitRuleId } from '../units/rules.js';
import {
  CONDEMNED_PER_LEVEL,
  LAST_CHANCE_PERCENT,
  PAPERCUT_ARMOR,
  SAINT_CONGREGATION_CAP,
} from '../city/arca.js';

/**
 * What a unit's door buys it at each level the crew holds (Arca, maintainer 2026-10-06 and
 * 2026-10-07). The player-facing words are `doorSteps` on the unit spec; this is the same ladder
 * by number, and the engine reads it off `doorLevels[unitId]` from the crew's effects.
 *
 * Every step below is cumulative: a level-4 Shrine pays levels 2, 3 and 4 together. A crew that
 * lost the door keeps the unit and fights it at level 0, which pays nothing.
 */
export interface DoorPerks {
  /** Flat points on the sheet before any percentage, like Faith. */
  offense: number;
  vitality: number;
  /** Flat points on the ratings, inside the 100 cap. */
  range: number;
  evasion: number;
  speed: number;
  stealth: number;
  /** Holds the Line: the stack's morale does not drop during the fight (`holdsTheLine`). */
  stalwart: boolean;
  /** The enemy fires on this stack before the line behind it (`tauntPull`). */
  taunts: boolean;
  /** INSPIRATION: every other unit in the force ignores the labels that are bad for it. */
  inspiration: boolean;
  /** Labels this unit no longer suffers from, read in `effectiveStats`. */
  ignoredLabels: readonly EnvLabelId[];
  /** Labels that count as good ground for this unit: the bad reading flips sign. */
  homeLabels: readonly EnvLabelId[];
  /** LAST CHANCE: odds in percent that a dying body strikes once more. 0 when it does not. */
  lastChancePercent: number;
  /** SPECTACLE: the unit's kills pay infamy twice. */
  spectacle: boolean;
  /** PAPERCUT: armour stripped off every enemy unit by each round this unit fires. 0 without it. */
  papercutArmor: number;
  /** BLOWOUT: a dying body deals its offense to enemy units covering up to its own unit slots. */
  blowout: boolean;
  /** Per unit slot fighting beside this unit, flat on offense and vitality, to the cap. */
  congregationPerSlot: number;
  congregationCap: number;
  /**
   * Paid off a doubling ground (the Ascension Clinic for the Juggernauts, batch A12, 2026-10-23):
   * every figure twice what the door pays at that level, and every rule it hands over at II.
   */
  doubled: boolean;
}

export const NO_DOOR_PERKS: DoorPerks = {
  offense: 0,
  vitality: 0,
  range: 0,
  evasion: 0,
  speed: 0,
  stealth: 0,
  stalwart: false,
  taunts: false,
  inspiration: false,
  ignoredLabels: [],
  homeLabels: [],
  lastChancePercent: 0,
  spectacle: false,
  papercutArmor: 0,
  blowout: false,
  congregationPerSlot: 0,
  congregationCap: 0,
  doubled: false,
};

type DoorStep = Partial<DoorPerks>;

/** Levels 2 to 5 of each door, in order; level 1 is the door itself and pays nothing extra. */
const DOOR_LADDERS: Readonly<Record<string, readonly [DoorStep, DoorStep, DoorStep, DoorStep]>> = {
  the_saint: [
    { stalwart: true },
    { evasion: 10, speed: 10, stealth: 10 },
    { inspiration: true },
    { congregationPerSlot: 1, congregationCap: SAINT_CONGREGATION_CAP },
  ],
  the_condemned: [
    { offense: CONDEMNED_PER_LEVEL, vitality: CONDEMNED_PER_LEVEL },
    { offense: CONDEMNED_PER_LEVEL, vitality: CONDEMNED_PER_LEVEL },
    { offense: CONDEMNED_PER_LEVEL, vitality: CONDEMNED_PER_LEVEL },
    // The last step pays double, like every ladder (maintainer, 2026-10-09).
    {
      offense: 2 * CONDEMNED_PER_LEVEL,
      vitality: 2 * CONDEMNED_PER_LEVEL,
      lastChancePercent: LAST_CHANCE_PERCENT,
    },
  ],
  the_crimson_dancer: [
    { offense: 100, vitality: 100 },
    { spectacle: true },
    { ignoredLabels: ['crammed', 'wet'], evasion: 100 },
    { papercutArmor: PAPERCUT_ARMOR },
  ],
  juggernauts: [
    { range: 20 },
    { vitality: 100, homeLabels: ['wet', 'cold', 'snowy'] },
    { offense: 50, taunts: true },
    { blowout: true },
  ],
};

/**
 * A door's perks paid twice: every figure doubled and the rules flagged for level II. Labels are
 * not figures: ground counted as home at level 3 is home, and there is no twice of it.
 */
function doubledPerks(perks: DoorPerks): DoorPerks {
  return {
    ...perks,
    offense: perks.offense * 2,
    vitality: perks.vitality * 2,
    range: perks.range * 2,
    evasion: perks.evasion * 2,
    speed: perks.speed * 2,
    stealth: perks.stealth * 2,
    lastChancePercent: perks.lastChancePercent * 2,
    papercutArmor: perks.papercutArmor * 2,
    congregationPerSlot: perks.congregationPerSlot * 2,
    congregationCap: perks.congregationCap * 2,
    doubled: true,
  };
}

/** Two readings of a door, the better of each figure and every flag and label either pays. */
function bestOf(a: DoorPerks, b: DoorPerks): DoorPerks {
  return {
    offense: Math.max(a.offense, b.offense),
    vitality: Math.max(a.vitality, b.vitality),
    range: Math.max(a.range, b.range),
    evasion: Math.max(a.evasion, b.evasion),
    speed: Math.max(a.speed, b.speed),
    stealth: Math.max(a.stealth, b.stealth),
    stalwart: a.stalwart || b.stalwart,
    taunts: a.taunts || b.taunts,
    inspiration: a.inspiration || b.inspiration,
    ignoredLabels: [...new Set([...a.ignoredLabels, ...b.ignoredLabels])],
    homeLabels: [...new Set([...a.homeLabels, ...b.homeLabels])],
    lastChancePercent: Math.max(a.lastChancePercent, b.lastChancePercent),
    spectacle: a.spectacle || b.spectacle,
    papercutArmor: Math.max(a.papercutArmor, b.papercutArmor),
    blowout: a.blowout || b.blowout,
    congregationPerSlot: Math.max(a.congregationPerSlot, b.congregationPerSlot),
    congregationCap: Math.max(a.congregationCap, b.congregationCap),
    doubled: a.doubled || b.doubled,
  };
}

/**
 * Everything a unit's doors pay it: its own door at `level`, and a doubling ground at
 * `doubleLevel` (`unit_door_double`), which pays twice the door's figures at its own level with the
 * rules at II. A crew holding both is paid the better of each.
 */
export function doorPerksFor(unitId: string, level: number, doubleLevel = 0): DoorPerks {
  const own = doorPerks(unitId, level);
  if (doubleLevel < 2) return own;
  return bestOf(own, doubledPerks(doorPerks(unitId, doubleLevel)));
}

/** The unit ids that have a door ladder. */
export const DOOR_UNIT_IDS: readonly string[] = Object.keys(DOOR_LADDERS);

/**
 * Everything a door at `level` pays this unit, the steps summed. Numbers add, flags and label
 * lists accumulate, so a level-5 Condemned is +150 and a level-5 Dancer still ignores the mud.
 */
export function doorPerks(unitId: string, level: number): DoorPerks {
  const ladder = DOOR_LADDERS[unitId];
  if (!ladder || level < 2) return NO_DOOR_PERKS;
  const out: DoorPerks = { ...NO_DOOR_PERKS, ignoredLabels: [], homeLabels: [] };
  for (const step of ladder.slice(0, Math.min(4, level - 1))) {
    out.offense += step.offense ?? 0;
    out.vitality += step.vitality ?? 0;
    out.range += step.range ?? 0;
    out.evasion += step.evasion ?? 0;
    out.speed += step.speed ?? 0;
    out.stealth += step.stealth ?? 0;
    out.stalwart ||= step.stalwart ?? false;
    out.taunts ||= step.taunts ?? false;
    out.inspiration ||= step.inspiration ?? false;
    out.ignoredLabels = [...out.ignoredLabels, ...(step.ignoredLabels ?? [])];
    out.homeLabels = [...out.homeLabels, ...(step.homeLabels ?? [])];
    out.lastChancePercent = Math.max(out.lastChancePercent, step.lastChancePercent ?? 0);
    out.spectacle ||= step.spectacle ?? false;
    out.papercutArmor = Math.max(out.papercutArmor, step.papercutArmor ?? 0);
    out.blowout ||= step.blowout ?? false;
    out.congregationPerSlot += step.congregationPerSlot ?? 0;
    out.congregationCap = Math.max(out.congregationCap, step.congregationCap ?? 0);
  }
  return out;
}

/**
 * The door level at which each ground label stops biting this unit (`ignoredLabels`), so a card
 * can say what cancelled it: the Crimson Dancer's Crammed and Wet at level 4.
 */
export function doorLabelLevels(unitId: string): Partial<Record<EnvLabelId, number>> {
  const levels: Partial<Record<EnvLabelId, number>> = {};
  (DOOR_LADDERS[unitId] ?? []).forEach((step, index) => {
    for (const label of step.ignoredLabels ?? []) levels[label] ??= index + 2;
  });
  return levels;
}

/** The door level a crew holds for a unit, 0 when it holds none. */
export function doorLevelOf(
  doorLevels: Readonly<Record<string, number>> | undefined,
  unitId: string,
): number {
  return Math.max(0, Math.floor(doorLevels?.[unitId] ?? 0));
}

/**
 * The door perks that are rules on the card (`units/rules.ts`), by the perk field that pays them.
 *
 * One list, read twice: `doorUnit` writes the rule on the sheet a crew fields, and `doorRuleSteps`
 * lists the same rules by the level that pays them, for the card to grey out what is still to win.
 * A door perk that is a rule and is not on this list is one the engine runs and no card mentions,
 * which is how PAPERCUT went unlisted until 2026-10-14. `doors.test.ts` refuses that.
 */
const DOOR_RULE_FLAGS: readonly (readonly [keyof DoorPerks, UnitRuleId])[] = [
  ['stalwart', 'stalwart'],
  ['taunts', 'taunts'],
  ['inspiration', 'inspiration'],
  ['lastChancePercent', 'last_chance'],
  ['spectacle', 'spectacle'],
  ['papercutArmor', 'papercut'],
  ['blowout', 'blowout'],
];

/** Whether this perk field, as a step or a summed ladder holds it, pays its rule. */
function pays(value: DoorPerks[keyof DoorPerks] | undefined): boolean {
  return value === true || (typeof value === 'number' && value > 0);
}

/**
 * The unit as its door makes it: Holds the Line at a level-2 Shrine, a taunt at a level-4 Lab,
 * PAPERCUT at a level-5 Stage. The rules the engine asks the sheet for (`unit.stalwart`,
 * `unit.taunts`) are now set, and the ones it reads off the ladder's numbers are flagged so the
 * card prints them; `fieldedUnit` in `battle/line.ts` is the one caller both sides share.
 */
export function doorUnit(unit: UnitSpec, door: DoorPerks): UnitSpec {
  const granted = DOOR_RULE_FLAGS.filter(([field]) => pays(door[field])).map(([, rule]) => rule);
  if (granted.length === 0) return unit;
  // Off a doubling ground every rule the levelling hands over is held at II (batch A12).
  const levels = door.doubled
    ? {
        ruleLevels: { ...unit.ruleLevels, ...Object.fromEntries(granted.map((rule) => [rule, 2])) },
      }
    : {};
  return { ...unit, ...Object.fromEntries(granted.map((rule) => [rule, true])), ...levels };
}

/** The rules a unit's door hands it, each with the door level that first pays it. Empty off a door. */
export function doorRuleSteps(unitId: string): { level: number; ruleId: UnitRuleId }[] {
  const ladder = DOOR_LADDERS[unitId];
  if (!ladder) return [];
  return ladder.flatMap((step, index) =>
    DOOR_RULE_FLAGS.filter(([field]) => pays(step[field])).map(([, ruleId]) => ({
      level: index + 2,
      ruleId,
    })),
  );
}
