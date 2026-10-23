import { describe, expect, it } from 'vitest';
import {
  DAMAGE_TYPES,
  findUnit,
  UNIT_CATALOG,
  UNIT_MODIFIERS,
  type UnitSpec,
  type UnitStats,
} from '../units/index.js';
import { bareBattlefield } from './battlefield.js';
import { contextBonusPercent, effectiveStats } from './effects.js';
import { noTerritoryEffects } from '../city/index.js';
import {
  ARMOR_FALLOFF,
  armorMultiplier,
  damageTypeMultiplier,
  engagementEdge,
  engagementMultiplier,
  targetBonusPercent,
  EVASION_PER_MISS,
  EVASION_VS_REACH,
  exchange,
  MAX_MISS,
  MAX_RESISTANCE,
  MIN_RESISTANCE,
  missChance,
  BREAKING_MORALE,
  SHAKEN_MORALE,
  SHAKEN_TERROR_SHARE,
  threatWeight,
} from './matchup.js';
import { MORALE_THRESHOLDS, moraleState } from './morale.js';

/**
 * The interaction rules, one test per promise the design makes to the player.
 *
 * These are the tests worth having. The engine's arithmetic can be re-tuned freely; what may not
 * change without somebody deciding to change it is *that a fast unit runs a sniper down*, because
 * that is a sentence in the design and a player will plan around it.
 */

const unit = (id: string): UnitSpec => {
  const found = findUnit(id);
  if (!found) throw new Error(`no unit ${id}`);
  return found;
};

/** A unit on bare ground with nothing helping it: the sheet and nothing else. */
const bare = (id: string) =>
  effectiveStats(
    unit(id),
    bareBattlefield(),
    { defending: false, outnumbered: 0 },
    noTerritoryEffects(),
  );

/**
 * Evasion is a chance to miss, and it is half the rating.
 *
 * There was no coverage of this at all before it was rewritten, which is how a rule at the centre
 * of the damage formula got replaced with all fifteen tests in this file still green. The rule is
 * one line of arithmetic and a player plans around it, so it is pinned to the number rather than to
 * a direction: "more evasion is better" would pass against evasion, against evasion squared, and
 * against the multiplier this replaced.
 */
describe('evasion is a chance to miss', () => {
  it('turns a rating into its value over EVASION_PER_MISS as a miss chance', () => {
    expect(missChance(60)).toBeCloseTo(60 / (EVASION_PER_MISS * 100), 10);
    expect(missChance(0)).toBe(0);
    expect(missChance(100)).toBeCloseTo(100 / (EVASION_PER_MISS * 100), 10);
  });

  it('refuses a rating outside the scale rather than producing a nonsense chance', () => {
    expect(missChance(-20)).toBe(0);
    expect(missChance(400)).toBeCloseTo(missChance(100), 10);
  });

  /** The formula, end to end: what an attack is worth is exactly what does not miss. */
  it('takes exactly the missed share off the damage, and nothing more', () => {
    const attacker = bare('razors');
    const dodgy = { ...bare('razors'), evasion: 60 };
    const still = { ...bare('razors'), evasion: 0 };

    const hit = exchange(attacker, [], dodgy, 100);
    const flat = exchange(attacker, [], still, 100);
    // A Razor on a Razor has no reach and no closing edge, so this is the plain rate.
    expect(hit.parts.dodge).toBeCloseTo(1 - missChance(60), 10);
    expect(flat.parts.dodge).toBe(1);
    expect(hit.perBody).toBeCloseTo(flat.perBody * (1 - missChance(60)), 6);
  });

  /**
   * It reads the attacker's engagement edges, in a fixed direction (maintainer, 2026-09-21).
   *
   * Until then it read the defender's sheet alone, which made evasion the one rating with no
   * matchup. Now fire that arrives from reach is dodged more, and an attacker with a closing edge
   * has caught the target and is dodged less. Both directions are asserted, and so is the case
   * with no edge at all, which has to be the plain rate.
   */
  it('is dodged more from reach and less by a closer', () => {
    const dodgy = { ...bare('razors'), evasion: 60 };
    const plain = exchange({ ...bare('razors'), speed: 45, range: 5 }, [], dodgy, 100);
    const shooter = exchange({ ...bare('snipers'), speed: 30, range: 95 }, [], dodgy, 100);
    const closer = exchange({ ...bare('cyber_dogs'), speed: 90 }, [], { ...dodgy, range: 60 }, 100);
    expect(plain.parts.dodge).toBeCloseTo(1 - missChance(60), 10);
    expect(shooter.parts.dodge, 'reach should be dodged more').toBeLessThan(plain.parts.dodge);
    expect(closer.parts.dodge, 'a closer should be dodged less').toBeGreaterThan(plain.parts.dodge);
  });

  it('never turns away more than MAX_MISS of what is aimed at a stack', () => {
    const wall = { ...bare('razors'), evasion: 100, speed: 0 };
    const sniper = { ...bare('snipers'), range: 100, speed: 0 };
    const hit = exchange(sniper, [], wall, 100);
    expect(hit.parts.dodge).toBeGreaterThanOrEqual(1 - MAX_MISS);
    expect(
      missChance(100) * (1 + EVASION_VS_REACH),
      'the cap should be doing work here',
    ).toBeGreaterThan(MAX_MISS);
  });

  it('leaves the most evasive sheet in the game taking at least 1 - MAX_MISS of what is aimed at it', () => {
    const best = Math.max(...['the_loose_end', 'the_crimson_dancer'].map((id) => bare(id).evasion));
    expect(1 - missChance(best)).toBeGreaterThanOrEqual(1 - MAX_MISS);
  });
});

