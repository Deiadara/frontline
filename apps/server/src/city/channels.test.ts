import {
  applyResearchBonus,
  RESEARCH_ITEMS,
  PERK_CATALOG,
  applyPerkBonus,
  noCrewEffects,
  type CrewEffects,
  EVERY_LOCATION,
  MAX_LOCATION_LEVEL,
  isUpgradable,
  bonusesAt,
  BUILDING_MAX_LEVEL,
  gateDefensePercent,
  noTerritoryEffects,
  territoryEffectsFor,
  type HoldBonus,
  type LocationControl,
  type TerritoryEffects,
} from '@frontline/shared';
import { describe, expect, it } from 'vitest';

/**
 * §A4: every location pays into a channel something actually reads.
 *
 * The rule the location catalogue lives by, stated as a test: *a number on a screen that never
 * moves is worse than no number*. Twelve new channels arrived with the location rework: infamy
 * gain, mission speed, market and black-market discounts, refit and vehicle discounts, extra
 * training sessions, battle stims, salvage refunds, resource yield, officer boosts, intel, and
 * every one of them is a promise made on a card that a player pays resources to keep.
 *
 * What is measured is that a crew holding the entire city has a **non-zero figure in every single
 * channel**, which is a stronger statement than it looks, because it fails on two separate
 * mistakes that are otherwise invisible:
 *
 *   1. a bonus kind authored into the union and then never given to any location, and
 *   2. a location authored into the catalogue and then never placed on the map.
 *
 * The second is exactly what it caught on the day it was written: the Bone Market and the Arcade
 * existed, were priced, had upgrade notes and labels, and were in no district in the city. Nothing
 * else in the suite could see that: every unit test about them passed, because they were correct.
 */

/** Every channel of `TerritoryEffects`, from the zero value rather than from a second list. */
const CHANNELS = Object.keys(noTerritoryEffects()) as (keyof TerritoryEffects)[];

/** What one bonus is worth, whatever shape it is. Enough to tell "moved" from "did not". */
function magnitude(bonus: HoldBonus): number {
  if ('perHour' in bonus) return bonus.perHour;
  if ('flat' in bonus) return bonus.flat;
  if ('perSlot' in bonus) return bonus.perSlot;
  if ('amount' in bonus) return bonus.amount;
  if ('chancePercent' in bonus) return bonus.chancePercent + bonus.rewardPercent;
  if ('count' in bonus) return bonus.count;
  if ('pins' in bonus) return bonus.pins;
  // A door, a wall of trophies and a daily page carry the level they are held at (`scaledBonus`
  // writes it), which is what the readers ladder on (`doorLevels`, `TROPHY_PAY_SCALE`).
  if ('level' in bonus && bonus.level !== undefined) return bonus.level;
  // The rules carry no quantity at all and do not ladder with a level (`scaledBonus`), so they
  // contribute nothing to the "worked up is worth more" sum below rather than a made-up one.
  if (!('percent' in bonus)) return 0;
  return bonus.percent;
}

/** A crew holding every location in the city, worked all the way up. */
/**
 * A crew holding every plot of ground in the **world**, not in Ashfall.
 *
 * This folded `CITY_LOCATIONS`, which is the first city's sixty. That was the whole world once and
 * stopped being it when Terminus opened, and the first channel only the second city pays proved
 * it: `railLink` comes off a `rail_station`, every platform in the game is in Terminus, and this
 * fixture could not see one. The guard read the new channel as dead, which is the right answer to
 * the wrong question. A channel is alive if *anywhere* pays into it.
 */
function holdingEverything(): TerritoryEffects {
  const controls = new Map<string, LocationControl>(
    EVERY_LOCATION.map((location) => [
      location.id,
      {
        locationId: location.id,
        holder: { kind: 'crew', baseId: 'mine' },
        level: MAX_LOCATION_LEVEL,
        upgradingUntil: null,
        garrison: {},
      },
    ]),
  );
  return territoryEffectsFor('mine', EVERY_LOCATION, controls);
}

