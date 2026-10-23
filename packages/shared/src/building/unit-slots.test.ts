import { describe, expect, it } from 'vitest';
import {
  CITY_LOCATIONS,
  MAX_LOCATION_LEVEL,
  bonusesAt,
  findDistrict,
  noTerritoryEffects,
  territoryEffectsFor,
} from '../city/index.js';
import { UNIT_CATALOG, findUnit } from '../units/index.js';
import { HOUSING_BASE, unitSlotCapacity } from './production.js';
import {
  UNIT_SLOTS_PER_DIFFICULTY,
  UNIT_SLOTS_PER_LOCATION_LEVEL,
  districtUnitSlotCapacity,
  unitSlotCostOf,
  unitSlotDraw,
  unitSlotsForHolding,
} from './unit-slots.js';
import type { Building } from './state.js';

const build = (kind: Building['kind'], level: number): Building => ({
  id: `b-${kind}`,
  kind,
  level,
  modifications: [],
});

const noGround = noTerritoryEffects();

describe('what a district can house (§A1)', () => {
  it('houses somebody with nothing built at all', () => {
    expect(districtUnitSlotCapacity([], noGround)).toBe(HOUSING_BASE);
    expect(HOUSING_BASE).toBeGreaterThan(0);
  });

  it('rises with the Quarters, every level of them', () => {
    let last = districtUnitSlotCapacity([], noGround);
    for (const level of [1, 5, 10, 20]) {
      const next = districtUnitSlotCapacity([build('quarters', level)], noGround);
      expect(next, `quarters ${level}`).toBeGreaterThan(last);
      last = next;
    }
  });

  it('adds whatever the ground is worth, on top of the buildings', () => {
    const built = [build('quarters', 6)];
    expect(districtUnitSlotCapacity(built, { unitSlotBonus: 60 })).toBe(
      unitSlotCapacity(built) + 60,
    );
  });

  /** A negative fold would be a way to *lose* beds by holding ground. Floored, not trusted. */
  it('never lets a negative ground figure take beds away', () => {
    expect(districtUnitSlotCapacity([], { unitSlotBonus: -500 })).toBe(HOUSING_BASE);
  });

  /**
   * §B5, retuned 2026-10-23: taking a location is worth ten people a point of its district's
   * difficulty, and a few locations are worth a good deal more on top.
   */
  it('pays by the district`s difficulty for any location held, and more where people live', () => {
    expect(held(PLAIN.id)).toBe(BASE_BEDS);
    expect(held(CAMP.id)).toBeGreaterThan(BASE_BEDS);
  });

  /**
   * The same block is worth more inside the compound than on the waterfront.
   *
   * The whole point of the retune, and the one assertion that fails if the fold goes back to a
   * flat figure: the Docks at difficulty 1 pay a tenth of what the CCS at 10 pays for the same
   * act of holding a block. Read off two real districts rather than the constant alone, so a
   * location authored into the wrong district is caught here too.
   */
  it('pays ten a point of difficulty, so hard ground houses more', () => {
    expect(UNIT_SLOTS_PER_DIFFICULTY).toBe(10);
    expect(unitSlotsForHolding(findDistrict('neon-docks')!)).toBe(10);
    expect(unitSlotsForHolding(findDistrict('ccs')!)).toBe(100);
    const docks = CITY_LOCATIONS.find((one) => one.districtId === 'neon-docks' && plain(one))!;
    const compound = CITY_LOCATIONS.find((one) => one.districtId === 'ccs' && plain(one))!;
    expect(held(compound.id)).toBe(held(docks.id) * 10);
  });

  /**
   * §A4: the beds for holding are for the block, and every level above the first adds seven more.
   *
   * The two are separate terms on purpose. If the holding beds scaled, holding a fresh location
   * would be worth less than it is today and every existing crew's ceiling would move under them;
   * if the per-level beds were folded into them, forty fresh locations would house as many people
   * as one worked one. Written as literals so a retune of either constant has to come past here.
   */
  it('adds seven beds a step on top of the holding beds, and nothing at level one', () => {
    // Seven since the ladder went to five levels (2026-10-06); the last level is a double step
    // (2026-10-09), so 35 of them at the top.
    expect(UNIT_SLOTS_PER_LOCATION_LEVEL).toBe(7);
    expect(held(PLAIN.id, 1)).toBe(BASE_BEDS);
    expect(held(PLAIN.id, 2)).toBe(BASE_BEDS + 7);
    expect(held(PLAIN.id, 4)).toBe(BASE_BEDS + 21);
    expect(held(PLAIN.id, MAX_LOCATION_LEVEL)).toBe(BASE_BEDS + 35);
  });

  /**
   * §A4: a location that houses people scales *that* separately, on the ordinary bonus curve.
   *
   * The Fence Camp's own 50 is a hold bonus like any other and goes up with `LEVEL_SCALE`, so at
   * the ceiling, six times over with the double last step, it is 300. The beds for holding the
   * block underneath it do not move with the level, and the per-level beds are the same seven a
   * Scrap Press gets. Three terms, three curves, and the sum is checked against the parts so a
   * change to any one of them cannot hide inside the total.
   */
  it('scales a housing location on its own curve, over and above the other two terms', () => {
    const own = (level: number): number =>
      bonusesAt(CAMP, level).reduce(
        (sum, bonus) => sum + (bonus.kind === 'unit_slots' ? bonus.flat : 0),
        0,
      );
    // The Barges' written ladder since the Ashfall rework (2026-10-17): 30, 50, 70, 90, 130.
    expect([own(1), own(4), own(MAX_LOCATION_LEVEL)]).toEqual([30, 90, 130]);

    // The Barges are in the Docks, difficulty 1, so the beds for holding them are ten.
    expect(held(CAMP.id, 1)).toBe(40);
    expect(held(CAMP.id, 4)).toBe(121);
    expect(held(CAMP.id, MAX_LOCATION_LEVEL)).toBe(175);
    for (const level of [1, 4, MAX_LOCATION_LEVEL]) {
      expect(held(CAMP.id, level), `level ${level}`).toBe(held(PLAIN.id, level) + own(level));
    }
  });
});

