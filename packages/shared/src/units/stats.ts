import { z } from 'zod';

/**
 * What a battle unit *is* (GDD §A5).
 *
 * Every figure is on the same 0..100 scale the character sheet uses (§B1), with two deliberate
 * exceptions called out on the fields themselves: vitality is hit points and loot capacity is
 * kilograms, and neither means anything as a percentage.
 *
 * Every figure here is read by the battle engine (`battle/`), and the sheet was written first for
 * exactly that reason: a model can be rewritten against content, and content cannot be rewritten
 * against a model that does not exist yet. `battle/matchup.test.ts` is where a change to any of
 * these numbers shows up as a change to a matchup.
 */

/**
 * What a unit hits with, and the axis resistances are written against.
 *
 * `sonic` was here and is gone with the Bell-Ringers, who were the only sheet that carried it. It
 * outlived them by one change as an enum member nothing could produce, with four units still
 * resisting a damage type no attacker in the game could deal: a lever the design was paying
 * attention to and the engine could never reach.
 */
export const DAMAGE_TYPES = [
  'ballistic',
  'blade',
  'explosive',
  'energy',
  'chemical',
  /**
   * Blunt force: a length of pipe, a shield rim, a ram, a boot (maintainer, 2026-09-19).
   *
   * The axis the roster was missing. Eight sheets were filed under `ballistic` or `blade` for
   * want of anywhere better: a Scavenger swinging whatever was to hand, a Warden behind a riot
   * shield, an Ironside putting its whole weight into a shield rim. None of them is shooting
   * anybody and none is carrying an edge. Plate answers it and anything soft dreads it, which is
   * what makes it a real axis rather than a sixth word for the same damage.
   */
  'blunt',
] as const;
export const DamageTypeSchema = z.enum(DAMAGE_TYPES);
export type DamageType = z.infer<typeof DamageTypeSchema>;

export const DAMAGE_TYPE_LABELS: Record<DamageType, string> = {
  ballistic: 'Ballistic',
  blade: 'Blade',
  explosive: 'Explosive',
  energy: 'Energy',
  chemical: 'Chemical',
  blunt: 'Blunt',
};

/**
 * Where a modifier applies. A closed list, because a modifier whose condition is prose is a
 * modifier the engine can never read.
 */
export const COMBAT_CONTEXTS = [
  'urban',
  'indoor',
  'open_ground',
  'underground',
  'vs_structure',
  'vs_evasive',
  'vs_low_morale',
  /** A target slower than `SQUASH_SPEED` (SQUASH, the Junkyard at level 5, 2026-10-19). */
  'vs_slow',
  'outnumbered',
  'defending',
] as const;
export const CombatContextSchema = z.enum(COMBAT_CONTEXTS);
export type CombatContext = z.infer<typeof CombatContextSchema>;

/**
 * What each context is called, in the two forms the game needs.
 *
 * `name` is the word on a tag: one or two words, capitalised, the thing a location's sheet stamps
 * on itself so a player can see at a glance that Urban Bonus will fire there. `when` is the
 * clause that goes in a sentence, which is what a modifier's hover says ("Counts in urban
 * ground.") and what a battle report says it fought in.
 *
 * One table of pairs rather than two tables, because they are two spellings of one fact and a
 * context renamed in one of them and not the other is a tag that disagrees with its own hover.
 * `urban` said "built-up ground" in both until 2026-09-18, and the maintainer's note was exactly
 * that: the sheet, the hover and the ground should all say the same word.
 */
export const COMBAT_CONTEXT_LABELS: Record<CombatContext, { name: string; when: string }> = {
  urban: { name: 'Urban', when: 'in urban ground' },
  indoor: { name: 'Indoor', when: 'inside a structure' },
  open_ground: { name: 'Open ground', when: 'in the open' },
  underground: { name: 'Underground', when: 'below street level' },
  vs_structure: { name: 'Gated', when: 'against defenders behind a gate' },
  vs_evasive: { name: 'Evasive enemy', when: 'against anything that dodges' },
  vs_low_morale: { name: 'Shaken enemy', when: 'against a shaken enemy' },
  vs_slow: { name: 'Slow enemy', when: 'against anything with speed under 40' },
  outnumbered: { name: 'Outnumbered', when: 'when outnumbered' },
  defending: { name: 'Holding ground', when: 'when holding ground' },
};

