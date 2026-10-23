import {
  RESOURCE_KEYS,
  type FractionalResources,
  type PartialResources,
  type ResourceKey,
  type Resources,
} from '../resources.js';
import { districtEffects, localProductionPercent, withBonus } from './effects.js';
import { BUILDING_KINDS, levelCeilingFor, type BuildingKind } from './kinds.js';
import { LOCAL_EFFECTS, MODIFICATIONS, fitsIn } from './modifications.js';
import { buildingLevel, findBuilding, type Building } from './state.js';

/**
 * What the district makes, holds and houses (§A1).
 *
 * Production is **lazy**, exactly like payroll (§H7), missions (§E2) and research (§B9): there is
 * no scheduler and no tick. A district nobody has looked at for three days owes three days of
 * output the moment it is next read, computed from one stored timestamp. That is the whole reason
 * the rates below are per *hour* rather than per anything the server would have to wake up for.
 */

/**
 * Per level, per hour, before modifications and before damage.
 *
 * ## Three structures, and each one makes what it is (maintainer request, 2026-09-15)
 *
 * The Scrapyard used to make everything except food: scrap, planks, oil and good metal, all off
 * one building. That is a district with one economic decision in it, because the answer to every
 * shortage was the same structure. The output is split three ways now, and each line is something
 * the building already does on its own description:
 *
 * - **The Scrapyard** cracks wreckage into metal. Scrap by the ton and the occasional length of
 *   good metal, which is the thing the Garage's machines eat.
 * - **The Generator** is the fuel block. It burns oil and it is where oil is handled, so it is
 *   where the surplus comes off. It was already the structure whose whole personality is fuel.
 * - **The Greenhouse** grows. Food under the lamps, and timber, which is the half of the building
 *   bill the yard was implausibly producing out of scrap heaps.
 *
 * The rates are the ones that were already balanced, moved rather than invented: the totals a
 * district with all three running sees are exactly what a district with a Scrapyard and a
 * Greenhouse saw before. What changed is that it now takes three buildings to get there, so a crew
 * that neglects one feels the shortage in a specific material rather than in everything at once.
 *
 * The Greenhouse's supplies figure absorbed the Cistern (§A2). Treated water used to multiply it
 * by `3% x cistern level`, so a finished district was on `12 x 1.6`; folding that in at
 * `12 x 1.6 = 19.2` keeps a maxed Greenhouse exactly where it was and hands the early game the
 * difference, which is the right way round: the Cistern was a mid-game structure and losing it must
 * not make a level-1 district poorer than it was yesterday.
 */
const PRODUCTION_PER_LEVEL: Partial<Record<BuildingKind, PartialResources>> = {
  greenhouse: { supplies: 19.2, planks: 8 },
  generator: { oil: 6 },
  /*
   * The good metal stays here, and that is the one line worth defending.
   *
   * It came from the Garage (§B11), whose rule is that it **gives nothing**: its whole worth is
   * the machines built in it. Deleting the income rather than moving it would have taken 80% of
   * the high-quality metal out of the game (20 of 25 an hour at level 20) at the same moment the
   * Garage started charging up to 2,400 of it for a rotorcraft, so the one building that needs the
   * metal would have made it unobtainable. This is the structure whose job is already cracking
   * salvage into materials, so it is where it belongs.
   */
  scrapyard: { scrap: 10, highQualityMetal: 1.25 },
};

/**
 * Note what is missing: **caps**. The currency is not farmed. It comes off missions (§E) and
 * raids, and wages take it back out (§H7). A district that printed its own money would make the
 * whole §D8 alignment economy optional, so the Scrapyard sells salvage and the crew earns the rest.
 */
export const PRODUCING_BUILDINGS = BUILDING_KINDS.filter(
  (kind) => PRODUCTION_PER_LEVEL[kind] !== undefined,
);