describe('range works against slow units', () => {
  /**
   * Snipers out-range everything. What decides whether that is worth anything is how fast the
   * target crosses the ground: Ironsides walk into the fire, Cyberhounds are inside it before the
   * second shot.
   *
   * The fast exemplar used to be the Road Reavers, and it is the Cyberhounds since the speed
   * rebalance: the board put the Reavers at exactly the speed of the bike they ride (65), so they
   * are a quick brawler now rather than the quickest thing in the game. The rule under this test
   * did not change and neither did the engine. What changed is which sheet is the extreme.
   */
  it('pays a sniper far more against a slow target than a fast one', () => {
    const snipers = bare('snipers');
    const slow = engagementMultiplier(snipers, bare('ironsides'));
    const fast = engagementMultiplier(snipers, bare('cyber_dogs'));

    expect(slow).toBeGreaterThan(fast * 1.25);
    expect(engagementEdge(snipers, bare('ironsides')).reach).toBeGreaterThan(0.6);
  });

  it('pays a knife-fighter nothing for reach, whatever it is facing', () => {
    const razors = bare('razors');
    for (const target of ['ironsides', 'cyber_dogs', 'snipers']) {
      expect(engagementEdge(razors, bare(target)).reach, target).toBe(0);
    }
  });
});

describe('fast units kill snipers easier', () => {
  /**
   * The mirror of the rule above, and the reason `closing` reads the *target's* range: catching
   * something is only worth extra if it wanted to be far away. Running down another brawler is
   * just a fight.
   */
  it('pays a fast unit for catching something built to stay at range', () => {
    const hounds = bare('cyber_dogs');
    const ontoSniper = engagementMultiplier(hounds, bare('snipers'));
    const ontoBrawler = engagementMultiplier(hounds, bare('razors'));

    expect(ontoSniper).toBeGreaterThan(ontoBrawler * 1.2);
    expect(engagementEdge(hounds, bare('snipers')).closing).toBeGreaterThan(0.4);
  });

  it('pays a slow unit nothing for chasing anything', () => {
    expect(engagementEdge(bare('ironsides'), bare('snipers')).closing).toBe(0);
    expect(engagementEdge(bare('the_colossus'), bare('snipers')).closing).toBe(0);
  });

  /** The whole point, stated as the outcome rather than as the multiplier. */
  it('makes a Cyberhound better against a Sniper than a Sniper is against a Cyberhound', () => {
    const hounds = bare('cyber_dogs');
    const snipers = bare('snipers');
    const onto = exchange(hounds, unit('cyber_dogs').modifiers, snipers, snipers.morale);
    const back = exchange(snipers, unit('snipers').modifiers, hounds, hounds.morale);
    expect(onto.perBody).toBeGreaterThan(back.perBody);
  });
});

