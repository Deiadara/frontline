import { describe, expect, it } from 'vitest';
import { RESEARCH_ITEMS } from '../research/tracks.js';
import { infirmaryRecoveryPercent } from './standing.js';
import {
  CASUALTY_RECOVERY_CEILING,
  casualtyRecoveryShare,
  recoverCasualties,
} from '../crew/effects.js';
import {
  RESOURCE_KEYS,
  STARTING_RESOURCES,
  canAfford,
  type PartialResources,
  type Resources,
} from '../resources.js';
import { districtUnitSlotCapacity, unitSlotsForHolding } from './unit-slots.js';
import {
  BUILDING_CATALOG,
  BUILDING_KINDS,
  type BuildingKind,
  BUILDING_LEVEL_CEILINGS,
  BUILDING_MAX_LEVEL,
  CENTRAL_BUILDING,
  buildingsUnlockedAt,
  describeBuildingRequirement,
  levelCeilingFor,
  nexusLevelFor,
} from './kinds.js';
import { blueprintForModification, modificationGateMet } from '../blueprints/index.js';
import { CITY_LOCATIONS, findDistrict } from '../city/index.js';
import type { Inventory } from '../items/inventory.js';
import { isAdvancedModification, modificationBuildRefusal, modificationSlots } from './addons.js';
import { scrapyardLevelForModification } from './scrapyard.js';
import {
  MAX_MODIFICATION_SLOTS,
  MODIFICATIONS,
  MODIFICATIONS_PER_BUILDING,
  fitsIn,
  MODIFICATION_SLOT_LEVELS,
  findModification,
  modificationSlotLevelsFor,
  modificationSlotsAt,
  modificationsFor,
  nextModificationSlotLevel,
  type ModificationSpec,
} from './modifications.js';
import {
  buildingLevel,
  isBuildingUnlocked,
  unmetRequirements,
  modificationCapacity,
  nextStructureLevel,
  nexusShortfall,
  structureLevelCap,
  atLevelCeiling,
  type Building,
} from './state.js';
import { MAX_EFFECT_REDUCTION, districtEffects, localProductionPercent } from './effects.js';
import {
  BUILDING_COST_GROWTH,
  GENERATOR_TIME_DISCOUNT_PER_LEVEL,
  LATE_COST_FROM_LEVEL,
  baseBuildSeconds,
  BUILDING_PRICE_RISE,
  baseBuildingCost,
  buildDiscountFor,
  buildingBuildSeconds,
  buildingCost,
  generatorTimeDiscount,
} from './cost.js';
import {
  BUILD_BOOST_PERCENT,
  BUILD_BOOST_OIL_PER_LEVEL,
  boostedQueue,
  buildBoostActive,
  buildBoostOilCost,
  buildBoostPercent,
} from './boost.js';
import { NEXUS_LADDERS, levelCapForNexus, nexusLevelForUpgrade } from './kinds.js';
import {
  GATE_DEFENSE_PERCENT_PER_LEVEL,
  GATE_INTEL_RESISTANCE_PER_LEVEL,
  MAX_GAUNTLET_MUSTER_BONUS,
  MUSTER_SUPPLIES_PER_GREENHOUSE_LEVEL,
  MUSTER_TIME_PER_GAUNTLET_LEVEL,
  gateDefensePercent,
  gateIntelResistancePercent,
  musterSuppliesReduction,
  musterTimeReduction,
} from './standing.js';
import { UNIT_CATALOG, findUnit } from '../units/catalog.js';
import { musterCost, musterSecondsFor } from '../units/muster.js';
import {
  HOUSING_BASE,
  PRODUCING_BUILDINGS,
  STORAGE_BASE,
  accrueProduction,
  buildingProduction,
  districtProduction,
  productionRates,
  unitSlotCapacity,
  storageCapacity,
  storageCapacityFor,
  type ProductionCarry,
} from './production.js';
import {
  districtDefense,
  payrollBonusPercent,
  factionXpBonus,
  researchTimeReduction,
  researchTimeCut,
  RESEARCH_TIME_CEILING,
  RESEARCH_COST_PER_LAB_LEVEL,
  labResearchCostCut,
} from './standing.js';
import {
  BASE_BUILD_QUEUE,
  BUILD_QUEUE_RESEARCH_ID,
  MAX_BUILD_QUEUE,
  buildQueueCapacity,
  applyQueueEntry,
  isUnlockedForQueue,
  nextQueuedLevel,
  projectedBuildings,
  queueCompletesAt,
  queueStartsAt,
  splitDueQueue,
  type BuildQueue,
} from './queue.js';

/**
 * The district (GDD §A1): eleven structures, a build queue, a power grid and seventy-seven
 * modifications.
 *
 * Where a claim can be checked against something other than the constant that produced it, it is:
 * the build-time ladder is asserted in *seconds, minutes and hours* rather than against
 * `BUILDING_TIME_GROWTH`, and the morale drift is asserted to converge rather than to equal one
 * particular exponential. A test that recomputes the source cannot fail when the source is wrong.
 */

const HOUR_MS = 3_600_000;

const build = (kind: (typeof BUILDING_KINDS)[number], level: number): Building => ({
  id: `b-${kind}`,
  kind,
  level,
  modifications: [],
});

/** What `POST /overseer` mints. */
const NEW_DISTRICT: Building[] = [build('nexus', 1), build('generator', 1)];

describe('the catalogue (§A1)', () => {
  it('holds the eleven the board still names, each with a spec', () => {
    expect(BUILDING_KINDS).toHaveLength(11);
    expect(new Set(BUILDING_KINDS).size).toBe(11);
    for (const kind of BUILDING_KINDS) {
      const spec = BUILDING_CATALOG[kind];
      expect(spec.name, kind).toBeTruthy();
      expect(spec.shortName.length, kind).toBeLessThanOrEqual(12);
      expect(spec.description, kind).toBeTruthy();
      // The field that stops a dead `output` shipping again: every structure states its mechanic.
      expect(spec.role, kind).toBeTruthy();
    }
  });

  it('gates nothing behind the Nexus but itself, and unlocks the rest as it grows', () => {
    expect(nexusLevelFor(CENTRAL_BUILDING)).toBe(0);
    const gates = BUILDING_KINDS.map(nexusLevelFor);
    for (const gate of gates) {
      expect(gate).toBeGreaterThanOrEqual(0);
      expect(gate).toBeLessThan(BUILDING_MAX_LEVEL);
    }
    // Something is available from the very first Nexus level, or a new district has nothing to do.
    expect(buildingsUnlockedAt(1).length).toBeGreaterThan(0);
    // And the ladder actually spreads out rather than dumping everything at level 1. Six distinct
    // rungs across eleven structures: §B1 pulled the Gate, the Lab and the Gauntlet down the
    // ladder, so the *first* level of several now opens together and the difference between them
    // is in the per-level table above rather than in where they start.
    expect(new Set(gates).size).toBeGreaterThanOrEqual(6);
  });

  it('§A2: the Cistern is gone from the catalogue outright', () => {
    expect(BUILDING_KINDS as readonly string[]).not.toContain('cistern');
    expect(Object.keys(BUILDING_CATALOG)).not.toContain('cistern');
  });

  it('§B4: charges for the Generator mainly in oil', () => {
    const { baseCost } = BUILDING_CATALOG.generator;
    const oil = baseCost.oil ?? 0;
    for (const [key, amount] of Object.entries(baseCost)) {
      if (key === 'oil') continue;
      expect(oil, `oil vs ${key}`).toBeGreaterThan(amount ?? 0);
    }
  });

  it('prices every structure in something, and never in nothing', () => {
    for (const kind of BUILDING_KINDS) {
      const lines = Object.values(BUILDING_CATALOG[kind].baseCost);
      expect(lines.length, kind).toBeGreaterThan(0);
      for (const amount of lines) expect(amount, kind).toBeGreaterThan(0);
    }
  });
});

describe('level caps and unlocks (§A1)', () => {
  it('holds each structure where its own ladder says, and stops the Nexus at the ceiling', () => {
    // §B1: the Greenhouse's ladder wants Nexus 6 for level 9, so a Nexus 5 district stops at 8.
    const district = [build('nexus', 5), build('greenhouse', 8)];
    expect(structureLevelCap('nexus', district)).toBe(BUILDING_MAX_LEVEL);
    expect(structureLevelCap('greenhouse', district)).toBe(8);
    expect(nextStructureLevel('greenhouse', district)).toBeNull();
    expect(nextStructureLevel('nexus', district)).toBe(6);
    // ...and the Gate's ladder is shallower, so the same Nexus carries it four levels further.
    expect(structureLevelCap('gate', district)).toBe(12);
  });

  it('caps everything at zero when no Nexus is standing', () => {
    expect(structureLevelCap('greenhouse', [])).toBe(0);
    expect(nextStructureLevel('greenhouse', [])).toBeNull();
  });

  it('stops the Nexus itself at the ceiling', () => {
    expect(nextStructureLevel('nexus', [build('nexus', BUILDING_MAX_LEVEL)])).toBeNull();
  });

  it('locks a structure until the Nexus reaches its gate, then unlocks it', () => {
    const gate = nexusLevelFor('garage');
    // Everything *except* the Nexus clause satisfied, so this isolates the Nexus rung.
    const rest = (nexus: number) => [
      build('nexus', nexus),
      build('scrapyard', 20),
      build('generator', 20),
    ];
    expect(isBuildingUnlocked('garage', rest(gate - 1), 99)).toBe(false);
    expect(isBuildingUnlocked('garage', rest(gate), 99)).toBe(true);
  });

  /**
   * §A1/§I3: the Grepolis shape: a structure waits on the *district* and on the *crew*.
   *
   * Both halves asserted from a district that satisfies everything else, so each case names one
   * unmet clause and nothing else. Without the isolation a test like this passes for the wrong
   * reason forever the moment any other rung moves.
   */
  it('holds a structure back on another structure, and on the crew’s own level', () => {
    const maxed = BUILDING_KINDS.filter((kind) => kind !== 'garage').map((kind) =>
      build(kind, levelCeilingFor(kind)),
    );

    // Everything standing, crew too green: the level clause alone is unmet.
    const green = unmetRequirements('garage', maxed, 1);
    expect(green).toHaveLength(1);
    expect(green[0]).toEqual({ kind: 'player_level', level: 20 });

    // Veteran crew, no Scrapyard: the building clause alone is unmet.
    const noYard = maxed.filter((building) => building.kind !== 'scrapyard');
    const missing = unmetRequirements('garage', noYard, 99);
    expect(missing).toHaveLength(1);
    expect(missing[0]).toEqual({ kind: 'building', building: 'scrapyard', level: 7 });

    // And both at once, which is the case the ladder is built out of.
    expect(unmetRequirements('garage', noYard, 1)).toHaveLength(2);
  });

  it('says every clause in words a player can act on', () => {
    for (const kind of BUILDING_KINDS) {
      for (const clause of BUILDING_CATALOG[kind].requires) {
        const line = describeBuildingRequirement(clause);
        expect(line, kind).toMatch(/\d/);
        expect(line.length, kind).toBeGreaterThan(8);
      }
    }
  });

  /** A ladder where nothing waits on the crew is a ladder with one axis. */
  it('gates some structures on the crew and some only on the district', () => {
    const onCrew = BUILDING_KINDS.filter((kind) =>
      BUILDING_CATALOG[kind].requires.some((clause) => clause.kind === 'player_level'),
    );
    const onOthers = BUILDING_KINDS.filter((kind) =>
      BUILDING_CATALOG[kind].requires.some(
        (clause) => clause.kind === 'building' && clause.building !== CENTRAL_BUILDING,
      ),
    );
    expect(onCrew.length).toBeGreaterThanOrEqual(3);
    expect(onOthers.length).toBeGreaterThanOrEqual(5);
    // And several carry both, which is what "sometimes both" has to mean to be true.
    expect(onCrew.filter((kind) => onOthers.includes(kind)).length).toBeGreaterThanOrEqual(3);
  });
});

