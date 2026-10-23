import { describe, expect, it } from 'vitest';
import type { PartialResources } from '../resources.js';
import { RESOURCE_CAP_VALUE } from '../market/offers.js';
import {
  BUILDING_CATALOG,
  BUILDING_MAX_LEVEL,
  levelCeilingFor,
  VEHICLE_IDS,
  type Building,
} from '../building/index.js';
import { BLUEPRINTS, blueprintForUnit } from '../blueprints/index.js';
import { COMBINE_LEADERS, EVERY_LOCATION } from '../city/index.js';
import { DOOR_UNIT_IDS, doorRuleSteps } from '../battle/doors.js';
import type { Inventory } from '../items/inventory.js';
import { RESOURCE_KEYS } from '../resources.js';
import {
  GAUNTLET_UNLOCKED_UNITS,
  COMBINE_UNITS,
  PLAYER_UNITS,
  UNITS_PENDING_AN_AREA,
  SPAWNED_UNITS,
  UNIT_CATALOG,
  isCombineUnit,
  UNIT_RULE_IDS,
  UNIT_RULES,
  UNIT_TIERS,
  findUnit,
  gauntletLevelFor,
  isCombatUnit,
  isSupportUnit,
  unitsInTier,
  locationsMustering,
  ridingUnitSlots,
  unitRules,
  unitsUnlockedByLocation,
  type UnitSpec,
  type UnitTier,
} from './catalog.js';
import { modificationsForUnit } from './modifications.js';
import { upgradedStats } from './upgrades.js';
import {
  UNIT_FIGURE_KEYS,
  UNIT_MODIFIERS,
  UNIT_RATING_KEYS,
  UNIT_STAT_KEYS,
  UnitStatsSchema,
} from './stats.js';
import {
  describeRequirement,
  isUnitUnlocked,
  missingRequirements,
  requirementMet,
  unitUnlockClauses,
  unlockedUnits,
} from './unlocks.js';
import { MUSTER_SPEED_KNEE } from '../time/speed.js';
import { notorietyToField } from '../economy/infamy.js';
import { MAX_NOTORIETY, notorietyTier } from '../economy/notoriety.js';
import {
  BATCH_TIME_FACTOR,
  MAX_MUSTER_DISCOUNT,
  MAX_MUSTER_QUEUE,
  MUSTER_COST_PER_LOCATION_LEVEL,
  MUSTER_SPEED_PER_LOCATION_LEVEL,
  homeMusterBonus,
  MUSTER_CANCEL_REFUND,
  MUSTER_CANCEL_WINDOW,
  MUSTER_MAX_BATCH,
  MusterQueueSchema,
  addToArmy,
  alreadyHolds,
  armySize,
  maxMusterable,
  splitDueMuster,
  unitSlotsQueued,
  unitSlotsUsed,
  takeFromArmy,
  musterArrivedBy,
  musterBatchProgress,
  musterCancelWindowMs,
  musterCancellable,
  musterCost,
  musterRefund,
  musterSecondsFor,
  musterStartsAt,
  musterCompletesAt,
  type Army,
} from './muster.js';
import { BuildQueueSchema } from '../building/queue.js';
import { districtUnitSlotCapacity } from '../building/unit-slots.js';
import { MAX_LOCATION_LEVEL, noTerritoryEffects } from '../city/locations.js';

/**
 * The units (GDD §A5).
 *
 * The load-bearing claim in here is the **unlock ladder**: that a crew with nothing can field
 * something, that a crew with everything can field everything, and that the interesting units in
 * between need more than one kind of progress at once. A roster is meant to read as a campaign.
 */

const NOTHING = {
  buildings: [] as Building[],
  heldDoors: new Set<string>(),
  heldPlaces: new Set<string>(),
  buildableVehicles: new Set<string>(),
  inventory: {} as Inventory,
  notoriety: 0,
};

/** Every finished blueprint document, so the "everything is reachable" fixture really is. */
const ALL_BLUEPRINTS: Inventory = Object.fromEntries(BLUEPRINTS.map((spec) => [spec.id, 1]));

const building = (
  kind: Building['kind'],
  level: number,
  modifications: string[] = [],
): Building => ({
  id: `b-${kind}`,
  kind,
  level,
  modifications,
});

/** A crew at the top of every tree, holding every location. */
const EVERYTHING = {
  buildings: (Object.keys(BUILDING_CATALOG) as Building['kind'][]).map((kind) =>
    building(kind, 20, [
      'gauntlet_live_fire_range',
      'lab_quantum_modeling',
      'lab_shielded_datacore',
      'nexus_encrypted_core',
    ]),
  ),
  // Every door too: the four legends and the Juggernauts answer to ground authored by name.
  heldDoors: new Set(
    UNIT_CATALOG.filter((unit) => unit.doorSteps !== undefined).map((unit) => unit.id),
  ),
  // Every place on the map, for the clauses that name one (`place`, 2026-10-09).
  heldPlaces: new Set(EVERY_LOCATION.map((location) => location.id)),
  buildableVehicles: new Set(VEHICLE_IDS),
  inventory: ALL_BLUEPRINTS,
  notoriety: MAX_NOTORIETY,
};