export interface UnitModifierSpec {
  label: string;
  description: string;
  context: CombatContext;
  /** Percentage points on this unit's effectiveness while the context holds. */
  percent: number;
  /**
   * Which half of "effectiveness" the points land on. Defaults to `offense`.
   *
   * Every modifier used to be an attack bonus, which quietly made the whole table unusable for a
   * unit whose job is not damage: a shield wall with 60 damage and a +60% bonus for holding ground
   * gains 36 points of a stat nobody sends it for. A defensive sheet needs to be *harder to kill*
   * while the context holds, which is a different number in a different place, so it says which.
   *
   * Two take something away from the target rather than adding to this unit (maintainer,
   * 2026-09-26), and `percent` is how much of it: `evasion` is that share of the target's dodge
   * gone against this unit's shots (`matchup.ts`), and `gate` is that share of the toughness a gate
   * gives the target gone against them (`effects.ts`, `matchup.ts`). Neither is a bonus on a
   * number, so neither is summed into `contextBonusPercent`.
   */
  affects?: 'offense' | 'toughness' | 'both' | 'evasion' | 'gate' | 'opening';
  /**
   * A ground affinity rather than a mechanism (maintainer, 2026-10-19): the tag is named after the
   * ground context it reads, worth a flat {@link GROUND_CONTEXT_PERCENT}, and drawn blue. Every
   * other modifier is drawn gold.
   */
  ground?: true;
  /**
   * The clause the card prints after "Counts", when the context's own is not the whole truth.
   *
   * Defaulted to {@link COMBAT_CONTEXT_LABELS}`[context].when`, which is right for every entry
   * whose only effect is the percentage. One is not: `ambush` also drives an opening exchange in
   * `battle/engine.ts` that fires on any ground at all, so a card reading "Counts in urban
   * ground" under a description about that exchange gave the wrong condition for half of what
   * the tag does. An override rather than prose in the description, so the tag's condition stays
   * a field the wire carries and not a sentence a reader has to reconcile.
   */
  when?: string;
}

/**
 * The named modifiers units carry: "Urban Bonus", "Night Operations" and the rest.
 *
 * A shared table rather than free text per unit, so two units that fight better in the dark say so
 * the same way, and so the engine has a finite set of conditions to implement rather than an open
 * vocabulary.
 */
/**
 * What a ground-context tag is worth (maintainer, 2026-10-19): a flat 10% where its context holds,
 * the same for every unit. A context has no tiers, so this is the whole figure; a label affinity is
 * the same 10% a tier (`GROUND_AFFINITY_PERCENT`).
 */
export const GROUND_CONTEXT_PERCENT = 10;

/** SQUASH's line: a target with speed under this takes double damage (2026-10-19). */
export const SQUASH_SPEED = 40;

