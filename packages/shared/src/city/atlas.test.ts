import { describe, expect, it } from 'vitest';
import { CITIES, DEFAULT_CITY_ID, findCity } from './cities.js';
import {
  ALL_DISTRICTS,
  ATLAS_UNIFIED_BONUSES,
  ARCA_CITY_ID,
  TERMINUS_CITY_ID,
  cityOf,
  districtsOfCity,
  EVERY_LOCATION,
  findLocation,
} from './atlas.js';
import { trophyXpFor, trophyXpPerType } from './arca.js';
import { liftedFeatReward } from '../feats/rewards.js';
import { CITY_DISTRICTS, DistrictSchema, UNIFIED_BONUSES } from './districts.js';
import { LocationControlSchema, territoryEffectsFor } from './control.js';
import { IRONSIDES_MUSTER_GROUND, IRONSIDES_MUSTER_GROUNDS } from './ironsides-ground.js';
import {
  applyHoldBonus,
  heldLevel,
  isUpgradable,
  upgradeCost,
  upgradeNote,
  SPECIAL_JOB_CHANCE_PERCENT,
  STEALTH_STRENGTH_THRESHOLD,
  specialPageRow,
  bonusesAt,
  describeHoldBonus,
  fiveLevelLadder,
  isStation,
  LOCATION_ICONS,
  noTerritoryEffects,
  stationCapsLadder,
} from './locations.js';
import { bareBattlefield } from '../battle/battlefield.js';
import { crewStealth, effectiveStats } from '../battle/effects.js';
import {
  UNIT_CATALOG,
  UNITS_PENDING_AN_AREA,
  findUnit,
  unitsUnlockedByLocation,
} from '../units/catalog.js';
import { COMBAT_CONTEXT_LABELS, UNIT_MODIFIERS } from '../units/stats.js';
import { UNIT_RULES } from '../units/rules.js';
import { tagLevel } from '../units/tag-levels.js';
import { fieldedUnit, markedUnit } from '../battle/line.js';
import { doorPerksFor } from '../battle/doors.js';
import { isSignalSource, signalRuleText, SIGNAL_SOURCE_IDS } from './signal-sources.js';
import { vehiclePrice } from '../crew/effects.js';
import { buildBoostOilCost } from '../building/boost.js';
import { supplyMarkup } from '../market/supply.js';
import { missionSpeedCut } from '../economy/soft-bounds.js';
import { timeSavingPercent } from '../time/speed.js';
import { PERK_CATALOG } from '../crew/perks.js';
import { RESEARCH_ITEMS } from '../research/tracks.js';
import { burnPercent } from '../building/boost.js';
import { musterCost } from '../units/muster.js';
import { lootCapacityOf } from '../raid.js';

/**
 * The world, once there is more than one city in it.
 *
 * `city.test.ts` holds Ashfall to its shape and is deliberately left alone: that map is what every
 * screen in the game draws, and a test that also had to be true of two unplayable frontier towns
 * would be a weaker test of the only city anybody is standing in. This file is the layer above,
 * and the one thing it most has to catch is the atlas and `CITY_DISTRICTS` drifting apart.
 */

/**
 * The cities the atlas has actually drawn ground for.
 *
 * Not every row in `CITIES` has a map behind it: a city can be a name and a blurb on the world
 * screen for a while before anybody authors its districts, and Redline and Deepcut are that today.
 * The rules below that are about *ground* are held against this set, and the one rule that keeps
 * the gap honest is the last test in this block: a city with no ground may not be open.
 */
const SETTLED = CITIES.filter((city) => districtsOfCity(city.id).length > 0);

/**
 * How many of each kind a city holds.
 *
 * This was an export on the atlas and was drawn on the cities screen. That screen stopped showing
 * the numbers on 2026-09-24, which left a shared export whose only reader was this file, so the
 * counting came here rather than staying on the wire as a thing nothing asks for.
 */
const countsOf = (cityId: string) => {
  const districts = districtsOfCity(cityId);
  return {
    contested: districts.filter((one) => one.kind === 'contested').length,
    plots: districts.filter((one) => one.kind === 'residential').length,
  };
};

describe('the atlas', () => {
  it('leaves Ashfall exactly as it was', () => {
    // The load-bearing one. Eighty-one call sites read `CITY_DISTRICTS` meaning "the city I am in",
    // and the whole reason the atlas is a separate module is that appending to that array would
    // have silently doubled the map every one of them draws.
    expect(districtsOfCity(DEFAULT_CITY_ID)).toBe(CITY_DISTRICTS);
    expect(CITY_DISTRICTS).toHaveLength(12);
  });

  it('gives every settled city districts, and every district back to its city', () => {
    // A guard on the fixture: with nothing settled this loop asserts nothing at all.
    expect(SETTLED.length).toBeGreaterThan(1);
    for (const city of SETTLED) {
      const districts = districtsOfCity(city.id);
      expect(districts.length, city.id).toBeGreaterThan(0);
      for (const district of districts) {
        expect(district.cityId, district.id).toBe(city.id);
        // The edge the rest of the game walks. A district the atlas knows and `cityOf` does not is
        // a district that is nowhere as far as the standings are concerned.
        expect(cityOf(district.id), district.id).toBe(city.id);
      }
    }
  });

  it('builds each settled city to the shape that was asked for', () => {
    /*
     * Two shapes, and the difference between them is the difference between a city and a sketch.
     *
     * Terminus was grown to Ashfall's size when it opened (maintainer, 2026-09-24): eight contested
     * districts and four plots, the same as the city a player starts in, because a second playable
     * city that was a third of the size would read as a side area rather than as somewhere to
     * live. Arca was authored to the same shape and opened on 2026-10-07.
     */
    expect(countsOf(DEFAULT_CITY_ID)).toEqual({ contested: 8, plots: 4 });
    expect(countsOf(TERMINUS_CITY_ID)).toEqual({ contested: 8, plots: 4 });
    // Arca was authored a district at a time and finished on 2026-10-07: eight contested
    // and the four plots, the same shape. Saltmarch's three-district sketch went on 2026-10-06, to
    // keep the world screen at five.
    expect(countsOf(ARCA_CITY_ID)).toEqual({ contested: 8, plots: 4 });

    // Four plots everywhere, which is the half of the shape that matters most: a city is somewhere
    // to live before it is somewhere to fight, and a crew has to be able to get an address.
    for (const city of SETTLED) expect(countsOf(city.id).plots, city.id).toBe(4);
  });

  it('puts a platform in every Terminus district the line actually reaches', () => {
    /*
     * The city's one trait, held to its own rule (`docs/DISTRICTS.md`).
     *
     * Seven of the eight contested districts hold exactly one Station. Telemetry Hill holds none:
     * the line runs past the foot of the ridge and does not climb it. Exactly one, not at least
     * one, because two platforms in a district would make the second one free: the link is a
     * property of the district pair, so the same journey would already be linked.
     */
    const contested = districtsOfCity(TERMINUS_CITY_ID).filter((one) => one.kind === 'contested');
    const stations = new Map(
      contested.map((district) => [district.id, district.locations.filter(isStation).length]),
    );
    expect(stations.get('telemetry-hill')).toBe(0);
    for (const [districtId, count] of stations) {
      if (districtId === 'telemetry-hill') continue;
      expect(count, districtId).toBe(1);
    }

    // And nowhere else in the world: the railway is what Terminus is, and a platform in Ashfall
    // would be a second city's mechanic paying out in the first one.
    for (const district of ALL_DISTRICTS) {
      if (district.cityId === TERMINUS_CITY_ID) continue;
      expect(district.locations.some(isStation), district.id).toBe(false);
    }
  });

  it('has no id used twice anywhere in the world', () => {
    const districts = ALL_DISTRICTS.map((one) => one.id);
    expect(new Set(districts).size).toBe(districts.length);

    const locations = ALL_DISTRICTS.flatMap((one) => one.locations.map((place) => place.id));
    expect(new Set(locations).size).toBe(locations.length);

    const cities = CITIES.map((one) => one.id);
    expect(new Set(cities).size).toBe(cities.length);
  });

  it('parses every district against the schema the wire uses', () => {
    // Authored through `districtFrom` rather than as literals, so this is the check that the helper
    // fills in everything the schema demands. A missing default would reach a screen as a crash.
    for (const district of ALL_DISTRICTS) {
      expect(() => DistrictSchema.parse(district), district.id).not.toThrow();
    }
  });

  it('keeps every location pointed at the district it is in, wearing an icon the game has', () => {
    for (const district of ALL_DISTRICTS) {
      for (const place of district.locations) {
        expect(place.districtId, place.id).toBe(district.id);
        expect(LOCATION_ICONS, place.id).toContain(place.icon);
      }
    }
  });

  it('gives contested ground locations and leaves the plots bare', () => {
    for (const district of ALL_DISTRICTS) {
      if (district.kind === 'contested') {
        // A contested district with nothing in it is a district that can never be taken: the
        // district falls when every location in it is held, so zero locations is an unwinnable one.
        expect(district.locations.length, district.id).toBeGreaterThan(0);
      } else {
        expect(district.locations, district.id).toEqual([]);
      }
    }
  });

  it('describes every city, and says whether anybody can go there', () => {
    for (const city of CITIES) {
      expect(findCity(city.id)).toEqual(city);
      expect(city.blurb.length, city.id).toBeGreaterThan(40);
      expect(typeof city.open, city.id).toBe('boolean');
    }
    // Three are playable (Arca since 2026-10-07), in the order the world screen draws them in.
    // The other two are drawn shut rather than hidden.
    expect(CITIES.filter((city) => city.open).map((city) => city.id)).toEqual([
      DEFAULT_CITY_ID,
      TERMINUS_CITY_ID,
      ARCA_CITY_ID,
    ]);
    expect(CITIES.map((city) => city.id)[1]).toBe(TERMINUS_CITY_ID);
  });

  it('never opens a city the atlas has no ground for', () => {
    /*
     * The rule that makes "a city can be a name before it is a map" safe to keep doing.
     *
     * An open city is one a crew can walk into, and walking in means districts to stand in,
     * locations to take and a mission board built out of them. Opening a row with nothing behind
     * it in the atlas would be a door onto an empty map, and every symptom of it would show up
     * somewhere else: an empty picker, a standings scope that counts nothing, a Bar with no
     * calibre. Caught here instead, on the one line that would have to change to cause it.
     */
    const groundless = CITIES.filter((city) => districtsOfCity(city.id).length === 0);
    // A guard on the fixture: once every city is drawn this test would otherwise pass vacuously,
    // and it should be deleted rather than left green.
    expect(groundless.length).toBeGreaterThan(0);
    for (const city of groundless) expect(city.open, city.id).toBe(false);
  });

  /**
   * Finishing a district has to be worth something, and something *else*.
   *
   * The atlas shipped with none of these: all six new contested districts could be taken whole and
   * paid nothing. The second half of the rule is the one with teeth, and it is Ashfall's own
   * (`city.test.ts`): a unified bonus may not be a kind that already appears inside its district,
   * or the reward for completing the ground is indistinguishable from farming its best hold.
   */
  it('pays for finishing a new district, in a coin that district does not already mint', () => {
    const contested = ALL_DISTRICTS.filter(
      (one) => one.kind === 'contested' && one.cityId !== DEFAULT_CITY_ID,
    );
    // Eight Terminus and eight Arca (finished 2026-10-07); Saltmarch's three went on
    // 2026-10-06.
    expect(contested.length).toBe(16);

    for (const district of contested) {
      const unified = ATLAS_UNIFIED_BONUSES[district.id];
      expect(unified, district.id).toBeDefined();
      expect(unified!.title.length, district.id).toBeGreaterThan(5);
      /*
       * Read through the union rather than off `.percent`.
       *
       * `HoldBonus` is a discriminated union and most kinds carry a percentage, but not all:
       * `unit_morale` carries a flat figure and three others carry no number at all. The first cut
       * of this assertion read `.percent` and did not compile, which is the schema doing its job:
       * a bonus is not a number with a label on it.
       */
      const figure =
        'percent' in unified!.bonus
          ? unified!.bonus.percent
          : 'flat' in unified!.bonus
            ? unified!.bonus.flat
            : 1;
      expect(figure, district.id).toBeGreaterThan(0);

      // What each plot pays, read off the plot itself.
      const inside = new Set(
        district.locations.flatMap((place) => place.bonuses.map((bonus) => bonus.kind)),
      );
      expect(
        inside.has(unified!.bonus.kind),
        `${district.id}'s unified bonus is more of the same`,
      ).toBe(false);
    }
    // No bonus for ground that does not exist, and none missing.
    expect(Object.keys(ATLAS_UNIFIED_BONUSES).sort()).toEqual(
      contested.map((one) => one.id).sort(),
    );
  });

  it('answers with nothing for a city the world does not have', () => {
    expect(districtsOfCity('nowhere')).toEqual([]);
    expect(countsOf('nowhere')).toEqual({ contested: 0, plots: 0 });
    expect(findCity('nowhere')).toBeUndefined();
  });
});

