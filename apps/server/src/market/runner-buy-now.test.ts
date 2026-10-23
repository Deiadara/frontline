import {
  DEFAULT_CITY_ID,
  instantAtHourInZone,
  vendorSessionsFor,
  vendorStockFor,
  visitClosesAt,
  type Base,
  type VendorLine,
} from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, runMigrations, type AppDatabase } from '../db/index.js';
import { snapshotFor } from '../feats/project.js';
import { chooseOverseer, pinOverseer } from '../testing/overseer.js';
import { openDoors } from '../testing/doors.js';
import { grantMarketDiscount } from '../testing/market-discount.js';
import {
  buyRunnerLotNow,
  latestLotResultsFor,
  placeVendorBid,
  settleVendorAuctions,
} from './auction.js';
import { marketRefusalText, projectMarket } from './board.js';

/**
 * The Tideline Market's buy-now (Ashfall rework, maintainer 2026-10-17): once a game day the
 * holder takes one of the Runner's lots at its opening price, there and then, and the lot leaves
 * the auction with every hold on it handed back.
 *
 * Driven through the functions the route calls, with an explicit `now`, for the reason
 * `vendor-auction.test.ts` gives: the Runner's hours are a function of the game day.
 */

const SEPTEMBER = '2026-09-15';
const TIDELINE = 'neon-docks-tideline';

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** The first barrow from {@link SEPTEMBER} on with at least two lines on it. */
function aDay(): string {
  let day = SEPTEMBER;
  for (let step = 0; step < 90; step += 1) {
    if (vendorStockFor(day).length >= 2) return day;
    day = nextDay(day);
  }
  throw new Error('fixture: no barrow with two lines in the next ninety days');
}

function duringVisit(day: string, session: number): Date {
  const slot = vendorSessionsFor(day)[session];
  if (!slot) throw new Error(`fixture: no session ${session} on ${day}`);
  return new Date(instantAtHourInZone(day, slot.startHour).getTime() + 30 * 60_000);
}

function afterVisit(day: string, session: number): Date {
  return new Date(visitClosesAt(day, session).getTime() + 60_000);
}

const instances: { app: FastifyInstance; db: AppDatabase }[] = [];

afterEach(async () => {
  for (const { app, db } of instances.splice(0)) {
    await app.close();
    db.close();
  }
});

interface Crew {
  userId: string;
  baseId: string;
  token: string;
}

async function makeApp(): Promise<FastifyInstance> {
  const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
  const db = openDatabase(config.databasePath);
  runMigrations(db);
  const app = await buildApp({ config, db, logger: false });
  instances.push({ app, db });
  return app;
}

async function signIn(app: FastifyInstance, username: string, caps = 1_000_000): Promise<Crew> {
  const registered = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'hunter2pass' },
  });
  const { token, user } = registered.json<{ token: string; user: { id: string } }>();
  const chosen = await chooseOverseer(app, token);
  openDoors(app, token, 'market');
  expect(chosen.statusCode).toBe(201);
  pinOverseer(app, token);
  const base = chosen.json<{ base: Base }>().base;
  app.repos.bases.updateResources(base.id, { ...base.resources, caps });
  return { userId: user.id, baseId: base.id, token };
}

function hold(app: FastifyInstance, crew: Crew, locationId: string): void {
  const control = app.repos.city.control(locationId);
  if (!control) throw new Error(`fixture: no ${locationId} on the map`);
  app.repos.city.put({ ...control, holder: { kind: 'crew', baseId: crew.baseId }, garrison: {} });
}

function baseOf(app: FastifyInstance, crew: Crew): Base {
  const base = app.repos.bases.findById(crew.baseId);
  if (!base) throw new Error('fixture: the crew lost its district');
  return base;
}

const capsOf = (app: FastifyInstance, crew: Crew): number => baseOf(app, crew).resources.caps;

function buy(app: FastifyInstance, crew: Crew, line: VendorLine, now: Date) {
  return buyRunnerLotNow(app.repos, {
    base: baseOf(app, crew),
    userId: crew.userId,
    lineId: line.id,
    now,
  });
}

function offerOn(app: FastifyInstance, crew: Crew, lineId: string, now: Date) {
  return projectMarket(app.repos, baseOf(app, crew), now).vendor.stock.find(
    (offer) => offer.line.id === lineId,
  );
}

