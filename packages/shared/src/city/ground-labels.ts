import { EVERY_LOCATION, findDistrict } from './atlas.js';
import {
  combineLeaderLabels,
  groundStateOf,
  tollingTowerNoise,
  type LocationControl,
} from './control.js';
import type { District } from './districts.js';
import { MAX_LABEL_TIER, envLabel, mergeLabels, type EnvLabel } from './labels.js';
import { LAMP_LABELS, lampsReach, type Location } from './locations.js';
import { weatherAt, weatherLabels } from './weather.js';

/*
 * The rule for every source that adds a label (maintainer, 2026-10-19): it never lowers one
 * already on the ground. The location keeps max(existing tier, added tier), which is what
 * `mergeLabels` does for every source folded through it, and what the lamps put out and the
 * Substation switched off do below. The lamps lit are the one source that takes a label away.
 */

/**
 * What a location's ground is like at an instant, every source folded in: the one place the game
 * works it out (maintainer, 2026-10-09).
 *
 * The fight (`battlefieldOf` on the server), the location sheet's chips and the "Fights as" row
 * all read this, so a screen cannot promise ground the fight will not be had on. Four sources, in
 * the order they land:
 *
 *   1. the location's own labels (`Location.labels`),
 *   2. the day's sky (`weatherLabels`),
 *   3. what a district lays over itself: the Tolling Tower's Noisy and the Blood Priest's Eerie,
 *   4. Lampman's Row, last, because it is the one source that can take a label away.
 */
export function locationGroundLabels(
  location: Location,
  at: Date,
  controls: ReadonlyMap<string, LocationControl>,
): EnvLabel[] {
  const district = findDistrict(location.districtId);
  const sky = weatherLabels(weatherAt(at));
  const laid = mergeLabels(
    location.labels,
    sky,
    district ? districtGroundLabels(district, controls) : [],
    powerCutLabels(
      location,
      controls,
      sky.some((label) => label.id === 'cold'),
    ),
  );
  return lampsOver(location, controls).reduce(withLamps, laid);
}

/** Every Undergrid Substation on the map, found once. Only one exists today. */
const GENERATORS: readonly Location[] = EVERY_LOCATION.filter((location) =>
  location.bonuses.some((bonus) => bonus.kind === 'power_switch'),
);

/**
 * Whether a Substation is switched on. It keeps its state in the switch fields the lamps use
 * (`switchedOn`): thrown means the power is off. A capture clears the switch, so a crew takes the
 * generator running (maintainer, 2026-10-19: "default when taken: ON").
 */
export function powerOn(control: LocationControl): boolean {
  return !groundStateOf(control).switchedOn;
}

/**
 * What a switched-off Substation lays on a location: Dark at the level's tier, and Cold too on a
 * cold day, over the district at levels 1 to 4 and the whole city at IV at level 5. Nothing while
 * the power is on or while no crew holds the Substation: the looters sitting on it throw nothing.
 */
export function powerCutLabels(
  location: Location,
  controls: ReadonlyMap<string, LocationControl>,
  coldDay: boolean,
): EnvLabel[] {
  const cityId = findDistrict(location.districtId)?.cityId;
  return GENERATORS.flatMap((generator) => {
    const control = controls.get(generator.id);
    if (control === undefined || control.holder.kind !== 'crew' || powerOn(control)) return [];
    const reach = lampsReach(control.level);
    const reaches = reach.wholeCity
      ? findDistrict(generator.districtId)?.cityId === cityId
      : generator.districtId === location.districtId;
    if (!reaches) return [];
    return [envLabel('dark', reach.tiers), ...(coldDay ? [envLabel('cold', reach.tiers)] : [])];
  });
}

/**
 * Every label a district lays over all of its own ground: the Tolling Tower's Noisy while its
 * switch is on, and the Blood Priest's Eerie while he is alive in the Cloisters.
 */
export function districtGroundLabels(
  district: District,
  controls: ReadonlyMap<string, LocationControl>,
): EnvLabel[] {
  return [...tollingTowerNoise(district, controls), ...combineLeaderLabels(district, controls)];
}

/** One Lampman's Row's hold on one location: lit or out, and by how many tiers. */
export interface LampsOver {
  lit: boolean;
  tiers: number;
}

/** Every Lampman's Row on the map, found once. Only one exists today. */
const LAMP_POSTS: readonly Location[] = EVERY_LOCATION.filter((location) =>
  location.bonuses.some((bonus) => bonus.kind === 'lamps_switch'),
);

/**
 * Whether the lamps are lit on this row. Lampman's Row keeps its state in the switch fields the
 * Tolling Tower uses (`switchedOn`): thrown means the lamps are out. A row nobody has thrown reads
 * lit, which is the state a crew takes it in, because a capture clears the switch
 * (`clearedGroundState`) and the lamps a crew walks in under are the ones the last keeper left on.
 */
export function lampsLit(control: LocationControl): boolean {
  return !groundStateOf(control).switchedOn;
}

/**
 * The lamps that reach a location, each with its tiers.
 *
 * Only while a crew holds the row: the lamps are the holder's switch, and the looters or the
 * Combine sitting on it throw nothing, so the city's ground is what the catalogue says until
 * somebody takes the row. Levels 1 to 4 reach the row's own district; level 5 reaches the city.
 */
export function lampsOver(
  location: Location,
  controls: ReadonlyMap<string, LocationControl>,
): LampsOver[] {
  const cityId = findDistrict(location.districtId)?.cityId;
  return LAMP_POSTS.flatMap((post) => {
    const control = controls.get(post.id);
    if (control === undefined || control.holder.kind !== 'crew') return [];
    const reach = lampsReach(control.level);
    const reaches = reach.wholeCity
      ? findDistrict(post.districtId)?.cityId === cityId
      : post.districtId === location.districtId;
    return reaches ? [{ lit: lampsLit(control), tiers: reach.tiers }] : [];
  });
}

/**
 * The labels with one row's lamps applied. Lit, Dark and Foggy fall `tiers` and a label brought
 * to nothing is gone. Out, every location is at least Dark and Foggy at `tiers`: a label already
 * stronger keeps its tier (maintainer, 2026-10-19; until then the lamps out raised it by `tiers`).
 */
export function withLamps(labels: readonly EnvLabel[], lamps: LampsOver): EnvLabel[] {
  if (!lamps.lit) {
    return mergeLabels(
      labels,
      LAMP_LABELS.map((id) => envLabel(id, lamps.tiers)),
    );
  }
  return labels.flatMap((label) => {
    if (!LAMP_LABELS.includes(label.id)) return [label];
    const tier = label.tier - lamps.tiers;
    return tier <= 0 ? [] : [envLabel(label.id, Math.min(MAX_LABEL_TIER, tier))];
  });
}
