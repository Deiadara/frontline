import {
  doorLabelLevels,
  doorLevelOf,
  doorsOn,
  findLocation,
  findUnit,
  fittedOn,
  statFlatReasons,
  EVERY_LOCATION,
  PLAYER_UNITS,
  unitRules,
  ruleAtLevel,
  tagLevel,
  adHocArmyLabel,
  fieldedUnit,
  markedUnit,
  addToArmy,
  describeRequirement,
  isHeldBy,
  isUnitUnlocked,
  missingRequirements,
  type Army,
  type Base,
  type BonusLine,
  type CrewEffects,
  type EnvLabelId,
  type UnitOption,
  type UnitsResponse,
  upgradedStats,
  type FittedSlot,
  type UnitModificationSpec,
  fittedFor,
  findUnitModification,
  modificationsForUnit,
  homeMusterSource,
  slotsFor,
  type TerritoryEffects,
  signalRuleText,
  type UnitSpec,
  groundAffinityRows,
  modifierRow,
} from '@frontline/shared';
import type { Repositories } from '../db/repos/index.js';
import { benchFigure, homeOnTopOf, homeSuppliesLines, musterBreakdownFor } from './breakdown.js';
import { heldCapRoom, musterRatesFor, ratesForUnit, unlockContextFor } from './muster.js';
import { mergeArmies, removeForce } from '../battle/forces.js';
import { moveDestinationsFor, postedUnits } from '../moves/moves.js';
import { standingEffectsFor } from '../crew/standing.js';
import { districtUnitSlots, unitsAbroad } from '../district/unit-slots.js';

/**
 * The unit roster (GDD §A5).
 *
 * The whole catalogue every read, locked entries included. A player deciding what to build next
 * needs to see that the Colossus wants a Garage at 16 *and* a war machine graveyard: a list that
 * hid everything unavailable would hide exactly the thing that makes the campaign legible.
 */

/** The same, per location, with the crew's postings on allies' ground beside its own garrisons. */
function standingAtFor(repos: Repositories, base: Base): Record<string, Army> {
  const controls = repos.city.controls();
  const out: Record<string, Army> = {};
  for (const location of EVERY_LOCATION) {
    const control = controls.get(location.id);
    if (control && isHeldBy(control, base.id) && Object.keys(control.garrison).length > 0) {
      out[location.id] = control.garrison;
    }
  }
  for (const posted of repos.alliedGarrisons.forBase(base.id)) out[posted.locationId] = posted.army;
  return out;
}

/**
 * Units this crew has standing on captured locations, summed across the world.
 *
 * Across the world rather than across Ashfall (2026-09-24). `postedUnits` walks a table and so
 * always counted a posting wherever it was, while this walked one city's catalogue: a crew with
 * units garrisoned on its own Terminus ground drew no unit slots for them and paid no payroll on
 * them, and the census screen said they were nowhere.
 */
export function garrisonedUnits(repos: Repositories, base: Base): Army {
  const controls = repos.city.controls();
  let total: Army = {};
  for (const location of EVERY_LOCATION) {
    const control = controls.get(location.id);
    if (!control || !isHeldBy(control, base.id)) continue;
    for (const [unitId, count] of Object.entries(control.garrison)) {
      total = addToArmy(total, unitId, count);
    }
  }
  return total;
}

/**
 * What stops each ground label biting this crew's unit, by name (maintainer, 2026-10-15).
 *
 * The three sources the engine reads (`battle/effects.ts`), named the way a hover says them: a held
 * place that makes the crew immune (the Frontier Chapel's Eerie), a Tolling Tower whose switch is
 * on (Noisy, while the bells ring), and the unit's own door from the level that cancels the label.
 */
function labelCancellations(
  repos: Repositories,
  unit: UnitSpec,
  effects: CrewEffects,
): Partial<Record<EnvLabelId, string>> {
  const cancelled: Partial<Record<EnvLabelId, string>> = {};
  const controls = repos.city.controls();
  const tower = effects.noiseSwitches.find(
    (locationId) => controls.get(locationId)?.switchedOn === true,
  );
  for (const label of effects.ignoredLabels) {
    const immunity = effects.labelImmunitySources[label];
    if (immunity !== undefined) cancelled[label] = immunity;
    else if (label === 'noisy' && tower !== undefined) {
      cancelled[label] =
        `${findLocation(tower)?.name ?? 'your Tolling Tower'}, while the bells ring`;
    }
  }
  const level = doorLevelOf(effects.doorLevels, unit.id);
  const door = EVERY_LOCATION.find((location) => doorsOn(location.bonuses).includes(unit.id));
  for (const [label, from] of Object.entries(doorLabelLevels(unit.id)) as [EnvLabelId, number][]) {
    if (level >= from && cancelled[label] === undefined) {
      cancelled[label] = `${door?.name ?? 'their door'} at level ${from}`;
    }
  }
  return cancelled;
}

