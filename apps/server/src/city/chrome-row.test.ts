import {
  STARTING_RESOURCES,
  LOCATION_CHOICE_LOCK_MS,
  bareBattlefield,
  featMeasureKey,
  effectiveStats,
  findDistrict,
  findUnit,
  startingEconomy,
  startingProgression,
  startingResearch,
  startingTraining,
  type Base,
  type Building,
} from '@frontline/shared';
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../db/index.js';
import { createRepositories, type Repositories } from '../db/repos/index.js';
import { standingEffectsFor } from '../crew/standing.js';
import { snapshotFor } from '../feats/project.js';
import { projectDistrict } from './view.js';
import { chooseReactor } from './ground.js';

/*
 * Chrome Row, batch A6 of the Ashfall rework (maintainer, 2026-10-18): the Statue of the
 * Revolutionary names a tier on the Reactor Shed's picker and route, and the tier's units take its
 * morale. The ladders are pinned in `packages/shared/src/city/atlas.test.ts`.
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
    resources: { ...STARTING_RESOURCES, caps: 100_000 },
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

const STATUE = 'chrome-row-statue';

function picker(repos: Repositories, base: Base) {
  return projectDistrict(repos, base, findDistrict('chrome-row')!, NOW, false).locations.find(
    (view) => view.location.id === STATUE,
  )!.reactor;
}

function morale(repos: Repositories, base: Base, unitId: string): number {
  return effectiveStats(
    findUnit(unitId)!,
    bareBattlefield(),
    { defending: false, outnumbered: 0 },
    standingEffectsFor(repos, base, NOW),
  ).morale;
}

describe('the Statue of the Revolutionary', () => {
  it('offers every tier but the Carriers, on the shed’s picker', () => {
    const { repos, base } = stack();
    take(repos, base.id, STATUE, 1);
    const view = picker(repos, base)!;
    expect(view.purpose).toBe('tier');
    expect(view.unitId).toBeNull();
    expect(view.options.map((option) => option.id).sort()).toEqual(
      ['heavy', 'legendary', 'rabble', 'specialist', 'wonder'].sort(),
    );
    expect(() => chooseReactor(repos, base, STATUE, 'carrier', NOW)).toThrow(/fighting tier/);
    expect(() => chooseReactor(repos, base, STATUE, 'razors', NOW)).toThrow(/fighting tier/);
  });

  it('lifts the named tier’s morale by its level, and nobody else’s', () => {
    const { repos, base } = stack();
    take(repos, base.id, STATUE, 5);
    const heavy = morale(repos, base, 'wardens');
    const rabble = morale(repos, base, 'razors');
    chooseReactor(repos, base, STATUE, 'heavy', NOW);
    expect(picker(repos, base)?.unitId).toBe('heavy');
    expect(morale(repos, base, 'wardens') - heavy).toBe(25);
    expect(morale(repos, base, 'razors')).toBe(rabble);
    expect(snapshotFor(repos, base)[featMeasureKey('tier_choices')]).toBe(1);
  });

  it('locks the choice for the same 12 hours as every other location choice', () => {
    expect(LOCATION_CHOICE_LOCK_MS).toBe(12 * 3_600_000);
    const { repos, base } = stack();
    take(repos, base.id, STATUE, 1);
    chooseReactor(repos, base, STATUE, 'heavy', NOW);
    expect(picker(repos, base)?.changesAt).toBe(
      new Date(NOW.getTime() + LOCATION_CHOICE_LOCK_MS).toISOString(),
    );
    expect(() => chooseReactor(repos, base, STATUE, 'heavy', NOW)).toThrow(/already stands/);
    expect(() => chooseReactor(repos, base, STATUE, 'rabble', NOW)).toThrow(/locked/);
    const later = new Date(NOW.getTime() + LOCATION_CHOICE_LOCK_MS);
    const rabble = morale(repos, base, 'razors');
    chooseReactor(repos, base, STATUE, 'rabble', later);
    expect(morale(repos, base, 'razors') - rabble).toBe(15);
  });
});
