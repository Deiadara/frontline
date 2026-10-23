/**
 * The Gate is worth what the Gate is worth, once.
 *
 * Two separate fixes put the same structure into the same channel and neither knew about the
 * other. `withGate` in `battle/resolve.ts` was written when `districtDefense` was "computed and
 * read by nothing", and it adds that **rating** straight into `defensePercent`. §B7 then added
 * `gateDefensePercent`, a real percentage per level, into `standingEffectsFor` on the same grounds
 * ("the percentage existed, had tests, and never reached `battle/effects.ts`"). Both are live, so a
 * defending crew carried its Gate twice: 2.5 points a level from one and 6 a level from the other,
 * with the `defense_percent` modifications counted once as points and again as a multiplier inside
 * the rating.
 *
 * The two are not even the same quantity. `districtDefense` is the flat "what a raider has to beat"
 * figure the structure dialog prints with no percent sign on it (`features/base/bonus.ts`);
 * `gateDefensePercent` is the percentage the fight is meant to read, and it is the one the battle
 * page quotes back to the player (`battle/view.ts`).
 *
 * Measured on the slope rather than on one absolute number: raising the Gate by four levels must
 * move the defender's `defensePercent` by exactly what four levels of `gateDefensePercent` are
 * worth. An absolute assertion would have to restate the whole fold (the crew's Strategy, the
 * ground, the table) and would go green the moment any of those moved.
 */
import {
  DECLARE_INFAMY_COST,
  GATE_DEFENSE_PERCENT_PER_LEVEL,
  declarationWindow,
  findDistrict,
  findModification,
  gateDefensePercent,
  skirmishOutcome,
  type BattleTarget,
  type BattlesResponse,
  type Building,
  type SkirmishEngine,
  type SkirmishInput,
} from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase, runMigrations, type AppDatabase } from '../db/index.js';
import { settleBattles } from './resolve.js';
import { chooseOverseer, pinOverseer } from '../testing/overseer.js';

const instances: { app: FastifyInstance; db: AppDatabase }[] = [];
afterEach(async () => {
  for (const { app, db } of instances.splice(0)) {
    await app.close();
    db.close();
  }
});

const auth = (token: string): { authorization: string } => ({ authorization: `Bearer ${token}` });

/** The plot the victim is moved onto: a crew cannot raid the district it lives in. */
const HOME = 'ashen-terraces';
const GATE: BattleTarget = { kind: 'gate', districtId: HOME };

/** Records what the engine was asked to resolve. Who wins is not what this file is about. */
function spy(): { engine: SkirmishEngine; seen: SkirmishInput[] } {
  const seen: SkirmishInput[] = [];
  return {
    seen,
    engine: {
      resolve: (input) => {
        seen.push(input);
        return skirmishOutcome({ winner: 'attacker', log: ['decided'] });
      },
    },
  };
}

interface World {
  app: FastifyInstance;
  db: AppDatabase;
  raiderToken: string;
  raiderBaseId: string;
  victimBaseId: string;
  seen: SkirmishInput[];
}

async function register(
  app: FastifyInstance,
  username: string,
): Promise<{ token: string; baseId: string }> {
  const registered = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'hunter2pass' },
  });
  const token = registered.json<{ token: string }>().token;
  const chosen = await chooseOverseer(app, token);
  expect(chosen.statusCode, chosen.body.slice(0, 200)).toBe(201);
  // The measurement is a subtraction across two worlds, so both crews have to be the same person:
  // a signature perk on one side and not the other lands in the difference as if it were the Gate.
  pinOverseer(app, token);
  const baseId = chosen.json<{ base: { id: string } }>().base.id;
  // §D7: calling a fight costs infamy and nobody starts with any. Fixture money, enough for every
  // call this file makes.
  const purse = app.repos.bases.findById(baseId)!.economy;
  app.repos.bases.updateEconomy(baseId, { ...purse, infamy: DECLARE_INFAMY_COST * 8 });
  return { token, baseId };
}

async function makeWorld(): Promise<World> {
  const config = loadConfig({ DATABASE_PATH: ':memory:', JWT_SECRET: 'test-secret' });
  const db = openDatabase(config.databasePath);
  runMigrations(db);
  const { engine, seen } = spy();
  const app = await buildApp({ config, db, skirmishEngine: engine, logger: false });
  instances.push({ app, db });

  const raider = await register(app, 'raider');
  const victim = await register(app, 'victim');
  db.prepare('UPDATE bases SET district_id = ? WHERE id = ?').run(HOME, victim.baseId);

  return {
    app,
    db,
    raiderToken: raider.token,
    raiderBaseId: raider.baseId,
    victimBaseId: victim.baseId,
    seen,
  };
}