/**
 * A card that raises output has to be fittable somewhere that has output.
 *
 * `production_percent` is the one modification effect that belongs to the structure rather than the
 * district ({@link LOCAL_EFFECTS}), so a card carrying it in a building this table does not name is
 * a percentage of zero. Two shipped that way: the Garage's Rotor Bay at +20 and its Fuel Cracking
 * Column at +16, 9,000 scrap and 432 high-quality metal between them, sold against a structure
 * whose whole stated rule is that it produces nothing. Nothing failed, because nothing was wrong:
 * the arithmetic multiplied an empty rate correctly.
 *
 * At load rather than under test, and here rather than beside the count guard in `modifications.ts`,
 * because this is the module that owns the table being checked. `modifications.ts` deliberately
 * imports nothing but `kinds.ts`, and reaching back into it from there would close a cycle through
 * `effects.ts` and evaluate `MODIFICATION_EFFECTS` before it exists.
 *
 * Every target, not merely one of them. A card the picker offers in a slot where it pays nothing is
 * the same trap one slot further down: the Load Balancer listed the Garage beside two structures
 * that do produce, so a player who fitted it there bought +8% of nothing and the catalogue looked
 * fine from every angle except that one.
 */
for (const spec of MODIFICATIONS) {
  if (!LOCAL_EFFECTS.includes(spec.effect)) continue;
  const dead = fitsIn(spec).filter((kind) => !PRODUCING_BUILDINGS.includes(kind));
  if (dead.length === 0) continue;
  throw new Error(
    `${spec.id} pays ${spec.effect} into ${dead.join(', ')}: nothing there produces anything`,
  );
}

/** One structure's hourly output from its level alone, before any percentage. */
function levelProduction(kind: BuildingKind, buildings: readonly Building[]): PartialResources {
  const rates = PRODUCTION_PER_LEVEL[kind];
  const level = buildingLevel(buildings, kind);
  if (!rates || level <= 0) return {};
  return Object.fromEntries(Object.entries(rates).map(([key, rate]) => [key, (rate ?? 0) * level]));
}

/**
 * The production percentage the district's structures put on one producing structure: its own
 * cards, and the Plumbing set wherever in the district one is complete (maintainer, 2026-10-01).
 *
 * The structure's share of the channel, and the figure the crew's own production and each
 * resource's yield are **added** to in {@link productionRates}.
 */
export function structureProductionPercent(
  kind: BuildingKind,
  buildings: readonly Building[],
): number {
  return (
    localProductionPercent(findBuilding(buildings, kind)) +
    districtEffects(buildings).production_percent
  );
}

/**
 * One structure's hourly output with the structures' own percentage on it (its cards and the
 * Plumbing set), and nothing of the crew's. What the plot dialog quotes for the structure.
 *
 * Nothing scales this district-wide any more. The Generator used to hold a grid up and everything
 * ran at a fraction of itself when it could not (§A1 as it was); the grid is gone (§A1 as it is),
 * so what a line makes is what its own level and the district's cards say.
 */
export function buildingProduction(
  kind: BuildingKind,
  buildings: readonly Building[],
): PartialResources {
  const percent = structureProductionPercent(kind, buildings);
  return Object.fromEntries(
    Object.entries(levelProduction(kind, buildings)).map(([key, rate]) => [
      key,
      withBonus(rate ?? 0, percent),
    ]),
  );
}

export interface DistrictProduction {
  /** Units per hour, modifications already folded in. */
  perHour: PartialResources;
}

export function districtProduction(buildings: readonly Building[]): DistrictProduction {
  const perHour: PartialResources = {};
  for (const kind of PRODUCING_BUILDINGS) {
    for (const [key, rate] of Object.entries(buildingProduction(kind, buildings))) {
      const resource = key as ResourceKey;
      perHour[resource] = (perHour[resource] ?? 0) + (rate ?? 0);
    }
  }
  return { perHour };
}

/** Base ceiling with no Apothecary standing: a district can always hold *something*. */
export const STORAGE_BASE = 800;
/** The Apothecary multiplies the ceiling by this per level: level 20 holds ~55x the bare floor. */
export const STORAGE_GROWTH = 1.22;

/**
 * Three shelves in the Apothecary, and caps on none of them.
 *
 * One ceiling for six resources said that a barrel of refined fuel takes the same room as a plank,
 * which is not what any of these things are. The store has a **bulk** shelf for what a district is
 * built out of, a shorter one for what it burns and eats, and a small locked one for the metal it
 * almost never sees. The shares hold at every Apothecary level, so upgrading widens all three in
 * proportion rather than changing which of them is the binding one: at a 30,000 bulk shelf that is
 * 20,000 of oil or supplies and 10,000 of high-quality metal.
 *
 * **Caps have no ceiling at all.** A currency that fills up is a currency that starts throwing away
 * what a player earned while they were not looking, and there is no version of that a player reads
 * as anything but a bug. They are absent from this table rather than set to a large number, so
 * every consumer has to decide what "no ceiling" means rather than inheriting a wall nobody chose.
 */
