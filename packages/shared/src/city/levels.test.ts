import { describe, expect, it } from 'vitest';
import { RESOURCE_KEYS } from '../resources.js';
import { BUILDING_KINDS, levelCeilingFor } from '../building/kinds.js';
import { storageCapacityFor } from '../building/production.js';
import { LocationControlSchema } from './control.js';
import { EVERY_LOCATION, findLocation } from './atlas.js';
import { CITY_DISTRICTS, CONTESTED_DISTRICTS, RESIDENTIAL_DISTRICTS } from './districts.js';
import {
  COMBAT_LEVEL_SCALE,
  AUTHORED_UPGRADE_NOTES,
  LATE_UPGRADE_NOTES,
  LEVEL_SCALE,
  MAX_LOCATION_LEVEL,
  UPGRADE_COST_SCALE,
  UPGRADE_MIX,
  bonusesAt,
  clampLevel,
  describeHoldBonus,
  isUpgradable,
  upgradeCost,
  upgradeNote,
} from './locations.js';

/**
 * Levels (§A4): the board-game half of a location.
 *
 * A location is a post you take, work up, and lose. The properties that make that interesting are
 * measured here: an upgrade is always worth something, an upgrade always costs more than the last
 * one, and every step of the ladder says in words what it actually did to the place. **A capture
 * keeps the level**, which is enforced where captures happen (`apps/server/src/battle/`); what
 * this file pins is the arithmetic that changes hands.
 */

const at = (id: string) => findLocation(id)!;

/** A switch, not a figure: what the holder chooses does not grow with the level. */
const SAME_AT_EVERY_LEVEL: ReadonlySet<string> = new Set([
  'bellfounders-tollingtower',
  'blockhouse-reactor',
  // The daily buy-now, the same at every level (Ashfall rework, 2026-10-17).
  'neon-docks-tideline',
]);

