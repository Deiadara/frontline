import { describe, expect, it } from 'vitest';
import { blueprintForVehicle, blueprintGateMet } from '../blueprints/index.js';
import { UNIT_CATALOG, findUnit } from '../units/index.js';
import {
  MAX_PER_VEHICLE,
  vehicleBuildSeconds,
  VEHICLES,
  VEHICLE_CLASSES,
  buildableVehicleIds,
  columnSpeed,
  effectiveVehicleSpeed,
  findVehicle,
  fleetCapacity,
  loadable,
  mergeFleets,
  removeFleet,
  vehicleInfamy,
  vehicleRefusal,
  vehicleSeats,
  machineSpeed,
  machinesOf,
  vehiclesOfClass,
  wrecked,
  type ColumnUnit,
} from './vehicles.js';
import { levelCeilingFor } from './kinds.js';

const YES = () => true;
const NO = () => false;

/**
 * A column-side sheet for a made-up unit, so these tests never depend on the roster's numbers.
 *
 * `slots` is what one of them takes off a machine's capacity, and it defaults to one so that every
 * test written before a seat was priced still reads as the head count it was written as.
 */
const walker =
  (
    speeds: Record<string, number>,
    refuses: readonly string[] = [],
    slots: Record<string, number> = {},
  ) =>
  (unitId: string): ColumnUnit => ({
    speed: speeds[unitId] ?? 0,
    rides: !refuses.includes(unitId),
    unitSlots: slots[unitId] ?? 1,
  });

/**
 * The Garage (§C).
 *
 * The rule the whole rewrite turns on is in `columnSpeed`: a machine is worth something to the
 * people **on it** and nothing at all to the yard it is parked in, and a column arrives when its
 * last people do. Every test in the first block is a different way of asking that, because the two
 * models it replaced each failed exactly one of them (a bike at home made every column in the game
 * faster; then a bike carrying two made forty walkers faster) and passed the rest.
 */

