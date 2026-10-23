import {
  FOUND_FACTION_PLAYER_LEVEL,
  DECLARE_INFAMY_COST,
  declarationWindow,
  randomBadge,
  type BattleTarget,
  type FactionResponse,
} from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, runMigrations, type AppDatabase } from '../db/index.js';
import { settleMovements } from '../battle/movement.js';
import {
  closeWorlds,
  declare as declareIn,
  faction as seatFaction,
  holdPlot,
  makeWorld,
  register as registerIn,
} from '../testing/fight-world.js';
import { chooseOverseer } from '../testing/overseer.js';

/**
 * Which side the faction screen says an ally is on, and what it is allowed to count.
 *
 * Membership of a fight was tested against a deployment row on *either* side, and then the side was
 * derived from "is this member the declarer" alone. So an ally who reinforced somebody else's
 * attack, which is the whole point of the reinforcement feature, was listed as **defending**, and
 * `committed` was then summed over the enemy's rows: the other side's exact deployed strength,
 * perimeter included, handed to everybody in the faction as an integer. The battle board blurs that
 * number through `observedForceSize` with the holder's counter-intel weighed against the reader's
 * own, and for an NPC muster it is otherwise unobservable at all.
 */

const instances: { app: FastifyInstance; db: AppDatabase }[] = [];

afterEach(async () => {
  for (const { app, db } of instances.splice(0)) {
    await app.close();
    db.close();
  }
});
afterEach(closeWorlds);

const auth = (token: string): { authorization: string } => ({ authorization: `Bearer ${token}` });

async function register(app: FastifyInstance, username: string) {
  const registered = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'hunter2pass' },
  });
  const token = registered.json<{ token: string }>().token;
  const chosen = await chooseOverseer(app, token);
  const userId = registered.json<{ user: { id: string } }>().user.id;
  const baseId = chosen.json<{ base: { id: string } }>().base.id;
  const base = app.repos.bases.findById(baseId);
  if (!base) throw new Error('no base');
  // §D7: calling a fight costs infamy and nobody starts with any. Fixture money, enough for every
  // call this file makes.
  const purse = app.repos.bases.findById(baseId)!.economy;
  app.repos.bases.updateEconomy(baseId, { ...purse, infamy: DECLARE_INFAMY_COST * 8 });

  app.repos.bases.updateProgression(baseId, FOUND_FACTION_PLAYER_LEVEL, base.progression);
  app.repos.bases.updateBuildings(
    baseId,
    base.buildings.map((building) =>
      building.kind === 'nexus' ? { ...building, level: 5 } : building,
    ),
  );
  app.repos.bases.updateArmy(baseId, { razors: 40 }, []);
  return { token, userId, baseId };
}