/** The Moored Barges, a camp that houses people. */
const CAMP = CITY_LOCATIONS.find((location) => location.id === 'neon-docks-barges')!;
/** Whether a location pays no beds of its own, so only the two flat terms are in play. */
const plain = (location: (typeof CITY_LOCATIONS)[number]): boolean =>
  !location.bonuses.some((bonus) => bonus.kind === 'unit_slots');
const PLAIN = CITY_LOCATIONS.find(plain)!;
/** What holding `PLAIN`'s block is worth, by its district's difficulty (2026-10-23). */
const BASE_BEDS = unitSlotsForHolding(findDistrict(PLAIN.districtId)!);

/** What one location held at `level`, and nothing else, is worth in beds. */
const held = (locationId: string, level = 1): number =>
  territoryEffectsFor(
    'mine',
    CITY_LOCATIONS,
    new Map([
      [
        locationId,
        {
          locationId,
          holder: { kind: 'crew' as const, baseId: 'mine' },
          level,
          upgradingUntil: null,
          fortification: 0,
          fortifyingUntil: null,
          garrison: {},
        },
      ],
    ]),
  ).unitSlotBonus;

describe('who is drawing on it', () => {
  const crew = {
    commanders: [{ id: 'o1' }, { id: 'o2' }],
    army: { razors: 6, juggernauts: 2 },
    musterQueue: [],
    fleet: {},
  };

  /**
   * §A1 as the maintainer rewrote it on 2026-09-15: everything the crew keeps is in one pool.
   *
   * The army and the bench at their slots, the officers at one bed each, the yard at one bed each.
   * Written as the sum of its four parts rather than as a literal, so a retune of any one term
   * cannot hide inside the total.
   */
  it('charges the army, the bench, the officers and the yard, all four', () => {
    const draw = unitSlotDraw(crew);
    expect(draw.officers).toBe(2);
    expect(draw.army).toBe(6 * unitSlotCostOf('razors') + 2 * unitSlotCostOf('juggernauts'));
    expect(draw.total).toBe(draw.officers + draw.army + draw.mustering + draw.fleet);
  });

  /** One bed each, whoever they are: an officer is one person whatever their sheet says. */
  it('charges one bed for every officer on the books', () => {
    const none = unitSlotDraw({ ...crew, commanders: [] });
    expect(crew.commanders.length).toBe(2);
    expect(unitSlotDraw(crew).total - none.total).toBe(2);
  });

  /**
   * One bed each, whichever machine: the Heli Porter seats twelve and the Scrappy seats two, and
   * the yard has to find room for one thing either way.
   */
  it('charges one bed for every machine in the yard, whatever it seats', () => {
    const empty = unitSlotDraw(crew).total;
    expect(unitSlotDraw({ ...crew, fleet: { motorcycle: 3 } }).total - empty).toBe(3);
    expect(unitSlotDraw({ ...crew, fleet: { heli_porter: 1 } }).total - empty).toBe(1);
    expect(unitSlotDraw({ ...crew, fleet: { motorcycle: 2, heli_porter: 1 } }).total - empty).toBe(
      3,
    );
  });

  /** Ground is not a hiding place: a garrison three districts away is still somebody you feed. */
  it('counts a garrison standing out in the city', () => {
    const home = unitSlotDraw(crew);
    const away = unitSlotDraw({ ...crew, garrison: { razors: 4 } });
    expect(away.army - home.army).toBe(4 * unitSlotCostOf('razors'));
  });

  it('is worth nothing for a unit id nothing answers to', () => {
    expect(unitSlotCostOf('a_unit_that_was_retired')).toBe(0);
  });
});

