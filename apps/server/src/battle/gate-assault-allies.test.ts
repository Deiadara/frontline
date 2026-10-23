import { BattleDeploymentSchema, findDistrict } from '@frontline/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { closeWorlds, declare, faction, makeWorld, register } from '../testing/fight-world.js';
import { alliesFor } from './resolve.js';

/**
 * The Blacksite held whole pays an attacking ally too (batch A11, maintainer 2026-10-23): a
 * faction mate's column at somebody else's gate assault hits 5% harder off the mate's own ground,
 * and only when the fight is at a gate.
 */

afterEach(closeWorlds);

describe('an attacking ally at a gate', () => {
  it('carries its own Blacksite damage on its column, and only at a gate', async () => {
    const world = await makeWorld('attacker');
    const caller = await register(world, 'caller', { razors: 3 });
    const mate = await register(world, 'mate', { razors: 2 });
    faction(world, 'f1', [caller, mate]);
    const battleId = await declare(world, caller);
    world.app.repos.sieges.putDeployment(
      BattleDeploymentSchema.parse({
        battleId,
        baseId: mate.baseId,
        side: 'attacker',
        army: { razors: 2 },
        updatedAt: new Date().toISOString(),
      }),
    );
    const now = new Date();
    expect(alliesFor(world.app.repos, battleId, 'attacker', caller.baseId, now, true)).toEqual([]);

    for (const location of findDistrict('blacksite')!.locations) {
      const control = world.app.repos.city.control(location.id)!;
      world.app.repos.city.put({
        ...control,
        holder: { kind: 'crew', baseId: mate.baseId },
        garrison: {},
      });
    }
    expect(alliesFor(world.app.repos, battleId, 'attacker', caller.baseId, now, true)).toEqual([
      { army: { razors: 2 }, fightPercent: 0, offensePercent: 5 },
    ]);
    // Not a gate: nothing to carry.
    expect(alliesFor(world.app.repos, battleId, 'attacker', caller.baseId, now, false)).toEqual([]);
  });
});