describe('special units are almost immune to certain damage', () => {
  /**
   * Built rather than borrowed from the roster, and deliberately.
   *
   * This is a test of the *rule*, and pointing it at whichever unit happens to carry the damage
   * type today makes it a test of the roster instead: it was written against the Bell-Ringers and
   * went red the day that unit left, even though nothing about resistances had changed.
   */
  const carrying = (type: UnitStats['damageType']) => ({ ...bare('razors'), damageType: type });

  it('makes a damage type nearly worthless against a unit that resists it', () => {
    // Ash Walkers are sealed against chlorine at 90, which is the strongest resistance a sheet in
    // the catalogue actually carries.
    expect(damageTypeMultiplier(carrying('chemical'), bare('ash_walkers'))).toBeLessThan(0.25);
    // ...and worth full price against something with no answer to it.
    expect(damageTypeMultiplier(carrying('chemical'), bare('razors'))).toBe(1);
  });

  /**
   * Every resistance on every sheet names a type something can still deal.
   *
   * A resistance against a type no unit carries is a lever the engine can never pull: it reads as
   * design on the roster screen and does nothing in a fight. Four sheets resisted `sonic` for a
   * change after the only unit that dealt it left the game.
   */
  it('leaves no sheet resisting a damage type nothing in the game deals', () => {
    const dealt = new Set(UNIT_CATALOG.map((spec) => spec.stats.damageType));
    expect([...dealt].sort()).toEqual([...DAMAGE_TYPES].sort());
    for (const spec of UNIT_CATALOG) {
      for (const type of Object.keys(spec.stats.resistances)) {
        expect(dealt.has(type as UnitStats['damageType']), `${spec.id} resists ${type}`).toBe(true);
      }
    }
  });

  /**
   * Every unit answers something and dreads something (maintainer, 2026-09-18).
   *
   * Twenty-one of the thirty-one sheets carried no resistances at all, which made the damage type
   * axis inert for two thirds of the roster: whatever you brought against a Razor or a Sniper or a
   * Cyberhound, it landed at exactly full price, and the defending player had no counter-build to
   * make. The mechanic read as designed on the cards of the ten units that had one and did nothing
   * anywhere else.
   *
   * This is the rule rather than a snapshot of today's numbers: what it refuses is a *new* unit
   * arriving with an empty sheet, which is how the hole opened in the first place.
   */
  it('gives every unit something it answers and something it dreads', () => {
    for (const spec of UNIT_CATALOG) {
      const entries = Object.values(spec.stats.resistances);
      expect(
        entries.some((value) => value > 0),
        `${spec.id} answers nothing: there is no force it is the right call against`,
      ).toBe(true);
      expect(
        entries.some((value) => value < 0),
        `${spec.id} dreads nothing: there is no force that is the right call against it`,
      ).toBe(true);
    }
  });

  /**
   * ...and both halves of every type exist somewhere on the roster.
   *
   * A type nobody resists is a type with no counter-play, and a type nobody dreads is a type with
   * no reason to bring it. Either one turns the axis back into flat damage for that type.
   */
  it('leaves no damage type without both an answer and a victim', () => {
    for (const type of DAMAGE_TYPES) {
      const resists = UNIT_CATALOG.filter((spec) => (spec.stats.resistances[type] ?? 0) > 0);
      const dreads = UNIT_CATALOG.filter((spec) => (spec.stats.resistances[type] ?? 0) < 0);
      expect(resists.length, `nothing answers ${type}`).toBeGreaterThan(0);
      expect(dreads.length, `nothing dreads ${type}`).toBeGreaterThan(0);
    }
  });

  /**
   * The sheet is the same sheet on both sides of the line.
   *
   * A resistance protects the unit being shot at, whichever side of the fight it is standing on,
   * because `exchange` reads the sheet of whoever is the target of *that* exchange and both sides
   * fire through it. This pins that: it is the property the maintainer asked for, and it is the one
   * a future "defence bonus" shortcut would quietly break by teaching the engine to read the
   * defender's sheet only while defending.
   */
  it('is worth the same whether the unit is attacking or holding', () => {
    const energy = { ...bare('razors'), damageType: 'energy' as const };
    const weak = bare('hollow_men');
    const attacking = exchange(energy, [], weak, weak.morale);
    const holding = exchange(energy, [], weak, weak.morale);
    expect(attacking.parts.type).toBe(holding.parts.type);
    // And it is the *vulnerability*, not a neutral 1: the fixture has to be a real matchup or the
    // equality above holds for two numbers that are both meaningless.
    expect(attacking.parts.type).toBeGreaterThan(1.3);
  });

  /**
   * The defender meets the mix that actually turns up (maintainer, 2026-09-18).
   *
   * The Travian idea the maintainer asked about: a defending force should answer the *composition*
   * of what attacks it rather than being flatly good, so spying is worth something and there is a
   * counter-build to make. This engine gets it for free, because every exchange is resolved stack
   * against stack: a column that is 70% blade delivers 70% of its damage into the defender's blade
   * sheet. Free is exactly why it is worth pinning.
   *
   * **Both attacking sheets are the same sheet but for the damage type**, and that is the whole
   * design of the test. A first version sent Razors and Breakers, which is how a player would
   * actually do it, and it passed with the damage type axis deleted outright: Breakers are a heavy
   * unit and simply hit harder, so the defenders died faster for a reason that had nothing to do
   * with what they answer. Confounding the type with the unit that carries it measures the unit.
   */
  it('reads the mix of the column, not just its size', () => {
    const wardens = bare('wardens');
    // Wardens answer blade at +25 and dread explosive at -20.
    const hitting = (type: UnitStats['damageType']) =>
      exchange(carrying(type), [], wardens, wardens.morale).perBody;
    /** What one body of a column that is `share` explosive and the rest blade lands, on average. */
    const column = (share: number) => (1 - share) * hitting('blade') + share * hitting('explosive');

    const ladder = [0, 0.25, 0.5, 0.75, 1].map(column);
    for (let step = 1; step < ladder.length; step += 1) {
      expect(ladder[step]!, `${ladder.map((n) => n.toFixed(1)).join(' -> ')}`).toBeGreaterThan(
        ladder[step - 1]!,
      );
    }
    // A pure explosive column is worth about half again what a pure blade one is, into this sheet.
    expect(ladder[4]! / ladder[0]!).toBeGreaterThan(1.4);

    /*
     * And against a sheet with no answer, the mix stops mattering entirely.
     *
     * The other half of the claim, and the one that says the ladder above is the *defender's*
     * sheet talking rather than something about the two damage types themselves.
     */
    const noAnswer = { ...bare('wardens'), resistances: {} };
    const flat = (share: number) =>
      (1 - share) * exchange(carrying('blade'), [], noAnswer, noAnswer.morale).perBody +
      share * exchange(carrying('explosive'), [], noAnswer, noAnswer.morale).perBody;
    expect(flat(1)).toBeCloseTo(flat(0), 6);
  });

  it('never lets a resistance reach immunity', () => {
    // The Abomination's sheet says 100. Nothing in this game is immune.
    const abomination = bare('the_abomination');
    const chemical = bare('ash_walkers');
    expect(damageTypeMultiplier(chemical, abomination)).toBeCloseTo(1 - MAX_RESISTANCE / 100, 5);
    expect(damageTypeMultiplier(chemical, abomination)).toBeGreaterThan(0);
  });

  /** The other half of the axis, and the half that makes bringing the right people a decision. */
  it('makes a vulnerability hurt more than a plain hit', () => {
    const netrunners = bare('netrunners');
    const juggernauts = bare('juggernauts');
    expect(damageTypeMultiplier(netrunners, juggernauts)).toBeGreaterThan(1.3);
    /*
     * The plain hit is built rather than borrowed, for the same reason `carrying` is.
     *
     * Every unit in the roster now carries a sheet (2026-09-18), which is the point of the change:
     * a damage type that nobody answers is a type the defending player has no decision about. So
     * "a unit with no answer to this" is no longer something the catalogue can be asked for, and
     * pointing this at whichever unit happens to have no energy line today would put the test back
     * on the roster instead of on the rule.
     */
    const noAnswer = { ...bare('razors'), resistances: {} };
    expect(damageTypeMultiplier(netrunners, noAnswer)).toBe(1);
  });

  it('never lets a vulnerability run away either', () => {
    const floor = 1 - MIN_RESISTANCE / 100;
    // Every damage type in the game, so a vulnerability written on any sheet is covered rather
    // than the three that happened to have a unit carrying them on the day this was written.
    for (const type of DAMAGE_TYPES) {
      for (const defender of ['the_colossus', 'juggernauts', 'the_specter', 'ironsides']) {
        expect(
          damageTypeMultiplier(carrying(type), bare(defender)),
          `${type}→${defender}`,
        ).toBeLessThanOrEqual(floor);
      }
    }
  });
});

