import {
  ATTRIBUTE_NAMES,
  chairPassiveOf,
  overseerLift,
  seatPoints,
  type OfficerRole,
  ATTRIBUTES_BY_GROUP,
  PERK_CATALOG,
  RESEARCH_ITEMS,
  type Commander,
  BUILDING_CATALOG,
  MAX_ATTRIBUTE,
  OVERSEER_SUBJECT,
  RESOURCE_KEYS,
  STARTING_RESOURCES,
  TRAINING_QUEUE_SLOTS,
  TRAINING_GAIN,
  TRAINING_SECONDS,
  TRAININGS_PER_DAY,
  buildingBuildSeconds,
  buildingCost,
  createCommander,
  findOverseerPreset,
  findPerk,
  overseerFromPreset,
  MAX_WAGE_DISCOUNT,
  askingWage,
  makeAttributes,
  recoverCasualties,
  casualtyRecoveryShare,
  medicPointsOf,
  startingEconomy,
  startingProgression,
  startingResearch,
  startingTraining,
  type Base,
  type TrainingResponse,
  MAX_OFFICER_LIFT,
} from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, runMigrations, type AppDatabase } from '../db/index.js';
import { queueBuild } from '../district/build.js';
import { createRepositories, type Repositories } from '../db/repos/index.js';
import {
  crewEffectsFor,
  crewSheetsFor,
  liftedOfficerSheet,
  officerLiftRoom,
  standingEffectsFor,
} from './standing.js';
import { seatedRoles } from './roster.js';
import { chooseOverseer, pinOverseer } from '../testing/overseer.js';
import { openDoors } from '../testing/doors.js';

/**
 * The crew layer end to end: the Training tab's rules over HTTP, and a positive control for each
 * place an attribute is supposed to change an outcome.
 *
 * The controls matter more than the rules here. Every one of these effects lands by *adding a
 * term* to a number some other module already computed, which is the single easiest kind of wiring
 * to leave half-connected: the code reads fine, the tests about that module still pass, and the
 * attribute does nothing. So each channel is measured against the same call with a crew that has
 * nothing, and the two are required to differ.
 */

const instances: { app: FastifyInstance; db: AppDatabase }[] = [];
const dbs: AppDatabase[] = [];

afterEach(async () => {
  for (const { app, db } of instances.splice(0)) {
    await app.close();
    db.close();
  }
  for (const db of dbs.splice(0)) db.close();
});

async function makeApp(): Promise<FastifyInstance> {
  const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
  const db = openDatabase(config.databasePath);
  runMigrations(db);
  const app = await buildApp({ config, db, logger: false });
  instances.push({ app, db });
  return app;
}

function openStack(): Repositories {
  const db = openDatabase(':memory:');
  dbs.push(db);
  runMigrations(db);
  return createRepositories(db);
}

const auth = (token: string): { authorization: string } => ({ authorization: `Bearer ${token}` });

/** A plot whose kind pays `loot_capacity`, which no officer and no perk does. */
// The Chandlery: Toolhouse Pawn pays mission caps since the Ashfall rework (2026-10-17).
const PAWN_SHOP = 'neon-docks-chandler';

async function signIn(app: FastifyInstance): Promise<string> {
  const registered = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username: 'driller', password: 'hunter2pass' },
  });
  const token = registered.json<{ token: string }>().token;
  await chooseOverseer(app, token);
  openDoors(app, token, 'crew');
  // This file reads the Overseer's own name and sheet off the page, and trains against their
  // attributes, so it wants a character it can name rather than whoever §F6 dealt.
  pinOverseer(app, token);
  return token;
}

async function board(app: FastifyInstance, token: string): Promise<TrainingResponse> {
  const res = await app.inject({ method: 'GET', url: '/api/training', headers: auth(token) });
  expect(res.statusCode).toBe(200);
  return res.json<TrainingResponse>();
}

async function train(
  app: FastifyInstance,
  token: string,
  subjectId: string,
  attribute: string,
): Promise<ReturnType<FastifyInstance['inject']> extends Promise<infer R> ? R : never> {
  return app.inject({
    method: 'POST',
    url: '/api/training',
    headers: auth(token),
    payload: { subjectId, attribute },
  });
}

