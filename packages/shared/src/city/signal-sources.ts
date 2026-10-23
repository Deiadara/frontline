import type { Location } from './locations.js';

/**
 * Ashfall's Signal Sources (batch A12, maintainer 2026-10-23): the city's own trait, as the
 * Mausoleums are Arca's and the Stations are Terminus's. One per contested district, and each does
 * one thing, `signal_source`: holding any opens the Cyphon, and every one held lets a crew keep
 * fifty more of them and gives each of them five more evasion.
 *
 * Written out rather than read off the atlas, because the unit catalogue names them in its
 * requirements and its cap and loads before the atlas has finished building. A test holds the list
 * and the bonus to each other.
 */
export const SIGNAL_SOURCE_IDS: readonly string[] = [
  'neon-docks-cranegate',
  'steelbelt-outpost',
  'glasshouse-fields-berm',
  'annexes-scaffold',
  'chrome-row-cathode',
  'blacksite-watchtower',
  'undergrid-lair',
  'ccs-broadcast',
];

/** Cyphons a crew may keep for each Signal Source it holds (`UnitSpec.capPerHold`). */
export const SIGNAL_CAP_PER_SOURCE = 50;

/** Evasion each Cyphon gains for every Signal Source the crew holds. */
export const SIGNAL_EVASION_PER_SOURCE = 5;

/** What CROWD CONTROL pays: this much more damage for every hundred unit slots the enemy fields. */
export const CROWD_CONTROL_PERCENT_PER_100_SLOTS = 5;

/** The SIGNAL tag's sentence at the crew's own count: what the Cyphon card's hover prints. */
export function signalRuleText(sources: number): string {
  const held = Math.max(0, sources);
  return `You may keep ${held * SIGNAL_CAP_PER_SOURCE} Cyphons (${SIGNAL_CAP_PER_SOURCE} for each of the ${held} Signal Source${held === 1 ? '' : 's'} you hold), and each has +${held * SIGNAL_EVASION_PER_SOURCE} evasion (+${SIGNAL_EVASION_PER_SOURCE} per Source).`;
}

/** Whether a location is a Signal Source: its sheet and DISTRICTS.md say so. */
export function isSignalSource(location: Pick<Location, 'bonuses'>): boolean {
  return location.bonuses.some((bonus) => bonus.kind === 'signal_source');
}
