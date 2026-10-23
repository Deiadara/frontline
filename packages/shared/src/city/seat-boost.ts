import { EVERY_LOCATION } from './atlas.js';
import { isHeldBy, territoryEffectsFor, type LocationControl } from './control.js';
import type { Location } from './locations.js';

/**
 * The Command Uplink's lift on a faction card (batch A11, maintainer 2026-10-23): the card a
 * crew's Overseer holds at the table pays `percent` more, to everybody the card pays.
 *
 * Folded off the ground that pays `seat_card_boost` alone, rather than the crew's whole standing,
 * because the table deal runs inside the standing fold of every member: reading a holder's whole
 * standing from there would fold the table again for each seat.
 */
export interface SeatCardBoost {
  percent: number;
  /** The ground paying it, by name, for the card's "boosted by" line. */
  source: string;
}

// Read on first use rather than at import, so the order the city modules load in cannot leave it
// built from an atlas that is not there yet.
let boostingGround: readonly Location[] | undefined;
const BOOSTING_GROUND = (): readonly Location[] =>
  (boostingGround ??= EVERY_LOCATION.filter((location) =>
    location.bonuses.some((bonus) => bonus.kind === 'seat_card_boost'),
  ));

/** What this crew's ground lifts its Overseer's card by, or null when it holds none of it. */
export function seatCardBoostFor(
  baseId: string,
  controls: ReadonlyMap<string, LocationControl>,
): SeatCardBoost | null {
  const percent = territoryEffectsFor(baseId, BOOSTING_GROUND(), controls).seatCardBoostPercent;
  if (percent <= 0) return null;
  const held = BOOSTING_GROUND().filter((location) => {
    const control = controls.get(location.id);
    return control !== undefined && isHeldBy(control, baseId);
  });
  return { percent, source: held.map((location) => location.name).join(' and ') };
}
