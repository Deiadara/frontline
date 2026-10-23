/**
 * The one lock on every choice a held location asks its holder to make (maintainer, 2026-10-18):
 * the Reactor Shed's RADIOACTIVE unit, the Shift Canteen's Rabble, the Berm's GUARD unit, the
 * Statue of the Revolutionary's tier and the Pamphlet Wall's paid swap. Twelve hours from the
 * choice before it may change again. A leaf, so `locations.ts` and `arca.ts` both read it without
 * importing each other.
 */
export const LOCATION_CHOICE_LOCK_MS = 12 * 3_600_000;
