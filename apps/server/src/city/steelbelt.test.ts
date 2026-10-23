import {
  STARTING_RESOURCES,
  bareBattlefield,
  effectiveStats,
  findUnit,
  startingEconomy,
  startingProgression,
  startingResearch,
  startingTraining,
  musterCost,
  type Base,
  type Building,
  fieldedUnit,
} from '@frontline/shared';
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../db/index.js';
import { createRepositories, type Repositories } from '../db/repos/index.js';
import { standingEffectsFor } from '../crew/standing.js';
import { buildBoostPercentFor, buyBuildBoost } from '../district/boost.js';
import { musterRatesFor, ratesForUnit } from '../units/muster.js';
import { projectUnits } from '../units/roster.js';
import { grantDaily } from './daily.js';
import { chooseReactor } from './ground.js';

/*
 * The Steelbelt's reworked ground (Ashfall rework, batch A3, maintainer 2026-10-17), read where the
 * server spends it: the Breaker's Yard's components through the daily grant, and the Slag Bowl's
 * rabble morale and evasion through the fold a fight reads. The ladders themselves are pinned in
 * `packages/shared/src/city/atlas.test.ts`.
 */

const HOUR = '2026-09-01T12:00:00.000Z';
const NOW = new Date(HOUR);

function stack(buildings: Building[] = []): { repos: Repositories; base: Base } {
  const db = openDatabase(':memory:');
  runMigrations(db);
  const repos = createRepositories(db);
  repos.users.insert({ id: 'u', username: 'holder', passwordHash: 'x', createdAt: HOUR });
  const base: Base = {
    id: 'b',
    ownerId: 'u',
    name: 'The Yard',
    districtId: 'south-quay',
    level: 20,
    isBot: false,
    resources: { ...STARTING_RESOURCES },
    economy: startingEconomy(HOUR),
    progression: startingProgression(),
    research: startingResearch(),
    buildings: [{ id: 'nexus', kind: 'nexus', level: 10, modifications: [] }, ...buildings],
    buildQueue: [],
    army: {},
    musterQueue: [],
    training: startingTraining(HOUR),
    inventory: {},
    fittedUpgrades: [],
    unitLoadouts: {},
    fleet: {},
    commanders: [],
    createdAt: HOUR,
  };
  repos.bases.insert(base);
  return { repos, base };
}

function take(repos: Repositories, baseId: string, locationId: string, level: number): void {
  const control = repos.city.control(locationId);
  if (!control) throw new Error(`fixture: no ${locationId}`);
  repos.city.put({ ...control, holder: { kind: 'crew', baseId }, level, garrison: {} });
}

// The Breaker's Yard's components and machine cut went in batch A8 (2026-10-19): the Junkyard.
describe('the Junkyard', () => {
  it('builds the Colossus up by its level, SQUASH at 5, and delivers nothing daily', () => {
    const { repos, base } = stack();
    const colossus = findUnit('the_colossus')!;
    const sheet = () =>
      effectiveStats(
        fieldedUnit(colossus, standingEffectsFor(repos, base, NOW)),
        bareBattlefield(),
        { defending: false, outnumbered: 0 },
        standingEffectsFor(repos, base, NOW),
      );
    const bare = sheet();
    take(repos, base.id, 'steelbelt-junkyard', 4);
    expect(sheet().vitality - bare.vitality).toBe(600);
    expect(fieldedUnit(colossus, standingEffectsFor(repos, base, NOW)).modifiers).not.toContain(
      'squash',
    );
    take(repos, base.id, 'steelbelt-junkyard', 5);
    expect(sheet().vitality - bare.vitality).toBe(900);
    expect(fieldedUnit(colossus, standingEffectsFor(repos, base, NOW)).modifiers).toContain(
      'squash',
    );
    expect(grantDaily(repos, base, '2026-09-01', NOW)).toBeNull();
    expect(standingEffectsFor(repos, base, NOW).vehiclePartsPercent).toBe(0);
  });
});

describe('the Slag Bowl', () => {
  it('steadies the rabble and makes them harder to hit, and leaves everybody else as they were', () => {
    const { repos, base } = stack();
    const sheet = (unitId: string) =>
      effectiveStats(
        findUnit(unitId)!,
        bareBattlefield(),
        { defending: false, outnumbered: 0 },
        standingEffectsFor(repos, base, NOW),
      );
    const before = { razors: sheet('razors'), juggernauts: sheet('juggernauts') };
    take(repos, base.id, 'steelbelt-ramp', 5);
    const after = { razors: sheet('razors'), juggernauts: sheet('juggernauts') };

    expect(findUnit('razors')!.tier).toBe('rabble');
    expect(after.razors.morale - before.razors.morale).toBe(10);
    expect(after.razors.evasion - before.razors.evasion).toBe(10);
    expect(after.razors.speed).toBe(before.razors.speed);
    expect(after.juggernauts.morale).toBe(before.juggernauts.morale);
    expect(after.juggernauts.evasion).toBe(before.juggernauts.evasion);
  });
});