describe("the Tideline Market's buy-now", () => {
  it('takes the lot at its opening price, hands every bid back and takes it off the auction', async () => {
    const app = await makeApp();
    const [holder, rival] = [await signIn(app, 'holder'), await signIn(app, 'rival')];
    hold(app, holder, TIDELINE);
    const day = aDay();
    const line = vendorStockFor(day)[0]!;
    const now = duringVisit(day, 0);

    // Two bids on it first, the holder's own among them.
    expect(
      placeVendorBid(app.repos, {
        base: baseOf(app, holder),
        userId: holder.userId,
        lineId: line.id,
        amount: line.price,
        now,
      }),
    ).toEqual({ kind: 'placed' });
    const raise = line.price * 3;
    expect(
      placeVendorBid(app.repos, {
        base: baseOf(app, rival),
        userId: rival.userId,
        lineId: line.id,
        amount: raise,
        now,
      }),
    ).toEqual({ kind: 'placed' });

    const quoted = offerOn(app, holder, line.id, now)?.buyNow;
    expect(quoted).toEqual({ price: line.price, refusal: null });
    expect(buy(app, holder, line, now)).toEqual({ kind: 'bought', price: line.price });

    // The opening price and nothing else: the holder's own hold came back first.
    expect(capsOf(app, holder)).toBe(1_000_000 - line.price);
    expect(baseOf(app, holder).inventory[line.item as keyof Base['inventory']]).toBe(1);
    // The rival's hold is back in full.
    expect(capsOf(app, rival)).toBe(1_000_000);
    // Off the auction: nothing to bid on, and a bid is turned away.
    expect(offerOn(app, rival, line.id, now)?.auction).toBeNull();
    expect(
      placeVendorBid(app.repos, {
        base: baseOf(app, rival),
        userId: rival.userId,
        lineId: line.id,
        amount: raise * 2,
        now,
      }),
    ).toMatchObject({ kind: 'refused', reason: 'sold_out' });

    // The close does not settle it a second time.
    settleVendorAuctions(app.repos, afterVisit(day, 0));
    expect(baseOf(app, holder).inventory[line.item as keyof Base['inventory']]).toBe(1);
    expect(capsOf(app, rival)).toBe(1_000_000);
    expect(
      latestLotResultsFor(app.repos, rival.userId, afterVisit(day, 0), DEFAULT_CITY_ID).find(
        (result) => result.lineId === line.id,
      ),
    ).toMatchObject({ outcome: 'lost', winner: 'holder', price: line.price });
    expect(
      app.repos.social
        .notifications(rival.userId, 50)
        .some(
          (note) => note.kind === 'market_outbid' && note.title.includes('before he packed up'),
        ),
    ).toBe(true);
    // Counted for the feats.
    expect(snapshotFor(app.repos, baseOf(app, holder)).runner_buy_nows).toBe(1);
  });

  it('allows one a game day, greys the next with the reason, and opens again tomorrow', async () => {
    const app = await makeApp();
    const holder = await signIn(app, 'holder');
    hold(app, holder, TIDELINE);
    const day = aDay();
    const [first, second] = vendorStockFor(day) as [VendorLine, VendorLine];
    const now = duringVisit(day, 0);

    expect(buy(app, holder, first, now)).toMatchObject({ kind: 'bought' });
    expect(offerOn(app, holder, second.id, now)?.buyNow).toEqual({
      price: second.price,
      refusal: marketRefusalText('buy_now_used'),
    });
    expect(buy(app, holder, second, now)).toEqual({ kind: 'refused', reason: 'buy_now_used' });

    const tomorrow = nextDay(day);
    const later = duringVisit(tomorrow, 0);
    const fresh = vendorStockFor(tomorrow)[0]!;
    expect(offerOn(app, holder, fresh.id, later)?.buyNow?.refusal).toBeNull();
    expect(buy(app, holder, fresh, later)).toMatchObject({ kind: 'bought' });
  });

  it('is nobody else’s: no quote and a refusal for a crew without the market', async () => {
    const app = await makeApp();
    const passer = await signIn(app, 'passer');
    const day = aDay();
    const line = vendorStockFor(day)[0]!;
    const now = duringVisit(day, 0);

    expect(offerOn(app, passer, line.id, now)?.buyNow).toBeNull();
    expect(buy(app, passer, line, now)).toEqual({ kind: 'refused', reason: 'no_buy_now' });
  });

  it('charges what it quotes, with the crew’s market cut off the opening price', async () => {
    const app = await makeApp();
    const holder = await signIn(app, 'holder');
    hold(app, holder, TIDELINE);
    // The cut used to come off the Exchange; no ground pays it since the Courtroom (2026-10-18).
    grantMarketDiscount(app.repos, holder.baseId);
    const day = aDay();
    const line = vendorStockFor(day)[0]!;
    const now = duringVisit(day, 0);

    const quoted = offerOn(app, holder, line.id, now)?.buyNow?.price;
    expect(quoted).toBeLessThan(line.price);
    expect(buy(app, holder, line, now)).toEqual({ kind: 'bought', price: quoted });
    expect(capsOf(app, holder)).toBe(1_000_000 - quoted!);
  });

  it('refuses a crew that cannot cover the price, and says so before the press', async () => {
    const app = await makeApp();
    const day = aDay();
    const line = vendorStockFor(day)[0]!;
    const holder = await signIn(app, 'holder', line.price - 1);
    hold(app, holder, TIDELINE);
    const now = duringVisit(day, 0);

    expect(offerOn(app, holder, line.id, now)?.buyNow?.refusal).toBe(
      marketRefusalText('cannot_afford'),
    );
    expect(buy(app, holder, line, now)).toEqual({ kind: 'refused', reason: 'cannot_afford' });
  });
});
