import { describe, expect, it } from 'vitest';
import { bareBattlefield } from './battlefield.js';
import { GOOD_BOY_MORALE, cannotBeSilenced, simulate, type Stack } from './engine.js';
import { markedUnit } from './line.js';
import { findLocation, noTerritoryEffects, type TerritoryEffects } from '../city/index.js';
import { applyHoldBonus, bonusesAt, describeHoldBonus } from '../city/locations.js';
import {
  TAG_FIGURES,
  TAG_LEVEL_II,
  TAGS_WITH_LEVEL_II,
  findUnit,
  modifierTagKey,
  ruleAtLevel,
  tagLevel,
  type UnitRuleId,
} from '../units/index.js';

/**
 * A tag held twice (maintainer, 2026-10-17): the same tag from two held locations is level II,
 * its effect doubled (`units/tag-levels.ts`). GOOD BOY II off the Kennels and the Doghouse is the
 * case the ruling was written for.
 */

/** Ground held at a level, folded the way `territoryEffectsFor` folds it: with the plot named. */
const holding = (...held: [string, number][]): TerritoryEffects =>
  held.reduce(
    (into, [id, level]) =>
      bonusesAt(findLocation(id)!, level).reduce(
        (acc, bonus) => applyHoldBonus(acc, bonus, { locationId: id }),
        into,
      ),
    noTerritoryEffects(),
  );

const twice = (unitId: string, mark: UnitRuleId): TerritoryEffects => ({
  ...noTerritoryEffects(),
  unitMarks: { [unitId]: [mark] },
  tagSources: { [unitId]: { [mark]: 2 } },
});

describe('the Doghouse beside the Kennels', () => {
  it('is the Kennels on the Steelbelt: the same ladders, GOOD BOY at 5, no intimidation', () => {
    const lines = (id: string) =>
      bonusesAt(findLocation(id)!, 5).map((bonus) => describeHoldBonus(bonus));
    expect(lines('steelbelt-kennels')).toEqual(lines('bonded-row-kennels'));
    expect(holding(['steelbelt-kennels', 5]).intimidationFlat).toBe(0);
  });

  it('pays both ladders on the Cyberhounds and makes GOOD BOY level II when both are held', () => {
    const both = holding(['bonded-row-kennels', 5], ['steelbelt-kennels', 5]);
    const one = holding(['bonded-row-kennels', 5]);
    const armour = (effects: TerritoryEffects) =>
      effects.unitStatFlats
        .filter((flat) => flat.unitId === 'cyber_dogs' && flat.stat === 'armor')
        .reduce((sum, flat) => sum + flat.flat, 0);
    expect(armour(both)).toBe(2 * armour(one));
    expect(both.tagSources.cyber_dogs?.good_boy).toBe(2);
    expect(tagLevel(markedUnit(findUnit('cyber_dogs')!, both), 'good_boy')).toBe(2);
    expect(tagLevel(markedUnit(findUnit('cyber_dogs')!, one), 'good_boy')).toBe(1);
  });

  it('reads II only while both are held: below level 5 at one of them it is plain GOOD BOY', () => {
    const effects = holding(['bonded-row-kennels', 5], ['steelbelt-kennels', 4]);
    expect(tagLevel(markedUnit(findUnit('cyber_dogs')!, effects), 'good_boy')).toBe(1);
  });

  it('counts a perk’s mark as no place: II needs two held locations', () => {
    const perk = applyHoldBonus(noTerritoryEffects(), {
      kind: 'unit_mark',
      unitId: 'cyber_dogs',
      mark: 'good_boy',
    });
    const withPlace = applyHoldBonus(
      perk,
      { kind: 'unit_mark', unitId: 'cyber_dogs', mark: 'good_boy' },
      { locationId: 'bonded-row-kennels' },
    );
    expect(withPlace.tagSources.cyber_dogs?.good_boy).toBe(1);
  });
});