/**
 * §A4: an id is the name on the tag (maintainer, 2026-09-25).
 *
 * The rule is about the URL a player can read and repeat: the Steelbelt's page is
 * `/game/city/steelbelt`, not `/game/city/rustyard`. It held for the districts drawn first and
 * then stopped holding four separate ways at once, because an id gets typed once and a name gets
 * revised: `blacksite-7` kept a number the tag never showed, `datavault-sigma` and `combine-spire`
 * were authoring notes for districts since renamed, and every district outside Ashfall carried a
 * two-letter city prefix that appears nowhere on screen.
 *
 * A guard rather than a generator: the ids are typed out in `atlas.ts` and `districts.ts` where a
 * reader can see them, and this is what refuses the next one that drifts.
 */
describe('an id is the name on the tag', () => {
  /**
   * Lowercased, hyphenated, and a leading "The" dropped: `The Last Platform` is `last-platform`.
   * An apostrophe is not a word break: `Saint's Rest` is `saints-rest` (2026-10-07), not
   * `saint-s-rest`, which no reader would type.
   */
  const slug = (name: string): string =>
    name
      .toLowerCase()
      .replace(/^the /, '')
      .replace(/['\u2019]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  it('gives every contested district the slug of its own name', () => {
    const contested = ALL_DISTRICTS.filter((district) => district.kind === 'contested');
    // A guard on the guard: an empty list would make every assertion below vacuous.
    expect(contested.length).toBeGreaterThan(15);
    for (const district of contested) {
      expect(district.id, `${district.name} in ${district.cityId}`).toBe(slug(district.name));
    }
  });

  it('gives every city the slug of its own name', () => {
    for (const city of CITIES) expect(city.id, city.name).toBe(slug(city.name));
  });

  /**
   * The plots are the exception, and the exception has to be the narrow one.
   *
   * A plot's tag shows whoever lives on it, so there is no name to take: every one of them is
   * called "Player District" and matching the rule would give twelve districts one id. They keep
   * the names they were authored under. What is still checked is that they are not carrying a city
   * prefix either, which is the half of the rename that was about ids saying things a player
   * never sees.
   */
  it('leaves no city prefix on a plot, which has no tag name to take', () => {
    const plots = ALL_DISTRICTS.filter((district) => district.kind === 'residential');
    expect(plots.length).toBeGreaterThan(8);
    for (const plot of plots) {
      expect(plot.id, plot.id).not.toMatch(/^(tm|sm|rl|dc)-/);
    }
  });

  /**
   * And a location wears its district's id, which is what makes a location id readable on its own
   * and what the 0120 migration's prefix rewrite depends on being true.
   */
  it('prefixes every location with the district it stands in', () => {
    for (const district of ALL_DISTRICTS) {
      for (const location of district.locations) {
        expect(location.id, `${location.name} in ${district.name}`).toMatch(
          new RegExp(`^${district.id}-`),
        );
      }
    }
  });
});

/**
 * A city's blurb counts its own ground, and the count has to be true.
 *
 * Ashfall's said "Ten districts" while the map had twelve, and it is the first sentence a player
 * reads about the place: it is on the world screen, on the card they choose a city from, and it is
 * the only number on that screen. Nothing counted it, because prose is prose, so it went stale the
 * day the map grew and stayed stale.
 *
 * The blurbs are written by hand and stay written by hand. What is checked is the one thing in
 * them that is a fact about the atlas rather than a fact about the city.
 */
describe('what a city says about itself', () => {
  const WORDS: Readonly<Record<string, number>> = {
    no: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
  };

  it('counts its districts the way the atlas counts them, or does not count them at all', () => {
    let claimed = 0;
    for (const city of CITIES) {
      const said = /\b([A-Za-z]+)\s+districts\b/i.exec(city.blurb);
      if (said === null) continue;
      const number = WORDS[said[1]!.toLowerCase()];
      // A blurb may say "the districts" or "its districts" and mean nothing countable.
      if (number === undefined) continue;
      claimed += 1;
      expect(number, `${city.name}: "${said[0]}"`).toBe(districtsOfCity(city.id).length);
    }
    // A guard on the guard: if nobody's blurb names a count any more, this test passes by saying
    // nothing, and the next one written goes unchecked.
    expect(claimed, 'no city blurb names a district count for this to check').toBeGreaterThan(0);
  });
});

/**
 * Coldwater Halt and the Stations (maintainer, 2026-10-09). The figures are the maintainer's, so
 * they are written out here rather than derived from the functions that produce them.
 */
describe('what the Stations and Coldwater Halt pay', () => {
  const placed = (id: string) => {
    const location = findLocation(id);
    expect(location, id).toBeDefined();
    return location!;
  };
  const capsAt = (id: string, level: number) =>
    bonusesAt(placed(id), level).find((one) => one.kind === 'resource' && one.resource === 'caps');

  it('grows a ticket office by half its opening figure a step, the last step double', () => {
    expect(stationCapsLadder(20)).toEqual([20, 30, 40, 50, 70]);
    expect(stationCapsLadder(100)).toEqual([100, 150, 200, 250, 350]);
  });

  it('pays ten caps an hour per point of difficulty at level 1, and twenty at Coldwater', () => {
    const stations = districtsOfCity(TERMINUS_CITY_ID).flatMap((district) =>
      district.locations
        .filter(isStation)
        .map((one) => [one.id, district.kind === 'contested' ? district.difficulty : 0] as const),
    );
    expect(stations.map(([id]) => id)).toEqual([
      'coldwater-halt-platform',
      'ironmouth-halt',
      'marshalling-yards-platformfour',
      'bonded-row-halt',
      'viaduct-halt',
      'last-platform-platform',
      'blockhouse-officershalt',
    ]);
    for (const [id, difficulty] of stations) {
      const start = id === 'coldwater-halt-platform' ? 20 : difficulty * 10;
      const ladder = [1, 2, 3, 4, 5].map((level) => {
        const caps = capsAt(id, level);
        return caps?.kind === 'resource' ? caps.perHour : 0;
      });
      expect(ladder, id).toEqual(stationCapsLadder(start));
      // The line on every one, and no beds of a Station's own any more.
      expect(bonusesAt(placed(id), 1).map((one) => one.kind)).toEqual(['rail_link', 'resource']);
    }
    expect(capsAt('blockhouse-officershalt', 5)).toMatchObject({ perHour: 350 });
  });

  it('pays the Standpipe 35 supplies an hour, fifteen more a step', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) => {
        const [only] = bonusesAt(placed('coldwater-halt-standpipe'), level);
        return only?.kind === 'resource' && only.resource === 'supplies' ? only.perHour : 0;
      }),
    ).toEqual([35, 50, 65, 80, 110]);
  });

  it('turns the Halt Market into a better Broker: 10, 15, 20, 25, 35%', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) =>
        bonusesAt(placed('coldwater-halt-market'), level).map((one) =>
          one.kind === 'broker_rate' ? one.percent : `${one.kind}`,
        ),
      ),
    ).toEqual([[10], [15], [20], [25], [35]]);
  });

  it('pays the Fuelling Point oil and a cheaper scrap bill on vehicles', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) => bonusesAt(placed('coldwater-halt-fuelling'), level)),
    ).toEqual(
      [
        [25, 5],
        [35, 6],
        [45, 7],
        [55, 8],
        [75, 10],
      ].map(([oil, scrap], step) => [
        {
          kind: 'resource',
          resource: 'oil',
          perHour: oil,
          ladder: [25, 35, 45, 55, 75],
          level: step + 1,
        },
        { kind: 'vehicle_scrap', percent: scrap, ladder: [5, 6, 7, 8, 10], level: step + 1 },
      ]),
    );
    // The Steelbelt's pumps: oil and the deeper burn since the Ashfall rework (2026-10-17).
    expect(findLocation('steelbelt-pumps')!.bonuses.map((one) => one.kind)).toEqual([
      'resource',
      'build_boost_extra',
    ]);
  });

  it('takes the Fuelling Point`s share off the scrap line alone, after the parts cut', () => {
    const cost = { caps: 100, scrap: 200, oil: 40 };
    const none = { vehiclePartsPercent: 0, vehicleScrapPercent: 0 };
    expect(vehiclePrice(cost, none)).toEqual(cost);
    expect(vehiclePrice(cost, { ...none, vehicleScrapPercent: 5 })).toEqual({
      caps: 100,
      scrap: 190,
      oil: 40,
    });
    // With a Rail Yard's 20 points: 20% off every line, then 9% off what is left of the scrap.
    expect(vehiclePrice(cost, { vehiclePartsPercent: 20, vehicleScrapPercent: 9 })).toEqual({
      caps: 80,
      scrap: Math.round(160 * 0.91),
      oil: 32,
    });
    // A machine with no scrap in its price is not touched.
    expect(vehiclePrice({ caps: 50 }, { ...none, vehicleScrapPercent: 9 })).toEqual({ caps: 50 });
  });

  it('houses people at Tent Row and pays no caps: 50 rising to 175', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) =>
        bonusesAt(placed('coldwater-halt-tentrow'), level).map((one) =>
          one.kind === 'unit_slots' ? one.flat : `${one.kind}`,
        ),
      ),
    ).toEqual([[50], [75], [100], [125], [175]]);
  });

  it('pays the Distant Signal 40 spy points, twenty more a step', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) =>
        bonusesAt(placed('coldwater-halt-signal'), level).map((one) =>
          one.kind === 'intel' ? one.percent : `${one.kind}`,
        ),
      ),
    ).toEqual([[40], [60], [80], [100], [140]]);
  });

  it('feeds the rabble at Trackside Kitchens and nobody else', () => {
    const fold = (level: number) =>
      bonusesAt(placed('coldwater-halt-kitchens'), level).reduce(
        (into, bonus) => applyHoldBonus(into, bonus),
        noTerritoryEffects(),
      );
    expect(fold(1).unitStatFlats).toEqual([{ stat: 'vitality', flat: 10, tier: 'rabble' }]);
    expect(fold(5).unitStatFlats).toEqual([{ stat: 'vitality', flat: 20, tier: 'rabble' }]);
    // Nothing the Soup Kitchen kind pays leaks through.
    expect(fold(1).perHour).toEqual({});
    expect(fold(1).unitMoraleFlat).toBe(0);
    expect(fold(1).unitSlotBonus).toBe(0);

    const field = bareBattlefield();
    const side = { defending: false, outnumbered: 0 };
    const gained = (unitId: string, level: number) => {
      const unit = findUnit(unitId)!;
      return (
        effectiveStats(unit, field, side, fold(level)).vitality -
        effectiveStats(unit, field, side, noTerritoryEffects()).vitality
      );
    };
    expect(findUnit('razors')!.tier).toBe('rabble');
    expect([1, 2, 3, 4, 5].map((level) => gained('razors', level))).toEqual([10, 12, 14, 16, 20]);
    for (const unitId of ['ironsides', 'anodics', 'sparks']) {
      if (findUnit(unitId)!.tier === 'rabble') continue;
      expect(gained(unitId, 5), unitId).toBe(0);
    }
    expect(describeHoldBonus(bonusesAt(placed('coldwater-halt-kitchens'), 1)[0]!)).toBe(
      '+10 vitality on every Rabble unit',
    );
  });
});