/** The victim's structures, with a Gate standing at `level` and nothing else changed. */
function raiseGate(world: World, level: number): readonly Building[] {
  const base = world.app.repos.bases.findById(world.victimBaseId);
  if (!base) throw new Error('fixture error: no victim base');
  const without = base.buildings.filter((building) => building.kind !== 'gate');
  const buildings: Building[] =
    level <= 0
      ? without
      : [...without, { id: 'gate-under-test', kind: 'gate', level, modifications: [] }];
  world.app.repos.bases.updateBuildings(world.victimBaseId, buildings);
  return buildings;
}

/** Calls the fight at the victim's door, sends a squad, drags the mark back and settles it. */
async function fightAtTheGate(world: World): Promise<void> {
  const declared = await world.app.inject({
    method: 'POST',
    url: '/api/battles/declare',
    headers: auth(world.raiderToken),
    payload: { target: GATE, scheduledFor: declarationWindow(new Date()).earliest.toISOString() },
  });
  expect(declared.statusCode, declared.body.slice(0, 200)).toBe(200);

  const board = await world.app.inject({
    method: 'GET',
    url: '/api/battles',
    headers: auth(world.raiderToken),
  });
  const view = board.json<BattlesResponse>().coming[0];
  if (!view) throw new Error('expected a declared battle');

  await world.app.inject({
    method: 'POST',
    url: '/api/battles/deploy',
    headers: auth(world.raiderToken),
    payload: { battleId: view.battle.id, changes: { razors: 4 }, perimeterChanges: {} },
  });
  world.db
    .prepare('UPDATE scheduled_battles SET scheduled_for = ? WHERE resolved_at IS NULL')
    .run(new Date(Date.now() - 60_000).toISOString());
  settleBattles(world.app.repos, world.app.skirmishEngine, new Date());
}

/** The defence the engine was handed for the crew holding the door. */
async function defenceWithGateAt(level: number): Promise<number> {
  const world = await makeWorld();
  raiseGate(world, level);
  await fightAtTheGate(world);
  const handed = world.seen[0]?.defenderTerritory?.gatePercent;
  expect(handed, 'the defender must have reached the engine with a fold').toBeDefined();
  return handed ?? 0;
}

const GATE_LEVEL = 4;
/** An armour card that fits anywhere a wall does. */
const CARD = 'gate_interlocking_bulwarks';

describe('a Gate a crew is defending behind', () => {
  it('lands on the engine once, at the rate the battle page quotes', async () => {
    const bare = await defenceWithGateAt(0);
    const walled = await defenceWithGateAt(GATE_LEVEL);

    // What the player is told the Gate is worth (`battle/view.ts` sends exactly this figure).
    const quoted = gateDefensePercent([
      { id: 'gate-under-test', kind: 'gate', level: GATE_LEVEL, modifications: [] },
    ]);
    expect(quoted).toBeCloseTo(GATE_LEVEL * GATE_DEFENSE_PERCENT_PER_LEVEL, 6);
    expect(walled - bare).toBeCloseTo(quoted, 6);
  });

  /*
   * What an armour card's "+N% Gate defense" means (wiring audit, 2026-10-01): bolted into any
   * structure, it reaches a fight at the crew's gate on the Gate's own term, once, at its printed
   * number, and leaves the "holding your ground" channel alone.
   */
  it('carries an armour card bolted in another structure on the Gate term, once', async () => {
    const plain = await makeWorld();
    raiseGate(plain, GATE_LEVEL);
    await fightAtTheGate(plain);
    const without = plain.seen[0]?.defenderTerritory;

    const carded = await makeWorld();
    const buildings = [
      ...raiseGate(carded, GATE_LEVEL).filter((building) => building.kind !== 'quarters'),
      { id: 'quarters-under-test', kind: 'quarters', level: 10, modifications: [CARD] },
    ] satisfies Building[];
    carded.app.repos.bases.updateBuildings(carded.victimBaseId, buildings);
    await fightAtTheGate(carded);
    const withCard = carded.seen[0]?.defenderTerritory;

    expect(without && withCard, 'both fights must reach the engine').toBeTruthy();
    expect(withCard!.gatePercent - without!.gatePercent).toBeCloseTo(
      findModification(CARD)!.magnitude,
      6,
    );
    expect(withCard!.defensePercent).toBeCloseTo(without!.defensePercent, 6);
  });
});