/**
 * The marks this crew's sheet actually carries: the granted ones in (`fieldedUnit`), and AD HOC
 * ARMY named at the level the crew's Crate Ring stands at.
 */
/**
 * The doubling ground's ladder for this unit (the Ascension Clinic for the Juggernauts, batch A12):
 * where it is, the level the crew holds it at, and the steps it pays. Nothing for a unit with none.
 */
function doubledDoorOf(unit: UnitSpec, effects: TerritoryEffects): Pick<UnitOption, 'doubledDoor'> {
  const ground = EVERY_LOCATION.find((location) =>
    location.bonuses.some((bonus) => bonus.kind === 'unit_door_double' && bonus.unitId === unit.id),
  );
  if (!ground || !unit.doubledDoorSteps) return {};
  return {
    doubledDoor: {
      name: ground.name,
      level: effects.doorDoubleLevels[unit.id] ?? null,
      steps: [...unit.doubledDoorSteps],
    },
  };
}

function rulesThisCrewCarries(unit: UnitSpec, effects: TerritoryEffects): UnitOption['rules'] {
  const fielded = fieldedUnit(unit, effects);
  return unitRules(fielded).map((rule) =>
    // AD HOC ARMY reads the crew's Crate Ring: its name at level 5, and the robot the card draws.
    rule.id === 'ad_hoc_army'
      ? {
          ...rule,
          label: adHocArmyLabel(effects.adHocArmyLevel),
          level: effects.adHocArmyLevel,
        }
      : // SIGNAL reads the crew's own count: the cap and the evasion it stands at (batch A12).
        rule.id === 'signal'
        ? {
            ...rule,
            description: signalRuleText(effects.signalSources),
            level: effects.signalSources,
          }
        : // A tag two held places grant reads II, with the doubled sentence (`units/tag-levels.ts`).
          tagLevel(fielded, rule.id) === 2
          ? { ...rule, ...ruleAtLevel(rule.id, 2), level: 2 }
          : rule,
  );
}

/** One bracket, as the card draws it: what is in it, or the fact that nothing is. */
function describeSlot(upgradeId: string | null): FittedSlot {
  const spec = upgradeId === null ? undefined : findUnitModification(upgradeId);
  if (!spec) return { upgradeId: null, name: '', rarity: null, effect: {} };
  return {
    upgradeId: spec.id,
    name: spec.name,
    rarity: spec.rarity,
    effect: spec.effect as Record<string, number>,
  };
}

type HomeLines = Record<'cost' | 'speed', { percent: number; lines: BonusLine[] }>;

/**
 * A unit's own Bonuses lines: its ground on the cost cut and the clock, and, when that ground
 * moves its cost cut, what the move does to the supplies line beside it (`homeSuppliesLines`).
 */
function homeBonusLines(
  home: HomeLines,
  crewCost: number,
  supplies: number,
): NonNullable<UnitOption['homeBonus']> {
  const onSupplies = homeSuppliesLines(crewCost, home.cost.percent, supplies);
  return {
    cost: home.cost.lines,
    speed: home.speed.lines,
    ...(onSupplies.length === 0 ? {} : { supplies: onSupplies }),
  };
}