describe('what a level costs and how long it takes (§A1, §D3)', () => {
  it('never gets cheaper in any material as it climbs', () => {
    for (const kind of BUILDING_KINDS) {
      for (let level = 2; level <= levelCeilingFor(kind); level += 1) {
        const lower = baseBuildingCost(kind, level - 1);
        const higher = baseBuildingCost(kind, level);
        for (const key of RESOURCE_KEYS) {
          expect(higher[key] ?? 0, `${kind} ${key} at ${level}`).toBeGreaterThanOrEqual(
            lower[key] ?? 0,
          );
        }
      }
    }
  });

  it('makes the top of the tree a campaign rather than a wall', () => {
    // ~100x from level 1 to level 20: expensive enough to pace, cheap enough to reach.
    const ratio = BUILDING_COST_GROWTH ** (BUILDING_MAX_LEVEL - 1);
    expect(ratio).toBeGreaterThan(50);
    expect(ratio).toBeLessThan(200);
  });

  /**
   * The maintainer's ladder, in the maintainer's own units: "early game is low minutes, mid game is
   * hours and end game is day".
   *
   * Asserted in minutes and hours rather than against {@link BUILDING_TIME_GROWTH}, so a reader can
   * check it against the request rather than against the arithmetic. Every band is a real bound in
   * both directions: a one-sided band would pass on a catalogue of zeroes.
   *
   * Read against each structure's own {@link levelCeilingFor}, which is what makes the Infirmary
   * and the Garage fit the same shape as everybody else on ten rungs instead of twenty.
   */
  it('runs low minutes → hours → most of a day up each structure’s own ladder', () => {
    const MINUTE = 60;
    const HOUR = 3600;

    // Early: the first level of every plot a district can open before the Nexus reaches 10.
    const early = BUILDING_KINDS.filter((kind) => nexusLevelFor(kind) < 10);
    expect(early.length, 'the early plots').toBe(9);
    for (const kind of early) {
      expect(baseBuildSeconds(kind, 1), `${kind} L1`).toBeGreaterThanOrEqual(2 * MINUTE);
      expect(baseBuildSeconds(kind, 1), `${kind} L1`).toBeLessThanOrEqual(3 * MINUTE);
    }

    // The two late plots open at about an hour instead, because they unlock at Nexus 10 and 12 and
    // then have ten rungs to climb rather than twenty. A two-minute first level would put their
    // whole ladder inside an afternoon.
    const late = BUILDING_KINDS.filter((kind) => nexusLevelFor(kind) >= 10);
    expect(late).toEqual(['infirmary', 'garage']);
    for (const kind of late) {
      expect(baseBuildSeconds(kind, 1), `${kind} L1`).toBeGreaterThan(HOUR);
      expect(baseBuildSeconds(kind, 1), `${kind} L1`).toBeLessThan(1.5 * HOUR);
    }

    // Mid: three fifths of the way up its own ladder, every structure is into the hours. Level 12
    // of a twenty-rung structure, level 6 of a ten-rung one.
    for (const kind of BUILDING_KINDS) {
      const level = Math.round(levelCeilingFor(kind) * 0.6);
      const seconds = baseBuildSeconds(kind, level);
      expect(seconds, `${kind} L${level}`).toBeGreaterThan(HOUR);
      expect(seconds, `${kind} L${level}`).toBeLessThan(8 * HOUR);
    }

    // End: the last level of anything is the better part of a day, and the Nexus is the longest of
    // them because the maintainer asked for it to finish in the 30 hour range.
    const ceilings = BUILDING_KINDS.map((kind) => baseBuildSeconds(kind, levelCeilingFor(kind)));
    for (const [index, seconds] of ceilings.entries()) {
      expect(seconds, `${BUILDING_KINDS[index]} at its ceiling`).toBeGreaterThanOrEqual(20 * HOUR);
      expect(seconds, `${BUILDING_KINDS[index]} at its ceiling`).toBeLessThanOrEqual(30 * HOUR);
    }
    expect(Math.max(...ceilings)).toBe(baseBuildSeconds(CENTRAL_BUILDING, BUILDING_MAX_LEVEL));
  });

  /**
   * The constraint the openers were compressed for, pinned so it cannot be undone by halves.
   *
   * One {@link BUILDING_TIME_GROWTH} for every structure means the ratio between any two of them is
   * the same at every level: the 8x spread the maintainer's sheet had at level 1 (a Gate at 60
   * seconds, a Lab at 500) would be an 8x spread at the ceiling too, and the endings were asked to
   * come out flat. The endings won. If somebody re-spreads the openers without giving each
   * structure its own growth rate, this is the test that says what it cost.
   */
  it('keeps the openers as tightly grouped as the endings, because one rate cannot do both', () => {
    const ordinary = BUILDING_KINDS.filter((kind) => levelCeilingFor(kind) === BUILDING_MAX_LEVEL);
    const first = ordinary.map((kind) => baseBuildSeconds(kind, 1));
    const last = ordinary.map((kind) => baseBuildSeconds(kind, BUILDING_MAX_LEVEL));
    expect(Math.max(...first) / Math.min(...first)).toBeLessThan(1.5);
    expect(Math.max(...last) / Math.min(...last)).toBeLessThan(1.5);
  });

  it('§B4: discounts every *other* structure as the Generator grows, and never itself', () => {
    const high = [build('nexus', BUILDING_MAX_LEVEL), build('generator', BUILDING_MAX_LEVEL)];
    expect(generatorTimeDiscount('generator', high)).toBe(0);
    expect(generatorTimeDiscount('greenhouse', high)).toBeGreaterThan(0);

    // Materials are untouched: §B4 moved the *clock* and deleted the cost discount outright.
    expect(buildingCost('greenhouse', 1, high).oil).toBe(baseBuildingCost('greenhouse', 1).oil);
    expect(buildingBuildSeconds('greenhouse', 1, high)).toBeLessThan(
      baseBuildSeconds('greenhouse', 1),
    );
  });

  it('never lets a discount make a material free or a build instant', () => {
    const stacked = [
      { ...build('nexus', BUILDING_MAX_LEVEL) },
      { ...build('lab', 20), modifications: ['lab_process_cell'] },
      { ...build('garage', 10), modifications: ['garage_machine_shop'] },
      { ...build('quarters', 20), modifications: ['quarters_prefab_stacks'] },
    ];
    const cost = buildingCost('greenhouse', 1, stacked);
    for (const key of Object.keys(baseBuildingCost('greenhouse', 1))) {
      expect(cost[key as keyof Resources], key).toBeGreaterThanOrEqual(1);
    }
    expect(buildingBuildSeconds('greenhouse', 1, stacked)).toBeGreaterThanOrEqual(1);
    expect(buildDiscountFor('greenhouse', stacked).timePercent).toBeLessThanOrEqual(
      MAX_EFFECT_REDUCTION,
    );
  });

  it('leaves a new district able to afford its first few plots', () => {
    const affordable = BUILDING_KINDS.filter(
      (kind) =>
        isBuildingUnlocked(kind, NEW_DISTRICT, 1) &&
        canAfford(STARTING_RESOURCES, buildingCost(kind, 1, NEW_DISTRICT)),
    );
    // Not a formality: this is the whole opening. A starting stockpile that covers nothing is a
    // dead first session, and one that covers everything is no decision at all.
    expect(affordable.length).toBeGreaterThanOrEqual(2);
  });

  /**
   * The shape of the opening, pinned (bug pass, 2026-09-22).
   *
   * `STARTING_RESOURCES` carried a paragraph describing that shape and naming a `build.test.ts`
   * that pinned it. No such file has ever existed, and every claim in the paragraph was wrong:
   * it said oil was the resource that ended the opening when oil over the same plots is 40
   * against 120 held, and that the level-2 Nexus "stays out of reach" when it is affordable on
   * the starting stockpile with 88 caps to spare. A comment nothing checks is a comment that
   * drifts, and this one had drifted all the way to the opposite of the truth.
   *
   * So this is the missing test. The claims are written as properties rather than as the four
   * numbers, except where a number *is* the claim, so a retune moves the figures without
   * reddening, and a retune that changes the **shape** reddens.
   */
  describe('the shape of the opening', () => {
    /** Every plot a Nexus-1 district can actually lay, which is the whole of the first session. */
    const layable = BUILDING_KINDS.filter(
      (kind) =>
        !NEW_DISTRICT.some((standing) => standing.kind === kind) &&
        isBuildingUnlocked(kind, NEW_DISTRICT, 1),
    );

    const billFor = (kinds: readonly BuildingKind[]): PartialResources =>
      kinds.reduce<PartialResources>((total, kind) => {
        for (const [key, amount] of Object.entries(buildingCost(kind, 1, NEW_DISTRICT))) {
          total[key as keyof PartialResources] =
            (total[key as keyof PartialResources] ?? 0) + (amount ?? 0);
        }
        return total;
      }, {});

    it('lets a new crew lay every opening plot on its own, and not all of them at once', () => {
      expect(layable.length).toBeGreaterThanOrEqual(3);
      for (const kind of layable) {
        expect(canAfford(STARTING_RESOURCES, buildingCost(kind, 1, NEW_DISTRICT)), kind).toBe(true);
      }
      // Tight but not dead: the whole opening together is out of reach, so which plots and in
      // what order is a real decision rather than a formality.
      expect(canAfford(STARTING_RESOURCES, billFor(layable))).toBe(false);
    });

    it('runs out of planks first, which is the wall the opening is tuned around', () => {
      const bill = billFor(layable);
      const short = RESOURCE_KEYS.filter((key) => (bill[key] ?? 0) > STARTING_RESOURCES[key]);
      // Exactly one material binds, and it is timber. Two would mean the opening is walled twice
      // and the tuning note in `resources.ts` is describing something else again.
      expect(short).toEqual(['planks']);
    });

    it('does not put the second Nexus out of reach, whatever the old comment said', () => {
      // The correction itself, asserted: the level-2 Nexus is affordable on day one. If a retune
      // ever does push it out of reach that is a real design change, and it should be made
      // deliberately rather than discovered in a stale paragraph.
      expect(canAfford(STARTING_RESOURCES, buildingCost('nexus', 2, NEW_DISTRICT))).toBe(true);
    });
  });
});

