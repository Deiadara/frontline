import {
  LAMPS_COOLDOWN_MS,
  RESEARCH_ITEMS,
  featMeasureKey,
  findLocation,
  type CityMutationResponse,
  type DistrictDetailResponse,
  type LocationView,
} from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, runMigrations, type AppDatabase } from '../db/index.js';
import { snapshotFor } from '../feats/project.js';
import { standingEffectsFor } from '../crew/standing.js';
import { priceOf } from '../research/tracks.js';
import { moveMinutes } from '../moves/moves.js';
import { chooseOverseer } from '../testing/overseer.js';
import { throwPower } from './ground.js';

/**
 * The Undergrid, batch A7 of the Ashfall rework (maintainer, 2026-10-19): the Substation's power
 * switch, read where the server spends it, and the Old Customs Run's cut on unit moves. The
 * ladders are pinned in `packages/shared/src/city/atlas.test.ts` and the labels in
 * `ground-labels.test.ts`.
 */

const PLANT = 'undergrid-substation';
const CUSTOMS = 'undergrid-customs';

const instances: { app: FastifyInstance; db: AppDatabase }[] = [];
afterEach(async () => {
  for (const { app, db } of instances.splice(0)) {
    await app.close();
    db.close();
  }
});

async function world() {
  const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
  const db = openDatabase(config.databasePath);
  runMigrations(db);
  const app = await buildApp({ config, db, logger: false });
  instances.push({ app, db });
  const crew = async (username: string) => {
    const registered = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username, password: 'hunter2pass' },
    });
    const token = registered.json<{ token: string }>().token;
    const chosen = await chooseOverseer(app, token);
    return { token, baseId: chosen.json<{ base: { id: string } }>().base.id };
  };
  return { app, keeper: await crew('keeper'), stranger: await crew('stranger') };
}

function hold(app: FastifyInstance, baseId: string, locationId: string, level: number): void {
  const control = app.repos.city.control(locationId)!;
  app.repos.city.put({ ...control, holder: { kind: 'crew', baseId }, level, garrison: {} });
}

async function undergrid(app: FastifyInstance, token: string): Promise<DistrictDetailResponse> {
  const res = await app.inject({
    method: 'GET',
    url: '/api/city/undergrid',
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
  return res.json<DistrictDetailResponse>();
}

const at = (view: DistrictDetailResponse, id: string): LocationView =>
  view.locations.find((one) => one.location.id === id)!;
const darkOn = (view: DistrictDetailResponse, id: string): number =>
  at(view, id).labels.find((label) => label.id === 'dark')?.tier ?? 0;

const flip = (app: FastifyInstance, token: string, on: boolean) =>
  app.inject({
    method: 'POST',
    url: '/api/city/power',
    headers: { authorization: `Bearer ${token}` },
    payload: { locationId: PLANT, on },
  });

describe('the Undergrid Substation', () => {
  it('is taken on, changes nothing on, and darkens the district switched off', async () => {
    const { app, keeper } = await world();
    const bare = darkOn(await undergrid(app, keeper.token), 'undergrid-depot');
    hold(app, keeper.baseId, PLANT, 4);
    const on = await undergrid(app, keeper.token);
    expect(at(on, PLANT).power).toMatchObject({ on: true, tiers: 4, wholeCity: false });
    expect(darkOn(on, 'undergrid-depot')).toBe(bare);

    const res = await flip(app, keeper.token, false);
    expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
    const off = res.json<CityMutationResponse>().district;
    expect(at(off, PLANT).power?.on).toBe(false);
    expect(darkOn(off, 'undergrid-depot')).toBe(Math.max(bare, 4));
    expect(
      snapshotFor(app.repos, app.repos.bases.findById(keeper.baseId)!)[
        featMeasureKey('power_thrown')
      ],
    ).toBe(1);
  });

  it('refuses a stranger, the state it is in, and a second throw inside six hours', async () => {
    const { app, keeper, stranger } = await world();
    hold(app, keeper.baseId, PLANT, 2);
    expect((await flip(app, stranger.token, false)).statusCode).toBe(409);
    expect((await flip(app, keeper.token, true)).statusCode).toBe(409);
    expect((await flip(app, keeper.token, false)).statusCode).toBe(200);
    const again = await flip(app, keeper.token, true);
    expect(again.statusCode).toBe(409);
    expect(again.body).toMatch(/switched recently/);
    // ...and once the six hours are up it switches back.
    const base = app.repos.bases.findById(keeper.baseId)!;
    const later = new Date(Date.now() + LAMPS_COOLDOWN_MS + 60_000);
    expect(throwPower(app.repos, base, PLANT, true, later).switchedOn).toBe(false);
  });
});

describe('the Old Customs Run on a unit move', () => {
  it('takes its cut off a move between two places in Ashfall, not off one in another city', async () => {
    const { app, keeper } = await world();
    const base = () => app.repos.bases.findById(keeper.baseId)!;
    const riding = { army: { razors: 2 }, vehicles: {} };
    const inAshfall = { kind: 'location' as const, locationId: 'chrome-row-regal' };
    const inTerminus = { kind: 'location' as const, locationId: 'coldwater-halt-signal' };
    expect(findLocation('chrome-row-regal')).toBeDefined();
    const before = {
      near: moveMinutes(app.repos, base(), { kind: 'district' }, inAshfall, riding)!,
      far: moveMinutes(app.repos, base(), { kind: 'district' }, inTerminus, riding)!,
    };
    hold(app, keeper.baseId, CUSTOMS, 5);
    expect(moveMinutes(app.repos, base(), { kind: 'district' }, inAshfall, riding)!).toBeLessThan(
      before.near,
    );
    expect(moveMinutes(app.repos, base(), { kind: 'district' }, inTerminus, riding)).toBe(
      before.far,
    );
  });
});

describe('the Undergrid held whole (batch A8)', () => {
  it('takes 20% off every research price the Lab page quotes and the start charges', async () => {
    const { app, keeper } = await world();
    const base = () => app.repos.bases.findById(keeper.baseId)!;
    const spec = RESEARCH_ITEMS[0]!;
    const before = priceOf(base(), spec);
    for (const control of app.repos.city.controls().values()) {
      if (control.locationId.startsWith('undergrid-'))
        hold(app, keeper.baseId, control.locationId, 1);
    }
    const cut = standingEffectsFor(app.repos, base()).researchCostCutPercent;
    expect(cut).toBe(20);
    const after = priceOf(base(), spec, cut);
    for (const [key, amount] of Object.entries(before)) {
      expect(after[key as keyof typeof after], key).toBe(Math.round((amount ?? 0) * 0.8));
    }
  });
});