describe('an ally who reinforced somebody else’s attack', () => {
  it('is listed as attacking, and the screen counts their own side', async () => {
    const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
    const db = openDatabase(config.databasePath);
    runMigrations(db);
    const app = await buildApp({ config, db, logger: false });
    instances.push({ app, db });

    const declarer = await register(app, 'the_declarer');
    const helper = await register(app, 'the_helper');
    const watcher = await register(app, 'the_watcher');
    app.repos.users.updateProfile(helper.userId, { displayName: 'Helper' });

    // All three at one table: reinforcing somebody's fight is what a faction is for.
    const founded = await app.inject({
      method: 'POST',
      url: '/api/factions',
      headers: auth(declarer.token),
      payload: { name: 'The Ninth Street Crew', badge: randomBadge(3), blurb: '' },
    });
    expect(founded.statusCode, founded.body.slice(0, 200)).toBe(200);
    for (const [username, joiner] of [
      ['the_helper', helper],
      ['the_watcher', watcher],
    ] as const) {
      await app.inject({
        method: 'POST',
        url: '/api/factions/invite',
        headers: auth(declarer.token),
        payload: { username },
      });
      const screen = await app.inject({
        method: 'GET',
        url: '/api/factions',
        headers: auth(joiner.token),
      });
      const inviteId = screen.json<FactionResponse>().invites[0]?.id;
      if (!inviteId) throw new Error(`fixture: no invitation for ${username}`);
      await app.inject({
        method: 'POST',
        url: '/api/factions/answer',
        headers: auth(joiner.token),
        payload: { inviteId, accept: true },
      });
    }

    /*
     * Somebody else's attack, on ground held by nobody in the faction.
     *
     * Chrome Row since the 2026-09-19 re-cut: the Steelbelt is the Combine's now and a district
     * held end to end is shut, which leaves a gate fight as the only legal call there. Any open
     * location fight does for this test, and Chrome Row's squatted half is one.
     */
    const target: BattleTarget = {
      kind: 'location',
      districtId: 'chrome-row',
      locationId: 'chrome-row-courtroom',
    };
    const declared = await app.inject({
      method: 'POST',
      url: '/api/battles/declare',
      headers: auth(declarer.token),
      payload: { target, scheduledFor: declarationWindow(new Date()).earliest.toISOString() },
    });
    expect(declared.statusCode, declared.body.slice(0, 300)).toBe(200);
    const battleId = app.repos.sieges.pending()[0]?.id;
    if (!battleId) throw new Error('fixture: no battle');

    // The helper joins the attack, which is the case the whole feature exists for.
    const deployed = await app.inject({
      method: 'POST',
      url: '/api/factions/reinforce',
      headers: auth(helper.token),
      payload: { battleId, army: { razors: 6 } },
    });
    expect(deployed.statusCode, deployed.body.slice(0, 300)).toBe(200);

    // Put both columns on the ground: reinforcements walk, so a deployment row is empty until they
    // land, and this test is about what the *screen* counts rather than about the march.
    const column = app.repos.movements.forBattle(battleId)[0];
    if (!column) throw new Error('fixture: the reinforcement never set out');
    settleMovements(app.repos, new Date(Date.parse(column.arrivesAt) + 1000));
    const defence = app.repos.sieges.side(battleId, 'defender')[0];
    if (!defence) throw new Error('fixture: no defender row');
    app.repos.sieges.putDeployment({ ...defence, army: { razors: 13 } });

    const sizeOf = (side: 'attacker' | 'defender') =>
      app.repos.sieges
        .side(battleId, side)
        .reduce(
          (total, row) => total + Object.values(row.army).reduce((n, count) => n + (count ?? 0), 0),
          0,
        );
    // The precondition that makes the two answers distinguishable: the two sides differ, so a
    // `committed` taken off the wrong one is visible rather than a coincidence.
    expect(sizeOf('attacker'), 'fixture: nobody joined the attack').toBeGreaterThan(0);
    expect(sizeOf('defender')).not.toBe(sizeOf('attacker'));

    const fightsOn = async (reader: { token: string }) =>
      (await app.inject({ method: 'GET', url: '/api/factions', headers: auth(reader.token) }))
        .json<FactionResponse>()
        .battles.filter((row) => row.battleId === battleId);

    // Both allies are in this fight, and it is listed once, under the mate who called it
    // (maintainer, 2026-10-06): a row each counted the fight twice in the room.
    expect((await fightsOn(watcher)).map((row) => row.memberUserId)).toEqual([declarer.userId]);

    // The declarer reads their own call off the Battles screen, so here it is the helper's row.
    const rows = await fightsOn(declarer);
    expect(rows.map((row) => row.memberUserId)).toEqual([helper.userId]);
    const listed = rows[0];
    if (!listed) throw new Error('the reinforcing ally is not on the faction screen');

    expect(listed.side).toBe('attacker');
    // Counted off the ally's own side. Taken off the other one this is the enemy's exact deployed
    // strength, which is the number the battle board deliberately blurs.
    expect(listed.committed).toBe(sizeOf('attacker'));
    expect(listed.committed).not.toBe(sizeOf('defender'));
    // By the name they go by, as the room prints them (bug pass, 2026-10-06).
    expect(listed.memberName).toBe('Helper');
    /*
     * The room's log keeps the call and the help when they happened (maintainer, 2026-10-06), not
     * at the mark, and help is the reader's own: the watcher sees the call and nobody's column.
     */
    const logOf = async (reader: { token: string }) =>
      (await app.inject({ method: 'GET', url: '/api/factions', headers: auth(reader.token) }))
        .json<FactionResponse>()
        .log.map((entry) => ({ kind: entry.kind, userId: entry.userId, units: entry.units }));
    const scheduledFor = app.repos.sieges.find(battleId)!.scheduledFor;
    const helperLog = await logOf(helper);
    expect(helperLog).toEqual([
      { kind: 'help', userId: helper.userId, units: 6 },
      { kind: 'fight', userId: declarer.userId, units: 0 },
    ]);
    expect(await logOf(watcher)).toEqual([{ kind: 'fight', userId: declarer.userId, units: 0 }]);
    const stamped = (
      await app.inject({ method: 'GET', url: '/api/factions', headers: auth(watcher.token) })
    ).json<FactionResponse>().log[0]!.at;
    expect(Date.parse(stamped)).toBeLessThan(Date.parse(scheduledFor));
  });
});

/**
 * A fight between two of the table's own (bug pass, 2026-09-28).
 *
 * Each member's side was listed with its committed strength whatever side the reader was on. So
 * the member who called the fight read the defender's line off the faction page, ring included,
 * and a third member, who fights for neither (`alignmentReader`), read both.
 */