describe('Furnace Row Pumps at level 5', () => {
  it('burns 30% off the queue rather than 25%, the figure `/me` quotes and the re-time spends', () => {
    for (const [level, percent] of [
      [4, 25],
      [5, 30],
    ] as const) {
      const { repos, base } = stack([
        { id: 'generator', kind: 'generator', level: 4, modifications: [] },
      ]);
      take(repos, base.id, 'steelbelt-pumps', level);
      const queued: Base = {
        ...base,
        resources: { ...base.resources, oil: 100_000 },
        buildQueue: [
          {
            id: 'q1',
            kind: 'lab',
            level: 1,
            startedAt: NOW.toISOString(),
            durationSeconds: 10_000,
            paid: {},
            parts: {},
          },
        ],
      };
      expect(buildBoostPercentFor(repos, queued, NOW), `level ${level}`).toBe(percent);
      const lit = buyBuildBoost(repos, queued, NOW);
      expect(lit.kind).toBe('lit');
      if (lit.kind !== 'lit') continue;
      expect(lit.base.buildQueue[0]?.durationSeconds, `level ${level}`).toBe(
        Math.round(10_000 * (1 - percent / 100)),
      );
    }
  });
});

describe('the Shift Canteen', () => {
  it('names a Rabble type on the Reactor Shed’s picker and pays it its level’s damage and vitality', () => {
    const { repos, base } = stack([
      { id: 'gauntlet', kind: 'gauntlet', level: 2, modifications: [] },
    ]);
    take(repos, base.id, 'steelbelt-canteen', 5);
    expect(() => chooseReactor(repos, base, 'steelbelt-canteen', 'wardens', NOW)).toThrow(
      /feeds Rabble/,
    );
    chooseReactor(repos, base, 'steelbelt-canteen', 'razors', NOW);
    const flats = standingEffectsFor(repos, base, NOW).unitStatFlats.filter(
      (flat) => flat.unitId === 'razors',
    );
    expect(flats).toEqual([
      expect.objectContaining({ stat: 'offense', flat: 50, source: 'Shift Canteen' }),
      expect.objectContaining({ stat: 'vitality', flat: 50, source: 'Shift Canteen' }),
    ]);
    // Locked twelve hours once named, as the shed is.
    expect(() => chooseReactor(repos, base, 'steelbelt-canteen', 'scrapers', NOW)).toThrow(
      /locked/,
    );
  });
});

describe('the Steelbelt held whole', () => {
  const holdTheBelt = (repos: Repositories, baseId: string): void => {
    for (const control of repos.city.controls().values()) {
      if (control.locationId.startsWith('steelbelt-')) take(repos, baseId, control.locationId, 1);
    }
  };

  it('musters Carriers with no supplies, quoted on the roster as charged, and nobody else', () => {
    const { repos, base } = stack();
    holdTheBelt(repos, base.id);
    const rates = musterRatesFor(repos, base, NOW);
    const haulers = findUnit('haulers')!;
    const carrier = ratesForUnit(rates, haulers);
    expect(carrier.suppliesFree).toBe(true);
    expect(ratesForUnit(rates, findUnit('razors')!).suppliesFree).toBe(false);
    const bill = musterCost(
      haulers,
      1,
      carrier.costPercent,
      carrier.suppliesPercent,
      carrier.veteranPercent,
      carrier.suppliesCutPercent,
    );
    expect(bill.supplies).toBeUndefined();
    const row = projectUnits(repos, base, NOW).units.find((unit) => unit.id === 'haulers');
    expect(row?.suppliesFree).toBe(true);
    expect(row?.suppliesCutPercent).toBe(100);
  });

  it('lets Carriers carry a quarter more', () => {
    const { repos, base } = stack();
    holdTheBelt(repos, base.id);
    expect(standingEffectsFor(repos, base, NOW).lootPercentByTier).toEqual({ carrier: 25 });
  });
});

describe('the Doghouse beside the Kennels', () => {
  it('prints GOOD BOY II on the Cyberhounds while both are held at level 5, and GOOD BOY with one', () => {
    const { repos, base } = stack();
    const goodBoy = () =>
      projectUnits(repos, base, NOW)
        .units.find((unit) => unit.id === 'cyber_dogs')
        ?.rules.find((rule) => rule.id === 'good_boy');
    take(repos, base.id, 'bonded-row-kennels', 5);
    expect(goodBoy()?.label).toBe('Good Boy');
    take(repos, base.id, 'steelbelt-kennels', 5);
    expect(goodBoy()?.label).toBe('Good Boy II');
    expect(goodBoy()?.description).toContain('+20');
  });
});