describe('what II doubles', () => {
  const sides = (army: Record<string, number>, territory: TerritoryEffects) =>
    simulate({
      seed: 'tag-levels',
      battlefield: bareBattlefield(),
      attacker: { name: 'A', army, defending: false, territory },
      defender: { name: 'D', army: { razors: 1 }, defending: true },
    });
  const stackOf = (stacks: Stack[], id: string) => stacks.find((stack) => stack.unit.id === id)!;

  // TAUNT and BLOWOUT opened at II in batch A12 (2026-10-23), paid by a doubling door alone.
  it('opens II for GOOD BOY, DRUNK, HOLDS THE LINE, TAUNT and BLOWOUT only: anything else stays I', () => {
    expect([...TAGS_WITH_LEVEL_II].sort()).toEqual([
      'blowout',
      'drunk',
      'good_boy',
      'stalwart',
      'taunts',
    ]);
    expect(
      tagLevel(
        markedUnit(findUnit('the_cartographer')!, twice('the_cartographer', 'perception')),
        'perception',
      ),
    ).toBe(1);
    const terror: TerritoryEffects = {
      ...noTerritoryEffects(),
      unitModifiers: { hollow_men: [{ modifier: 'terror' }] },
      tagSources: { hollow_men: { [modifierTagKey('terror')]: 2 } },
    };
    expect(
      markedUnit(findUnit('hollow_men')!, terror).modifiers.filter((id) => id === 'terror'),
    ).toHaveLength(1);
    expect(tagLevel(markedUnit(findUnit('breakers')!, twice('breakers', 'drunk')), 'drunk')).toBe(
      2,
    );
  });

  it('GOOD BOY II covers twice a dog’s own slots: ten dogs lift forty Razors, where GOOD BOY lifts twenty', () => {
    const army = { cyber_dogs: 10, razors: 40 };
    const morale = (territory: TerritoryEffects) =>
      stackOf(sides(army, territory).attacker.stacks, 'razors').effective.morale;
    const plain = morale(noTerritoryEffects());
    const once = {
      ...noTerritoryEffects(),
      unitMarks: { cyber_dogs: ['good_boy' as const] },
    };
    // Twenty of forty covered at +10, all forty at +20.
    expect(morale(once)).toBeCloseTo(plain + (GOOD_BOY_MORALE * 20) / 40, 9);
    expect(morale(twice('cyber_dogs', 'good_boy'))).toBeCloseTo(plain + 2 * GOOD_BOY_MORALE, 9);
  });

  it('GOOD BOY II lifts each covered Rabble unit by +20, twice the +10', () => {
    const army = { cyber_dogs: 10, razors: 20 };
    const morale = (territory: TerritoryEffects) =>
      stackOf(sides(army, territory).attacker.stacks, 'razors').effective.morale;
    const plain = morale(noTerritoryEffects());
    const once = {
      ...noTerritoryEffects(),
      unitMarks: { cyber_dogs: ['good_boy' as const] },
    };
    expect(morale(once)).toBe(plain + GOOD_BOY_MORALE);
    expect(morale(twice('cyber_dogs', 'good_boy'))).toBe(plain + 2 * GOOD_BOY_MORALE);
  });

  it('HOLDS THE LINE II cannot be silenced; plain HOLDS THE LINE can', () => {
    const ironsides = (territory: TerritoryEffects) =>
      stackOf(sides({ ironsides: 3 }, territory).attacker.stacks, 'ironsides');
    const once = { ...noTerritoryEffects(), unitMarks: { ironsides: ['stalwart' as const] } };
    expect(cannotBeSilenced(ironsides(once))).toBe(false);
    expect(cannotBeSilenced(ironsides(twice('ironsides', 'stalwart')))).toBe(true);
  });

  it('defines every doubled figure as twice the first, or the deeper share, and names each II', () => {
    expect(TAG_FIGURES.goodBoyCover).toEqual([1, 2]);
    expect(TAG_FIGURES.safeDistanceCost).toEqual([2, 4]);
    expect(TAG_FIGURES.safeDistanceReach).toEqual([50, 70]);
    expect(TAG_FIGURES.drunkPercent).toEqual([10, 20]);
    expect(TAG_FIGURES.goodBoyMorale).toEqual([10, 20]);
    expect(TAG_FIGURES.perceptionShare).toEqual([0.5, 0.25]);
    expect(TAG_FIGURES.radioactiveShare).toEqual([1, 2]);
    for (const rule of Object.keys(TAG_LEVEL_II) as UnitRuleId[]) {
      expect(ruleAtLevel(rule, 2).label.endsWith(' II'), rule).toBe(true);
      expect(ruleAtLevel(rule, 1).label.endsWith(' II'), rule).toBe(false);
    }
    expect(ruleAtLevel('good_boy', 2).label).toBe('Good Boy II');
  });
});