/**
 * A machine ordered onto the units' bench is housed from the moment it is ordered.
 *
 * The bench builds both since 2026-09-15, so a machine spends time in the queue the way a unit
 * does. It has to be charged there or the pool would say there was room right up to the read that
 * delivered it, which is the same defect `unitSlotsQueued` was written to close for units. Charged
 * once, not twice: what is on the bench is `count - delivered`, and what has landed is in the yard.
 */
describe('a machine on the bench', () => {
  const order = (unitId: string, count: number, delivered: number) => ({
    id: `order-${unitId}`,
    unitId,
    count,
    delivered,
    startedAt: '2026-09-15T12:00:00.000Z',
    durationSeconds: 1800,
    paid: {},
  });

  it('takes its bed at order time, and hands it to the yard on delivery', () => {
    const queued = unitSlotDraw({
      commanders: [],
      army: {},
      musterQueue: [order('motorcycle', 1, 0)],
      fleet: {},
    });
    expect(queued.mustering).toBe(1);
    expect(queued.fleet).toBe(0);

    const landed = unitSlotDraw({
      commanders: [],
      army: {},
      musterQueue: [],
      fleet: { motorcycle: 1 },
    });
    expect(landed.mustering).toBe(0);
    expect(landed.fleet).toBe(1);
    expect(landed.total).toBe(queued.total);
  });

  /**
   * A batch counts what is still owed, not what was ordered.
   *
   * `/garage/build` writes orders of one today, so this is a guard rather than a live case: the day
   * the bench takes a batch of machines, reading `count` would charge the delivered part twice,
   * once in the yard and once here. That is exactly the defect `unitSlotsQueued` closed for units,
   * and it is cheaper to pin now than to find later.
   */
  it('charges a part-delivered batch for what is still owed', () => {
    const draw = unitSlotDraw({
      commanders: [],
      army: {},
      musterQueue: [order('motorcycle', 4, 1)],
      fleet: { motorcycle: 1 },
    });
    expect(draw.mustering, 'three still owed').toBe(3);
    expect(draw.fleet, 'one handed over').toBe(1);
    expect(draw.total, 'four beds for four machines, not five').toBe(4);
  });

  /** The bench holds units and machines at once, and each is counted on its own terms. */
  it('counts units at their slots and machines at one, in the same queue', () => {
    const razors = findUnit('razors');
    if (!razors) throw new Error('fixture: no razors');
    const draw = unitSlotDraw({
      commanders: [],
      army: {},
      musterQueue: [order('razors', 4, 0), order('scrap_car', 1, 0)],
      fleet: {},
    });
    expect(draw.mustering).toBe(4 * razors.unitSlots + 1);
  });
});