export const STORAGE_SHARES: Readonly<Partial<Record<ResourceKey, number>>> = {
  scrap: 1,
  planks: 1,
  oil: 2 / 3,
  supplies: 2 / 3,
  highQualityMetal: 1 / 3,
};

/**
 * The bulk shelf: what this district can hold of scrap or planks, and the figure the rest scale off.
 *
 * `crewStorageCapacityPercent` is the crew's §F2 storage bonus, and it is a parameter here rather than a private
 * multiply inside {@link accrueProduction} because that is exactly where it used to live. The clamp
 * knew about it and nothing else did: a crew on +12 banked 47,808 scrap while the stockpile panel,
 * the HUD bar and the supply run all quoted 42,686, so the bar read 112% full and `supplyAffordable`
 * refused to sell that crew a single unit of scrap at any price. A ceiling that two halves of the
 * game disagree about is a ceiling one of them is lying about, so there is one of them now and the
 * bonus is an argument to it.
 *
 * Floored at the structures' own figure: a penalty on the channel does not shrink a store somebody
 * has already filled, which would put a crew over a ceiling it never crossed.
 */
export function storageCapacity(
  buildings: readonly Building[],
  crewStorageCapacityPercent = 0,
): number {
  const level = buildingLevel(buildings, 'apothecary');
  const cards = districtEffects(buildings).storage_percent;
  // The cards and the crew on one sum (maintainer, 2026-10-01: "make them add"), where the crew's
  // used to multiply what the cards had already made of the shelf.
  const percent = Math.max(cards, cards + crewStorageCapacityPercent);
  return Math.round(withBonus(STORAGE_BASE * STORAGE_GROWTH ** level, percent));
}

/**
 * The most a district can ever hold of one resource on the Apothecary alone: its top level, no
 * storage cards, no storage bonus. `Infinity` for caps.
 *
 * A price that has to stay payable for every crew is sized under this, because bonuses are things
 * some crews have and some do not. The payroll expansion is the first such price.
 */
export function maxBaseStorageFor(key: ResourceKey): number {
  const share = STORAGE_SHARES[key];
  if (share === undefined) return Number.POSITIVE_INFINITY;
  return Math.round(
    Math.round(STORAGE_BASE * STORAGE_GROWTH ** levelCeilingFor('apothecary')) * share,
  );
}

/**
 * What this district can hold of one resource. `Infinity` for caps, which have no ceiling.
 *
 * `bulk` is passed in wherever a caller already has it, because the ceiling is read once per
 * resource inside a settle loop and recomputing the Apothecary six times is six walks of the
 * building list for one number.
 */
export function storageCapacityFor(
  buildings: readonly Building[],
  key: ResourceKey,
  bulk = storageCapacity(buildings),
  /**
   * More room on this resource's shelf alone (`storagePercentByResource`, the Glasshouse
   * Intake's supplies and planks, 2026-10-17), on top of the bulk shelf's share.
   */
  resourcePercent = 0,
): number {
  const share = STORAGE_SHARES[key];
  return share === undefined
    ? Number.POSITIVE_INFINITY
    : Math.round(bulk * share * (1 + Math.max(0, resourcePercent) / 100));
}

/**
 * Beds a district has before any Quarters go up: the founding crew sleep somewhere.
 *
 * This figure has absorbed two things. First the army pool the Gauntlet used to run separately
 * (see `building/unit-slots.ts`), which took it from 8 to 16. Then the Cistern (§A2), whose
 * treated water multiplied the whole ceiling by `1 + 3% x its level`: 16 x 1.6 = 25.6, rounded to
 * 26. Sizing either of those lower would have quietly shrunk every existing district on the day
 * the structure came down.
 */
export const HOUSING_BASE = 26;
/**
 * Beds the Quarters add **per level, per level**: level 3 adds 3 x this, not this.
 *
 * Triangular rather than flat, so the total is `k * L * (L + 1) / 2`. A flat rate big enough to
 * house a finished district would have to be five times what it is, and a level-1 Quarters would
 * then start the game with beds for an army the player cannot pay for. Growth reads right, too: a
 * tower houses more per storey than a hut does per storey.
 *
 * Sized against the board's target of **about 2000** for a district that is finished and holding
 * ground, and then raised from 5 to 8 when the Cistern was removed (§A2). The Cistern paid
 * `3% x its level` on top of everything the Quarters gave, so a finished district was on
 * `(16 + 1050) x 1.6 = 1705` beds from its structures; `26 + 8 x 20 x 21 / 2 = 1706` is the same
 * number with one structure instead of two. That is what "absorbs the Cistern's housing" has to
 * mean: the ceiling does not move on the day the tank comes down. `building.test.ts` pins it so
 * it cannot drift without somebody saying so.
 */