/**
 * The maintainer's "X scaling up to Y" (2026-10-09): six even steps, levels 1 to 4 on the first
 * four and level 5 on the last.
 */
describe('a five level ladder from two figures', () => {
  it('is the maintainer`s two worked examples', () => {
    expect(fiveLevelLadder(10, 20)).toEqual([10, 12, 14, 16, 20]);
    expect(fiveLevelLadder(5, 10)).toEqual([5, 6, 7, 8, 10]);
  });

  it('keeps an uneven step to two places rather than rounding it away', () => {
    expect(fiveLevelLadder(3, 7)).toEqual([3, 3.8, 4.6, 5.4, 7]);
  });
});

/** Ironmouth's two reworked plots (maintainer, 2026-10-09). */
describe('what Ironmouth`s shafts and arches pay', () => {
  const placed = (id: string) => {
    const location = findLocation(id);
    expect(location, id).toBeDefined();
    return location!;
  };
  const fold = (id: string, level: number) =>
    bonusesAt(placed(id), level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { cityId: TERMINUS_CITY_ID }),
      noTerritoryEffects(),
    );

  it('gives every unit flat stealth at the Ventilation Shafts: 5, 6, 7, 8, 10', () => {
    expect([1, 2, 3, 4, 5].map((level) => fold('ironmouth-shafts', level).unitStatFlats)).toEqual(
      [5, 6, 7, 8, 10].map((flat) => [{ stat: 'stealth', flat }]),
    );
    // No share of stealth any more (the Undergrid's junction gave its own up on 2026-10-19).
    expect(fold('ironmouth-shafts', 5).unitStealthPercent).toBe(0);
    expect(describeHoldBonus(bonusesAt(placed('ironmouth-shafts'), 1)[0]!)).toBe(
      '+5 stealth on every unit',
    );

    // On every unit, before the percentage, in a fight and out of one.
    const field = bareBattlefield();
    const side = { defending: false, outnumbered: 0 };
    for (const unitId of ['razors', 'ironsides']) {
      const unit = findUnit(unitId)!;
      const held = fold('ironmouth-shafts', 5);
      expect(
        effectiveStats(unit, field, side, held).stealth -
          effectiveStats(unit, field, side, noTerritoryEffects()).stealth,
        unitId,
      ).toBe(10);
      expect(crewStealth(unit, unit.stats.stealth, held), unitId).toBe(unit.stats.stealth + 10);
      expect(crewStealth(unit, unit.stats.stealth, { ...held, unitStealthPercent: 50 })).toBe(
        Math.min(100, Math.round((unit.stats.stealth + 10) * 1.5)),
      );
    }
  });

  it('cuts mission roads in Terminus at the Bricked Arches: 10, 12, 14, 16, 20', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) => fold('ironmouth-arches', level).missionTravelPercentByCity),
    ).toEqual([10, 12, 14, 16, 20].map((percent) => ({ [TERMINUS_CITY_ID]: percent })));
    const held = fold('ironmouth-arches', 1);
    expect(held.missionSpeedPercent).toBe(0);
    // With no city to belong to it pays nothing rather than everywhere.
    const nowhere = bonusesAt(placed('ironmouth-arches'), 1).reduce(
      (into, bonus) => applyHoldBonus(into, bonus),
      noTerritoryEffects(),
    );
    expect(nowhere.missionTravelPercentByCity).toEqual({});
    // The Iron Footbridge pays on the whole job clock, everywhere (2026-10-14), not on the road.
    expect(bonusesAt(placed('last-platform-footbridge'), 1)).toMatchObject([
      { kind: 'mission_speed', percent: 15 },
    ]);
    expect(describeHoldBonus(bonusesAt(placed('ironmouth-arches'), 1)[0]!)).toBe(
      '-10% mission travel time in this city (tapers, no hard stop)',
    );
  });
});

/** Ironmouth's second batch (maintainer, 2026-10-09). */
describe('what Shaft Nine, the Spoil Heap and the Tunnel Chapel pay', () => {
  const placed = (id: string) => {
    const location = findLocation(id);
    expect(location, id).toBeDefined();
    return location!;
  };
  const figures = (id: string, level: number) =>
    bonusesAt(placed(id), level).map((one) =>
      'perHour' in one
        ? one.perHour
        : 'flat' in one
          ? one.flat
          : 'percent' in one
            ? one.percent
            : 0,
    );

  it('pays Shaft Nine oil and a cheaper burn: 30 to 80 oil, 10 to 20% off', () => {
    expect([1, 2, 3, 4, 5].map((level) => figures('ironmouth-shaftnine', level))).toEqual([
      [30, 10],
      [40, 12],
      [50, 14],
      [60, 16],
      [80, 20],
    ]);
    expect(describeHoldBonus(bonusesAt(placed('ironmouth-shaftnine'), 1)[1]!)).toBe(
      "-10% oil on the Generator's burn",
    );
    const generator = [
      { id: 'n', kind: 'nexus' as const, level: 6, modifications: [] },
      { id: 'g', kind: 'generator' as const, level: 4, modifications: [] },
    ];
    expect(buildBoostOilCost(generator, 20)).toBe(buildBoostOilCost(generator) * 0.8);
    expect(buildBoostOilCost(generator, 0)).toBe(buildBoostOilCost(generator));
    expect(buildBoostOilCost([], 20)).toBe(0);
  });

  it('pays XP on every yard press at the Spoil Heap: 200, 360, 520, 680, 1000', () => {
    expect([1, 2, 3, 4, 5].map((level) => figures('ironmouth-spoil', level))).toEqual([
      [200],
      [360],
      [520],
      [680],
      [1000],
    ]);
    expect(
      bonusesAt(placed('ironmouth-spoil'), 1).reduce(
        (into, bonus) => applyHoldBonus(into, bonus),
        noTerritoryEffects(),
      ).scrapyardXp,
    ).toBe(200);
    // The Steelbelt's press pays scrap alone since the Ashfall rework (2026-10-17).
    expect(placed('steelbelt-press').bonuses.map((one) => one.kind)).toEqual(['resource']);
  });

  it('lifts three named skills at the Tunnel Chapel, 5 rising to 10, and drops the steady nerve', () => {
    const fold = (level: number) =>
      bonusesAt(placed('ironmouth-chapel'), level).reduce(
        (into, bonus) => applyHoldBonus(into, bonus),
        noTerritoryEffects(),
      );
    expect([1, 2, 3, 4, 5].map((level) => fold(level).officerSkillFlat)).toEqual(
      [5, 6, 7, 8, 10].map((flat) => ({ craft: flat, resolve: flat, navigation: flat })),
    );
    expect(fold(5).steadyNerve).toBe(false);
    expect(fold(5).officerGroupFlat).toEqual({});
    // No ground pays the rule since the Chapel of the Furrow dropped it (Ashfall rework,
    // 2026-10-17); the Chaplain perk and the Veteran's rung still do.
    const elsewhere = ALL_DISTRICTS.flatMap((district) => district.locations).filter((one) =>
      bonusesAt(one, 5).some((bonus) => bonus.kind === 'steady_nerve'),
    );
    expect(elsewhere).toEqual([]);
    expect(PERK_CATALOG.some((perk) => perk.bonus.kind === 'steady_nerve')).toBe(true);
    expect(RESEARCH_ITEMS.some((item) => item.payout.bonus?.kind === 'steady_nerve')).toBe(true);
  });
});

/** The Hump, Lampman's Row and Ironmouth's whole-district bonus (maintainer, 2026-10-09). */
describe('the Hump, the lamps and the gate', () => {
  const placed = (id: string) => {
    const location = findLocation(id);
    expect(location, id).toBeDefined();
    return location!;
  };

  it('loads more onto every machine at the Hump: 10, 12, 14, 16, 20%', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) =>
        bonusesAt(placed('marshalling-yards-hump'), level).map((one) =>
          one.kind === 'vehicle_capacity' ? one.percent : `${one.kind}`,
        ),
      ),
    ).toEqual([[10], [12], [14], [16], [20]]);
    // A rail yard's picture, but no door to the Loose End (maintainer, 2026-10-09), and since the
    // Ashfall rework (2026-10-17) the Hauler Yard opens her no longer either: she awaits an area.
    expect(placed('marshalling-yards-hump').icon).toBe('rail_yard');
    expect(unitsUnlockedByLocation('marshalling-yards-hump')).toEqual([]);
    expect(unitsUnlockedByLocation('glasshouse-fields-haulers')).toEqual([]);
    // The Hauler Yard pays its officers alone now: no parts cut and no road.
    expect(bonusesAt(placed('glasshouse-fields-haulers'), 1).map((one) => one.kind)).toEqual([
      'officer_skill',
      'officer_skill',
      'officer_skill',
    ]);
  });

  it('turns Lampman`s Row into the lamps and nothing else', () => {
    expect(bonusesAt(placed('ironmouth-lampman'), 3)).toEqual([{ kind: 'lamps_switch', level: 3 }]);
  });

  it('pays Ironmouth held whole at a gate rather than everywhere', () => {
    expect(ATLAS_UNIFIED_BONUSES.ironmouth).toEqual({
      title: 'Nobody Digs You Out',
      bonus: { kind: 'gate_fight', percent: 5 },
    });
    expect(describeHoldBonus(ATLAS_UNIFIED_BONUSES.ironmouth!.bonus)).toBe(
      '+5% damage and vitality for units defending at a gate',
    );
  });
});

/** The Marshalling Yards' second batch (maintainer, 2026-10-09). */
describe('the Coaling Stage', () => {
  it('runs every machine faster and pays oil: 5 to 10%, 40 to 140 an hour', () => {
    const coaling = findLocation('marshalling-yards-coalstage')!;
    expect(
      [1, 2, 3, 4, 5].map((level) =>
        bonusesAt(coaling, level).map((one) =>
          one.kind === 'vehicle_speed'
            ? one.percent
            : one.kind === 'resource'
              ? one.perHour
              : `${one.kind}`,
        ),
      ),
    ).toEqual([
      [5, 40],
      [6, 60],
      [7, 80],
      [8, 100],
      [10, 140],
    ]);
    // The Steelbelt's pumps: oil and the deeper burn since the Ashfall rework (2026-10-17).
    expect(findLocation('steelbelt-pumps')!.bonuses.map((one) => one.kind)).toEqual([
      'resource',
      'build_boost_extra',
    ]);
  });
});

/** The Wagon Breakers (maintainer, 2026-10-09). */
describe('the Wagon Breakers', () => {
  it('says what comes each morning, at the rarity the level fixes', () => {
    const wagons = findLocation('marshalling-yards-breakers')!;
    expect([1, 2, 3, 4, 5].map((level) => describeHoldBonus(bonusesAt(wagons, level)[0]!))).toEqual(
      [
        "1 basic component a day, delivered at the day's turn",
        "1 intricate component a day, delivered at the day's turn",
        "2 intricate components a day, delivered at the day's turn",
        "2 advanced components a day, delivered at the day's turn",
        "3 advanced components a day, delivered at the day's turn",
      ],
    );
    // The Chop Shop still rolls its rarity off the level, so its card names none.
    expect(describeHoldBonus(bonusesAt(findLocation('bloodstone-chopshop')!, 1)[0]!)).toBe(
      "1 component a day, delivered at the day's turn",
    );
  });
});