/**
 * Ironmouth held whole, "Nobody Digs You Out" (maintainer, 2026-10-09): the gate's garrison hits 5%
 * harder and takes 5% more, at the crew's own gate. Measured as the same subtraction across two
 * worlds that differ only by the district held.
 */
describe('Ironmouth held whole, at the gate', () => {
  const holdIronmouth = (world: World): void => {
    for (const location of findDistrict('ironmouth')!.locations) {
      const control = world.app.repos.city.control(location.id)!;
      world.app.repos.city.put({
        ...control,
        holder: { kind: 'crew', baseId: world.victimBaseId },
        garrison: {},
      });
    }
  };

  it('pays the garrison five points of damage and vitality, and nothing on the defence', async () => {
    const plain = await makeWorld();
    raiseGate(plain, GATE_LEVEL);
    await fightAtTheGate(plain);
    const without = plain.seen[0]?.defenderTerritory;

    const held = await makeWorld();
    raiseGate(held, GATE_LEVEL);
    holdIronmouth(held);
    await fightAtTheGate(held);
    const withIt = held.seen[0]?.defenderTerritory;

    expect(without && withIt, 'both fights must reach the engine').toBeTruthy();
    expect(withIt!.gateFightPercent).toBe(5);
    expect(withIt!.unitOffensePercent - without!.unitOffensePercent).toBe(5);
    expect(withIt!.unitVitalityPercent - without!.unitVitalityPercent).toBe(5);
    expect(withIt!.defensePercent).toBeCloseTo(without!.defensePercent, 6);
  });
});

/** Hands `baseId` every location in `districtId`, at `level`. */
function holdWhole(world: World, districtId: string, baseId: string, level = 1): void {
  for (const location of findDistrict(districtId)!.locations) {
    const control = world.app.repos.city.control(location.id)!;
    world.app.repos.city.put({
      ...control,
      holder: { kind: 'crew', baseId },
      level,
      garrison: {},
    });
  }
}

/**
 * The Blacksite held whole, "Taught to Take Walls" (batch A11, maintainer 2026-10-23): the crew
 * attacking a gate hits 5% harder, and takes nothing more.
 */
describe('the Blacksite held whole, attacking a gate', () => {
  it('pays the attacker five points of damage and no vitality', async () => {
    const plain = await makeWorld();
    raiseGate(plain, GATE_LEVEL);
    await fightAtTheGate(plain);
    const without = plain.seen[0]?.attackerTerritory;

    const held = await makeWorld();
    raiseGate(held, GATE_LEVEL);
    holdWhole(held, 'blacksite', held.raiderBaseId);
    await fightAtTheGate(held);
    const withIt = held.seen[0]?.attackerTerritory;

    expect(without && withIt, 'both fights must reach the engine').toBeTruthy();
    expect(withIt!.gateAssaultPercent).toBe(5);
    expect(withIt!.unitOffensePercent - without!.unitOffensePercent).toBe(5);
    expect(withIt!.unitVitalityPercent).toBe(without!.unitVitalityPercent);
  });
});

/**
 * The Household Barricade (batch A11, maintainer 2026-10-23): the crew defending its own gate, or
 * a captured one it holds, fights 10% better, 20% at level 5. Its defence went.
 */
describe('the Household Barricade, defending a gate', () => {
  it('pays the garrison its ladder on damage and vitality, and nothing on the defence', async () => {
    const plain = await makeWorld();
    raiseGate(plain, GATE_LEVEL);
    await fightAtTheGate(plain);
    const without = plain.seen[0]?.defenderTerritory;

    for (const [level, percent] of [
      [1, 10],
      [5, 20],
    ] as const) {
      const held = await makeWorld();
      raiseGate(held, GATE_LEVEL);
      const control = held.app.repos.city.control('ccs-household')!;
      held.app.repos.city.put({
        ...control,
        holder: { kind: 'crew', baseId: held.victimBaseId },
        level,
        garrison: {},
      });
      await fightAtTheGate(held);
      const withIt = held.seen[0]?.defenderTerritory;
      expect(withIt!.gateFightPercent, `level ${level}`).toBe(percent);
      expect(withIt!.unitOffensePercent - without!.unitOffensePercent).toBe(percent);
      expect(withIt!.unitVitalityPercent - without!.unitVitalityPercent).toBe(percent);
      expect(withIt!.defensePercent).toBeCloseTo(without!.defensePercent, 6);
    }
  });
});