describe('the catalogue (§A5)', () => {
  it('spans five tiers and fills every one of them', () => {
    expect(UNIT_CATALOG.length).toBeGreaterThanOrEqual(24);
    for (const tier of UNIT_TIERS) {
      expect(unitsInTier(tier).length, tier).toBeGreaterThan(0);
    }
  });

  it('gives every unit a sheet inside the ranges the scale promises', () => {
    for (const unit of UNIT_CATALOG) {
      for (const key of UNIT_STAT_KEYS) {
        const value = unit.stats[key];
        expect(value, `${unit.id}.${key}`).toBeGreaterThanOrEqual(0);
        // Damage, hit points and loot are counts of a thing; everything else is a 0..100 rating.
        // Read off `UNIT_FIGURE_KEYS` rather than listed here, so a stat that stops being a rating
        // stops being checked as one in the same edit.
        if (!(UNIT_FIGURE_KEYS as readonly string[]).includes(key)) {
          expect(value, `${unit.id}.${key}`).toBeLessThanOrEqual(100);
        }
      }
      expect(unit.stats.vitality, unit.id).toBeGreaterThan(0);
      expect(unit.blurb.length, unit.id).toBeGreaterThan(20);
      expect(unit.unitSlots, unit.id).toBeGreaterThan(0);
      // The price and the clock are the roster's half of the sheet. A Combine unit has neither
      // by construction (`UnitSpec.faction`), and the catalogue's own load check holds that.
      // Nor does a robot made in a fight (`UnitSpec.spawned`).
      if (isCombineUnit(unit) || unit.spawned === true) continue;
      expect(unit.musterSeconds, unit.id).toBeGreaterThan(0);
      expect(Object.keys(unit.cost).length, unit.id).toBeGreaterThan(0);
      for (const key of RESOURCE_KEYS) {
        if (unit.cost[key] !== undefined) expect(unit.cost[key], unit.id).toBeGreaterThan(0);
      }
    }
  });

  /**
   * The ladder climbs, and it climbs over **rungs** rather than over tiers.
   *
   * Carriers are beside the ladder rather than on it: a Hauler is slower to muster than a Razor and
   * carries three times as much, and neither fact says anything about where they stand in a battle
   * line, because they are never in one.
   *
   * Specialists, Wonders of Engineering and Heavies share a rung, and asserting otherwise would be
   * asserting something untrue about the roster. They are three *kinds* of middle unit, not a
   * better and a worse one, and a test that forced one above the others would be answered by
   * editing content until an arbitrary ordering came out.
   *
   * Specialists and Wonders overlap on every axis: a Wonder takes longer to build and eats about
   * the same unit slots while hitting slightly softer. Heavy joined them when §D12i moved the Hollow
   * Men into the wonders: the Heavy tier's own mean is held down by four line-infantry sheets a
   * crew musters off a Gauntlet 4 (Breakers, Wardens, Sluggers, Ironsides), so with 840 seconds of
   * Hollow Man on the other rung the muster-time axis inverted by 11%. That inversion is a fact
   * about a tier that runs from line infantry to Juggernauts, not a fault in either sheet.
   */
  it('makes power, price and time all climb with the rungs of the ladder', () => {
    const meanOfRung = (rung: readonly UnitTier[], pick: (unit: UnitSpec) => number) => {
      const units = rung.flatMap((tier) => unitsInTier(tier));
      return units.reduce((sum, unit) => sum + pick(unit), 0) / units.length;
    };
    const RUNGS: readonly (readonly UnitTier[])[] = [
      ['rabble'],
      ['specialist', 'wonder', 'heavy'],
      ['legendary'],
    ];
    // Every fighting tier is on exactly one rung, so a tier added later fails here rather than
    // being silently left out of the invariant.
    expect(RUNGS.flat().sort()).toEqual(UNIT_TIERS.filter((tier) => tier !== 'carrier').sort());

    for (const pick of [
      /*
       * Power, and it has to be **both halves of the sheet**.
       *
       * This axis was `offense` alone, and offense alone is not power: it says a Warden with 172
       * damage behind 168 hit points and 40 armour is a weaker unit than a Sniper with 455 damage
       * and 85 hit points, which is not what either sheet means and not how the engine settles a
       * fight. `sidePower` in `battle/engine.ts` combines the two for exactly this reason, and it
       * is the same product Lanchester's square law puts on a unit.
       *
       * It matters here because the heavy tier's identity is *armour and hit points*, not damage.
       * Asserting that heavies out-damage specialists forces the roster to make a shield-bearer
       * hit harder than a marksman to keep a test green, which is content edited to satisfy an
       * arbitrary ordering: the failure mode this test's own doc comment warns about, one rung up.
       */
      (unit: UnitSpec) => unit.stats.offense * unit.stats.vitality,
      (unit: UnitSpec) => unit.musterSeconds,
      (unit: UnitSpec) => unit.unitSlots,
    ]) {
      const series = RUNGS.map((rung) => meanOfRung(rung, pick));
      expect([...series].sort((a, b) => a - b)).toEqual(series);
    }
  });

  /**
   * The support tier, and the one rule that makes it a different kind of thing.
   *
   * `combat: false` is what keeps a Scavenger out of a battle line: not a low offense, which the
   * engine would happily let stand in a rank and die. Every consumer asks `isCombatUnit`, so the
   * fact lives on the sheet and the enforcement lives at each door.
   */
  /**
   * Every rating stays inside the track the card draws it on, kitted as well as bare.
   *
   * The roster prints eight of these as bars out of 100, and two of the engine's readers treat
   * them the same way: `matchup.ts` clamps `range - speed` into 0..100, and `rangedShare` divides
   * range by 100 to produce a share it documents as 0..1. `upgradedStats` used to leave range
   * uncapped, so Slaved Optics put a Sniper on 109: a bar drawn past the end of its own track, and
   * a "share" of 1.09 inside the engine.
   *
   * The three exceptions are the open figures: damage, hit points and the bag are counts of a
   * thing, none of them is drawn on a track, and nothing divides them by 100.
   */
  it('holds every rating inside 0..100, with every card the unit can take bolted on', () => {
    for (const unit of UNIT_CATALOG) {
      const kitted = upgradedStats(
        unit.stats,
        modificationsForUnit(unit.id).map((spec) => spec.id),
      );
      for (const key of UNIT_RATING_KEYS) {
        expect(kitted[key], `${unit.id}.${key}`).toBeGreaterThanOrEqual(0);
        expect(kitted[key], `${unit.id}.${key}`).toBeLessThanOrEqual(100);
      }
      // And the exceptions are real ones rather than stats nobody upgrades: a card still moves
      // all three, it just moves them on a scale with no ceiling to stay under.
      for (const key of UNIT_FIGURE_KEYS) {
        expect(kitted[key], `${unit.id}.${key}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('marks the support tier as non-combat and nothing else', () => {
    for (const unit of UNIT_CATALOG) {
      expect(isCombatUnit(unit), unit.id).toBe(unit.tier !== 'carrier');
      expect(isSupportUnit(unit), unit.id).toBe(unit.tier === 'carrier');
    }
    expect(unitsInTier('carrier').length).toBeGreaterThan(0);
  });

  it('gives the support tier the trade it exists for: a big bag on slow legs', () => {
    const average = (pick: (unit: UnitSpec) => number) => {
      const fighters = PLAYER_UNITS.filter((unit) => unit.tier !== 'carrier');
      return fighters.reduce((sum, unit) => sum + pick(unit), 0) / fighters.length;
    };
    for (const porter of unitsInTier('carrier')) {
      expect(porter.stats.speed, porter.id).toBeLessThan(average((unit) => unit.stats.speed));
      expect(porter.musteredAt, porter.id).toBe('nexus');
    }
  });

  it('makes every legendary one of a kind, and nothing else', () => {
    for (const unit of UNIT_CATALOG) {
      expect(unit.unique, unit.id).toBe(unit.tier === 'legendary');
    }
  });

  /**
   * Every recruit eats while they are being mustered, so every price on the roster has a supplies
   * line and a caps line.
   *
   * Both halves are asserted because the interesting failure is a *new* unit: a catalogue entry
   * added with the materials its designer was thinking about and no ration, which costs nothing to
   * write and quietly makes one unit the only one in the game that musters for free on the stores.
   */
  it('charges caps and supplies for every unit on the roster', () => {
    for (const unit of PLAYER_UNITS) {
      expect(unit.cost.caps, unit.id).toBeGreaterThan(0);
      expect(unit.cost.supplies, unit.id).toBeGreaterThan(0);
      // And it survives the batch price, which is where a rounding could drop a small line.
      expect(musterCost(unit, 3).supplies, unit.id).toBeGreaterThan(0);
    }
  });

  it('names every modifier out of the shared table', () => {
    for (const unit of UNIT_CATALOG) {
      for (const id of unit.modifiers) expect(UNIT_MODIFIERS[id], `${unit.id}/${id}`).toBeDefined();
    }
    // And every modifier in the table is actually carried by somebody: a condition the engine
    // would have to implement for nobody is a condition worth deleting.
    // ...on a sheet, or handed over by ground (`unit_modifier`: the Psychic Ward's Terror).
    const carried = new Set([
      ...UNIT_CATALOG.flatMap((unit) => unit.modifiers),
      ...EVERY_LOCATION.flatMap((location) =>
        (location.bonuses ?? []).flatMap((bonus) =>
          bonus.kind === 'unit_modifier' ? [bonus.modifier] : [],
        ),
      ),
    ]);
    for (const id of Object.keys(UNIT_MODIFIERS)) expect(carried.has(id as never), id).toBe(true);
  });

  /*
   * The carriers' one job (maintainer, 2026-09-30). At 10 and 30 a Razor, which also fights,
   * out-carried both of them per slot and per cap before a single card was fitted.
   */
  it('lets both carriers out-carry a Razor per slot and per cap, Haulers most', () => {
    const carry = (id: string) => {
      const unit = findUnit(id)!;
      return {
        perSlot: unit.stats.lootCapacity / unit.unitSlots,
        perCap: unit.stats.lootCapacity / capsOf(unit.cost),
      };
    };
    const razors = carry('razors');
    for (const id of ['scavengers', 'haulers']) {
      expect(carry(id).perSlot, id).toBeGreaterThan(razors.perSlot);
      expect(carry(id).perCap, id).toBeGreaterThan(razors.perCap);
    }
    expect(carry('haulers').perSlot).toBeGreaterThan(carry('scavengers').perSlot);
  });

  /*
   * Anodics priced up (maintainer, 2026-09-30). The balance run measured them at a Razor's value
   * per slot and, at the Razor's price per slot, 104% over the rabble median per cost (3.46 against
   * 1.70). The ask was +25% to +40%, which is 74.5 to 83.6 caps-equivalent a slot against the 55 a
   * Razor slot costs: a ratio of 1.35 to 1.52. The Razor is the yardstick and holds its 55.
   */
  it('prices an Anodics slot between 1.35 and 1.52 Razor slots, the Razor unmoved', () => {
    const perSlot = (id: string) => capsOf(findUnit(id)!.cost) / findUnit(id)!.unitSlots;
    expect(perSlot('razors')).toBe(55);
    const ratio = perSlot('anodics') / perSlot('razors');
    expect(ratio).toBeGreaterThanOrEqual(1.35);
    expect(ratio).toBeLessThanOrEqual(1.52);
  });

  /*
   * Netrunners priced against what the jam is worth (maintainer's retune, 2026-09-30). With the
   * card jam at 17, the Wonder cut at 55 a step and range 80 with offense 60, four of them beside
   * a line against an enemy half in Wonders measured 1.53 times the median fighter's value per
   * cost at 519 caps-equivalent a body. The ask was about 1.5, and 1.4 to 1.6 is 496 to 567 a
   * body: 3.01 to 3.44 Razor slots a slot.
   */
  it('prices a Netrunner slot between 3.01 and 3.44 Razor slots', () => {
    const perSlot = (id: string) => capsOf(findUnit(id)!.cost) / findUnit(id)!.unitSlots;
    const ratio = perSlot('netrunners') / perSlot('razors');
    expect(ratio).toBeGreaterThanOrEqual(3.01);
    expect(ratio).toBeLessThanOrEqual(3.44);
  });
});

/** A price in caps-equivalent, at the market's rates. */
function capsOf(cost: PartialResources): number {
  return Object.entries(cost).reduce(
    (total, [key, amount]) =>
      total + (amount ?? 0) * RESOURCE_CAP_VALUE[key as keyof typeof RESOURCE_CAP_VALUE],
    0,
  );
}

describe('unlocking them (§A5)', () => {
  /**
   * A unit the card says is "mustered at the Gauntlet" needs a Gauntlet (maintainer ruling P2-B,
   * 2026-10-02). Twelve did not: a new crew could muster Sparks before Razors and Ironsides with
   * no Gauntlet at all. Picked by hand by tier. A Gauntlet card does not count: the Snipers'
   * Live-Fire Range fits any structure, so it never asked for a Gauntlet (review, 2026-10-02).
   */
  it('asks a Gauntlet of every unit mustered at one', () => {
    const missing = PLAYER_UNITS.filter(
      (unit) =>
        unit.musteredAt === 'gauntlet' &&
        !unit.requires.some((need) => need.kind === 'building' && need.building === 'gauntlet'),
    ).map((unit) => unit.id);
    expect(missing).toEqual([]);
  });

  /**
   * §B6 moved the floor: the Gauntlet is now the gate on the starters as well as on the rest, so
   * "a crew with nothing" is a crew with a Gauntlet rather than a crew with an empty plot. The
   * claim underneath is unchanged and is the one worth holding: the first structure that musters
   * anybody opens a handful of rabble and porters and nothing that fights properly.
   */
  it('lets a crew with a first Gauntlet field something, and not much', () => {
    expect(unlockedUnits(NOTHING)).toHaveLength(0);

    const opened = { ...NOTHING, buildings: [building('gauntlet', 1)] };
    const starters = unlockedUnits(opened);
    expect(starters.length).toBeGreaterThan(0);
    expect(starters.every((unit) => unit.tier === 'rabble' || unit.tier === 'carrier')).toBe(true);
    expect(starters.length).toBeLessThan(UNIT_CATALOG.length / 3);
  });

  /** §B6: exactly the ten the maintainer named hang off the Gauntlet, and each on a real level. */
  /**
   * No unit is gated on a structure level that structure cannot reach (maintainer, 2026-09-18).
   *
   * The Garage and the Infirmary stop at ten (`BUILDING_LEVEL_CEILINGS`), and the day they did,
   * five units became unfieldable forever: the Juggernauts and The Abomination wanted an Infirmary
   * at 12, The Saint at 15, The Colossus a Garage at 16 and The Loose End at 12. Three of the five
   * were legendaries. Nothing caught it, because the only check here was against the *global*
   * ceiling, which every one of those clauses satisfied.
   *
   * Walked over every building clause on every unit rather than the five that bit, because the
   * failure is structural: it opens again the moment another structure gets a ceiling, or another
   * unit is authored against the old one.
   */
  it('never asks for a structure level that structure cannot reach', () => {
    for (const unit of UNIT_CATALOG) {
      for (const need of unit.requires) {
        if (need.kind !== 'building') continue;
        const ceiling = levelCeilingFor(need.building);
        expect(
          need.level,
          `${unit.id} wants ${need.building} ${need.level}, which stops at ${ceiling}`,
        ).toBeLessThanOrEqual(ceiling);
      }
    }
  });

  /**
   * The opening move exists at all.
   *
   * Every unit in the game was behind the Gauntlet until 2026-09-18, and the Gauntlet is behind
   * Nexus 3 and Quarters 2. A new district stands a Nexus and a Generator and produces no caps,
   * so the eight Razors a crew is handed were the whole of its roster for hours: it could not
   * muster a replacement, and the only faucet that would have paid for the barracks is missions,
   * which need somebody to send.
   *
   * The Scavenger is what breaks that, so what this pins is the *cheap carrier against the
   * district a new crew actually has*, not the Gauntlet clause that used to be on it. `NOTHING`
   * is the control: one Nexus is doing the work, rather than the fixture being permissive.
   */
  it('lets a district with nothing but its Nexus muster the cheap carrier', () => {
    const opening = { ...NOTHING, buildings: [building('nexus', 1), building('generator', 1)] };
    const scavengers = findUnit('scavengers');
    expect(isUnitUnlocked(scavengers!, opening)).toBe(true);
    expect(isUnitUnlocked(scavengers!, NOTHING)).toBe(false);

    // ...and it is the only thing the opening can turn out, which is the shape the design wants:
    // a crew with no barracks fields carriers and nothing else.
    expect(unlockedUnits(opening).map((unit) => unit.id)).toEqual(['scavengers']);
  });

  /**
   * Both carriers answer to the Nexus and to nothing else (maintainer, 2026-09-18).
   *
   * The pair is one line of progress: the cheap one at the bottom of the tree and the deep one
   * fifteen levels up. A Gauntlet clause on either is the defect this whole change was about, so
   * it is named rather than left to the count in the test below.
   */
  it('gates the carriers on the Nexus, at either end of it', () => {
    expect(findUnit('scavengers')?.requires).toEqual([
      { kind: 'building', building: 'nexus', level: 1 },
    ]);
    expect(findUnit('haulers')?.requires).toEqual([
      { kind: 'building', building: 'nexus', level: 15 },
    ]);
    for (const id of ['scavengers', 'haulers']) {
      expect(gauntletLevelFor(id), id).toBeNull();
    }
    // The deep one really is deep: a district that could muster it is most of the way up its tree.
    const nexus14 = { ...NOTHING, buildings: [building('nexus', 14)] };
    expect(isUnitUnlocked(findUnit('haulers')!, nexus14)).toBe(false);
  });

  it('gates the board’s twenty three on the Gauntlet and nothing else', () => {
    const gated = UNIT_CATALOG.filter((unit) => gauntletLevelFor(unit.id) !== null).map(
      (unit) => unit.id,
    );
    expect(new Set(gated)).toEqual(new Set(GAUNTLET_UNLOCKED_UNITS));
    // Twelve until 2026-09-18, when the two carriers moved onto the Nexus that signs them; ten
    // until 2026-10-02, when every unit mustered there was given a Gauntlet level (P2-B).
    // ...and twenty four since the Death Cloaks (2026-10-06), twenty nine since every legendary
    // asks for Gauntlet 15 and the Geppetto joined them (2026-10-09), thirty with Fish (2026-10-17).
    expect(gated).toHaveLength(30);
    for (const id of GAUNTLET_UNLOCKED_UNITS) {
      expect(gauntletLevelFor(id), id).toBeGreaterThanOrEqual(1);
      expect(gauntletLevelFor(id), id).toBeLessThanOrEqual(BUILDING_MAX_LEVEL);
    }
    // The Road Reavers want the Garage as well, and a Garage that can turn out bikes: both
    // clauses, not either.
    const reavers = findUnit('road_reavers');
    expect(reavers?.requires.map((need) => need.kind).sort()).toEqual([
      'building',
      'building',
      'vehicle',
    ]);
    expect(isUnitUnlocked(reavers!, { ...EVERYTHING, buildableVehicles: new Set() })).toBe(false);
  });

  /** §B6: no unit may become unreachable, which is the other half of moving every gate at once. */
  it('leaves every unit with a gate, and every gate reachable but the ones awaiting an area', () => {
    for (const unit of PLAYER_UNITS) {
      expect(unit.requires.length, unit.id).toBeGreaterThan(0);
      // The Loose End has no ground until a new area is written (2026-10-17).
      expect(isUnitUnlocked(unit, EVERYTHING), unit.id).toBe(
        !UNITS_PENDING_AN_AREA.includes(unit.id),
      );
    }
    expect(describeRequirement(findUnit('the_loose_end')!.requires[1]!)).toBe(
      'No place trains it yet',
    );
  });

  it('lets a crew at the top of every tree field everything there is ground for', () => {
    expect(unlockedUnits(EVERYTHING)).toHaveLength(
      PLAYER_UNITS.length - UNITS_PENDING_AN_AREA.length,
    );
  });

  it('needs more than one kind of progress for the units worth having', () => {
    // The design claim: the interesting half of the roster is gated on *two or more* clauses, so
    // a roster reads as a campaign rather than as a Gauntlet level.
    const multi = UNIT_CATALOG.filter((unit) => unit.requires.length >= 2);
    expect(multi.length).toBeGreaterThan(UNIT_CATALOG.length / 2);

    // And every legendary needs the Gauntlet at 15 and ground of its own (maintainer, 2026-10-09),
    // and no Garage.
    for (const unit of unitsInTier('legendary')) {
      expect(gauntletLevelFor(unit.id), unit.id).toBe(15);
      expect(
        unit.requires.some((need) => ['location', 'door', 'place'].includes(need.kind)),
        unit.id,
      ).toBe(true);
      expect(
        unit.requires.some((need) => need.kind === 'building' && need.building === 'garage'),
        unit.id,
      ).toBe(false);
    }
  });

  it('gates something on each of the six kinds of clause', () => {
    const kinds = new Set(UNIT_CATALOG.flatMap((unit) => unit.requires.map((need) => need.kind)));
    // `door` since Arca (2026-10-07): the Saint, the Condemned, the Dancer and the Juggernauts
    // answer to ground authored by name rather than by kind of place. `place` since 2026-10-09:
    // Box Nine for the Snipers and the Mess Room for the Breakers.
    expect(kinds).toEqual(
      new Set(['building', 'modification', 'location', 'vehicle', 'door', 'place']),
    );
  });

  it('reads a building clause off the level, a modification off what is fitted', () => {
    expect(requirementMet({ kind: 'building', building: 'gauntlet', level: 4 }, NOTHING)).toBe(
      false,
    );
    expect(
      requirementMet(
        { kind: 'building', building: 'gauntlet', level: 4 },
        { ...NOTHING, buildings: [building('gauntlet', 4)] },
      ),
    ).toBe(true);
    expect(
      requirementMet(
        { kind: 'modification', modificationId: 'gauntlet_live_fire_range' },
        { ...NOTHING, buildings: [building('gauntlet', 7, ['gauntlet_live_fire_range'])] },
      ),
    ).toBe(true);
    expect(
      requirementMet(
        { kind: 'location', locationIds: ['annexes-ward', 'ccs-ascension'] },
        { ...NOTHING, heldPlaces: new Set(['ccs-ascension']) },
      ),
    ).toBe(true);
  });

  it('reports every clause still outstanding, not the first one', () => {
    const colossus = findUnit('the_colossus');
    expect(colossus).toBeDefined();
    const missing = missingRequirements(colossus!, NOTHING);
    // The catalogue's own clauses, plus the blueprint document §D12d puts it behind and the §D7
    // rank a legend asks for.
    expect(missing).toHaveLength(colossus!.requires.length + 2);
    for (const clause of missing) expect(describeRequirement(clause).length).toBeGreaterThan(4);

    // Meeting one does not silence the others.
    const partway = missingRequirements(colossus!, {
      ...NOTHING,
      buildings: [building('scrapyard', 20)],
    });
    expect(partway.length).toBe(colossus!.requires.length + 1);
    expect(isUnitUnlocked(colossus!, partway.length === 0 ? EVERYTHING : NOTHING)).toBe(false);
  });

  /**
   * §D12a/§D12d: the blueprint document is a clause like any other.
   *
   * Measured against a crew that has everything else, so the only thing being tested is the
   * document: the same crew that cannot field a Sniper can field a Razor, which nothing gates.
   * Without that second half the test passes against a build that locked the whole roster.
   */
  describe('the blueprint clause (§D12)', () => {
    const RICH_BUT_UNREAD = { ...EVERYTHING, inventory: {} as Inventory };

    it('locks a unit whose document the crew has not assembled, and nothing else', () => {
      const snipers = findUnit('snipers');
      const razors = findUnit('razors');
      expect(snipers).toBeDefined();
      expect(razors).toBeDefined();

      expect(blueprintForUnit('snipers')?.id).toBe('bp_snipers');
      expect(blueprintForUnit('razors'), 'the control unit is gated after all').toBeUndefined();

      expect(isUnitUnlocked(snipers!, RICH_BUT_UNREAD)).toBe(false);
      expect(isUnitUnlocked(razors!, RICH_BUT_UNREAD)).toBe(true);

      const read = { ...RICH_BUT_UNREAD, inventory: { bp_snipers: 1 } as Inventory };
      expect(isUnitUnlocked(snipers!, read)).toBe(true);
    });

    it('names the document on the missing list, so a locked row says what to go and find', () => {
      const snipers = findUnit('snipers');
      const missing = missingRequirements(snipers!, RICH_BUT_UNREAD);
      expect(missing.map(describeRequirement)).toEqual(['The Sniper Blueprint']);
    });

    it('puts the document at the head of the clauses, ahead of the levels', () => {
      const colossus = findUnit('the_colossus');
      expect(unitUnlockClauses(colossus!)[0]).toEqual({
        kind: 'blueprint',
        blueprintId: 'bp_the_colossus',
      });
      expect(unitUnlockClauses(colossus!)).toHaveLength(colossus!.requires.length + 2);
    });

    it('§D12b: the Road Reavers read the motorbike\u2019s own document, not one of their own', () => {
      const reavers = findUnit('road_reavers');
      expect(blueprintForUnit('road_reavers')?.id).toBe('bp_motorcycle');
      // Everything else in place, the bike buildable, and still locked without the drawings.
      expect(isUnitUnlocked(reavers!, RICH_BUT_UNREAD)).toBe(false);
      expect(
        isUnitUnlocked(reavers!, { ...RICH_BUT_UNREAD, inventory: { bp_motorcycle: 1 } }),
      ).toBe(true);
    });

    it('leaves a unit nothing gates with exactly the clauses its catalogue entry declares', () => {
      // Neither a document nor a rank (§D7, the other derived clause).
      const ungated = UNIT_CATALOG.filter(
        (unit) => blueprintForUnit(unit.id) === undefined && notorietyToField(unit) === 0,
      );
      expect(ungated.length).toBeGreaterThan(0);
      for (const unit of ungated) {
        expect(unitUnlockClauses(unit), unit.id).toEqual([...unit.requires]);
      }
    });
  });

  /**
   * §D7: the rank on the infamy ladder is a muster clause (maintainer, 2026-10-07).
   *
   * It used to be checked at the doors onto a field instead, which let a crew muster a unit it
   * was then refused the right to send anywhere. Measured against a crew that has everything
   * else, so the only thing being tested is the rank; the control is a sheet nothing gates.
   */
  describe('the rank clause (§D7)', () => {
    const RICH_BUT_UNKNOWN = { ...EVERYTHING, notoriety: 0 };

    it('locks a gated unit for a nobody, and nothing else', () => {
      const colossus = findUnit('the_colossus');
      const razors = findUnit('razors');
      expect(notorietyToField(colossus!)).toBeGreaterThan(0);
      expect(notorietyToField(razors!), 'the control unit is gated after all').toBe(0);

      expect(isUnitUnlocked(colossus!, RICH_BUT_UNKNOWN)).toBe(false);
      expect(isUnitUnlocked(razors!, RICH_BUT_UNKNOWN)).toBe(true);
      expect(
        isUnitUnlocked(colossus!, { ...EVERYTHING, notoriety: notorietyToField(colossus!) }),
      ).toBe(true);
      expect(
        isUnitUnlocked(colossus!, { ...EVERYTHING, notoriety: notorietyToField(colossus!) - 1 }),
      ).toBe(false);
    });

    it('names the rank by its name, in the sentence the roster prints', () => {
      const colossus = findUnit('the_colossus');
      const missing = missingRequirements(colossus!, RICH_BUT_UNKNOWN);
      expect(missing.map(describeRequirement)).toEqual([
        `A district with infamy level below ${notorietyTier(notorietyToField(colossus!))} cannot muster this unit`,
      ]);
      for (const clause of missing) expect(describeRequirement(clause)).not.toMatch(/\d/);
    });

    it('puts the rank after the structures, which a crew can go and raise', () => {
      const colossus = findUnit('the_colossus');
      const clauses = unitUnlockClauses(colossus!);
      expect(clauses[clauses.length - 1]).toEqual({
        kind: 'notoriety',
        rank: notorietyToField(colossus!),
      });
    });

    it('gates every unit the field gate used to, and no other', () => {
      for (const unit of PLAYER_UNITS) {
        const gated = unitUnlockClauses(unit).some((clause) => clause.kind === 'notoriety');
        expect(gated, unit.id).toBe(notorietyToField(unit) > 0);
      }
    });
  });

  it('reads back which units a location would open up', () => {
    const gated = EVERY_LOCATION.filter(
      (location) => unitsUnlockedByLocation(location.id).length > 0,
    );
    expect(gated.length).toBeGreaterThan(0);
    for (const { id } of gated) {
      for (const unit of unitsUnlockedByLocation(id)) {
        // Ground listed on a `location` clause, one named place (the Mess Room, 2026-10-09), or a
        // door clause's other way in (the Ascension Clinic, batch A12).
        expect(
          unit.requires.some(
            (n) =>
              (n.kind === 'location' && n.locationIds.includes(id)) ||
              (n.kind === 'place' && [n.locationId, ...(n.orLocationIds ?? [])].includes(id)) ||
              (n.kind === 'door' && (n.orLocationIds ?? []).includes(id)),
          ),
        ).toBe(true);
      }
    }
  });
});

/** One order on the bench, with the price it was charged recorded on it. */
const order = (
  id: string,
  unitId: string,
  count: number,
  startedAt: Date,
  durationSeconds: number,
  paid: PartialResources = { caps: 100 },
) => ({
  id,
  unitId,
  count,
  delivered: 0,
  startedAt: startedAt.toISOString(),
  durationSeconds,
  paid,
});

describe('making them (§A5)', () => {
  /**
   * §A1: the army comes out of the district's unit slots, which the Quarters raise.
   *
   * This used to assert a separate Gauntlet-driven army ceiling. There is one pool now, so what
   * has to hold is that a crew with nothing built can still field somebody, and that building
   * where people sleep is what makes room for more of them.
   */
  it('lets a crew with nothing built field a handful, and far more once it has Quarters', () => {
    const nothing = districtUnitSlotCapacity([], noTerritoryEffects());
    const housed = districtUnitSlotCapacity([building('quarters', 10)], noTerritoryEffects());
    const wellHoused = districtUnitSlotCapacity([building('quarters', 20)], noTerritoryEffects());
    expect(nothing).toBeGreaterThan(0);
    expect(housed).toBeGreaterThan(nothing);
    expect(wellHoused).toBeGreaterThan(housed);
  });

  /**
   * And the ground raises it too, which is what makes taking a location worth beds.
   *
   * A plain figure on the channel rather than a count of locations: what the ground is worth is
   * `unit-slots.test.ts`'s question, and since 2026-10-23 it depends on which district the
   * location is in. This is only that the channel reaches the ceiling, point for point.
   */
  it('houses more people for every location the crew holds', () => {
    const bare = districtUnitSlotCapacity([building('quarters', 4)], noTerritoryEffects());
    const holding = districtUnitSlotCapacity([building('quarters', 4)], {
      ...noTerritoryEffects(),
      unitSlotBonus: 90,
    });
    expect(holding - bare).toBe(90);
  });

  it('counts a Colossus as rather more than one soldier', () => {
    const colossus = findUnit('the_colossus')!;
    const razors = findUnit('razors')!;
    expect(unitSlotsUsed({ the_colossus: 1 })).toBe(colossus.unitSlots);
    expect(unitSlotsUsed({ razors: 5 })).toBe(razors.unitSlots * 5);
    expect(colossus.unitSlots).toBeGreaterThan(razors.unitSlots * 5);
    expect(armySize({ razors: 5, ghosts: 2 })).toBe(7);
    // A retired sheet is billed one slot each, the same floor `ridingUnitSlots` charges it. The
    // two disagreed until 2026-09-16: the beds ignored a stored row that the vehicles still seated.
    expect(unitSlotsUsed({ nonexistent: 99 })).toBe(99);
    expect(unitSlotsUsed({ nonexistent: 99 })).toBe(ridingUnitSlots({ nonexistent: 99 }));
  });

  it('discounts a batch in time but never to nothing, and floors the price at one', () => {
    const razors = findUnit('razors')!;
    const one = musterSecondsFor(razors, 1);
    const ten = musterSecondsFor(razors, 10);

    expect(one).toBe(razors.musterSeconds);
    expect(ten).toBeGreaterThan(one);
    // Cheaper per head than one at a time, but a batch of ten is not the price of one.
    expect(ten).toBeLessThan(one * 10);
    expect(ten).toBeCloseTo(one * (1 + 9 * BATCH_TIME_FACTOR), 0);

    const free = musterCost(razors, 1, 500);
    for (const key of RESOURCE_KEYS) {
      if (razors.cost[key] !== undefined) expect(free[key], key).toBeGreaterThanOrEqual(1);
    }
    expect(musterSecondsFor(razors, 1, 500)).toBeGreaterThanOrEqual(1);
  });

  it('scales the price with the batch and takes the discount off it', () => {
    const breakers = findUnit('breakers')!;
    const plain = musterCost(breakers, 4);
    const cheap = musterCost(breakers, 4, 25);
    expect(plain.caps).toBe((breakers.cost.caps ?? 0) * 4);
    expect(cheap.caps ?? 0).toBeLessThan(plain.caps ?? 0);
  });

  it('holds five orders, worked one after another', () => {
    expect(MAX_MUSTER_QUEUE).toBe(5);
    const now = new Date('2026-08-14T12:00:00.000Z');
    const first = order('a', 'razors', 2, now, 60);
    expect(musterStartsAt([], now)).toEqual(now);
    expect(musterStartsAt([first], now)).toEqual(musterCompletesAt(first));
  });

  /**
   * A batch arrives **one at a time**, at its own pace.
   *
   * Ten Razors on a 450-second order is one every 45 seconds, not ten at 450. The lump was what
   * made the batch button feel like a punishment: nothing at all happened for seven minutes and
   * then the whole thing landed at once.
   */
  it('hands a batch over in pieces rather than in a lump', () => {
    const now = new Date('2026-08-14T12:00:00.000Z');
    const batch = order('a', 'razors', 10, now, 450);
    const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);

    expect(musterArrivedBy(batch, now)).toBe(0);
    expect(musterArrivedBy(batch, at(44))).toBe(0);
    expect(musterArrivedBy(batch, at(45))).toBe(1);
    expect(musterArrivedBy(batch, at(225))).toBe(5);
    expect(musterArrivedBy(batch, at(450))).toBe(10);
    // Never more than were ordered, however long the page was left open.
    expect(musterArrivedBy(batch, at(99_999))).toBe(10);
  });

  /** The settle is a read, so it has to be idempotent: no unit is ever handed over twice. */
  it('hands each unit over exactly once across repeated settles', () => {
    const now = new Date('2026-08-14T12:00:00.000Z');
    const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
    let queue = [order('a', 'razors', 10, now, 450)];

    const first = splitDueMuster(queue, at(135));
    expect(first.delivered).toEqual([{ unitId: 'razors', count: 3 }]);
    queue = first.pending;

    // Read again with no time passed: nothing new has arrived.
    const again = splitDueMuster(queue, at(135));
    expect(again.delivered).toEqual([]);
    queue = again.pending;

    const later = splitDueMuster(queue, at(450));
    expect(later.delivered).toEqual([{ unitId: 'razors', count: 7 }]);
    expect(later.pending).toHaveLength(0);
  });

  it('never hands over from a batch that has not started', () => {
    const now = new Date('2026-08-14T12:00:00.000Z');
    const queued = [
      order('a', 'razors', 1, now, 600),
      // Behind it, so its own clock has not started: `startedAt` is in the future.
      order('b', 'razors', 1, new Date(now.getTime() + 600_000), 60),
    ];
    expect(splitDueMuster(queued, now).delivered).toEqual([]);
  });

  it('lands a finished batch and leaves the rest of the queue alone', () => {
    const now = new Date('2026-08-14T12:00:00.000Z');
    const past = new Date(now.getTime() - 3_600_000);
    const queue = [order('a', 'razors', 2, past, 60), order('b', 'ghosts', 1, now, 600)];
    const { delivered, pending } = splitDueMuster(queue, now);
    expect(delivered).toEqual([{ unitId: 'razors', count: 2 }]);
    expect(pending.map((entry) => entry.id)).toEqual(['b']);
    expect(unitSlotsQueued(queue)).toBeGreaterThan(0);
  });

  /**
   * The bug that bricked a save, as a test.
   *
   * `MAX_MUSTER_QUEUE` gates the *order*. It used to be on the stored schema as well, and testing
   * mode waived `queue_full`, so a sixth order went in and every read of that crew after it threw
   * `too_big` out of `rowToBase`: `GET /me` 500ed, the client showed `UPLINK FAILED`, and the queue
   * could not even be drained because the crew could not be loaded. A cap on a read path can only
   * ever do this.
   */
  it('reads a bench longer than the cap rather than refusing to load the crew', () => {
    const now = new Date('2026-08-14T12:00:00.000Z');
    const long = Array.from({ length: MAX_MUSTER_QUEUE + 3 }, (_, index) =>
      order(`q-${index}`, 'razors', 1, now, 60),
    );
    expect(MusterQueueSchema.parse(long)).toHaveLength(MAX_MUSTER_QUEUE + 3);
    expect(BuildQueueSchema.parse([])).toEqual([]);
  });

  it('adds and removes from an army without leaving zeroes behind', () => {
    let army: Army = {};
    army = addToArmy(army, 'razors', 3);
    army = addToArmy(army, 'razors', 2);
    expect(army).toEqual({ razors: 5 });

    army = takeFromArmy(army, 'razors', 5);
    expect(army).toEqual({});
    expect(takeFromArmy(army, 'razors', 5)).toEqual({});
  });

  it('counts a unique unit already queued as already held', () => {
    const specter = findUnit('the_specter')!;
    expect(alreadyHolds(specter, {}, [])).toBe(0);
    expect(alreadyHolds(specter, { the_specter: 1 }, [])).toBe(1);
    expect(
      alreadyHolds(specter, {}, [
        order('q', 'the_specter', 1, new Date('2026-08-14T12:00:00.000Z'), 60),
      ]),
    ).toBe(1);
  });
});

/**
 * Calling a batch off (§A5).
 *
 * Two numbers do the whole job: a window short enough that the queue is still a commitment, and a
 * refund short enough that parking resources on the bench is not free storage.
 */
describe('changing your mind (§A5)', () => {
  const now = new Date('2026-08-14T12:00:00.000Z');
  const at = (progress: number, seconds = 600) =>
    new Date(now.getTime() + progress * seconds * 1000);

  it('shuts the moment the first unit walks out, whatever the clock says', () => {
    // A ten-strong batch hands one over at a tenth of its clock, which is the same instant the
    // window would otherwise still be open on. Refunding then would pay for a unit being kept.
    const batch = order('a', 'razors', 10, now, 600, { caps: 400 });
    expect(musterCancellable(batch, now)).toBe(true);
    expect(musterCancellable(batch, at(0.06, 600))).toBe(true);
    expect(musterCancellable(batch, at(0.1, 600))).toBe(false);
    expect(musterCancellable({ ...batch, delivered: 1 }, now)).toBe(false);
  });

  it('opens for the first tenth of the batch and shuts after it', () => {
    const batch = order('a', 'razors', 4, now, 600, { caps: 160, supplies: 40 });
    expect(musterCancellable(batch, now)).toBe(true);
    expect(musterCancellable(batch, at(0.09))).toBe(true);
    expect(musterCancellable(batch, at(MUSTER_CANCEL_WINDOW))).toBe(false);
    expect(musterCancellable(batch, at(0.5))).toBe(false);
  });

  /** The window is a share of the batch's own clock, so a long build gives longer to notice. */
  it('gives a long batch a longer window than a short one', () => {
    const quick = order('a', 'razors', 1, now, 60);
    const slow = order('b', 'the_colossus', 1, now, 5400);
    expect(musterCancelWindowMs(slow, now)).toBeGreaterThan(musterCancelWindowMs(quick, now));
    expect(musterCancelWindowMs(quick, at(1, 60))).toBe(0);
  });

  it('reports how far along a batch is, and how close the next one is', () => {
    const batch = order('a', 'razors', 10, now, 450);
    const at45 = new Date(now.getTime() + 45_000);
    expect(musterBatchProgress(batch, now)).toMatchObject({ done: 0, total: 10 });
    expect(musterBatchProgress(batch, at45)).toMatchObject({ done: 1, total: 10 });
    // Halfway to the second one.
    const half = new Date(now.getTime() + 67_500);
    expect(musterBatchProgress(batch, half).nextProgress).toBeCloseTo(0.5, 2);
    const done = new Date(now.getTime() + 450_000);
    expect(musterBatchProgress(batch, done)).toMatchObject({ done: 10, nextMs: 0 });
  });

  it('hands back ninety percent of what was actually charged, and never more', () => {
    const batch = order('a', 'razors', 4, now, 600, { caps: 160, supplies: 40 });
    // Ninety percent, the same share everything cancellable gives back (`time/cancel.ts`).
    expect(musterRefund(batch)).toEqual({ caps: 144, supplies: 36 });
    for (const [key, amount] of Object.entries(musterRefund(batch))) {
      expect(amount, key).toBeLessThan(batch.paid[key as keyof typeof batch.paid] ?? 0);
    }
  });

  /**
   * The exploit this is written against: order at full price, finish a Lab project that discounts
   * mustering, cancel, and be handed back more than you spent. The refund reads the recorded price,
   * so the discount cannot reach it.
   */
  it('refunds against the price paid rather than the price today', () => {
    const razors = findUnit('razors')!;
    const paidFull = musterCost(razors, 4);
    const cheaperNow = musterCost(razors, 4, 40);
    expect(cheaperNow.caps ?? 0).toBeLessThan(paidFull.caps ?? 0);
    const batch = order('a', 'razors', 4, now, 600, paidFull);
    expect(musterRefund(batch).caps).toBe(Math.floor((paidFull.caps ?? 0) * MUSTER_CANCEL_REFUND));
  });

  /** A row written before the price was recorded: nothing to refund against, so nothing doing. */
  it('refuses to call off an order whose price was never recorded', () => {
    const legacy = order('a', 'razors', 1, now, 600, {});
    expect(musterCancellable(legacy, now)).toBe(false);
    expect(musterRefund(legacy)).toEqual({});
  });
});

describe('how many a crew could order (§A5)', () => {
  const razors = findUnit('razors')!;
  /*
   * Deep in *every* material, derived rather than listed.
   *
   * It used to be four hand-written keys, which stopped being "rich" the day units started costing
   * planks and high-quality metal: the Colossus needs 400 of the metal and the fixture held none.
   * That went unnoticed because the unique branch of `maxMusterable` never checked the price at
   * all, so the one case that would have caught it was the case the bug lived in.
   */
  const rich = Object.fromEntries(RESOURCE_KEYS.map((key) => [key, 100_000]));

  it('is bounded by the beds when the stockpile is deep', () => {
    expect(maxMusterable(razors, rich, 12)).toBe(12);
    expect(maxMusterable(razors, rich, 0)).toBe(0);
  });

  it('is bounded by the stockpile when the district has room to spare', () => {
    const cost = razors.cost.caps ?? 1;
    expect(maxMusterable(razors, { caps: cost * 3, supplies: 100_000 }, 50)).toBe(3);
  });

  /**
   * A legendary is one or none, and it still has to be paid for.
   *
   * The unique branch used to return on the beds alone and skip the affordability walk entirely,
   * so **Max** offered a Colossus to a crew holding a single cap and the route refused it with
   * `cannot_afford`. Uniques are the five most expensive things in the game, which made them the
   * units the button lied about most often.
   */
  it('never offers a unique the crew cannot pay for', () => {
    for (const unique of PLAYER_UNITS.filter((unit) => unit.unique)) {
      const broke = Object.fromEntries(RESOURCE_KEYS.map((key) => [key, 1]));
      expect(maxMusterable(unique, broke, 500), unique.id).toBe(0);

      // And it is genuinely offered when the crew can cover it: an assertion that always reads
      // zero would pass on a `maxMusterable` that had stopped working entirely.
      const purse = Object.fromEntries(RESOURCE_KEYS.map((key) => [key, 1_000_000]));
      expect(maxMusterable(unique, purse, 500), unique.id).toBe(1);
      // Beds still bind: a crew with no room gets none however deep the stockpile.
      expect(maxMusterable(unique, purse, 0), unique.id).toBe(0);
    }
  });

  it('takes the discount into account, so Max is what the route will actually accept', () => {
    const cost = razors.cost.caps ?? 1;
    const purse = { caps: cost * 4, supplies: 100_000 };
    expect(maxMusterable(razors, purse, 50, 50)).toBeGreaterThan(maxMusterable(razors, purse, 50));
  });

  it('never offers a second copy of a one-of-a-kind', () => {
    const colossus = findUnit('the_colossus')!;
    expect(maxMusterable(colossus, rich, 50)).toBe(1);
    expect(maxMusterable(colossus, rich, 1)).toBe(0);
  });

  it('stops at the batch the stepper stops at', () => {
    expect(maxMusterable(razors, rich, 10_000)).toBe(MUSTER_MAX_BATCH);
  });
});

/**
 * §A5: which stats are ratings and which are quantities.
 *
 * The two lists are hand-written and the schema is the thing that actually decides, so they can
 * drift the moment a stat is added: a figure left out of `UNIT_FIGURE_KEYS` gets a bar drawn as a
 * fraction of 100, which for a 600-vitality Colossus is a full track and a lie.
 */
describe('rating stats and open figures (§A5)', () => {
  it('sorts every stat into exactly one of the two', () => {
    const figures = new Set<string>(UNIT_FIGURE_KEYS);
    const ratings = new Set<string>(UNIT_RATING_KEYS);
    expect([...figures].filter((key) => ratings.has(key))).toEqual([]);
    expect([...figures, ...ratings].sort()).toEqual([...UNIT_STAT_KEYS].sort());
  });

  it('keeps every rating inside 0..100 across the whole catalogue, and lets the figures out', () => {
    for (const unit of UNIT_CATALOG) {
      for (const key of UNIT_RATING_KEYS) {
        const value = unit.stats[key];
        expect(typeof value, `${unit.id}.${key}`).toBe('number');
        expect(value, `${unit.id}.${key}`).toBeGreaterThanOrEqual(0);
        expect(value, `${unit.id}.${key}`).toBeLessThanOrEqual(100);
      }
    }
    // And the point of the split: at least one figure is already past what a rating may hold, so
    // a bar out of 100 would have nothing left to say about it.
    expect(Math.max(...UNIT_CATALOG.map((unit) => unit.stats.vitality))).toBeGreaterThan(100);
  });

  /**
   * Damage and hit points are counts, on whatever scale the roster needs, and the roster uses it.
   *
   * The pinned ceilings are the two the design is built around: 1000 hit points on the Colossus
   * and 700 damage on the Loose End. They are asserted as *the maximum of the catalogue* rather
   * than as one unit's sheet, so a new unit written above either has to be a decision somebody
   * made here rather than a number that drifted in.
   */
  it('scales attack and hit points as counts, not as ratings out of 100', () => {
    const topOffense = Math.max(...UNIT_CATALOG.map((unit) => unit.stats.offense));
    const topVitality = Math.max(...UNIT_CATALOG.map((unit) => unit.stats.vitality));
    expect(topOffense).toBe(700);
    expect(topVitality).toBe(1000);
    expect(findUnit('the_loose_end')?.stats.offense).toBe(topOffense);
    expect(findUnit('the_colossus')?.stats.vitality).toBe(topVitality);

    // The schema is what enforced the old 0..100 ceiling, so parsing past it is the assertion.
    const top = UNIT_CATALOG.reduce((a, b) => (a.stats.offense >= b.stats.offense ? a : b));
    expect(() => UnitStatsSchema.parse({ ...top.stats, offense: 1400 })).not.toThrow();
    expect(() => UnitStatsSchema.parse({ ...top.stats, offense: -1 })).toThrow();
  });
});

/**
 * The bench clock, against the campaign that unlocked the unit.
 *
 * Not a second ladder: the same one. `UNIT_CATALOG`'s note says a roster is a readout of a campaign,
 * and time is half of what a campaign costs. What this pins is that a unit you had to work harder
 * for also takes longer to put on the street, which is what stops a deep-gated unit from being both
 * the strongest thing you own and the quickest thing to replace.
 *
 * Measured rather than asserted: the correlation was 0.98 when this was written, and the floor is
 * under it so that ordinary retuning stays free. Batch A10 put the Ironsides behind an Outer Berm
 * without lengthening their 240 seconds and took it to 0.83, so the floor came down to 0.8 for a
 * day; batch A12 doubled their clock to 480 (2026-10-23) and the floor is back at 0.85.
 */
describe('the bench clock climbs with the campaign', () => {
  const LOCATION_WEIGHT = 12;
  const FITTED_WEIGHT = 8;
  const gateDepth = (unit: UnitSpec): number =>
    unit.requires.reduce(
      (total, need) =>
        total +
        (need.kind === 'building'
          ? need.level
          : // A named place or a door is ground to hold, the same campaign as a kind of place.
            need.kind === 'location' || need.kind === 'place' || need.kind === 'door'
            ? LOCATION_WEIGHT
            : FITTED_WEIGHT),
      0,
    );

  // The player's fighters: a Combine sheet has no clock at all, which is a ratio of infinity.
  const fighters = PLAYER_UNITS.filter((unit) => isCombatUnit(unit));

  it('ranks by clock roughly the way it ranks by campaign', () => {
    const rankOf = (by: (unit: UnitSpec) => number) => {
      const sorted = [...fighters].sort((a, b) => by(a) - by(b));
      return new Map(sorted.map((unit, index) => [unit.id, index]));
    };
    const byGate = rankOf(gateDepth);
    const byClock = rankOf((unit) => unit.musterSeconds);
    const n = fighters.length;
    const d2 = fighters.reduce(
      (total, unit) => total + (byGate.get(unit.id)! - byClock.get(unit.id)!) ** 2,
      0,
    );
    expect(1 - (6 * d2) / (n * (n * n - 1))).toBeGreaterThan(0.85);
  });

  /**
   * Seconds per unit slot, which is the figure a player actually feels: a Colossus is one
   * unit and twelve slots, so the honest comparison with a Razor is per point of the army cap it
   * eats rather than per unit.
   */
  it('keeps the clock per unit slot inside one order of magnitude', () => {
    const perSupply = fighters.map((unit) => unit.musterSeconds / unit.unitSlots);
    expect(Math.max(...perSupply) / Math.min(...perSupply)).toBeLessThan(20);
  });
});

/**
 * The flags that are rules rather than numbers, and the one table that names them.
 *
 * They were readable only by the engine: no screen could show them, so a player could field an
 * Ironside without ever learning it is a shield line, or a Stitcher without learning it does
 * anything at all. `UNIT_RULES` is what the roster, the dossier and the wire all read.
 */
describe('the rule flags are visible content, not engine trivia', () => {
  it('names every flag a unit can carry, and nothing it cannot', () => {
    for (const id of UNIT_RULE_IDS) {
      expect(UNIT_RULES[id].label.length, id).toBeGreaterThan(2);
      expect(UNIT_RULES[id].description.length, id).toBeGreaterThan(40);
    }
  });

  it('reports exactly the flags a sheet sets', () => {
    for (const unit of UNIT_CATALOG) {
      const reported = unitRules(unit).map((rule) => rule.id);
      const set = UNIT_RULE_IDS.filter((id) => unit[id] === true);
      expect(reported, unit.id).toEqual(set);
    }
  });

  /**
   * Both flags have to be *on* something, or the table is describing a mechanic no player meets.
   * This is the check that would have caught `mends` shipping as a field nothing set.
   */
  it('has a unit carrying each rule, or ground on the map that hands it to one', () => {
    // SAFE DISTANCE and DRUNK are written on no sheet: Box Nine and the Mess Room hand them to the
    // Snipers and the Breakers at level 5 (2026-10-09). A grant from placed ground is a player
    // meeting the rule as surely as a sheet carrying it.
    // ...and a door's ladder hands the Dancer PAPERCUT, the Saint INSPIRATION (2026-10-14).
    const granted = new Set<string>([
      ...EVERY_LOCATION.flatMap((location) => location.bonuses ?? []).flatMap((bonus) =>
        bonus.kind === 'unit_mark' ? [bonus.mark] : [],
      ),
      ...DOOR_UNIT_IDS.flatMap((id) => doorRuleSteps(id).map((step) => step.ruleId)),
      // ...and the Reactor Shed hands RADIOACTIVE to whichever unit its holder names (2026-10-14).
      ...(EVERY_LOCATION.some((location) =>
        (location.bonuses ?? []).some((bonus) => bonus.kind === 'reactor_choice'),
      )
        ? ['radioactive']
        : []),
    ]);
    for (const id of UNIT_RULE_IDS) {
      const carried = UNIT_CATALOG.some((unit) => unit[id] === true);
      expect(carried || granted.has(id as never), id).toBe(true);
    }
  });

  /**
   * Scarcity, now measured in the dimension that actually decides whether a rule is a distinction.
   *
   * The bound used to be a third of the roster, from when the table held three rules. It holds
   * eight, and a third stopped being the right number the moment the marks pass added five: the
   * board asked for sheets that change what happens rather than scale a figure, and a bound tuned
   * to a three-row table would have capped that at ten units whatever the rules were.
   *
   * So the guard is split in two. Most of the roster still carries nothing, which is what keeps a
   * mark worth reading; and **no single rule may be on more than a fifth of it**, which is the
   * stricter half and the one the old check never made. Eight rules spread thin is a vocabulary.
   * One rule on half the roster is a stat with a name, and that is what this refuses.
   */
  it('leaves most of the roster carrying none, so a rule stays a distinction', () => {
    // Sheets, not the Geppetto's robots: they are made in a fight and carry TAUNT by construction.
    const sheets = UNIT_CATALOG.filter((unit) => unit.spawned !== true);
    const carrying = sheets.filter((unit) => unitRules(unit).length > 0);
    // Half, rounded up: FOCUS went on three sheets the maintainer named (2026-10-13) and put the
    // roster exactly at half, and the Hollow Men's Holds the Line (the same day, also by name) put
    // it half a sheet past. The stricter guard below is the one that keeps a rule a distinction.
    expect(carrying.length).toBeLessThanOrEqual(Math.ceil(sheets.length / 2));
  });

  it('keeps any one rule off most of the roster', () => {
    for (const id of UNIT_RULE_IDS) {
      const carrying = UNIT_CATALOG.filter((unit) => unit[id] === true);
      expect(carrying.length, id).toBeLessThanOrEqual(UNIT_CATALOG.length / 5);
    }
  });
});

/**
 * §A4: the ground a unit comes from, and what working it up is worth.
 *
 * The Kennels are what put Cyberhounds on the roster, so they are the case this reads best on. The rule is narrow on purpose: it is the *held*
 * level of the place that musters this unit, and nothing else on the map touches this unit's bill.
 */
describe('what a unit-producing location does to its own unit', () => {
  const hounds = findUnit('cyber_dogs')!;
  const levels = (level: number): ReadonlyMap<string, number> =>
    new Map([['steelbelt-kennels', level]]);

  it('is worth nothing while nobody holds the place that breeds them', () => {
    // The map is built from locations the crew holds, so "nobody holds it" is an absent key.
    expect(homeMusterBonus(hounds, new Map())).toEqual({ costPercent: 0, speedPercent: 0 });
    // Held, but at the level it is walked into at: an upgrade nobody has bought is worth nothing.
    expect(homeMusterBonus(hounds, levels(1))).toEqual({ costPercent: 0, speedPercent: 0 });
  });

  it('takes more off the further the place has been worked up', () => {
    expect(homeMusterBonus(hounds, levels(4))).toEqual({
      costPercent: 3 * MUSTER_COST_PER_LOCATION_LEVEL,
      speedPercent: 3 * MUSTER_SPEED_PER_LOCATION_LEVEL,
    });
    const top = homeMusterBonus(hounds, levels(MAX_LOCATION_LEVEL));
    // Two and seven a step since the ladder went to five (2026-10-06), the last level a double
    // step (2026-10-09): 10 and 35 at the top.
    expect(top).toEqual({ costPercent: 10, speedPercent: 35 });
    // And still inside the floor price and the speed's knee every other discount is competing for.
    expect(top.costPercent).toBeLessThan(MAX_MUSTER_DISCOUNT);
    expect(top.speedPercent).toBeLessThan(MUSTER_SPEED_KNEE);
  });

  it('does nothing at all for a unit no location on the map musters', () => {
    const razors = findUnit('razors')!;
    expect(locationsMustering(razors)).toEqual([]);
    expect(homeMusterBonus(razors, levels(MAX_LOCATION_LEVEL))).toEqual({
      costPercent: 0,
      speedPercent: 0,
    });
  });

  it('shows up on the bill and on the clock', () => {
    const home = homeMusterBonus(hounds, levels(MAX_LOCATION_LEVEL));
    expect(musterCost(hounds, 2, home.costPercent).caps!).toBeLessThan(musterCost(hounds, 2).caps!);
    expect(musterSecondsFor(hounds, 2, home.speedPercent)).toBeLessThan(
      musterSecondsFor(hounds, 2),
    );
  });

  /** The gate and the home are read off one authored list, so they cannot come apart. */
  it('reads the same link the unlock reads, in both directions', () => {
    for (const unit of PLAYER_UNITS) {
      for (const id of locationsMustering(unit)) {
        expect(unitsUnlockedByLocation(id), id).toContain(unit);
      }
    }
    // The best of two homes, not the sum: the Kennels in Bonded Row at 5 beat the Doghouse at 2.
    const best = homeMusterBonus(
      hounds,
      new Map([
        ['steelbelt-kennels', 2],
        ['bonded-row-kennels', MAX_LOCATION_LEVEL],
      ]),
    );
    expect(best).toEqual(homeMusterBonus(hounds, levels(MAX_LOCATION_LEVEL)));
  });
});

/**
 * The Combine's sheets (maintainer, 2026-09-19): met, never held.
 *
 * The other half of every roster invariant above. Those were scoped to `PLAYER_UNITS` when the
 * regime's units arrived, so a Combine sheet that grew a price or a gate by accident would be
 * measured by nothing at all; this is the block that measures it, and the block that holds every
 * door a player could reach one through shut.
 */
describe('the Combine roster (§A3)', () => {
  // Ten since 2026-10-07: Arca's command joined Ashfall's seven, and the new three are at the
  // end of the catalogue because a portrait's seed is its index (`art/manifest.ts`).
  it('has the ten units the maintainer named, and no others', () => {
    expect(COMBINE_UNITS.map((unit) => unit.id)).toEqual([
      'civic_levy',
      'greycoat',
      'street_enforcers',
      'suppressor',
      'syndic',
      'executioner',
      'directive_xero',
      'curate',
      'blood_priest',
      'hierarch',
    ]);
  });

  it('carries no price, no gate and no clock, because there is no door to muster one', () => {
    for (const unit of COMBINE_UNITS) {
      expect(unit.cost, unit.id).toEqual({});
      expect(unit.requires, unit.id).toEqual([]);
      expect(unit.musterSeconds, unit.id).toBe(0);
    }
  });

  it('is never unlocked, however much a crew has', () => {
    for (const unit of COMBINE_UNITS) {
      expect(isUnitUnlocked(unit, EVERYTHING), unit.id).toBe(false);
    }
    expect(unlockedUnits(EVERYTHING).some((unit) => isCombineUnit(unit))).toBe(false);
  });

  it('is in no tier a screen draws, and in the catalogue every engine reads', () => {
    for (const tier of UNIT_TIERS) {
      expect(
        unitsInTier(tier).some((unit) => isCombineUnit(unit)),
        tier,
      ).toBe(false);
    }
    for (const unit of COMBINE_UNITS) {
      expect(findUnit(unit.id), unit.id).toBe(unit);
      expect(isCombatUnit(unit), unit.id).toBe(true);
    }
    expect(PLAYER_UNITS.length + COMBINE_UNITS.length + SPAWNED_UNITS.length).toBe(
      UNIT_CATALOG.length,
    );
  });

  it('makes every leader one of a kind, and nobody else', () => {
    const uniques = COMBINE_UNITS.filter((unit) => unit.unique).map((unit) => unit.id);
    expect(uniques).toEqual([
      'syndic',
      'executioner',
      'directive_xero',
      'curate',
      'blood_priest',
      'hierarch',
    ]);
    for (const id of uniques) expect(findUnit(id)?.tier).toBe('legendary');
    // ...and the table of leaders is exactly that list, so a sheet cannot be unique and command
    // nothing, and a leader cannot command a district without a one-of-a-kind body to kill.
    expect([...COMBINE_LEADERS].map((leader) => leader.unitId).sort()).toEqual([...uniques].sort());
  });

  it('deals the damage the maintainer named for each', () => {
    const dealt = Object.fromEntries(COMBINE_UNITS.map((unit) => [unit.id, unit.stats.damageType]));
    expect(dealt).toEqual({
      civic_levy: 'blade',
      greycoat: 'ballistic',
      street_enforcers: 'energy',
      suppressor: 'ballistic',
      syndic: 'ballistic',
      executioner: 'blade',
      directive_xero: 'energy',
      curate: 'ballistic',
      blood_priest: 'chemical',
      hierarch: 'blunt',
    });
  });
});