describe('the catalogue', () => {
  it('prices every machine in scrap, oil and high-quality metal and nothing else', () => {
    for (const spec of VEHICLES) {
      const priced = Object.keys(spec.cost);
      expect(priced, spec.id).toContain('scrap');
      expect(priced, spec.id).toContain('oil');
      for (const key of priced) {
        expect(['scrap', 'oil', 'highQualityMetal'], `${spec.id} prices ${key}`).toContain(key);
      }
    }
  });

  it('has every class represented and every machine in exactly one of them', () => {
    for (const kind of VEHICLE_CLASSES) {
      expect(
        VEHICLES.some((spec) => spec.class === kind),
        kind,
      ).toBe(true);
    }
  });

  it('gives every machine a real capacity and a real speed contribution', () => {
    for (const spec of VEHICLES) {
      expect(spec.capacity, spec.id).toBeGreaterThan(0);
      expect(spec.speed, spec.id).toBeGreaterThan(0);
      expect(spec.speed, spec.id).toBeLessThanOrEqual(100);
    }
  });

  /*
   * The class ladder, which is the one thing about these numbers that is a rule and not a taste.
   *
   * `vehicles.ts` opens by promising "a motorbike column is faster per unit than a truck column",
   * and for a long time the table said the opposite: the biggest truck in the game was written at
   * 28 against the bike's 22, so it outran the thing the doc used as its example of the opposite,
   * and the plated saloon at 32 beat both bikes while carrying twelve. Nothing failed, because
   * nothing asked. Every other test in this file reads its expectation out of `findVehicle`, which
   * is right for behaviour and useless here: a test derived from the table cannot catch the table
   * being wrong. These two are the independent anchor.
   */
  const fastest = (kind: (typeof VEHICLE_CLASSES)[number]): number =>
    Math.max(...vehiclesOfClass(kind).map((spec) => spec.speed));
  const slowest = (kind: (typeof VEHICLE_CLASSES)[number]): number =>
    Math.min(...vehiclesOfClass(kind).map((spec) => spec.speed));
  const biggest = (kind: (typeof VEHICLE_CLASSES)[number]): number =>
    Math.max(...vehiclesOfClass(kind).map((spec) => spec.capacity));
  const smallest = (kind: (typeof VEHICLE_CLASSES)[number]): number =>
    Math.min(...vehiclesOfClass(kind).map((spec) => spec.capacity));

  it('keeps every ground class quicker than the class that carries more than it', () => {
    // The slowest bike beats the fastest car, and the slowest car beats the fastest truck: the
    // bands do not overlap, so the trade holds whichever two machines a player is choosing between.
    expect(slowest('motorbike'), 'a car keeps up with a bike').toBeGreaterThan(fastest('car'));
    expect(slowest('car'), 'a truck keeps up with a car').toBeGreaterThan(fastest('truck'));
    // Flying is the premium: over the map rather than along it, and quicker than anything on it.
    expect(slowest('flying'), 'something on the ground outruns a flyer').toBeGreaterThan(
      fastest('motorbike'),
    );
  });

  it('makes each ground class carry more than the class that outruns it', () => {
    expect(smallest('car'), 'a bike carries as much as a car').toBeGreaterThan(
      biggest('motorbike'),
    );
    expect(smallest('truck'), 'a car carries as much as a truck').toBeGreaterThan(biggest('car'));
  });

  /**
   * Within a class, the later machine is the upgrade.
   *
   * The module says so in a sentence, "more seats and a little quicker, gated on a Garage level, a
   * blueprint and a much larger bill", and nothing asked. The cross-class ladder above was the rule
   * that broke last time; this is its neighbour, and it is the one the board's two replacements
   * (the Offie for the Dirt Runner, the Cheese Wagon for the Armoured Car) both had to satisfy. A
   * class with one machine in it passes vacuously, which is correct: there is no ladder to climb.
   */
  it('makes the later machine in a class faster, bigger and dearer than the one before it', () => {
    for (const kind of VEHICLE_CLASSES) {
      const rungs = vehiclesOfClass(kind).sort(
        (a, b) => a.requiresGarageLevel - b.requiresGarageLevel,
      );
      for (let at = 1; at < rungs.length; at += 1) {
        const below = rungs[at - 1]!;
        const above = rungs[at]!;
        expect(above.requiresGarageLevel, `${above.id} vs ${below.id}`).toBeGreaterThan(
          below.requiresGarageLevel,
        );
        expect(above.capacity, `${above.id} seats no more than ${below.id}`).toBeGreaterThan(
          below.capacity,
        );
        expect(above.speed, `${above.id} is no quicker than ${below.id}`).toBeGreaterThan(
          below.speed,
        );
        // A strict upgrade has to cost strictly more, or the earlier one has no reason to exist.
        expect(above.cost.scrap ?? 0, `${above.id} is not dearer than ${below.id}`).toBeGreaterThan(
          below.cost.scrap ?? 0,
        );
        expect(above.buildSeconds, `${above.id} is not a longer build`).toBeGreaterThan(
          below.buildSeconds,
        );
      }
    }
  });

  /**
   * The Garage page lists the catalogue in one run, in the order it is written, and what a player
   * expects that order to be is the order the Garage lets them out. Independent of the table on
   * purpose: a test that sorted the table and compared would pass whatever the table said.
   */
  it('is written in the order the Garage lets them out', () => {
    const levels = VEHICLES.map((spec) => spec.requiresGarageLevel);
    for (let at = 1; at < levels.length; at += 1) {
      expect(levels[at], VEHICLES[at]!.id).toBeGreaterThanOrEqual(levels[at - 1]!);
    }
  });

  /**
   * §D12c: every machine has a document of its own, the first bike included.
   *
   * The motorcycle used to be the deliberate exception, because Road Reavers are gated on bikes
   * being buildable and the old gate was a flat item off a shelf that restocks twice a month. A
   * document is assembled out of pages a mission drops, so the exception is not needed any more,
   * and §D12b makes the sharing explicit: one document for the machine and for the crew that
   * rides it.
   */
  it('puts every machine behind a document, the first bike included', () => {
    for (const spec of VEHICLES) {
      expect(blueprintForVehicle(spec.id)?.category, spec.id).toBe('unit');
    }
    expect(blueprintForVehicle('motorcycle')?.id).toBe('bp_motorcycle');
  });
});

