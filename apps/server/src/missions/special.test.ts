import {
  MISC_AREA_ID,
  MISSION_TEMPLATES,
  featMeasureKey,
  findBlueprintPage,
  itemCount,
  type ItemId,
  type Mission,
} from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, runMigrations, type AppDatabase } from '../db/index.js';
import { snapshotFor } from '../feats/project.js';
import { chooseOverseer } from '../testing/overseer.js';
import { projectAreas } from './board.js';
import { resolveDueMissions, rollMissionOutcome } from './resolve.js';
import { dealtSpecial, specialTermsFor } from './special.js';

/**
 * The Annexe Uplink's special missions (batch A9, maintainer 2026-10-19): a fifth of the jobs on
 * the holder's Miscellaneous board, marked, paying more resources and XP, and sure of a page the
 * crew does not hold.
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
    payload: { username: 'listener', password: 'hunter2pass' },
  });
  const token = registered.json<{ token: string }>().token;
  await chooseOverseer(app, token);
  const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('listener')!.id)!;
  return { app, base };
}

const UPLINK = { specialJobPercent: 40, specialJobLevel: 5 };

describe('the Uplink’s finds on the Miscellaneous board', () => {
  it('rolls the same answer for the same deal, about one job in five', () => {
    const ids = MISSION_TEMPLATES.map((template) => template.id);
    const once = ids.map((id) => dealtSpecial('crew-1', 'misc:2026-10-19:1', id));
    expect(ids.map((id) => dealtSpecial('crew-1', 'misc:2026-10-19:1', id))).toEqual(once);
    const share = once.filter(Boolean).length / ids.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.3);
    // Another crew's board, or another board, rolls afresh.
    expect(ids.map((id) => dealtSpecial('crew-2', 'misc:2026-10-19:1', id))).not.toEqual(once);
  });

  it('finds nothing off the Miscellaneous board, or for a crew with no Uplink', () => {
    const id = MISSION_TEMPLATES.map((template) => template.id).find((one) =>
      dealtSpecial('crew-1', 'k', one),
    )!;
    expect(specialTermsFor(UPLINK, 'crew-1', MISC_AREA_ID, 'k', id)).toEqual({
      percent: 40,
      pageRow: 2,
    });
    expect(specialTermsFor(UPLINK, 'crew-1', 'chrome-row', 'k', id)).toBeNull();
    expect(
      specialTermsFor(
        { specialJobPercent: 0, specialJobLevel: 0 },
        'crew-1',
        MISC_AREA_ID,
        'k',
        id,
      ),
    ).toBeNull();
  });

  it('marks the card and quotes the more it pays, resources and XP', async () => {
    const { base } = await crew();
    const read = (now: Date, uplink: typeof UPLINK | undefined) =>
      projectAreas([], new Map(), [], base, now, uplink ? { uplink } : {})[0]!.offers;
    // The first board, an hour at a time, that has a find on it: a fifth of jobs, so it is near.
    const now = [...Array(200).keys()]
      .map((hour) => new Date(Date.parse('2026-10-19T00:00:00.000Z') + hour * 3_600_000))
      .find((at) => read(at, UPLINK).some((offer) => offer.special === true))!;
    expect(now, 'no board in 200 hours had a find').toBeDefined();
    const plain = read(now, undefined);
    const found = read(now, UPLINK);
    expect(plain.every((offer) => offer.special !== true)).toBe(true);
    const marked = found.filter((offer) => offer.special === true);
    expect(marked.length).toBeGreaterThan(0);
    for (const offer of marked) {
      const bare = plain.find((one) => one.templateId === offer.templateId)!;
      expect(offer.specialPercent).toBe(40);
      expect(offer.xp).toBeGreaterThan(bare.xp);
      for (const [key, amount] of Object.entries(bare.rewards)) {
        expect(offer.rewards[key as keyof typeof offer.rewards], key).toBeGreaterThanOrEqual(
          amount ?? 0,
        );
      }
    }
  });
});

describe('a job the Uplink found, home', () => {
  it('pays a page the crew does not hold, the more, and counts for the ladder', async () => {
    const { app, base } = await crew();
    const started = new Date(Date.now() - 8 * 3600 * 1000);
    const row = (id: string, special: boolean): Mission => ({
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
      // No prize of its own: the page can only be the Uplink's.
      pagePrize: null,
      pageWon: null,
      found: {},
      ...(special ? { specialPercent: 40, specialPageRow: 2 } : {}),
    });
    const special = row('m-uplink', true);
    const seed = [...Array(200).keys()].find(
      (candidate) =>
        rollMissionOutcome({ mission: special, seed: candidate, successChance: 100 }) === 'success',
    )!;
    app.repos.missions.insert({ mission: special, seed, successChance: 100 });
    // The terms survive the database.
    expect(app.repos.missions.findById('m-uplink')!.mission.specialPageRow).toBe(2);

    const before = app.repos.bases.findById(base.id)!.inventory;
    const [home] = resolveDueMissions(app.repos, base, new Date()).resolved;
    expect(home?.outcome).toBe('success');
    const page = home!.pageWon as ItemId | null;
    expect(page, 'a won Uplink job came home without its page').not.toBeNull();
    expect(findBlueprintPage(page!)).toBeDefined();
    expect(itemCount(before, page!), 'the page was one the crew already held').toBe(0);
    expect(itemCount(app.repos.bases.findById(base.id)!.inventory, page!)).toBe(1);
    expect(
      snapshotFor(app.repos, app.repos.bases.findById(base.id)!)[featMeasureKey('uplink_jobs_won')],
    ).toBe(1);

    // The same job without the Uplink pays less of every resource.
    const plain = row('m-plain', false);
    app.repos.missions.insert({ mission: plain, seed, successChance: 100 });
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