export const UNIT_MODIFIERS = {
  /*
   * The five ground-context tags (maintainer, 2026-10-19): each named exactly as the context it
   * reads on a location's "Fights as" row, +10% damage where it holds, drawn blue. They were Urban
   * Bonus (+20%), Night Operations (+20%), Close Quarters (+25%), Open Field (+25%) and Tunnel Rat
   * (+25%); the ids stay.
   */
  urban_bonus: {
    label: 'Urban',
    description: 'Hits 10% harder in urban ground, the streets it grew up in.',
    context: 'urban',
    percent: GROUND_CONTEXT_PERCENT,
    ground: true,
  },
  close_quarters: {
    label: 'Indoor',
    description: 'Hits 10% harder indoors, where range stops mattering.',
    context: 'indoor',
    percent: GROUND_CONTEXT_PERCENT,
    ground: true,
  },
  open_field: {
    label: 'Open ground',
    description: 'Hits 10% harder in the open, where it has room to move.',
    context: 'open_ground',
    percent: GROUND_CONTEXT_PERCENT,
    ground: true,
  },
  tunnel_rat: {
    label: 'Underground',
    description: 'Hits 10% harder below the street, where most things get lost.',
    context: 'underground',
    percent: GROUND_CONTEXT_PERCENT,
    ground: true,
  },
  /*
   * The gate is not there for these (maintainer, 2026-09-26).
   *
   * It was +30% against dug-in ground, and dug-in ground left the game with fortification. What it
   * is now is narrower and sharper: against a defender a gate is protecting, this unit's own hits
   * land as if the gate were not there, while every other unit on its side still meets the wall.
   * The Colossus does the whole side's version of this (`wall_breaker`), so it does not carry it.
   */
  breaching: {
    label: 'Breaching',
    description:
      'Carries what it takes to make a door out of a wall. The enemy gate does nothing against its hits, though the rest of your line still meets it.',
    context: 'vs_structure',
    percent: 100,
    affects: 'gate',
  },
  /**
   * The other half of a pair that was missing one.
   *
   * Armour had a counter on every sheet in the game (`penetration`) and evasion had none at all,
   * which is not a small asymmetry: evasion is a flat miss chance nothing could erode, so the two
   * most evasive sheets in the roster were simply better than everything against everything.
   * Measured before this existed: the Crimson Dancer took 90% of her matchups with a spread of 23
   * points across opponents, which is what "uncounterable" looks like in a table.
   *
   * Deliberately a modifier rather than a stat. Penetration is on every sheet because plate is
   * ordinary; tracking something that does not want to be hit is a speciality, and it should be a
   * reason to bring a *particular* unit rather than a number everybody carries a little of.
   */
  /*
   * Half the dodge, on every target (maintainer, 2026-09-26).
   *
   * It was +45% damage against anything at 30 evasion or more, and that threshold was a cliff:
   * 30 evasion dodges a sixth of the fire and the bonus added nearly half, so a unit at 30 took more
   * from a tracker than a unit at 29, and stayed worse off all the way to 60. Now it works on what
   * it counters, the dodge itself, and in proportion to it: a target at 45 evasion dodges a
   * quarter of the fire and an eighth of a tracker's.
   */
  tracking: {
    label: 'Tracking',
    description: 'Reads the movement, not the target. Enemies dodge half as much of its fire.',
    context: 'vs_evasive',
    percent: 50,
    affects: 'evasion',
  },
  terror: {
    label: 'Terror',
    // Two tiers (maintainer, 2026-09-29): `terrorShare` in `battle/matchup.ts`, which a test holds
    // these figures to.
    // One Terror for every unit that has it (maintainer, 2026-10-19: one source of truth per
    // tag), at the strength Arch Nineteen's golden variant had: 40 at a wavering target, so 16 at
    // a shaken one. It was 35 and 14, with a separate `golden_terror` at 40 and 16.
    description:
      'Hits a shaken enemy (morale under 60) 16% harder, and a wavering one (under 35) 40% harder.',
    context: 'vs_low_morale',
    percent: 40,
  },
  /*
   * The Junkyard hands this to the Colossus at level 5 (maintainer, 2026-10-19): double damage on
   * anything with speed under `SQUASH_SPEED`, read per exchange in `targetBonusPercent`. Never on
   * a sheet: granted alone, in gold.
   */
  squash: {
    label: 'Squash',
    description: 'Any unit with speed below 40 takes double damage from it.',
    context: 'vs_slow',
    percent: 100,
  },
  last_stand: {
    label: 'Last Stand',
    description:
      'Hits harder the more it is outnumbered, in full at two to one. Nothing left to lose.',
    context: 'outnumbered',
    percent: 25,
  },
  /*
   * GUARD (maintainer, 2026-10-07) replaces Dug In (+30% damage defending) and Bulwark (+70%
   * toughness defending): one tag, both halves, on every sheet that held ground before and on the
   * Cyberhounds. Any fight on the defending side counts, a garrison's and a reinforcement's alike.
   */
  guard: {
    label: 'GUARD',
    description:
      'Hits harder and is harder to kill when defending: a quarter more damage and vitality on any ground it holds.',
    context: 'defending',
    percent: 25,
    affects: 'both',
  },
  /*
   * The opening strike and nothing else (maintainer, 2026-10-19). It was also +25% damage in urban
   * ground; that half is gone. What stays is `ambushShare` in `battle/engine.ts`: an opening
   * exchange before the defender is in position, on any ground, only for the attacker, in
   * proportion to how far this side out-stealths the people it is walking into. `percent` is 0 and
   * `affects: 'opening'` keeps it out of every percentage sum; the context is never read.
   */
  ambush: {
    label: 'Ambush',
    description:
      'When attacking, gets a free exchange before the enemy is ready. Worth most against those who never spotted them.',
    context: 'urban',
    percent: 0,
    affects: 'opening',
    when: 'when attacking, on any ground',
  },
} as const;