describe('§B1: the Nexus permission table', () => {
  it('asks a Nexus level of every upgrade, per building and per level', () => {
    for (const kind of BUILDING_KINDS) {
      if (kind === CENTRAL_BUILDING) continue;
      const rungs = Array.from({ length: levelCeilingFor(kind) }, (_, index) =>
        nexusLevelForUpgrade(kind, index + 1),
      );
      // Never steps down: a level being legal while the one below it is not is unplayable.
      for (let i = 1; i < rungs.length; i += 1) {
        expect(rungs[i], `${kind} level ${i + 1}`).toBeGreaterThanOrEqual(rungs[i - 1] as number);
      }
      // And it actually climbs: a flat ladder is the rule the table replaced.
      expect(rungs.at(-1), kind).toBeGreaterThan(rungs[0] as number);
    }
  });

  it('is asymmetric: the Gate and the Lab do not want the same Nexus at the same level', () => {
    expect(nexusLevelForUpgrade('gate', 5)).toBe(1);
    expect(nexusLevelForUpgrade('lab', 5)).toBe(4);
    // The board's own example, and the general claim behind it: some pair of structures disagrees
    // at every level worth reaching.
    const disagreements = Array.from({ length: BUILDING_MAX_LEVEL }, (_, index) => {
      const level = index + 1;
      // Only the structures that can be ordered to this level at all: a Garage's rung at 15 is not
      // a disagreement about anything, because there is no fifteenth Garage.
      const wanted = BUILDING_KINDS.filter(
        (kind) => kind !== CENTRAL_BUILDING && levelCeilingFor(kind) >= level,
      ).map((kind) => nexusLevelForUpgrade(kind, level));
      return new Set(wanted).size;
    });
    expect(Math.min(...disagreements)).toBeGreaterThan(1);
  });

  it('caps a structure where its own ladder says, not where the Nexus stands', () => {
    const nexusAt = (level: number): Building[] => [build(CENTRAL_BUILDING, level)];
    // The old rule was `cap === nexus level` for everything. It no longer holds for anything.
    expect(structureLevelCap('gate', nexusAt(2))).toBeGreaterThan(2);
    expect(structureLevelCap('lab', nexusAt(2))).toBe(0);
    expect(levelCapForNexus('gate', BUILDING_MAX_LEVEL)).toBe(BUILDING_MAX_LEVEL);
    // ...and a finished Nexus still will not sign a Garage past its own ten rungs.
    expect(levelCapForNexus('garage', BUILDING_MAX_LEVEL)).toBe(10);
    // The Nexus answers to nobody.
    expect(NEXUS_LADDERS[CENTRAL_BUILDING]).toHaveLength(0);
    expect(structureLevelCap(CENTRAL_BUILDING, nexusAt(1))).toBe(BUILDING_MAX_LEVEL);
  });

  it('says which Nexus level a refused upgrade wants, before anything is spent', () => {
    const district = [build(CENTRAL_BUILDING, 2), build('lab', 4)];
    const short = nexusShortfall('lab', district);
    expect(short).not.toBeNull();
    expect(short?.needed).toBe(nexusLevelForUpgrade('lab', 5));
    expect(short?.at).toBe(2);
    // ...and says nothing when the Nexus is not what is in the way.
    expect(nexusShortfall('gate', [build(CENTRAL_BUILDING, 20), build('gate', 1)])).toBeNull();
  });
});

describe('§B4: the Generator pays for the clock', () => {
  it('takes time off every other structure and nothing off its own', () => {
    const strong = [build(CENTRAL_BUILDING, 10), build('generator', 10)];
    expect(generatorTimeDiscount('lab', strong)).toBe(10 * GENERATOR_TIME_DISCOUNT_PER_LEVEL);
    expect(generatorTimeDiscount('generator', strong)).toBe(0);
    expect(buildingBuildSeconds('lab', 3, strong)).toBeLessThan(baseBuildSeconds('lab', 3));
  });

  it('takes nothing off materials any more: the Nexus discount is gone, not moved', () => {
    const bare = [build(CENTRAL_BUILDING, 1)];
    const grand = [
      build(CENTRAL_BUILDING, BUILDING_MAX_LEVEL),
      build('generator', BUILDING_MAX_LEVEL),
    ];
    expect(buildDiscountFor('lab', grand).costPercent).toBe(0);
    expect(buildingCost('lab', 4, grand)).toEqual(buildingCost('lab', 4, bare));
    // ...and the Nexus no longer buys a second of anybody's clock on its own.
    const nexusOnly = [build(CENTRAL_BUILDING, BUILDING_MAX_LEVEL)];
    expect(buildDiscountFor('lab', nexusOnly).timePercent).toBe(0);
  });

  it('prices the burn off the Generator that sells it, and refuses to stack', () => {
    expect(buildBoostOilCost([build('generator', 4)])).toBe(4 * BUILD_BOOST_OIL_PER_LEVEL);
    expect(buildBoostOilCost([])).toBe(0);

    const now = new Date('2026-01-01T00:00:00.000Z');
    const running = new Date(now.getTime() + 3_600_000).toISOString();
    expect(buildBoostActive(running, now)).toBe(true);
    expect(buildBoostActive(new Date(now.getTime() - 1).toISOString(), now)).toBe(false);
    expect(buildBoostActive(null, now)).toBe(false);
    expect(buildBoostPercent(running, now)).toBe(BUILD_BOOST_PERCENT);
    expect(buildBoostPercent(null, now)).toBe(0);
  });

  it('reaches work already in the queue, keeping the head order’s own progress', () => {
    const now = new Date('2026-01-01T01:00:00.000Z');
    const queue = [
      {
        id: 'a',
        kind: 'lab' as const,
        level: 3,
        startedAt: new Date(now.getTime() - 1000 * 1000).toISOString(),
        durationSeconds: 2000,
        paid: {},
        parts: {},
      },
      {
        id: 'b',
        kind: 'gate' as const,
        level: 2,
        startedAt: new Date(now.getTime() + 1000 * 1000).toISOString(),
        durationSeconds: 800,
        paid: {},
        parts: {},
      },
    ];
    const boosted = boostedQueue(queue, now, BUILD_BOOST_PERCENT);
    // The head has 1000s served and 1000s left; a quarter comes off the part not yet worked.
    expect(boosted[0]?.durationSeconds).toBe(1750);
    expect(boosted[0]?.startedAt).toBe(queue[0]?.startedAt);
    // Everything behind it has not started, so its whole clock shrinks and it re-links.
    expect(boosted[1]?.durationSeconds).toBe(600);
    expect(Date.parse(boosted[1]?.startedAt ?? '')).toBe(
      Date.parse(boosted[0]?.startedAt ?? '') + 1750 * 1000,
    );
    // And a queue with no burn on it is handed straight back.
    expect(boostedQueue(queue, now, 0)).toBe(queue);
  });
});