describe('what a column travels at (§C3)', () => {
  it('is the walkers own pace when there is nothing to ride', () => {
    expect(columnSpeed({}, { razors: 40 }, walker({ razors: 45 }))).toBe(45);
  });

  it('has no speed at all when nobody is going', () => {
    expect(columnSpeed({ rotorcraft: 4 }, {}, walker({}))).toBe(0);
    expect(columnSpeed({ rotorcraft: 4 }, { razors: 0 }, walker({ razors: 45 }))).toBe(0);
  });

  it('is the machine when everybody is on it', () => {
    const wagon = findVehicle('armoured_car')!;
    expect(
      columnSpeed({ armoured_car: 1 }, { razors: wagon.capacity }, walker({ razors: 45 })),
    ).toBe(wagon.speed);
  });

  /*
   * The whole point of the rewrite, and the one the weighted average got wrong.
   *
   * One bike, two seats, forty walking. The old model reported 36 for that column, which is the
   * bike's own number diluted, and the forty people on foot travelled at it. They do not: two
   * people arrive early and thirty-eight walk.
   */
  it('is the slowest group, not an average, when the seats do not cover the force', () => {
    expect(columnSpeed({ motorcycle: 1 }, { razors: 40 }, walker({ razors: 45 }))).toBe(45);
  });

  it('seats the slowest walkers first, which is the only way a seat raises the column', () => {
    const wagon = findVehicle('armoured_car')!; // 30 seats.
    const force = { ironsides: 20, cyber_dogs: 20 };
    const speeds = walker({ ironsides: 22, cyber_dogs: 90 });
    /*
     * Thirty seats against forty units. Seating the twenty Ironsides and ten of the hounds leaves
     * ten hounds walking at 90, so the column moves at the wagon's 48. Seating the *hounds* first
     * would have left ten Ironsides on foot and the column at 22, which is what a naive fill order
     * produces and is measurably worse for the crew that owns the wagon.
     */
    expect(columnSpeed({ armoured_car: 1 }, force, speeds)).toBe(wagon.speed);
    // The control: the same seats against a force one unit larger than they can hold.
    expect(columnSpeed({ armoured_car: 1 }, { ironsides: 31 }, speeds)).toBe(22);
  });

  it('fills the fastest machine first, so owning a truck never slows a small column', () => {
    const rotor = findVehicle('rotorcraft')!;
    const force = { razors: rotor.capacity };
    expect(columnSpeed({ rotorcraft: 1, armoured_car: 1 }, force, walker({ razors: 45 }))).toBe(
      rotor.speed,
    );
  });

  /**
   * A seat is an offer, not an order.
   *
   * Two Cyberhounds on 90 and a Scrappy on 65 in the yard. The fill used to be unconditional, so
   * the hounds were put on the bike and the column reported 65: owning the cheapest machine in the
   * game made the fastest sheet in the game a quarter slower, and the only way to travel at the
   * pace the roster promised was to leave a bike at home. They run alongside it now.
   */
  it('never seats somebody on a machine slower than their own legs', () => {
    const bike = findVehicle('motorcycle')!;
    const speeds = walker({ cyber_dogs: 90, ironsides: 22 });
    expect(columnSpeed({ motorcycle: 1 }, { cyber_dogs: 2 }, speeds)).toBe(90);
    // Two controls on the same bike, so this cannot pass by ignoring the machine altogether: a
    // group slower than it still boards, and a group it cannot seat entirely still walks.
    expect(columnSpeed({ motorcycle: 1 }, { ironsides: 2 }, speeds)).toBe(bike.speed);
    expect(columnSpeed({ motorcycle: 1 }, { ironsides: 3 }, speeds)).toBe(22);
    // ...and the seats it does not spend on the hounds are still there for the slow group behind
    // them, which is the case a plain "skip the whole machine" would have got wrong.
    expect(columnSpeed({ motorcycle: 1 }, { cyber_dogs: 2, ironsides: 2 }, speeds)).toBe(
      bike.speed,
    );
  });

  it('wastes seats there is nobody to sit in', () => {
    const car = findVehicle('scrap_car')!;
    const wagon = findVehicle('armoured_car')!;
    // Four units against a yard that could seat fifty. Everybody rides the first car, so the pace
    // is that car's; the three cars behind it and the bus behind them are carrying air, and a
    // column is never held back by a machine nobody is in.
    expect(
      columnSpeed({ scrap_car: 4, armoured_car: 1 }, { razors: 4 }, walker({ razors: 45 })),
    ).toBe(car.speed);
    // The precondition, off the catalogue: the idle machines really are the slower ones, so this
    // is not passing because there was nothing for the answer to drop to.
    expect(wagon.speed).toBeLessThan(car.speed);
  });

  /**
   * The Colossus, and every sheet that ever carries `no_ride` after it.
   *
   * It never takes a seat whatever is in the yard, so it holds the column at its own 15 while the
   * rest of the force sits in a helicopter doing 95. That is the trait being a real cost rather
   * than a line of flavour on a card.
   */
  it('is dragged to the pace of a unit that will not ride', () => {
    const speeds = walker({ the_colossus: 15, razors: 45 }, ['the_colossus']);
    expect(columnSpeed({ heli_porter: 2 }, { the_colossus: 1, razors: 20 }, speeds)).toBe(15);
    // The control: the same column with the trait off boards it and moves at the machine.
    const rides = walker({ the_colossus: 15, razors: 45 });
    expect(columnSpeed({ heli_porter: 2 }, { the_colossus: 1, razors: 20 }, rides)).toBe(95);
  });

  it('never reports more than the fastest machine or the fastest walker', () => {
    const fastest = Math.max(...VEHICLES.map((spec) => spec.speed));
    const full = Object.fromEntries(VEHICLES.map((spec) => [spec.id, MAX_PER_VEHICLE]));
    for (const units of [1, 5, 40, 400]) {
      expect(columnSpeed(full, { razors: units }, walker({ razors: 45 }))).toBeLessThanOrEqual(
        fastest,
      );
    }
  });

  /**
   * A seat costs what a bed costs (maintainer, 2026-09-15: unit slots everywhere).
   *
   * The bug: the deploy window capped a batch by unit slots and every seating arithmetic under it
   * counted heads, so a Cheese Wagon at thirty seated thirty Ironsides on the server and ten in
   * the window that loaded them. One currency now, and these are the three shapes of it.
   */
  describe('a seat is priced in unit slots', () => {
    const wagon = findVehicle('armoured_car')!; // 30 seats.

    it('seats fewer of a heavy sheet than of a light one', () => {
      const heavy = walker({ heavy: 20 }, [], { heavy: 3 });
      // Ten fit in thirty slots and move at the bus; the eleventh walks and holds the column.
      expect(columnSpeed({ armoured_car: 1 }, { heavy: 10 }, heavy)).toBe(wagon.speed);
      expect(columnSpeed({ armoured_car: 1 }, { heavy: 11 }, heavy)).toBe(20);
      // The control, and the whole point: the same eleven at one slot each all get on.
      const light = walker({ heavy: 20 });
      expect(columnSpeed({ armoured_car: 1 }, { heavy: 11 }, light)).toBe(wagon.speed);
    });

    it('fills a machine with a mixed load up to its slots and no further', () => {
      // The maintainer's own example: thirty slots is twenty light sheets and a few heavy ones.
      const speeds = walker({ carrier: 20, heavy: 21 }, [], { carrier: 1, heavy: 3 });
      // 20 carriers (20) plus 3 heavies (9) is 29 of 30. Everybody rides.
      expect(columnSpeed({ armoured_car: 1 }, { carrier: 20, heavy: 3 }, speeds)).toBe(wagon.speed);
      // A fourth heavy asks for 32 and does not get on, so it walks at its own pace.
      expect(columnSpeed({ armoured_car: 1 }, { carrier: 20, heavy: 4 }, speeds)).toBe(21);
    });

    /**
     * The second-order bug the pricing opens, and the one a head count could never have.
     *
     * A machine used to carry nobody for exactly one reason: everybody left on foot was quicker
     * than it. So "carried nobody" meant "the rest of the yard is worth nothing" and the fill
     * stopped there. Priced in slots there is a second reason, and it is the opposite: the machine
     * is **too small** for the sheet at the front of the queue. A Scrappy at two slots in front of
     * a column of three-slot heavies carries none of them, and the Cheese Wagon parked behind it
     * has thirty. Stopping at the bike leaves a crew that owns a bus walking.
     */
    it('steps over a machine too small for the queue and loads the bigger one behind it', () => {
      const bike = findVehicle('motorcycle')!; // 2 seats, 65.
      const heavy = walker({ heavy: 20 }, [], { heavy: 3 });
      // The precondition: one of these does not fit on the bike at all, and ten fit in the bus.
      expect(bike.capacity).toBeLessThan(3);
      expect(bike.speed).toBeGreaterThan(wagon.speed);

      // Fastest first puts the bike at the head of the yard, where it carries nobody. The bus
      // behind it takes all ten, so the column is the bus and not the ten walking at 20.
      expect(columnSpeed({ motorcycle: 1, armoured_car: 1 }, { heavy: 10 }, heavy)).toBe(
        wagon.speed,
      );
      // ...and the empty bike is not what the column is waiting for either, in either direction:
      // the answer is the bus's own speed, not the bike's.
      expect(columnSpeed({ motorcycle: 1, armoured_car: 1 }, { heavy: 10 }, heavy)).not.toBe(
        bike.speed,
      );
    });

    it('still stops at the first machine nobody wants a seat on', () => {
      // The control for the rule above: a machine every remaining rider can outrun ends the yard,
      // because the machines behind it are slower still. Two Cyberhound-quick sheets, one bike.
      const quick = walker({ sprinter: 90 });
      expect(columnSpeed({ motorcycle: 1, armoured_car: 1 }, { sprinter: 2 }, quick)).toBe(90);
    });

    it('never lets a sheet claiming no slots ride for free', () => {
      const free = walker({ ghost: 10 }, [], { ghost: 0 });
      // Floored at one slot each, so thirty ride and the thirty-first walks.
      expect(columnSpeed({ armoured_car: 1 }, { ghost: wagon.capacity }, free)).toBe(wagon.speed);
      expect(columnSpeed({ armoured_car: 1 }, { ghost: wagon.capacity + 1 }, free)).toBe(10);
    });
  });

  it('caps a machine at 100 however much is added to it', () => {
    const porter = findVehicle('heli_porter')!;
    expect(effectiveVehicleSpeed(porter)).toBe(porter.speed);
    expect(effectiveVehicleSpeed(porter, 0, 3)).toBe(98);
    expect(effectiveVehicleSpeed(porter, 0, 20)).toBe(100);
    expect(effectiveVehicleSpeed(porter, 50)).toBe(100);
  });
});