describe('a location at a level', () => {
  it('keeps a level inside the scale, whatever it is handed', () => {
    expect(clampLevel(0)).toBe(1);
    expect(clampLevel(1)).toBe(1);
    expect(clampLevel(99)).toBe(MAX_LOCATION_LEVEL);
    expect(clampLevel(2.7)).toBe(2);
  });

  it('has a scale entry for every level and starts at exactly its authored value', () => {
    expect(MAX_LOCATION_LEVEL).toBe(5);
    expect(LEVEL_SCALE).toHaveLength(MAX_LOCATION_LEVEL);
    expect(UPGRADE_COST_SCALE).toHaveLength(MAX_LOCATION_LEVEL - 1);
    expect(LEVEL_SCALE[0]).toBe(1);
  });

  /**
   * The ladder is five whole steps (maintainer, 2026-10-06), and the price of each is the old
   * ladder read at every second rung: the upgrade to level n costs what the upgrade to 2n did.
   *
   * Written as literals rather than read off the constants on purpose: a test that derives its
   * expectation from `LEVEL_SCALE` agrees with whatever `LEVEL_SCALE` says today, which is exactly
   * the mistake it exists to catch.
   */
  it('climbs in whole steps and prices each one off the old ladder’s even rungs', () => {
    // The last level a double step (maintainer, 2026-10-09).
    expect(LEVEL_SCALE).toEqual([1, 2, 3, 4, 6]);
    expect(UPGRADE_COST_SCALE).toEqual([4.5, 8.8, 17.2, 33.7]);

    // Arca's Chandlery is 20 oil an hour fresh, and six times that fully worked. (The Substation
    // is a switch since the Ashfall rework, 2026-10-19.)
    const oilAt = (level: number): number =>
      bonusesAt(at('candlemarket-chandlery'), level).reduce(
        (sum, b) => sum + (b.kind === 'resource' && b.resource === 'oil' ? b.perHour : 0),
        0,
      );
    expect([1, 2, 3, 4, 5].map(oilAt)).toEqual([20, 40, 60, 80, 120]);

    /*
     * The first upgrade is what the old upgrade to level 4 cost, to the plank: one mix
     * (`UPGRADE_MIX`) over the location's own figure, with the flat 10% rise of 2026-10-05
     * (`LOCATION_UPGRADE_PRICE_RISE`) on it.
     */
    expect(upgradeCost(at('steelbelt-pumps'), 1)).toEqual({
      planks: 594,
      highQualityMetal: 59,
      scrap: 178,
      oil: 238,
      caps: 119,
    });
    // ...and the last is 33.7 times the location's figure, the old upgrade to 10.
    expect(upgradeCost(at('steelbelt-pumps'), 4)?.planks).toBe(Math.round(120 * 33.7 * 1.1));
  });

  /**
   * The other half of "levels 1 to 4 do not move": every *shape* `scaledBonus` handles.
   *
   * `LEVEL_SCALE` being right is not enough on its own. A percentage, a per-hour rate, a flat
   * point and the small whole-number channels all take different paths through `scaledBonus`, and
   * the whole-number ones have a floor of their own ("one more per level") that the multiplier
   * does not reach at these sizes. Literal expectations, one per path, because a saved control row
   * at level 3 has to keep meaning what it meant.
   */
  it('runs every kind of bonus up its own ladder', () => {
    const ladder = (location: Parameters<typeof bonusesAt>[0], of: string): number[] =>
      [1, 2, 3, 4, 5].map((level) => {
        const bonus = bonusesAt(location, level).find((entry) => entry.kind === of)!;
        return 'percent' in bonus
          ? bonus.percent
          : 'flat' in bonus
            ? bonus.flat
            : 'perHour' in bonus
              ? bonus.perHour
              : // The rules carry no quantity at all: see `scaledBonus`. Nothing here ladders
                // one, so anything that reaches this arm has nothing to compare.
                0;
      });

    // A share of a fight runs the gentler combat ladder (`COMBAT_LEVEL_SCALE`): 4.75 times at
    // the top rather than six. Folded by hand since the Household Barricade, the last ground
    // paying a defence on it, took a written gate ladder (batch A11, 2026-10-23).
    expect(
      ladder(
        { bonuses: [{ kind: 'defense_percent', percent: 8 }], levelScale: COMBAT_LEVEL_SCALE },
        'defense_percent',
      ),
    ).toEqual([8, 14, 20, 26, 38]);
    // Straight multiplication, rounded: flat points and per-hour rates.
    expect(ladder({ bonuses: [{ kind: 'intimidation', flat: 6 }] }, 'intimidation')).toEqual([
      6, 12, 18, 24, 36,
    ]);
    // A group lift is half the card's figure, floored, and one more a step.
    // Folded by hand since the Command Broadcast became a Signal Source (batch A12, 2026-10-23).
    expect(
      ladder({ bonuses: [{ kind: 'officer_group', group: 'social', flat: 5 }] }, 'officer_group'),
    ).toEqual([2, 3, 4, 5, 7]);
    // The whole-number channels: one more at every step, whatever the multiplier says.
    // Folded by hand: the Drill Hall took a written ladder in batch A10 (2026-10-22).
    expect(
      ladder({ bonuses: [{ kind: 'training_sessions', flat: 1 }] }, 'training_sessions'),
    ).toEqual([1, 2, 3, 4, 6]);
    // Folded by hand since the Command Uplink, the last ground paying spy points on the
    // multiplier, went to lifting faction cards (batch A11, 2026-10-23).
    expect(ladder({ bonuses: [{ kind: 'intel', percent: 18 }] }, 'intel')).toEqual([
      18, 36, 54, 72, 108,
    ]);
    // ...and so is the Psychic Ward's old syringe count, which went to the Hollow Men (batch A10).
    expect(ladder({ bonuses: [{ kind: 'battle_stims', flat: 2 }] }, 'battle_stims')).toEqual([
      2, 4, 6, 8, 12,
    ]);
  });

  /**
   * A ladder written out beats the scale (maintainer, 2026-10-06: "30% rising to 100%"), and a
   * bonus paid only while the district is whole keeps its flag through the scaling.
   */
  it('reads a written ladder instead of the scale, level by level', () => {
    const dispensary = {
      bonuses: [{ kind: 'daily_stim' as const, percent: 30, ladder: [30, 47, 65, 82, 100] }],
    };
    expect([1, 2, 3, 4, 5].map((level) => bonusesAt(dispensary, level)[0])).toEqual(
      [30, 47, 65, 82, 100].map((percent, at) => ({
        kind: 'daily_stim',
        percent,
        ladder: [30, 47, 65, 82, 100],
        level: at + 1,
      })),
    );
    const inn = {
      bonuses: [
        {
          kind: 'unit_slots' as const,
          flat: 20,
          ladder: [20, 40, 60, 80, 100],
          whenDistrictWhole: true as const,
        },
      ],
    };
    expect(bonusesAt(inn, 3)[0]).toMatchObject({
      kind: 'unit_slots',
      flat: 60,
      whenDistrictWhole: true,
    });
    // The written figure is the figure: nothing rounds or floors it on the way out.
    const yard = {
      bonuses: [{ kind: 'training_sessions' as const, flat: 1, ladder: [0, 0, 0, 0, 1] }],
    };
    expect(bonusesAt(yard, 4)).toEqual([]);
    expect(bonusesAt(yard, 5)[0]).toMatchObject({ kind: 'training_sessions', flat: 1 });
  });

  /**
   * The rows already in the database.
   *
   * `LocationControl.level` is persisted, and `db/repos/city.ts` parses every row it reads through
   * this schema. The ceiling only ever widened, so a 3 written last week still parses; the check
   * that matters is that nothing narrowed and that the new top of the ladder is storable, because
   * a control row that fails to parse is not an error on a screen, it is the row refusing to load.
   */
  it('parses every level a row can hold, old and new', () => {
    const row = (level: number) => ({
      locationId: 'steelbelt-press',
      holder: { kind: 'unoccupied' as const },
      level,
      upgradingUntil: null,
      fortification: 0,
      fortifyingUntil: null,
      garrison: {},
    });
    for (let level = 1; level <= MAX_LOCATION_LEVEL; level += 1) {
      expect(LocationControlSchema.parse(row(level)).level, `level ${level}`).toBe(level);
    }
    expect(LocationControlSchema.safeParse(row(MAX_LOCATION_LEVEL + 1)).success).toBe(false);
    expect(LocationControlSchema.safeParse(row(0)).success).toBe(false);
  });

  /**
   * The point of pouring anything in: every level is worth strictly more than the one below.
   *
   * A door, a wall of pamphlets and a trophy hall carry no figure, and are worth their level:
   * the unit behind the door climbs its own ladder off it (`doorSteps`), the wall holds one more
   * pin, the hall pays more. Those count their stamped `level` here, and a rule arriving at a
   * level with no figure at all (the Psychic Ward's Terror at 5) counts as one thing more.
   *
   * The one exception is a flat step the maintainer wrote out: the Parade Ground's sessions and
   * Physical points are 1, 1, 1, 1, 2 and 1, 2, 3, 3, 5 (2026-10-14), so level 4 pays what 3 did.
   * A flat step is allowed only where every bonus on the location is a written ladder, and two
   * switches are the same at every level by ruling: the Tolling Tower and the Reactor Shed.
   */
  it('pays more at every level, for every location, unless a written ladder says otherwise', () => {
    for (const location of EVERY_LOCATION) {
      const { id } = location;
      // Ground that is never worked up has no ladder to climb (`isFixedGround`): a city trait is
      // worth how many you hold, and asking it to pay more at level 2 asks about a level it has
      // not got. The Signal Sources and, since 2026-10-23, the Mausoleums.
      if (!isUpgradable(location)) continue;
      for (let level = 1; level < MAX_LOCATION_LEVEL; level += 1) {
        const now = bonusesAt(location, level);
        const next = bonusesAt(location, level + 1);
        const total = (bonuses: ReturnType<typeof bonusesAt>): number =>
          bonuses.reduce((sum, bonus) => {
            const value =
              'perHour' in bonus
                ? bonus.perHour
                : 'flat' in bonus
                  ? bonus.flat
                  : 'percent' in bonus
                    ? bonus.percent
                    : 'chancePercent' in bonus
                      ? bonus.chancePercent
                      : 'pins' in bonus
                        ? bonus.pins
                        : (bonus.level ?? 1);
            return sum + value;
          }, 0);
        const written =
          SAME_AT_EVERY_LEVEL.has(id) ||
          location.bonuses.every((bonus) => bonus.ladder !== undefined);
        if (written)
          expect(total(next), `${id} level ${level + 1}`).toBeGreaterThanOrEqual(total(now));
        else expect(total(next), `${id} level ${level + 1}`).toBeGreaterThan(total(now));
      }
    }
  });

  it('is worth what the top of the scale says, fully worked against fresh', () => {
    const fresh = bonusesAt(at('candlemarket-chandlery'), 1);
    const worked = bonusesAt(at('candlemarket-chandlery'), MAX_LOCATION_LEVEL);
    const oil = (list: ReturnType<typeof bonusesAt>): number =>
      list.reduce(
        (sum, b) => sum + (b.kind === 'resource' && b.resource === 'oil' ? b.perHour : 0),
        0,
      );
    expect(oil(worked) / oil(fresh)).toBeCloseTo(LEVEL_SCALE[MAX_LOCATION_LEVEL - 1] as number, 1);
  });
});