/** The Marshalling Yards and Bonded Row, batch 8 (maintainer, 2026-10-09). */
describe('the Running Sheds, the Long Bond and the Seized Goods Office', () => {
  const placed = (id: string) => findLocation(id)!;
  const fold = (id: string, level: number) =>
    bonusesAt(placed(id), level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );

  it('plates every Heavy at the Running Sheds, 5 to 10 armour, and pays nothing else', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) => fold('marshalling-yards-sheds', level).unitStatFlats),
    ).toEqual([5, 6, 7, 8, 10].map((flat) => [{ stat: 'armor', flat, tier: 'heavy' }]));
    expect(fold('marshalling-yards-sheds', 5).perHour).toEqual({});
  });

  it('takes 10 to 20% off the supply run at the Long Bond, and nothing else', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) => fold('bonded-row-longbond', level).supplyDiscountPercent),
    ).toEqual([10, 12, 14, 16, 20]);
    const top = fold('bonded-row-longbond', 5);
    expect(top.marketDiscountPercent).toBe(0);
    expect(top.perHour).toEqual({});
    expect(describeHoldBonus(bonusesAt(placed('bonded-row-longbond'), 1)[0]!)).toBe(
      '-10% on resources bought on the supply run',
    );
    // Off whatever the run would have charged, after the discount and the Trader.
    expect(supplyMarkup(0, null, 10)).toBeCloseTo(supplyMarkup(0, null) * 0.9, 9);
    expect(supplyMarkup(20, 100, 20)).toBeCloseTo(supplyMarkup(20, 100) * 0.8, 9);
  });

  it('owes 1, 1, 2, 2, 3 pages a day at the Seized Goods Office, at odds rows 1, 2, 2, 3, 3', () => {
    expect([1, 2, 3, 4, 5].map((level) => fold('bonded-row-seized', level).dailyPages)).toEqual(
      [
        [1, 1],
        [1, 2],
        [2, 2],
        [2, 3],
        [3, 3],
      ].map(([count, row]) =>
        Array.from({ length: count! }, () => ({ level: row, locationId: 'bonded-row-seized' })),
      ),
    );
    expect(fold('bonded-row-seized', 5).lootCapacityPercent).toBe(0);
    expect(describeHoldBonus(bonusesAt(placed('bonded-row-seized'), 3)[0]!)).toBe(
      '2 blueprint pages a day, of a blueprint you have not finished, better odds of a rare one at higher levels',
    );
    // The Scriptorium keeps one a day at the odds of its own level.
    expect(fold('printworks-scriptorium', 4).dailyPages).toEqual([
      { level: 4, locationId: 'printworks-scriptorium' },
    ]);
  });

  it('makes every Heavy stronger with the Yards held whole', () => {
    expect(ATLAS_UNIFIED_BONUSES['marshalling-yards']).toEqual({
      title: 'Built in the Yards',
      bonus: { kind: 'tier_strength', tier: 'heavy', percent: 10 },
    });
    const whole = applyHoldBonus(
      noTerritoryEffects(),
      ATLAS_UNIFIED_BONUSES['marshalling-yards']!.bonus,
    );
    const field = bareBattlefield();
    const side = { defending: false, outnumbered: 0 };
    const ratio = (unitId: string, stat: 'offense' | 'vitality') =>
      effectiveStats(findUnit(unitId)!, field, side, whole)[stat] /
      effectiveStats(findUnit(unitId)!, field, side, noTerritoryEffects())[stat];
    expect(findUnit('ironsides')!.tier).toBe('heavy');
    expect(ratio('ironsides', 'vitality')).toBeGreaterThan(1);
    expect(ratio('ironsides', 'offense')).toBeGreaterThan(1);
    expect(ratio('razors', 'vitality')).toBe(1);
  });
});

describe("Arca's written ladders", () => {
  /**
   * The last step double (maintainer, 2026-10-09): levels 1 to 4 as they were, level 5 at level 4
   * plus twice the step from 3 to 4. Counts of whole things keep their shape, and the two daily
   * chances take the double step under a 100% top (2026-10-13); the Tunnels are written as points into the mission clock's curve, so
   * they are held to the time they save instead.
   */
  const KEEP_SHAPE = new Set([
    'bloodstone-chopshop:daily_component',
    'saints-rest-yard:training_sessions',
    'printworks-tunnels:mission_speed',
  ]);
  const written = ALL_DISTRICTS.filter((district) => district.cityId === ARCA_CITY_ID).flatMap(
    (district) =>
      district.locations.flatMap((location) =>
        (location.bonuses ?? [])
          .filter((bonus) => bonus.ladder !== undefined)
          .map((bonus) => ({ id: `${location.id}:${bonus.kind}`, ladder: bonus.ladder! })),
      ),
  );

  it('pays the last step double on every one but the counts and the capped chances', () => {
    expect(written.length).toBeGreaterThan(20);
    for (const { id, ladder } of written) {
      if (KEEP_SHAPE.has(id)) continue;
      const [, , third, fourth, fifth] = ladder as [number, number, number, number, number];
      expect(fifth, id).toBe(fourth + 2 * (fourth - third));
    }
    expect(written.map(({ id }) => id)).toEqual(expect.arrayContaining([...KEEP_SHAPE]));
  });

  it('takes the Tunnels to 35% off at level 5, the last step double on the time saved', () => {
    const tunnels = written.find(({ id }) => id === 'printworks-tunnels:mission_speed')!;
    // Through the curve the clock applies (`missionTime`), not a plain divisor: the ladder was
    // checked against the divisor alone and paid 24% and 31% at the top two levels (2026-10-11).
    const off = tunnels.ladder.map((points) => timeSavingPercent(missionSpeedCut(points)));
    expect(off).toEqual([10, 15, 20, 25, 35]);
  });
});

describe('Ashfall rework, batches A1 and A2: the Neon Docks', () => {
  const at = (id: string) => [1, 2, 3, 4, 5].map((level) => bonusesAt(findLocation(id)!, level));

  it('pays the Pumphouse oil and the Galley supplies, 25 scaling to 70 an hour, and nothing else', () => {
    const hourly = [25, 34, 43, 52, 70];
    expect(fiveLevelLadder(25, 70)).toEqual(hourly);
    for (const [id, resource] of [
      ['neon-docks-pumphouse', 'oil'],
      ['neon-docks-galley', 'supplies'],
    ] as const) {
      expect(at(id), id).toEqual(
        hourly.map((perHour, step): unknown[] => [
          expect.objectContaining({ kind: 'resource', resource, perHour, level: step + 1 }),
        ]),
      );
    }
  });

  // Crane Site shared a test with this until it became a Signal Source (batch A12, 2026-10-23).
  it('takes 5 to 15% more loot at the Chandlery', () => {
    expect(at('neon-docks-chandler')).toEqual(
      [5, 7, 9, 11, 15].map((percent, step): unknown[] => [
        expect.objectContaining({ kind: 'loot_capacity', percent, level: step + 1 }),
      ]),
    );
  });

  it('takes 5, 7, 9, 11 and 15% off every mission at the Runners Tunnel, measured as the clock spends it', () => {
    const tunnel = at('neon-docks-runners');
    expect(tunnel.map((bonuses) => bonuses.map((one) => one.kind))).toEqual(
      tunnel.map(() => ['mission_speed']),
    );
    const off = tunnel.map((bonuses) => {
      const one = bonuses[0]!;
      return one.kind === 'mission_speed' ? timeSavingPercent(missionSpeedCut(one.percent)) : null;
    });
    expect(off).toEqual([5, 7, 9, 11, 15]);
    // Every mission, not one city's or one district's.
    expect(tunnel[4]![0]).not.toHaveProperty('inCity');
    expect(tunnel[4]![0]).not.toHaveProperty('inDistrict');
  });

  it('turns the Tideline into the daily buy-now, the same at every level, and nothing else', () => {
    expect(at('neon-docks-tideline')).toEqual(
      [1, 2, 3, 4, 5].map(() => [{ kind: 'runner_buy_now' }]),
    );
    const effects = applyHoldBonus(noTerritoryEffects(), { kind: 'runner_buy_now' });
    expect(effects.runnerBuyNows).toBe(1);
  });

  it('houses 30, 50, 70, 90 and 130 at the Barges, and pays no caps', () => {
    expect(at('neon-docks-barges')).toEqual(
      [30, 50, 70, 90, 130].map((flat, step): unknown[] => [
        expect.objectContaining({ kind: 'unit_slots', flat, level: step + 1 }),
      ]),
    );
  });

  it('pays the whole Docks 15% off the supply run and 15% more at the Broker, both lines', () => {
    const docks = ALL_DISTRICTS.find((district) => district.id === 'neon-docks')!;
    const controls = new Map(
      docks.locations.map((location) => [
        location.id,
        LocationControlSchema.parse({
          locationId: location.id,
          holder: { kind: 'crew', baseId: 'mine' },
          garrison: {},
        }),
      ]),
    );
    const effects = territoryEffectsFor('mine', docks.locations, controls);
    expect(effects.supplyDiscountPercent).toBe(15);
    expect(effects.brokerRatePercent).toBe(15);
    expect(effects.marketDiscountPercent).toBe(0);
  });
});

describe('Ashfall rework, batch A3: the Steelbelt', () => {
  const at = (id: string) => [1, 2, 3, 4, 5].map((level) => bonusesAt(findLocation(id)!, level));
  const fold = (id: string, level: number) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );

  it('renames the Press House and pays it scrap alone, 40 scaling by 25 with the last step double', () => {
    expect(findLocation('steelbelt-press')?.name).toBe('Press House');
    expect(at('steelbelt-press')).toEqual(
      [40, 65, 90, 115, 165].map((perHour, step): unknown[] => [
        expect.objectContaining({ kind: 'resource', resource: 'scrap', perHour, level: step + 1 }),
      ]),
    );
  });

  // The Breaker's Yard's components and machine cut went with batch A8 (2026-10-19): it is the
  // Junkyard now, and its own block below holds what it pays.

  it('pays 10, 12, 14, 16 and 20% more caps off every job at Toolhouse Pawn, and no loot', () => {
    expect(
      [1, 2, 3, 4, 5].map((level) => fold('steelbelt-pawn', level).missionCapsPercent),
    ).toEqual([10, 12, 14, 16, 20]);
    expect(fold('steelbelt-pawn', 5).lootCapacityPercent).toBe(0);
  });

  it('gives the rabble +5 rising to +10 morale and evasion at the Slag Bowl, and nobody else', () => {
    const top = fold('steelbelt-ramp', 5);
    expect(top.unitTierMoraleFlat).toEqual({ rabble: 10 });
    expect(top.unitMoraleFlat).toBe(0);
    expect(top.unitSpeedPercent).toBe(0);
    expect(top.unitStatFlats).toEqual([
      expect.objectContaining({ stat: 'evasion', tier: 'rabble', flat: 10 }),
    ]);
    expect(
      [1, 2, 3, 4, 5].map((level) => fold('steelbelt-ramp', level).unitTierMoraleFlat.rabble),
    ).toEqual([5, 6, 7, 8, 10]);
  });
});