describe('what the district makes (§A1)', () => {
  it('produces nothing from a district that has nothing to produce with', () => {
    for (const kind of BUILDING_KINDS) {
      expect(buildingProduction(kind, []), kind).toEqual({});
    }
  });

  it('§B5: grows more supplies the higher the Greenhouse goes', () => {
    const small = buildingProduction('greenhouse', [build('greenhouse', 5)]);
    const large = buildingProduction('greenhouse', [build('greenhouse', 10)]);
    expect(large.supplies ?? 0).toBeGreaterThan(small.supplies ?? 0);
    // §A2: a maxed Greenhouse must not be poorer than it was when the Cistern fed it. The old
    // pairing was 12/level x (1 + 3% x 20), which is the figure this has to clear.
    const maxed = buildingProduction('greenhouse', [build('greenhouse', BUILDING_MAX_LEVEL)]);
    expect(maxed.supplies ?? 0).toBeGreaterThanOrEqual(12 * BUILDING_MAX_LEVEL * 1.6);
  });

  it('applies a structure’s own production modifications to itself and to nothing else', () => {
    const boosted: Building[] = [
      { ...build('greenhouse', 5), modifications: ['greenhouse_insect_farm'] },
      build('scrapyard', 5),
    ];
    const plain = [build('greenhouse', 5), build('scrapyard', 5)];

    expect(buildingProduction('greenhouse', boosted).supplies ?? 0).toBeGreaterThan(
      buildingProduction('greenhouse', plain).supplies ?? 0,
    );
    expect(buildingProduction('scrapyard', boosted)).toEqual(
      buildingProduction('scrapyard', plain),
    );
    expect(localProductionPercent(boosted[0])).toBeGreaterThan(0);
    expect(localProductionPercent(boosted[1])).toBe(0);
  });

  it('§A1: nothing burns oil to keep the lights on, and the Generator now makes it', () => {
    /*
     * This used to assert a flat zero, from when the grid was removed: a district with a Generator
     * and no salvage line had been running an oil deficit from its first second, and "the grid is
     * gone" meant the structure produced nothing either way.
     *
     * The Generator is the fuel line now (maintainer request, 2026-09-15), so the half of that
     * which still has to hold is the half that was the bug: it never comes out **negative**. A
     * district is never poorer for having built one.
     */
    const generator = districtProduction(NEW_DISTRICT).perHour.oil ?? 0;
    expect(generator).toBeGreaterThan(0);

    // ...and it is the Generator making it, not something else in a starting district.
    const withoutOne = NEW_DISTRICT.filter((one) => one.kind !== 'generator');
    expect(districtProduction(withoutOne).perHour.oil ?? 0).toBe(0);
  });

  it('accrues over elapsed hours and banks whole units, carrying the rest', () => {
    const district = [build('nexus', 1), build('generator', 1), build('greenhouse', 1)];
    const stock: Resources = { ...STARTING_RESOURCES, supplies: 0 };
    const oneHour = accrueProduction(stock, district, 1);
    const halfHour = accrueProduction(stock, district, 0.5);

    expect(oneHour.resources.supplies).toBeGreaterThan(0);
    expect(Number.isInteger(oneHour.resources.supplies)).toBe(true);
    expect(Number.isInteger(halfHour.resources.supplies)).toBe(true);

    // Two half-hours must equal one hour, or a player is paid for how often they refresh. What
    // makes that true with an integral stockpile is the carry, so the comparison is of the *sum*.
    const twice = accrueProduction(halfHour.resources, district, 0.5, undefined, halfHour.carry);
    const held = (accrual: ReturnType<typeof accrueProduction>): number =>
      accrual.resources.supplies + (accrual.carry.supplies ?? 0);
    expect(held(twice)).toBeCloseTo(held(oneHour), 6);
  });

  it('pays out a rate below one an hour instead of rounding it to nothing', () => {
    // The Scrapyard makes a quarter of a high-quality metal per level-hour. Settled a minute at a
    // time, an accrual that rounded each step would pay zero for ever, which is exactly the bug a
    // whole-number stockpile invites. Eight hours drip-fed must bank what eight hours pays.
    const district = [build('nexus', 1), build('generator', 2), build('scrapyard', 1)];
    const stock: Resources = { ...STARTING_RESOURCES, highQualityMetal: 0 };
    const HOURS = 8;

    const oneShot = accrueProduction(stock, district, HOURS);

    let held = stock;
    let carry: ProductionCarry = {};
    for (let minute = 0; minute < 60 * HOURS; minute++) {
      const accrual = accrueProduction(held, district, 1 / 60, undefined, carry);
      held = accrual.resources;
      carry = accrual.carry;
      expect(Number.isInteger(held.highQualityMetal)).toBe(true);
    }

    // Banked, not merely owed: a carry that never turned into a unit would be the same bug wearing
    // a different hat.
    expect(held.highQualityMetal).toBeGreaterThanOrEqual(1);
    expect(held.highQualityMetal + (carry.highQualityMetal ?? 0)).toBeCloseTo(
      oneShot.resources.highQualityMetal + (oneShot.carry.highQualityMetal ?? 0),
      6,
    );
  });

  /*
   * Thirty oil an hour for three hours is ninety, not eighty-nine with a carry of 0.9999999. The
   * walk's hours are milliseconds over an hour, and the sum of the pieces fell a hair under the
   * whole, so the stockpile read one short of the arithmetic at exact boundaries.
   */
  it('banks every whole unit the arithmetic owes, however the window was cut', () => {
    const district = [build('generator', 5), build('apothecary', BUILDING_MAX_LEVEL)];
    const stock: Resources = { ...STARTING_RESOURCES, oil: 0 };
    for (let pieces = 2; pieces <= 60; pieces++) {
      let held = stock;
      let carry: ProductionCarry = {};
      for (let piece = 0; piece < pieces; piece++) {
        const accrual = accrueProduction(held, district, 3 / pieces, undefined, carry);
        held = accrual.resources;
        carry = accrual.carry;
      }
      expect({ pieces, oil: held.oil, carry: carry.oil }).toEqual({ pieces, oil: 90 });
    }
  });

  /*
   * The rate the Production panel prints is the rate the accrual pays: the structures and the
   * ground, the crew's line speed on both, and a resource's own yield added to it (maintainer,
   * 2026-10-01: yield adds to production like every other pair of sources, never multiplies).
   */
  it('quotes the hourly rate the accrual then pays, crew and ground included', () => {
    const district = [build('generator', 5), build('scrapyard', 4), build('apothecary', 20)];
    const crew = {
      productionPercent: 20,
      storageCapacityPercent: 0,
      resourceYieldPercent: { oil: 50 },
    };
    const ground = { caps: 7, scrap: 3 };
    const rates = productionRates(district, crew, ground);
    expect(rates.oil).toBeCloseTo(30 * (1 + 0.2 + 0.5), 9);
    expect(rates.caps).toBeCloseTo(7 * 1.2, 9);
    expect(rates.scrap).toBeCloseTo((40 + 3) * 1.2, 9);

    const empty: Resources = { ...STARTING_RESOURCES, oil: 0, scrap: 0, caps: 0 };
    const banked = accrueProduction(empty, district, 10, crew, {}, ground);
    for (const key of ['oil', 'caps', 'scrap'] as const) {
      expect(banked.resources[key] + (banked.carry[key] ?? 0), key).toBeCloseTo(
        (rates[key] ?? 0) * 10,
        6,
      );
    }
  });

  /*
   * §A4, maintainer ruling 2026-09-29: a raid cuts "all production by buildings". The held ground
   * is not a building and runs whole, so a crew living partly off its ground loses only the
   * structures' share. Scrap is made by both here, which is what separates the two readings.
   */
  it("takes a raid's cut off the structures and leaves the ground whole", () => {
    const district = [build('generator', 5), build('scrapyard', 4)];
    const crew = { productionPercent: 20, storageCapacityPercent: 0 };
    const ground = { caps: 7, scrap: 3 };
    const raided = productionRates(district, { ...crew, raidCutPercent: 30 }, ground);
    expect(raided.oil).toBeCloseTo(30 * 0.7 * 1.2, 9);
    expect(raided.caps).toBeCloseTo(7 * 1.2, 9);
    expect(raided.scrap).toBeCloseTo((40 * 0.7 + 3) * 1.2, 9);
    // No cut is no change, and the accrual pays the cut rate.
    expect(productionRates(district, { ...crew, raidCutPercent: 0 }, ground)).toEqual(
      productionRates(district, crew, ground),
    );
    const empty: Resources = { ...STARTING_RESOURCES, oil: 0, scrap: 0, caps: 0 };
    const banked = accrueProduction(
      empty,
      district,
      10,
      { ...crew, raidCutPercent: 30 },
      {},
      ground,
    );
    expect(banked.resources.scrap + (banked.carry.scrap ?? 0)).toBeCloseTo(
      (raided.scrap ?? 0) * 10,
      6,
    );
  });

  it('does not bank a whole unit for a fraction of one made', () => {
    // A level-1 Scrapyard makes a little over one high-quality metal an hour, so a settle covering
    // half a minute makes about a hundredth of one. Rounding that up is a printing press and
    // rounding it to zero means a client that polls fast earns nothing at all.
    const district = [build('nexus', 1), build('scrapyard', 1)];
    const stock: Resources = { ...STARTING_RESOURCES };
    const halfAMinute = 30 / 3600;

    const { perHour } = districtProduction(district);
    /*
     * The premise is that **the window** makes a fraction, not that the hourly rate is one.
     *
     * This used to assert `perHour < 1`, which was a proxy for the same thing and stopped being
     * true the moment the Scrapyard absorbed the Garage's output (§B11): the rate went to 1.25 and
     * the test failed while the behaviour it guards was untouched. Asserting the amount actually
     * made in the window says what the test is about and survives a retune of the rate.
     */
    const madeInWindow = (perHour.highQualityMetal ?? 0) * halfAMinute;
    expect(
      madeInWindow,
      'this test is meaningless unless the window makes a fraction of something',
    ).toBeGreaterThan(0);
    expect(madeInWindow).toBeLessThan(1);

    const accrual = accrueProduction(stock, district, halfAMinute);
    expect(accrual.resources.highQualityMetal).toBe(stock.highQualityMetal);
    expect(accrual.carry.highQualityMetal ?? 0).toBeGreaterThan(0);

    // And the unit does arrive, once a whole one has actually been made.
    const hours = 1 / (perHour.highQualityMetal ?? 1);
    const later = accrueProduction(stock, district, hours * 1.01);
    expect(later.resources.highQualityMetal).toBe(stock.highQualityMetal + 1);
  });

  /**
   * The other half of the same arithmetic, which nothing in the game currently drives.
   *
   * The Generator's fuel burn used to be the only negative rate, and it is gone with the grid
   * (§A1). `accrueProduction` still trunc-rounds towards zero on purpose, because a debt carried
   * into a settle must not move the stockpile until a whole unit is owed, and a rule with no
   * caller is a rule that silently rots. Driven through the carry, which is the input that can
   * still be negative on a save written before the grid came out.
   */
  it('leaves a stockpile alone while a carried debt is under a whole unit', () => {
    const district = [build('nexus', 1)];
    const stock: Resources = { ...STARTING_RESOURCES };
    const owing = accrueProduction(stock, district, 1, undefined, { oil: -0.4 });
    expect(owing.resources.oil).toBe(stock.oil);
    expect(owing.carry.oil).toBe(-0.4);

    const settled = accrueProduction(stock, district, 1, undefined, { oil: -1.4 });
    expect(settled.resources.oil).toBe(stock.oil - 1);
    expect(settled.carry.oil).toBeCloseTo(-0.4, 10);
  });

  it('stops production at the Apothecary’s ceiling without clawing anything back', () => {
    const district = [build('nexus', 1), build('generator', 1), build('greenhouse', 20)];
    const ceiling = storageCapacity(district);

    const full: Resources = { ...STARTING_RESOURCES, supplies: ceiling };
    expect(accrueProduction(full, district, 100).resources.supplies).toBe(ceiling);

    // Raid loot can put a stock over the ceiling. Production adds nothing, but takes nothing.
    const overflowing: Resources = { ...STARTING_RESOURCES, supplies: ceiling * 2 };
    expect(accrueProduction(overflowing, district, 100).resources.supplies).toBe(ceiling * 2);
  });

  it('never hands a settle a fractional stockpile, however the window is cut', () => {
    const district = [
      build('nexus', 2),
      build('generator', 2),
      build('greenhouse', 3),
      build('scrapyard', 2),
    ];
    let held: Resources = { ...STARTING_RESOURCES };
    let carry: ProductionCarry = {};
    // Deliberately awkward windows: a whole hour is the easy case and the one that never broke.
    for (const hours of [0.37, 1.9, 0.004, 11.11, 0.5, 2.718]) {
      const accrual = accrueProduction(held, district, hours, undefined, carry);
      held = accrual.resources;
      carry = accrual.carry;
      for (const amount of Object.values(held)) {
        expect(Number.isInteger(amount)).toBe(true);
      }
      // And the carry never becomes a second stockpile: it is a part-unit, under one either way.
      for (const owed of Object.values(carry)) {
        // `?? 0` because the carry is sparse: a key that is absent owes nothing, which is the
        // same statement this makes about a key that is present and small.
        expect(Math.abs(owed ?? 0)).toBeLessThan(1);
      }
    }
  });

  /**
   * The crew's storage bonus has to reach every reader of the ceiling, not only the clamp.
   *
   * `storageCapacityPercent` (§F2) was spent inside `accrueProduction` and nowhere else, so a crew
   * on +12 banked 47,808 scrap against a stockpile panel, a HUD bar and a supply run that all still
   * quoted 42,686: the bar read 112% full and the market refused to sell a crew a single unit of
   * something it plainly had room for. The bonus belongs to the ceiling itself, so anybody who asks
   * for the ceiling gets it.
   */
  it('lets a crew bonus raise the ceiling every reader quotes, not only the one production stops at', () => {
    const district = [
      build('apothecary', BUILDING_MAX_LEVEL),
      build('scrapyard', BUILDING_MAX_LEVEL),
    ];
    const bare = storageCapacity(district);
    const lifted = storageCapacity(district, 12);
    expect(lifted).toBeGreaterThan(bare);

    // What production actually banks, against the ceiling the panels would quote for the same crew.
    const banked = accrueProduction({ ...STARTING_RESOURCES, scrap: 0 }, district, 100_000, {
      productionPercent: 0,
      storageCapacityPercent: 12,
    }).resources.scrap;
    expect(banked).toBe(storageCapacityFor(district, 'scrap', lifted));
  });

  /** A crew with nothing to offer leaves the ceiling exactly where the structures put it. */
  it('leaves the ceiling alone for a crew with no storage bonus, and for a penalty', () => {
    const district = [build('apothecary', 8)];
    expect(storageCapacity(district, 0)).toBe(storageCapacity(district));
    expect(storageCapacity(district, -40)).toBe(storageCapacity(district));
  });

  it('raises the ceiling with the Apothecary and with its modifications', () => {
    expect(storageCapacity([])).toBe(STORAGE_BASE);
    expect(storageCapacity([build('apothecary', 10)])).toBeGreaterThan(STORAGE_BASE);
    const modded: Building[] = [
      { ...build('apothecary', 10), modifications: ['apothecary_deep_racking'] },
    ];
    expect(storageCapacity(modded)).toBeGreaterThan(storageCapacity([build('apothecary', 10)]));
  });

  /**
   * Three shelves, in a fixed ratio, at every level of the building that sets them.
   *
   * The ratio is the promise: raising the Apothecary must widen all three together rather than
   * changing which one is the binding constraint, or a player who upgraded to fix a scrap problem
   * would find their metal store had quietly become the new one.
   */
  it('holds bulk, then what it burns, then the scarce metal, in that order at every level', () => {
    for (const level of [0, 1, 7, 14, BUILDING_MAX_LEVEL]) {
      const district = level === 0 ? [] : [build('apothecary', level)];
      const bulk = storageCapacityFor(district, 'scrap');
      const burned = storageCapacityFor(district, 'oil');
      const scarce = storageCapacityFor(district, 'highQualityMetal');

      expect(bulk, `level ${level}`).toBe(storageCapacity(district));
      expect(storageCapacityFor(district, 'planks')).toBe(bulk);
      expect(storageCapacityFor(district, 'supplies')).toBe(burned);

      expect(burned / bulk).toBeCloseTo(2 / 3, 2);
      expect(scarce / bulk).toBeCloseTo(1 / 3, 2);
    }
  });

  /**
   * Caps are money, and money does not fill up.
   *
   * `Infinity` rather than a large number on purpose: a ceiling of 10^9 is still a ceiling, and the
   * player who finds it is the one who has been playing longest.
   */
  it('gives caps no ceiling at all, at any level', () => {
    for (const level of [0, 1, BUILDING_MAX_LEVEL]) {
      const district = level === 0 ? [] : [build('apothecary', level)];
      expect(storageCapacityFor(district, 'caps')).toBe(Number.POSITIVE_INFINITY);
    }
  });

  /** And production never clamps them, which is the half that would actually lose a player caps. */
  it('never clamps a caps stockpile back to a ceiling', () => {
    const district = [build('apothecary', 1), build('nexus', 1)];
    const over = { ...STARTING_RESOURCES, caps: 10_000_000 };
    const { resources } = accrueProduction(over, district, 24);
    expect(resources.caps).toBe(over.caps);
  });

  it('houses the founding crew with no Quarters, and more with them', () => {
    expect(unitSlotCapacity([])).toBe(HOUSING_BASE);
    expect(unitSlotCapacity([build('quarters', 5)])).toBeGreaterThan(HOUSING_BASE);
    expect(unitSlotCapacity([build('quarters', 10)])).toBeGreaterThan(
      unitSlotCapacity([build('quarters', 5)]),
    );
  });

  /**
   * §A2/§B2: the Cistern's housing lands on the Quarters, and the ceiling does not drop.
   *
   * Anchored on the arithmetic the Cistern used to do rather than on today's constant: the pair
   * was `HOUSING_BASE + 5 x L(L+1)/2` beds times `1 + 3% x 20`, so a finished district had 1696.
   * A test written against `HOUSING_PER_QUARTERS_LEVEL` would agree with whatever the constant is
   * set to and could not catch the ceiling being quietly halved.
   */
  it('§B2: the Quarters absorbs what the Cistern used to house', () => {
    // Literals, not today's constants: the anchor is what the pair *used to* give, which is
    // `(16 + 5 x L(L+1)/2) x (1 + 3% x 20)`. Reading either figure off the module under test
    // would make this agree with whatever it is set to.
    const before = Math.floor((16 + 5 * ((20 * 21) / 2)) * 1.6);
    expect(unitSlotCapacity([build('quarters', BUILDING_MAX_LEVEL)])).toBeGreaterThanOrEqual(
      before,
    );
  });
});