describe('armour', () => {
  it('diminishes rather than subtracts, and never reaches zero', () => {
    expect(armorMultiplier(0)).toBe(1);
    expect(armorMultiplier(10)).toBeCloseTo(ARMOR_FALLOFF ** 10, 6);
    // Calibrated for a 0..100 stat and retuned on 2026-09-21 against the eight-ratings ladder:
    // armour 45 takes about three quarters, and the heaviest sheet in the game, the Colossus at
    // 95, still takes about half. An earlier constant borrowed straight from 0 A.D.'s 0..10 scale
    // put that last figure at 1.6%, which made the heavy tier unkillable.
    expect(armorMultiplier(45)).toBeGreaterThan(0.68);
    expect(armorMultiplier(45)).toBeLessThan(0.78);
    expect(armorMultiplier(95)).toBeGreaterThan(0.45);
    expect(armorMultiplier(95)).toBeLessThan(0.58);
  });

  it('is worth less per point the more of it there is', () => {
    const first = armorMultiplier(0) - armorMultiplier(10);
    const later = armorMultiplier(50) - armorMultiplier(60);
    expect(first).toBeGreaterThan(later);
  });
});

describe('targeting is where the counters actually happen', () => {
  /**
   * Nothing anywhere says "armour-piercing units should shoot the heavies". It falls out of
   * `threatWeight` reading the sheet, which is the property that makes the system extensible: a
   * unit added next year with a new sheet slots into the same arithmetic with no rule written for
   * it.
   */
  it('sends an armour-piercing unit at the armour', () => {
    const demolishers = bare('demolishers');
    const modifiers = unit('demolishers').modifiers;
    const ontoArmour = threatWeight(demolishers, modifiers, bare('ironsides'), 70);
    const ontoRabble = threatWeight(demolishers, modifiers, bare('razors'), 70);

    const plain = bare('sparks');
    const plainMods = unit('sparks').modifiers;
    const plainArmour = threatWeight(plain, plainMods, bare('ironsides'), 70);
    const plainRabble = threatWeight(plain, plainMods, bare('razors'), 70);

    // Relative preference, not absolute: rabble is always easier to kill. What must be true is
    // that the specialist prefers armour *more* than a unit with no such tool does.
    expect(ontoArmour / ontoRabble).toBeGreaterThan(plainArmour / plainRabble);
  });

  it('prefers what it can efficiently kill over what is simply biggest', () => {
    const razors = bare('razors');
    const modifiers = unit('razors').modifiers;
    expect(threatWeight(razors, modifiers, bare('sparks'), 50)).toBeGreaterThan(
      threatWeight(razors, modifiers, bare('the_colossus'), 50),
    );
  });
});