describe('Ashfall rework, batch A4: the rest of the Steelbelt', () => {
  const fold = (id: string, level: number) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );

  it('pays the Pumps oil alone, 30 by 20 with the last step double, and a deeper burn at 5', () => {
    expect([1, 2, 3, 4, 5].map((level) => fold('steelbelt-pumps', level).perHour)).toEqual(
      [30, 50, 70, 90, 130].map((oil) => ({ oil })),
    );
    expect(
      [1, 2, 3, 4, 5].map((level) => fold('steelbelt-pumps', level).buildBoostExtraPercent),
    ).toEqual([0, 0, 0, 0, 5]);
    expect(burnPercent(fold('steelbelt-pumps', 5).buildBoostExtraPercent)).toBe(30);
    expect(burnPercent(0)).toBe(25);
  });

  it('lists the Shift Canteen with its figure, 10 rising to 50, and nothing else', () => {
    expect([1, 2, 3, 4, 5].map((level) => fold('steelbelt-canteen', level).canteens)).toEqual(
      [10, 18, 26, 34, 50].map((flat) => [{ locationId: 'steelbelt-canteen', flat }]),
    );
    const top = fold('steelbelt-canteen', 5);
    expect(top.perHour).toEqual({});
    expect(top.unitMoraleFlat).toBe(0);
    expect(top.unitSlotBonus).toBe(0);
  });

  it('pays the whole Belt Carriers with no supplies to muster and a quarter more to carry', () => {
    const belt = ALL_DISTRICTS.find((district) => district.id === 'steelbelt')!;
    const controls = new Map(
      belt.locations.map((location) => [
        location.id,
        LocationControlSchema.parse({
          locationId: location.id,
          holder: { kind: 'crew', baseId: 'mine' },
          garrison: {},
        }),
      ]),
    );
    const effects = territoryEffectsFor('mine', belt.locations, controls);
    expect(effects.musterSuppliesFreeByTier).toEqual({ carrier: 1 });
    expect(effects.lootPercentByTier).toEqual({ carrier: 25 });
    expect(effects.musterCostPercent).toBe(0);

    const haulers = findUnit('haulers')!;
    expect(haulers.tier).toBe('carrier');
    expect(musterCost(haulers, 2, 0, 0, 0, 100).supplies).toBeUndefined();
    expect(musterCost(haulers, 2).supplies).toBeGreaterThan(0);
    const plain = lootCapacityOf({ haulers: 4 });
    const more = lootCapacityOf({ haulers: 4 }, 0, {}, undefined, 0, { carrier: 25 });
    expect(more).toBeGreaterThan(plain);
    expect(lootCapacityOf({ razors: 4 }, 0, {}, undefined, 0, { carrier: 25 })).toBe(
      lootCapacityOf({ razors: 4 }),
    );
  });
});

describe('Ashfall rework, batch A5: Glasshouse Fields', () => {
  const fold = (id: string, level: number) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );
  const levels = [1, 2, 3, 4, 5];

  it('widens the Intake’s supplies and planks shelves 10, 14, 18, 22, 30% and nothing else', () => {
    expect(
      levels.map((level) => fold('glasshouse-fields-intake', level).storagePercentByResource),
    ).toEqual([10, 14, 18, 22, 30].map((percent) => ({ supplies: percent, planks: percent })));
    expect(fold('glasshouse-fields-intake', 5).perHour).toEqual({});
  });

  it('pays the Fieldgate caps 50 to 150 and a flat 20% off supplies on the run', () => {
    expect(levels.map((level) => fold('glasshouse-fields-fieldgate', level).perHour)).toEqual(
      [50, 70, 90, 110, 150].map((caps) => ({ caps })),
    );
    expect(
      levels.map((level) => fold('glasshouse-fields-fieldgate', level).supplyDiscountByResource),
    ).toEqual(levels.map(() => ({ supplies: 20 })));
    expect(fold('glasshouse-fields-fieldgate', 5).supplyDiscountPercent).toBe(0);
  });

  it('lifts Strength, Stamina and Toughness on every officer at the Hauler Yard, 5 to 10', () => {
    expect(
      levels.map((level) => fold('glasshouse-fields-haulers', level).officerSkillFlat),
    ).toEqual(
      [5, 6, 7, 8, 10].map((points) => ({ strength: points, stamina: points, toughness: points })),
    );
    const top = fold('glasshouse-fields-haulers', 5);
    expect(top.vehiclePartsPercent).toBe(0);
    expect(top.travelSpeedPercent).toBe(0);
  });

  it('houses 50, 80, 110, 140, 200 at the Fence Camp and pays no caps', () => {
    expect(levels.map((level) => fold('glasshouse-fields-fence', level).unitSlotBonus)).toEqual([
      50, 80, 110, 140, 200,
    ]);
    expect(fold('glasshouse-fields-fence', 5).perHour).toEqual({});
  });

  it('grows supplies 40 to 140 and planks 30 to 105 at the Glasshouses', () => {
    expect(levels.map((level) => fold('glasshouse-fields-glasshouses', level).perHour)).toEqual(
      [
        [40, 30],
        [60, 45],
        [80, 60],
        [100, 75],
        [140, 105],
      ].map(([supplies, planks]) => ({ supplies, planks })),
    );
  });

  it('pays the whole Green Belt 20% off every unit’s supplies line, plainly', () => {
    const belt = ALL_DISTRICTS.find((district) => district.id === 'glasshouse-fields')!;
    const controls = new Map(
      belt.locations.map((location) => [
        location.id,
        LocationControlSchema.parse({
          locationId: location.id,
          holder: { kind: 'crew', baseId: 'mine' },
          garrison: {},
        }),
      ]),
    );
    const effects = territoryEffectsFor('mine', belt.locations, controls);
    expect(effects.musterSuppliesCutPercent).toBe(20);
    expect(effects.musterSpeedPercent).toBe(0);
    const razors = findUnit('razors')!;
    const plain = musterCost(razors, 10).supplies!;
    expect(musterCost(razors, 10, 0, 0, 0, 20).supplies).toBe(Math.round(plain * 0.8));
    expect(musterCost(razors, 10, 0, 0, 0, 20).caps).toBe(musterCost(razors, 10).caps);
  });

  it('steadies only the Rabble at the Chapel of the Furrow, +5 rising to +10', () => {
    expect(
      levels.map((level) => fold('glasshouse-fields-fieldchapel', level).unitTierMoraleFlat),
    ).toEqual([5, 6, 7, 8, 10].map((rabble) => ({ rabble })));
    const top = fold('glasshouse-fields-fieldchapel', 5);
    expect(top.officerGroupFlat).toEqual({});
    expect(top.steadyNerve).toBe(false);
    expect(top.unitMoraleFlat).toBe(0);
  });

  it('makes the Long Ladle the Mess Room: the same Breaker ladders, and DRUNK II with both', () => {
    const lines = (id: string) =>
      levels.map((level) =>
        bonusesAt(findLocation(id)!, level).map((bonus) => describeHoldBonus(bonus)),
      );
    expect(lines('glasshouse-fields-ladle')).toEqual(lines('marshalling-yards-messroom'));
    const both = bonusesAt(findLocation('marshalling-yards-messroom')!, 5).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: 'marshalling-yards-messroom' }),
      fold('glasshouse-fields-ladle', 5),
    );
    expect(both.tagSources.breakers?.drunk).toBe(2);
    expect(findUnit('breakers')!.requires).toContainEqual({
      kind: 'place',
      locationId: 'marshalling-yards-messroom',
      orLocationIds: ['glasshouse-fields-ladle'],
    });
  });
});

describe('Ashfall rework, batch A6: Chrome Row', () => {
  const fold = (id: string, level: number) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );
  const levels = [1, 2, 3, 4, 5];
  const flats = (id: string, level: number) =>
    fold(id, level).unitStatFlats.map(({ stat, flat, tier }) => [stat, flat, tier]);

  it('makes the Exchange the Courtroom, a trophy hall and nothing else', () => {
    expect(findLocation('chrome-row-exchange')).toBeUndefined();
    const court = findLocation('chrome-row-courtroom')!;
    expect(court.name).toBe('Courtroom');
    expect(court.bonuses).toEqual(findLocation('bloodstone-trophyhall')!.bonuses);
    expect(fold('chrome-row-courtroom', 5).marketDiscountPercent).toBe(0);
    expect(fold('chrome-row-courtroom', 5).perHour).toEqual({});
  });

  it('pays both halls 250, 500, 750, 1000, 1500 XP a unit type by level', () => {
    expect(levels.map(trophyXpPerType)).toEqual([250, 500, 750, 1000, 1500]);
    expect(trophyXpFor(3, 5)).toBe(4500);
    expect(trophyXpFor(0, 5)).toBe(0);
    for (const id of ['chrome-row-courtroom', 'bloodstone-trophyhall']) {
      expect(
        levels.map((level) => describeHoldBonus(bonusesAt(findLocation(id)!, level)[0]!)),
      ).toEqual(
        [250, 500, 750, 1000, 1500].map(
          (xp) =>
            `a daily pay for every kind of unit you have killed while holding it, and ${xp} XP a day for each kind`,
        ),
      );
    }
  });

  it('gives Specialists 5 to 10 range at the Overlook, and no defence', () => {
    expect(levels.map((level) => flats('chrome-row-overlook', level))).toEqual(
      [5, 6, 7, 8, 10].map((range) => [['range', range, 'specialist']]),
    );
    expect(fold('chrome-row-overlook', 5).defensePercent).toBe(0);
  });

  it('heals officers 20 to 40% faster at Saint Ferrous, with the Stitcher aura 1 to 5', () => {
    expect(levels.map((level) => fold('chrome-row-ferrous', level).officerHealingPercent)).toEqual([
      20, 24, 28, 32, 40,
    ]);
    expect(levels.map((level) => fold('chrome-row-ferrous', level).stitcherVitality)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(fold('chrome-row-ferrous', 5).unitVitalityPercent).toBe(0);
  });

  it('names a tier at the Statue, +15 morale rising to +25, and nothing else', () => {
    expect(levels.map((level) => fold('chrome-row-statue', level).tierMoraleChoices)).toEqual(
      [15, 17, 19, 21, 25].map((flat) => [{ locationId: 'chrome-row-statue', flat }]),
    );
    const top = fold('chrome-row-statue', 5);
    expect(top.unitMoraleFlat).toBe(0);
    expect(top.unitTierMoraleFlat).toEqual({});
    expect(describeHoldBonus(bonusesAt(findLocation('chrome-row-statue')!, 1)[0]!)).toBe(
      'choose one unit tier, not Carriers: +15 morale on every unit of it, locked for 12 hours once chosen',
    );
  });

  it('lifts four officer skills 5 to 10 at the Regal, and pays no morale', () => {
    expect(levels.map((level) => fold('chrome-row-regal', level).officerSkillFlat)).toEqual(
      [5, 6, 7, 8, 10].map((points) => ({
        diplomacy: points,
        improvisation: points,
        deception: points,
        encyclopedia: points,
      })),
    );
    expect(fold('chrome-row-regal', 5).unitMoraleFlat).toBe(0);
  });

  it('plates every modification 5 to 10 at the Cracked Anvil: three fitted at 5 is +30', () => {
    expect(levels.map((level) => fold('chrome-row-anvil', level).modificationArmorFlat)).toEqual([
      5, 6, 7, 8, 10,
    ]);
    const razors = findUnit('razors')!;
    const side = { defending: false, outnumbered: 0 };
    const armour = (fittedCount: number) =>
      effectiveStats(razors, bareBattlefield(), side, fold('chrome-row-anvil', 5), [], {
        fittedCount,
      }).armor;
    expect(armour(3) - armour(0)).toBe(30);
    expect(fold('chrome-row-anvil', 5).unitMoraleFlat).toBe(0);
  });

  it('pays Coin-Op Row caps alone: 70, 100, 130, 160, 220 an hour', () => {
    expect(levels.map((level) => fold('chrome-row-coinop', level).perHour)).toEqual(
      [70, 100, 130, 160, 220].map((caps) => ({ caps })),
    );
    expect(fold('chrome-row-coinop', 5).musterSpeedPercent).toBe(0);
  });

  it('pays Chrome Row held whole 20% more resources and XP off every feat, and no mission speed', () => {
    const row = ALL_DISTRICTS.find((district) => district.id === 'chrome-row')!;
    const controls = new Map(
      row.locations.map((location) => [
        location.id,
        LocationControlSchema.parse({
          locationId: location.id,
          holder: { kind: 'crew', baseId: 'mine' },
          garrison: {},
        }),
      ]),
    );
    const effects = territoryEffectsFor('mine', row.locations, controls);
    expect(effects.featRewardPercent).toBe(20);
    expect(effects.missionSpeedPercent).toBe(0);
    const reward = { resources: { caps: 1000, scrap: 55 }, xp: 300, items: { gear: 2 }, pages: 1 };
    expect(liftedFeatReward(reward, 20)).toEqual({
      resources: { caps: 1200, scrap: 66 },
      xp: 360,
      items: { gear: 2 },
      pages: 1,
    });
    expect(liftedFeatReward(reward, 0)).toBe(reward);
  });

  it('adds the two Stitcher auras when Saint Ferrous and the Cold Store are both held', () => {
    const coldStore = EVERY_LOCATION.find(
      (location) =>
        location.id !== 'chrome-row-ferrous' &&
        location.bonuses.some((bonus) => bonus.kind === 'stitcher_vitality'),
    )!;
    const both = bonusesAt(coldStore, 3).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: coldStore.id }),
      fold('chrome-row-ferrous', 5),
    );
    expect(both.stitcherVitality).toBe(5 + 3);
  });
});