/**
 * The board's rule, and the numbers it turns on, read straight off the two catalogues.
 *
 * These are the independent anchor for the rebalance: the ladder tests above only ask that the
 * table is internally consistent, and a table that was consistently wrong would pass all of them.
 */
describe('units against machines', () => {
  const speedOf = (unitId: string): number => findUnit(unitId)!.stats.speed;
  const machines = VEHICLES.filter((spec) => spec.id !== 'heli_porter');

  it('puts the Road Reavers at exactly the speed of the bike they ride', () => {
    expect(speedOf('road_reavers')).toBe(findVehicle('motorcycle')!.speed);
  });

  /** The maintainer named these: the sheets a machine is not an upgrade for. */
  it('puts the named exceptions above every machine but the Heli Porter', () => {
    const topOfTheYard = Math.max(...machines.map((spec) => spec.speed));
    for (const unitId of [
      'cyber_dogs',
      'kite_crews',
      'the_loose_end',
      'the_crimson_dancer',
      // Not the Cartographer since 2026-10-09: the maintainer set her at 70, and SHORTCUT is how
      // she gets anywhere quickly now.
      'the_specter',
    ]) {
      expect(speedOf(unitId), unitId).toBeGreaterThan(topOfTheYard);
    }
  });

  /** ...and the Heli Porter is the strongest design, so nothing on foot beats it. */
  it('leaves the Heli Porter unbeaten', () => {
    const porter = findVehicle('heli_porter')!;
    for (const unit of UNIT_CATALOG) {
      expect(unit.stats.speed, unit.id).toBeLessThanOrEqual(porter.speed);
    }
  });

  /**
   * Everybody else is slower than most of the yard, which is what makes the Garage worth building.
   *
   * The Scar is the slowest thing above a bike; a unit outside the named list that beat it would
   * be a unit the middle of the catalogue does nothing for.
   */
  it('leaves the rest of the roster slower than the Scar', () => {
    const named = new Set([
      'road_reavers',
      'cyber_dogs',
      'kite_crews',
      'the_loose_end',
      'the_crimson_dancer',
      'the_cartographer',
      'the_specter',
      // The maintainer's 60 (batch A12, 2026-10-23): a walking relay, quicker than the Scar.
      'cyphon',
    ]);
    for (const unit of UNIT_CATALOG) {
      if (named.has(unit.id)) continue;
      expect(unit.stats.speed, unit.id).toBeLessThan(findVehicle('scrap_car')!.speed);
    }
  });
});