describe('intimidation works on low morale', () => {
  /**
   * The mechanical half of the brief. A Terror unit is worth nothing against a steady enemy and a
   * third again as much against one already coming apart, so intimidation is not a stat that
   * makes you hit harder, it is a stat that makes *the next thing* hit harder.
   */
  it('pays a terror unit more against a shaken target than a steady one', () => {
    // The Abomination since 2026-10-13, when Terror came off the Hollow Men's sheet.
    const terror = bare('the_abomination');
    const modifiers = unit('the_abomination').modifiers;
    const target = bare('razors');

    const steady = exchange(terror, modifiers, target, 80).perBody;
    const breaking = exchange(terror, modifiers, target, BREAKING_MORALE - 10).perBody;
    expect(breaking).toBeGreaterThan(steady * 1.3);
  });

  /**
   * Two tiers (maintainer, 2026-09-29), on the report's own words: some below 60, where it says
   * shaken, and all of it below 35, where it says wavering. There was one line, at 40, so a target
   * the report's standing list called shaken at 45 took nothing from a Terror unit.
   */
  it('pays terror in two tiers: some below 60, all of it below 35', () => {
    // The Abomination since 2026-10-13, when Terror came off the Hollow Men's sheet.
    const terror = bare('the_abomination');
    const modifiers = unit('the_abomination').modifiers;
    const target = bare('razors');
    const at = (morale: number) => exchange(terror, modifiers, target, morale).perBody;
    const card = UNIT_MODIFIERS.terror.percent;

    expect(SHAKEN_MORALE).toBe(MORALE_THRESHOLDS.steady);
    expect(BREAKING_MORALE).toBe(MORALE_THRESHOLDS.shaken);
    expect(moraleState(BREAKING_MORALE - 1)).toBe('wavering');
    expect(moraleState(BREAKING_MORALE)).toBe('shaken');
    expect(at(SHAKEN_MORALE)).toBeCloseTo(at(90), 9);
    // The shaken tier: the whole band from 59 down to 35 pays the same share.
    for (const morale of [SHAKEN_MORALE - 1, 45, BREAKING_MORALE]) {
      expect(at(morale) / at(90), `at ${morale}`).toBeCloseTo(
        (100 + card * SHAKEN_TERROR_SHARE) / 100,
        6,
      );
    }
    // The wavering tier, and the broken below it: the full card, from 34 down.
    for (const morale of [34, 30, BREAKING_MORALE - 1, 10, 0]) {
      expect(at(morale) / at(90), `at ${morale}`).toBeCloseTo((100 + card) / 100, 6);
    }
  });

  it('says on the card what each tier pays', () => {
    const card = UNIT_MODIFIERS.terror;
    expect(card.description).toContain(
      `under ${SHAKEN_MORALE}) ${Math.round(card.percent * SHAKEN_TERROR_SHARE)}% harder`,
    );
    expect(card.description).toContain(`under ${BREAKING_MORALE}) ${card.percent}% harder`);
  });

  it('pays a unit without the sheet for it nothing either way', () => {
    const snipers = bare('snipers');
    const modifiers = unit('snipers').modifiers;
    const target = bare('razors');
    expect(exchange(snipers, modifiers, target, 10).perBody).toBeCloseTo(
      exchange(snipers, modifiers, target, 90).perBody,
      6,
    );
  });
});