describe('Ashfall rework, batch A7: the Undergrid', () => {
  const fold = (id: string, level: number) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) =>
        applyHoldBonus(into, bonus, {
          locationId: id,
          cityId: cityOf(findLocation(id)!.districtId),
        }),
      noTerritoryEffects(),
    );
  const levels = [1, 2, 3, 4, 5];
  const flats = (id: string, level: number) =>
    fold(id, level).unitStatFlats.map(({ stat, flat, unitId, rule }) => [
      stat,
      flat,
      unitId ?? rule,
    ]);

  it('makes Transformer Vault 9 Frankenstein’s Lab: the Abomination, +100 to 600, UNDEAD at 5', () => {
    expect(findLocation('undergrid-vault9')).toBeUndefined();
    expect(findLocation('undergrid-frankenstein')!.name).toBe('Frankenstein’s Lab');
    expect(levels.map((level) => flats('undergrid-frankenstein', level))).toEqual(
      [100, 200, 300, 400, 600].map((flat) => [
        ['offense', flat, 'the_abomination'],
        ['vitality', flat, 'the_abomination'],
      ]),
    );
    expect(fold('undergrid-frankenstein', 4).unitMarks).toEqual({});
    expect(fold('undergrid-frankenstein', 5).unitMarks).toEqual({ the_abomination: ['undead'] });
    expect(fold('undergrid-frankenstein', 5).perHour).toEqual({});
    // The only place that musters it: the Laundry Stair opens the Twins alone now.
    const opens = (id: string) => unitsUnlockedByLocation(id).map((unit) => unit.id);
    expect(opens('undergrid-frankenstein')).toEqual(['the_abomination']);
    // ...and the Laundry Stair opens only the Cyphon, as a Signal Source (batch A12).
    expect(opens('undergrid-lair')).toEqual(['cyphon']);
    // Its Terror is the one Terror every unit has (2026-10-19), no golden variant.
    const abomination = findUnit('the_abomination')!;
    expect(abomination.goldenModifiers ?? []).toEqual([]);
    expect(abomination.affinities?.dark).toBe(1);
  });

  it('feeds the Ash Walkers at the Weeping Junction: 25 to 150, a golden AMBUSH at 5', () => {
    expect(levels.map((level) => flats('undergrid-junction', level))).toEqual(
      [25, 50, 75, 100, 150].map((flat) => [
        ['offense', flat, 'ash_walkers'],
        ['vitality', flat, 'ash_walkers'],
      ]),
    );
    expect(fold('undergrid-junction', 4).unitModifiers).toEqual({});
    expect(fold('undergrid-junction', 5).unitModifiers).toEqual({
      ash_walkers: [{ modifier: 'ambush', golden: true }],
    });
    expect(fold('undergrid-junction', 5).unitStealthPercent).toBe(0);
    expect(findUnit('ash_walkers')!.requires).toContainEqual({
      kind: 'place',
      locationId: 'undergrid-junction',
    });
    expect(findUnit('ash_walkers')!.modifiers).not.toContain('ambush');
  });

  it('houses 30 to 105 at the Underground Camp and lifts UNDERGROUND units 50 to 100', () => {
    expect(findLocation('undergrid-reagent')).toBeUndefined();
    expect(findLocation('undergrid-camp')!.name).toBe('Underground Camp');
    expect(levels.map((level) => fold('undergrid-camp', level).unitSlotBonus)).toEqual([
      30, 45, 60, 75, 105,
    ]);
    expect(levels.map((level) => flats('undergrid-camp', level))).toEqual(
      [50, 60, 70, 80, 100].map((flat) => [['vitality', flat, 'tunnel_rat']]),
    );
    expect(fold('undergrid-camp', 5).perHour).toEqual({});
    // The vitality reaches the sheets with an UNDERGROUND advantage and nobody else.
    const field = bareBattlefield();
    const side = { defending: false, outnumbered: 0 };
    const lift = (id: string) =>
      effectiveStats(findUnit(id)!, field, side, fold('undergrid-camp', 5)).vitality -
      effectiveStats(findUnit(id)!, field, side, noTerritoryEffects()).vitality;
    expect(lift('ash_walkers')).toBeGreaterThan(0);
    expect(lift('razors')).toBe(0);
  });

  it('cuts travel in Ashfall at the Old Customs Run, 10 to 20, on missions and unit moves', () => {
    expect(
      levels.map((level) => fold('undergrid-customs', level).missionTravelPercentByCity),
    ).toEqual([10, 12, 14, 16, 20].map((percent) => ({ ashfall: percent })));
    expect(fold('undergrid-customs', 5).moveTravelPercentByCity).toEqual({ ashfall: 20 });
    expect(fold('undergrid-customs', 5).missionSpeedPercent).toBe(0);
    // The Bricked Arches keep missions only.
    expect(fold('ironmouth-arches', 5).moveTravelPercentByCity).toEqual({});
  });

  it('carts out the Lamplight Depot’s stores: supplies and planks 40 to 140, HQ metal 10 to 35', () => {
    expect(levels.map((level) => fold('undergrid-depot', level).perHour)).toEqual(
      [
        [40, 10],
        [60, 15],
        [80, 20],
        [100, 25],
        [140, 35],
      ].map(([bulk, metal]) => ({ supplies: bulk, highQualityMetal: metal, planks: bulk })),
    );
    expect(fold('undergrid-depot', 5).travelSpeedPercent).toBe(0);
  });

  it('names every ground tag after its context or label, at a flat 10', () => {
    for (const id of ['urban_bonus', 'close_quarters', 'open_field', 'tunnel_rat'] as const) {
      const spec = UNIT_MODIFIERS[id];
      expect(spec.ground, id).toBe(true);
      expect(spec.percent, id).toBe(10);
      expect(spec.label, id).toBe(COMBAT_CONTEXT_LABELS[spec.context].name);
    }
    expect(UNIT_MODIFIERS.tunnel_rat.label).toBe('Underground');
    // Ambush is the opening strike alone.
    expect(UNIT_MODIFIERS.ambush.percent).toBe(0);
    for (const id of ['scrapers', 'cyber_dogs', 'the_loose_end']) {
      expect(findUnit(id)!.modifiers, id).not.toContain('ambush');
    }
    for (const unit of UNIT_CATALOG) {
      for (const sign of Object.values(unit.affinities ?? {})) {
        expect([1, -1], unit.id).toContain(sign);
      }
    }
  });
});

describe('Batch A8: the Junkyard, the Faculty Annexe and the Undergrid held whole', () => {
  const fold = (id: string, level: number) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );
  const levels = [1, 2, 3, 4, 5];

  it('makes the Breaker’s Yard the Junkyard: the Colossus alone, 150 and 75 a level, SQUASH at 5', () => {
    expect(findLocation('steelbelt-bonefield')).toBeUndefined();
    expect(findLocation('steelbelt-junkyard')!.name).toBe('Junkyard');
    expect(
      levels.map((level) =>
        fold('steelbelt-junkyard', level).unitStatFlats.map(({ stat, flat, unitId }) => [
          stat,
          flat,
          unitId,
        ]),
      ),
    ).toEqual(
      [
        [150, 75],
        [300, 150],
        [450, 225],
        [600, 300],
        [900, 450],
      ].map(([vitality, offense]) => [
        ['vitality', vitality, 'the_colossus'],
        ['offense', offense, 'the_colossus'],
      ]),
    );
    expect(fold('steelbelt-junkyard', 4).unitModifiers).toEqual({});
    expect(fold('steelbelt-junkyard', 5).unitModifiers).toEqual({
      the_colossus: [{ modifier: 'squash', golden: true }],
    });
    expect(fold('steelbelt-junkyard', 5).dailyComponents).toEqual([]);
    expect(fold('steelbelt-junkyard', 5).vehiclePartsPercent).toBe(0);
    // Mustered there and nowhere else: the scaffolds open nothing now.
    const opens = (id: string) => unitsUnlockedByLocation(id).map((unit) => unit.id);
    expect(opens('steelbelt-junkyard')).toEqual(['the_colossus']);
    // The Unfinished Faculty is a Signal Source since batch A12: the Cyphon, and nothing else.
    expect(opens('annexes-scaffold')).toEqual(['cyphon']);
    expect(opens('ccs-scaffold')).toEqual([]);
  });

  it('pays the Faculty Annexe a page a day (two at 5) and three officer skills, 5 to 10', () => {
    const pages = levels.map((level) =>
      fold('annexes-faculty', level).dailyPages.map(({ level: row }) => row),
    );
    expect(pages).toEqual([[1], [2], [3], [4], [4, 4]]);
    expect(levels.map((level) => fold('annexes-faculty', level).officerSkillFlat)).toEqual(
      [5, 6, 7, 8, 10].map((points) => ({
        encyclopedia: points,
        communication: points,
        medicine: points,
      })),
    );
    expect(fold('annexes-faculty', 5).researchSpeedPercent).toBe(0);
  });

  it('takes 20% off research when the Undergrid is held whole, and no build speed', () => {
    const undergrid = ALL_DISTRICTS.find((district) => district.id === 'undergrid')!;
    const controls = new Map(
      undergrid.locations.map((location) => [
        location.id,
        LocationControlSchema.parse({
          locationId: location.id,
          holder: { kind: 'crew', baseId: 'mine' },
          garrison: {},
        }),
      ]),
    );
    const effects = territoryEffectsFor('mine', undergrid.locations, controls);
    expect(effects.researchCostCutPercent).toBe(20);
    expect(effects.buildSpeedPercent).toBe(0);
  });

  // ...but for six establishments whose names carry it (maintainer, 2026-10-19).
  it('drops The from every location name but the six establishments, and keeps the ids', () => {
    expect(
      EVERY_LOCATION.filter((location) => location.name.startsWith('The '))
        .map((location) => location.name)
        .sort(),
    ).toEqual(
      [
        'The Cracked Anvil',
        'The Long Ladle',
        'The Red Lantern',
        'The Regal',
        'The Saint’s Inn',
        'The Wet Galley',
      ].sort(),
    );
    expect(findLocation('bloodstone-trophyhall')!.name).toBe('Trophy Hall');
  });
});