describe('what the district is worth to the crew (§A1)', () => {
  it('carries more of a payroll book with Quarters standing', () => {
    expect(payrollBonusPercent(NEW_DISTRICT.filter((b) => b.kind !== 'quarters'))).toBe(0);
    const bare = payrollBonusPercent([build('quarters', 1)]);
    expect(bare).toBeGreaterThan(0);
    expect(payrollBonusPercent([build('quarters', 10)])).toBeGreaterThan(bare);
  });

  it('pays allegiance XP only for the modifications that grant it', () => {
    expect(factionXpBonus([build('quarters', 20)])).toBe(0);
    const kitted: Building[] = [
      { ...build('quarters', 20), modifications: ['quarters_debriefing_room'] },
    ];
    expect(factionXpBonus(kitted)).toBeGreaterThan(0);
  });

  it('makes the district harder to take with a Gate', () => {
    expect(districtDefense([])).toBe(0);
    expect(districtDefense([build('gate', 5)])).toBeGreaterThan(0);
    const fortified: Building[] = [
      { ...build('gate', 5), modifications: ['gate_interlocking_bulwarks'] },
    ];
    expect(districtDefense(fortified)).toBeGreaterThan(districtDefense([build('gate', 5)]));
  });

  // On the price since 2026-10-02 (P7-C): the Lab's level cuts what research costs, not its clock.
  it('gives the Lab a live effect off its own level', () => {
    expect(labResearchCostCut([])).toBe(0);
    expect(labResearchCostCut([build('lab', 10)])).toBeGreaterThan(0);
    expect(researchTimeReduction([build('lab', 10)])).toBe(0);
  });

  /*
   * The muster reductions keep their ceiling here. Research, build cost and build time do not
   * (maintainer, 2026-10-01): their points join the crew's and the one bound is the consumer's
   * taper, which never reaches its ceiling however much is stacked.
   */
  it('bounds every reduction once, however many modifications are stacked on it', () => {
    const stacked: Building[] = [
      {
        ...build('lab', 20),
        modifications: ['lab_quantum_modeling', 'lab_redundant_testing_chambers'],
      },
      { ...build('gauntlet', 20), modifications: ['gauntlet_salvaged_simulators'] },
    ];
    // The cards only: the Lab's own level cuts the price, not the clock (P7-C, 2026-10-02).
    expect(researchTimeReduction(stacked)).toBe(24 + 16);
    expect(labResearchCostCut(stacked)).toBe(20 * RESEARCH_COST_PER_LAB_LEVEL);
    expect(researchTimeCut(researchTimeReduction(stacked) + 200)).toBeLessThan(
      RESEARCH_TIME_CEILING,
    );
    const effects = districtEffects(stacked);
    expect(effects.muster_time_reduction).toBeLessThanOrEqual(MAX_EFFECT_REDUCTION);
  });
});