describe('loading and unloading', () => {
  it('leaves a machine at home when there is nobody to put in it', () => {
    // Two people going, and a yard with a bike and a bus in it. The bike is the faster of the two
    // and it seats them both, so the bus stays parked rather than being marched somewhere it can be
    // destroyed for free. Fastest first is the same order `columnSpeed` seats people in, which is
    // what stops the speed quoted on the screen from being a machine that was left behind.
    const taken = loadable({ motorcycle: 1, armoured_car: 1 }, [{ unitSlots: 1, count: 2 }]);
    expect(taken).toEqual({ motorcycle: 1 });
  });

  it('takes enough to seat everybody when there is enough to take', () => {
    const taken = loadable({ armoured_car: 2 }, [{ unitSlots: 1, count: 45 }]);
    expect(fleetCapacity(taken)).toBeGreaterThanOrEqual(45);
  });

  /**
   * §C3: a machine comes only if somebody can actually get into it.
   *
   * This used to add the yard's capacities up and stop once the pool covered the unit slots going,
   * which is not how anybody boards anything. Six motorcycles at two slots each are twelve slots of
   * pool and not one seat for a Juggernaut at six, so all six were marched to the fight, carried
   * nobody, and were wrecked and paid out to the enemy as infamy for a seating plan that never
   * happened. `columnSpeed` already seated per machine and the two disagreed.
   */
  it('leaves behind machines too small for the sheets that are going', () => {
    const juggernaut = findUnit('juggernauts');
    const bike = findVehicle('motorcycle');
    if (!juggernaut || !bike) throw new Error('fixture: the catalogue moved');
    expect(
      juggernaut.unitSlots,
      'the premise: one of these does not fit on a bike',
    ).toBeGreaterThan(bike.capacity);

    const heavy = [{ unitSlots: juggernaut.unitSlots, count: 3 }];
    expect(loadable({ motorcycle: 6 }, heavy), 'six empty bikes went to the fight').toEqual({});

    // ...and a machine that can seat one of them still comes, with the bikes left at home.
    const bus = findVehicle('armoured_car')!;
    expect(bus.capacity).toBeGreaterThanOrEqual(juggernaut.unitSlots);
    expect(loadable({ motorcycle: 6, armoured_car: 1 }, heavy)).toEqual({ armoured_car: 1 });
  });

  it('adds and subtracts fleets without ever going negative', () => {
    expect(mergeFleets({ motorcycle: 2 }, { motorcycle: 1, armoured_car: 1 })).toEqual({
      motorcycle: 3,
      armoured_car: 1,
    });
    expect(removeFleet({ motorcycle: 2 }, { motorcycle: 5 })).toEqual({});
    expect(removeFleet({ motorcycle: 2 }, { motorcycle: 1 })).toEqual({ motorcycle: 1 });
  });
});