/**
 * The board's design rule for the merged pool, as an assertion rather than an intention.
 *
 * "If something is five times as strong as another unit, it might take up four times the
 * unit slots, giving it an advantage." So the heavy end of the roster has to be *efficient* per
 * bed, or a maxed district is an ocean of Razors and nothing else. Strength is taken as the crude
 * product a fight actually turns on: how hard it hits and how long it stands.
 */
describe('what a unit costs against the pool (§A1)', () => {
  const strength = (id: string): number => {
    const unit = findUnit(id)!;
    return unit.stats.offense * unit.stats.vitality;
  };
  const perBed = (id: string): number => strength(id) / unitSlotCostOf(id);

  it('pays a heavy unit more strength per bed than the cheapest thing on the street', () => {
    expect(perBed('juggernauts')).toBeGreaterThan(perBed('razors'));
    expect(perBed('the_colossus')).toBeGreaterThan(perBed('razors'));
  });

  it('holds across the roster: nothing in the catalogue is free, and the trend is upward', () => {
    for (const unit of UNIT_CATALOG) {
      expect(unitSlotCostOf(unit.id), unit.id).toBeGreaterThan(0);
    }
    const rabble = UNIT_CATALOG.filter((unit) => unit.tier === 'rabble');
    const legends = UNIT_CATALOG.filter((unit) => unit.tier === 'legendary');
    const mean = (units: typeof UNIT_CATALOG) =>
      units.reduce((total, unit) => total + perBed(unit.id), 0) / units.length;
    expect(mean(legends)).toBeGreaterThan(mean(rabble));
  });
});

/**
 * A batch that is halfway home is counted once, not twice.
 *
 * `splitDueMuster` hands a batch over one unit at a time and leaves the order on the bench with
 * `delivered` moved up and `count` unchanged. Each delivered unit joins `base.army`, so reading the
 * whole `count` here counted the delivered part in both places. The peak over-count is one unit
 * short of the whole batch, and the total is what gates further orders and what the roster prints
 * as free beds.
 */
describe('a muster batch that is part way home', () => {
  const razors = findUnit('razors');
  if (!razors) throw new Error('fixture: no razors');

  const order = (count: number, delivered: number) => ({
    id: 'order-1',
    unitId: 'razors',
    count,
    delivered,
    startedAt: '2026-08-14T12:00:00.000Z',
    durationSeconds: 1000,
    paid: {},
  });

  it('counts only what has still to arrive', () => {
    const draw = (delivered: number, arrived: number) =>
      unitSlotDraw({
        commanders: [],
        army: arrived === 0 ? {} : { razors: arrived },
        musterQueue: [order(10, delivered)],
        fleet: {},
      });

    // Nothing delivered: the whole batch is still owed.
    expect(draw(0, 0).total).toBe(10 * razors.unitSlots);
    // Four landed: four in the army, six still owed, and the total has not moved.
    expect(draw(4, 4).total).toBe(10 * razors.unitSlots);
    // Nine landed, which is where the old expression peaked at 19 for ten units.
    expect(draw(9, 9).total).toBe(10 * razors.unitSlots);
  });

  it('never charges a crew more than the batch it ordered', () => {
    for (let delivered = 0; delivered <= 50; delivered++) {
      const draw = unitSlotDraw({
        commanders: [],
        army: delivered === 0 ? {} : { razors: delivered },
        musterQueue: [order(50, delivered)],
        fleet: {},
      });
      expect(draw.total, `${delivered} delivered`).toBe(50 * razors.unitSlots);
    }
  });
});