export function projectUnits(repos: Repositories, base: Base, now: Date): UnitsResponse {
  const context = unlockContextFor(repos, base);
  // The crew's own fold, for the marks its ground and its people have granted (`unit_mark`).
  const effects = standingEffectsFor(repos, base, now);
  // The instant the roster is being drawn at, so a disrupted crew's price and its breakdown
  // agree about whether the raid is still biting.
  const rates = musterRatesFor(repos, base, now);
  /*
   * Held ground: the crew's own garrisons and its postings on a faction ally's (2026-09-22).
   *
   * A posting is standing on ground, so it is reported as held, and it is taken back out of
   * `abroad`: `unitsAbroad` counts it because the *slot* draw has to count it exactly once, and
   * the census reads these two fields as separate places. Left in both, every posted unit was
   * drawn twice on the one screen whose whole job is counting.
   */
  const posted = postedUnits(repos, base);
  const held = garrisonedUnits(repos, base);
  const garrisoned = mergeArmies(held, posted);
  const abroad = removeForce(unitsAbroad(repos, base), posted);
  const slots = districtUnitSlots(repos, base, held);
  // The crew-wide cost cut as the bench charges it, which is what its chip prints and what a
  // unit's own ground is added to. The speed ships raw: `musterSecondsFor` tapers the crew's figure
  // and the ground's together, so the two halves have to reach it as sums (`benchFigure`).
  const crewCost = benchFigure('cost', rates.costPercent);
  const crewSpeed = rates.speedPercent;

  // The player's roster: the Combine's sheets are met, never offered (`UnitSpec.faction`).
  const units: UnitOption[] = PLAYER_UNITS.map((unit) => {
    // §A4: what the ground that musters this one takes off it, on top of the crew-wide figures.
    const source = homeMusterSource(unit, rates.locationLevels);
    const home =
      source === null
        ? null
        : {
            cost: homeOnTopOf('cost', crewCost, {
              source: findLocation(source.locationId)?.name ?? source.locationId,
              note: `Level ${source.level}, its own ground`,
              percent: source.costPercent,
            }),
            speed: homeOnTopOf('speed', crewSpeed, {
              source: findLocation(source.locationId)?.name ?? source.locationId,
              note: `Level ${source.level}, its own ground`,
              percent: source.speedPercent,
            }),
          };
    // The ground's ceiling on this one, when it has one (`UnitSpec.capPerHold`).
    const room = heldCapRoom(repos, base, unit);
    return {
      id: unit.id,
      name: unit.name,
      tier: unit.tier,
      blurb: unit.blurb,
      musteredAt: unit.musteredAt,
      unique: unit.unique,
      // The cards in this unit's brackets, folded in at read time.
      //
      // Not written into the roster when a card is built: folding here is what makes a card reach
      // the units mustered last week as well as the ones mustered tomorrow, which is what "the yard
      // refits everybody" has to mean for a player not to find it maddening.
      stats: upgradedStats(unit.stats, fittedFor(base.unitLoadouts, unit.id)),
      // Off the sheet this crew fields, so a modifier its ground hands over is on the card too
      // (the Psychic Ward's Terror, `unit_modifier`, 2026-10-13).
      // A modifier two held places hand over is listed twice on the sheet and drawn once, as II.
      // One row per modifier through the shared `modifierRow`, so the card names and colours a tag
      // the way the catalogue card does: `II` when two sources hand it over, gold for the sheet's
      // signature first, blue for a ground tag (2026-10-19).
      modifiers: [...new Set(markedUnit(unit, effects).modifiers)].map((id) =>
        modifierRow(id, {
          doubled: markedUnit(unit, effects).modifiers.filter((one) => one === id).length > 1,
          golden: markedUnit(unit, effects).goldenModifiers?.includes(id) === true,
        }),
      ),
      /*
       * The marks this crew's sheet actually carries, granted ones included (`unit_mark`), and
       * the rules its door pays at the level held (`doorUnit`).
       *
       * Read through `fieldedUnit`, which is the same helper the engine builds a stack with, so the
       * card and the fight cannot disagree about whether these Ironsides hold the line. A card that
       * printed only the catalogue's marks would be showing a rule the engine is not using and
       * hiding one it is, which is worse than showing neither.
       */
      rules: rulesThisCrewCarries(unit, effects),
      affinities: groundAffinityRows(unit, labelCancellations(repos, unit, effects)),
      cost: unit.cost,
      musterSeconds: unit.musterSeconds,
      unitSlots: unit.unitSlots,
      // ...and the Hiring Hall's cut on its tier, which the route charges through `ratesForUnit`
      // and the page quoted without until 2026-10-11, so Max offered rabble at the wrong price.
      homeCostReduction: (home?.cost.percent ?? 0) + (rates.costPercentByTier[unit.tier] ?? 0),
      ...((rates.suppliesFreeByTier?.[unit.tier] ?? 0) > 0 ? { suppliesFree: true } : {}),
      ...(ratesForUnit(rates, unit).suppliesCutPercent
        ? { suppliesCutPercent: ratesForUnit(rates, unit).suppliesCutPercent }
        : {}),
      // ...and Telemetry Hill's on its tier's clock, the same way (2026-10-09).
      homeSpeedBonus: (home?.speed.percent ?? 0) + (rates.speedPercentByTier[unit.tier] ?? 0),
      /*
       * The same two figures as named lines, for this unit's own Bonuses page.
       *
       * Spread rather than assigned, because `exactOptionalPropertyTypes` and because absent is
       * the ordinary case: a crew holding none of a unit's home ground, or holding it at level one,
       * has nothing to print and should not get an empty pair of lists to render.
       */
      ...(home === null
        ? {}
        : { homeBonus: homeBonusLines(home, crewCost, rates.suppliesPercent) }),
      // The held ground's flat points on this sheet, each naming its plot (2026-10-13).
      groundStats: statFlatReasons(unit, effects.unitStatFlats),
      unlocked: isUnitUnlocked(unit, context),
      ...(room === null ? {} : { room }),
      missing: missingRequirements(unit, context).map(describeRequirement),
      // A unit raised on an authored door: the best door level held, and the ladder it climbs.
      doorLevel: effects.doorLevels[unit.id] ?? null,
      doorSteps: [...(unit.doorSteps ?? [])],
      ...doubledDoorOf(unit, effects),
      owned: base.army[unit.id] ?? 0,
      slots: slotsFor(base.unitLoadouts, unit.id).map(describeSlot),
      // Off the same rule `slotRefusal` reads, so a greyed card and a `does_not_fit` agree.
      eligible: modificationsForUnit(unit.id).map((spec) => spec.id),
    };
  });

  return {
    serverNow: now.toISOString(),
    units,
    // The labels the crew's units shrug off: Noisy while a held Tolling Tower is on (2026-10-07).
    antiCombineLevels: effects.antiCombineLevels,
    reactorHeld: effects.reactorSheds.length > 0,
    army: base.army,
    gateArmy: base.gateArmy ?? {},
    moveDestinations: moveDestinationsFor(repos, base),
    standingAt: standingAtFor(repos, base),
    fleet: base.fleet,
    garrisoned,
    abroad,
    /*
     * The slice of `abroad` that is planted rather than committed.
     *
     * Read off the cells rather than subtracted from anything: the two are built from the same
     * repo call one line apart, and a subtraction would go wrong the first time a crew had the
     * same sheet both planted and at a fight.
     */
    sleeping: repos.sleepers
      .forBase(base.id)
      .reduce<Army>((total, cell) => mergeArmies(total, cell.army), {}),
    /*
     * The two figures behind the roster's unit-slot chip, and behind **Max**.
     *
     * `used` is the whole draw, not the army alone: the garrisons, the bench, the officers and the
     * yard are all somebody this crew houses. Leaving any of them out is a real defect rather than
     * a rounding one, because `unitSlotsCap - unitSlotsUsed` is exactly what Max offers and the muster
     * route subtracts the same figure before it decides: a difference is Max proposing a batch the
     * route then refuses. Sending it as `slots.total` against `slots.capacity` keeps the
     * two subtracting to `districtUnitSlots`'s own `spare` by construction rather than by
     * coincidence.
     */
    unitSlotsUsed: slots.total,
    unitSlotsCap: slots.capacity,
    queue: base.musterQueue,
    resources: base.resources,
    // §B5/§B6: the same three figures the route charges and clocks with, so the page's quoted
    // price and its **Max** button cannot offer a batch the route then refuses. The cost cut is
    // stopped at the floor price here; the supplies cut and the speed ship as sums, which
    // `musterCost` and `musterSecondsFor` taper, and the chips print the tapered figure.
    musterCostReduction: crewCost,
    musterSuppliesReduction: rates.suppliesPercent,
    musterVeteranReduction: rates.veteranPercent,
    built: base.fittedUpgrades
      .map((id) => findUnitModification(id))
      .filter((spec): spec is UnitModificationSpec => spec !== undefined)
      .map((spec) => {
        // §D5c: every sheet wearing it. The yard sells one card to several units and bills each.
        const wearing = fittedOn(base.unitLoadouts, spec.id);
        return {
          id: spec.id,
          name: spec.name,
          rarity: spec.rarity,
          description: spec.description,
          effect: spec.effect as Record<string, number>,
          fittedTo: wearing,
          fittedToName: wearing.map((id) => findUnit(id)?.name ?? id).join(', '),
        };
      }),
    musterSpeedBonus: crewSpeed,
    // §A5's one exception, so a screen can ask whether this crew's porters may be sent.
    carriersFight: effects.carriersFight,
    unitSpeedPercent: effects.unitSpeedPercent,
    vehicleCapacityPercent: effects.vehicleCapacityPercent,
    vehicleSpeedPercent: effects.vehicleSpeedPercent,
    // The same three figures again, as the lines that make them up, for the chips' hover pages.
    musterBreakdown: musterBreakdownFor(repos, base, now),
  };
}