describe('losing them (§C3)', () => {
  it('wrecks nothing when everybody walked it off', () => {
    expect(wrecked({ motorcycle: 4 }, 1)).toEqual({});
  });

  it('wrecks everything when the force was wiped', () => {
    expect(wrecked({ motorcycle: 2, armoured_car: 1 }, 0)).toEqual({
      motorcycle: 2,
      armoured_car: 1,
    });
  });

  /**
   * The Rotorcraft is the cheap way into the air, and this is what it costs.
   *
   * One machine of two wrecked, and it is the fragile one whichever way round the fleet is written
   * and whichever of the two is faster. Without the fragile ordering this picks the Heli Porter,
   * because it is quicker and the order was fastest first.
   */
  it('writes off a fragile machine before a sound one at the same share', () => {
    expect(wrecked({ rotorcraft: 1, heli_porter: 1 }, 0.5)).toEqual({ rotorcraft: 1 });
    expect(wrecked({ heli_porter: 1, rotorcraft: 1 }, 0.5)).toEqual({ rotorcraft: 1 });
    expect(findVehicle('rotorcraft')!.fragile).toBe(true);
    expect(findVehicle('heli_porter')!.fragile ?? false).toBe(false);
    // Among machines that are equally sound it is still the fastest that goes first.
    expect(wrecked({ heli_porter: 1, armoured_car: 1 }, 0.5)).toEqual({ heli_porter: 1 });
  });

  it('wrecks a share of them on a mauling, rounded down so a scratch is never a write-off', () => {
    expect(wrecked({ motorcycle: 2 }, 0.5)).toEqual({ motorcycle: 1 });
    expect(wrecked({ armoured_car: 1 }, 39 / 40)).toEqual({});
  });

  it('pays the destroyer infamy equal to what the machines could carry', () => {
    const bike = findVehicle('motorcycle')!;
    const wagon = findVehicle('armoured_car')!;
    expect(vehicleInfamy({ motorcycle: 2 })).toBe(bike.capacity * 2);
    expect(vehicleInfamy({ armoured_car: 1 })).toBe(wagon.capacity);
    // The whole reason capacity is the price: a bus is a bigger thing to have destroyed.
    expect(vehicleInfamy({ armoured_car: 1 })).toBeGreaterThan(vehicleInfamy({ motorcycle: 1 }));
    expect(vehicleInfamy({})).toBe(0);
  });
});