describe('the Training tab over HTTP', () => {
  it('opens with the Overseer on it and the whole allowance unspent', async () => {
    const app = await makeApp();
    const view = await board(app, await signIn(app));

    expect(view.sessionsLeft).toBe(TRAININGS_PER_DAY);
    expect(view.perDay).toBe(TRAININGS_PER_DAY);
    const overseer = view.subjects.find((subject) => subject.id === OVERSEER_SUBJECT);
    expect(overseer?.role).toBe('Overseer');
    expect(overseer?.session).toBeNull();
    expect(overseer?.lastAttribute).toBeNull();
  });

  it('puts the Overseer in a session and spends one of the five', async () => {
    const app = await makeApp();
    const token = await signIn(app);

    const res = await train(app, token, OVERSEER_SUBJECT, 'cryptography');
    expect(res.statusCode).toBe(200);
    const view = res.json<TrainingResponse>();
    expect(view.sessionsLeft).toBe(TRAININGS_PER_DAY - 1);
    const overseer = view.subjects.find((subject) => subject.id === OVERSEER_SUBJECT);
    expect(overseer?.session?.attribute).toBe('cryptography');
    // Their own hour, shortened by their Speed, Resolve and Organization (2026-10-01).
    expect(overseer?.session?.durationSeconds).toBe(overseer?.sessionSeconds);
    expect(overseer?.session?.durationSeconds).toBeLessThan(TRAINING_SECONDS);
  });

  it('will not put one person in two sessions at once', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    await train(app, token, OVERSEER_SUBJECT, 'cryptography');

    const second = await train(app, token, OVERSEER_SUBJECT, 'logic');
    expect(second.statusCode).toBe(409);
    expect(second.json<{ error: { message: string } }>().error.message).toBe(
      'Already in a session',
    );
  });

  /**
   * The floor is a queue of two (maintainer, 2026-10-04): the second drill waits for the first to
   * end rather than running beside it, a third is refused, and the Professor's fourth rung is
   * what opens a third place.
   */
  it('queues drills one after another, two deep until the Professor’s Second Chair', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const base = app.repos.bases.findByOwnerId(
      app.repos.users.findByUsername('driller')?.id ?? '',
    )!;
    const pupil = createCommander('pupil', 'Pupil', 'professor', makeAttributes(20), []);
    const other = createCommander('other', 'Other', 'trader', makeAttributes(20), []);
    app.repos.bases.updateTraining(base.id, base.training, [...base.commanders, pupil, other]);
    const message = (res: Awaited<ReturnType<typeof train>>) =>
      res.json<{ error: { message: string } }>().error.message;

    expect((await board(app, token)).queueSlots).toBe(TRAINING_QUEUE_SLOTS);
    await train(app, token, OVERSEER_SUBJECT, 'cryptography');
    const queued = await train(app, token, 'pupil', 'logic');
    expect(queued.statusCode).toBe(200);
    const sessions = queued
      .json<TrainingResponse>()
      .subjects.flatMap((one) => (one.session ? [one.session] : []));
    const first = sessions.find((one) => one.subjectId === OVERSEER_SUBJECT)!;
    const second = sessions.find((one) => one.subjectId === 'pupil')!;
    // Behind the first, not beside it.
    expect(Date.parse(second.startedAt)).toBe(
      Date.parse(first.startedAt) + first.durationSeconds * 1000,
    );

    const full = await train(app, token, 'other', 'logic');
    expect(full.statusCode).toBe(409);
    expect(message(full)).toBe('The queue is full');
    // One place per person, running or waiting.
    expect(message(await train(app, token, 'pupil', 'stamina'))).toBe('Already in the queue');

    const chair = RESEARCH_ITEMS.find(
      (item) => item.track === 'professor' && item.payout.bonus?.kind === 'training_queue',
    );
    expect(chair, 'the Professor has no rung that adds a place in the queue').toBeDefined();
    app.repos.bases.updateResearch(base.id, {
      ...base.research,
      technologies: [...base.research.technologies, chair!.id],
    });
    expect((await board(app, token)).queueSlots).toBe(TRAINING_QUEUE_SLOTS + 1);
    const admitted = await train(app, token, 'other', 'logic');
    expect(admitted.statusCode).toBe(200);
    const third = admitted
      .json<TrainingResponse>()
      .subjects.find((one) => one.id === 'other')!.session!;
    expect(Date.parse(third.startedAt)).toBe(
      Date.parse(second.startedAt) + second.durationSeconds * 1000,
    );
    // The feat's number moved: a drill queued with two already on the list.
    expect(app.repos.feats.tallies(base.id)['drills_third_in_line']).toBe(1);
  });

  /** Calling off the running drill brings the one waiting behind it forward to now. */
  it('closes the queue up when the running drill is called off', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const base = app.repos.bases.findByOwnerId(
      app.repos.users.findByUsername('driller')?.id ?? '',
    )!;
    const pupil = createCommander('pupil', 'Pupil', 'professor', makeAttributes(20), []);
    app.repos.bases.updateTraining(base.id, base.training, [...base.commanders, pupil]);
    const running = (await train(app, token, OVERSEER_SUBJECT, 'cryptography'))
      .json<TrainingResponse>()
      .subjects.find((one) => one.id === OVERSEER_SUBJECT)!.session!;
    await train(app, token, 'pupil', 'logic');

    const before = Date.now();
    const res = await app.inject({
      method: 'POST',
      url: '/api/training/cancel',
      headers: auth(token),
      payload: { sessionId: running.id },
    });
    expect(res.statusCode).toBe(200);
    const view = res.json<TrainingResponse>();
    expect(view.subjects.find((one) => one.id === OVERSEER_SUBJECT)?.session).toBeNull();
    const moved = view.subjects.find((one) => one.id === 'pupil')!.session!;
    expect(Date.parse(moved.startedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(moved.startedAt)).toBeLessThanOrEqual(Date.now());
    expect(view.sessionsLeft).toBe(TRAININGS_PER_DAY - 1);
  });

  it('refuses a subject nobody on the books answers to', async () => {
    const app = await makeApp();
    const res = await train(app, await signIn(app), 'officer-nobody', 'logic');
    expect(res.statusCode).toBe(404);
  });

  it('refuses an attribute that is not one', async () => {
    const app = await makeApp();
    const res = await train(app, await signIn(app), OVERSEER_SUBJECT, 'marksmanship');
    expect(res.statusCode).toBe(400);
  });

  it('pays the gain out an hour later, once, and persists it', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const before =
      (await board(app, token)).subjects.find((s) => s.id === OVERSEER_SUBJECT)?.attributes
        .cryptography ?? 0;
    await train(app, token, OVERSEER_SUBJECT, 'cryptography');

    // Reach past the clock rather than waiting an hour: the session's own start time is what the
    // settle reads, so backdating it is the same thing to every line of code involved.
    const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('driller')?.id ?? '');
    expect(base).toBeDefined();
    if (!base) return;
    const backdated = {
      ...base.training,
      sessions: base.training.sessions.map((session) => ({
        ...session,
        startedAt: new Date(Date.parse(session.startedAt) - TRAINING_SECONDS * 1000).toISOString(),
      })),
    };
    app.repos.bases.updateTraining(base.id, backdated, base.commanders);

    const after = await board(app, token);
    const overseer = after.subjects.find((s) => s.id === OVERSEER_SUBJECT);
    expect(overseer?.attributes.cryptography).toBe(before + TRAINING_GAIN);
    expect(overseer?.session).toBeNull();
    expect(overseer?.lastAttribute).toBe('cryptography');

    // Read twice: an hour must not pay twice.
    const again = await board(app, token);
    expect(again.subjects.find((s) => s.id === OVERSEER_SUBJECT)?.attributes.cryptography).toBe(
      before + TRAINING_GAIN,
    );
  });

  /**
   * The hour lands on any read, not only on the Training tab's own.
   *
   * `settleTrainingFor` ran on `/training` and `/overseer/me` and nowhere else, so a drill that
   * finished while the player was on another screen stayed unpaid, and every fold that reads the
   * sheet (`crewEffectsFor` on every settle) priced the crew as it was before the hour. Measured
   * off `/me`, which settles the base and never touches the tab.
   */
  it('pays a finished hour out on a read that is not the Training tab', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const overseerBefore = (await board(app, token)).subjects.find(
      (s) => s.id === OVERSEER_SUBJECT,
    );
    const before = overseerBefore?.attributes.cryptography ?? 0;
    await train(app, token, OVERSEER_SUBJECT, 'cryptography');

    const owner = app.repos.users.findByUsername('driller');
    const base = app.repos.bases.findByOwnerId(owner?.id ?? '');
    if (!base || !owner?.overseerId) throw new Error('no base');
    app.repos.bases.updateTraining(
      base.id,
      {
        ...base.training,
        sessions: base.training.sessions.map((session) => ({
          ...session,
          startedAt: new Date(
            Date.parse(session.startedAt) - TRAINING_SECONDS * 1000,
          ).toISOString(),
        })),
      },
      base.commanders,
    );

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: auth(token) });
    expect(me.statusCode).toBe(200);
    expect(app.repos.overseers.findById(owner.overseerId)?.attributes.cryptography).toBe(
      before + TRAINING_GAIN,
    );
    expect(app.repos.bases.findById(base.id)?.training.sessions).toEqual([]);
  });

  it('will not let the same person drill the same thing twice running', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    await train(app, token, OVERSEER_SUBJECT, 'cryptography');

    const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('driller')?.id ?? '');
    if (!base) throw new Error('no base');
    app.repos.bases.updateTraining(base.id, { ...base.training, sessions: [] }, base.commanders);

    const repeat = await train(app, token, OVERSEER_SUBJECT, 'cryptography');
    expect(repeat.statusCode).toBe(409);
    expect(repeat.json<{ error: { message: string } }>().error.message).toBe(
      'Trained that last time',
    );
    // Something else is fine.
    expect((await train(app, token, OVERSEER_SUBJECT, 'logic')).statusCode).toBe(200);
  });

  it('runs out after five in a day', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const username = app.repos.users.findByUsername('driller');
    const base = app.repos.bases.findByOwnerId(username?.id ?? '');
    if (!base) throw new Error('no base');

    // Five officers, so nobody is blocked by the one-session-per-person rule and the only thing
    // that can stop the sixth is the daily allowance.
    const officers = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) =>
      createCommander(`officer-${id}`, `Officer ${id}`, 'master_of_whispers'),
    );
    app.repos.bases.updateCommanders(base.id, officers);

    for (const officer of officers.slice(0, TRAININGS_PER_DAY)) {
      expect((await train(app, token, officer.id, 'logic')).statusCode).toBe(200);
      // One bench: each hour has to finish before the next can start. Backdated, so the next
      // route call settles it, the way "pays the gain out an hour later" reaches past the clock.
      const held = app.repos.bases.findByOwnerId(username?.id ?? '')!;
      app.repos.bases.updateTraining(
        held.id,
        {
          ...held.training,
          sessions: held.training.sessions.map((session) => ({
            ...session,
            startedAt: new Date(
              Date.parse(session.startedAt) - TRAINING_SECONDS * 1000,
            ).toISOString(),
          })),
        },
        held.commanders,
      );
    }
    const sixth = await train(app, token, officers[5]?.id ?? '', 'logic');
    expect(sixth.statusCode).toBe(409);
    expect(sixth.json<{ error: { message: string } }>().error.message).toBe(
      'No sessions left today',
    );
  });

  /**
   * The fold on this response used to be `effectsOfSheet`, the ten attribute channels alone, so
   * every perk-only channel was zero for ever: the district panel quoted the payroll step at full
   * price and greyed a button `POST /bar/payroll` would have taken.
   */
  it('reports the perk channels, not only what the sheet drives', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('driller')?.id ?? '');
    if (!base) throw new Error('no base');
    // Seated: a perk on the bench pays nothing (maintainer, 2026-09-28), so a benched carrier
    // would read zero here whether or not the channel reached the response.
    app.repos.bases.updateCommanders(base.id, [
      createCommander('officer-1', 'Ada Vance', 'fixer', {}, ['ledger_hand'], 0),
    ]);

    const res = await app.inject({ method: 'GET', url: '/api/overseer/me', headers: auth(token) });
    expect(res.statusCode).toBe(200);
    const effects = res.json<{ effects: Record<string, number> }>().effects;
    expect(effects.payrollStepDiscountPercent).toBeGreaterThan(0);
  });

  /**
   * `haulPercent` is the bag the **settle** pays, which `effects` beside it deliberately is not.
   *
   * `effects` is `crewEffectsFor`, the people-only fold, and that is right for what reads it:
   * `CrewEffectsPage` calls itself a ledger of what the people are worth, so folding the district
   * into it would credit thirteen officers with the Pawn Shop.
   *
   * But the board and the deployment screen quote a haul, and `missions/resolve.ts` pays that
   * haul off `standingEffectsFor`. A held Pawn Shop is 15% of bag through `territoryEffectsFor`,
   * and Salvage Drones, the Sally Port and Haulage Rigs are more through `raidLootBonus`: none of
   * it is in the people fold, so both screens promised a smaller bag than the job brought home.
   * `MissionBoard.tsx` carries a comment forbidding exactly that, one channel along, about the
   * granted `picker` marks that had the same bug and got the `marks` field to fix it.
   *
   * The people figure is asserted to be unchanged in the same breath, because a fix that simply
   * pointed the whole response at the standing fold would pass a test that only looked at the bag
   * and would silently rewrite the ledger page.
   */
  it('quotes the haul off held ground, and leaves the people ledger alone', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('driller')?.id ?? '');
    if (!base) throw new Error('no base');

    const read = async (): Promise<{ effects: Record<string, number>; haulPercent: number }> => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/overseer/me',
        headers: auth(token),
      });
      expect(res.statusCode).toBe(200);
      return res.json<{ effects: Record<string, number>; haulPercent: number }>();
    };

    const before = await read();
    // The Pawn Shop: the one location kind whose bonus is `loot_capacity` (`city/locations.ts`).
    const control = app.repos.city.control(PAWN_SHOP);
    if (!control) throw new Error(`fixture: no control row for ${PAWN_SHOP}`);
    app.repos.city.put({ ...control, holder: { kind: 'crew', baseId: base.id }, garrison: {} });
    const after = await read();

    expect(after.haulPercent, 'the Pawn Shop paid nothing into the quoted bag').toBeGreaterThan(
      before.haulPercent,
    );
    expect(
      after.effects.lootCapacityPercent,
      'the people ledger moved when a plot changed hands',
    ).toBe(before.effects.lootCapacityPercent ?? 0);
  });

  /*
   * The medic card prints every point a win is recovered on and the share the fight spends
   * (maintainer, 2026-10-15): the crew's own, which `effects` carries, and the Infirmary's four a
   * level, which it does not. `medicPointsOf` is the one sum the fights read too.
   */
  it('quotes every medic point a win is recovered on, the Infirmary included', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('driller')?.id ?? '');
    if (!base) throw new Error('no base');
    app.repos.bases.updateBuildings(base.id, [
      ...base.buildings.filter((building) => building.kind !== 'infirmary'),
      { id: 'b-infirmary', kind: 'infirmary', level: 10, modifications: [] },
    ]);
    const res = await app.inject({ method: 'GET', url: '/api/overseer/me', headers: auth(token) });
    expect(res.statusCode).toBe(200);
    const read = res.json<{
      effects: Record<string, number>;
      medicPoints: number;
      medicSharePercent: number;
    }>();
    const held = app.repos.bases.findById(base.id)!;
    const points = medicPointsOf(
      standingEffectsFor(app.repos, held).casualtyRecoveryPercent,
      held.buildings,
    );
    expect(points).toBeGreaterThanOrEqual(40);
    expect(read.medicPoints).toBe(points);
    expect(read.medicPoints).toBeGreaterThan(read.effects.casualtyRecoveryPercent ?? 0);
    expect(read.medicSharePercent).toBe(Math.round(casualtyRecoveryShare(points) * 10) / 10);
  });

  it('trains an officer, not only the Overseer', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('driller')?.id ?? '');
    if (!base) throw new Error('no base');
    const officer = createCommander('officer-1', 'Vex', 'salvager', { salvage: 20 });
    app.repos.bases.updateCommanders(base.id, [officer]);

    expect((await train(app, token, officer.id, 'salvage')).statusCode).toBe(200);
    const view = await board(app, token);
    const listed = view.subjects.find((subject) => subject.id === officer.id);
    expect(listed?.role).toBe('Salvager');
    expect(listed?.session?.attribute).toBe('salvage');
  });

  it('has nothing left to teach an attribute already at the ceiling', async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const base = app.repos.bases.findByOwnerId(app.repos.users.findByUsername('driller')?.id ?? '');
    if (!base) throw new Error('no base');
    app.repos.bases.updateCommanders(base.id, [
      createCommander('officer-1', 'Vex', 'salvager', { salvage: MAX_ATTRIBUTE }),
    ]);

    const res = await train(app, token, 'officer-1', 'salvage');
    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: { message: string } }>().error.message).toBe(
      'Nothing left to learn here',
    );
  });
});