describe('Batch A9: the Annexes', () => {
  const fold = (id: string, level: number) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );
  const levels = [1, 2, 3, 4, 5];

  it('turns the Annexe Uplink to special missions alone, 20 to 40, the page row up at 5', () => {
    expect(levels.map((level) => fold('annexes-uplink', level).specialJobPercent)).toEqual([
      20, 24, 28, 32, 40,
    ]);
    expect(
      levels.map((level) => specialPageRow(fold('annexes-uplink', level).specialJobLevel)),
    ).toEqual([1, 1, 1, 1, 2]);
    expect(SPECIAL_JOB_CHANCE_PERCENT).toBe(20);
    expect(fold('annexes-uplink', 5).intelYieldPercent).toBe(0);
    expect(unitsUnlockedByLocation('annexes-uplink')).toEqual([]);
  });

  it('leaves the Specter on no ground at all, pending the fourth city', () => {
    expect(findUnit('the_specter')!.requires).toContainEqual({ kind: 'location', locationIds: [] });
    expect(UNITS_PENDING_AN_AREA).toContain('the_specter');
  });

  it('makes the Quiet Ward the Twins’ alone: 50 to 300, SCARECROW at 5', () => {
    expect(
      levels.map((level) =>
        fold('annexes-ward', level).unitStatFlats.map(({ stat, flat }) => [stat, flat]),
      ),
    ).toEqual(
      [50, 100, 150, 200, 300].map((flat) => [
        ['offense', flat],
        ['vitality', flat],
      ]),
    );
    expect(fold('annexes-ward', 4).unitMarks).toEqual({});
    expect(fold('annexes-ward', 5).unitMarks).toEqual({ the_twins: ['scarecrow'] });
    expect(fold('annexes-ward', 5).unitVitalityPercent).toBe(0);
    const twins = findUnit('the_twins')!;
    expect(twins.tier).toBe('wonder');
    expect(twins.requires).toEqual([
      { kind: 'building', building: 'lab', level: 12 },
      { kind: 'place', locationId: 'annexes-ward' },
    ]);
    expect(twins.modifiers).toEqual([]);
    // The OPEN advantage went with the label on 2026-10-23, replaced by nothing.
    expect(twins.affinities).toEqual({ dark: 1, wet: -1 });
    expect(unitsUnlockedByLocation('annexes-ward').map((unit) => unit.id)).toEqual(['the_twins']);
  });

  it('pays Cold Row scrap and HQ metal 20 to 70 an hour each', () => {
    expect(levels.map((level) => fold('annexes-coldrow', level).perHour)).toEqual(
      [20, 30, 40, 50, 70].map((each) => ({ scrap: each, highQualityMetal: each })),
    );
  });

  it('cuts research 10 to 20% at the Orrery, with three officer skills 5 to 10', () => {
    expect(levels.map((level) => fold('annexes-orrery', level).researchCostCutPercent)).toEqual([
      10, 12, 14, 16, 20,
    ]);
    expect(levels.map((level) => fold('annexes-orrery', level).officerSkillFlat)).toEqual(
      [5, 6, 7, 8, 10].map((points) => ({
        navigation: points,
        analysis: points,
        cybernetics: points,
      })),
    );
    expect(fold('annexes-orrery', 5).researchSpeedPercent).toBe(0);
    expect(fold('annexes-orrery', 5).intelYieldPercent).toBe(0);
  });

  it('makes the Umbral Hideout the Ghosts’ alone: stealth 75 to 90, damage 50 to 200, FOCUS at 5', () => {
    const umbral = findLocation('annexes-umbral')!;
    expect(umbral.name).toBe('Umbral Hideout');
    const ghosts = findUnit('ghosts')!;
    expect(ghosts.stats.stealth).toBe(75);
    expect(ghosts.requires).toContainEqual({ kind: 'place', locationId: 'annexes-umbral' });
    expect(unitsUnlockedByLocation('annexes-umbral').map((unit) => unit.id)).toEqual(['ghosts']);
    const flatOf = (level: number, stat: string) =>
      fold('annexes-umbral', level)
        .unitStatFlats.filter((flat) => flat.stat === stat && flat.unitId === 'ghosts')
        .reduce((total, flat) => total + flat.flat, 0);
    expect(levels.map((level) => ghosts.stats.stealth + flatOf(level, 'stealth'))).toEqual([
      75, 80, 85, 90, 90,
    ]);
    expect(levels.map((level) => flatOf(level, 'offense'))).toEqual([50, 100, 150, 200, 200]);
    expect(fold('annexes-umbral', 4).unitMarks).toEqual({});
    expect(fold('annexes-umbral', 5).unitMarks).toEqual({ ghosts: ['focus'] });
    expect(fold('annexes-umbral', 5).intimidationFlat).toBe(0);
    expect(fold('annexes-umbral', 5).intelYieldPercent).toBe(0);
  });

  it('makes a unit above 50 stealth 10% stronger with the Annexes held whole, and not one at 50', () => {
    expect(UNIFIED_BONUSES.annexes).toEqual({
      title: 'Nobody Sees You Coming',
      bonus: { kind: 'stealth_strength', percent: 10 },
    });
    const whole = applyHoldBonus(noTerritoryEffects(), UNIFIED_BONUSES.annexes!.bonus);
    const field = bareBattlefield();
    const side = { defending: false, outnumbered: 0 };
    // The same unit, raised to `stealth` on the ground, with and without the district held whole.
    const ratio = (unitId: string, stealth: number, stat: 'offense' | 'vitality') => {
      const unit = findUnit(unitId)!;
      const flats = [{ stat: 'stealth' as const, flat: stealth - unit.stats.stealth }];
      const at = (territory: typeof whole) =>
        effectiveStats(unit, field, side, { ...territory, unitStatFlats: flats })[stat];
      return at(whole) / at(noTerritoryEffects());
    };
    expect(findUnit('razors')!.stats.stealth).toBeLessThan(STEALTH_STRENGTH_THRESHOLD);
    for (const stat of ['offense', 'vitality'] as const) {
      expect(ratio('razors', STEALTH_STRENGTH_THRESHOLD, stat), stat).toBeCloseTo(1, 6);
      expect(ratio('razors', STEALTH_STRENGTH_THRESHOLD + 1, stat), stat).toBeCloseTo(1.1, 6);
      expect(ratio('ghosts', 75, stat), stat).toBeCloseTo(1.1, 6);
    }
  });

  it('calls the Sleepers’ rule INFILTRATION and takes TERROR off the Crimson Dancer', () => {
    expect(UNIT_RULES.sleeper.label).toBe('Infiltration');
    expect(findUnit('the_crimson_dancer')!.modifiers).not.toContain('terror');
  });
});

describe('Batch A10: the Blacksite', () => {
  const fold = (ids: readonly string[], level = 1) =>
    ids.reduce(
      (into, id) =>
        bonusesAt(findLocation(id)!, level).reduce(
          (inner, bonus) => applyHoldBonus(inner, bonus, { locationId: id }),
          into,
        ),
      noTerritoryEffects(),
    );
  const levels = [1, 2, 3, 4, 5];
  const field = bareBattlefield();
  const side = { defending: false, outnumbered: 0 };

  it('plates every Ballistic unit at the Armory, 10 to 20 armour, and nothing else', () => {
    const armour = (unitId: string, level: number) =>
      effectiveStats(findUnit(unitId)!, field, side, fold(['blacksite-armory'], level)).armor -
      effectiveStats(findUnit(unitId)!, field, side, noTerritoryEffects()).armor;
    expect(findUnit('sluggers')!.stats.damageType).toBe('ballistic');
    expect(levels.map((level) => armour('sluggers', level))).toEqual([10, 12, 14, 16, 20]);
    expect(findUnit('razors')!.stats.damageType).not.toBe('ballistic');
    expect(armour('razors', 5)).toBe(0);
    const held = fold(['blacksite-armory'], 5);
    expect(held.musterCostPercent).toBe(0);
    expect(held.refitDiscountPercent).toBe(0);
  });

  it('makes the Outer Berm an Ironsides muster ground and nothing else', () => {
    expect(IRONSIDES_MUSTER_GROUNDS).toContain('blacksite-outer');
    // One definition: every muster ground pays exactly the shared bonuses.
    for (const id of IRONSIDES_MUSTER_GROUNDS) {
      expect(findLocation(id)!.bonuses, id).toEqual(IRONSIDES_MUSTER_GROUND);
    }
    const ironsides = findUnit('ironsides')!;
    expect(ironsides.requires).toEqual([
      { kind: 'building', building: 'gauntlet', level: 5 },
      { kind: 'building', building: 'scrapyard', level: 5 },
      { kind: 'building', building: 'gate', level: 6 },
      { kind: 'place', locationId: 'blacksite-outer' },
    ]);
    expect(unitsUnlockedByLocation('blacksite-outer').map((unit) => unit.id)).toEqual([
      'ironsides',
    ]);
    const vitality = (level: number) =>
      fold(['blacksite-outer'], level)
        .unitStatFlats.filter((flat) => flat.unitId === 'ironsides' && flat.stat === 'vitality')
        .reduce((total, flat) => total + flat.flat, 0);
    expect(levels.map(vitality)).toEqual([75, 150, 225, 300, 450]);
    expect(fold(['blacksite-outer'], 1).unitMarks).toEqual({ ironsides: ['stalwart'] });
    expect(fold(['blacksite-outer'], 5).defensePercent).toBe(0);
  });

  // Only Ironsides muster grounds grant the tag since the Household Barricade dropped it (batch
  // A11, 2026-10-23), so II needs a second muster ground: one is folded in by hand here, paying
  // exactly what every muster ground pays.
  it('holds the line at II with two Ironsides muster grounds, and at I with one', () => {
    const one = markedUnit(findUnit('ironsides')!, fold(['blacksite-outer']));
    expect(one.stalwart).toBe(true);
    expect(tagLevel(one, 'stalwart')).toBe(1);
    expect(
      tagLevel(
        markedUnit(findUnit('ironsides')!, fold(['blacksite-outer', 'ccs-household'])),
        'stalwart',
      ),
    ).toBe(1);
    const second = IRONSIDES_MUSTER_GROUND.reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: 'a-second-muster-ground' }),
      fold(['blacksite-outer']),
    );
    expect(tagLevel(markedUnit(findUnit('ironsides')!, second), 'stalwart')).toBe(2);
  });

  it('pays 20 to 40% more infamy on what the Wonders kill at the Robot Pit, and nothing else', () => {
    expect(levels.map((level) => fold(['blacksite-pit17'], level).wonderInfamyPercent)).toEqual([
      20, 24, 28, 32, 40,
    ]);
    expect(bonusesAt(findLocation('blacksite-pit17')!, 5).map((bonus) => bonus.kind)).toEqual([
      'wonder_infamy',
    ]);
    expect(describeHoldBonus(bonusesAt(findLocation('blacksite-pit17')!, 1)[0]!)).toBe(
      '+20% infamy for the enemy your Wonders of Engineering kill',
    );
  });

  it('seats 10 to 20% more on every vehicle at the Motor Pool, and nothing else', () => {
    expect(
      levels.map((level) => fold(['blacksite-motorpool'], level).vehicleCapacityPercent),
    ).toEqual([10, 12, 14, 16, 20]);
    expect(fold(['blacksite-motorpool'], 5).unitVitalityPercent).toBe(0);
  });

  it('runs the Drill Hall on the Parade Ground`s shape: a session, two at 5, and physical points', () => {
    expect(levels.map((level) => fold(['blacksite-drill'], level).extraTrainingSessions)).toEqual([
      1, 1, 1, 1, 2,
    ]);
    expect(levels.map((level) => fold(['blacksite-drill'], level).officerGroupFlat)).toEqual(
      [1, 2, 3, 3, 5].map((physical) => ({ physical })),
    );
  });

  it('makes the Psychic Ward the Hollow Men`s ground, with no battle stims', () => {
    expect(findUnit('hollow_men')!.requires).toContainEqual({
      kind: 'place',
      locationId: 'blacksite-blackward',
    });
    expect(unitsUnlockedByLocation('blacksite-blackward').map((unit) => unit.id)).toEqual([
      'hollow_men',
    ]);
    expect(fold(['blacksite-blackward'], 5).battleStims).toBe(0);
    expect(fold(['blacksite-blackward'], 5).unitModifiers).toEqual({
      hollow_men: [{ modifier: 'terror' }],
    });
  });

  it('pays scrap, planks, HQ metal and oil at the Pile, the last step doubled, and no oil yield', () => {
    expect(levels.map((level) => fold(['blacksite-pile'], level).perHour)).toEqual(
      [
        [30, 30, 10, 20],
        [45, 45, 15, 30],
        [60, 60, 20, 40],
        [75, 75, 25, 50],
        [105, 105, 35, 70],
      ].map(([scrap, planks, highQualityMetal, oil]) => ({ scrap, planks, highQualityMetal, oil })),
    );
    expect(fold(['blacksite-pile'], 5).resourceYieldPercent).toEqual({});
  });
});