describe('building one', () => {
  it('lets a crew with a Garage and the drawings lay down a motorcycle', () => {
    expect(vehicleRefusal('motorcycle', {}, 1, YES, YES)).toBeNull();
  });

  it('will not build a machine without the plans, whatever the Garage is at', () => {
    expect(vehicleRefusal('rotorcraft', {}, 99, NO, YES)).toBe('needs_blueprint');
    // §D12c: the first bike is no longer the exception it used to be.
    expect(vehicleRefusal('motorcycle', {}, 99, NO, YES)).toBe('needs_blueprint');
  });

  it('refuses on the yard, the Garage, the plans and the money, in that order', () => {
    expect(vehicleRefusal('motorcycle', { motorcycle: MAX_PER_VEHICLE }, 99, NO, NO)).toBe(
      'fleet_full',
    );
    expect(vehicleRefusal('rotorcraft', {}, 1, NO, NO)).toBe('garage_too_low');
    expect(vehicleRefusal('rotorcraft', {}, 99, NO, NO)).toBe('needs_blueprint');
    expect(vehicleRefusal('motorcycle', {}, 9, YES, NO)).toBe('cannot_afford');
  });

  it('asks the inventory for the machine\u2019s own document', () => {
    const held = (vehicleId: string) =>
      blueprintGateMet({ bp_rotorcraft: 1 }, 'vehicle', vehicleId);
    expect(vehicleRefusal('rotorcraft', {}, 99, held, YES)).toBeNull();
    expect(vehicleRefusal('gas_balloon', {}, 99, held, YES)).toBe('needs_blueprint');
  });

  it('does not know what a machine outside the catalogue is', () => {
    expect(vehicleRefusal('hovercraft', {}, 99, YES, YES)).toBe('unknown_vehicle');
  });

  it('reports what the yard could turn out today, which is what gates Road Reavers', () => {
    expect(buildableVehicleIds(0, YES).has('motorcycle')).toBe(false);
    expect(buildableVehicleIds(1, YES).has('motorcycle')).toBe(true);
    expect(buildableVehicleIds(1, NO).has('motorcycle')).toBe(false);
    expect(buildableVehicleIds(99, NO).has('rotorcraft')).toBe(false);
    expect(buildableVehicleIds(99, YES).has('rotorcraft')).toBe(true);
  });
});

/**
 * §B6: the yard's level is what takes time off a machine, and the Gauntlet is not (maintainer,
 * 2026-09-18).
 *
 * The Garage's role line has promised "upgrading it lowers the construction time of vehicles"
 * since the catalogue was rewritten, and until this landed it did nothing at all: `buildSeconds`
 * was a flat figure per spec and the yard's level changed neither the queue nor the screen.
 *
 * The second half is the maintainer's rule and is worth its own assertion: a machine is **built,
 * not mustered**, so the Gauntlet's muster cut must never reach it. That one is a property of the
 * server's two code paths rather than of this module, and it is asserted where they are.
 */
describe('what a yard takes off a build', () => {
  const heaviest = VEHICLES.reduce((worst, spec) =>
    spec.buildSeconds > worst.buildSeconds ? spec : worst,
  );

  it('charges the catalogue figure in a yard that has only just opened', () => {
    expect(vehicleBuildSeconds(heaviest, 0)).toBe(heaviest.buildSeconds);
  });

  it('takes more off the deeper the yard is', () => {
    const ladder = [0, 2, 5, 8, 10].map((level) => vehicleBuildSeconds(heaviest, level));
    for (let step = 1; step < ladder.length; step += 1) {
      expect(ladder[step]!, ladder.join(' -> ')).toBeLessThan(ladder[step - 1]!);
    }
  });

  it('halves the build at the Garage’s own ceiling, and never goes below a second', () => {
    // Ten levels at five points apiece: the number a player can hold in their head.
    expect(vehicleBuildSeconds(heaviest, levelCeilingFor('garage'))).toBe(
      Math.round(heaviest.buildSeconds / 2),
    );
    expect(vehicleBuildSeconds({ ...heaviest, buildSeconds: 1 }, 10)).toBeGreaterThanOrEqual(1);
  });
});