export const HOUSING_PER_QUARTERS_LEVEL = 8;

/**
 * The beds the structures give before any card's percentage: the founding beds and the Quarters.
 * What the Steward's passive is a share of, with the ground's flat slots (`unit-slots.ts`).
 */
export function baseUnitSlotBeds(buildings: readonly Building[]): number {
  const quarters = buildingLevel(buildings, 'quarters');
  return HOUSING_BASE + HOUSING_PER_QUARTERS_LEVEL * ((quarters * (quarters + 1)) / 2);
}

/** How many people this district can house: officers and soldiers alike (§A1, §G, §H8). */
export function unitSlotCapacity(buildings: readonly Building[]): number {
  const effects = districtEffects(buildings);
  const beds = baseUnitSlotBeds(buildings);
  // Floored at the founding crew's own beds, so a negative `housing_percent` cannot leave a crew
  // with nowhere to sleep the people it started with.
  return Math.max(HOUSING_BASE, Math.floor(withBonus(beds, effects.housing_percent)));
}

export interface CrewYield {
  /** §F2: the crew's production bonus, off its perks and the Lab. */
  productionPercent: number;
  /**
   * The Collection Plate (maintainer, 2026-10-07): this much more of a structure's output for
   * every modification fitted on it, on the same sum as its cards and the crew's rate.
   */
  modificationOutputPercent?: number | undefined;
  /** §F2: the crew's storage bonus, off its perks and the Lab. */
  storageCapacityPercent: number;
  /** One resource's shelf bigger still (`storagePercentByResource`, the Glasshouse Intake). */
  storagePercentByResource?: PartialResources | undefined;
  /**
   * §A4: one resource going further than it should, per resource.
   *
   * The Abandoned Nuclear Plant: enough power on tap that every barrel of oil you burn does more
   * work. Deliberately *per resource* and deliberately separate from `productionPercent`, which is
   * the whole line running faster: a location that makes oil go further should not also make supplies
   * appear, and folding the two together is how a specific bonus becomes a general one nobody
   * chose.
   */
  resourceYieldPercent?: PartialResources | undefined;
  /**
   * §A4: a raid's cut, in percent off what the **structures** make (`raid.ts`, maintainer ruling
   * 2026-09-29). The held ground's output is not the district's buildings and is not cut.
   *
   * Carried here rather than as a fraction of the settle's hours because hours scale everything
   * the window makes, the ground included, and the ruling names the buildings alone.
   */
  raidCutPercent?: number | undefined;
}

/**
 * Output made but not yet moved, per resource: a **signed** fraction of a unit, in `(-1, 1)`.
 *
 * The whole reason a stockpile can be integral without a player losing or gaining anything they did
 * not earn. A Scrapyard makes a quarter of a high-quality metal an hour at level one; a settle
 * covering ten minutes makes a fortieth of one. Rounding that to zero is the oldest bug in this
 * genre (a client polling fast earns nothing), and rounding it to one is a printing press.
 *
 * **Signed**, and that half is headroom rather than a case the game currently reaches. Nothing
 * emits a negative hourly rate today: the Generator's burn is a one-off purchase (§D5) rather than
 * a standing draw, and every §A4 location pays a positive figure, so every carry in a live save is
 * a part-unit of something being made. The sign is kept because a consumption channel is a small
 * change to make and an expensive one to get wrong: carrying the running total and flooring it, the
 * obvious spelling, takes a whole unit off the readout the instant anybody looks at a district that
 * is burning anything, and hands back a carry of `0.9875` to make the books balance. Correct to the
 * last decimal and wrong on screen. Carrying the **delta** instead means the stockpile only ever
 * moves when a whole unit has actually been made, or actually been spent.
 *
 * Stored on the base rather than derived because there is nothing to derive it from: it is the
 * residue of a settle that has already happened.
 */
export type ProductionCarry = FractionalResources;

export interface Accrual {
  resources: Resources;
  carry: ProductionCarry;
}