describe('a fight inside the faction', () => {
  it("shows nobody the other side's strength", async () => {
    const world = await makeWorld('attacker');
    const caller = await registerIn(world, 'caller', { razors: 5 });
    const holder = await registerIn(world, 'holder', { razors: 40 });
    const bystander = await registerIn(world, 'bystander');
    const outsider = await registerIn(world, 'outsider', { razors: 5 });
    seatFaction(world, 'f1', [caller, holder, bystander]);
    holdPlot(world, holder, { razors: 3 });
    const battleId = await declareIn(world, caller);
    const row = world.app.repos.sieges.deployment(battleId, 'defender', holder.baseId)!;
    world.app.repos.sieges.putDeployment({
      ...row,
      army: { razors: 17 },
      perimeter: { razors: 9 },
    });
    // The control: an outsider's call on the holder's gate, which the whole table defends.
    const home = world.app.repos.bases.findById(holder.baseId)!.districtId;
    const defended = await declareIn(world, outsider, { kind: 'gate', districtId: home });

    const listed = async (reader: typeof caller) =>
      (
        await world.app.inject({
          method: 'GET',
          url: '/api/factions',
          headers: { authorization: `Bearer ${reader.token}` },
        })
      )
        .json<FactionResponse>()
        .battles.map((battle) => ({ battleId: battle.battleId, side: battle.side }));

    const theirs = [{ battleId: defended, side: 'defender' }];
    expect(await listed(caller)).toEqual(theirs);
    expect(await listed(bystander)).toEqual(theirs);
  });
});

/**
 * "What we field" is the whole table, the reader included.
 *
 * The projection left the reader out, on the grounds that the question was "who could help me".
 * The window it feeds is titled for the whole table, and a leader opening it found everybody's
 * units but their own.
 */
describe('what the table fields', () => {
  it('lists the reader’s own crew beside everybody else’s', async () => {
    const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
    const db = openDatabase(config.databasePath);
    runMigrations(db);
    const app = await buildApp({ config, db, logger: false });
    instances.push({ app, db });

    const leader = await register(app, 'the_leader');
    const mate = await register(app, 'the_mate');
    const founded = await app.inject({
      method: 'POST',
      url: '/api/factions',
      headers: auth(leader.token),
      payload: { name: 'The Ninth Street Crew', badge: randomBadge(5), blurb: '' },
    });
    expect(founded.statusCode, founded.body.slice(0, 200)).toBe(200);
    await app.inject({
      method: 'POST',
      url: '/api/factions/invite',
      headers: auth(leader.token),
      payload: { username: 'the_mate' },
    });
    const asked = await app.inject({
      method: 'GET',
      url: '/api/factions',
      headers: auth(mate.token),
    });
    const inviteId = asked.json<FactionResponse>().invites[0]?.id;
    if (!inviteId) throw new Error('fixture: no invitation for the mate');
    await app.inject({
      method: 'POST',
      url: '/api/factions/answer',
      headers: auth(mate.token),
      payload: { inviteId, accept: true },
    });

    const screen = await app.inject({
      method: 'GET',
      url: '/api/factions',
      headers: auth(leader.token),
    });
    const armies = screen.json<FactionResponse>().armies;
    expect(armies.map((entry) => entry.memberUserId).sort()).toEqual(
      [leader.userId, mate.userId].sort(),
    );
    // The reader's row is their real roster, not a placeholder.
    expect(armies.find((entry) => entry.memberUserId === leader.userId)?.army).toEqual({
      razors: 40,
    });
  });

  // Bug pass, 2026-10-02: the table printed login names where every other screen prints the name a
  // player goes by. The login name stays on the row for addressing and the seat order.
  it('names each member by the name they go by, and keeps the login name beside it', async () => {
    const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
    const db = openDatabase(config.databasePath);
    runMigrations(db);
    const app = await buildApp({ config, db, logger: false });
    instances.push({ app, db });

    const leader = await register(app, 'vex_1987');
    app.repos.users.updateProfile(leader.userId, { displayName: 'Vex' });
    const founded = await app.inject({
      method: 'POST',
      url: '/api/factions',
      headers: auth(leader.token),
      payload: { name: 'The Ninth Street Crew', badge: randomBadge(5), blurb: '' },
    });
    expect(founded.statusCode, founded.body.slice(0, 200)).toBe(200);

    const screen = await app.inject({
      method: 'GET',
      url: '/api/factions',
      headers: auth(leader.token),
    });
    const me = screen.json<FactionResponse>().members.find((one) => one.userId === leader.userId);
    expect(me?.displayName).toBe('Vex');
    expect(me?.username).toBe('vex_1987');
    // ...and the armies window the same way (bug pass, 2026-10-06): it printed the login, so one
    // person had two names on one screen.
    const army = screen
      .json<FactionResponse>()
      .armies.find((one) => one.memberUserId === leader.userId);
    expect(army?.memberName).toBe('Vex');
  });
});
