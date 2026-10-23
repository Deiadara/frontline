import {
  STARTING_RESOURCES,
  bareBattlefield,
  effectiveStats,
  fieldedUnit,
  findDistrict,
  findUnit,
  startingEconomy,
  startingProgression,
  startingResearch,
  startingTraining,
  supplyPrice,
  type Base,
  type Building,
} from '@frontline/shared';
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../db/index.js';
import { createRepositories, type Repositories } from '../db/repos/index.js';
import { standingEffectsFor } from '../crew/standing.js';
import { storeCeilingsOf } from '../district/stores.js';
import { buySupply, projectMarket } from '../market/board.js';
import { projectDistrict } from './view.js';
import { chooseReactor } from './ground.js';
import { musterRatesFor, ratesForUnit } from '../units/muster.js';
import { projectUnits } from '../units/roster.js';

/*
 * Glasshouse Fields, batch A5 of the Ashfall rework (maintainer, 2026-10-17): the Intake's
 * shelves, the Fieldgate Market's supplies on the run, and the Berm's GUARD, read where the server
 * spends them. The ladders are pinned in `packages/shared/src/city/atlas.test.ts`.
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
    buildings: [
      { id: 'nexus', kind: 'nexus', level: 10, modifications: [] },
      { id: 'apothecary', kind: 'apothecary', level: 5, modifications: [] },
      ...buildings,
    ],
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

describe('the Glasshouse Intake', () => {
  it('makes the supplies and planks shelves 10% bigger at level 1 and 30% at 5, and no other', () => {
    const { repos, base } = stack();
    const bare = storeCeilingsOf(repos, base, NOW);
    for (const [level, percent] of [
      [1, 10],
      [5, 30],
    ] as const) {
      take(repos, base.id, 'glasshouse-fields-intake', level);
      const held = storeCeilingsOf(repos, base, NOW);
      // Rounded once on the shelf, so within a unit of the bare ceiling times the share.
      expect(Math.abs(held.supplies - bare.supplies * (1 + percent / 100))).toBeLessThanOrEqual(1);
      expect(Math.abs(held.planks - bare.planks * (1 + percent / 100))).toBeLessThanOrEqual(1);
      expect(held.scrap).toBe(bare.scrap);
      expect(held.oil).toBe(bare.oil);
    }
  });
});

describe('the Fieldgate Market', () => {
  it('sells supplies on the run 20% cheaper, quoted as charged, and nothing else cheaper', () => {
    const { repos, base } = stack();
    const line = (key: string) =>
      projectMarket(repos, repos.bases.findById(base.id)!, NOW).supply.lines.find(
        (one) => one.key === key,
      )!;
    const before = { supplies: line('supplies').capsPerUnit, oil: line('oil').capsPerUnit };
    take(repos, base.id, 'glasshouse-fields-fieldgate', 1);
    expect(standingEffectsFor(repos, base, NOW).supplyDiscountByResource).toEqual({ supplies: 20 });
    expect(line('supplies').capsPerUnit).toBeCloseTo(before.supplies * 0.8, 6);
    expect(line('oil').capsPerUnit).toBe(before.oil);

    const quoted = supplyPrice('supplies', 50, 0, null, 20);
    const caps = repos.bases.findById(base.id)!.resources.caps;
    const bought = buySupply(repos, repos.bases.findById(base.id)!, 'supplies', 50, NOW, true);
    expect(bought.kind).toBe('done');
    expect(caps - repos.bases.findById(base.id)!.resources.caps).toBe(quoted);
  });
});

// The Berm paid GUARD units and named a GUARD unit at level 5 until batch A12 (2026-10-23), when it
// became one of Ashfall's Signal Sources and nothing else.
describe('the Berm', () => {
  const sheet = (repos: Repositories, base: Base, unitId: string) =>
    effectiveStats(
      fieldedUnit(findUnit(unitId)!, standingEffectsFor(repos, base, NOW)),
      bareBattlefield(),
      { defending: true, outnumbered: 0 },
      standingEffectsFor(repos, base, NOW),
    );

  it('is a Signal Source: it counts one, pays GUARD units nothing, and names nobody', () => {
    const { repos, base } = stack();
    const before = sheet(repos, base, 'wardens');
    take(repos, base.id, 'glasshouse-fields-berm', 5);
    expect(standingEffectsFor(repos, base, NOW).signalSources).toBe(1);
    expect(sheet(repos, base, 'wardens')).toEqual(before);
    const view = projectDistrict(
      repos,
      base,
      findDistrict('glasshouse-fields')!,
      NOW,
      false,
    ).locations.find((one) => one.location.id === 'glasshouse-fields-berm')!;
    expect(view.reactor).toBeNull();
    expect(() => chooseReactor(repos, base, 'glasshouse-fields-berm', 'razors', NOW)).toThrow();
  });
});

describe('Glasshouse Fields held whole', () => {
  it('takes 20% off every unit’s supplies line, charged and quoted alike', () => {
    const { repos, base } = stack();
    for (const control of repos.city.controls().values()) {
      if (control.locationId.startsWith('glasshouse-fields-')) {
        take(repos, base.id, control.locationId, 1);
      }
    }
    const rates = musterRatesFor(repos, base, NOW);
    expect(ratesForUnit(rates, findUnit('razors')!).suppliesCutPercent).toBe(20);
    const row = projectUnits(repos, base, NOW).units.find((unit) => unit.id === 'razors');
    expect(row?.suppliesCutPercent).toBe(20);
  });
});

describe('the general unit changes', () => {
  it('renames the Condemned and takes GUARD off the Sluggers and the Stitchers', () => {
    expect(findUnit('the_condemned')?.name).toBe('Condemned');
    expect(findUnit('sluggers')?.modifiers).not.toContain('guard');
    expect(findUnit('stitchers')?.modifiers).not.toContain('guard');
  });

  it('adds Fish: GUARD Rabble at Gauntlet 5, on the maintainer’s sheet', () => {
    const fish = findUnit('fish')!;
    expect(fish.tier).toBe('rabble');
    expect(fish.modifiers).toEqual(['guard']);
    expect(fish.requires).toEqual([{ kind: 'building', building: 'gauntlet', level: 5 }]);
    expect(fish.stats).toMatchObject({
      offense: 200,
      vitality: 150,
      speed: 35,
      armor: 45,
      range: 60,
      morale: 30,
      stealth: 15,
      penetration: 20,
      evasion: 10,
      intimidation: 20,
      damageType: 'ballistic',
    });
    // The OPEN advantage went with the label on 2026-10-23 and was replaced by nothing, so the
    // net line's one opinion about the ground is the place that feels wrong. `open` is not a
    // label id any more, so the sheet cannot name it: the whole map is the assertion.
    expect(fish.affinities).toEqual({ eerie: -1 });
  });
});