/**
 * What the district makes an hour once the crew and the ground are counted: the structures, what
 * the held ground adds (§A4), the crew's line speed (§F2) and each resource's own yield.
 *
 * The rate half of {@link accrueProduction}, and the figure the Production panel prints. That panel
 * used to read {@link districtProduction} alone, so an Engineering officer's +20% was missing from
 * it and a crew whose only income was held ground read "Nothing is being made yet" while the
 * stockpile climbed. One function, so the panel and the settle cannot disagree.
 */
export function productionRates(
  buildings: readonly Building[],
  crew: CrewYield,
  extraPerHour: PartialResources = {},
): PartialResources {
  const made: Record<string, number> = {};
  const add = (rates: PartialResources): void => {
    for (const [key, rate = 0] of Object.entries(rates)) made[key] = (made[key] ?? 0) + rate;
  };
  for (const kind of PRODUCING_BUILDINGS) add(structureProductionRates(kind, buildings, crew));
  // The held ground is not a structure: no card reaches it and no raid cuts it, the crew's rate does.
  add(
    Object.fromEntries(
      Object.entries(extraPerHour).map(([key, rate = 0]) => [
        key,
        boosted(rate, crewPercentFor(crew, key)),
      ]),
    ),
  );

  const rates: PartialResources = {};
  for (const key of RESOURCE_KEYS) {
    const rate = made[key];
    if (rate !== undefined && rate !== 0) rates[key] = rate;
  }
  return rates;
}

/**
 * One structure's share of {@link productionRates}, which is what its own window quotes.
 *
 * The window used to read {@link buildingProduction}, the structure and its cards alone, so a crew
 * with Engineering on the line read 6.0 supplies an hour on the Greenhouse and 7.2 on the
 * Production panel, and a raid's cut never showed there at all.
 */
export function structureProductionRates(
  kind: BuildingKind,
  buildings: readonly Building[],
  crew: CrewYield,
): PartialResources {
  // Only on what is made: a raid that slowed a burn would pay the victim for being robbed.
  const working = 1 - Math.max(0, crew.raidCutPercent ?? 0) / 100;
  /*
   * A structure's own percentage (its cards and the Plumbing set) joins the crew's on the same sum
   * (maintainer, 2026-10-01: "make them add"). It used to be applied first and the crew's on the
   * result, so a +28% card beside a +16% crew paid x1.485 rather than +44%.
   */
  const structure =
    structureProductionPercent(kind, buildings) +
    (crew.modificationOutputPercent ?? 0) *
      (findBuilding(buildings, kind)?.modifications.length ?? 0);
  const rates: PartialResources = {};
  for (const [key, rate = 0] of Object.entries(levelProduction(kind, buildings))) {
    if (rate === 0) continue;
    rates[key as ResourceKey] = boosted(
      rate > 0 ? rate * working : rate,
      structure + crewPercentFor(crew, key),
    );
  }
  return rates;
}

/**
 * The crew's general rate and this resource's own yield, **added**, like every other pair of
 * sources in the fold (maintainer, 2026-10-01): +16% production and +25% metal is +41% metal, not
 * the x1.45 the two came to when one multiplied the other.
 */
function crewPercentFor(crew: CrewYield, key: string): number {
  return crew.productionPercent + Math.max(0, crew.resourceYieldPercent?.[key as ResourceKey] ?? 0);
}

/**
 * A rate with a percentage on it, only on what is *made*: an engineer who is good at the job does
 * not make the Generator drink faster.
 */
function boosted(rate: number, percent: number): number {
  return rate > 0 ? rate * Math.max(0, 1 + percent / 100) : rate;
}

/**
 * How close to a whole unit a carry has to be to count as one.
 *
 * A window's hours are a division of milliseconds, so a rate that owes exactly 2,160 oil over three
 * days arrives across forty settles as 2,159.9999999999995, and `Math.trunc` put 2,159 on the
 * stockpile with a carry of 0.9999999999999 behind it. Nothing was lost, the unit landed on the next
 * read, but the readout was one short of the arithmetic at every exact boundary. A billionth of a
 * unit is far below anything a rate can make on purpose and far above the float residue.
 */
const CARRY_EPSILON = 1e-9;

function snapToWhole(amount: number): number {
  const nearest = Math.round(amount);
  return Math.abs(amount - nearest) < CARRY_EPSILON ? nearest : amount;
}

