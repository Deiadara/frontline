import { describe, expect, it } from 'vitest';
import { findUnit, describeRequirement, unitsUnlockedByLocation } from '../index.js';
import { bareBattlefield } from './battlefield.js';
import { effectiveStats } from './effects.js';
import { findLocation, noTerritoryEffects, type TerritoryEffects } from '../city/index.js';
import { applyHoldBonus, bonusesAt } from '../city/locations.js';
import { UNIT_CATALOG, UNIT_MODIFIERS, UNIT_RULES } from '../units/index.js';

/** Telemetry Hill, batch 12 (maintainer, 2026-10-09): four locations that each do one thing. */

const field = bareBattlefield();
const side = { defending: false, outnumbered: 0 };

const holding = (id: string, level: number): TerritoryEffects =>
  bonusesAt(findLocation(id)!, level).reduce(
    (into, bonus) => applyHoldBonus(into, bonus),
    noTerritoryEffects(),
  );
const kindsAt = (id: string, level: number): string[] =>
  bonusesAt(findLocation(id)!, level).map((bonus) => bonus.kind);

describe('the Uplink Farm', () => {
  it('lifts four skills on every officer, 5 to 10, and does nothing else', () => {
    expect(kindsAt('telemetry-hill-uplink', 5)).toEqual([
      'officer_skill',
      'officer_skill',
      'officer_skill',
      'officer_skill',
    ]);
    expect(
      [1, 2, 3, 4, 5].map((level) => holding('telemetry-hill-uplink', level).officerSkillFlat),
    ).toEqual(
      [5, 6, 7, 8, 10].map((n) => ({ signals: n, cryptography: n, cybernetics: n, navigation: n })),
    );
  });

  it('no longer opens what a satellite uplink opens', () => {
    expect(unitsUnlockedByLocation('telemetry-hill-uplink')).toEqual([]);
  });
});

describe('the Repeater Mast', () => {
  const kites = findUnit('kite_crews')!;

  it('is one of the Kite Crews’ requirements, beside their structures', () => {
    const mast = kites.requires.find((need) => need.kind === 'place');
    expect(mast).toEqual({ kind: 'place', locationId: 'telemetry-hill-repeater' });
    expect(describeRequirement(mast!)).toBe('Hold Repeater Mast in Telemetry Hill');
    expect(kites.requires.filter((need) => need.kind === 'building')).toHaveLength(3);
  });

  // ROOFTOP at level 5 left the game on 2026-10-19 (batch A9).
  it('lends them +30 damage and vitality a level, 30 to 180, and nothing else', () => {
    const bare = effectiveStats(kites, field, side, noTerritoryEffects());
    const offense = bare.offense / kites.stats.offense;
    const vitality = bare.vitality / kites.stats.vitality;
    expect(
      [1, 2, 3, 4, 5].map((level) => {
        const held = effectiveStats(kites, field, side, holding('telemetry-hill-repeater', level));
        return [
          Math.round(held.offense / offense - kites.stats.offense),
          Math.round(held.vitality / vitality - kites.stats.vitality),
        ];
      }),
    ).toEqual([
      [30, 30],
      [60, 60],
      [90, 90],
      [120, 120],
      [180, 180],
    ]);
    expect(holding('telemetry-hill-repeater', 5).unitMarks).toEqual({});
  });

  it('has no ROOFTOP anywhere: not on a sheet, not a rule, not a modifier', () => {
    expect(kites.modifiers).toEqual(['open_field', 'tracking']);
    expect('rooftop' in UNIT_MODIFIERS).toBe(false);
    expect('rooftop' in UNIT_RULES).toBe(false);
    for (const unit of UNIT_CATALOG) expect('rooftop' in unit, unit.id).toBe(false);
  });
});

describe('the Quiet Room', () => {
  it('cuts drill time 2.5% a level to 10%, and adds a session a day at level 5 alone', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) => holding('telemetry-hill-quiet', level).trainingTimePercent),
    ).toEqual([2.5, 5, 7.5, 10, 10]);
    expect(
      [1, 2, 3, 4, 5].map((level) => holding('telemetry-hill-quiet', level).extraTrainingSessions),
    ).toEqual([0, 0, 0, 0, 1]);
    expect(new Set(kindsAt('telemetry-hill-quiet', 5))).toEqual(
      new Set(['training_time', 'training_sessions']),
    );
  });
});

describe('Hilltop Lodge', () => {
  it('is the lodge by name and by id, and pays beds alone: 80, 110, 140, 170, 230', () => {
    const lodge = findLocation('telemetry-hill-lodge')!;
    expect(lodge.name).toBe('Hilltop Lodge');
    expect(findLocation('telemetry-hill-pirate')).toBeUndefined();
    expect(
      [1, 2, 3, 4, 5].map((level) => holding('telemetry-hill-lodge', level).unitSlotBonus),
    ).toEqual([80, 110, 140, 170, 230]);
    expect(kindsAt('telemetry-hill-lodge', 5)).toEqual(['unit_slots']);
    expect(holding('telemetry-hill-lodge', 5).intimidationFlat).toBe(0);
  });
});