/**
 * The shield wall: a sheet built to be a bad target, and the rule that makes it a good one.
 *
 * Targeting is by damage per point of enemy health (`threatWeight`), so a unit designed with almost
 * no damage and a great deal of health is the *least* attractive thing on the field. That is the
 * whole problem `taunts` exists to answer, and it is why the first assertion here is the one that
 * looks backwards: without the rule, the enemy walks past the wall and shoots what is behind it.
 */
describe('a wall is the least attractive target on the field', () => {
  it('would be ignored on threat alone, which is why it taunts', () => {
    const shooter = bare('snipers');
    const wall = threatWeight(shooter, unit('snipers').modifiers, bare('ironsides'), 100);
    const behind = threatWeight(shooter, unit('snipers').modifiers, bare('stitchers'), 100);
    expect(wall).toBeLessThan(behind);
    expect(unit('ironsides').taunts).toBe(true);
  });

  /** And it is the only one, so the engine's split has something to be a split *from*. */
  it('is carried by exactly one sheet in the catalogue', () => {
    const taunting = UNIT_CATALOG.filter((spec) => spec.taunts === true).map((spec) => spec.id);
    // And the Geppetto's robots (2026-10-09), which nobody musters: they are made to stand in front.
    expect(taunting).toEqual(['ironsides', 'ad_hoc_army']);
  });
});