/** Ground that can be worked up: every location but the Signal Sources (batch A12, 2026-10-23). */
const WORKED = EVERY_LOCATION.filter(isUpgradable);

describe('what an upgrade costs and what it is', () => {
  it('prices every step of the ladder and refuses one past the top', () => {
    for (const location of WORKED) {
      const { id } = location;
      for (let level = 1; level < MAX_LOCATION_LEVEL; level += 1) {
        const cost = upgradeCost(location, level);
        expect(cost, `${id} → ${level + 1}`).not.toBeNull();
        expect(Object.keys(cost ?? {}).length, `${id} → ${level + 1}`).toBeGreaterThan(0);
      }
      expect(upgradeCost(location, MAX_LOCATION_LEVEL), id).toBeNull();
      expect(upgradeNote(location, MAX_LOCATION_LEVEL), id).toBeNull();
    }
  });

  it('charges more for each one than the last', () => {
    const spend = (cost: ReturnType<typeof upgradeCost>): number =>
      RESOURCE_KEYS.reduce((sum, key) => sum + (cost?.[key] ?? 0), 0);
    for (const location of WORKED) {
      const { id } = location;
      for (let level = 1; level < MAX_LOCATION_LEVEL - 1; level += 1) {
        expect(spend(upgradeCost(location, level + 1)), `${id} @${level}`).toBeGreaterThan(
          spend(upgradeCost(location, level)),
        );
      }
    }
  });

  /**
   * The maintainer asked for this by name: an upgrade has to *say what it is*.
   *
   * "+50% oil" is a number going up. "You get the underground tanks pumping again" is a thing that
   * happened to a petrol station you own, and it is the difference between a build order and a
   * place. Every one is checked for being a sentence rather than a label.
   */
  it('says what each upgrade actually does, in the player’s words', () => {
    for (const location of WORKED) {
      const { id } = location;
      for (let level = 1; level < MAX_LOCATION_LEVEL; level += 1) {
        const note = upgradeNote(location, level) ?? '';
        expect(note.length, `${id} → ${level + 1}`).toBeGreaterThan(25);
        expect(note.trim().endsWith('.'), `${id} → ${level + 1}`).toBe(true);
      }
      // Four different things, not the same sentence four times.
      expect(new Set(location.upgrades).size, id).toBe(AUTHORED_UPGRADE_NOTES);
      const ladder = Array.from({ length: MAX_LOCATION_LEVEL - 1 }, (_, i) =>
        upgradeNote(location, i + 1),
      );
      expect(new Set(ladder).size, id).toBe(MAX_LOCATION_LEVEL - 1);
    }
  });

  /**
   * The place-specific writing is where a player meets it, and the shared ladder starts after.
   *
   * Pinned by position rather than by "some location uses it": the two tables are indexed off each
   * other in `upgradeNote`, and an off-by-one there would hand out level 5's sentence at level 6
   * without any count changing.
   */
  it('authors the first three by hand and shares the rest', () => {
    expect(LATE_UPGRADE_NOTES).toHaveLength(MAX_LOCATION_LEVEL - 1 - AUTHORED_UPGRADE_NOTES);
    for (const location of WORKED) {
      const { id } = location;
      // A Signal Source has no levels, so no notes (batch A12, 2026-10-23).
      if (location.upgrades === undefined) {
        expect(upgradeNote(location, 1), id).toBeNull();
        continue;
      }
      for (let level = 1; level <= AUTHORED_UPGRADE_NOTES; level += 1) {
        expect(upgradeNote(location, level), `${id} -> ${level + 1}`).toBe(
          location.upgrades[level - 1],
        );
      }
      for (let level = AUTHORED_UPGRADE_NOTES + 1; level < MAX_LOCATION_LEVEL; level += 1) {
        expect(upgradeNote(location, level), `${id} -> ${level + 1}`).toBe(
          LATE_UPGRADE_NOTES[level - 1 - AUTHORED_UPGRADE_NOTES],
        );
      }
    }
  });
});