/**
 * Every machine is spoken of as a machine (maintainer, 2026-09-20).
 *
 * "Make all the vehicle titles start with THE." Four of the seven already did and three did not,
 * so a column read `Held to 48 by the Cheese Wagon` next to `Held to 45 by The Scrappy`: the same
 * sentence with the article in two different places, which is the sort of thing a player notices
 * without being able to say what is wrong.
 *
 * The rule belongs on the name rather than on the copy, and the copy had to give its own article
 * up for it: `column.ts` used to write `the ${machine.name}` and the change turned that into
 * `the The Cheese Wagon`. That is the half this test cannot see, so it is pinned next door in
 * `apps/client/src/features/battle/column.test.ts`.
 */
describe('what a machine is called', () => {
  it('names every one of them with the article', () => {
    const wrong = VEHICLES.filter((vehicle) => !vehicle.name.startsWith('The '));
    expect(wrong.map((vehicle) => vehicle.name)).toEqual([]);
  });

  it('is a precondition that there are machines to check', () => {
    expect(VEHICLES.length).toBeGreaterThan(3);
  });

  /** ...and the article is not the whole name: `The` on its own names nothing. */
  it('leaves something after the article', () => {
    for (const vehicle of VEHICLES) {
      expect(vehicle.name.slice(4).trim().length, vehicle.id).toBeGreaterThan(0);
    }
  });
});

/**
 * The Hump (maintainer, 2026-10-09): more unit slots on every machine, rounded up per machine,
 * counted through one function so every door seats the same people.
 */
describe('bigger loads', () => {
  const bike = findVehicle('motorcycle')!;
  const wagon = findVehicle('armoured_car')!;

  it('rounds each machine up, and never past what the percentage asks', () => {
    expect([bike.capacity, wagon.capacity]).toEqual([2, 30]);
    expect(vehicleSeats(wagon)).toBe(30);
    // 30 x 1.1 is 33 exactly, not the 34 a float's 33.000000000000004 would round up to.
    expect(vehicleSeats(wagon, 10)).toBe(33);
    expect(vehicleSeats(wagon, 12)).toBe(34);
    expect(vehicleSeats(wagon, 20)).toBe(36);
    // A bike at 2 slots: 2.2 rounds up to 3.
    expect(vehicleSeats(bike, 10)).toBe(3);
  });

  it('is what the fleet, the column and the loader all count', () => {
    const fleet = { motorcycle: 2, armoured_car: 1 } as const;
    expect(fleetCapacity(fleet)).toBe(34);
    expect(fleetCapacity(fleet, 10)).toBe(3 * 2 + 33);

    // Three slow walkers at one slot each: a bike seats two of them bare and three at +10%.
    const walker = (): ColumnUnit => ({ speed: 10, rides: true, unitSlots: 1 });
    const bare = columnSpeed({ motorcycle: 1 }, { slow: 3 }, walker);
    const loaded = columnSpeed({ motorcycle: 1 }, { slow: 3 }, walker, { capacityPercent: 10 });
    expect(bare).toBe(10);
    expect(loaded).toBe(bike.speed);

    const riders = [{ unitSlots: 1, count: 3 }];
    expect(loadable({ motorcycle: 2 }, riders)).toEqual({ motorcycle: 2 });
    expect(loadable({ motorcycle: 2 }, riders, 10)).toEqual({ motorcycle: 1 });
  });
});

/** The Coaling Stage (maintainer, 2026-10-09): every machine faster, and every column with it. */
describe('faster machines', () => {
  const bike = findVehicle('motorcycle')!;

  it('raises a machine`s own pace, never past the top of the scale', () => {
    expect(machineSpeed(bike)).toBe(bike.speed);
    expect(machineSpeed(bike, { speedPercent: 10 })).toBeGreaterThan(bike.speed);
    expect(machineSpeed(findVehicle('heli_porter')!, { speedPercent: 1_000 })).toBeLessThanOrEqual(
      100,
    );
  });

  it('carries the column at the faster pace, through the same function the doors use', () => {
    const walker = (): ColumnUnit => ({ speed: 10, rides: true, unitSlots: 1 });
    expect(columnSpeed({ motorcycle: 1 }, { slow: 2 }, walker)).toBe(bike.speed);
    expect(columnSpeed({ motorcycle: 1 }, { slow: 2 }, walker, { speedPercent: 10 })).toBe(
      machineSpeed(bike, { speedPercent: 10 }),
    );
    expect(machinesOf({ vehicleCapacityPercent: 12, vehicleSpeedPercent: 6 })).toEqual({
      capacityPercent: 12,
      speedPercent: 6,
    });
  });
});
