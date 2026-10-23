import { describe, expect, it } from 'vitest';
import { battlefieldFor } from '../battle/battlefield.js';
import { findLocation } from './atlas.js';
import type { LocationControl } from './control.js';
import { lampsOver, locationGroundLabels, withLamps } from './ground-labels.js';
import { envLabel, mergeLabels } from './labels.js';
import { bonusesAt, describeHoldBonus, lampsReach } from './locations.js';
import { weatherAt, weatherLabels } from './weather.js';

/**
 * Lampman's Row and the one place a location's ground is worked out (maintainer, 2026-10-09).
 */

const ROW = 'ironmouth-lampman';
const NOW = new Date('2026-10-09T12:00:00.000Z');

const at = (id: string) => {
  const location = findLocation(id);
  expect(location, id).toBeDefined();
  return location!;
};

function controlled(level: number, lit: boolean, crew = true): Map<string, LocationControl> {
  return new Map([
    [
      ROW,
      {
        locationId: ROW,
        holder: crew ? { kind: 'crew', baseId: 'keeper' } : { kind: 'looters' },
        level,
        upgradingUntil: null,
        garrison: {},
        switchedOn: !lit,
        switchedAt: null,
      },
    ],
  ]);
}

describe('what the lamps do to a list of labels', () => {
  it('lowers Dark and Foggy when lit, and a label brought to nothing is gone', () => {
    const labels = [envLabel('dark', 3), envLabel('foggy', 1), envLabel('wet', 2)];
    expect(withLamps(labels, { lit: true, tiers: 2 })).toEqual([
      envLabel('dark', 1),
      envLabel('wet', 2),
    ]);
  });

  // Out means "at least" since 2026-10-19: a label already heavier keeps its tier, never raised
  // past it and never lowered (the rule for every source that adds a label).
  it('puts them out at the reach where weaker or absent, and keeps a heavier one', () => {
    expect(withLamps([envLabel('dark', 3)], { lit: false, tiers: 2 })).toEqual([
      envLabel('dark', 3),
      envLabel('foggy', 2),
    ]);
    expect(withLamps([envLabel('dark', 1)], { lit: false, tiers: 2 })).toEqual([
      envLabel('dark', 2),
      envLabel('foggy', 2),
    ]);
    expect(withLamps([], { lit: false, tiers: 4 })).toEqual([
      envLabel('dark', 4),
      envLabel('foggy', 4),
    ]);
  });

  it('reaches a tier a level, and the whole city four tiers at level 5', () => {
    expect([1, 2, 3, 4, 5].map(lampsReach)).toEqual([
      { tiers: 1, wholeCity: false },
      { tiers: 2, wholeCity: false },
      { tiers: 3, wholeCity: false },
      { tiers: 4, wholeCity: false },
      { tiers: 4, wholeCity: true },
    ]);
    expect(describeHoldBonus(bonusesAt(at(ROW), 1)[0]!)).toContain('district');
    expect(describeHoldBonus(bonusesAt(at(ROW), 5)[0]!)).toContain('city');
  });
});

describe('the ground a location is had on', () => {
  const plain = (id: string) => mergeLabels(at(id).labels, weatherLabels(weatherAt(NOW)));

  it('is its own ground and the sky while nobody keeps the lamps', () => {
    expect(locationGroundLabels(at('ironmouth-shafts'), NOW, new Map())).toEqual(
      plain('ironmouth-shafts'),
    );
    expect(lampsOver(at('ironmouth-shafts'), controlled(3, false, false))).toEqual([]);
  });

  it('carries the lamps over the row`s district below level 5, and nowhere else', () => {
    const out = controlled(2, false);
    expect(locationGroundLabels(at('ironmouth-shafts'), NOW, out)).toEqual(
      withLamps(plain('ironmouth-shafts'), { lit: false, tiers: 2 }),
    );
    expect(locationGroundLabels(at('blockhouse-officershalt'), NOW, out)).toEqual(
      plain('blockhouse-officershalt'),
    );
  });

  it('carries them over the whole city at level 5, and not over another city', () => {
    const out = controlled(5, false);
    const far = locationGroundLabels(at('blockhouse-officershalt'), NOW, out);
    expect(far.filter((label) => label.id === 'dark' || label.id === 'foggy')).toEqual([
      envLabel('dark', 4),
      envLabel('foggy', 4),
    ]);
    const ashfall = at('steelbelt-ramp');
    expect(locationGroundLabels(ashfall, NOW, out)).toEqual(plain('steelbelt-ramp'));
  });

  it('is the ground the fight reads its dark and its frontage off', () => {
    const lit = controlled(4, true);
    const labels = locationGroundLabels(at('ironmouth-shafts'), NOW, lit);
    const field = battlefieldFor({
      locationName: 'Ventilation Shafts',
      ground: at('ironmouth-shafts'),
      at: NOW,
      labels,
    });
    expect(field.labels).toEqual(labels);
    // Any Dark less four tiers is no Dark at all, so the shafts lose the label outright and
    // with it everything the dark was worth to anybody standing there.
    expect(labels.some((label) => label.id === 'dark')).toBe(false);
  });
});

