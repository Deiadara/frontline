import {
  findLocation,
  weatherLabels,
  type EnvLabel,
  type EnvLabelId,
  type Location,
  type WeatherKind,
} from '@frontline/shared';
import type { LabelWhen } from '../../components/ui/LabelChip';

/**
 * Which of a place's characteristics are only true today (GDD §A4).
 *
 * Two things put characteristics on a location and they compose (`city/labels.ts`): the location
 * itself, authored in the atlas, and the day's sky. A smuggler's tunnel is Crammed and Dark
 * whatever is happening outside; the same tunnel is Wet because it rained this morning, and it will
 * not be tomorrow. Both draw as the identical chip, so a player planning tomorrow's push reads a
 * temporary problem as a permanent one and brings the wrong people.
 *
 * There is no *hour* in this: darkness used to be read off the clock and is not any more,
 * because a floodlit yard at ten at night is not dark and a sewer at noon is. It is the
 * location's own `Dark` label now and nothing else (the Unlit keyword went on 2026-10-22). The
 * sky is one roll for the whole city and it holds all day (`city/weather.ts`), so "when" here
 * means which day, and nothing says "after dark".
 */

/** What each sky reads as on a chip. `normal` puts no characteristics on anything. */
const SKY_PHRASE: Readonly<Record<WeatherKind, string>> = {
  normal: '',
  sunny: 'While the sun is on it',
  cold: 'While the cold snap lasts',
  foggy: 'While the fog sits',
  rainy: 'In the rain',
  stormy: 'In the storm',
  snowy: 'In the snow',
};

/**
 * A `LabelWhen` for one place under one sky.
 *
 * `ground` is the location, or null for ground no location describes: a home district under raid,
 * a gate. Ground like that has no characteristics of its own, so everything on it came out of the
 * sky.
 */
export function whenItHolds(ground: Pick<Location, 'labels'> | null, weather: string): LabelWhen {
  const sky = weather as WeatherKind;
  const phrase = SKY_PHRASE[sky] ?? '';
  if (phrase === '') return () => undefined;

  const fromSky = new Set<EnvLabelId>(weatherLabels(sky).map((label) => label.id));
  const ownGround = new Set<EnvLabelId>((ground?.labels ?? []).map((label) => label.id));

  // Only the ones the ground would not carry on its own. A tunnel that is Wet in the dry is Wet
  // for good, and telling a player it lifts with the rain would be the opposite of the truth.
  return (label: EnvLabel) =>
    fromSky.has(label.id) && !ownGround.has(label.id)
      ? `${phrase}. Today's sky, not this ground.`
      : undefined;
}

/**
 * The location a fight is over, or null when it is a gate, a building or a home district.
 *
 * `findLocation` and not a walk of `CITY_DISTRICTS`, which is Ashfall's twelve rather than the
 * world's (`atlas.ts`). A fight over ground in the second city answered null, and null is how this
 * module says "no location describes this ground": every characteristic the weather also puts on
 * a place was then noted as the sky's, so a Terminus sewer that is Wet in the dry was advertised
 * as Wet until the rain stops. That is the misreading `whenItHolds` exists to prevent.
 */
export function locationOf(locationId: string | undefined): Location | null {
  if (locationId === undefined) return null;
  return findLocation(locationId) ?? null;
}