/**
 * `stock` after `hours` of production, in whole units, with the part-unit carried.
 *
 * Storage is a ceiling on production as on every other credit (`building/stores.ts`, maintainer
 * ruling 2026-09-28). What differs is the warning: mission pay, a trade and a refund are quoted or
 * asked about before they land, and a full district's lost output is visible on the stockpile
 * panel the whole time it is happening. A stockpile already standing above the ceiling (a save
 * from before the ruling, a store that lost a storage card) is never clamped down: the ceiling
 * here is `max(what is held, the ceiling)`.
 *
 * Nothing is rounded away and nothing moves early. The carry and this window's output are added
 * together and split by `Math.trunc`: whole units of *change* go to the stockpile and the part-unit
 * goes back into the carry. `trunc` rather than `floor` is what makes it symmetric: it rounds
 * towards zero, so neither a gain nor a burn moves the number until it is worth a whole unit, and
 * `stock + carry` is exactly what an unrounded accrual would have held either way.
 *
 * A clamp, the ceiling, or the floor at zero, is the one thing that discards a carry. It has to:
 * a warehouse that is full has not made half a unit it is owed, it has made nothing.
 */
export function accrueProduction(
  stock: Resources,
  buildings: readonly Building[],
  hours: number,
  crew: CrewYield = { productionPercent: 0, storageCapacityPercent: 0 },
  carry: ProductionCarry = {},
  /**
   * §A4: what the ground this crew holds makes, on top of what it built.
   *
   * Added to the structures' rate before anything is scaled, so a captured Gas Station goes
   * through the same carry, the same crew multipliers and the same ceiling as the Generator does.
   * Held separately from `buildings` because it is not a structure: nothing repairs it, nothing
   * upgrades it, and it changes hands when the fight does.
   *
   * Defaulted empty, and that default was a bug for as long as this function has existed. Every
   * `resource` bonus in `city/locations.ts` was folded into `TerritoryEffects.perHour`, merged by
   * `combineEffects`, and then read by nobody: a crew holding **every location in the city**,
   * worth 94 caps, 80 supplies, 72 oil, 62 planks, 32 scrap and 8 high-quality metal an hour,
   * banked nothing at all. Measured, not deduced: the probe settled ten hours and the stockpile
   * did not move. The whole §A4 map game paid zero.
   */
  extraPerHour: PartialResources = {},
): Accrual {
  if (hours <= 0) return { resources: stock, carry };
  const perHour = productionRates(buildings, crew, extraPerHour);
  // The bulk shelf once, with the crew's bonus on it. Each resource takes its own share of this
  // below, and caps take none of it: production has never made caps, but a ceiling that applied to
  // them would start throwing away raid pay the moment a settle ran long.
  const bulk = storageCapacity(buildings, crew.storageCapacityPercent);

  const resources: Record<string, number> = {};
  const rest: Record<string, number> = {};

  for (const key of RESOURCE_KEYS) {
    const produced = (perHour[key] ?? 0) * hours;
    const held = carry[key] ?? 0;
    if (produced === 0 && held === 0) {
      resources[key] = stock[key];
      continue;
    }

    const delta = snapToWhole(held + produced);
    const whole = Math.trunc(delta);
    const next = stock[key] + whole;

    // Already over the ceiling (raid loot, say) means production adds nothing, but nothing is
    // taken away either. Burning oil is the one thing allowed to draw a stock down.
    const cap = Math.max(
      stock[key],
      storageCapacityFor(buildings, key, bulk, crew.storagePercentByResource?.[key] ?? 0),
    );
    if (next >= cap) {
      resources[key] = cap;
      continue;
    }
    // Burned past empty. Strictly below zero, not at it: a store sitting at zero with a *gain*
    // part-made is the ordinary state of a new Scrapyard, and discarding its carry there was the
    // rounding bug in a hat: the quarter of a metal never added up to one and the yard produced
    // nothing for ever.
    if (next < 0) {
      resources[key] = 0;
      continue;
    }

    resources[key] = next;
    const remainder = delta - whole;
    if (remainder === 0) continue;
    // And nothing to burn is nothing owed: an empty store does not carry a debt it can never pay,
    // or a district left dark for a month would owe a month of fuel the moment it was refuelled.
    if (next === 0 && remainder < 0) continue;
    rest[key] = remainder;
  }

  return { resources: resources as Resources, carry: rest };
}