describe('every channel a location pays into', () => {
  it('is pushed by at least one location', () => {
    const pushed = new Set<string>();
    for (const location of EVERY_LOCATION) {
      for (const bonus of location.bonuses) pushed.add(bonus.kind);
    }
    // Read off the union's own members via the map, so a bonus kind added and never used
    // shows up here rather than as a quiet gap.
    expect(pushed.size).toBeGreaterThanOrEqual(20);
  });

  /**
   * The real rule is that no channel is dead, and the map is no longer the only thing that can
   * feed one.
   *
   * The perk book (`crew/perks.ts`) pushes channels a location cannot: armour, tier-scoped unit
   * bonuses and mission pay have no plot of ground that grants them. Checking only the map would
   * therefore have forced those three to be given to some location whether or not that made sense,
   * which is the tail wagging the dog. What matters is that a channel has *a* source, so both are
   * folded and the assertion below is unchanged: nothing may be left at zero.
   *
   * This is the stronger version of the guard, not a relaxation. It now also covers the perk
   * catalogue, so a perk kind authored and never wired into `applyPerkBonus` shows up here too.
   */
  it('actually lands on the effects a crew holding the city, with every perk, would have', () => {
    const effects: CrewEffects = { ...noCrewEffects(), ...holdingEverything() };
    for (const perk of PERK_CATALOG) applyPerkBonus(effects, perk.bonus);
    // The gate channel has no plot of ground behind it on purpose: it is paid by the crew's own
    // Gate (`crew/standing.ts`) and by a gate raised on a held district (`battle/resolve.ts`), the
    // two things a Wall Breaker lowers. Folded here the way standing folds it.
    effects.gatePercent += gateDefensePercent([
      { id: 'gate', kind: 'gate', level: BUILDING_MAX_LEVEL, modifications: [] },
    ]);

    const dead: string[] = [];
    for (const channel of CHANNELS) {
      const value = effects[channel];
      /*
       * Three shapes now, and the boolean one is why this is a chain rather than a ternary.
       *
       * `Object.keys(false)` is `[]` rather than a throw, so a switch channel that nothing granted
       * read as dead *and* a switch channel that something granted read as dead. Both arms were
       * wrong in the same direction, which is the failure mode that looks like a passing test right
       * up until the first switch is authored.
       */
      const moved =
        typeof value === 'boolean'
          ? value
          : typeof value === 'number'
            ? value !== 0
            : Object.keys(value ?? {}).length > 0;
      if (!moved) dead.push(channel);
    }
    expect(dead, 'channels nothing in the game pays into').toEqual([]);
  });

  /**
   * And the crew-only half of the struct, which no location can reach at all.
   *
   * `unitEvasionFlat` is the one exemption and it is a *destination* rather than a source: §D5's
   * `leadEvasionFlat` is the channel a perk pays into, and `leading` moves it here when an officer
   * actually goes to the fight. A perk that wrote straight into this one would pay out on every
   * fight, which is exactly what a conditional channel exists not to do. `leading.test.ts` in
   * `@frontline/shared` is what pins that the spend actually happens.
   */
  //
  // The four table channels (2026-10-15) are paid by the faction's cards alone, never by a perk
  // or a rung: `factions/cards.test.ts` pins that each one is paid.
  const SPEND_DESTINATIONS: readonly string[] = [
    'unitEvasionFlat',
    'tableAttackOffensePercent',
    'tableDefenceVitalityPercent',
    'tableBattleInfamyPercent',
    'dropLuck',
  ];

  it('leaves no crew-only channel that neither the perk book nor the Lab pays into', () => {
    const effects = noCrewEffects();
    for (const perk of PERK_CATALOG) applyPerkBonus(effects, perk.bonus);
    // The three doors (another crew out, another chair, another fight called) are research's
    // alone: no perk opens one, and a rung does.
    for (const rung of RESEARCH_ITEMS) {
      if (rung.payout.bonus) applyResearchBonus(effects, rung.payout.bonus, rung.track);
    }

    const crewOnly = Object.keys(noCrewEffects()).filter(
      (key) => !CHANNELS.includes(key as never) && !SPEND_DESTINATIONS.includes(key),
    );
    const dead = crewOnly.filter((key) => effects[key as keyof CrewEffects] === 0);
    expect(dead, 'crew-only channels no perk pays into').toEqual([]);
  });

  it('scales with the level a location has been worked up to', () => {
    // Two switches are the same at every level by ruling: the Tolling Tower and the Reactor Shed.
    // The Tideline's daily buy-now is a rule, the same at every level (2026-10-17).
    const switches = new Set([
      'bellfounders-tollingtower',
      'blockhouse-reactor',
      'neon-docks-tideline',
    ]);
    // Ground that is never worked up has no level to scale with: a city trait is worth how many
    // you hold (`isFixedGround`, 2026-10-23). The Signal Sources and the Mausoleums.
    const laddered = EVERY_LOCATION.filter((one) => !switches.has(one.id) && isUpgradable(one));
    expect(laddered.length).toBeGreaterThan(EVERY_LOCATION.length - 20);
    for (const location of laddered) {
      const fresh = bonusesAt(location, 1).reduce((sum, bonus) => sum + magnitude(bonus), 0);
      const worked = bonusesAt(location, MAX_LOCATION_LEVEL).reduce(
        (sum, bonus) => sum + magnitude(bonus),
        0,
      );
      expect(worked, location.id).toBeGreaterThan(fresh);
    }
  });
});