export type UnitModifierId = keyof typeof UNIT_MODIFIERS;
export const UNIT_MODIFIER_IDS = Object.keys(UNIT_MODIFIERS) as UnitModifierId[];

/**
 * A unit's sheet.
 *
 * Ordered as a player reads it: how it moves, how much it takes, how it hits, how it hides, and
 * what it can carry home.
 */
export const UnitStatsSchema = z.object({
  /** 0..100. How fast it crosses the city and closes ground. */
  speed: z.number().int().min(0).max(100),
  /** Hit points, **not** a 0..100 rating. A Colossus is worth twenty Razors and says so here. */
  vitality: z.number().int().positive(),
  /** 0..100. How easily it breaks and runs, and how well it resists being frightened. */
  morale: z.number().int().min(0).max(100),
  /** 0..100. Flat damage reduction before resistances. */
  armor: z.number().int().min(0).max(100),
  damageType: DamageTypeSchema,
  /**
   * Percentage reduction against each incoming damage type. Absent means none.
   *
   * A *partial* record on purpose: most units resist nothing in particular, and writing six zeroes
   * on every sheet would bury the two entries that matter under four that do not.
   */
  resistances: z.partialRecord(DamageTypeSchema, z.number().int()),
  /**
   * 0..100. Points of the target's armour this cancels outright (`battle/matchup.ts`).
   *
   * It was a critical-hit chance. A crit is a bonus against *everything*, which says nothing about
   * who a unit is for; penetration is worth exactly as much as the target is armoured, so it is
   * the stat that makes an anti-armour specialist a real answer rather than a bigger number.
   */
  penetration: z.number().int().min(0).max(100),
  /** 0..100. How far out it can hurt something. */
  range: z.number().int().min(0).max(100),
  /**
   * Damage dealt, and **not** a 0..100 rating: the same open scale `vitality` is on.
   *
   * It was capped at 100 and the catalogue already had a unit sitting on the cap, which is the
   * shape of a ceiling about to be in the way rather than a rule anybody chose. Attack and hit
   * points are the two figures a player compares between units in absolute terms ("this one hits
   * four times as hard"), and a rating out of 100 cannot say that once anything reaches the top.
   * Every other stat stays a rating, because a percentage chance to dodge genuinely is out of 100.
   */
  offense: z.number().int().min(0),
  /** 0..100. Chance to avoid an attack outright. */
  evasion: z.number().int().min(0).max(100),
  /** 0..100. How hard it is to spot **while infiltrating**, not once a fight has started. */
  stealth: z.number().int().min(0).max(100),
  /** Kilograms of salvage it can carry home. Every resource has a weight: see `raid.ts`. */
  lootCapacity: z.number().int().min(0),
  /** 0..100. What it does to an enemy's morale by turning up. */
  intimidation: z.number().int().min(0).max(100),
});
export type UnitStats = z.infer<typeof UnitStatsSchema>;

/**
 * The stat keys in display order, so a sheet cannot silently drop one.
 *
 * The card draws the ratings two to a row, so this order is also the pairing: speed beside
 * stealth (how they move and whether they are seen doing it), armour beside penetration, range
 * beside evasion, and morale beside intimidation on the last row, which are the two ends of the
 * same mechanic (maintainer, 2026-09-21).
 */
export const UNIT_STAT_KEYS = [
  'speed',
  'vitality',
  'stealth',
  'armor',
  'penetration',
  'range',
  'offense',
  'evasion',
  'morale',
  'lootCapacity',
  'intimidation',
] as const satisfies readonly (keyof UnitStats)[];