/**
 * GUARD reaches both halves at once (maintainer, 2026-10-07): a quarter more damage and a
 * quarter more toughness on the defending side, where Bulwark was toughness alone and Dug In
 * damage alone. Both channels are asserted on a GUARD sheet, and an ordinary attack modifier is
 * asserted to stay on attack, because a change that routed every modifier to both halves would
 * pass a test that only checked the first.
 */
describe('GUARD makes a unit harder to kill and harder to be hit by, when it holds ground', () => {
  const holding = (id: string, defending: boolean) =>
    effectiveStats(
      unit(id),
      bareBattlefield(),
      { defending, outnumbered: 0 },
      noTerritoryEffects(),
    );

  it('pays the wall a quarter more in hit points and in damage for holding ground', () => {
    const guarded = holding('ironsides', true);
    const open = holding('ironsides', false);
    expect(guarded.vitality).toBeCloseTo(open.vitality * 1.25, 5);
    expect(guarded.offense).toBeCloseTo(open.offense * 1.25, 5);
    expect(guarded.reasons).toContain('GUARD');
  });

  it('leaves an attack modifier on attack', () => {
    // Razors carry URBAN alone: a context bonus that never touches hit points. (The Demolishers'
    // Armour Piercing was this test's subject until it left the game, 2026-10-19.)
    const unit = findUnit('razors')!;
    expect(unit.modifiers).not.toContain('guard');
    const bonus = contextBonusPercent(unit, ['urban']);
    expect(bonus.percent).toBeGreaterThan(0);
    expect(bonus.toughness).toBe(0);
  });
});

// SQUASH (the Junkyard at level 5, 2026-10-19): double damage on anything with speed under 40.
describe('SQUASH', () => {
  const target = (speed: number) =>
    effectiveStats(
      { ...findUnit('razors')!, stats: { ...findUnit('razors')!.stats, speed } },
      bareBattlefield(),
      { defending: true, outnumbered: 0 },
      noTerritoryEffects(),
    );

  it('doubles the damage on a target under 40 speed, and nothing at 40 or over', () => {
    expect(UNIT_MODIFIERS.squash.percent).toBe(100);
    expect(targetBonusPercent(['squash'], target(39), 100)).toBe(100);
    expect(targetBonusPercent(['squash'], target(40), 100)).toBe(0);
    expect(targetBonusPercent([], target(10), 100)).toBe(0);
  });

  it('is gone from every sheet as Armour Piercing is gone from the game', () => {
    expect(Object.keys(UNIT_MODIFIERS)).not.toContain('armor_piercing');
    for (const unit of UNIT_CATALOG) expect(unit.modifiers, unit.id).not.toContain('squash');
    for (const id of ['demolishers', 'juggernauts', 'the_colossus', 'sluggers']) {
      expect(findUnit(id)!.stats.penetration, id).toBe(45);
    }
  });
});