describe("the Overseer's own page", () => {
  // No crew sheet since the chair rework (2026-10-04): what the page reads is each working chair's
  // passive and the Overseer's own grade, and the people fold pays nothing off anybody's skills.
  it("answers with the Overseer's grade, the chairs, and what every channel is worth", async () => {
    const app = await makeApp();
    const token = await signIn(app);
    const res = await app.inject({
      method: 'GET',
      url: '/api/overseer/me',
      headers: auth(token),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      overseer: { name: string };
      chairs: unknown[];
      overseerGrade: { mark: string; passive: string };
      effects: Record<string, number>;
    }>();
    expect(body.overseer.name).toContain('Kane');
    expect(body).not.toHaveProperty('crewSheet');
    // Nobody hired yet, so no chair gives anything; the Overseer is graded all the same.
    expect(body.chairs).toEqual([]);
    expect(body.overseerGrade.passive).toMatch(/^Lifts every seated officer by \d+ points?/);
    // The enforcer preset's Intimidation is its highest number, and it no longer reaches the fold.
    expect(body.effects.intimidationFlat).toBe(0);
    expect(body.effects).not.toHaveProperty('roleFit');
  });
});

/**
 * One positive control per channel.
 *
 * Each measures the same call twice: once with a crew that has the driving attribute and once
 * with a crew that does not, and requires the two to differ. A wiring that got dropped passes
 * every other test in the suite and fails exactly these.
 */
describe('an attribute changes an outcome', () => {
  const HOUR = '2026-08-16T12:00:00.000Z';

  function seed(
    repos: Repositories,
    sheet: Record<string, number>,
    perks: readonly string[] = [],
    extra: Commander[] = [],
  ): Base {
    repos.users.insert({ id: 'u', username: 'crew', passwordHash: 'x', createdAt: HOUR });
    const base: Base = {
      id: 'b',
      ownerId: 'u',
      name: 'The Yard',
      districtId: 'neon-docks',
      level: 1,
      isBot: false,
      resources: { ...STARTING_RESOURCES, caps: 50_000, scrap: 50_000, oil: 50_000 },
      economy: startingEconomy(HOUR),
      progression: startingProgression(),
      research: startingResearch(),
      buildings: [{ id: 'n', kind: 'nexus', level: 3, modifications: [] }],
      buildQueue: [],
      army: {},
      musterQueue: [],
      training: startingTraining(HOUR),
      inventory: {},
      fittedUpgrades: [],
      unitLoadouts: {},
      fleet: {},
      commanders: [
        createCommander('o1', 'Spec', 'master_of_whispers', makeAttributes(0, sheet), perks),
        ...extra,
      ],
      createdAt: HOUR,
    };
    repos.bases.insert(base);
    return base;
  }

  /**
   * §B7: a perk on an officer reaches the game, through the same path an attribute does.
   *
   * This is a *server* test rather than another one in `crew/effects.ts`, and the reason is the
   * bug it was written for. The shared fold was correct and its unit tests passed; what was broken
   * was the wiring, because `crewSheetsFor` built every `CrewMember` from an officer's attributes
   * and role and simply never read their perks. The whole hundred-perk book applied to nobody, and
   * it compiled, because the field was optional at the time. It is required now, so that exact
   * mistake is a build error, and this pins the end-to-end path as well.
   */
  it('carries an officer perk from the roster through to the numbers the game runs on', () => {
    const plain = openStack();
    const helped = openStack();
    const plainBase = seed(plain, {});
    // `site_foreman` is +6% build speed, a channel with nothing else feeding it here.
    const helpedBase = seed(helped, {}, ['site_foreman']);

    const flat = queueBuild(plain, {
      base: plainBase,
      structure: 'quarters',
      id: 'q1',
      now: new Date(HOUR),
    });
    const quick = queueBuild(helped, {
      base: helpedBase,
      structure: 'quarters',
      id: 'q2',
      now: new Date(HOUR),
    });
    if (flat.kind !== 'queued' || quick.kind !== 'queued') throw new Error('both should queue');
    expect(quick.entry.durationSeconds, 'the perk book applies to nobody').toBeLessThan(
      flat.entry.durationSeconds,
    );
  });

  // Dexterity on a Master of Whispers bought build speed through the best-of sheet until the chair
  // rework (2026-10-04); a skill reaches the crew through its own chair's passive now, or not at all.
  it('takes no time off a build for Dexterity in a chair that does not build', () => {
    const plain = openStack();
    const skilled = openStack();
    const plainBase = seed(plain, {});
    const flat = queueBuild(plain, {
      base: plainBase,
      structure: 'quarters',
      id: 'q1',
      now: new Date(HOUR),
    });
    const same = queueBuild(skilled, {
      base: seed(skilled, { dexterity: 80 }),
      structure: 'quarters',
      id: 'q2',
      now: new Date(HOUR),
    });
    if (flat.kind !== 'queued' || same.kind !== 'queued') throw new Error('both should queue');
    // A crew with nothing pays the catalogue clock exactly, discount from the Nexus included.
    expect(flat.entry.durationSeconds).toBe(
      buildingBuildSeconds('quarters', 1, plainBase.buildings),
    );
    expect(same.entry.durationSeconds).toBe(flat.entry.durationSeconds);
  });

  it("takes caps off a build for the Engineer's passive, and none for Craft elsewhere", () => {
    const plain = openStack();
    const crafty = openStack();
    const engineered = openStack();
    const plainBase = seed(plain, {});
    const queue = (repos: Repositories, base: Base) => {
      const queued = queueBuild(repos, {
        base,
        structure: 'quarters',
        id: 'q',
        now: new Date(HOUR),
      });
      if (queued.kind !== 'queued') throw new Error('should queue');
      return 50_000 - queued.base.resources.scrap;
    };
    const listed = buildingCost('quarters', 1, plainBase.buildings);
    const paidFull = queue(plain, plainBase);
    expect(paidFull).toBe(listed.scrap ?? 0);
    // Craft on the Master of Whispers: nothing.
    expect(queue(crafty, seed(crafty, { craft: 80 }))).toBe(paidFull);
    // An Engineer flat at 80 is a perfect enough sheet for a real cut, and never free.
    const engineer = createCommander('e1', 'Wright', 'engineer', makeAttributes(80));
    const paidEngineered = queue(engineered, seed(engineered, {}, [], [engineer]));
    expect(paidEngineered).toBeLessThan(paidFull);
    expect(paidEngineered).toBeGreaterThan(0);
  });

  it('takes caps off what an officer asks for, for Authority and Negotiation', () => {
    const sheet = makeAttributes(30);
    expect(askingWage(sheet, 20)).toBeLessThan(askingWage(sheet));
    // Never free, whatever the crew.
    expect(askingWage(sheet, 100)).toBeGreaterThan(0);
    expect(askingWage(sheet, 100)).toBe(askingWage(sheet, MAX_WAGE_DISCOUNT));
  });

  /*
   * Four tests on `blurredCount` were here and went with it (2026-09-22).
   *
   * The free blurred head count is gone: nothing about somebody else's garrison is known now
   * until a spy job has been paid for, so the coarsening function had no caller left. What
   * replaced the property it guarded ("never further from the truth than half a grain") is that
   * a spy report is never wrong at all: it lists bodies that are there or it lists nothing, and
   * `packages/shared/src/spying/spying.test.ts` holds that.
   */

  it('brings some of the dead back for Medicine', () => {
    expect(recoverCasualties({ razors: 10 }, 0)).toEqual({ razors: 10 });
    // Thirty medic points are 22.6% on the curve, so two of ten come back.
    expect(recoverCasualties({ razors: 10 }, 30)).toEqual({ razors: 8 });
    // Never half: a fight is never free.
    expect(recoverCasualties({ razors: 10 }, 500).razors).toBeGreaterThan(5);
  });

  // Strength reached unit offence through the best-of sheet until the chair rework (2026-10-04).
  // A perk still does, which is the control that the fold is read at all.
  it('pays no channel for Strength, while a perk on the same officer still does', () => {
    const repos = openStack();
    const strong = crewEffectsFor(repos, seed(repos, { strength: 80 }));
    expect(strong.unitOffensePercent).toBe(0);
    const drilled = openStack();
    const withPerk = crewEffectsFor(drilled, seed(drilled, { strength: 80 }, ['drill_sergeant']));
    expect(withPerk.unitOffensePercent).toBe(4);
  });

  it('puts no Cryptography or Signals into either spy channel, Overseer or officer', () => {
    const repos = openStack();
    const base = seed(repos, { cryptography: 80, deception: 80, signals: 80, logic: 80 });
    const effects = crewEffectsFor(repos, base);
    expect(effects.intelResistancePercent).toBe(0);
    expect(effects.intelYieldPercent).toBe(0);
  });

  it('holds every resource key it was given', () => {
    // A guard on the fixture rather than on the code: `seed` spends scrap, and a resource key
    // renamed out from under it would make the cost assertions vacuous rather than failing.
    expect(RESOURCE_KEYS).toContain('scrap');
    expect(BUILDING_CATALOG.quarters).toBeDefined();
  });
});

/**
 * §B7: the perks that land on *other people's* sheets.
 *
 * The board's rule, in their words: a flat bonus an officer gives to their own attribute is not a
 * bonus, because the same officer with a higher attribute is the identical crew. So every
 * officer-facing perk reaches everybody on the books except the person carrying it, and the test
 * that matters here is the one that pins the exception.
 *
 * Driven through `crewSheetsFor` rather than through `liftOfficer`, because the bug this replaced
 * was not in the arithmetic. `officer_group` folded correctly into `officerGroupFlat` and the only
 * consumer of that channel read the *ground's* copy and never the crew's, so eight perks in the
 * book moved no number anywhere in the game. Unit tests of the fold all passed throughout.
 */
describe('a perk that lifts the other officers', () => {
  const HOUR = '2026-08-16T12:00:00.000Z';

  function roster(repos: Repositories, officers: Commander[]): Base {
    repos.users.insert({ id: 'u', username: 'lift', passwordHash: 'x', createdAt: HOUR });
    const base: Base = {
      id: 'b',
      ownerId: 'u',
      name: 'The Yard',
      districtId: 'neon-docks',
      level: 1,
      isBot: false,
      resources: { ...STARTING_RESOURCES },
      economy: startingEconomy(HOUR),
      progression: startingProgression(),
      research: startingResearch(),
      buildings: [],
      buildQueue: [],
      army: {},
      musterQueue: [],
      training: startingTraining(HOUR),
      inventory: {},
      fittedUpgrades: [],
      unitLoadouts: {},
      fleet: {},
      commanders: officers,
      createdAt: HOUR,
    };
    repos.bases.insert(base);
    return base;
  }

  /** The perk in the book that lifts one named attribute for the rest of the crew. */
  const teacher = PERK_CATALOG.find((entry) => entry.bonus.kind === 'officer_attribute');
  if (!teacher || teacher.bonus.kind !== 'officer_attribute') {
    throw new Error('no officer_attribute perk in the book');
  }
  const { attribute, flat } = teacher.bonus;

  function sheetOf(repos: Repositories, base: Base, officerId: string) {
    const officer = base.commanders.find((entry) => entry.id === officerId)!;
    const index = base.commanders.indexOf(officer);
    // `crewSheetsFor` puts the Overseer first when there is one; there is not, in this fixture.
    return crewSheetsFor(repos, base)[index]!;
  }

  it('raises the attribute on everybody else', () => {
    const repos = openStack();
    const base = roster(repos, [
      createCommander('teacher', 'Teach', 'master_of_whispers', makeAttributes(20), [teacher.id]),
      createCommander('pupil', 'Pupil', 'trader', makeAttributes(20), []),
    ]);

    expect(sheetOf(repos, base, 'pupil').attributes[attribute]).toBe(20 + flat);
  });

  /** The rule the maintainer asked for, and the whole reason the perk book was reworked. */
  it('does not raise it on the officer carrying it', () => {
    const repos = openStack();
    const base = roster(repos, [
      createCommander('teacher', 'Teach', 'master_of_whispers', makeAttributes(20), [teacher.id]),
      createCommander('pupil', 'Pupil', 'trader', makeAttributes(20), []),
    ]);

    expect(sheetOf(repos, base, 'teacher').attributes[attribute]).toBe(20);
  });

  it('stacks when two officers both carry one', () => {
    const repos = openStack();
    const base = roster(repos, [
      createCommander('one', 'One', 'master_of_whispers', makeAttributes(20), [teacher.id]),
      createCommander('two', 'Two', 'trader', makeAttributes(20), [teacher.id]),
      createCommander('three', 'Three', 'raid_boss', makeAttributes(20), []),
    ]);

    // The two teachers lift each other once each; the third is lifted by both.
    expect(sheetOf(repos, base, 'one').attributes[attribute]).toBe(20 + flat);
    expect(sheetOf(repos, base, 'three').attributes[attribute]).toBe(20 + flat * 2);
  });

  it('leaves a lone officer exactly as they came in', () => {
    const repos = openStack();
    const base = roster(repos, [
      createCommander('alone', 'Alone', 'master_of_whispers', makeAttributes(20), [teacher.id]),
    ]);

    expect(sheetOf(repos, base, 'alone').attributes[attribute]).toBe(20);
  });

  /**
   * The Lab's rungs on the same two channels, which folded into the standing effects and were
   * read by nobody: `crewSheetsFor` took the ground's lift off `territoryEffectsFor` and the perks'
   * off `peerLift`, so nine finished programmes raised a number no sheet ever saw. Measured against
   * the same officer with the rung unfinished, so the number has to move rather than merely exist.
   */
  const lesson = RESEARCH_ITEMS.find((item) => item.payout.bonus?.kind === 'officer_attribute');
  if (!lesson || lesson.payout.bonus?.kind !== 'officer_attribute') {
    throw new Error('no officer_attribute rung in the Lab');
  }
  const seminar = RESEARCH_ITEMS.find((item) => item.payout.bonus?.kind === 'officer_group');
  if (!seminar || seminar.payout.bonus?.kind !== 'officer_group') {
    throw new Error('no officer_group rung in the Lab');
  }
  // Destructured here, like `teacher` above: the narrowing from the two throws does not reach
  // into the `it` closures below.
  const { attribute: taughtAttribute, flat: taughtFlat } = lesson.payout.bonus;
  const { group, flat: lift } = seminar.payout.bonus;

  it('raises one attribute on every officer when the Lab has finished the rung that teaches it', () => {
    const repos = openStack();
    const alone = roster(repos, [
      createCommander('alone', 'Alone', 'master_of_whispers', makeAttributes(20), []),
    ]);
    const taught = { ...alone, research: { active: null, technologies: [lesson.id] } };

    expect(sheetOf(repos, alone, 'alone').attributes[taughtAttribute]).toBe(20);
    expect(sheetOf(repos, taught, 'alone').attributes[taughtAttribute]).toBe(20 + taughtFlat);
  });

  it('raises a whole attribute group on every officer for a group rung', () => {
    const repos = openStack();
    const alone = roster(repos, [
      createCommander('alone', 'Alone', 'master_of_whispers', makeAttributes(20), []),
    ]);
    const taught = { ...alone, research: { active: null, technologies: [seminar.id] } };

    const before = sheetOf(repos, alone, 'alone').attributes;
    const after = sheetOf(repos, taught, 'alone').attributes;
    for (const name of ATTRIBUTES_BY_GROUP[group]) {
      expect(after[name], name).toBe(before[name] + lift);
    }
    // Only that group: an unrelated attribute reads exactly as it did.
    const elsewhere = ATTRIBUTE_NAMES.find((name) => !ATTRIBUTES_BY_GROUP[group].includes(name))!;
    expect(after[elsewhere]).toBe(before[elsewhere]);
  });
});

/**
 * The same lift, paid by the Overseer instead of by another officer.
 *
 * `sig_drillmaster` is the whole of one character: +5 social to every officer on the books, which
 * is roughly double what an ordinary teaching perk pays, because there is one Overseer and they
 * carry it all game. It folded into `officerGroupFlat` and stopped there: the peer lift was built
 * out of `base.commanders` alone and the Overseer is prepended to the sheets afterwards, so the
 * signature moved no number while the profile screen printed it as +5 to officer social skills.
 *
 * The never-lift-yourself rule is untouched by this and is pinned below. The Overseer is not an
 * officer, so nothing here lets them teach themselves.
 */
describe("the Overseer's teaching perk", () => {
  const HOUR = '2026-08-16T12:00:00.000Z';
  const DRILLMASTER = 'sig_drillmaster';

  /** A fixture guard: the assertions below are written against these three numbers. */
  it('is still +5 social to other officers in the book', () => {
    const bonus = findPerk(DRILLMASTER)?.bonus;
    expect(bonus).toEqual({ kind: 'officer_group', group: 'social', flat: 5 });
  });

  function yardWithOverseer(repos: Repositories, officers: Commander[]): Base {
    repos.users.insert({ id: 'u', username: 'drill', passwordHash: 'x', createdAt: HOUR });
    const preset = findOverseerPreset('drillmaster');
    if (!preset) throw new Error('fixture: no drillmaster preset');
    expect(preset.perks).toContain(DRILLMASTER);
    const overseer = overseerFromPreset(preset, 'o');
    repos.overseers.insert({ overseer, userId: 'u', presetId: preset.presetId, createdAt: HOUR });
    repos.users.setOverseerId('u', overseer.id);
    const base: Base = {
      id: 'b',
      ownerId: 'u',
      name: 'The Yard',
      districtId: 'neon-docks',
      level: 1,
      isBot: false,
      resources: { ...STARTING_RESOURCES },
      economy: startingEconomy(HOUR),
      progression: startingProgression(),
      research: startingResearch(),
      buildings: [],
      buildQueue: [],
      army: {},
      musterQueue: [],
      training: startingTraining(HOUR),
      inventory: {},
      fittedUpgrades: [],
      unitLoadouts: {},
      fleet: {},
      commanders: officers,
      createdAt: HOUR,
    };
    repos.bases.insert(base);
    return base;
  }

  /** What the Overseer's own grade puts on an officer in `role` (`overseerLift`, 2026-10-04). */
  function gradeLiftOn(repos: Repositories, role: OfficerRole, officerId: string) {
    const overseer = repos.overseers.findById('o')!;
    return overseerLift(seatPoints(overseer.attributes, 'overseer'), role, officerId);
  }

  it('raises every social attribute on an officer who has never met another officer', () => {
    const repos = openStack();
    const base = yardWithOverseer(repos, [
      createCommander('alone', 'Alone', 'master_of_whispers', makeAttributes(20), []),
    ]);

    // Sheet order is the Overseer, then the officers. The Overseer's grade lifts the officer's
    // irreplaceable and essential skills on top (2026-10-04), so it is counted in by name.
    const sheet = crewSheetsFor(repos, base)[1]!;
    const grade = gradeLiftOn(repos, 'master_of_whispers', 'alone');
    for (const name of ATTRIBUTES_BY_GROUP.social) {
      expect(sheet.attributes[name], name).toBe(25 + (grade[name] ?? 0));
    }
    const elsewhere = ATTRIBUTE_NAMES.find(
      (name) => !ATTRIBUTES_BY_GROUP.social.includes(name) && grade[name] === undefined,
    )!;
    expect(sheet.attributes[elsewhere]).toBe(20);
  });

  it('does not lift the Overseer, who is the one carrying it', () => {
    const repos = openStack();
    const base = yardWithOverseer(repos, [
      createCommander('alone', 'Alone', 'master_of_whispers', makeAttributes(20), []),
    ]);

    const overseer = repos.overseers.findById('o')!;
    const sheet = crewSheetsFor(repos, base)[0]!;
    for (const name of ATTRIBUTES_BY_GROUP.social) {
      expect(sheet.attributes[name], name).toBe(overseer.attributes[name]);
    }
  });

  it('stacks with an officer teaching the same group', () => {
    const repos = openStack();
    // House Host is the other social group-teacher in the book, at +3, so a pupil standing
    // between the two reads 28 and neither source alone can produce that number.
    const host = findPerk('house_host')?.bonus;
    expect(host).toEqual({ kind: 'officer_group', group: 'social', flat: 3 });
    const base = yardWithOverseer(repos, [
      createCommander('teacher', 'Teach', 'master_of_whispers', makeAttributes(20), ['house_host']),
      createCommander('pupil', 'Pupil', 'trader', makeAttributes(20), []),
    ]);

    const pupil = crewSheetsFor(repos, base)[2]!;
    const grade = gradeLiftOn(repos, 'trader', 'pupil');
    for (const name of ATTRIBUTES_BY_GROUP.social) {
      expect(pupil.attributes[name], name).toBe(28 + (grade[name] ?? 0));
    }
  });

  /**
   * The card has to be able to say whose the points are (maintainer request, 2026-09-16).
   *
   * "20 with a line at 20 and +2 from the Overseer on hover" is only possible if the sources arrive
   * named. A merged fold knows the total and not the author, so the receipt is built alongside the
   * arithmetic rather than reconstructed from it, and this is the test that it names the right
   * people: the Overseer by their own name, a teaching officer by theirs.
   */
  it('names who lifted whom, so the card can print the receipt', () => {
    const repos = openStack();
    const base = yardWithOverseer(repos, [
      createCommander('teacher', 'Teach', 'master_of_whispers', makeAttributes(20), ['house_host']),
      createCommander('pupil', 'Pupil', 'trader', makeAttributes(20), []),
    ]);
    const overseer = repos.overseers.findById('o')!;

    const pupil = base.commanders.find((one) => one.id === 'pupil')!;
    const { attributes, lift } = liftedOfficerSheet(pupil, officerLiftRoom(repos, base));

    const leadership = lift.filter((one) => one.attribute === 'leadership');
    expect(attributes.leadership).toBe(28);
    expect(leadership.map((one) => `${one.from} ${one.amount}`).sort()).toEqual(
      [`${overseer.name} 5`, 'Teach 3'].sort(),
    );
    // The pupil's own perks never appear: a perk that lifted the card it is printed on is a
    // different number, not a bonus.
    expect(lift.every((one) => one.from !== 'Pupil')).toBe(true);
    // ...and a receipt that does not add up to the figure above it is worse than none.
    expect(pupil.attributes.leadership + leadership.reduce((sum, one) => sum + one.amount, 0)).toBe(
      attributes.leadership,
    );
  });

  /**
   * §B7: nobody else may be the larger half of a figure (maintainer request, 2026-09-16).
   *
   * Measured against the shipped catalogues before the cap went in: teaching perks, the Lab's
   * people rungs and a held Chapel all pay into the same few attributes, and a crew that had signed
   * every teacher in the book could put about thirty points onto one mental attribute. A tenth of
   * the scale is the ceiling now, and the receipt is trimmed to what actually landed rather than to
   * what was offered.
   */
  it('caps what the room can add, and reports only what landed', () => {
    const repos = openStack();
    // Six teachers of the same group, which no ordinary crew assembles and every late one could.
    const teachers = ['house_host', 'the_connector', 'sig_drillmaster'];
    const crowd = [
      createCommander('a', 'A', 'master_of_whispers', makeAttributes(20), [teachers[0]!]),
      createCommander('b', 'B', 'trader', makeAttributes(20), [teachers[1]!]),
      createCommander('c', 'C', 'raid_boss', makeAttributes(20), [teachers[0]!]),
      createCommander('d', 'D', 'cartographer', makeAttributes(20), [teachers[1]!]),
      createCommander('pupil', 'Pupil', 'professor', makeAttributes(20), []),
    ];
    const base = yardWithOverseer(repos, crowd);

    const pupil = crowd.find((one) => one.id === 'pupil')!;
    const { attributes, lift } = liftedOfficerSheet(pupil, officerLiftRoom(repos, base));

    const gained = attributes.leadership - pupil.attributes.leadership;
    expect(gained, 'four teachers and a Drillmaster ran past the ceiling').toBe(MAX_OFFICER_LIFT);
    expect(
      lift
        .filter((one) => one.attribute === 'leadership')
        .reduce((sum, one) => sum + one.amount, 0),
      'the receipt promised more than the bar shows',
    ).toBe(gained);
  });
});

/**
 * §C2: the bench, and what somebody on it is worth (maintainer request).
 *
 * The Bar turns over at midnight and a good sheet walks away, so the pressure to sign is real and
 * the pressure to have already decided which chair was artificial. The bench removes the second
 * without removing the first: sign them now, seat them later, and pay for the delay with
 * everything they would have contributed meanwhile, which is all of it (maintainer, 2026-09-28).
 */
describe('the bench', () => {
  const HOUR = '2026-08-16T12:00:00.000Z';

  function roster(repos: Repositories, officers: Commander[]): Base {
    repos.users.insert({ id: 'u', username: 'bench', passwordHash: 'x', createdAt: HOUR });
    const base: Base = {
      id: 'b',
      ownerId: 'u',
      name: 'The Yard',
      districtId: 'neon-docks',
      level: 1,
      isBot: false,
      resources: { ...STARTING_RESOURCES },
      economy: startingEconomy(HOUR),
      progression: startingProgression(),
      research: startingResearch(),
      buildings: [],
      buildQueue: [],
      army: {},
      musterQueue: [],
      training: startingTraining(HOUR),
      inventory: {},
      fittedUpgrades: [],
      unitLoadouts: {},
      fleet: {},
      commanders: officers,
      createdAt: HOUR,
    };
    repos.bases.insert(base);
    return base;
  }

  /**
   * The bench is worth nothing (maintainer, 2026-09-28).
   *
   * An officer is unusable until seated, so the fold leaves them out entirely. Asserted through
   * the chair's passive (2026-10-04), with the same person seated as the positive control: without
   * it an empty fold would pass for one that had stopped reading anybody.
   */
  it('pays somebody with no chair nothing, and the same person seated something', () => {
    const benchRepos = openStack();
    const benched = crewEffectsFor(
      benchRepos,
      roster(benchRepos, [createCommander('x', 'X', null, makeAttributes(40), [])]),
    );
    const seatRepos = openStack();
    const seated = crewEffectsFor(
      seatRepos,
      roster(seatRepos, [createCommander('x', 'X', 'fixer', makeAttributes(40), [])]),
    );

    expect(benched.chairPoints).toEqual({});
    expect(chairPassiveOf(benched, 'fixer', 'payroll')).toBe(0);
    expect(chairPassiveOf(seated, 'fixer', 'payroll')).toBeGreaterThan(0);
  });

  /**
   * Their own perks are off too. They used to apply in full from the bench, on the grounds that a
   * perk is something a person brought rather than something their chair does; the ruling makes no
   * such exception. Read on `crewEffectsFor`, the fold production and costs are paid through.
   */
  it('applies no perk of theirs until they are seated', () => {
    const perk = PERK_CATALOG.find((entry) => entry.bonus.kind === 'production');
    if (!perk || perk.bonus.kind !== 'production') throw new Error('no such perk');

    const effectsWith = (role: Commander['role'], perks: string[]) => {
      const repos = openStack();
      const base = roster(repos, [createCommander('x', 'X', role, makeAttributes(0), perks)]);
      return crewEffectsFor(repos, base).productionPercent;
    };

    const none = effectsWith('master_of_whispers', []);
    expect(effectsWith(null, [perk.id])).toBe(none);
    expect(effectsWith('master_of_whispers', [perk.id])).toBe(none + perk.bonus.percent);
  });

  /**
   * Nor do they lift the people around them. A teacher on the bench teaches nobody; the same
   * teacher in a chair is the positive control.
   */
  it('does not lift the other officers from the bench', () => {
    const teacher = PERK_CATALOG.find((entry) => entry.bonus.kind === 'officer_attribute');
    if (!teacher || teacher.bonus.kind !== 'officer_attribute') throw new Error('no such perk');
    const { attribute, flat } = teacher.bonus;

    const whisperSheet = (teacherRole: Commander['role']) => {
      const repos = openStack();
      const base = roster(repos, [
        createCommander('teacher', 'Teach', teacherRole, makeAttributes(20), [teacher.id]),
        createCommander('seated', 'Seat', 'master_of_whispers', makeAttributes(20), []),
      ]);
      return crewSheetsFor(repos, base).find((member) => member.role === 'master_of_whispers')!
        .attributes;
    };

    const alone = openStack();
    const unlifted = crewSheetsFor(
      alone,
      roster(alone, [
        createCommander('seated', 'Seat', 'master_of_whispers', makeAttributes(20), []),
      ]),
    )[0]!.attributes;

    expect(whisperSheet(null)[attribute]).toBe(unlifted[attribute]);
    expect(whisperSheet('salvager')[attribute]).toBe(unlifted[attribute] + flat);
  });

  /** A chair holds one person. The bench holds everybody you have not placed. */
  it('holds as many people as have been signed', () => {
    const repos = openStack();
    const base = roster(repos, [
      createCommander('one', 'One', null, makeAttributes(20), []),
      createCommander('two', 'Two', null, makeAttributes(20), []),
      createCommander('three', 'Three', null, makeAttributes(20), []),
    ]);

    // On the books, all three, and in the fold, none of them.
    expect(base.commanders).toHaveLength(3);
    expect(crewSheetsFor(repos, base)).toHaveLength(0);
    expect(seatedRoles(base.commanders)).toEqual([]);
  });
});

/**
 * §B7: the Gate reaches the fight.
 *
 * Written at integration, because the two halves of this were built by different people and the
 * seam between them is exactly where a bonus stops applying. `gateDefensePercent` was authored,
 * levelled, and unit-tested against the building catalogue, and `standingEffectsFor` is the only
 * path from a district into `battle/effects.ts`. Until these two lines existed the Gate's whole
 * percentage was computed correctly and thrown away, which is the same failure the eight
 * `officer_group` perks shipped with: a channel with no consumer.
 *
 * Asserted through the funnel rather than on the helper, for that reason. The helper's own tests
 * pass either way.
 */
describe('the Gate, from the district into a fight', () => {
  const HOUR = '2026-08-16T12:00:00.000Z';

  function withGateAt(level: number): { repos: Repositories; base: Base } {
    const repos = openStack();
    repos.users.insert({ id: 'u', username: 'gate', passwordHash: 'x', createdAt: HOUR });
    const base: Base = {
      id: 'b',
      ownerId: 'u',
      name: 'The Yard',
      districtId: 'neon-docks',
      level: 1,
      isBot: false,
      resources: { ...STARTING_RESOURCES },
      economy: startingEconomy(HOUR),
      progression: startingProgression(),
      research: startingResearch(),
      buildings: level === 0 ? [] : [{ id: 'g', kind: 'gate', level, modifications: [] }],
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

  it('puts a raised Gate on the channel the battle engine reads', () => {
    const none = withGateAt(0);
    const raised = withGateAt(6);

    const without = standingEffectsFor(none.repos, none.base).gatePercent;
    const with6 = standingEffectsFor(raised.repos, raised.base).gatePercent;

    expect(with6).toBeGreaterThan(without);
  });

  it('is worth more the higher it is raised', () => {
    const low = withGateAt(2);
    const high = withGateAt(10);

    expect(standingEffectsFor(high.repos, high.base).gatePercent).toBeGreaterThan(
      standingEffectsFor(low.repos, low.base).gatePercent,
    );
  });

  /** The other half of §B7: a raised Gate is a district that is harder to read. */
  it('makes the district harder to spy on', () => {
    const none = withGateAt(0);
    const raised = withGateAt(6);

    expect(standingEffectsFor(raised.repos, raised.base).intelResistancePercent).toBeGreaterThan(
      standingEffectsFor(none.repos, none.base).intelResistancePercent,
    );
  });
});
