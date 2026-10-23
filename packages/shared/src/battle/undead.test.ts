import { describe, expect, it } from 'vitest';
import { findLocation, noTerritoryEffects, type TerritoryEffects } from '../city/index.js';
import { applyHoldBonus, bonusesAt } from '../city/locations.js';
import { UNIT_RULES, type Army } from '../units/index.js';
import { bareBattlefield } from './battlefield.js';
import { UNDEAD_FLOOR, simulate } from './engine.js';
import { narrate } from './report.js';

/**
 * UNDEAD, Frankenstein's Lab at level 5 (maintainer, 2026-10-19): the Abomination rises again at
 * half its vitality and half its damage, halving each time, until a rise would leave it under 100;
 * standing at the end, it counts as never having fallen.
 */

const LAB = 'undergrid-frankenstein';
const lab = (level: number): TerritoryEffects =>
  bonusesAt(findLocation(LAB)!, level).reduce(
    (into, bonus) => applyHoldBonus(into, bonus, { locationId: LAB }),
    noTerritoryEffects(),
  );

function fight(level: number, enemy: Army, seed = 'undead-0') {
  return simulate({
    seed,
    battlefield: bareBattlefield(),
    attacker: { name: 'A', army: { the_abomination: 1 }, defending: false, territory: lab(level) },
    defender: { name: 'D', army: enemy, defending: true },
  });
}

describe('UNDEAD', () => {
  it('is handed to the Abomination at level 5 and not before', () => {
    expect(lab(4).unitMarks.the_abomination ?? []).not.toContain('undead');
    expect(lab(5).unitMarks.the_abomination).toContain('undead');
    expect(UNIT_RULES.undead.label).toBe('Undead');
  });

  it('rises once at half, and standing at the end it is no loss and the log says so', () => {
    const won = fight(5, { snipers: 10 });
    const abomination = won.attacker.stacks[0]!;
    // 700 on the sheet and 600 off the lab: 1300, so the first rise is 650.
    expect(abomination.risen).toEqual([650]);
    expect(abomination.alive).toBe(1);
    expect(abomination.started - abomination.alive).toBe(0);
    expect(narrate(won, [])).toContainEqual(
      expect.stringMatching(
        /^Round \d+: The Abomination fell and rose again, with 650 vitality\.$/,
      ),
    );
  });

  it('halves each time and stays down once a rise would be under 100', () => {
    const buried = fight(5, { snipers: 40 });
    const abomination = buried.attacker.stacks[0]!;
    const risen = abomination.risen ?? [];
    expect(risen.length).toBeGreaterThan(1);
    risen.forEach((vitality, at) => {
      expect(vitality).toBe(1300 / 2 ** (at + 1));
      expect(vitality).toBeGreaterThanOrEqual(UNDEAD_FLOOR);
    });
    expect(abomination.alive).toBe(0);
    expect(risen.at(-1)! / 2).toBeLessThan(UNDEAD_FLOOR);
  });

  it('does not rise at all without the tag', () => {
    const plain = fight(4, { snipers: 40 });
    expect(plain.attacker.stacks[0]!.risen).toBeUndefined();
    expect(plain.attacker.stacks[0]!.alive).toBe(0);
  });
});