/**
 * A *numeric* stat key: the eleven a sheet prints.
 *
 * Deliberately not `keyof UnitStats`, which also carries `damageType` and `resistances`. Those are
 * a word and a table, and neither has a bar or a figure to draw.
 */
export type StatKey = (typeof UNIT_STAT_KEYS)[number];

/**
 * The two open figures a player reads as quantities rather than as ratings.
 *
 * Attack and hit points are unbounded, so a bar out of 100 would be a lie about both: a Colossus
 * has twenty times a Razor's vitality and no track can show that. They are printed, large, above
 * the ratings. `lootCapacity` is open-ended too (kilograms) and is printed for the same reason,
 * but it is not a headline: what a unit *carries home* is a raid concern rather than the thing you
 * compare two units by.
 */
export const UNIT_HEADLINE_KEYS = ['offense', 'vitality'] as const satisfies readonly StatKey[];

/** Open-ended counts. Printed as figures, never as a fraction of anything. */
export const UNIT_FIGURE_KEYS = [
  ...UNIT_HEADLINE_KEYS,
  'lootCapacity',
] as const satisfies readonly StatKey[];

/**
 * Everything genuinely scored 0..100, in display order. These are the ones a bar can tell the
 * truth about, because the track *is* the maximum.
 */
export const UNIT_RATING_KEYS: readonly RatingKey[] = UNIT_STAT_KEYS.filter(
  (key): key is RatingKey => !UNIT_FIGURE_KEYS.includes(key as (typeof UNIT_FIGURE_KEYS)[number]),
);

/** A rating's key: a stat that is scored 0..100 and drawn as a bar. */
export type RatingKey = Exclude<StatKey, (typeof UNIT_FIGURE_KEYS)[number]>;

/** The top of every rating's track. */
export const MAX_RATING = 100;

/**
 * A rating held inside its own scale, 0..{@link MAX_RATING}.
 *
 * Maintainer rule (2026-09-15): a hard cap of 100 on every rating, no matter what, bonuses
 * included. This is the one place that rule is written down. Every path that sums something onto
 * a rating (the yard's cards in `upgrades.ts`, the ground's reading in `city/labels.ts`, the
 * battlefield's bonuses in `battle/effects.ts`) is meant to come through here rather than carry
 * its own `Math.min(100, ...)`, so a rating drawn past the end of its bar is a defect in one
 * function and not in whichever line somebody widened last.
 *
 * Not for the open figures (`UNIT_FIGURE_KEYS`): damage, hit points and loot are counts, and
 * passing one through here is the defect `upgradedStats` describes in its own comment.
 */
export function capRating(value: number): number {
  return Math.min(MAX_RATING, Math.max(0, value));
}

export const UNIT_STAT_LABELS: Record<(typeof UNIT_STAT_KEYS)[number], string> = {
  speed: 'Speed',
  vitality: 'Vitality',
  morale: 'Morale',
  armor: 'Armour',
  penetration: 'Penetration',
  range: 'Range',
  offense: 'Damage',
  evasion: 'Evasion',
  stealth: 'Stealth',
  lootCapacity: 'Loot',
  intimidation: 'Intimidation',
};

/**
 * What each rating actually decides, in the player's words (maintainer's copy, 2026-09-21).
 *
 * Eight bars on a card with nothing but a one-word label each is a spec sheet, not a decision: a
 * player comparing Razors to Scrapers can see that one has more Evasion without knowing whether
 * Evasion is worth anything. This is the copy behind the hover on every rating row. The open
 * figures (damage, vitality, loot) have none: a hit-point count explains itself.
 */
export const UNIT_STAT_EXPLAINERS: Record<RatingKey, string> = {
  speed: 'How fast they move both in and out of battles.',
  stealth: 'How easy they are to notice, both before and during a battle.',
  armor: 'How durable they are against enemy attacks.',
  penetration: 'How effective their attacks are against armor.',
  range: 'How far they can attack from.',
  evasion: 'How often they can dodge enemy attacks.',
  morale: 'How hard it is to break them and make them run away.',
  intimidation: 'How likely they are to make the enemy run away.',
};