describe('modifications (§A1)', () => {
  it('gives every structure at least its own seven, with unique ids', () => {
    expect(new Set(MODIFICATIONS.map((mod) => mod.id)).size).toBe(MODIFICATIONS.length);
    /*
     * At least seven rather than exactly seven.
     *
     * The cross-building fittings (2026-09-14) are homed on a structure for their id and their
     * place on the Scrapyard's bench, so a structure's home list can now run past seven. What
     * cannot change is the floor: every structure has to have its own seven, or its bench is thin
     * and the level gate has nothing to hold back.
     */
    expect(MODIFICATIONS.length).toBeGreaterThanOrEqual(
      BUILDING_KINDS.length * MODIFICATIONS_PER_BUILDING,
    );
    for (const kind of BUILDING_KINDS) {
      expect(modificationsFor(kind).length, kind).toBeGreaterThanOrEqual(
        MODIFICATIONS_PER_BUILDING,
      );
    }
  });

  /**
   * Seven per structure is two rows on the yard's page, not one: the plain bolt-on the day the
   * Scrapyard is standing, and the piece of engineering behind a retrofit document and the yard's
   * own level. A structure with seven cheap entries would have nothing for the level gate to hold
   * back, and a structure with seven expensive ones would have nothing to fit at level one.
   */
  it('puts at least one entry either side of the advanced threshold on every structure', () => {
    for (const kind of BUILDING_KINDS) {
      const offered = modificationsFor(kind);
      expect(offered.filter(isAdvancedModification).length, kind).toBeGreaterThan(0);
      expect(offered.filter((mod) => !isAdvancedModification(mod)).length, kind).toBeGreaterThan(0);
    }
  });

  it('gives every one a positive magnitude and a description of its own', () => {
    const descriptions = new Set<string>();
    for (const mod of MODIFICATIONS) {
      expect(mod.magnitude, mod.id).toBeGreaterThan(0);
      expect(mod.description.length, mod.id).toBeGreaterThan(20);
      descriptions.add(mod.description);
    }
    expect(descriptions.size).toBe(MODIFICATIONS.length);
  });

  /**
   * A production card has to be fittable only where there is production.
   *
   * `production_percent` is the one local effect: it raises the output of the structure it is
   * installed in and nothing else. So a production card that will go into a structure with no
   * output is a card that reads "+8% production" and delivers nothing, which is the
   * `character_xp_percent` failure in miniature. Checked over `fits` rather than `building` now
   * that a card can be fitted somewhere other than its home, and it caught `Load Balancer` on the
   * Generator the day the cross-building cards landed.
   *
   * The set of producers is read off `PRODUCING_BUILDINGS` rather than typed out here, and that is
   * the half that failed. It was the literal `['greenhouse', 'scrapyard', 'garage']`, written when
   * those were the three, and it went on agreeing with itself through the production split: the
   * Garage stopped producing, two Garage cards worth 9,000 scrap and 432 alloy went on promising a
   * percentage of zero, and this test said they were fine.
   */
  it('only offers a production bonus where something is actually produced', () => {
    expect(PRODUCING_BUILDINGS.length, 'nothing produces anything').toBeGreaterThan(0);
    for (const mod of MODIFICATIONS.filter((m) => m.effect === 'production_percent')) {
      for (const kind of fitsIn(mod)) {
        expect(
          PRODUCING_BUILDINGS.includes(kind),
          `${mod.id} boosts ${kind}, which makes nothing`,
        ).toBe(true);
      }
    }
  });

  it('opens slots at 5, 10 and 20 on a twenty-rung structure, and never more than three', () => {
    expect(MODIFICATION_SLOT_LEVELS).toEqual([5, 10, 20]);
    expect(modificationSlotLevelsFor('lab')).toEqual(MODIFICATION_SLOT_LEVELS);
    expect(modificationSlotsAt(4, 'lab')).toBe(0);
    expect(modificationSlotsAt(5, 'lab')).toBe(1);
    expect(modificationSlotsAt(10, 'lab')).toBe(2);
    expect(modificationSlotsAt(19, 'lab')).toBe(2);
    expect(modificationSlotsAt(BUILDING_MAX_LEVEL, 'lab')).toBe(MAX_MODIFICATION_SLOTS);
    expect(nextModificationSlotLevel(1, 'lab')).toBe(5);
    expect(nextModificationSlotLevel(10, 'lab')).toBe(20);
    expect(nextModificationSlotLevel(BUILDING_MAX_LEVEL, 'lab')).toBeNull();
  });

  /*
   * Maintainer, 2026-09-29: a structure that stops at ten opens its first slot at 5 and both of the
   * others at 10. With the third at 20 the Garage and the Infirmary drew a bracket that never
   * opened, and a set (three cards of one family) could never be completed on either.
   */
  it('opens both later slots at 10 on a ten-rung structure', () => {
    for (const kind of ['garage', 'infirmary'] as const) {
      expect(levelCeilingFor(kind)).toBe(10);
      expect(modificationSlotLevelsFor(kind)).toEqual([5, 10, 10]);
      expect(modificationSlotsAt(9, kind)).toBe(1);
      expect(modificationSlotsAt(10, kind)).toBe(MAX_MODIFICATION_SLOTS);
      expect(nextModificationSlotLevel(7, kind)).toBe(10);
      expect(nextModificationSlotLevel(10, kind)).toBeNull();
      const standing = { ...build(kind, 10), modifications: ['a', 'b'] };
      expect(
        modificationSlots(kind, standing).map((slot) => [slot.opensAtLevel, slot.open]),
      ).toEqual([
        [5, true],
        [10, true],
        [10, true],
      ]);
      expect(modificationCapacity(standing)).toEqual({ slots: 3, used: 2, free: 1 });
    }
  });

  it('opens every slot on every structure somewhere on its own ladder', () => {
    for (const kind of BUILDING_KINDS) {
      const ceiling = levelCeilingFor(kind);
      for (const level of modificationSlotLevelsFor(kind)) {
        expect(level, `${kind} opens a slot past its last rung`).toBeLessThanOrEqual(ceiling);
      }
      expect(modificationSlotsAt(ceiling, kind), kind).toBe(MAX_MODIFICATION_SLOTS);
      expect(nextModificationSlotLevel(ceiling, kind), kind).toBeNull();
    }
  });

  it('reports free slots against what is already fitted', () => {
    const lab: Building = { ...build('lab', 10), modifications: ['lab_quantum_modeling'] };
    expect(modificationCapacity(lab)).toEqual({ slots: 2, used: 1, free: 1 });
    expect(modificationCapacity(undefined)).toEqual({ slots: 0, used: 0, free: 0 });
  });

  it('ignores an id the catalogue no longer knows rather than throwing on a read path', () => {
    const ghost: Building[] = [{ ...build('lab', 20), modifications: ['lab_retired_thing'] }];
    expect(findModification('lab_retired_thing')).toBeUndefined();
    expect(() => districtEffects(ghost)).not.toThrow();
    expect(districtEffects(ghost).research_time_reduction).toBe(0);
  });

  it('sums district-wide effects and keeps the local one out of them', () => {
    const district: Building[] = [
      { ...build('quarters', 20), modifications: ['quarters_debriefing_room'] },
      { ...build('greenhouse', 20), modifications: ['greenhouse_insect_farm'] },
    ];
    const effects = districtEffects(district);
    expect(effects.faction_xp_percent).toBeGreaterThan(0);
    // `production_percent` is local, so it must not appear in the district totals.
    expect(effects.production_percent).toBe(0);
  });
});

describe('the build queue (§A1)', () => {
  const NOW = new Date('2026-08-14T12:00:00.000Z');

  const entry = (
    kind: (typeof BUILDING_KINDS)[number],
    level: number,
    startedAt: Date,
    seconds: number,
  ) => ({
    id: `q-${kind}-${level}`,
    kind,
    level,
    startedAt: startedAt.toISOString(),
    durationSeconds: seconds,
    paid: {},
    parts: {},
  });

  /**
   * Four orders, and six once Batch Runs is in (maintainer, 2026-09-22), the Engineer's third rung
   * since the Fabricator's chair went (2026-10-04).
   *
   * It was a flat six from the first minute of a run. The rung is `Batch Runs`, whose line is
   * about running work in parallel rather than one at a time, and the two slots it adds take the
   * queue back to the six the game shipped with.
   *
   * The id is asserted against the research catalogue rather than taken on trust: it is a string
   * literal standing in for a rung, and a renamed rung would leave the slots unreachable for ever
   * while every other test here still passed.
   */
  it('holds four orders, and five once Batch Runs is in', () => {
    expect(BASE_BUILD_QUEUE).toBe(4);
    expect(MAX_BUILD_QUEUE).toBe(5);
    expect(buildQueueCapacity([])).toBe(4);
    expect(buildQueueCapacity(['tech_load_tables', 'tech_site_discipline'])).toBe(4);
    expect(buildQueueCapacity([BUILD_QUEUE_RESEARCH_ID])).toBe(5);
    expect(buildQueueCapacity([BUILD_QUEUE_RESEARCH_ID, 'tech_load_tables'])).toBe(5);
  });

  it('names a rung the research catalogue actually has, on the track and step it claims', () => {
    const rung = RESEARCH_ITEMS.find((item) => item.id === BUILD_QUEUE_RESEARCH_ID);
    expect(rung, BUILD_QUEUE_RESEARCH_ID).toBeDefined();
    // The Engineer's since the Fabricator's chair went (2026-10-04), still the third entry, which is
    // what the maintainer asked for and what the unlock line promises.
    expect(rung?.track).toBe('engineer');
    expect(rung?.step).toBe(3);
    expect(rung?.payout.unlocks).toContain('build slot');
  });

  it('starts an order now when the queue is empty, and behind the last one when it is not', () => {
    expect(queueStartsAt([], NOW)).toEqual(NOW);

    const running = [entry('quarters', 1, NOW, 60)];
    expect(queueStartsAt(running, NOW)).toEqual(queueCompletesAt(running[0]!));
    // A queue whose last entry is already finished starts the next one immediately.
    const done = [entry('quarters', 1, new Date(NOW.getTime() - HOUR_MS), 60)];
    expect(queueStartsAt(done, NOW)).toEqual(NOW);
  });

  it('projects what the district will be once the queue drains', () => {
    const queue: BuildQueue = [entry('nexus', 2, NOW, 60), entry('greenhouse', 1, NOW, 60)];
    const projected = projectedBuildings(NEW_DISTRICT, queue);
    expect(buildingLevel(projected, 'nexus')).toBe(2);
    expect(buildingLevel(projected, 'greenhouse')).toBe(1);
    // The standing district is untouched.
    expect(buildingLevel(NEW_DISTRICT, 'greenhouse')).toBe(0);
  });

  it('lets a player queue the Nexus and the thing it unlocks in the same breath', () => {
    // The Greenhouse waits on Nexus 3 and on nothing else, so the clause under test is the only
    // thing standing between the district and the plot.
    const greenhouse = nexusLevelFor('greenhouse');
    expect(isUnlockedForQueue('greenhouse', NEW_DISTRICT, [], 99)).toBe(false);
    const queue: BuildQueue = [entry('nexus', greenhouse, NOW, 60)];
    expect(isUnlockedForQueue('greenhouse', NEW_DISTRICT, queue, 99)).toBe(true);
  });

  it('stacks repeat orders for the same plot', () => {
    expect(nextQueuedLevel('nexus', NEW_DISTRICT, [])).toBe(2);
    const queue: BuildQueue = [entry('nexus', 2, NOW, 60)];
    expect(nextQueuedLevel('nexus', NEW_DISTRICT, queue)).toBe(3);
  });

  it('refuses to queue past the ceiling, standing or projected', () => {
    const maxed = [build('nexus', BUILDING_MAX_LEVEL)];
    expect(nextQueuedLevel('nexus', maxed, [])).toBeNull();
    /*
     * §B1: the Quarters' ladder wants Nexus 3 for level 5, and `NEW_DISTRICT` has a Nexus 1, so
     * four levels are available and the fifth is not: the projection is what it is measured on.
     * Read on the Quarters rather than the Greenhouse since 2026-09-18, because the Greenhouse's
     * own plot now waits on Nexus 3 and a district that cannot lay one at all says nothing about
     * where its ceiling is.
     */
    expect(nextQueuedLevel('quarters', NEW_DISTRICT, [])).toBe(1);
    expect(nextQueuedLevel('quarters', NEW_DISTRICT, [entry('quarters', 4, NOW, 60)])).toBeNull();
  });

  it('splits the queue at the first order that is not finished, in order', () => {
    const past = new Date(NOW.getTime() - HOUR_MS);
    const queue: BuildQueue = [
      entry('quarters', 1, past, 60),
      entry('greenhouse', 1, past, 120),
      entry('nexus', 2, NOW, 600),
    ];
    const { due, pending } = splitDueQueue(queue, NOW);
    expect(due.map((e) => e.kind)).toEqual(['quarters', 'greenhouse']);
    expect(pending.map((e) => e.kind)).toEqual(['nexus']);
  });

  it('never treats a later order as done while an earlier one is still running', () => {
    const queue: BuildQueue = [
      entry('nexus', 2, NOW, 3600),
      // Deliberately already "finished" by its own clock: the queue is sequential, so it is not.
      entry('quarters', 1, new Date(NOW.getTime() - HOUR_MS), 60),
    ];
    expect(splitDueQueue(queue, NOW).due).toHaveLength(0);
  });

  it('applies a finished order as a new plot or as a level on an old one', () => {
    const laid = applyQueueEntry(NEW_DISTRICT, entry('greenhouse', 1, NOW, 60));
    expect(buildingLevel(laid, 'greenhouse')).toBe(1);
    expect(laid).toHaveLength(NEW_DISTRICT.length + 1);

    const raised = applyQueueEntry(laid, entry('greenhouse', 2, NOW, 60));
    expect(buildingLevel(raised, 'greenhouse')).toBe(2);
    expect(raised).toHaveLength(laid.length);
  });

  it('keeps a structure’s modifications when a later level lands on it', () => {
    const fitted: Building[] = [{ ...build('lab', 10), modifications: ['lab_quantum_modeling'] }];
    const raised = applyQueueEntry(fitted, entry('lab', 11, NOW, 60));
    expect(raised[0]?.modifications).toEqual(['lab_quantum_modeling']);
  });
});

