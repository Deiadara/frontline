import { describe, expect, it } from 'vitest';
import { findLocation, noTerritoryEffects, type TerritoryEffects } from '../city/index.js';
import { envLabel } from '../city/labels.js';
import { applyHoldBonus, bonusesAt } from '../city/locations.js';
import { bareBattlefield } from './battlefield.js';
import { simulate } from './engine.js';
import { scarecrowTier, withScarecrow } from './scarecrow.js';

/**
 * SCARECROW (the Quiet Ward at level 5, maintainer 2026-10-19): the fight's ground turns Eerie by
 * how many Twins stand on a side, allies' counted, and never lowers what the ground had.
 */

const ward = (level: number): TerritoryEffects =>
  bonusesAt(findLocation('annexes-ward')!, level).reduce(
    (into, bonus) => applyHoldBonus(into, bonus, { locationId: 'annexes-ward' }),
    noTerritoryEffects(),
  );
const eerie = (labels: readonly { id: string; tier: number }[]) =>
  labels.find((label) => label.id === 'eerie')?.tier ?? 0;

describe('SCARECROW', () => {
  it('lays Eerie I at 10 Twins, II at 50, III at 200, IV at 500, and nothing below 10', () => {
    const rules = ward(5);
    expect(
      [9, 10, 49, 50, 199, 200, 499, 500].map((n) => scarecrowTier({ the_twins: n }, rules)),
    ).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
    // Not before the Ward is at 5, and not for anybody but the tagged units.
    expect(scarecrowTier({ the_twins: 500 }, ward(4))).toBe(0);
    expect(scarecrowTier({ razors: 500 }, rules)).toBe(0);
  });

  it('never lowers an Eerie the ground already had', () => {
    const haunted = { ...bareBattlefield(), labels: [envLabel('eerie', 3)] };
    const laid = withScarecrow(haunted, [{ army: { the_twins: 10 }, rules: ward(5) }]);
    expect(eerie(laid.labels)).toBe(3);
    const raised = withScarecrow(haunted, [{ army: { the_twins: 500 }, rules: ward(5) }]);
    expect(eerie(raised.labels)).toBe(4);
  });

  it('is the ground the fight is had on', () => {
    const fight = simulate({
      seed: 'scarecrow',
      battlefield: bareBattlefield(),
      attacker: { name: 'A', army: { the_twins: 50 }, defending: false, territory: ward(5) },
      defender: { name: 'D', army: { razors: 40 }, defending: true },
    });
    expect(eerie(fight.battlefield.labels)).toBe(2);
    const plain = simulate({
      seed: 'scarecrow',
      battlefield: bareBattlefield(),
      attacker: { name: 'A', army: { the_twins: 50 }, defending: false, territory: ward(4) },
      defender: { name: 'D', army: { razors: 40 }, defending: true },
    });
    expect(eerie(plain.battlefield.labels)).toBe(0);
  });
});
