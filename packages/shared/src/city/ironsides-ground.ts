import type { HoldBonus } from './locations.js';

/**
 * Where the Ironsides are mustered (batch A10, maintainer 2026-10-22): holding one of these is what
 * lets a crew train them, on top of their buildings. The Outer Berm is the first.
 *
 * Every location on this list pays the same thing, {@link IRONSIDES_MUSTER_GROUND}, so a second
 * muster ground is one id here and one spread in its bonuses, and the two cannot drift apart.
 */
export const IRONSIDES_MUSTER_GROUNDS = ['blacksite-outer'] as const;

/** The vitality a muster ground puts on every Ironside, by level: 75 a level, the last doubled. */
export const IRONSIDES_VITALITY_LADDER = [75, 150, 225, 300, 450] as const;

/**
 * What an Ironsides muster ground pays: the vitality ladder on them, and HOLDS THE LINE. Two held
 * at once grant the tag twice, which makes it HOLDS THE LINE II (`units/tag-levels.ts`).
 */
export const IRONSIDES_MUSTER_GROUND: readonly HoldBonus[] = [
  {
    kind: 'unit_stat_flat',
    stat: 'vitality',
    flat: IRONSIDES_VITALITY_LADDER[0],
    unitId: 'ironsides',
    ladder: IRONSIDES_VITALITY_LADDER,
  },
  { kind: 'unit_mark', unitId: 'ironsides', mark: 'stalwart' },
];