/**
 * §A1: what a finished district can house.
 *
 * The board's number is **about two thousand** for a district that is fully built and holding
 * ground, and it was 345. Pinned here rather than left to the constants, because the figure is the
 * board's and the constants are two multiplications away from it: `HOUSING_PER_QUARTERS_LEVEL` is
 * triangular and the ground adds a flat rate per location. A change to either that quietly halves
 * the ceiling should fail here by name.
 */
describe('§B5, §B6, §B7: what the Greenhouse, the Gauntlet and the Gate are worth', () => {
  it('§B5: takes supplies off a muster bill and leaves every other line alone', () => {
    expect(musterSuppliesReduction([])).toBe(0);
    const small = musterSuppliesReduction([build('greenhouse', 5)]);
    const large = musterSuppliesReduction([build('greenhouse', 12)]);
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
    // Half a point a level and no ceiling of its own (2026-10-01): a maxed Greenhouse is 10, and
    // every level up to it still pays.
    expect(musterSuppliesReduction([build('greenhouse', BUILDING_MAX_LEVEL)])).toBe(10);
    expect(musterSuppliesReduction([build('greenhouse', BUILDING_MAX_LEVEL)])).toBe(
      BUILDING_MAX_LEVEL * MUSTER_SUPPLIES_PER_GREENHOUSE_LEVEL,
    );
    expect(musterSuppliesReduction([build('greenhouse', BUILDING_MAX_LEVEL)])).toBeGreaterThan(
      musterSuppliesReduction([build('greenhouse', BUILDING_MAX_LEVEL - 1)]),
    );

    // And the discount reaches the supplies line and nothing else.
    const razors = findUnit('razors');
    expect(razors).toBeDefined();
    if (!razors) return;
    const plain = musterCost(razors, 4);
    const fed = musterCost(razors, 4, 0, 10);
    expect(fed.supplies ?? 0).toBeLessThan(plain.supplies ?? 0);
    for (const key of RESOURCE_KEYS) {
      if (key === 'supplies') continue;
      expect(fed[key], key).toBe(plain[key]);
    }
  });

  it('§B6: takes muster time off every unit, including the ones it cannot muster', () => {
    expect(musterTimeReduction([])).toBe(0);
    const mid = musterTimeReduction([build('gauntlet', 8)]);
    expect(mid).toBe(8 * MUSTER_TIME_PER_GAUNTLET_LEVEL);
    expect(musterTimeReduction([build('gauntlet', BUILDING_MAX_LEVEL)])).toBe(
      MAX_GAUNTLET_MUSTER_BONUS,
    );

    // "Every unit" is the load-bearing half: the Cyber Dogs are made in the Infirmary and the
    // Colossus in the Garage, and both come off the same clock.
    // Not the Geppetto's robots, which are made in a fight and have no clock (`UnitSpec.spawned`).
    const elsewhere = UNIT_CATALOG.filter(
      (unit) => unit.musteredAt !== 'gauntlet' && unit.spawned !== true,
    );
    expect(elsewhere.length).toBeGreaterThan(0);
    for (const unit of elsewhere) {
      expect(musterSecondsFor(unit, 1, mid), unit.id).toBeLessThan(musterSecondsFor(unit, 1, 0));
    }
  });

  /**
   * §B7: both figures are the Gate's level and nothing else.
   *
   * There used to be a third term here, the damage a won raid did to the structure, and the levels
   * were multiplied by what was left of it. That mechanic is retired (§A4, 2026-09-18): a lost raid
   * costs the district hours of output, not roofs. So the pin is an equality on the level rather
   * than an inequality against a wrecked copy, which is the stronger statement anyway.
   */
  it('§B7: raises defence and cover with the Gate, off its level and nothing else', () => {
    expect(gateDefensePercent([])).toBe(0);
    expect(gateIntelResistancePercent([])).toBe(0);

    const low = [build('gate', 4)];
    const high = [build('gate', 12)];
    expect(gateDefensePercent(high)).toBeGreaterThan(gateDefensePercent(low));
    expect(gateIntelResistancePercent(high)).toBeGreaterThan(gateIntelResistancePercent(low));
    expect(gateDefensePercent(high)).toBe(12 * GATE_DEFENSE_PERCENT_PER_LEVEL);
    expect(gateIntelResistancePercent(high)).toBe(12 * GATE_INTEL_RESISTANCE_PER_LEVEL);
    expect(gateDefensePercent(low)).toBe(4 * GATE_DEFENSE_PERCENT_PER_LEVEL);
  });
});

describe('§A1: the unit-slot ceiling', () => {
  const finished: Building[] = BUILDING_KINDS.map((kind) => build(kind, levelCeilingFor(kind)));

  it('houses about two thousand once the district is built and holding ground', () => {
    /*
     * A real grip on the map rather than a maximal one: the Docks and the Belt taken whole, which
     * is fifteen locations across two of Ashfall's easiest districts. Priced off the districts
     * since 2026-10-23, when the beds for holding a block became ten a point of difficulty: a
     * count times one constant stopped being a number the game produces.
     */
    const held = CITY_LOCATIONS.filter(
      (one) => one.districtId === 'neon-docks' || one.districtId === 'steelbelt',
    ).reduce((total, one) => total + unitSlotsForHolding(findDistrict(one.districtId)!), 0);
    const capacity = districtUnitSlotCapacity(finished, { unitSlotBonus: held });
    expect(capacity).toBeGreaterThan(1_800);
    expect(capacity).toBeLessThan(2_200);
  });

  /** ...and the start of the game is still the start of the game. */
  it('leaves a founding district housing a couple of dozen', () => {
    const founding: Building[] = [build('nexus', 1), build('quarters', 1)];
    const capacity = districtUnitSlotCapacity(founding, { unitSlotBonus: 0 });
    expect(capacity).toBeGreaterThanOrEqual(HOUSING_BASE);
    expect(capacity).toBeLessThan(40);
  });
});

/**
 * §B10: what the Infirmary is actually worth, in the maintainer's own numbers.
 *
 * Anchored on literals rather than on `CASUALTY_RECOVERY_PER_INFIRMARY_LEVEL`, and that is the
 * whole point of the test. The existing coverage computes what it expects *from* the constant, so
 * it proves the Infirmary reaches the settle (which is worth proving, and a mutation that stopped
 * it recovering anybody was caught by it) but it agrees with any rate at all: the constant was
 * moved from 1.5 to 4 during integration and the entire suite stayed green.
 *
 * The maintainer asked for 4% per level, capped at 40. Both halves are written out here by hand.
 */
describe('the Infirmary, at the boardrate', () => {
  const gate = (level: number): Building[] => [
    { id: 'i', kind: 'infirmary', level, modifications: [] },
  ];

  it('hands back four percent of the dead per level', () => {
    expect(infirmaryRecoveryPercent(gate(1))).toBe(4);
    expect(infirmaryRecoveryPercent(gate(5))).toBe(20);
    expect(infirmaryRecoveryPercent(gate(10))).toBe(40);
  });

  it('gives nothing without one standing', () => {
    expect(infirmaryRecoveryPercent([])).toBe(0);
  });

  /**
   * The curve is on the recovery itself, so two sources add their points before it (maintainer
   * ruling, 2026-09-29: diminishing, no cap). A level 10 Infirmary's 40 points are 27.5%.
   */
  it('puts a deep Infirmary through the curve, well short of half', () => {
    const deep = recoverCasualties(
      { razors: 1000 },
      infirmaryRecoveryPercent(gate(levelCeilingFor('infirmary'))),
    );
    expect(1000 - (deep.razors ?? 0)).toBe(Math.floor(10 * casualtyRecoveryShare(40)));
    expect(casualtyRecoveryShare(40)).toBeCloseTo(27.5, 1);
  });
});

/**
 * The medics' curve (maintainer ruling, 2026-09-29): "diminishing, no cap". The Lab's medic rungs
 * went with the Chief Medic's and the Wetware Chief's chairs (2026-10-04), so what feeds it now is
 * the Infirmary and a handful of perks; the curve itself is pinned here by hand.
 */
describe('the medics, on a curve rather than a ceiling', () => {
  it('holds the calibration points', () => {
    expect(casualtyRecoveryShare(40)).toBeCloseTo(27.5, 1);
    expect(casualtyRecoveryShare(66)).toBeCloseTo(36.6, 1);
    expect(casualtyRecoveryShare(86)).toBeCloseTo(41.0, 1);
    expect(casualtyRecoveryShare(0)).toBe(0);
    expect(casualtyRecoveryShare(-20)).toBe(0);
  });

  it('pays every point something, and less than the last', () => {
    let previous = casualtyRecoveryShare(40);
    let lastGain = Number.POSITIVE_INFINITY;
    for (let points = 45; points <= 120; points += 5) {
      const gain = casualtyRecoveryShare(points) - previous;
      expect(gain, `${points}`).toBeGreaterThan(0);
      expect(gain, `${points}`).toBeLessThan(lastGain);
      previous = casualtyRecoveryShare(points);
      lastGain = gain;
    }
  });

  it('never reaches its ceiling, however many points', () => {
    // A thousand points is twenty times the scale; far past that the float rounds to the ceiling,
    // which is arithmetic and not a cap.
    for (const points of [100, 500, 1_000]) {
      expect(casualtyRecoveryShare(points)).toBeLessThan(CASUALTY_RECOVERY_CEILING);
    }
    expect(casualtyRecoveryShare(500)).toBeGreaterThan(casualtyRecoveryShare(100));
  });
});

/**
 * §B11: the Garage gives nothing on its own.
 *
 * The board's rule, in their words. It was still producing 4 oil and 1 high-quality metal per
 * level, which at level 20 was 80% of the metal in the game, so "does not give anything" was true
 * of the description and false of the building.
 *
 * Pinned as a literal zero rather than derived, and pinned beside the thing that made removing it
 * safe: the output moved to the Scrapyard rather than out of the game, because the Garage is the
 * one building that *charges* high-quality metal and deleting the supply would have made its own
 * machines unbuildable.
 */