describe('the city as a board', () => {
  it('is four districts a crew can live in and eight to fight over', () => {
    expect(RESIDENTIAL_DISTRICTS).toHaveLength(4);
    expect(CONTESTED_DISTRICTS).toHaveLength(8);
    expect(CITY_DISTRICTS).toHaveLength(12);
  });

  it('puts between five and eight locations in every contested district', () => {
    for (const district of CONTESTED_DISTRICTS) {
      expect(district.locations.length, district.id).toBeGreaterThanOrEqual(5);
      expect(district.locations.length, district.id).toBeLessThanOrEqual(8);
    }
  });

  /** A board with forty identical posts is a board with one post. */
  it('draws on a wide enough catalogue that no district is a copy of another', () => {
    for (const district of CONTESTED_DISTRICTS) {
      const icons = district.locations.map((location) => location.icon);
      // A district may repeat a picture (the Undergrid has two substations, deliberately) but
      // must not be mostly repeats.
      expect(new Set(icons).size, district.id).toBeGreaterThanOrEqual(icons.length - 1);
    }
    const everywhere = CONTESTED_DISTRICTS.flatMap((d) => d.locations.map((l) => l.icon));
    expect(new Set(everywhere).size).toBeGreaterThanOrEqual(30);
  });

  it('gives every location a legible bonus at every level', () => {
    for (const location of EVERY_LOCATION) {
      const { id } = location;
      for (let level = 1; level <= MAX_LOCATION_LEVEL; level += 1) {
        for (const bonus of bonusesAt(location, level)) {
          expect(describeHoldBonus(bonus), `${id}@${level}`).toBeTruthy();
        }
      }
    }
  });
});

