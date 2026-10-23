import { MISC_AREA_ID, MISSION_TEMPLATES, type Mission } from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, runMigrations, type AppDatabase } from '../db/index.js';
import { chooseOverseer } from '../testing/overseer.js';
import { resolveDueMissions, rollMissionOutcome } from './resolve.js';

/**
 * The Bounty Wall's premium, paid at the return (fixed in batch A10, 2026-10-22).
 *
 * The launch froze `goldenPercent` onto the run and the return scaled the spoils by it, but the
 * missions table had no column for it, so the figure was dropped on the way into the database and
 * every golden job came home paying what a plain one did. Migration 0160 adds the column.
 */

const instances: { app: FastifyInstance; db: AppDatabase }[] = [];
afterEach(async () => {
  for (const { app, db } of instances.splice(0)) {
    await app.close();
    db.close();
  }
});

async function crew() {
  const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
  const db = openDatabase(config.databasePath);
  runMigrations(db);
  const app = await buildApp({ config, db, logger: false });
  instances.push({ app, db });
  const registered = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username: 'bounty', password: 'hunter2pass' },
  });
  const token = registered.json<{ token: string }>().token;
  await chooseOverseer(app, token);
  const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('bounty')!.id)!;
  return { app, base };
}

const GOLD = 50;

describe('a golden job at the return', () => {
  it('keeps its premium through the database and pays it', async () => {
    const { app, base } = await crew();
    const started = new Date(Date.now() - 8 * 3600 * 1000);
    const row = (id: string, golden: boolean): Mission => ({
      id,
      baseId: base.id,
      templateId: MISSION_TEMPLATES[0]!.id,
      areaId: MISC_AREA_ID,
      payPercent: 0,
      xp: 10,
      force: { razors: 4 },
      vehicles: {},
      pricedMinutes: 60,
      startedAt: started.toISOString(),
      travelMinutes: 1,
      durationMinutes: 1,
      status: 'active',
      officerId: null,
      grade: null,
      overseerLed: false,
      lost: {},
      reported: true,
      outcome: null,
      rewards: {},
      spoils: {},
      resolvedAt: null,
      recalledAt: null,
      pagePrize: null,
      pageWon: null,
      found: {},
      ...(golden ? { goldenPercent: GOLD } : {}),
    });
    const golden = row('m-golden', true);
    const seed = [...Array(200).keys()].find(
      (candidate) =>
        rollMissionOutcome({ mission: golden, seed: candidate, successChance: 100 }) === 'success',
    )!;
    app.repos.missions.insert({ mission: golden, seed, successChance: 100 });
    expect(app.repos.missions.findById('m-golden')!.mission.goldenPercent).toBe(GOLD);
    const [home] = resolveDueMissions(app.repos, base, new Date()).resolved;
    expect(home?.outcome).toBe('success');

    // The same job with no gold on it, rolled the same way.
    const plain = row('m-plain', false);
    app.repos.missions.insert({ mission: plain, seed, successChance: 100 });
    expect(app.repos.missions.findById('m-plain')!.mission.goldenPercent).toBeUndefined();
    const [bare] = resolveDueMissions(
      app.repos,
      app.repos.bases.findById(base.id)!,
      new Date(),
    ).resolved;
    expect(Object.keys(bare!.spoils).length, 'the fixture job pays nothing').toBeGreaterThan(0);
    const paid: Record<string, number | undefined> = home!.spoils;
    for (const [key, amount] of Object.entries(bare!.spoils)) {
      expect(paid[key] ?? 0, key).toBeGreaterThan(amount ?? 0);
    }
  });
});