describe('Batch A11: the Blacksite whole and the CCS', () => {
  const fold = (id: string, level = 1) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );
  const levels = [1, 2, 3, 4, 5];
  const field = bareBattlefield();
  const side = { defending: false, outnumbered: 0 };

  it('pays the Blacksite whole +5% damage attacking a gate, and nothing anywhere else', () => {
    expect(UNIFIED_BONUSES.blacksite).toEqual({
      title: 'Taught to Take Walls',
      bonus: { kind: 'gate_assault', percent: 5 },
    });
    const whole = applyHoldBonus(noTerritoryEffects(), UNIFIED_BONUSES.blacksite!.bonus);
    expect(whole.gateAssaultPercent).toBe(5);
    // Paid by the settle at a gate alone: nothing on the sheet the fold hands everywhere else.
    expect(whole.unitOffensePercent).toBe(0);
    expect(describeHoldBonus(UNIFIED_BONUSES.blacksite!.bonus)).toBe(
      '+5% damage on every unit when attacking a gate',
    );
    // An attacking ally's column carries it as damage alone (`allyOffensePercent`).
    const razors = findUnit('razors')!;
    const bare = effectiveStats(razors, field, side, noTerritoryEffects());
    const carried = effectiveStats(razors, field, side, noTerritoryEffects(), [], {
      allyOffensePercent: 5,
    });
    expect(carried.offense / bare.offense).toBeCloseTo(1.05, 9);
    expect(carried.vitality).toBe(bare.vitality);
  });

  it('lifts the holder`s faction card 30 to 50% at the Command Uplink, and pays no spy points', () => {
    expect(levels.map((level) => fold('ccs-uplink', level).seatCardBoostPercent)).toEqual([
      30, 34, 38, 42, 50,
    ]);
    expect(fold('ccs-uplink', 5).intelYieldPercent).toBe(0);
  });

  it('puts +5 armour and +50 to 100 vitality on each unit per card at the Combine Armory', () => {
    expect(levels.map((level) => fold('ccs-armory', level).modificationArmorFlat)).toEqual([
      5, 5, 5, 5, 5,
    ]);
    expect(levels.map((level) => fold('ccs-armory', level).modificationVitalityFlat)).toEqual([
      50, 60, 70, 80, 100,
    ]);
    expect(fold('ccs-armory', 5).musterCostPercent).toBe(0);
    expect(fold('ccs-armory', 5).refitDiscountPercent).toBe(0);
    const razors = findUnit('razors')!;
    const sheet = (fittedCount: number) =>
      effectiveStats(razors, field, side, fold('ccs-armory', 5), [], { fittedCount });
    expect(sheet(2).armor - sheet(0).armor).toBe(10);
    expect(sheet(2).vitality - sheet(0).vitality).toBeCloseTo(200, 6);
  });

  it('pays the Household Barricade 10 to 20% at a gate, with no defence and no HOLDS THE LINE', () => {
    expect(levels.map((level) => fold('ccs-household', level).gateFightPercent)).toEqual([
      10, 12, 14, 16, 20,
    ]);
    expect(fold('ccs-household', 5).defensePercent).toBe(0);
    expect(fold('ccs-household', 5).unitMarks).toEqual({});
  });
});

describe('Batch A12: the Signal Sources, the Cyphon, the Ascension Clinic and the Unfinished Wing', () => {
  const fold = (id: string, level = 1) =>
    bonusesAt(findLocation(id)!, level).reduce(
      (into, bonus) => applyHoldBonus(into, bonus, { locationId: id }),
      noTerritoryEffects(),
    );
  const field = bareBattlefield();
  const side = { defending: false, outnumbered: 0 };

  it('makes one location in every Ashfall district a Signal Source, paying that and nothing else', () => {
    const sources = EVERY_LOCATION.filter(isSignalSource).map((location) => location.id);
    expect([...sources].sort()).toEqual([...SIGNAL_SOURCE_IDS].sort());
    const districts = CITY_DISTRICTS.filter((district) => district.kind === 'contested');
    for (const district of districts) {
      const held = district.locations.filter(isSignalSource);
      expect(
        held.map((location) => location.id),
        district.id,
      ).toHaveLength(1);
    }
    for (const id of SIGNAL_SOURCE_IDS) {
      for (const level of [1, 5]) {
        expect(
          bonusesAt(findLocation(id)!, level).map((bonus) => bonus.kind),
          id,
        ).toEqual(['signal_source']);
      }
      expect(fold(id, 5).signalSources).toBe(1);
    }
    const outpost = findLocation('steelbelt-outpost')!;
    expect(outpost.name).toBe('Scrap Outpost');
    expect(outpost.districtId).toBe('steelbelt');
  });

  it('opens the Cyphon off any Source, fifty a Source, and five evasion a Source', () => {
    const cyphon = findUnit('cyphon')!;
    expect(cyphon.tier).toBe('wonder');
    expect(cyphon.requires).toEqual([{ kind: 'location', locationIds: SIGNAL_SOURCE_IDS }]);
    expect(cyphon.capPerHold).toEqual({ locationIds: SIGNAL_SOURCE_IDS, each: 50 });
    expect(cyphon.stats).toMatchObject({
      speed: 60,
      armor: 20,
      range: 60,
      morale: 70,
      stealth: 40,
      penetration: 20,
      evasion: 25,
      intimidation: 5,
      damageType: 'explosive',
    });
    expect(cyphon.modifiers).toEqual(['open_field']);
    expect(cyphon.affinities).toEqual({ elevated: 1, wet: -1, foggy: -1 });
    const evasion = (sources: number) =>
      effectiveStats(cyphon, field, side, { ...noTerritoryEffects(), signalSources: sources })
        .evasion;
    expect(evasion(3) - evasion(0)).toBe(15);
    expect(signalRuleText(2)).toBe(
      'You may keep 100 Cyphons (50 for each of the 2 Signal Sources you hold), and each has +10 evasion (+5 per Source).',
    );
  });

  it('pays CROWD CONTROL five points for every whole hundred enemy slots', () => {
    const cyphon = findUnit('cyphon')!;
    const offense = (enemySlots: number) =>
      effectiveStats(cyphon, field, side, noTerritoryEffects(), [], { enemySlots }).offense;
    expect(offense(99)).toBe(offense(0));
    // Two whole hundreds, ten points, added to whatever else the sheet is paid.
    expect((offense(250) - offense(0)) / cyphon.stats.offense).toBeCloseTo(0.1, 9);
    // Nobody else reads it.
    const razors = findUnit('razors')!;
    expect(
      effectiveStats(razors, field, side, noTerritoryEffects(), [], { enemySlots: 500 }).offense,
    ).toBe(effectiveStats(razors, field, side, noTerritoryEffects()).offense);
  });

  it('pays the Juggernauts twice the Reliquary Lab at the Ascension Clinic, TAUNT and BLOWOUT at II', () => {
    expect(fold('ccs-ascension', 5).doorDoubleLevels).toEqual({ juggernauts: 5 });
    expect(fold('ccs-ascension', 5).unitVitalityPercent).toBe(0);
    const lab = doorPerksFor('juggernauts', 5);
    const clinic = doorPerksFor('juggernauts', 0, 5);
    expect([clinic.range, clinic.vitality, clinic.offense]).toEqual([
      lab.range * 2,
      lab.vitality * 2,
      lab.offense * 2,
    ]);
    expect([clinic.taunts, clinic.blowout, clinic.doubled]).toEqual([true, true, true]);
    const fielded = fieldedUnit(findUnit('juggernauts')!, {
      ...noTerritoryEffects(),
      doorDoubleLevels: { juggernauts: 5 },
    });
    expect([tagLevel(fielded, 'taunts'), tagLevel(fielded, 'blowout')]).toEqual([2, 2]);
    const fromTheLab = fieldedUnit(findUnit('juggernauts')!, {
      ...noTerritoryEffects(),
      doorLevels: { juggernauts: 5 },
    });
    expect([tagLevel(fromTheLab, 'taunts'), tagLevel(fromTheLab, 'blowout')]).toEqual([1, 1]);
    expect(findUnit('juggernauts')!.requires).toContainEqual({
      kind: 'door',
      unitId: 'juggernauts',
      orLocationIds: ['ccs-ascension'],
    });
  });

  it('houses 125 to 375 at the Unfinished Wing, and nothing else', () => {
    expect([1, 2, 3, 4, 5].map((level) => fold('ccs-scaffold', level).unitSlotBonus)).toEqual([
      125, 175, 225, 275, 375,
    ]);
    expect(fold('ccs-scaffold', 5).buildSpeedPercent).toBe(0);
    expect(fold('ccs-scaffold', 5).perHour).toEqual({});
  });

  it('gives a Signal Source no levels: no price, no notes, and an old row read at 1', () => {
    for (const id of SIGNAL_SOURCE_IDS) {
      const source = findLocation(id)!;
      expect(isUpgradable(source), id).toBe(false);
      expect(upgradeCost(source, 1), id).toBeNull();
      expect(upgradeNote(source, 1), id).toBeNull();
      expect(heldLevel(source, 4), id).toBe(1);
    }
    expect(heldLevel(findLocation('ccs-chapel')!, 4)).toBe(4);
    // A saved row at level 4 on a Source houses what a fresh one does.
    const beds = (level: number) =>
      territoryEffectsFor(
        'b1',
        [findLocation('steelbelt-outpost')!],
        new Map([
          [
            'steelbelt-outpost',
            LocationControlSchema.parse({
              locationId: 'steelbelt-outpost',
              holder: { kind: 'crew', baseId: 'b1' },
              level,
              garrison: {},
            }),
          ],
        ]),
      ).unitSlotBonus;
    expect(beds(4)).toBe(beds(1));
  });

  it('remembers the martyrs at the Martyrs` Ground, 0.5 to 1 infamy a slot, and nothing else', () => {
    expect([1, 2, 3, 4, 5].map((level) => fold('ccs-martyrs', level).martyrInfamyPerSlot)).toEqual([
      0.5, 0.6, 0.7, 0.8, 1,
    ]);
    expect(fold('ccs-martyrs', 5).infamyGainPercent).toBe(0);
    expect(fold('ccs-martyrs', 5).perHour).toEqual({});
  });

  it('pays the Chosen Chapel caps 300 to 550 and morale 5 to 10, and no intimidation', () => {
    expect([1, 2, 3, 4, 5].map((level) => fold('ccs-chapel', level).perHour)).toEqual(
      [300, 350, 400, 450, 550].map((caps) => ({ caps })),
    );
    expect([1, 2, 3, 4, 5].map((level) => fold('ccs-chapel', level).unitMoraleFlat)).toEqual([
      5, 6, 7, 8, 10,
    ]);
    expect(fold('ccs-chapel', 5).intimidationFlat).toBe(0);
  });

  it('musters Ironsides on an eight-minute clock', () => {
    expect(findUnit('ironsides')!.musterSeconds).toBe(480);
  });
});