describe('what the Garage makes (§B11)', () => {
  const at = (kind: Building['kind'], level: number): Building[] => [
    { id: 'x', kind, level, modifications: [] },
  ];

  it('produces nothing at any level', () => {
    for (const level of [1, 5, levelCeilingFor('garage')]) {
      expect(districtProduction(at('garage', level)).perHour).toEqual({});
    }
  });

  it('leaves the metal economy where it was, on the Scrapyard', () => {
    const yard = districtProduction(at('scrapyard', 20)).perHour;
    // The two buildings used to make 25 an hour between them at level 20. They still do.
    expect(yard.highQualityMetal).toBe(25);
    // The fuel moved to the Generator (maintainer request, 2026-09-15), so the yard makes none of
    // it. Asserted rather than dropped: a Scrapyard quietly keeping the oil would mean the split
    // never happened, and the district total would look right while one building did everything.
    expect(yard.oil ?? 0).toBe(0);
    expect(districtProduction(at('generator', 20)).perHour.oil).toBe(120);
  });
});

/**
 * §D12f: the two drawings an advanced modification wants, and the order they are named in.
 *
 * The order is the load-bearing part. Both gates can be shut at once, and the retrofit **document**
 * opens all five of a structure's advanced brackets while a Lab project opens one, so a crew short
 * of pages that is told about the project first is sent to the wrong building. Anchored on two
 * named modifications rather than on the magnitude threshold, so a rebalance of the threshold
 * cannot quietly make this test agree with whatever it is set to.
 *
 * The document predicate is the real `modificationGateMet` over a real inventory rather than a
 * blanket `false`: the rule that a cheap bolt-on is gated by nothing lives in
 * `blueprints/catalog.ts`, and asserting it through a stub would be asserting the stub.
 */
describe('§D12f: what the Scrapyard will not cut yet', () => {
  const RICH = () => true;
  const BROKE = () => false;

  const advanced = findModification('nexus_encrypted_core')!;
  const cheap = findModification('nexus_priority_bus')!;
  const document = blueprintForModification(advanced)!;

  /** What the crew's inventory says about a modification, the way the Scrapyard route asks it. */
  const holding = (inventory: Inventory) => (spec: ModificationSpec) =>
    modificationGateMet(inventory, spec);

  it('leaves a bolt-on open with an empty inventory: no document, no project, just the bill', () => {
    expect(isAdvancedModification(cheap)).toBe(false);
    expect(blueprintForModification(cheap)).toBeUndefined();
    expect(
      modificationBuildRefusal({
        spec: cheap,
        yardLevel: scrapyardLevelForModification(cheap),
        blueprintUnlocked: holding({}),
        affordable: RICH,
      }),
    ).toBeNull();
  });

  it('names the document first, then the money, and asks for nothing else', () => {
    expect(isAdvancedModification(advanced)).toBe(true);
    expect(document.id).toBe('bp_nexus_retrofit');

    const refuse = (inventory: Inventory, afford: () => boolean) =>
      modificationBuildRefusal({
        spec: advanced,
        yardLevel: scrapyardLevelForModification(advanced),
        blueprintUnlocked: holding(inventory),
        affordable: afford,
      });
    const read: Inventory = { [document.id]: 1 };

    // Everything shut: the document is what it says.
    expect(refuse({}, BROKE)).toBe('needs_blueprint');
    // Document in hand and broke: the price, and nothing between. There used to be a Lab project
    // here (`needs_research`), and this is the assertion that keeps it from coming back.
    expect(refuse(read, BROKE)).toBe('cannot_afford');
    expect(refuse(read, RICH)).toBeNull();
  });
});

/**
 * A ceiling of a structure's own, on top of the Nexus's permission table (§B1).
 *
 * The Infirmary and the Garage open at Nexus 10 and 12 and stop at level 10. Every other structure
 * still runs to {@link BUILDING_MAX_LEVEL}. The two rules are separate and both have to hold: the
 * Nexus can sign for a level the structure does not have, and a structure can have a level the
 * Nexus will not sign for.
 */
describe('the ceiling a structure has of its own', () => {
  it('stops the two late plots at ten and leaves everything else at twenty', () => {
    expect(levelCeilingFor('garage')).toBe(10);
    expect(levelCeilingFor('infirmary')).toBe(10);
    for (const kind of BUILDING_KINDS) {
      if (kind === 'garage' || kind === 'infirmary') continue;
      expect(levelCeilingFor(kind), kind).toBe(BUILDING_MAX_LEVEL);
    }
    // The table is the only place the exception is written: nothing else may name a structure.
    expect(Object.keys(BUILDING_LEVEL_CEILINGS).sort()).toEqual(['garage', 'infirmary']);
  });

  /**
   * The ceiling has to reach the queue, or it is a number on a screen.
   *
   * Asserted through `structureLevelCap` and `nextStructureLevel` rather than through
   * `levelCeilingFor` a second time, because those two are what the build queue, the upgrade
   * routes and the structure dialog all actually call.
   */
  it('refuses an eleventh Garage under a finished Nexus, and offers a twentieth Lab', () => {
    const district = BUILDING_KINDS.map((kind) => build(kind, levelCeilingFor(kind)));
    expect(structureLevelCap('garage', district)).toBe(10);
    expect(nextStructureLevel('garage', district)).toBeNull();
    expect(structureLevelCap('infirmary', district)).toBe(10);
    expect(nextStructureLevel('infirmary', district)).toBeNull();

    // One rung short of each ceiling, the same district is still offering the next level.
    const nearly = BUILDING_KINDS.map((kind) => build(kind, levelCeilingFor(kind) - 1));
    expect(nextStructureLevel('garage', nearly)).toBe(10);
    expect(nextStructureLevel('lab', nearly)).toBe(BUILDING_MAX_LEVEL);
  });

  /*
   * Off the level, not the Nexus cap. The two only part in a district admin mode raised past its
   * Nexus, and there the cap said "held by the Nexus" of a Garage at its last rung, a refusal admin
   * mode waives: the queue took an eleventh.
   */
  it('reads a structure at its last rung as finished whatever the Nexus authorises', () => {
    const underASmallNexus = [build(CENTRAL_BUILDING, 12), build('garage', 10), build('lab', 19)];
    expect(structureLevelCap('garage', underASmallNexus)).toBeLessThan(10);
    expect(atLevelCeiling('garage', underASmallNexus)).toBe(true);
    expect(atLevelCeiling('lab', underASmallNexus)).toBe(false);
    expect(atLevelCeiling('quarters', underASmallNexus)).toBe(false);
  });

  /** And the Nexus, which is not what is stopping them, is not blamed for it either. */
  it('is not a Nexus shortfall: a Garage at ten wants nothing from the Nexus', () => {
    const district = [build(CENTRAL_BUILDING, BUILDING_MAX_LEVEL), build('garage', 10)];
    expect(nexusShortfall('garage', district)).toBeNull();
  });

  it('names no rung its structure cannot be ordered to', () => {
    for (const kind of BUILDING_KINDS) {
      for (const [target] of NEXUS_LADDERS[kind]) {
        expect(target, `${kind}'s ladder`).toBeLessThanOrEqual(levelCeilingFor(kind));
      }
    }
    // And the two short ladders still climb across the ten rungs they have, rather than being
    // truncated into a single breakpoint.
    expect(NEXUS_LADDERS.garage.length).toBeGreaterThanOrEqual(3);
    expect(NEXUS_LADDERS.infirmary.length).toBeGreaterThanOrEqual(3);
  });
});

/**
 * High quality metal from the fifth level up, on the seven structures that charge none at the first
 * (maintainer request, 2026-09-18).
 *
 * `baseCost` could not say this: every line in it is charged at level 1 and multiplied from there,
 * so "none until level 5" is a change to the cost model rather than a number in the same table.
 * `lateCost` is that change, and these are the two claims that make it worth having.
 */
describe('what a structure starts asking for partway up', () => {
  const LATE_METAL: Partial<Record<(typeof BUILDING_KINDS)[number], number>> = {
    nexus: 60,
    scrapyard: 45,
    gate: 40,
    greenhouse: 35,
    generator: 35,
    quarters: 30,
    apothecary: 25,
  };

  it('charges none of it below the fifth level and all of it at the fifth', () => {
    // The level is written out rather than read off the constant. Deriving both sides of this from
    // `LATE_COST_FROM_LEVEL` would agree with any starting level at all, including 1, which is the
    // one thing the maintainer asked against.
    expect(LATE_COST_FROM_LEVEL).toBe(5);
    for (const [kind, amount] of Object.entries(LATE_METAL)) {
      const structure = kind as (typeof BUILDING_KINDS)[number];
      expect(BUILDING_CATALOG[structure].baseCost.highQualityMetal, kind).toBeUndefined();
      for (const level of [1, 2, 3, 4]) {
        expect(
          baseBuildingCost(structure, level).highQualityMetal,
          `${kind} L${level}`,
        ).toBeUndefined();
      }
      // The figure in the catalogue is what the fifth level costs, not a level-1 price scaled up:
      // only the flat rise every structure carries (`BUILDING_PRICE_RISE`) sits on top of it.
      const atFifth = Math.round(amount * BUILDING_PRICE_RISE);
      expect(baseBuildingCost(structure, 5).highQualityMetal, kind).toBe(atFifth);
      // ...and it climbs from there like every other line.
      expect(baseBuildingCost(structure, 6).highQualityMetal ?? 0, kind).toBeGreaterThan(atFifth);
    }
  });

  it('leaves the four that charge it from the first level charging it from the first level', () => {
    for (const kind of ['lab', 'gauntlet', 'infirmary', 'garage'] as const) {
      expect(BUILDING_CATALOG[kind].lateCost, kind).toBeUndefined();
      expect(baseBuildingCost(kind, 1).highQualityMetal ?? 0, kind).toBeGreaterThan(0);
      expect(baseBuildingCost(kind, 4).highQualityMetal ?? 0, kind).toBeGreaterThan(
        baseBuildingCost(kind, 1).highQualityMetal ?? 0,
      );
    }
  });

  /**
   * The bill has to stay in proportion to the rest of the structure, or the metal is the only
   * thing anybody is buying. The four that already charged it sit between 1 and 5 percent of what
   * the rest of their level costs, and the seven new lines are held to the same band.
   */
  it('keeps the metal a fraction of the bill rather than the bill', () => {
    for (const kind of BUILDING_KINDS) {
      const bill = baseBuildingCost(kind, LATE_COST_FROM_LEVEL);
      const metal = bill.highQualityMetal ?? 0;
      const rest = Object.entries(bill)
        .filter(([key]) => key !== 'highQualityMetal')
        .reduce((total, [, amount]) => total + (amount ?? 0), 0);
      expect(metal, kind).toBeGreaterThan(0);
      expect(metal / rest, kind).toBeGreaterThan(0.01);
      expect(metal / rest, kind).toBeLessThan(0.05);
    }
    // The heavier structures carry the heavier line, which is the whole of how the seven were
    // sized against each other.
    expect(LATE_METAL.nexus).toBeGreaterThan(LATE_METAL.scrapyard ?? 0);
    expect(LATE_METAL.scrapyard).toBeGreaterThan(LATE_METAL.apothecary ?? 0);
  });
});