/**
 * One mix for every location, anchored on planks (maintainer, 2026-09-22).
 *
 * The prices used to be forty-six hand-written resource bundles, mostly caps, and a level was
 * something you bought rather than something you built. Every order is now 50% planks, 5%
 * high-quality metal, 15% scrap, 20% oil and 10% caps, which is the 10 : 1 : 3 : 4 : 2 that
 * `UPGRADE_MIX` states, and the only thing a location's own entry decides is how big the order is.
 *
 * Worth holding because it is the kind of rule that rots quietly. A location added later with a
 * hand-written bundle, or a mix edited to five numbers that no longer sum to a hundred, reads
 * perfectly well and would never fail a test that only checked that upgrades get dearer.
 */
describe('what every upgrade is made of', () => {
  /** The percentages the maintainer asked for, written out rather than read off `UPGRADE_MIX`. */
  const SHARE = {
    planks: 0.5,
    highQualityMetal: 0.05,
    scrap: 0.15,
    oil: 0.2,
    caps: 0.1,
  } as const;

  it('is the ratio the mix claims, and the ratio adds up to the whole order', () => {
    expect(UPGRADE_MIX).toEqual({
      planks: 1,
      highQualityMetal: 0.1,
      scrap: 0.3,
      oil: 0.4,
      caps: 0.2,
    });
    const parts = Object.values(UPGRADE_MIX).reduce((sum, share) => sum + share, 0);
    for (const [key, share] of Object.entries(SHARE)) {
      expect(UPGRADE_MIX[key as keyof typeof UPGRADE_MIX] / parts, key).toBeCloseTo(share, 10);
    }
  });

  it('bills every location at every level in that ratio, and in nothing else', () => {
    for (const location of WORKED) {
      const { id } = location;
      for (let level = 1; level < MAX_LOCATION_LEVEL; level += 1) {
        const cost = upgradeCost(location, level);
        if (!cost) throw new Error(`${id} @${level} has no price`);
        // Five channels, always the same five. Supplies fed nine of the old bundles and are gone.
        expect(Object.keys(cost).sort(), `${id} @${level}`).toEqual(
          ['caps', 'highQualityMetal', 'oil', 'planks', 'scrap'].sort(),
        );
        expect(cost.supplies, `${id} @${level}`).toBeUndefined();
        const planks = cost.planks ?? 0;
        for (const [key, share] of Object.entries(UPGRADE_MIX)) {
          const amount = cost[key as keyof typeof cost] ?? 0;
          // Within a unit of the ratio: every channel is rounded, and the scarce one is floored
          // at 1 so that no order can quietly stop mentioning a material.
          expect(Math.abs(amount - planks * share), `${id} @${level} ${key}`).toBeLessThanOrEqual(
            1,
          );
          expect(amount, `${id} @${level} ${key}`).toBeGreaterThan(0);
        }
      }
    }
  });

  /**
   * The anchors the maintainer set: about 100 planks for a first upgrade, about 500 for the
   * dearest location's, and a final level that runs to roughly five figures.
   *
   * Bounds rather than exact numbers, because the point is the shape of the ladder and not any
   * one location's entry. A location priced at 5 planks or at 5,000 would be a typo that every other
   * test in this file would wave through.
   */
  it('opens where the maintainer put it and tops out five figures up', () => {
    // The first upgrade is 4.5 times the location's figure now (the old upgrade to level 4), so the
    // opening spread is that of the catalogue's 80 to 460 planks, times 4.95.
    const opening = WORKED.map((location) => upgradeCost(location, 1)?.planks ?? 0);
    expect(Math.min(...opening)).toBeGreaterThanOrEqual(300);
    expect(Math.max(...opening)).toBeLessThanOrEqual(3_000);

    const final = WORKED.map(
      (location) => upgradeCost(location, MAX_LOCATION_LEVEL - 1)?.planks ?? 0,
    );
    expect(Math.min(...final)).toBeGreaterThan(2_000);
    expect(Math.max(...final)).toBeLessThan(20_000);
    // A dearer kind is dearer the whole way up, which is what makes the single mix safe: the
    // catalogue's own spread is the only thing separating a Pawn Shop from a Construction Site.
    expect(Math.max(...final) / Math.min(...final)).toBeCloseTo(
      Math.max(...opening) / Math.min(...opening),
      1,
    );
  });

  /**
   * Storage is the quiet ceiling on all of this.
   *
   * An order a maxed district cannot physically hold is an order nobody can ever place, and the
   * shelf is not one number: planks get the whole bulk shelf and high-quality metal a third of
   * it, so the scarce channel can bind first even at a tenth of the timber.
   */
  it('asks for nothing a fully built district cannot hold', () => {
    const maxed = BUILDING_KINDS.map((kind) => ({
      id: kind,
      kind,
      level: levelCeilingFor(kind),
      modifications: [] as string[],
    }));
    const dearest = EVERY_LOCATION.reduce((worst, location) =>
      (upgradeCost(location, MAX_LOCATION_LEVEL - 1)?.planks ?? 0) >
      (upgradeCost(worst, MAX_LOCATION_LEVEL - 1)?.planks ?? 0)
        ? location
        : worst,
    );
    const cost = upgradeCost(dearest, MAX_LOCATION_LEVEL - 1);
    if (!cost) throw new Error('the dearest location has no top price');
    for (const key of ['planks', 'scrap', 'oil', 'highQualityMetal'] as const) {
      expect(cost[key] ?? 0, `${dearest.id} ${key}`).toBeLessThanOrEqual(
        storageCapacityFor(maxed, key),
      );
    }
  });
});