/** The Undergrid Substation (maintainer, 2026-10-19): the city's power, ON or OFF. */
describe('the Substation switched off', () => {
  const PLANT = 'undergrid-substation';
  const power = (level: number, on: boolean, crew = true): Map<string, LocationControl> =>
    new Map([
      [
        PLANT,
        {
          locationId: PLANT,
          holder: crew ? { kind: 'crew', baseId: 'keeper' } : { kind: 'looters' },
          level,
          upgradingUntil: null,
          garrison: {},
          switchedOn: !on,
          switchedAt: null,
        },
      ],
    ]);
  /** The first hour from `NOW` whose sky is (or is not) cold, so the test does not hang on a date. */
  const hourWhere = (cold: boolean): Date => {
    for (let hour = 0; hour < 24 * 60; hour += 1) {
      const when = new Date(NOW.getTime() + hour * 3_600_000);
      if (weatherLabels(weatherAt(when)).some((label) => label.id === 'cold') === cold) return when;
    }
    throw new Error(`no ${cold ? 'cold' : 'mild'} hour in sixty days`);
  };
  const dark = (labels: { id: string; tier: number }[]) =>
    labels.find((label) => label.id === 'dark')?.tier ?? 0;
  const cold = (labels: { id: string; tier: number }[]) =>
    labels.find((label) => label.id === 'cold')?.tier ?? 0;

  it('is a switch and nothing else, and is taken on', () => {
    expect(at(PLANT).bonuses).toEqual([{ kind: 'power_switch' }]);
    const ground = locationGroundLabels(at('undergrid-depot'), hourWhere(false), power(3, true));
    expect(ground).toEqual(
      locationGroundLabels(at('undergrid-depot'), hourWhere(false), new Map()),
    );
  });

  it('darkens the district at the level’s tier, and on a cold day makes it cold as well', () => {
    const mild = hourWhere(false);
    // The Old Customs Run is authored Dark II: III raises it, I leaves it where it was.
    expect(dark(locationGroundLabels(at('undergrid-customs'), mild, power(3, false)))).toBe(3);
    expect(dark(locationGroundLabels(at('undergrid-customs'), mild, power(1, false)))).toBe(2);
    expect(cold(locationGroundLabels(at('undergrid-customs'), mild, power(3, false)))).toBe(0);
    const freezing = hourWhere(true);
    const sky = cold(weatherLabels(weatherAt(freezing)));
    expect(cold(locationGroundLabels(at('undergrid-customs'), freezing, power(3, false)))).toBe(
      Math.max(sky, 3),
    );
    // Another district of the city is untouched below level 5.
    expect(dark(locationGroundLabels(at('chrome-row-regal'), mild, power(4, false)))).toBe(
      dark(locationGroundLabels(at('chrome-row-regal'), mild, new Map())),
    );
  });

  it('reaches the whole city at IV at level 5, and not another city', () => {
    const mild = hourWhere(false);
    expect(dark(locationGroundLabels(at('chrome-row-regal'), mild, power(5, false)))).toBe(4);
    expect(dark(locationGroundLabels(at('coldwater-halt-signal'), mild, power(5, false)))).toBe(
      dark(locationGroundLabels(at('coldwater-halt-signal'), mild, new Map())),
    );
  });

  it('does nothing while the looters sit on it', () => {
    const mild = hourWhere(false);
    expect(locationGroundLabels(at('undergrid-customs'), mild, power(3, false, false))).toEqual(
      locationGroundLabels(at('undergrid-customs'), mild, new Map()),
    );
  });
});
