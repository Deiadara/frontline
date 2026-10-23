import { BLUEPRINTS } from '../blueprints/catalog.js';
import { BUILDING_KINDS } from '../building/kinds.js';
import { EXECUTIONER_THRESHOLD, SYNDIC_ARMOR, SYNDIC_PENETRATION } from '../city/combine.js';
import { MISC_AREA_ID } from '../missions.areas.js';
import { MAX_LOCATION_LEVEL } from '../city/locations.js';
import { SIGNAL_SOURCE_IDS } from '../city/signal-sources.js';
import {
  CHAPEL_LOCATIONS,
  COMBINE_DISTRICTS,
  MAUSOLEUMS,
  PLAYABLE_CITY_COUNT,
  RAIL_STATIONS,
} from './world.js';
import { markIndex } from '../crew/marks.js';
import type { FeatSpec } from './feats.js';
import { featRewardValue, type FeatEra, type FeatReward, type FeatSize } from './rewards.js';
import type { FeatMeasure } from './measures.js';
import { shapeFeatRewards } from './shaping.js';

/**
 * The feats (maintainer request, 2026-09-13): nearly five hundred things to go and do.
 *
 * ## How this is built, and why it is data rather than prose
 *
 * Every entry is a measure, a target and a reward, so the whole table can be checked at once:
 * `catalog.test.ts` prices every reward against the band its era and size allow, refuses a chain
 * whose targets do not climb, refuses an id used twice, and refuses a scope that names a district
 * or a building the game does not have. A catalogue this size cannot be kept honest by reading it.
 *
 * The rewards come from the eight helpers below rather than being typed out five hundred
 * times. That is not only brevity: a helper is priced once, in one place, against the survey of
 * what the live economy actually pays, so an author choosing `purse('mid', 'medium')` cannot
 * accidentally hand over four times what the feat beside it pays for the same work.
 *
 * A helper prices a reward; what it is paid **in** is dealt by era at the end of the file
 * (`shapeFeatRewards`, maintainer ruling P8-A, 2026-10-02), so the bundles below are a value and
 * a hint at the currency rather than what lands. Rewards written out by hand stay as written.
 *
 * ## What the set is trying to cover
 *
 * Achievement research splits players by what they came for, and a table that only counts kills
 * serves a quarter of them. These are grouped so that every way of playing has a ladder:
 *
 *   * **the work**: missions, the core loop, and the one every player touches;
 *   * **fighting**: declared battles, units committed, ground taken;
 *   * **the Combine**: the regime's units, its leaders and its ground, on a card of their own;
 *   * **the week**: the NPC garrisons worn down, and the ground kept through Monday's rebuild;
 *   * **the city**: spying, holdings, whole districts, gates;
 *   * **the frontier**: ground held in a city you do not live in, and Terminus's railway;
 *   * **the district**: buildings, traps, fittings, the things that are built and not won;
 *   * **the crew**: units, officers, the Overseer's own sheet;
 *   * **the trade**: caps earned over a lifetime, the market, the back room;
 *   * **the name**: infamy, notoriety, research, blueprints;
 *   * **people**: the faction and the post.
 *
 * The earliest step of most chains is an **instructor**: it asks for one of something, so that a
 * player who has never sent a spy job is told that spying exists by being paid to try it once.
 *
 * ## One ladder per group runs to tier X
 *
 * Most chains are two, three or four rungs, which is the right length for a thing with three
 * interesting sizes. The trouble with a board made only of those is that a crew six months in has
 * the top of every one of them and the screen has nothing left to say. So eight of the groups
 * above carry one ladder of **ten** each: `runs`, `kills`, `taken`, `addons`, `mustered`, `caps`,
 * `infamy` and `faction`. Whatever you spend your evenings doing, there is a rung above the one you
 * are on. The frontier has no ten-rung ladder, and should not have one yet: three open cities is
 * not enough map to ask anybody for ten sizes of the same thing.
 *
 * The deep rungs are deliberately far off, in the same spirit as the top of the notoriety ladder
 * (`economy/notoriety.ts`: "there to be seen from a distance"). Tier X of the work is fourteen
 * thousand jobs and nobody is finishing it this year. It is on the board so that the number exists
 * and a player can decide what they think of it. What keeps them from being a wall of shut doors is
 * the screen, not the catalogue: the board draws the rung you are on and the next one, and the
 * rungs you have collected go behind `Claimed` (`features/feats/featsList.ts`).
 */

// --- the reward helpers, priced once ---

/**
 * Every reward a helper below built, so the era deal (`shaping.ts`) knows which rewards are a
 * price to be paid in the era's mix and which were written out by hand for one feat.
 */
const BUILT_BY_HELPER = new WeakSet<FeatReward>();
const built = (reward: FeatReward): FeatReward => {
  BUILT_BY_HELPER.add(reward);
  return reward;
};

/**
 * ## What the early bundles are made of, and why they changed (maintainer, 2026-09-18)
 *
 * The early tiers used to be caps and scrap, and scrap is the one thing the opening is not short
 * of: a new crew holds 500 of it and the Scrap Run, a three minute job, brings back 34 more. What
 * it holds none of is a faucet for **caps**, which no structure produces and which the second
 * Nexus level wants 512 of, and what runs out next is **planks** and then **oil**.
 *
 * So the two early tiers lead with caps and carry all three of the things the first evening
 * actually runs out of. They are worth about twice what they were, which the bands hold without
 * argument: a `small` early was 220 against a ceiling of 500, and `spoils` and `wages` are the
 * two helpers that stack on top of `medium`, so it stops at 1,812 rather than at the 2,180 the
 * band would allow.
 */
const purseBundle = (era: FeatEra, size: FeatSize): FeatReward =>
  ({
    early: {
      small: { resources: { caps: 240, scrap: 40, planks: 40, oil: 20 } },
      medium: { resources: { caps: 800, scrap: 200, planks: 160, oil: 80 } },
      large: { resources: { caps: 1_800, scrap: 600, planks: 400, oil: 200 } },
    },
    mid: {
      small: { resources: { caps: 1_200, scrap: 400, oil: 150 } },
      medium: { resources: { caps: 6_000, scrap: 2_400, oil: 1_200, planks: 1_500 } },
      large: {
        resources: { caps: 20_000, scrap: 8_000, oil: 4_000, planks: 5_000, highQualityMetal: 400 },
      },
    },
    late: {
      small: { resources: { caps: 6_000, scrap: 2_000, highQualityMetal: 100 } },
      medium: {
        resources: {
          caps: 30_000,
          scrap: 12_000,
          oil: 6_000,
          planks: 6_000,
          highQualityMetal: 1_500,
        },
      },
      large: {
        resources: {
          caps: 120_000,
          scrap: 50_000,
          oil: 25_000,
          planks: 25_000,
          highQualityMetal: 6_000,
        },
      },
    },
  })[era][size];

const purse = (era: FeatEra, size: FeatSize): FeatReward => built(purseBundle(era, size));

/**
 * Experience. A fifth of what it was before the level curve was retuned (2026-09-28): a level
 * costs about a fifth of the XP it did, and a late feat paying 260,000 took a crew from level 50
 * to 58 at once. `CAPS_PER_XP` rose by the same five, so every band still prices the same.
 */
const lessonBundle = (era: FeatEra, size: FeatSize): FeatReward => ({
  xp: {
    early: { small: 30, medium: 180, large: 600 },
    mid: { small: 320, medium: 2_000, large: 8_400 },
    late: { small: 1_800, medium: 11_000, large: 52_000 },
  }[era][size],
});

const lesson = (era: FeatEra, size: FeatSize): FeatReward => built(lessonBundle(era, size));

/**
 * Bodies.
 *
 * The early tiers pay **Scavengers** alongside the Razors, and used to pay Haulers. Haulers moved
 * to Nexus 15 when both carriers were re-gated on the building that signs them
 * (`units/catalog.ts`), so an early feat handing them over was handing a new crew a unit it could
 * not replace for a fortnight, on a reward whose whole job is to teach what a bench is for.
 * Scavengers are one bed each and musterable from the first second, so a crew paid them can go and
 * buy more of the same.
 */
const recruitsBundle = (era: FeatEra, size: FeatSize): FeatReward =>
  ({
    early: {
      small: { units: { razors: 3, scavengers: 2 } },
      medium: { units: { razors: 14, scavengers: 10 } },
      large: { units: { razors: 30, scrapers: 12, scavengers: 20 } },
    },
    mid: {
      small: { units: { breakers: 6, razors: 8 } },
      medium: { units: { ironsides: 14, snipers: 8 } },
      large: { units: { juggernauts: 12, ironsides: 30 } },
    },
    late: {
      small: { units: { ironsides: 12, breakers: 10 } },
      medium: { units: { juggernauts: 20, ironsides: 20, snipers: 20 } },
      large: { units: { juggernauts: 100, ironsides: 80, snipers: 60 } },
    },
  })[era][size];

const recruits = (era: FeatEra, size: FeatSize): FeatReward => built(recruitsBundle(era, size));

/**
 * The first fighters a crew sees, paid by the first mission feats it finishes (maintainer,
 * 2026-09-29: "give some fighters through some of the first feats you get for doing missions").
 *
 * A new crew is handed Scavengers, and Scavengers cannot hold ground, so before this the only way
 * to a foothold (and so to any district board) was a Gauntlet at Nexus 3 and Quarters 2: measured
 * at 11 h 35 min to the first Razors on a scripted opening. Razors because they need no blueprint,
 * one bed each, and no notoriety to field. Three is enough to walk onto open ground and still send
 * two on the misc board's fight card. The purse beside them is trimmed so the rung stays in its
 * band and below the rung above it.
 */
const FIRST_SQUAD: FeatReward = {
  units: { razors: 3 },
  resources: { caps: 200, planks: 20, oil: 10 },
};

/**
 * Parts, in quantities a crew can actually spend.
 *
 * This helper used to pay `rotor_hub: 100, targeting_core: 80` at the top tier, and across the
 * catalogue it handed over **376 Rotor Hubs and 256 Targeting Cores**. The whole game then consumed
 * one Rotor Hub and two Targeting Cores, ever: one was the toll for the Garage’s top level, and two
 * were the cost of the last weapons refit. It passed the band check because a reward is priced in caps-equivalent
 * and a Rotor Hub is worth 2,400 caps, so a hundred of them is a correctly-priced number of caps
 * and a meaningless number of parts. Worse, `lab_2` is a **mid-game** feat and paid four of them,
 * which is the tightest gate in the game handed over four times before a player would reach it.
 *
 * `parts.ts` says it plainly: resources are the pace of a district and parts are a gate. A gate
 * you are given a hundred keys to is not a gate. So every tier below is bounded by what the game
 * can absorb (see `LIFETIME_PART_DEMAND` in `catalog.test.ts`, which is computed off the building
 * gates and the refit table and fails this file if it drifts), and the value the band wants is
 * made up in **caps** rather than in parts nobody can spend.
 */
const kitBundle = (era: FeatEra, size: FeatSize): FeatReward =>
  ({
    early: {
      small: { items: { scrap_servo: 2 } },
      medium: { items: { scrap_servo: 4, optic_cluster: 2 } },
      large: { items: { optic_cluster: 8, scrap_servo: 10 } },
    },
    mid: {
      small: { items: { optic_cluster: 6, scrap_servo: 4 } },
      medium: {
        ...purse('mid', 'small'),
        items: { ceramic_plate: 4, optic_cluster: 4, scrap_servo: 6 },
      },
      large: {
        ...purse('mid', 'medium'),
        items: { neural_shunt: 6, coolant_cell: 5, ceramic_plate: 10, optic_cluster: 10 },
      },
    },
    late: {
      small: {
        ...purse('mid', 'small'),
        items: { gyro_assembly: 4, optic_cluster: 8, scrap_servo: 10 },
      },
      medium: {
        ...purse('mid', 'large'),
        items: {
          targeting_core: 1,
          neural_shunt: 6,
          coolant_cell: 5,
          ceramic_plate: 12,
          optic_cluster: 12,
        },
      },
      // A value only since the era deal (2026-10-02): what a late reward pays in parts is dealt in
      // `shaping.ts`, out of one budget the size of what the game will ever ask for.
      large: {
        ...purse('late', 'large'),
        items: {
          rotor_hub: 1,
          targeting_core: 2,
          neural_shunt: 9,
          coolant_cell: 8,
          ceramic_plate: 16,
          optic_cluster: 20,
          gyro_assembly: 6,
          scrap_servo: 26,
        },
      },
    },
  })[era][size];

const kit = (era: FeatEra, size: FeatSize): FeatReward => built(kitBundle(era, size));

/** Pages of one blueprint. The only reward that points at a particular thing a crew may want. */
const leaves = (pageId: string, count: number): FeatReward => ({ items: { [pageId]: count } });

/** One-time battle boosts, straight into the stash the back room fills. */
const contraband = (...ids: [string, ...string[]]): FeatReward => ({ boosts: ids });

/**
 * Caps and a lesson: what a fight actually pays, so what a fighting feat pays.
 *
 * The two halves step up one size behind the feat, because adding two full bundles of the
 * declared size would land a `medium` feat in the `large` band. The first attempt took both from
 * the size below instead, which undershot every `medium` by a few per cent and was caught by the
 * band check rather than by anybody reading it: purse leads, the lesson follows.
 *
 * The second half was infamy until feats stopped paying it (maintainer, 2026-09-29): a name is
 * made in fights and nowhere else. A fight's other payout is experience (`raidWon`), so that is
 * what took its place. It differs from `wages` only at `large`, where the purse stays a size
 * behind: `spoils('late', 'large')` has to stay under `rise(4)`, the rung most of these chains
 * climb onto next, and a full late purse would put it at twice that.
 */
const spoilsBundle = (era: FeatEra, size: FeatSize): FeatReward => ({
  ...purse(era, size === 'small' ? 'small' : 'medium'),
  ...lesson(era, size === 'large' ? 'medium' : 'small'),
});

const spoils = (era: FeatEra, size: FeatSize): FeatReward => built(spoilsBundle(era, size));

/** Caps and a lesson: what building something teaches, so what a building feat pays. */
const wagesBundle = (era: FeatEra, size: FeatSize): FeatReward => ({
  ...purse(era, size),
  ...lesson(era, size === 'large' ? 'medium' : 'small'),
});

const wages = (era: FeatEra, size: FeatSize): FeatReward => built(wagesBundle(era, size));

/**
 * What a rung above the authored ones pays: one ladder, thirteen steps (maintainer, 2026-09-16).
 *
 * A chain that climbs past four rungs runs out of reward table. `late`/`large` is the top of the
 * bands and there is nothing above it, so the natural thing (reach for the same helpers again) pays
 * 402,790 at one rung and 183,200 at the next: every gate in this file passes, because both are
 * inside their band, and the ladder asks for four times the work for half the money.
 *
 * So the deep rungs come off a single ordered ladder instead, priced as a **multiple** of the
 * biggest bundle the late band holds (`purse('late', 'large')`, 422,000 caps-equivalent). Step 0 is
 * a few per cent of it and step 12 is three and a third, which is what
 * `FEAT_REWARD_BANDS.late.large` was widened to hold. A chain joins the ladder at whatever step
 * first pays more than its last authored rung and climbs from there, which is the rule
 * `catalog.test.ts` holds as "never pays a rung less than the rung below it".
 *
 * The flavour picks the currency and not the size: every flavour at a given step is worth about the
 * same to the band check, so a ladder about killing can pay in bodies and one about the yard can pay
 * in coin without either being the better rung to take. There is no flavour that pays infamy: feats
 * pay no infamy at all (maintainer, 2026-09-29), and `catalog.test.ts` refuses one that does.
 */
/**
 * The biggest squad a single reward may hand over, as a multiple of the base bundle below.
 *
 * Bounded by the beds the game has rather than by taste: at 1.5 the squad is 1,512 unit slots,
 * which is just under the 1,560 that `recruits('late', 'large')` has always paid and a little under
 * half of what a crew holding the whole city could house. Anything past that is a reward the
 * district has to be emptied to accept.
 */
const BODIES_CAP_TIMES = 1.5;

const RISE_MULTIPLES = [
  0.03, 0.09, 0.19, 0.28, 0.45, 0.86, 1.1, 1.35, 1.6, 1.95, 2.35, 2.8, 3.35,
] as const;

/** The size each step declares, so the band check and the ladder cannot drift apart. */
const RISE_SIZES: readonly FeatSize[] = [
  'small',
  'medium',
  'medium',
  'medium',
  'large',
  'large',
  'large',
  'large',
  'large',
  'large',
  'large',
  'large',
  'large',
];

export type DeepFlavour = 'coin' | 'bodies' | 'schooling';

/** The coin bundle at a given multiple, named so the `bodies` top-up cannot drift away from it. */
const coinAt = (times: number): FeatReward => ({
  resources: {
    caps: Math.round(120_000 * times),
    scrap: Math.round(50_000 * times),
    oil: Math.round(25_000 * times),
    planks: Math.round(25_000 * times),
    highQualityMetal: Math.round(6_000 * times),
  },
});

/** The `bodies` squad at a given multiple: the dearest heavy, the wall and the rifles. */
const squadAt = (times: number): FeatReward => ({
  units: {
    juggernauts: Math.max(1, Math.round(105 * times)),
    ironsides: Math.max(1, Math.round(84 * times)),
    snipers: Math.max(1, Math.round(63 * times)),
  },
});

/**
 * What the squad is worth against the coin bundle at the same multiple, read off the unit prices.
 *
 * Sized so the two matched when a Juggernaut cost 3,087 caps-equivalent. The 2026-09-30 reprice
 * took it to 1,622 and the squad to about two thirds of the coin, so bodies rungs fell under the
 * coin rungs below them. Derived rather than written down, so the next reprice tops up on its own.
 */
const SQUAD_SHARE = featRewardValue(squadAt(1)) / featRewardValue(coinAt(1));

/** What step `step` of the ladder pays, in the currency the chain is about. */
const riseBundle = (step: number, flavour: DeepFlavour): FeatReward => {
  const index = Math.min(Math.max(step, 0), RISE_MULTIPLES.length - 1);
  const times = RISE_MULTIPLES[index] ?? 1;
  switch (flavour) {
    case 'coin':
      /*
       * Rounded in `coinAt`, and the rounding is not cosmetic (bug pass, 2026-09-17).
       *
       * `50_000 * 0.28` is 14000.000000000002 in binary floating point, and nothing downstream
       * fixes it: the stores' credit (`creditStores`) adds the reward straight on, so collecting
       * `hauls_4` left a crew holding a scrap pile with a tail of noughts and a 2 on the end of it,
       * for ever. Resources are the one reward channel whose schema allows a fraction, because
       * production settles in fractional carry, so the type system was never going to catch this
       * and `catalog.test.ts` now does.
       */
      return coinAt(times);
    case 'bodies': {
      /*
       * A squad, bounded by the beds that exist, with the rest paid in coin (bug pass, 2026-09-17).
       *
       * Scaled straight through, tier X handed over 844 units worth **3,377 unit slots** against an
       * absolute ceiling of 3,186: a maxed Quarters plus every one of the city's sixty locations at
       * level ten, held by one crew, with no army in them. The claim route refuses a unit payout
       * the district cannot house (§A1) and leaves the feat ready, so the top rung of two ladders
       * was uncollectable for ever, and Collect-all reported it as still waiting every time it was
       * pressed. A reward nobody can take is the parts problem again in another channel: see the
       * note on `kit`, and `catalog.test.ts` for the bound this is held to.
       *
       * The squad stops at {@link BODIES_CAP_TIMES} and the value the rung still owes is made up in
       * caps, which is the same move `kit` makes when a tier wants more value than there are parts
       * worth handing over. What it owes is counted at {@link SQUAD_SHARE}, since a squad at a
       * multiple is worth less than the coin at it.
       */
      const squad = Math.min(times, BODIES_CAP_TIMES);
      const owed = times - squad * SQUAD_SHARE;
      return { ...squadAt(squad), ...(owed > 0 ? coinAt(owed) : {}) };
    }
    case 'schooling':
      // A fifth of the old 300,000, with the level curve: see `lesson`.
      return { xp: Math.round(60_000 * times) };
  }
};

const rise = (step: number, flavour: DeepFlavour): FeatReward => built(riseBundle(step, flavour));

/** The size that goes with a step, for the author and for the band check. */
export function riseSize(step: number): FeatSize {
  return RISE_SIZES[Math.min(Math.max(step, 0), RISE_SIZES.length - 1)] ?? 'large';
}

// --- the builders ---

interface Step {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  readonly era: FeatEra;
  readonly size: FeatSize;
  readonly target: number;
  readonly reward: FeatReward;
}

/**
 * A ladder: the same question with a bigger number each time, each step locked behind the last.
 *
 * `after` is wired here rather than typed out, because a chain whose third step points at its
 * first is the one mistake in this file that no reviewer would catch and every player would.
 */
function chain(
  chainId: string,
  measure: FeatMeasure,
  steps: readonly Step[],
  scope?: string,
): FeatSpec[] {
  return steps.map((step, index) => ({
    id: step.id,
    name: step.name,
    blurb: step.blurb,
    era: step.era,
    size: step.size,
    chain: chainId,
    after: index === 0 ? null : (steps[index - 1]?.id ?? null),
    measure,
    ...(scope === undefined ? {} : { scope }),
    target: step.target,
    reward: step.reward,
  }));
}

/** A feat that stands alone. Never locked, per the maintainer's rule. */
function solo(step: Step, measure: FeatMeasure, scope?: string): FeatSpec {
  return {
    id: step.id,
    name: step.name,
    blurb: step.blurb,
    era: step.era,
    size: step.size,
    chain: null,
    after: null,
    measure,
    ...(scope === undefined ? {} : { scope }),
    target: step.target,
    reward: step.reward,
  };
}

// --- the work ---

const WORK: FeatSpec[] = [
  ...chain('runs', 'missions_done', [
    {
      id: 'runs_1',
      name: 'Out the Gate',
      blurb: 'Send the crew out and get them home again. Five times. Three Razors want in.',
      era: 'early',
      size: 'small',
      target: 5,
      reward: FIRST_SQUAD,
    },
    {
      id: 'runs_2',
      name: 'A Working Week',
      blurb: 'Twenty five jobs off the board. The crew stops asking where they are going.',
      era: 'early',
      size: 'medium',
      target: 25,
      reward: purse('early', 'medium'),
    },
    {
      id: 'runs_3',
      name: 'Regulars',
      blurb: 'A hundred runs. Somebody keeps the ledger now.',
      era: 'mid',
      size: 'medium',
      target: 100,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'runs_4',
      name: 'The Firm',
      blurb: 'Four hundred. Nobody in the city has to be told who you are.',
      era: 'late',
      size: 'medium',
      target: 400,
      reward: purse('late', 'medium'),
    },
    {
      id: 'runs_5',
      name: 'The Standing Order',
      blurb: 'Seven hundred and fifty jobs. The board keeps cards it only ever writes for you.',
      era: 'late',
      size: 'large',
      target: 750,
      reward: rise(7, 'schooling'),
    },
    {
      id: 'runs_6',
      name: 'Two Shifts a Day',
      blurb: 'Fourteen hundred. The trucks are never all in the yard at the same time.',
      era: 'late',
      size: 'large',
      target: 1_400,
      reward: rise(8, 'schooling'),
    },
    {
      id: 'runs_7',
      name: 'No Quiet Season',
      blurb: 'Two and a half thousand jobs, and not one week off inside any of them.',
      era: 'late',
      size: 'large',
      target: 2_500,
      reward: rise(9, 'schooling'),
    },
    {
      id: 'runs_8',
      name: 'Past Counting',
      blurb:
        'Four and a half thousand. The ledger keeper started a second book and then stopped bothering.',
      era: 'late',
      size: 'large',
      target: 4_500,
      reward: rise(10, 'schooling'),
    },
    {
      id: 'runs_9',
      name: 'Older Than the Board',
      blurb: 'Eight thousand runs. The board is younger than your route sheets.',
      era: 'late',
      size: 'large',
      target: 8_000,
      reward: rise(11, 'schooling'),
    },
    {
      id: 'runs_10',
      name: 'The Work Itself',
      blurb: 'Fourteen thousand. What this city calls work, it learned off watching you.',
      era: 'late',
      size: 'large',
      target: 14_000,
      reward: rise(12, 'schooling'),
    },
  ]),
  ...chain('clean', 'missions_won', [
    {
      id: 'clean_1',
      name: 'Clean Work',
      blurb: 'Ten jobs that came off. Failure is the tax, not the trade. Two Razors sign on.',
      era: 'early',
      size: 'small',
      target: 10,
      // Two more fighters for the first ten clean runs (see `FIRST_SQUAD`), and what is left of
      // the band in experience.
      reward: { units: { razors: 2 }, xp: 14 },
    },
    {
      id: 'clean_2',
      name: 'Reliable',
      blurb: 'Sixty clean runs. The odds stop being a rumour.',
      era: 'mid',
      size: 'small',
      target: 60,
      reward: lesson('mid', 'small'),
    },
    {
      id: 'clean_3',
      name: 'Never Yet Failed Us',
      blurb: 'Two hundred and fifty. The word for that is a reputation.',
      era: 'late',
      size: 'medium',
      target: 250,
      reward: lesson('late', 'medium'),
    },
    {
      id: 'clean_4',
      name: 'Never a Bad Season',
      blurb: 'Eight hundred clean runs. The failures are a rounding error.',
      era: 'late',
      size: 'large',
      target: 800,
      reward: lesson('late', 'large'),
    },
    {
      id: 'clean_5',
      name: 'A Thousand Clean and More',
      blurb: 'Eighteen hundred jobs that came off. The failures fit on one page.',
      era: 'late',
      size: 'large',
      target: 1_800,
      reward: rise(6, 'schooling'),
    },
    {
      id: 'clean_6',
      name: 'The Quiet Record',
      blurb: 'Three and a half thousand clean. Nobody has asked you for references in years.',
      era: 'late',
      size: 'large',
      target: 3_500,
      reward: rise(7, 'schooling'),
    },
    {
      id: 'clean_7',
      name: 'No Bad Weeks',
      blurb: 'Six and a half thousand. Whatever went wrong, it went wrong somewhere else.',
      era: 'late',
      size: 'large',
      target: 6_500,
      reward: rise(8, 'schooling'),
    },
    {
      id: 'clean_8',
      name: 'The Firm Does Not Miss',
      blurb: 'Twelve thousand clean runs. Other crews quote your odds at their own briefings.',
      era: 'late',
      size: 'large',
      target: 12_000,
      reward: rise(9, 'schooling'),
    },
  ]),
  ...chain(
    'raids',
    'missions_of_kind',
    [
      {
        id: 'raids_1',
        name: 'Shooting Work',
        blurb: 'Five jobs where somebody was standing on it.',
        era: 'early',
        size: 'small',
        target: 5,
        reward: lesson('early', 'small'),
      },
      {
        id: 'raids_2',
        name: 'The Loud Half',
        blurb: 'Forty. You have stopped picking the quiet ones.',
        era: 'mid',
        size: 'medium',
        target: 40,
        reward: lesson('mid', 'medium'),
      },
      {
        id: 'raids_3',
        name: 'Nothing Quiet Left',
        blurb: 'A hundred and fifty raids. The board keeps a card for you.',
        era: 'late',
        size: 'medium',
        target: 150,
        reward: lesson('late', 'medium'),
      },
      {
        id: 'raids_4',
        name: 'Four Hundred Loud Ones',
        blurb: 'Jobs where somebody was standing on it, and then was not.',
        era: 'late',
        size: 'medium',
        target: 400,
        reward: rise(2, 'schooling'),
      },
      {
        id: 'raids_5',
        name: 'The Shooting Trade',
        blurb: 'Nine hundred raids. Quiet work is something other crews do.',
        era: 'late',
        size: 'medium',
        target: 900,
        reward: rise(3, 'schooling'),
      },
      {
        id: 'raids_6',
        name: 'Eighteen Hundred Doors',
        blurb: 'And not one of them opened politely.',
        era: 'late',
        size: 'large',
        target: 1_800,
        reward: rise(4, 'schooling'),
      },
      {
        id: 'raids_7',
        name: 'War as a Day Job',
        blurb: 'Three and a half thousand raids. The noise is the business.',
        era: 'late',
        size: 'large',
        target: 3_500,
        reward: rise(5, 'schooling'),
      },
    ],
    'battle',
  ),
  /**
   * The haulage ladder opens on the second beat of the opening (maintainer, 2026-09-18).
   *
   * A new crew is handed eight Scavengers, which is enough to send one party out. This rung is
   * what using them buys: three more carriers, so a player who did the thing the game just handed
   * them the means to do comes back able to do it twice over. Three standard jobs at
   * the Scrap Run's three minutes is ten minutes of play rather than an evening.
   *
   * Caps as well as bodies, because caps are what the opening is actually short of: nothing a new
   * district produces is caps and the second Nexus level wants 512 of them.
   *
   * Prepended to the `hauls` ladder rather than stood on its own, and the reason is the screen:
   * a block's title is its measure, so a standalone feat counting standard jobs would draw as a
   * second card called "Standard missions" beside this one
   * (`features/feats/featsList.ts:ladderTitle`). The ladder is also where it belongs, since
   * haulage is what the carriers are for, and it gives this chain the instructor rung the
   * catalogue's own note says most of them should open with.
   */
  ...chain(
    'hauls',
    'missions_of_kind',
    [
      {
        id: 'first_jobs',
        name: 'Three Jobs Home',
        blurb: 'Send the crew out on three quiet jobs and get them all back. Bring bags next time.',
        era: 'early',
        size: 'small',
        target: 3,
        reward: { units: { scavengers: 3 }, resources: { caps: 200 } },
      },
      {
        id: 'hauls_1',
        name: 'Quiet Money',
        blurb: 'Ten jobs nobody shot at. It pays less and everybody comes back.',
        era: 'early',
        size: 'small',
        target: 10,
        reward: purse('early', 'small'),
      },
      {
        id: 'hauls_2',
        name: 'The Long Way Round',
        blurb: 'Seventy five. Somebody has to carry it.',
        era: 'mid',
        size: 'small',
        target: 75,
        reward: purse('mid', 'small'),
      },
      {
        id: 'hauls_3',
        name: 'Freight',
        blurb: 'Three hundred hauls. The trucks know the roads themselves.',
        era: 'late',
        size: 'medium',
        target: 300,
        reward: purse('late', 'medium'),
      },
      {
        id: 'hauls_4',
        name: 'Seven Hundred Quiet Ones',
        blurb: 'Nobody shot at any of them. That is the whole of the skill.',
        era: 'late',
        size: 'medium',
        target: 700,
        reward: rise(3, 'coin'),
      },
      {
        id: 'hauls_5',
        name: 'The Freight Line',
        blurb: 'Fifteen hundred hauls. There is a route map on the wall now.',
        era: 'late',
        size: 'large',
        target: 1_500,
        reward: rise(4, 'coin'),
      },
      {
        id: 'hauls_6',
        name: 'Everything Moves Through You',
        blurb: 'Three thousand quiet jobs. Half the city’s goods have ridden in your trucks.',
        era: 'late',
        size: 'large',
        target: 3_000,
        reward: rise(5, 'coin'),
      },
      {
        id: 'hauls_7',
        name: 'The Long Convoy',
        blurb: 'Six thousand hauls, and the trucks still go out in the morning.',
        era: 'late',
        size: 'large',
        target: 6_000,
        reward: rise(6, 'coin'),
      },
    ],
    'standard',
  ),
  ...chain(
    'oddjobs',
    'missions_in_area',
    [
      {
        id: 'oddjobs_1',
        name: 'Whatever Is Going',
        blurb: 'Three miscellaneous jobs. Three Razors hear about it and come looking for work.',
        era: 'early',
        size: 'small',
        target: 3,
        reward: FIRST_SQUAD,
      },
      {
        id: 'oddjobs_2',
        name: 'Odd Jobs',
        blurb: 'Twenty off the miscellaneous board. Nothing grand, all of it paid.',
        era: 'early',
        size: 'medium',
        target: 20,
        reward: purse('early', 'medium'),
      },
      {
        id: 'oddjobs_3',
        name: 'Anything At All',
        blurb: 'Seventy five. You are the number people call when it is nobody else.',
        era: 'mid',
        size: 'medium',
        target: 75,
        reward: purse('mid', 'medium'),
      },
      {
        id: 'oddjobs_4',
        name: 'Whatever Needs Doing',
        blurb: 'Two hundred and fifty odd jobs. No work is beneath this crew.',
        era: 'late',
        size: 'medium',
        target: 250,
        reward: purse('late', 'medium'),
      },
      {
        id: 'oddjobs_5',
        name: 'Whatever Nobody Else Wants',
        blurb: 'Six hundred odd jobs off the bottom of the board.',
        era: 'late',
        size: 'medium',
        target: 600,
        reward: rise(3, 'coin'),
      },
      {
        id: 'oddjobs_6',
        name: 'The Board’s Best Customer',
        blurb: 'Fourteen hundred. They keep the strange ones for you now.',
        era: 'late',
        size: 'large',
        target: 1_400,
        reward: rise(4, 'coin'),
      },
      {
        id: 'oddjobs_7',
        name: 'Nothing Is Beneath the Crew',
        blurb: 'Three thousand miscellaneous jobs, and not one of them refused.',
        era: 'late',
        size: 'large',
        target: 3_000,
        reward: rise(5, 'coin'),
      },
    ],
    MISC_AREA_ID,
  ),
];

/**
 * Work on the board, counted in a way every crew can reach (maintainer, 2026-10-07).
 *
 * This was four feats for each of the sixteen contested districts, named one by one: "Ten in
 * Steelbelt", "Fifty in the Undergrid". That was reachable while every district in the world
 * carried a board. It stopped being reachable the day a board became home-city only and opened
 * only on a district the crew or its faction holds whole: a crew that spawned in Terminus could
 * never run a job out of Steelbelt, so half of those sixty-four feats were work it could not do
 * and the screen that tells a player what there is to do was lying to it.
 *
 * So the ground is counted rather than named. "A job in eight different districts" is every
 * contested district in a city, whichever city a crew woke up in, and "jobs on ground the Combine
 * held" is a kind of district every city has. Both read the `missions_in_area` tallies the board
 * already writes (`feats/snapshot.ts`), so a crew's existing runs count the day this lands.
 */
const DISTRICT_WORK: FeatSpec[] = [
  ...chain('worked_districts', 'mission_districts', [
    {
      id: 'worked_districts_1',
      name: 'Somebody Else’s Streets',
      blurb: 'Run a job out of a district. Any district, once it is yours to work.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: purse('early', 'small'),
    },
    {
      id: 'worked_districts_2',
      name: 'Three Addresses',
      blurb: 'Jobs out of three different districts. The city starts to join up.',
      era: 'mid',
      size: 'small',
      target: 3,
      reward: purse('mid', 'small'),
    },
    {
      id: 'worked_districts_3',
      name: 'Five Doors',
      blurb: 'Five different districts have had work out of you.',
      era: 'mid',
      size: 'medium',
      target: 5,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'worked_districts_4',
      name: 'The Whole Map',
      blurb:
        'A job out of every contested district in your city. There is nowhere left you have not worked.',
      era: 'late',
      size: riseSize(4),
      target: 8,
      reward: rise(4, 'coin'),
    },
  ]),
  ...chain('combine_work', 'missions_on_combine_ground', [
    {
      id: 'combine_work_1',
      name: 'Working the Regime’s Ground',
      blurb: 'Ten jobs out of a district the Combine held. You are running the place now.',
      era: 'mid',
      size: 'small',
      target: 10,
      reward: purse('mid', 'small'),
    },
    {
      id: 'combine_work_2',
      name: 'Fifty Off the Regime',
      blurb: 'Fifty jobs out of ground that used to be theirs.',
      era: 'mid',
      size: 'medium',
      target: 50,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'combine_work_3',
      name: 'Two Hundred in the Old Precincts',
      blurb: "Two hundred jobs out of the regime's districts. Nobody files a report about it.",
      era: 'late',
      size: riseSize(4),
      target: 200,
      reward: rise(4, 'coin'),
    },
    {
      id: 'combine_work_4',
      name: 'Their Ground, Your Schedule',
      blurb: 'Six hundred jobs out of ground the Combine used to hold.',
      era: 'late',
      size: riseSize(5),
      target: 600,
      reward: rise(5, 'coin'),
    },
  ]),
];

// --- fighting ---

const FIGHTING: FeatSpec[] = [
  ...chain('fights', 'battles_fought', [
    {
      id: 'fights_1',
      name: 'First Blood',
      blurb: 'Stand in one declared fight, either side of it.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: recruits('early', 'small'),
    },
    {
      id: 'fights_2',
      name: 'Known For It',
      blurb: 'Ten fights. People start checking where you are before they call one.',
      era: 'early',
      size: 'medium',
      target: 10,
      reward: recruits('early', 'medium'),
    },
    {
      id: 'fights_3',
      name: 'A Standing Army',
      blurb: 'Fifty. The city has a shape and you are part of it.',
      era: 'mid',
      size: 'medium',
      target: 50,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'fights_4',
      name: 'The War',
      blurb: 'Two hundred fights. Somebody will write this down eventually.',
      era: 'late',
      size: 'large',
      target: 200,
      reward: spoils('late', 'large'),
    },
    {
      id: 'fights_5',
      name: 'Five Hundred Fights',
      blurb: 'Stood in. Won or lost is a different ledger entirely.',
      era: 'late',
      size: 'large',
      target: 500,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'fights_6',
      name: 'Always Somewhere',
      blurb: 'Twelve hundred declared fights. There is rarely a week with none in it.',
      era: 'late',
      size: 'large',
      target: 1_200,
      reward: rise(5, 'bodies'),
    },
    {
      id: 'fights_7',
      name: 'The Permanent War',
      blurb: 'Two thousand eight hundred. It stopped having a beginning.',
      era: 'late',
      size: 'large',
      target: 2_800,
      reward: rise(6, 'bodies'),
    },
    {
      id: 'fights_8',
      name: 'Six Thousand Called',
      blurb: 'Fights you stood in. The city has fewer people than that.',
      era: 'late',
      size: 'large',
      target: 6_000,
      reward: rise(7, 'bodies'),
    },
  ]),
  ...chain('wins', 'battles_won', [
    {
      id: 'wins_1',
      name: 'Win One',
      blurb: 'Take a fight and hold the ground at the end of it.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: recruits('early', 'medium'),
    },
    {
      id: 'wins_2',
      name: 'Ten Straight',
      blurb: 'Ten wins. The first one was luck. These are not.',
      era: 'mid',
      size: 'medium',
      target: 10,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'wins_3',
      name: 'Undefeated Enough',
      blurb: 'Fifty wins. Nobody counts your losses out loud any more.',
      era: 'late',
      size: 'medium',
      target: 50,
      reward: recruits('late', 'medium'),
    },
    {
      id: 'wins_4',
      name: 'Two Hundred Standing',
      blurb: 'Two hundred fights won. There is a version of the city where you lost one.',
      era: 'late',
      size: 'large',
      target: 200,
      reward: spoils('late', 'large'),
    },
    {
      id: 'wins_5',
      name: 'Four Hundred and Fifty Held',
      blurb: 'Won, and the ground was still yours in the morning.',
      era: 'late',
      size: 'large',
      target: 450,
      reward: rise(4, 'coin'),
    },
    {
      id: 'wins_6',
      name: 'A Thousand Wins',
      blurb: 'The losses are a footnote somebody else keeps.',
      era: 'late',
      size: 'large',
      target: 1_000,
      reward: rise(5, 'coin'),
    },
    {
      id: 'wins_7',
      name: 'They Send Somebody Else',
      blurb: 'Two thousand two hundred wins. Crews take the long way round your blocks.',
      era: 'late',
      size: 'large',
      target: 2_200,
      reward: rise(6, 'coin'),
    },
    {
      id: 'wins_8',
      name: 'Nobody Left to Beat',
      blurb: 'Four and a half thousand fights won. The board runs out of names before you do.',
      era: 'late',
      size: 'large',
      target: 4_500,
      reward: rise(7, 'coin'),
    },
  ]),
  ...chain('attack', 'battles_attacked_won', [
    {
      id: 'attack_1',
      name: 'Go and Take It',
      blurb: 'Win five fights you called yourself.',
      era: 'early',
      size: 'medium',
      target: 5,
      reward: spoils('early', 'medium'),
    },
    {
      id: 'attack_2',
      name: 'On the Front Foot',
      blurb: 'Twenty five. Waiting is for people with less to gain.',
      era: 'mid',
      size: 'medium',
      target: 25,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'attack_3',
      name: 'Everything Is Somebody Else’s',
      blurb: 'A hundred fights called and won. The map moves when you walk.',
      era: 'late',
      size: 'large',
      target: 100,
      reward: spoils('late', 'large'),
    },
    {
      id: 'attack_4',
      name: 'Two Hundred and Fifty Called',
      blurb: 'Fights you started, and finished.',
      era: 'late',
      size: 'large',
      target: 250,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'attack_5',
      name: 'Always the One Knocking',
      blurb: 'Six hundred won on somebody else’s ground.',
      era: 'late',
      size: 'large',
      target: 600,
      reward: rise(5, 'bodies'),
    },
    {
      id: 'attack_6',
      name: 'The Weather Comes to Them',
      blurb: 'Fourteen hundred fights called and won.',
      era: 'late',
      size: 'large',
      target: 1_400,
      reward: rise(6, 'bodies'),
    },
    {
      id: 'attack_7',
      name: 'Three Thousand Uninvited',
      blurb: 'Won on ground that belonged to somebody else when the day started.',
      era: 'late',
      size: 'large',
      target: 3_000,
      reward: rise(7, 'bodies'),
    },
  ]),
  ...chain('defend', 'battles_defended_won', [
    {
      id: 'defend_1',
      name: 'Hold the Door',
      blurb: 'Turn back three fights called on your ground.',
      era: 'early',
      size: 'medium',
      target: 3,
      reward: purse('early', 'medium'),
    },
    {
      id: 'defend_2',
      name: 'Nobody Gets In',
      blurb: 'Fifteen holds. The Gate is doing what it was built for.',
      era: 'mid',
      size: 'medium',
      target: 15,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'defend_3',
      name: 'They Stopped Trying',
      blurb: 'Sixty holds. The street finds somewhere easier to be.',
      era: 'late',
      size: 'large',
      target: 60,
      reward: purse('late', 'large'),
    },
    {
      id: 'defend_4',
      name: 'A Hundred and Fifty Held',
      blurb: 'Fights called on you that went nowhere at all.',
      era: 'late',
      size: 'large',
      target: 150,
      reward: rise(6, 'coin'),
    },
    {
      id: 'defend_5',
      name: 'The Wall',
      blurb: 'Three hundred and eighty holds. The Gate has paid for itself many times over.',
      era: 'late',
      size: 'large',
      target: 380,
      reward: rise(7, 'coin'),
    },
    {
      id: 'defend_6',
      name: 'Nobody Knocks Twice',
      blurb: 'Nine hundred holds. The city learned this one the slow way.',
      era: 'late',
      size: 'large',
      target: 900,
      reward: rise(8, 'coin'),
    },
  ]),
  ...chain('deployed', 'bodies_deployed', [
    {
      id: 'deployed_1',
      name: 'Send Somebody',
      blurb: 'Commit fifty units to declared fights. They do not all come back.',
      era: 'early',
      size: 'small',
      target: 50,
      reward: recruits('early', 'small'),
    },
    {
      id: 'deployed_2',
      name: 'A Column',
      blurb: 'Five hundred units committed. The quartermaster has opinions.',
      era: 'mid',
      size: 'small',
      target: 500,
      reward: recruits('mid', 'small'),
    },
    {
      id: 'deployed_3',
      name: 'Numbers',
      blurb: 'Five thousand. You stopped knowing their names a long way back.',
      era: 'late',
      size: 'medium',
      target: 5_000,
      reward: recruits('late', 'medium'),
    },
    {
      id: 'deployed_4',
      name: 'Fifteen Thousand Sent',
      blurb: 'Committed to declared fights. Most of it came back.',
      era: 'late',
      size: 'medium',
      target: 15_000,
      reward: rise(3, 'bodies'),
    },
    {
      id: 'deployed_5',
      name: 'The Levy',
      blurb: 'Forty five thousand units put on the ground, one deployment at a time.',
      era: 'late',
      size: 'large',
      target: 45_000,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'deployed_6',
      name: 'More Than the District Holds',
      blurb: 'A hundred and thirty thousand committed. The beds never saw most of them.',
      era: 'late',
      size: 'large',
      target: 130_000,
      reward: rise(5, 'bodies'),
    },
    {
      id: 'deployed_7',
      name: 'Everything You Ever Had',
      blurb: 'Three hundred and eighty thousand units sent out over a lifetime.',
      era: 'late',
      size: 'large',
      target: 380_000,
      reward: rise(6, 'bodies'),
    },
  ]),
  ...chain('committed', 'supply_deployed', [
    {
      id: 'muster_1',
      name: 'A Hundred on the Ground',
      blurb: 'Field units worth a hundred unit slots across your fights.',
      era: 'early',
      size: 'medium',
      target: 100,
      reward: recruits('early', 'medium'),
    },
    {
      id: 'muster_2',
      name: 'Five Hundred',
      blurb: 'The same again, five times over. Beds are the real limit.',
      era: 'mid',
      size: 'medium',
      target: 500,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'muster_3',
      name: 'Two and a Half Thousand',
      blurb: 'Unit slots enough to empty a district. Most of them were yours.',
      era: 'late',
      size: 'large',
      target: 2_500,
      reward: recruits('late', 'large'),
    },
    {
      id: 'muster_4',
      name: 'Eight Thousand Slots',
      blurb: 'Unit slots committed. Somebody had to find beds for all of it first.',
      era: 'late',
      size: 'large',
      target: 8_000,
      reward: rise(6, 'bodies'),
    },
    {
      id: 'muster_5',
      name: 'The Standing Army',
      blurb: 'Twenty five thousand unit slots put on the ground.',
      era: 'late',
      size: 'large',
      target: 25_000,
      reward: rise(7, 'bodies'),
    },
    {
      id: 'muster_6',
      name: 'Weight, Not Numbers',
      blurb: 'Eighty thousand unit slots committed. Heavy things, mostly.',
      era: 'late',
      size: 'large',
      target: 80_000,
      reward: rise(8, 'bodies'),
    },
  ]),
  ...chain('kills', 'kills', [
    {
      id: 'kills_1',
      name: 'Twenty Five Down',
      blurb: 'The other side stops being an abstraction.',
      era: 'early',
      size: 'small',
      target: 25,
      reward: recruits('early', 'small'),
    },
    {
      id: 'kills_2',
      name: 'Five Hundred Down',
      blurb: 'Killed in fights you were part of. The Infirmary has seen worse weeks.',
      era: 'mid',
      size: 'medium',
      target: 500,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'kills_3',
      name: 'A Number, Not a Word',
      blurb: 'Five thousand killed. There is no way to say that which is not a number.',
      era: 'late',
      size: 'large',
      target: 5_000,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'kills_4',
      name: 'Ten Thousand Down',
      blurb: 'Twice the figure nobody wanted to say out loud the first time.',
      era: 'late',
      size: 'large',
      target: 10_000,
      reward: rise(6, 'bodies'),
    },
    {
      id: 'kills_5',
      name: 'The Infirmary Stopped Asking',
      blurb: 'Twenty thousand killed in fights you stood in. Nobody takes a statement any more.',
      era: 'late',
      size: 'large',
      target: 20_000,
      reward: rise(7, 'bodies'),
    },
    {
      id: 'kills_6',
      name: 'Somebody Is Writing This Down',
      blurb: 'Thirty five thousand. There are people whose whole trade is the record of it.',
      era: 'late',
      size: 'large',
      target: 35_000,
      reward: rise(8, 'bodies'),
    },
    {
      id: 'kills_7',
      name: 'Sixty Thousand',
      blurb: 'Killed. There is no line of prose left that improves on the figure.',
      era: 'late',
      size: 'large',
      target: 60_000,
      reward: rise(9, 'bodies'),
    },
    {
      id: 'kills_8',
      name: 'Six Figures',
      blurb: 'A hundred thousand dead in your fights. The city keeps the number and not the names.',
      era: 'late',
      size: 'large',
      target: 100_000,
      reward: rise(10, 'bodies'),
    },
    {
      id: 'kills_9',
      name: 'The Long List',
      blurb: 'A hundred and seventy thousand. It is read out on a day set aside for reading it.',
      era: 'late',
      size: 'large',
      target: 170_000,
      reward: rise(11, 'bodies'),
    },
    {
      id: 'kills_10',
      name: 'What the War Cost',
      blurb:
        'Two hundred and eighty thousand killed. The war is whatever it is you have been doing.',
      era: 'late',
      size: 'large',
      target: 280_000,
      reward: rise(12, 'bodies'),
    },
  ]),

  /*
   * The fights worth telling somebody about (maintainer request, 2026-09-18).
   *
   * Everything above this point counts fights. These count *particular* fights: the one you had no
   * business winning, the one nobody died in, the one that was over in a round. A board made only
   * of counters rewards showing up, and showing up is the one thing a player is going to do anyway.
   *
   * The thresholds are in `feats/battle.ts` rather than here, so a blurb promising a line twice
   * your own and the settler that decides it cannot drift apart. Force is the unit slots that
   * stand in the line: see the note there for why counting bodies would make this ladder farmable
   * with Razors, and why counting a district's porters made it farmable against a warehouse.
   */
  /**
   * Fights won by what the grade makes them (maintainer, 2026-09-28: "add feats that have to do
   * with mission difficulty"). One ladder per category, so the board says how far up the fight
   * ladder a crew has come and how often it has been there.
   *
   * `siege_held` and `fight_five` were the solo feats for the top two rungs when the Fight I to V
   * tiers became grades; they head the Siege and Mayhem ladders now, with their ids, so a feat
   * already won stays won.
   */
  ...chain(
    'skirmishes',
    'fights_won_in_category',
    [
      {
        id: 'skirmish_1',
        name: 'Street Scrap',
        blurb: 'Win five Skirmishes off the board. Pipes, grudges and a crew that stayed standing.',
        era: 'early',
        size: 'small',
        target: 5,
        reward: purse('early', 'small'),
      },
      {
        id: 'skirmish_2',
        name: 'Known on the Block',
        blurb: 'Twenty five Skirmishes won. The street has stopped picking fights with you.',
        era: 'early',
        size: 'medium',
        target: 25,
        reward: spoils('early', 'medium'),
      },
    ],
    'skirmish',
  ),
  ...chain(
    'battles_graded',
    'fights_won_in_category',
    [
      {
        id: 'battle_1',
        name: 'Proper Fight',
        blurb: 'Win a Battle off the board. Wardens, a checkpoint, somebody with a real gun.',
        era: 'mid',
        size: 'small',
        target: 1,
        reward: purse('mid', 'small'),
      },
      {
        id: 'battle_2',
        name: 'Regular Work',
        blurb: 'Fifteen Battles won. The Combine has started sending more of them.',
        era: 'mid',
        size: 'medium',
        target: 15,
        reward: spoils('mid', 'medium'),
      },
    ],
    'battle',
  ),
  ...chain(
    'sieges',
    'fights_won_in_category',
    [
      {
        id: 'siege_held',
        name: 'A Siege Held',
        blurb: 'Win a Siege off the board. Walls, snipers on them, and you went through anyway.',
        era: 'late',
        size: 'medium',
        target: 1,
        reward: kit('late', 'medium'),
      },
      {
        id: 'siege_2',
        name: 'Wallbreakers',
        blurb: 'Ten Sieges won. Somewhere a Combine engineer is redrawing a wall because of you.',
        era: 'late',
        size: 'large',
        target: 10,
        reward: kit('late', 'large'),
      },
    ],
    'siege',
  ),
  ...chain(
    'mayhem',
    'fights_won_in_category',
    [
      {
        id: 'fight_five',
        name: 'The Heaviest Thing They Send',
        blurb: 'Win a Mayhem. The worst the Combine has, and you held it.',
        era: 'late',
        size: 'large',
        target: 1,
        reward: rise(6, 'bodies'),
      },
      {
        id: 'mayhem_2',
        name: 'Their Worst, Twice Over',
        blurb: 'Five Mayhems won. They have run out of worse things to send.',
        era: 'late',
        size: 'large',
        target: 5,
        reward: rise(7, 'bodies'),
      },
    ],
    'mayhem',
  ),
  /**
   * Work landed at each letter of the grade ladder (2026-09-28). The grade is the one number on a
   * card that says how far a crew has come, so each new letter is a feat and staying there is a
   * ladder. From D, because F and E are where every crew starts and a feat for turning up is not
   * one. The first rung of each keeps the id the solo feat it replaced had.
   */
  ...chain(
    'graded_d',
    'jobs_won_at_letter',
    [
      {
        id: 'graded_d',
        name: 'A D on the Stamp',
        blurb: 'Land a job graded D. Real work, with real people on the other side of it.',
        era: 'early',
        size: 'small',
        target: 1,
        reward: purse('early', 'small'),
      },
      {
        id: 'graded_d_2',
        name: 'Steady Hands',
        blurb: 'Land twenty jobs graded D. The Combine knows your crew by its work.',
        era: 'mid',
        size: 'small',
        target: 20,
        reward: purse('mid', 'small'),
      },
    ],
    'D',
  ),
  ...chain(
    'graded_c',
    'jobs_won_at_letter',
    [
      {
        id: 'graded_c',
        name: 'A C on the Stamp',
        blurb: 'Land a job graded C. The Combine stops treating you as weather.',
        era: 'mid',
        size: 'small',
        target: 1,
        reward: purse('mid', 'small'),
      },
      {
        id: 'graded_c_2',
        name: 'C for Consistent',
        blurb: 'Land twenty jobs graded C. It is not luck when it happens every week.',
        era: 'mid',
        size: 'medium',
        target: 20,
        reward: spoils('mid', 'medium'),
      },
    ],
    'C',
  ),
  ...chain(
    'graded_b',
    'jobs_won_at_letter',
    [
      {
        id: 'graded_b',
        name: 'Top of the Pile',
        blurb: 'Land a job graded B. The work that comes with a file on whoever takes it.',
        era: 'mid',
        size: 'medium',
        target: 1,
        reward: purse('mid', 'medium'),
      },
      {
        id: 'graded_b_2',
        name: 'A Thick File',
        blurb: 'Land fifteen jobs graded B. The file on your crew needs a second box.',
        era: 'late',
        size: 'medium',
        target: 15,
        reward: kit('late', 'medium'),
      },
    ],
    'B',
  ),
  ...chain(
    'graded_a',
    'jobs_won_at_letter',
    [
      {
        id: 'graded_a',
        name: 'First Class',
        blurb: 'Land a job graded A. Most crews in the city never see one of these cards.',
        era: 'late',
        size: 'medium',
        target: 1,
        reward: kit('late', 'medium'),
      },
      {
        id: 'graded_a_2',
        name: 'Nothing Less',
        blurb: 'Land ten jobs graded A. The board has stopped offering you anything smaller.',
        era: 'late',
        size: 'large',
        target: 10,
        reward: kit('late', 'large'),
      },
    ],
    'A',
  ),
  ...chain(
    'graded_s',
    'jobs_won_at_letter',
    [
      {
        id: 'graded_s',
        name: 'Off the Scale',
        blurb: 'Land a job graded S. There is no letter above it.',
        era: 'late',
        size: 'large',
        target: 1,
        reward: rise(6, 'bodies'),
      },
      {
        id: 'graded_s_2',
        name: 'Past the Top',
        blurb: 'Land five jobs graded S. The stamp ran out of letters and you kept going.',
        era: 'late',
        size: 'large',
        target: 5,
        reward: rise(7, 'bodies'),
      },
    ],
    'S',
  ),
  /**
   * Plain work landed against the odds: a leader the card gave under one chance in three
   * (`LONG_ODDS_CHANCE`). The grade system's own long shot, and a feat for taking one.
   */
  ...chain('long_odds', 'jobs_won_long_odds', [
    {
      id: 'long_odds_1',
      name: 'Long Odds',
      blurb: 'Land a job the card gave you under one chance in three.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: purse('early', 'small'),
    },
    {
      id: 'long_odds_2',
      name: 'Nobody Told Them',
      blurb: 'Land ten jobs against those odds. Somebody at the Combine is checking the grades.',
      era: 'mid',
      size: 'medium',
      target: 10,
      reward: spoils('mid', 'medium'),
    },
  ]),
  ...chain('odds', 'battles_won_outnumbered', [
    {
      id: 'odds_1',
      name: 'Against the Odds',
      blurb: 'Win a fight where the line facing you was twice the size of your own.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'odds_2',
      name: 'A Habit of It',
      blurb: 'Ten wins at two to one against. It stops being a story and starts being a method.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'odds_3',
      name: 'The Smaller Side',
      blurb: 'Fifty won while outnumbered. Nobody sizes you up by what you brought any more.',
      era: 'late',
      size: 'large',
      target: 50,
      reward: spoils('late', 'large'),
    },
  ]),
  ...chain('overwhelmed', 'battles_won_overwhelmed', [
    {
      id: 'overwhelmed_1',
      name: 'Four to One',
      blurb: 'Win a fight where they had four unit slots in the line for every one of yours.',
      era: 'late',
      size: 'medium',
      target: 1,
      reward: recruits('late', 'medium'),
    },
    {
      id: 'overwhelmed_2',
      name: 'Five Times Over',
      blurb: 'Five wins at four to one against. The first was the dice. These are not.',
      era: 'late',
      size: 'large',
      target: 5,
      reward: spoils('late', 'large'),
    },
    {
      id: 'overwhelmed_3',
      name: 'They Stopped Counting',
      blurb: 'Twenty five fights won at four to one against. Bringing numbers has stopped helping.',
      era: 'late',
      size: 'large',
      target: 25,
      reward: rise(4, 'bodies'),
    },
  ]),
  ...chain('unbloodied', 'battles_won_flawless', [
    {
      id: 'unbloodied_1',
      name: 'Everybody Home',
      blurb: 'Win a fight and walk every single unit back off the field.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'unbloodied_2',
      name: 'Not a Scratch',
      blurb: 'Fifteen fights won without burying anybody. The crew has noticed.',
      era: 'late',
      size: 'medium',
      target: 15,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'unbloodied_3',
      name: 'Nobody Buried',
      blurb: 'Seventy five wins, and not one casualty across the lot of them.',
      era: 'late',
      size: 'large',
      target: 75,
      reward: rise(4, 'coin'),
    },
  ]),
  /**
   * §E: the fights the Netrunners were the reason for (maintainer, 2026-09-18).
   *
   * A jammer kills almost nobody, so every other battle ladder in this file is blind to one: a
   * crew that wins on the back of forty per cent off the enemy's armour reads on the board as a
   * crew that won. The threshold is in `feats/battle.ts` with the other four, so a blurb
   * promising a real jam and the settler that decides it cannot drift apart.
   */
  ...chain('jammed', 'battles_won_jamming', [
    {
      id: 'jammed_1',
      name: 'In Their Systems',
      blurb: 'Win a fight with your jammers deep enough in the other side to be worth bringing.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'jammed_2',
      name: 'Nothing Fired Straight',
      blurb: 'Ten wins where the other crew never found out why their plate stopped working.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'jammed_3',
      name: 'The Quiet War',
      blurb: 'Forty fights decided by people who barely fired a shot between them.',
      era: 'late',
      size: 'large',
      target: 40,
      reward: rise(4, 'bodies'),
    },
  ]),
  /**
   * §A4: the fights that were decided days before they were called (maintainer, 2026-09-18).
   *
   * A cell is the only force in the game that can be somewhere before its crew has announced
   * they want it (`sleepers.ts`), and nothing else on the board can see that it happened: the
   * Sleepers wake into an ordinary deployment and the report names them like anybody else. This
   * ladder is the one place the *setup* is counted rather than the fight.
   *
   * `battles_won_planted` needs a real enemy, unlike the jam: a cell woken onto an empty lot is
   * a walk-in, and without the clause the chain would measure how much of the map is unheld.
   */
  ...chain('planted', 'battles_won_planted', [
    {
      id: 'planted_1',
      name: 'Already Inside',
      blurb: 'Win a fight on ground you had put people on before you called it.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'planted_2',
      name: 'The Long Game',
      blurb: 'Ten fights that were over before anybody knew they had started.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'planted_3',
      name: 'Nobody Saw Them Arrive',
      blurb: 'Thirty. The city has stopped being able to tell where your people are.',
      era: 'late',
      size: 'large',
      target: 30,
      reward: rise(4, 'bodies'),
    },
  ]),
  /**
   * §A5: the Anodics, and the fights won inside the racket they brought (2026-09-19).
   *
   * `loud` is the only rule in the game whose weapon is the *ground*: the label goes onto the
   * other side's reading of the battlefield and what it costs them is decided by their own
   * sheets, so a crew that brings Anodics against something that hunts by ear has done something
   * a report will never quite name. This is the one place it is counted.
   *
   * Shallower than the cell's ladder and starting earlier, because Anodics are rabble behind a
   * level-two Scrapyard rather than a specialist behind a location: bringing some is an early
   * decision, and the chain should be climbable by a crew making it.
   */
  ...chain('loud', 'battles_won_loud', [
    {
      id: 'loud_1',
      name: 'Bring the Noise',
      blurb: 'Win a fight with Anodics in the line, on ground they made unlistenable.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: recruits('early', 'small'),
    },
    {
      id: 'loud_2',
      name: 'Nobody Heard the Order',
      blurb: 'Fifteen. Whole crews have walked into your racket and lost track of each other.',
      era: 'mid',
      size: 'medium',
      target: 15,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'loud_3',
      name: 'The Din',
      blurb: 'Sixty fights decided by how loud you were willing to be.',
      era: 'late',
      size: 'large',
      target: 60,
      reward: rise(4, 'bodies'),
    },
  ]),
  ...chain('routs', 'battles_won_lopsided', [
    {
      id: 'routs_1',
      name: 'Ten for One',
      blurb: 'Win a fight killing ten of theirs for every one of yours, and at least ten.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'routs_2',
      name: 'One Sided',
      blurb: 'Twenty fights over before the other crew worked out what they had walked into.',
      era: 'late',
      size: 'medium',
      target: 20,
      reward: recruits('late', 'medium'),
    },
    {
      id: 'routs_3',
      name: 'A Bad Trade to Take',
      blurb: 'A hundred routs. The arithmetic of fighting you is public, and it is ugly.',
      era: 'late',
      size: 'large',
      target: 100,
      reward: spoils('late', 'large'),
    },
  ]),
  ...chain('sacked', 'districts_raided', [
    {
      id: 'sacked_1',
      name: 'Inside the Wall',
      blurb: 'Break into a district somebody lives in and come back out with their stock.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'sacked_2',
      name: 'Ten Doors In',
      blurb: 'Ten districts broken into. Those roofs take weeks to come back.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: purse('late', 'medium'),
    },
    {
      id: 'sacked_3',
      name: 'The Sacking Season',
      blurb: 'Forty break-ins. There are districts that budget for you now.',
      era: 'late',
      size: 'large',
      target: 40,
      reward: rise(4, 'coin'),
    },
  ]),
  ...chain('repelled', 'raids_repelled', [
    {
      id: 'repelled_1',
      name: 'Not Today',
      blurb: 'Turn back a break-in on the district you live in.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'repelled_2',
      name: 'The Door Holds',
      blurb: 'Ten raids on your own roofs, and ten crews sent home with nothing.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'repelled_3',
      name: 'The District Holds',
      blurb:
        'Forty break-ins on your district, every one of them thrown back with the gate already down.',
      era: 'late',
      size: 'large',
      target: 40,
      reward: rise(4, 'bodies'),
    },
  ]),
  /*
   * Retargeted to the softened traps (maintainer, 2026-09-29). The top rung was 5,000, and the
   * biggest trap then stopped at 34 kills: at least 148 Flooded Cellars at list price.
   *
   * A trap now takes `bite` times the square root of the column (`trapBite`), so on a column of 200
   * the five that bite take 2, 2, 3, 3 and 4, 2.8 on average, and Razor Wire takes nobody. Ten is
   * four traps sprung. 120 is 43, between the 30 and the 100 of the `sprung` ladder. 500 is 179,
   * short of the 200 sprung for Every Way In Is Bad, or 56 Flooded Cellars on the 1,000-strong
   * columns of the late game (9 each). The cheapest way there is Pressure Plates: 250 of them on
   * columns of 200, 175,000 scrap at list price against the 828,800 the old rung asked.
   */
  ...chain('snares', 'trap_kills', [
    {
      id: 'snares_1',
      name: 'Before They Knew',
      blurb: 'Ten units taken by your traps before a shot was fired at anybody.',
      era: 'mid',
      size: 'small',
      target: 10,
      reward: purse('mid', 'small'),
    },
    {
      id: 'snares_2',
      name: 'The Ground Is Wired',
      blurb: 'A hundred and twenty killed by things buried under the approach.',
      era: 'late',
      size: 'medium',
      target: 120,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'snares_3',
      name: 'Nothing Walks In Clean',
      blurb: 'Five hundred taken by traps. Columns slow right down two blocks out.',
      era: 'late',
      size: 'large',
      target: 500,
      reward: rise(4, 'bodies'),
    },
  ]),
  ...chain('breaker', 'gate_levels_broken', [
    {
      id: 'breaker_1',
      name: 'Knock Knock',
      blurb: 'Take a gate down a level by walking a Colossus into the fight behind it.',
      era: 'late',
      size: 'small',
      target: 1,
      reward: purse('late', 'small'),
    },
    {
      id: 'breaker_2',
      name: 'Rubble Merchant',
      blurb: 'Twenty five gate levels brought down. Masons in the city know your name.',
      era: 'late',
      size: 'medium',
      target: 25,
      reward: spoils('late', 'medium'),
    },
  ]),
  ...chain('ring', 'runners_caught', [
    {
      id: 'ring_1',
      name: 'Nowhere to Run',
      blurb: 'Stop ten beaten runners on their way out with a ring of your own.',
      era: 'late',
      size: 'small',
      target: 10,
      reward: purse('late', 'small'),
    },
    {
      id: 'ring_2',
      name: 'The Ring Holds',
      blurb: 'Two hundred and fifty runners cut off. Losing to you is expensive twice over.',
      era: 'late',
      size: 'medium',
      target: 250,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'ring_3',
      name: 'No Way Back',
      blurb: 'Two and a half thousand caught leaving. Nobody gets home to tell it.',
      era: 'late',
      size: 'large',
      target: 2_500,
      reward: spoils('late', 'large'),
    },
  ]),
];

// --- the Combine ---

/**
 * The Combine (maintainer, 2026-09-19): the regime that holds the city, on its own card.
 *
 * Six of the eight contested districts are the Combine's and the theme of the whole map is that
 * it has been taken (`city/combine.ts`). Every ladder in the fighting section is blind to that:
 * `kills` does not know whether the dead were looters or Greycoats, and `taken` counts a plot
 * off another crew the same as one off the regime. So a crew that spent a month working its way
 * up from the Docks to the Spire read on the board as a crew that had fought a lot. The measures
 * here are tallied at the settle of any fight whose defender was the regime
 * (`apps/server/src/feats/tally.ts`, `tallyCombineFight`), and nothing else moves them.
 *
 * ## One ladder per uniform
 *
 * The four common units are the ladder the city is built as: the conscript Levy on the cheapest
 * ground, the Greycoats behind them as the difficulty rises, the Enforcers from the Annexes, the
 * Suppressors on the Blacksite (`combineGarrison`). A ladder per unit is therefore a ladder up
 * the map, and the eras follow it: nobody meets a Suppressor early. The targets are sized to the
 * numbers each one turns up in, which is why the Levy's rungs are ten times the Suppressor's.
 *
 * ## The three leaders are standalones
 *
 * The regime's garrisons and the looters' erode through the week and are put back at Sunday
 * midnight, Athens time, on every plot the regime or the looters still hold. A leader is a body in
 * his plot's garrison, so he comes back only if he fell in a fight the regime won. Once his plot
 * is taken he is gone for good: nothing hands a taken plot back to the regime (maintainer,
 * 2026-09-29), so each kill feat is one crew's in the life of the world.
 *
 * So these are `solo` at a target of one. Killing a leader is something a crew has done or has
 * not, and the first kill is the whole of what there is to reward.
 *
 * They pay at the top of the late band because each one is the end of a district, and the Chapel,
 * which is Directive Xero's own plot, has a feat of its own for being held afterwards.
 *
 * ## The two crew measures
 *
 * `combine_districts_held` and `chapel_held` are read off the control map rather than tallied,
 * for the reason every holding measure is: ground can be taken back, and a feat that asked "have
 * you ever" would stay lit over a district the regime has walked back into.
 *
 * Both count the whole world and not one city (2026-09-24). Six was the regime's ground while
 * Ashfall was the world; Terminus put the Hill, the Viaduct, the Last Platform and the Blockhouse
 * under the same flag and a second chapel inside Control, so the ladders end on ten and on two,
 * derived off the map in `feats/world.ts` and bounded there by `catalog.test.ts`. It is the same
 * regime either side of the frontier, which is why neither measure asks which city you are in.
 *
 * ## The turncoats
 *
 * `units_turned` is the one ladder in the catalogue that counts something that happened *to* the
 * crew. Directive Xero's Change of Heart takes the units that would have been intimidated for the
 * one fight, and they are dead after it (maintainer, 2026-09-29), and the board would otherwise
 * say nothing about it at all. It pays in experience, which
 * is what a lost squad is worth, and the blurbs do not pretend it was a good day.
 */
const COMBINE: FeatSpec[] = [
  ...chain('regime', 'combine_kills', [
    {
      id: 'regime_1',
      name: 'The First Ten',
      blurb: 'Ten of the Combine down. Levy, most likely, on the Docks. The regime has a face now.',
      era: 'early',
      size: 'small',
      target: 10,
      reward: recruits('early', 'small'),
    },
    {
      id: 'regime_2',
      name: 'A Hundred in Grey',
      blurb:
        'A hundred of the regime killed in your fights. Their replacements have a number and orders.',
      era: 'mid',
      size: 'small',
      target: 100,
      reward: spoils('mid', 'small'),
    },
    {
      id: 'regime_3',
      name: 'A Bad Quarter for the Ministry',
      blurb:
        'Five hundred dead in the Combine’s own ledger, all of them yours. Somebody upstairs has noticed.',
      era: 'mid',
      size: 'medium',
      target: 500,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'regime_4',
      name: 'Two Thousand Uniforms',
      blurb: 'Two thousand of the regime killed. The Blacksite drill square has gaps in the ranks.',
      era: 'late',
      size: 'medium',
      target: 2_000,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'regime_5',
      name: 'The Conscription Notices',
      blurb:
        'Six thousand of the Combine dead. The Levy is being raised from streets that used to be exempt.',
      era: 'late',
      size: 'large',
      target: 6_000,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'regime_6',
      name: 'What the Spire Cannot Replace',
      blurb:
        'Fifteen thousand of the regime killed in your fights. There is no district left that can spare them.',
      era: 'late',
      size: 'large',
      target: 15_000,
      reward: rise(6, 'bodies'),
    },
  ]),
  ...chain(
    'levy',
    'combine_kills_of',
    [
      {
        id: 'levy_1',
        name: 'Fortnight of Drill',
        blurb:
          'Twenty five conscripts of the Civic Levy killed. A surplus blade and two weeks of training each.',
        era: 'early',
        size: 'small',
        target: 25,
        reward: purse('early', 'small'),
      },
      {
        id: 'levy_2',
        name: 'Every Street Corner',
        blurb:
          'Two hundred and fifty Levy down. They are on every corner because there are so many of them.',
        era: 'mid',
        size: 'small',
        target: 250,
        reward: purse('mid', 'small'),
      },
      {
        id: 'levy_3',
        name: 'The Quota',
        blurb:
          'A thousand conscripts killed. The Combine calls that a quarter’s intake and raises another.',
        era: 'mid',
        size: 'medium',
        target: 1_000,
        reward: spoils('mid', 'medium'),
      },
      {
        id: 'levy_4',
        name: 'Nobody Left to Conscript',
        blurb:
          'Four thousand of the Levy dead in your fights. The notices go up and the streets stay empty.',
        era: 'late',
        size: 'medium',
        target: 4_000,
        reward: spoils('late', 'medium'),
      },
    ],
    'civic_levy',
  ),
  ...chain(
    'greycoats',
    'combine_kills_of',
    [
      {
        id: 'greycoats_1',
        name: 'A Rifle and a Number',
        blurb:
          'Twenty Greycoats killed. Government infantry, named for the coat, ordered to hold whatever they stood on.',
        era: 'early',
        size: 'medium',
        target: 20,
        reward: recruits('early', 'medium'),
      },
      {
        id: 'greycoats_2',
        name: 'The Coats Come Off',
        blurb: 'Two hundred Greycoats down. The Steelbelt is full of grey cloth nobody claims.',
        era: 'mid',
        size: 'small',
        target: 200,
        reward: spoils('mid', 'small'),
      },
      {
        id: 'greycoats_3',
        name: 'A Rifle Company, Twice',
        blurb:
          'Eight hundred Greycoats killed in your fights. The ones who held their ground die on it.',
        era: 'mid',
        size: 'large',
        target: 800,
        reward: recruits('mid', 'large'),
      },
      {
        id: 'greycoats_4',
        name: 'Three Thousand Helmets',
        blurb:
          'Three thousand of the grey infantry dead. The Combine has stopped issuing the number, only the coat.',
        era: 'late',
        size: 'large',
        target: 3_000,
        reward: spoils('late', 'large'),
      },
    ],
    'greycoat',
  ),
  ...chain(
    'enforcers',
    'combine_kills_of',
    [
      {
        id: 'enforcers_1',
        name: 'The Batons Were Not for Show',
        blurb:
          'Ten Street Enforcers killed. Police infantry, more plate than a Greycoat and less patience.',
        era: 'mid',
        size: 'small',
        target: 10,
        reward: purse('mid', 'small'),
      },
      {
        id: 'enforcers_2',
        name: 'Nobody Is Being Arrested',
        blurb:
          'A hundred Enforcers down. What they carried into the Annexes for raids is in your stash now.',
        era: 'mid',
        size: 'medium',
        target: 100,
        reward: contraband('combat_stims', 'adrenaline_syringes', 'banned_explosives'),
      },
      {
        id: 'enforcers_3',
        name: 'The Raids Stop',
        blurb:
          'Four hundred Street Enforcers killed. There are streets the Combine no longer polices on foot.',
        era: 'late',
        size: 'medium',
        target: 400,
        reward: spoils('late', 'medium'),
      },
      {
        id: 'enforcers_4',
        name: 'The Plate Did Not Help',
        blurb:
          'Fifteen hundred Enforcers dead in your fights. Thirty points of armour, and none of it counted.',
        era: 'late',
        size: 'large',
        target: 1_500,
        reward: rise(5, 'bodies'),
      },
    ],
    'street_enforcers',
  ),
  ...chain(
    'suppressors',
    'combine_kills_of',
    [
      {
        id: 'suppressors_1',
        name: 'The Street Is Open',
        blurb:
          'Five Suppressor crews killed. A tripod, a belt and a closed street, and you crossed it anyway.',
        era: 'mid',
        size: 'small',
        target: 5,
        // The answer to a tripod is a bigger gun: pages of the Juggernaut's mount, which is
        // the one sheet in the catalogue about out-shooting a Suppressor rather than out-running it.
        reward: leaves('pg_juggernauts_gun_mount', 2),
      },
      {
        id: 'suppressors_2',
        name: 'Fifty Tripods',
        blurb:
          'Fifty Suppressors down. The Blacksite issues them to the berms and you keep bringing them back in pieces.',
        era: 'late',
        size: 'medium',
        target: 50,
        reward: kit('late', 'medium'),
      },
      {
        id: 'suppressors_3',
        name: 'Nothing Left to Deny',
        blurb:
          'Two hundred and fifty Suppressor crews killed. Area denial needs an area, and you hold it.',
        era: 'late',
        size: 'large',
        target: 250,
        reward: rise(6, 'coin'),
      },
    ],
    'suppressor',
  ),
  /*
   * Sized for one crew in a busy world (maintainer, 2026-09-29). The regime never takes a plot
   * back, so each of its 74 plots in the open cities counts once, for whichever crew takes it
   * first, and every crew on the map is after the same ones. The ladder ran to 50, which asked
   * one crew for two thirds of all of it before anybody else got there.
   */
  ...chain('liberated', 'combine_locations_taken', [
    {
      id: 'liberated_1',
      name: 'Off the Regime',
      blurb:
        'Take one location off the Combine. The Wet Galley on the Docks is as cheap as its ground gets.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: spoils('early', 'medium'),
    },
    {
      id: 'liberated_2',
      name: 'Three Doors the Combine Lost',
      blurb:
        'Three plots taken off the regime. The Docks and the Belt are where they come easiest.',
      era: 'mid',
      size: 'medium',
      target: 3,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'liberated_3',
      name: 'Up the Hill',
      blurb:
        'Six Combine holdings taken, most of a district’s worth, in a city where every crew is after the same doors.',
      era: 'late',
      size: 'medium',
      target: 6,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'liberated_4',
      name: 'New Signage',
      blurb:
        'Ten locations taken off the regime. Whole streets have changed their signage, and the regime is not coming back for them.',
      era: 'late',
      size: 'large',
      target: 10,
      reward: spoils('late', 'large'),
    },
    {
      id: 'liberated_5',
      name: 'The Map Moves One Way',
      blurb:
        'Fifteen Combine holdings taken. The regime never takes a plot back, so every one of them was a first, and there are only so many to go round.',
      era: 'late',
      size: 'large',
      target: 15,
      // Under `annexed_2`, three whole districts held, which is more ground than this and harder
      // to keep: the rung this replaced paid `rise(7)` for fifty.
      reward: rise(5, 'coin'),
    },
  ]),
  ...chain('pushback', 'combine_fights_won', [
    {
      id: 'pushback_1',
      name: 'Against the Uniform',
      blurb:
        'Win a fight against the Combine. Anybody in the city can lose one; this is the other thing.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: spoils('early', 'medium'),
    },
    {
      id: 'pushback_2',
      name: 'Ten Over the Regime',
      blurb: 'Ten fights won against the Combine. The Levy on the Docks flinches at your colours.',
      era: 'mid',
      size: 'medium',
      target: 10,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'pushback_3',
      name: 'A Standing Problem',
      blurb:
        'Forty wins over the regime. There is a file on you in the Annexes and it has a second volume.',
      era: 'late',
      size: 'medium',
      target: 40,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'pushback_4',
      name: 'The Blacksite Takes Notes',
      blurb:
        'A hundred and twenty fights won against the Combine. The rifle company drills against your formations now.',
      era: 'late',
      size: 'large',
      target: 120,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'pushback_5',
      name: 'The Only Uniform Saluted',
      blurb:
        'Three hundred wins over the regime. There are streets where yours is the only uniform that gets saluted.',
      era: 'late',
      size: 'large',
      target: 300,
      reward: rise(6, 'bodies'),
    },
  ]),
  ...chain('clean_sweep', 'combine_fights_won_flawless', [
    {
      id: 'clean_sweep_1',
      name: 'Not One of Ours',
      blurb:
        'Beat the Combine and bring every unit home. The Suppressors are supposed to make that impossible.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'clean_sweep_2',
      name: 'Ten Clean Against the Regime',
      blurb:
        'Ten fights won over the Combine without burying anybody. The Infirmary has a quiet week.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'clean_sweep_3',
      name: 'The Berms Were Empty',
      blurb: 'Forty flawless wins against the regime. Their area denial denied nothing.',
      era: 'late',
      size: 'large',
      target: 40,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'clean_sweep_4',
      name: 'The Combine Buries, You Do Not',
      blurb:
        'A hundred and twenty fights won against the regime with every unit walked back off the field.',
      era: 'late',
      size: 'large',
      target: 120,
      reward: rise(6, 'coin'),
    },
  ]),
  /**
   * Won while the district's legendary still lived, so under his power: Standing Orders on every
   * Combine sheet in the Annexes, the Executioner finishing anybody brought down to his line,
   * Directive Xero's line at a hundred morale. It is decided at the settle from the same control
   * rows the engine reads (`combinePresenceOver`), so a fight after the leader has fallen counts
   * for `pushback` only.
   *
   * The figures come off `city/combine.ts` rather than being typed out, because the retune of
   * 2026-09-20 left two of these blurbs describing a power the game no longer had: twenty points
   * off the player's armour, and a morale bonus that had gone to Directive Xero. A number written
   * into copy is a number nothing moves when the mechanic moves.
   */
  ...chain('shadow', 'combine_fights_won_shadowed', [
    {
      id: 'shadow_1',
      name: 'Under His Eye',
      blurb:
        'Win a fight in a district whose Combine legendary was still standing when you won it.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'shadow_2',
      name: 'Ten in His Shadow',
      blurb: `Ten fights won under a living leader’s power. Standing Orders put +${SYNDIC_PENETRATION} penetration and +${SYNDIC_ARMOR} armour on the line facing you, and you won anyway.`,
      era: 'late',
      size: 'medium',
      target: 10,
      reward: recruits('late', 'medium'),
    },
    {
      id: 'shadow_3',
      name: 'Where the Executioner Walks',
      blurb: `Thirty wins in a district its legendary still commands. On the Blacksite anybody brought down to ${Math.round(EXECUTIONER_THRESHOLD * 100)}% of a life dies, and you brought that into the plan.`,
      era: 'late',
      size: 'large',
      target: 30,
      reward: spoils('late', 'large'),
    },
    {
      id: 'shadow_4',
      name: 'A Hundred Morale Means Nothing',
      blurb:
        'Seventy five fights won under a leader’s power. The Combine’s line cannot be intimidated, and it can still be broken.',
      era: 'late',
      size: 'large',
      target: 75,
      reward: rise(8, 'bodies'),
    },
  ]),
  /**
   * Breaking them, not killing them (maintainer, 2026-09-23): a rout pays half a kill's infamy,
   * so a crew built on intimidation earns a name too. Counted off the engine's `fled`, in fights
   * and on battle jobs alike.
   */
  ...chain('broken', 'units_routed', [
    {
      id: 'broken_1',
      name: 'They Ran',
      blurb: 'Twenty enemy units broke and ran from a fight you were in. Half a name each.',
      era: 'early',
      size: 'small',
      target: 20,
      reward: recruits('early', 'small'),
    },
    {
      id: 'broken_2',
      name: 'Nobody Stays For It',
      blurb: 'Two hundred made to run. The other side breaks before the line does.',
      era: 'mid',
      size: 'medium',
      target: 200,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'broken_3',
      name: 'The Sound Of Your Name',
      blurb: 'A thousand routed. They run when they hear who is coming.',
      era: 'late',
      size: 'large',
      target: 1_000,
      reward: rise(4, 'bodies'),
    },
  ]),
  ...chain('turncoats', 'units_turned', [
    {
      id: 'turncoats_1',
      name: 'One of Yours Stayed',
      blurb:
        'Lose a unit to Directive Xero’s Change of Heart. They would have run; instead they crossed the line, fought one fight for him, and were never seen again.',
      era: 'late',
      size: 'small',
      target: 1,
      reward: lesson('late', 'small'),
    },
    {
      id: 'turncoats_2',
      name: 'The Roll Call Is Shorter',
      blurb:
        'Twenty five of your units have gone over to the Combine in the CCS. You paid for every one of them, and every one of them spent its last fight shooting at you.',
      era: 'late',
      size: 'medium',
      target: 25,
      reward: lesson('late', 'medium'),
    },
    {
      id: 'turncoats_3',
      name: 'They Died in Grey',
      blurb:
        'A hundred and fifty of your people changed sides under the Chapel. Each of them fought one fight on the other side of the line, and nobody saw them after it.',
      era: 'late',
      size: 'large',
      target: 150,
      reward: lesson('late', 'large'),
    },
  ]),
  ...chain('annexed', 'combine_districts_held', [
    {
      id: 'annexed_1',
      name: 'A District the Regime Lost',
      blurb:
        'Hold every location in a district that was the Combine’s. The Docks are the first anyone manages.',
      era: 'mid',
      size: 'large',
      target: 1,
      reward: wages('mid', 'large'),
    },
    {
      id: 'annexed_2',
      name: 'Half Their Map',
      blurb: 'Three Combine districts held whole, at the same time, in your name.',
      era: 'late',
      size: 'large',
      target: 3,
      reward: wages('late', 'large'),
    },
    {
      id: 'annexed_3',
      name: 'A City’s Worth',
      blurb:
        'Six of the regime’s districts held whole at once, which is everything it keeps in Ashfall.',
      era: 'late',
      size: 'large',
      target: 6,
      reward: rise(8, 'coin'),
    },
    {
      id: 'annexed_4',
      name: 'The Regime Holds Nothing',
      blurb:
        'Every district the Combine owns, in every city, held whole on the same evening. There is nowhere left it can call its own.',
      era: 'late',
      size: 'large',
      /*
       * The whole of the regime's ground, which is ten districts and no longer six (2026-09-24).
       *
       * Six was Ashfall's share and the ladder ended there because Ashfall was the world. Terminus
       * put the Hill, the Viaduct, the Last Platform and the Blockhouse under the same flag, so
       * the rung that used to mean "the regime holds nothing" came to mean "the regime holds
       * nothing here", which is a different and much smaller sentence. Arca added five more
       * (2026-10-07), which is fifteen.
       */
      target: COMBINE_DISTRICTS.length,
      reward: rise(9, 'coin'),
    },
  ]),
  solo(
    {
      id: 'syndic_slain',
      name: 'The Liaison Is Dead',
      blurb: `Kill the Syndic on the Annexe Uplink. Take the plot and she is gone for good: every yard in the Annexes fights without Standing Orders from then on, no +${SYNDIC_PENETRATION} penetration, no +${SYNDIC_ARMOR} armour.`,
      era: 'late',
      size: 'large',
      target: 1,
      // The Annexes are the factories: one of everything the game will ever ask for in parts.
      reward: kit('late', 'large'),
    },
    'combine_leaders_slain',
    'syndic',
  ),
  solo(
    {
      id: 'executioner_slain',
      name: 'Arrests Resume',
      blurb:
        'Kill the Executioner at the Blacksite Armory. Take the Armory and he is gone for good: nobody on the Blacksite is finished off where they stand again.',
      era: 'late',
      size: 'large',
      target: 1,
      reward: rise(6, 'bodies'),
    },
    'combine_leaders_slain',
    'executioner',
  ),
  solo(
    {
      id: 'directive_xero_slain',
      name: 'The Chapel Is Quiet',
      blurb:
        'Kill Directive Xero in the Chosen Chapel. The Combine in one person, carried out: take the Chapel and he is gone for good, and nobody changes sides for him again.',
      era: 'late',
      size: 'large',
      target: 1,
      reward: rise(8, 'bodies'),
    },
    'combine_leaders_slain',
    'directive_xero',
  ),
  /*
   * Arca's three (maintainer, 2026-10-07), on the same terms as Ashfall's: one open feat a
   * leader, a target of one, late and large, because killing one is the end of a district whatever
   * city it is in. Rewards climb with the ladder the sheets sit on (the Curate is the weakest
   * legendary in the game and the Hierarch stands with Directive Xero).
   */
  solo(
    {
      id: 'curate_slain',
      name: 'The Presses Stop',
      blurb:
        'The Curate dies at the Great Press. Take the press hall and she is gone for good: the Printworks can be read by your runners again, and whatever the city believes about you after that is your own doing.',
      era: 'late',
      size: 'large',
      target: 1,
      reward: rise(5, 'bodies'),
    },
    'combine_leaders_slain',
    'curate',
  ),
  solo(
    {
      id: 'blood_priest_slain',
      name: 'The Basin Is Dry',
      blurb:
        'The Blood Priest dies in the Chapter House. Take it and he is gone for good: the Cloisters stop being Eerie, nobody comes up from the undercroft wet to the elbow again, and the regime there fights with the intimidation it had before him.',
      era: 'late',
      size: 'large',
      target: 1,
      reward: rise(7, 'bodies'),
    },
    'combine_leaders_slain',
    'blood_priest',
  ),
  solo(
    {
      id: 'hierarch_slain',
      name: 'Nobody Left to Teach',
      blurb:
        'The Hierarch dies under the Rose Window. Forty years of instruction carried out of the Nave: take it and he is gone for good, and the evasion he drilled into the regime there goes with him.',
      era: 'late',
      size: 'large',
      target: 1,
      reward: rise(8, 'bodies'),
    },
    'combine_leaders_slain',
    'hierarch',
  ),
  /*
   * The chapels, which became a ladder the day there were two of them (2026-09-24).
   *
   * There was one Chosen Chapel and so one standalone feat, under the rule that a thing with no
   * degrees does not get a ladder. Terminus put a second `combine_chapel` inside Control, and a
   * standalone at a target of one then meant "hold either of them", on a measure that counts both.
   * The rungs are derived off `CHAPEL_LOCATIONS` so a third one arrives with its own rung.
   *
   * They are a city apart on purpose, which makes the top of this the plainest cross-city feat on
   * the board: nobody holds both without a crew in each place.
   */
  ...chain('chapels', 'chapel_held', [
    {
      id: 'chapel_held',
      name: 'Whose Chapel It Is',
      blurb:
        'Hold a Combine chapel: the Chosen Chapel over Ashfall, or the Frontier Chapel inside Control. The regime’s own door, with your colours on it.',
      era: 'late',
      size: 'large',
      target: 1,
      reward: rise(5, 'coin'),
    },
    {
      id: 'chapel_held_2',
      name: 'Both Their Chapels',
      blurb:
        'The Chosen Chapel and the Frontier Chapel, held on the same evening, a frontier apart.',
      era: 'late',
      size: 'large',
      target: CHAPEL_LOCATIONS.length,
      reward: rise(7, 'coin'),
    },
  ]),
];

// --- the week ---

/**
 * The week (maintainer, 2026-09-24): the city runs down, and Monday morning builds it back.
 *
 * Two mechanics landed together and the board had nothing on either of them.
 *
 *   * **The regime's army is spent by the fights it turns up to.** Survivors of a gate or a district
 *     fight go back onto the control rows they were drawn off (`battle/resolve.ts`,
 *     `spendGarrisons`), so a Combine or looter district really can be worn down to nobody across a
 *     week of assaults. Before that write existed its garrison was an immortal defence that was
 *     nonetheless counted as killed.
 *   * **Every plot the regime or the looters still hold is rebuilt at Monday 00:00, Athens time**
 *     (`city/regrowth.ts`), back to the strength the district's difficulty and the location's own
 *     ground say it should have. A plot a crew took is never theirs again, even once the crew lets
 *     it go, so a named leader whose plot fell stays dead (maintainer, 2026-09-29).
 *
 * Between them those two turn the city into something with a tide, and the board is where a player
 * finds out it has one. Two ladders, one per half:
 *
 * **`stripped`** asks for districts emptied. A district counts when nothing of the regime's or the
 * squatters' is left standing anywhere in it and it was this crew's fight that wore the last of them
 * down. Worn down, not taken: a plot a crew holds is neither counted nor a blocker, so clearing six
 * plots and capturing the seventh is `districts_held_whole` rather than this
 * (`apps/server/src/feats/tally.ts` has the three conditions and what each one keeps out).
 *
 * It cannot be farmed inside a week: once a district is empty there is no garrison left to spend, so
 * the counter only moves again after a Monday has put one back. That is deliberately the whole shape
 * of the feat, and it is why the ladder tops out at twenty five rather than at the sixteen districts
 * the map garrisons (`GARRISONED_DISTRICTS`): the number asks for more than one week of the world.
 *
 * The one district a gate fight cannot strip is one with a legendary on it. He is held out of the
 * line (`withoutTheLeader`), so his plot keeps one body however many times the door falls, and the
 * only way to an empty Annexes, Blacksite or Spire is to take his plot off him. That is the rule
 * the erosion was written under, and this ladder is sized knowing it.
 *
 * **`kept`** asks for ground held through the rebuild, one plot per Monday. It is the only thing
 * regrowth adds that a player can chase, and it is deliberately not the same question as
 * `holdings`: that ladder asks how much of the map is yours, and this one asks how long it has
 * stayed yours. A crew standing on twenty five plots banks twenty five a week, so a rung is really a
 * number of plot-weeks; the blurbs put that in the player's words, since nobody says plot-weeks.
 */
const WEEK: FeatSpec[] = [
  ...chain('stripped', 'districts_emptied', [
    {
      id: 'stripped_1',
      name: 'Nobody Left at the Door',
      blurb:
        'Wear every Combine or looter garrison in one district down to nothing. Monday morning stands them all back up, so the week is your clock.',
      era: 'mid',
      size: 'small',
      target: 1,
      reward: spoils('mid', 'small'),
    },
    {
      id: 'stripped_2',
      name: 'Three Blocks Nobody Answers For',
      blurb:
        'Three districts with none of theirs left standing in them. Not taken off them, emptied: whether you then walk in is your business.',
      era: 'mid',
      size: 'medium',
      target: 3,
      reward: recruits('mid', 'medium'),
    },
    {
      id: 'stripped_3',
      name: 'The Weekly Requisition',
      blurb:
        'Ten districts stripped of every garrison on them. The replacements come out every Monday and you keep taking them off the board.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'stripped_4',
      name: 'Faster Than They Can Post Them',
      blurb:
        'Twenty five districts emptied, which is more than the map holds: you have been doing this for weeks and the rebuild has not caught up.',
      era: 'late',
      size: 'large',
      target: 25,
      reward: purse('late', 'large'),
    },
  ]),
  ...chain('kept', 'plots_held_through_regrowth', [
    {
      id: 'kept_1',
      name: 'Still There on Monday',
      blurb:
        'Be standing on one holding when the regime is rebuilt. Everything nobody holds goes back to full strength; what you hold is left exactly as you left it.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: purse('early', 'small'),
    },
    {
      id: 'kept_2',
      name: 'Ten Times Unbothered',
      blurb:
        'Ten holdings kept through a Monday rebuild, counted a plot at a time and added up across however many weeks it takes.',
      era: 'early',
      size: 'medium',
      target: 10,
      reward: wages('early', 'medium'),
    },
    {
      id: 'kept_3',
      name: 'The Ground Stopped Moving',
      blurb:
        'Sixty held through the rebuild. Clearing a street is an afternoon. Still being on it six Mondays later is the part anybody notices.',
      era: 'mid',
      size: 'medium',
      target: 60,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'kept_4',
      name: 'Older Than the Rota',
      blurb:
        'Two hundred and fifty kept through a rebuild. Whoever writes the Monday postings has stopped writing most of your map into them.',
      era: 'late',
      size: 'medium',
      target: 250,
      reward: spoils('late', 'medium'),
    },
  ]),
];

// --- the city ---

const CITY: FeatSpec[] = [
  ...chain('holdings', 'locations_held', [
    {
      id: 'holdings_1',
      name: 'Something of Your Own',
      blurb: 'Hold one location in the city.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: wages('early', 'medium'),
    },
    {
      id: 'holdings_2',
      name: 'A Portfolio',
      blurb: 'Five at once. Each one pays while you are asleep.',
      era: 'mid',
      size: 'medium',
      target: 5,
      reward: wages('mid', 'medium'),
    },
    {
      id: 'holdings_3',
      name: 'Landlord',
      blurb: 'Fifteen holdings standing in your name on the same evening.',
      era: 'late',
      size: 'large',
      target: 15,
      reward: wages('late', 'large'),
    },
    {
      id: 'holdings_4',
      name: 'Thirty Addresses',
      blurb: 'Held at once. The rent collector needs a second book.',
      era: 'late',
      size: 'large',
      target: 30,
      reward: rise(7, 'coin'),
    },
    {
      id: 'holdings_5',
      name: 'Half the City on Paper',
      blurb: 'Forty five holdings at the same time, all of them yours to lose.',
      era: 'late',
      size: 'large',
      target: 45,
      reward: rise(8, 'coin'),
    },
    {
      id: 'holdings_6',
      name: 'Ninety Rent Books',
      blurb:
        'Ninety holdings standing in your name across the frontier. One city does not have that many.',
      era: 'late',
      size: 'large',
      /*
       * Past what either city holds on its own, which is the point of the rung (2026-09-24).
       *
       * `locations_held` counted Ashfall alone, so the ladder's top was forty five of fifty one
       * and read as "most of the map". It counts the world now, and the world is a hundred and
       * eleven places, so the top of the ladder was two fifths of it. Ninety cannot be reached
       * without ground in both cities.
       */
      target: 90,
      reward: rise(9, 'coin'),
    },
  ]),
  ...chain('taken', 'locations_captured', [
    {
      id: 'taken_1',
      name: 'Took It Off Them',
      blurb: 'Take a location: win it in a fight, or walk onto ground nobody is holding.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: spoils('early', 'medium'),
    },
    {
      id: 'taken_2',
      name: 'Ten Changes of Hands',
      blurb: 'Ten captures. The map has your fingerprints on it.',
      era: 'mid',
      size: 'medium',
      target: 10,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'taken_3',
      name: 'Forty',
      blurb: 'Forty places taken, fought for or walked onto.',
      era: 'late',
      size: 'large',
      target: 40,
      reward: spoils('late', 'large'),
    },
    {
      id: 'taken_4',
      name: 'Ninety Doors',
      blurb: 'Ninety places taken off whoever happened to be standing in them.',
      era: 'late',
      size: 'large',
      target: 90,
      reward: rise(6, 'coin'),
    },
    {
      id: 'taken_5',
      name: 'Two Hundred Addresses',
      blurb: 'The map is redrawn oftener than anybody can print it.',
      era: 'late',
      size: 'large',
      target: 200,
      reward: rise(7, 'coin'),
    },
    {
      id: 'taken_6',
      name: 'The Landlord',
      blurb: 'Four hundred and fifty captures. Everyone in this quarter is renting from somebody.',
      era: 'late',
      size: 'large',
      target: 450,
      reward: rise(8, 'coin'),
    },
    {
      id: 'taken_7',
      name: 'A Thousand Changes of Hands',
      blurb: 'A thousand. Half the city has been yours at some point this month.',
      era: 'late',
      size: 'large',
      target: 1_000,
      reward: rise(9, 'coin'),
    },
    {
      id: 'taken_8',
      name: 'Nothing Stays Theirs',
      blurb: 'Two thousand two hundred captures, and not one of them permanent for the other side.',
      era: 'late',
      size: 'large',
      target: 2_200,
      reward: rise(10, 'coin'),
    },
    {
      id: 'taken_9',
      name: 'The City Moves Under You',
      blurb: 'Four thousand eight hundred taken. The map is a thing you do, not a thing you read.',
      era: 'late',
      size: 'large',
      target: 4_800,
      reward: rise(11, 'coin'),
    },
    {
      id: 'taken_10',
      name: 'Ten Thousand Times Theirs',
      blurb: 'Ten thousand captures. There is no ground here you have not stood on as its owner.',
      era: 'late',
      size: 'large',
      target: 10_000,
      reward: rise(12, 'coin'),
    },
  ]),
  ...chain('whole', 'districts_held_whole', [
    {
      id: 'whole_1',
      name: 'The Whole Street',
      blurb: 'Hold every location in one district at once.',
      era: 'mid',
      size: 'large',
      target: 1,
      reward: wages('mid', 'large'),
    },
    {
      id: 'whole_2',
      name: 'Three Districts',
      blurb: 'Three, end to end, at the same time. The unified bonus on all of them.',
      era: 'late',
      size: 'medium',
      target: 3,
      reward: wages('late', 'medium'),
    },
    {
      id: 'whole_3',
      name: 'Half the City',
      blurb: 'Six districts held whole. Somebody should be doing something about you.',
      era: 'late',
      size: 'large',
      target: 6,
      reward: wages('late', 'large'),
    },
    {
      id: 'whole_4',
      name: 'Eight Districts Whole',
      blurb: 'Held entire, corner to corner, at the same time.',
      era: 'late',
      size: 'large',
      target: 8,
      reward: rise(7, 'coin'),
    },
    {
      id: 'whole_5',
      name: 'Twelve, Across the Frontier',
      blurb:
        'Twelve districts held end to end at once. Eight is everything one city has to give, so four of these are somewhere else.',
      era: 'late',
      size: 'large',
      target: 12,
      reward: rise(8, 'coin'),
    },
  ]),
  /*
   * Working up the ground you hold, and raising the wall on a district you hold whole (maintainer
   * ruling P8-C, 2026-10-02). Both are mechanics with their own costs, clocks and levels, and no
   * feat measured either. A level counts when it lands, for whoever holds the ground then.
   */
  ...chain('workings', 'location_levels_raised', [
    {
      id: 'workings_1',
      name: 'Improvements',
      blurb: 'Work a level onto a location you hold. It pays more from the day it lands.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: purse('early', 'small'),
    },
    {
      id: 'workings_2',
      name: 'Ten Levels of Sweat',
      blurb: 'Eight levels worked onto held ground, across however many places.',
      era: 'mid',
      size: 'small',
      target: 8,
      reward: wages('mid', 'small'),
    },
    {
      id: 'workings_3',
      name: 'Rent From Every Brick',
      blurb: 'Twenty-four levels worked up. Half the street pays rent on something you rebuilt.',
      era: 'late',
      size: 'small',
      target: 24,
      reward: wages('late', 'small'),
    },
    {
      id: 'workings_4',
      name: 'Rebuilt in Your Image',
      blurb: 'Sixty levels of work on held ground: fifteen places worked to the top.',
      era: 'late',
      size: 'medium',
      target: 60,
      reward: rise(2, 'coin'),
    },
  ]),
  ...chain('pride', 'location_level_held', [
    {
      id: 'pride_1',
      name: 'Kept Up',
      blurb: 'Hold a location worked up to level two.',
      era: 'mid',
      size: 'small',
      target: 2,
      reward: purse('mid', 'small'),
    },
    {
      id: 'pride_2',
      name: 'The Showpiece',
      blurb: 'Hold a location at level four. People come to look at it.',
      era: 'late',
      size: 'small',
      target: 4,
      reward: purse('late', 'small'),
    },
    {
      id: 'pride_3',
      name: 'Nothing Left to Fix',
      blurb: 'Hold a location at level five, as far as the ground goes.',
      era: 'late',
      size: 'medium',
      target: MAX_LOCATION_LEVEL,
      reward: rise(1, 'coin'),
    },
  ]),
  ...chain('walls', 'gate_levels_raised', [
    {
      id: 'walls_1',
      name: 'A Wall of Your Own',
      blurb: 'Raise the gate on a district you hold whole by one level.',
      era: 'mid',
      size: 'small',
      target: 1,
      reward: wages('mid', 'small'),
    },
    {
      id: 'walls_2',
      name: 'Higher Every Week',
      blurb:
        'Eight levels raised on captured gates. Taking it back off you gets dearer by the day.',
      era: 'late',
      size: 'small',
      target: 8,
      reward: wages('late', 'small'),
    },
    {
      id: 'walls_3',
      name: 'The Fortified Frontier',
      blurb: 'Twenty levels raised on the gates of ground you took: four gates to the top.',
      era: 'late',
      size: 'medium',
      target: 20,
      reward: rise(2, 'coin'),
    },
  ]),
  /*
   * Breaking gates, not holding them (audit, 2026-09-28). A won gate fight takes the door off its
   * hinges for `GATE_BREACH_HOURS` and opens the district to a raid; nobody holds a gate after it.
   * The ladder promised doors that answered to you and counted the break, so the words moved.
   */
  ...chain('gates', 'gates_breached', [
    {
      id: 'gates_1',
      name: 'Through the Gate',
      blurb: 'Break a district gate. For a day the district behind it is open to a raid.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: spoils('mid', 'medium'),
    },
    {
      id: 'gates_2',
      name: 'Five Gates',
      blurb: 'Five gates broken. Five districts that spent a day with the door hanging off.',
      era: 'late',
      size: 'medium',
      target: 5,
      reward: spoils('late', 'medium'),
    },
    {
      id: 'gates_3',
      name: 'Every Door in the Wall',
      blurb: 'Fifteen gates broken. The wall is a suggestion now.',
      era: 'late',
      size: 'large',
      target: 15,
      reward: spoils('late', 'large'),
    },
    {
      id: 'gates_4',
      name: 'Forty Gates',
      blurb: 'Kicked in, and a raid through every one of them for the asking.',
      era: 'late',
      size: 'large',
      target: 40,
      reward: rise(4, 'coin'),
    },
    {
      id: 'gates_5',
      name: 'The Battering Ram',
      blurb: 'A hundred gates broken. Nobody in this city sleeps easy behind a door.',
      era: 'late',
      size: 'large',
      target: 100,
      reward: rise(5, 'coin'),
    },
    {
      id: 'gates_6',
      name: 'Every Road In',
      blurb:
        'Two hundred and fifty gates broken. Every door in the wall has your boot print on it.',
      era: 'late',
      size: 'large',
      target: 250,
      reward: rise(6, 'coin'),
    },
  ]),
  /*
   * Spying (maintainer, 2026-09-22). A report that stood: one under the floor is caps spent and
   * nothing learnt, and the ladder counts what was learnt. Early on a looter camp at Loose Ears is
   * the first rung; the deep rungs are a crew that reads the city rather than walks it.
   */
  ...chain('spying', 'spy_reports', [
    {
      id: 'spying_1',
      name: 'Loose Ears',
      blurb: 'Three spy reports. A drink bought for the right person, three times over.',
      era: 'early',
      size: 'small',
      target: 3,
      reward: kit('early', 'small'),
    },
    {
      id: 'spying_2',
      name: 'Somebody on the Inside',
      blurb: 'Twenty reports. Nothing stands on ground near you that you have not had counted.',
      era: 'mid',
      size: 'small',
      target: 20,
      reward: kit('mid', 'small'),
    },
    {
      id: 'spying_3',
      name: 'The Whole Wire',
      blurb: 'Eighty reports. There is no garrison in this city you would have to guess at.',
      era: 'late',
      size: 'small',
      target: 80,
      reward: kit('late', 'small'),
    },
    {
      id: 'spying_4',
      name: 'Total Intelligence',
      blurb: 'Two hundred and fifty reports. The city reads like your own books.',
      era: 'late',
      size: 'medium',
      target: 250,
      reward: lesson('late', 'medium'),
    },
  ]),
  /*
   * Every spy job that came home, stood or failed (maintainer, 2026-09-29: the scouting ladders,
   * "repoint to spying"). The two scouting ladders were one question asked twice once there was
   * nothing to scout, so they are one ladder here, on the rewards the runs ladder paid. A job costs
   * a hundred caps and an evening, so the targets are a small fraction of what the runs asked.
   */
  ...chain('spy_jobs', 'spy_jobs_returned', [
    {
      id: 'spy_jobs_1',
      name: 'Send the Runners',
      blurb: 'Five spy jobs home. Cheap, quiet, and it tells you where not to go.',
      era: 'early',
      size: 'small',
      target: 5,
      reward: kit('early', 'small'),
    },
    {
      id: 'spy_jobs_2',
      name: 'Eyes Out',
      blurb: 'Twenty-five jobs home. Nothing moves in this city that you hear about second.',
      era: 'mid',
      size: 'small',
      target: 25,
      reward: kit('mid', 'small'),
    },
    {
      id: 'spy_jobs_3',
      name: 'The Standing Watch',
      blurb: 'Sixty jobs home. Somebody of yours is always out there.',
      era: 'late',
      size: 'small',
      target: 60,
      reward: kit('late', 'small'),
    },
    {
      id: 'spy_jobs_4',
      name: 'Nothing Unread',
      blurb:
        'A hundred and fifty jobs home. There is no corner of this city you have not looked into.',
      era: 'late',
      size: 'medium',
      target: 150,
      reward: lesson('late', 'medium'),
    },
    {
      id: 'spy_jobs_5',
      name: 'Three Hundred Evenings',
      blurb: 'Runners out and back, three hundred times. Somebody has drawn all of it.',
      era: 'late',
      size: 'medium',
      target: 300,
      reward: rise(2, 'schooling'),
    },
    {
      id: 'spy_jobs_6',
      name: 'The Standing Map',
      blurb: 'Six hundred jobs home. Nothing in this city surprises you.',
      era: 'late',
      size: 'medium',
      target: 600,
      reward: rise(3, 'schooling'),
    },
    {
      id: 'spy_jobs_7',
      name: 'Eyes Everywhere',
      blurb: 'A thousand jobs home, and the runners keep going out.',
      era: 'late',
      size: 'large',
      target: 1_000,
      reward: rise(4, 'schooling'),
    },
    {
      id: 'spy_jobs_8',
      name: 'You Knew Before They Did',
      blurb: 'Sixteen hundred jobs home. The news reaches you on its way to being news.',
      era: 'late',
      size: 'large',
      target: 1_600,
      reward: rise(5, 'schooling'),
    },
  ]),
  /*
   * Jobs on a player's ground that came home without anybody knowing whose they were (maintainer,
   * 2026-09-28). Nothing is unnoticed before Traffic Analysis, and after it a chair at F+ goes
   * unseen one time in ten, so even the first rung is a crew that has climbed the track and
   * trained the chair: mid era, not early.
   */
  ...chain('spy_unnoticed', 'spy_jobs_unnoticed', [
    {
      id: 'spy_unnoticed_1',
      name: 'Nobody Saw a Thing',
      blurb: 'Five jobs on a rival and not one of them knew it was you.',
      era: 'mid',
      size: 'small',
      target: 5,
      reward: kit('mid', 'small'),
    },
    {
      id: 'spy_unnoticed_2',
      name: 'In and Out',
      blurb: 'Thirty jobs unnoticed. They check the locks and never think to check the roof.',
      era: 'late',
      size: 'small',
      target: 30,
      reward: kit('late', 'small'),
    },
    {
      id: 'spy_unnoticed_3',
      name: 'Ghost Stories',
      blurb:
        'A hundred and twenty. Their people swear somebody reads their mail. Nobody believes them.',
      era: 'late',
      size: 'medium',
      target: 120,
      reward: lesson('late', 'medium'),
    },
  ]),
  /*
   * The courier's daily report (Turned Runners, maintainer 2026-09-28). Ninth rung of a track that
   * wants an A in the chair, and one report a day at most, so the targets are counted in weeks.
   */
  ...chain('courier', 'courier_reports', [
    {
      id: 'courier_1',
      name: 'He Stops Here First',
      blurb: "A week of the courier's reports. Their own man, carrying their news to you.",
      era: 'late',
      size: 'small',
      target: 7,
      reward: kit('late', 'small'),
    },
    {
      id: 'courier_2',
      name: 'Their Post, Our Table',
      blurb: "Sixty mornings of somebody else's paperwork on your table.",
      era: 'late',
      size: 'medium',
      target: 60,
      reward: lesson('late', 'medium'),
    },
  ]),
];

// --- the frontier ---

/**
 * The second city, and what a crew does once it is there (maintainer, 2026-09-24).
 *
 * "Add feats for cross city achievements." The rest of the board is written as though a crew has
 * one map, because for a year it did; these are the ones that only mean anything once there are
 * two. Three questions, in the order a crew meets them:
 *
 *   * **Have you been?** `abroad` and `two_cities`, off ground held somewhere you do not live.
 *     Getting a foothold abroad is not moving house: a crew keeps its district and marches.
 *   * **What did it cost?** `away`, off fights won in a city that is not yours.
 *   * **Do you run the line?** `platforms` and `rails`, off Terminus's railway, which is the one
 *     thing in the game that replaces a road rather than discounting one (`city/rails.ts`).
 *
 * Everything here is bounded by `reachableAbroad` in `feats/world.ts` rather than by a world
 * total, because a crew lives in exactly one city and the two are not the same size. A rung priced
 * off the bigger city's ground is a rung an Ashfall crew can stand on and a Terminus crew cannot,
 * and which city you started in is not a thing a feat should charge for. `catalog.test.ts` holds
 * every target here to that bound.
 */
const FRONTIER: FeatSpec[] = [
  ...chain('abroad', 'locations_held_abroad', [
    {
      id: 'abroad_1',
      name: 'A Foot in the Door',
      blurb: 'Hold one location in a city you do not live in. The frontier is a place you can go.',
      era: 'mid',
      size: 'medium',
      reward: wages('mid', 'medium'),
      target: 1,
    },
    {
      id: 'abroad_2',
      name: 'Five Addresses Away',
      blurb: 'Five holdings in somebody else’s city at once. Not a raid any more: a presence.',
      era: 'late',
      size: 'medium',
      reward: wages('late', 'medium'),
      target: 5,
    },
    {
      id: 'abroad_3',
      name: 'The Other Half of Your Ledger',
      blurb:
        'Fifteen holdings abroad on the same evening. Half your rent comes from a city you have never lived in.',
      era: 'late',
      size: 'large',
      reward: wages('late', 'large'),
      target: 15,
    },
    {
      id: 'abroad_4',
      name: 'Forty, and None of Them Home',
      blurb:
        'Forty holdings outside your own city, held at once. Whoever lives there works around you.',
      era: 'late',
      size: 'large',
      reward: rise(7, 'coin'),
      target: 40,
    },
  ]),
  /*
   * A ladder since Arca opened (2026-10-07). It was a standalone at every open city, which was two,
   * and the comment on it said a third city would make it want to be a chain: it does now.
   */
  ...chain('cities', 'cities_held', [
    {
      id: 'two_cities',
      name: 'Two Cities',
      blurb:
        'Hold ground in two cities on the same evening. Somebody has to answer for you in both of them.',
      era: 'late',
      size: 'medium',
      reward: spoils('late', 'medium'),
      target: 2,
    },
    {
      id: 'every_city',
      name: 'Every Open City',
      blurb:
        'Ground in every city on the frontier, held on the same evening. There is no road you cannot find a bed at the end of.',
      era: 'late',
      size: 'large',
      reward: spoils('late', 'large'),
      // Derived, so the next city to open moves the top of this ladder with it.
      target: PLAYABLE_CITY_COUNT,
    },
  ]),
  ...chain('expat', 'districts_held_whole_abroad', [
    {
      id: 'expat_1',
      name: 'A Whole District, Elsewhere',
      blurb:
        'Hold every location in a district of a city that is not yours. Nobody walks that ground without your say.',
      era: 'late',
      size: 'large',
      reward: wages('late', 'large'),
      target: 1,
    },
    {
      id: 'expat_2',
      name: 'Three Districts Abroad',
      blurb:
        'Three foreign districts held end to end at the same time, with the unified bonus on all of them.',
      era: 'late',
      size: 'large',
      reward: rise(7, 'coin'),
      target: 3,
    },
  ]),
  ...chain('away', 'battles_won_abroad', [
    {
      id: 'away_1',
      name: 'Won It Away From Home',
      blurb: 'Win a declared fight in a city you do not live in.',
      era: 'mid',
      size: 'medium',
      reward: spoils('mid', 'medium'),
      target: 1,
    },
    {
      id: 'away_2',
      name: 'Ten on the Road',
      blurb: 'Ten fights won abroad. The march is part of the plan now, not an adventure.',
      era: 'late',
      size: 'medium',
      reward: spoils('late', 'medium'),
      target: 10,
    },
    {
      id: 'away_3',
      name: 'They Know You There',
      blurb:
        'Fifty wins in cities that are not yours. Your colours mean something a long way from your own street.',
      era: 'late',
      size: 'large',
      reward: spoils('late', 'large'),
      target: 50,
    },
    {
      id: 'away_4',
      name: 'Two Hundred Away Wins',
      blurb: 'Fought somewhere else and won. There is no such thing as far for this crew.',
      era: 'late',
      size: 'large',
      reward: rise(5, 'bodies'),
      target: 200,
    },
  ]),
  ...chain('platforms', 'rail_stations_held', [
    {
      id: 'platforms_1',
      name: 'One Platform',
      blurb:
        'Hold a Station on the Terminus line. A platform on its own is a building, not a railway.',
      era: 'mid',
      size: 'medium',
      reward: wages('mid', 'medium'),
      target: 1,
    },
    {
      id: 'platforms_2',
      name: 'The Line Runs',
      blurb:
        'Two Stations held at once, which is the number a train needs: units and columns can ride between them.',
      era: 'late',
      size: 'medium',
      reward: wages('late', 'medium'),
      target: 2,
    },
    {
      id: 'platforms_3',
      name: 'Four Stops',
      blurb:
        'Four platforms between you and your table. Most of the frontier is a quarter of an hour from you, and less from a platform you have worked up.',
      era: 'late',
      size: 'large',
      reward: wages('late', 'large'),
      target: 4,
    },
    {
      id: 'platforms_4',
      name: 'Every Platform on the Line',
      blurb:
        'Every Station in Terminus held at once. Telemetry Hill is the only ground the train will not take you to, and it never was.',
      era: 'late',
      size: 'large',
      reward: rise(7, 'coin'),
      /*
       * Seven, because the line does not climb the Hill.
       *
       * Seven of the eight contested districts hold one `rail_station` and Telemetry Hill holds
       * none, which is authored rather than incidental (`atlas.ts`). Derived, so a platform added
       * to the map moves the top of this ladder with it rather than leaving a rung that reads
       * "every one" and means "all but the new one".
       */
      target: RAIL_STATIONS.length,
    },
  ]),
  /*
   * Arca's tombs (2026-10-07), the third city's one trait as the railway is Terminus's. One
   * Mausoleum opens the Death Cloaks, and every one after it makes each of them stronger and lets
   * the crew keep fifty more, so the ladder runs on what a crew holds rather than on what it did.
   */
  ...chain('tombs', 'mausoleums_held', [
    {
      id: 'tombs_1',
      name: 'Keys to a Tomb',
      blurb: 'Hold a Mausoleum in Arca. The dead there answer to whoever holds the door.',
      era: 'mid',
      size: 'medium',
      reward: wages('mid', 'medium'),
      target: 1,
    },
    {
      id: 'tombs_2',
      name: 'Three Vaults',
      blurb: 'Three Mausoleums held at once. Every Death Cloak you keep is harder for it.',
      era: 'late',
      size: 'medium',
      reward: wages('late', 'medium'),
      target: 3,
    },
    {
      id: 'tombs_3',
      name: 'Every Tomb in Arca',
      blurb:
        'Every Mausoleum in the city held on the same evening. The dead of Arca are housed by you.',
      era: 'late',
      size: 'large',
      reward: rise(7, 'coin'),
      // One in each contested district, derived so a tomb added to the map moves the top rung.
      target: MAUSOLEUMS.length,
    },
  ]),
  /*
   * Ashfall's Signal Sources (batch A12, maintainer 2026-10-23), the first city's trait as the tombs
   * are Arca's. One opens the Cyphon, and every one held lets the crew keep fifty more of them and
   * gives each of them five more evasion, so the ladder runs on what a crew holds.
   */
  ...chain('signal', 'signal_sources_held', [
    {
      id: 'signal_1',
      name: 'On the Air',
      blurb: 'Hold a Signal Source in Ashfall. Something out there starts answering you.',
      era: 'early',
      size: 'medium',
      reward: wages('early', 'medium'),
      target: 1,
    },
    {
      id: 'signal_2',
      name: 'A Network',
      blurb: 'Four Signal Sources held at once. Every Cyphon you keep is harder to hit for it.',
      era: 'mid',
      size: 'medium',
      reward: wages('mid', 'medium'),
      target: 4,
    },
    {
      id: 'signal_3',
      name: 'Every Mast in Ashfall',
      blurb: 'Every Signal Source in the city held on the same evening. The whole city hears you.',
      era: 'late',
      size: 'large',
      reward: rise(7, 'coin'),
      // One in each contested district, derived so a Source added to the map moves the top rung.
      target: SIGNAL_SOURCE_IDS.length,
    },
  ]),
  ...chain(
    'cyphons',
    'units_mustered_of',
    [
      {
        id: 'cyphons_1',
        name: 'Signal Received',
        blurb: 'Muster a Cyphon. It needs a Signal Source to take its orders off.',
        era: 'mid',
        size: 'small',
        reward: kit('mid', 'small'),
        target: 1,
      },
      {
        id: 'cyphons_2',
        name: 'A Chorus of Them',
        blurb: 'Fifty Cyphons mustered, which is one Source’s worth of them.',
        era: 'late',
        size: 'medium',
        reward: kit('late', 'medium'),
        target: 50,
      },
    ],
    'cyphon',
  ),
  ...chain(
    'cloaks',
    'units_mustered_of',
    [
      {
        id: 'cloaks_1',
        name: 'Raised from the Tombs',
        blurb: 'Muster a Death Cloak. It needs a Mausoleum to come out of.',
        era: 'mid',
        size: 'small',
        reward: kit('mid', 'small'),
        target: 1,
      },
      {
        id: 'cloaks_2',
        name: 'A Procession',
        blurb: 'Fifty Death Cloaks mustered, which is one tomb’s worth of them.',
        era: 'late',
        size: 'medium',
        reward: kit('late', 'medium'),
        target: 50,
      },
      {
        id: 'cloaks_3',
        name: 'The Dead Outnumber You',
        blurb:
          'Three hundred Death Cloaks out of the tombs over the life of the crew. The city keeps count of who woke them.',
        era: 'late',
        size: 'large',
        reward: kit('late', 'large'),
        target: 300,
      },
    ],
    'death_cloaks',
  ),
  /*
   * Ironsides (batch A10, maintainer 2026-10-22): trained only where a crew holds an Ironsides
   * muster ground, the Outer Berm first, so the ladder is the Berm's as much as theirs.
   */
  ...chain(
    'ironsides',
    'units_mustered_of',
    [
      {
        id: 'ironsides_1',
        name: 'Behind the Berm',
        blurb: 'Muster ten Ironsides. They come out of the Outer Berm or nowhere.',
        era: 'mid',
        size: 'small',
        reward: kit('mid', 'small'),
        target: 10,
      },
      {
        id: 'ironsides_2',
        name: 'A Wall That Walks',
        blurb: 'A hundred Ironsides mustered over the life of the crew.',
        era: 'late',
        size: 'medium',
        reward: kit('late', 'medium'),
        target: 100,
      },
    ],
    'ironsides',
  ),
  /*
   * Fish (maintainer, 2026-10-17): defensive Rabble with GUARD at Gauntlet 5, so a mid-game muster
   * and then a line of them.
   */
  ...chain(
    'fish',
    'units_mustered_of',
    [
      {
        id: 'fish_1',
        name: 'Off the Quay',
        blurb: 'Muster a squad of Fish. They hold a line the way they hold a net.',
        era: 'mid',
        size: 'small',
        reward: purse('mid', 'small'),
        target: 1,
      },
      {
        id: 'fish_2',
        name: 'A Wall of Oilskin',
        blurb: 'A hundred Fish mustered. Nothing comes over the crates while they stand there.',
        era: 'late',
        size: 'medium',
        reward: kit('late', 'medium'),
        target: 100,
      },
    ],
    'fish',
  ),
  /*
   * The parts bin, both ways (maintainer, 2026-10-09): components the ground hands over at the
   * day's turn (the Chop Shop, the Wagon Breakers), and components broken down at the Scrapyard.
   */
  ...chain('deliveries', 'components_delivered', [
    {
      id: 'deliveries_1',
      name: 'Something Off the Bench',
      blurb: 'Take delivery of a component from ground you hold. It turns up with the morning.',
      era: 'mid',
      size: 'small',
      reward: kit('mid', 'small'),
      target: 1,
    },
    {
      id: 'deliveries_2',
      name: 'Standing Order',
      blurb: 'Fifty components delivered by your ground. The breakers know your name.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 50,
    },
  ]),
  ...chain('seized_pages', 'pages_delivered', [
    {
      id: 'seized_pages_1',
      name: 'Unclaimed Paperwork',
      blurb:
        'Take delivery of a blueprint page from ground you hold. It turns up with the morning.',
      era: 'mid',
      size: 'small',
      reward: kit('mid', 'small'),
      target: 1,
    },
    {
      id: 'seized_pages_2',
      name: 'A Filing Cabinet of Your Own',
      blurb: 'Thirty pages delivered by your ground. Somebody else drew them; you will build them.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 30,
    },
  ]),
  ...chain('breakdowns', 'components_broken_down', [
    {
      id: 'breakdowns_1',
      name: 'Back to Metal',
      blurb: 'Break a component down at the Scrapyard into HQ metal and scrap.',
      era: 'early',
      size: 'small',
      reward: kit('early', 'small'),
      target: 1,
    },
    {
      id: 'breakdowns_2',
      name: 'Nothing Wasted',
      blurb:
        'Forty components broken down. What nothing on the bench wanted went back into the stores.',
      era: 'mid',
      size: 'small',
      reward: kit('mid', 'small'),
      target: 40,
    },
  ]),
  /*
   * Lampman's Row (maintainer, 2026-10-09): the lamps over Ironmouth, or over the whole of
   * Terminus at level 5. Counted per change, which the six-hour wait keeps from being a button.
   */
  /*
   * The Geppetto (maintainer, 2026-10-09): mustered off the Crate Ring, and the robots he makes in
   * a fight, counted for whoever he fought for, won or lost.
   */
  // He is one of a kind, so his muster is one feat and not a ladder.
  solo(
    {
      id: 'geppetto_1',
      name: 'The Toymaker Signs On',
      blurb: 'Muster The Geppetto. He needs the Crate Ring, a Lab at 15 and a Gauntlet at 15.',
      era: 'late',
      size: 'medium',
      reward: kit('late', 'medium'),
      target: 1,
    },
    'units_mustered_of',
    'the_geppetto',
  ),
  /*
   * The Technicians' Bunkroom (maintainer, 2026-10-09): the extra points it pays off finished
   * drills, one in ten at level 1 up to one in two at level 5.
   */
  ...chain('bunkroom', 'drill_bonus_points', [
    {
      id: 'bunkroom_1',
      name: 'Picked It Up From the Techs',
      blurb: 'A drill pays a point more than it should. Somebody in the Bunkroom was watching.',
      era: 'mid',
      size: 'small',
      reward: kit('mid', 'small'),
      target: 1,
    },
    {
      id: 'bunkroom_2',
      name: 'Night School',
      blurb: 'Twenty five extra points off the Bunkroom. The blackboard is still not wiped.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 25,
    },
  ]),
  /*
   * The Reactor Shed (maintainer, 2026-10-14): naming the unit type whose dead burn their killers,
   * at most once in twelve hours.
   */
  ...chain('reactor', 'reactor_choices', [
    {
      id: 'reactor_1',
      name: 'Hot Hands',
      blurb:
        'Name a unit type Radioactive at the Reactor Shed. Whoever kills one of them regrets it.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 1,
    },
    {
      id: 'reactor_2',
      name: 'Half-Life',
      blurb:
        'Ten choices at the Reactor Shed. The shed has learned what each of your units is good for.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 10,
    },
  ]),
  /*
   * The Shift Canteen (Ashfall rework, 2026-10-17): naming the Rabble type it feeds, at most once
   * in twelve hours, on the Steelbelt at difficulty 2, so earlier than the Reactor Shed.
   */
  ...chain('canteen', 'canteen_choices', [
    {
      id: 'canteen_1',
      name: 'Second Helpings',
      blurb: 'Name the Rabble the Shift Canteen feeds. They come back from the line heavier.',
      era: 'early',
      size: 'small',
      reward: purse('early', 'small'),
      target: 1,
    },
    {
      id: 'canteen_2',
      name: 'The Menu Changes',
      blurb:
        'Ten choices at the Shift Canteen. The cooks know every one of your crews by its order.',
      era: 'mid',
      size: 'small',
      reward: purse('mid', 'small'),
      target: 10,
    },
  ]),
  /*
   * The Statue of the Revolutionary (Ashfall rework, 2026-10-18): naming the tier it stands for,
   * at most once in twelve hours, on difficulty-4 ground.
   */
  ...chain('statue_tier', 'tier_choices', [
    {
      id: 'statue_tier_1',
      name: 'What It Stands For',
      blurb: 'Name the kind of fighter the Statue of the Revolutionary stands for.',
      era: 'mid',
      size: 'small',
      reward: purse('mid', 'small'),
      target: 1,
    },
    {
      id: 'statue_tier_2',
      name: 'A Statue for Everyone',
      blurb: 'Ten choices at the Statue. Every kind of fighter in the city has stood under it.',
      era: 'late',
      size: 'small',
      reward: purse('late', 'small'),
      target: 10,
    },
  ]),
  ...chain('robots', 'robots_made', [
    {
      id: 'robots_1',
      name: 'Something From Nothing',
      blurb: 'Your Geppetto makes his first robot in a fight. It stands in front of him.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 1,
    },
    {
      id: 'robots_2',
      name: 'An Army by Hand',
      blurb: 'A hundred robots made in your fights. Not one of them was paid for or mourned.',
      era: 'late',
      size: 'medium',
      reward: kit('late', 'medium'),
      target: 100,
    },
  ]),
  ...chain('lamps', 'lamps_thrown', [
    {
      id: 'lamps_1',
      name: 'Lamplighter',
      blurb:
        'Light the lamps on Lampman’s Row, or put them out. The tunnel streets go the way you say.',
      era: 'mid',
      size: 'small',
      reward: kit('mid', 'small'),
      target: 1,
    },
    {
      id: 'lamps_2',
      name: 'Keeper of the Wicks',
      blurb: 'Twenty changes of the lamps. Every crew in the cutting has learnt to look up first.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 20,
    },
  ]),
  // The Annexe Uplink's special missions (Ashfall rework, 2026-10-19): a small chain.
  ...chain('uplink_jobs', 'uplink_jobs_won', [
    {
      id: 'uplink_jobs_1',
      name: 'Something on the Wire',
      blurb: 'Win a job the Annexe Uplink found on your Miscellaneous board.',
      era: 'mid',
      size: 'small',
      reward: purse('mid', 'small'),
      target: 1,
    },
    {
      id: 'uplink_jobs_2',
      name: 'Listening Post',
      blurb: 'Ten jobs the Uplink found, won. The Annexes hear everything first.',
      era: 'late',
      size: 'small',
      reward: purse('late', 'small'),
      target: 10,
    },
  ]),
  // UNDEAD (Ashfall rework, 2026-10-19): Frankenstein's Lab at level 5, the Abomination rising.
  ...chain('undead', 'battles_won_undead', [
    {
      id: 'undead_1',
      name: 'It Will Not Stay Down',
      blurb: 'Win a fight your Abomination died in and got up from.',
      era: 'late',
      size: 'medium',
      reward: kit('late', 'medium'),
      target: 1,
    },
    {
      id: 'undead_2',
      name: 'Back From the Slab',
      blurb: 'Ten wins with a death in them that did not take.',
      era: 'late',
      size: 'medium',
      reward: kit('late', 'medium'),
      target: 10,
    },
  ]),
  // The Undergrid Substation (Ashfall rework, 2026-10-19): the city's power, on the lamps' pattern.
  ...chain('power', 'power_thrown', [
    {
      id: 'power_1',
      name: 'Lights Out',
      blurb: 'Switch the Undergrid Substation off, or back on. The streets go the way you say.',
      era: 'mid',
      size: 'small',
      reward: kit('mid', 'small'),
      target: 1,
    },
    {
      id: 'power_2',
      name: 'Hand on the Breaker',
      blurb: 'Twenty throws of the city’s power. Every crew in the Undergrid keeps a torch now.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 20,
    },
  ]),
  ...chain('rails', 'rail_journeys', [
    {
      id: 'rails_1',
      name: 'Put Them on the Train',
      blurb:
        'Send one move or one column by rail. Fifteen minutes on the line from a new platform, five from one worked all the way up, plus the walk at each end.',
      era: 'mid',
      size: 'small',
      reward: kit('mid', 'small'),
      target: 1,
    },
    {
      id: 'rails_2',
      name: 'The Timetable',
      blurb: 'Twenty five journeys by rail. Your people stopped asking how far it is.',
      era: 'late',
      size: 'small',
      reward: kit('late', 'small'),
      target: 25,
    },
    {
      id: 'rails_3',
      name: 'The Line Is Yours',
      blurb:
        'A hundred and twenty rides. Nobody in this city moves an army faster than you do, and nobody moves one at all without your platforms.',
      era: 'late',
      size: 'medium',
      reward: lesson('late', 'medium'),
      target: 120,
    },
  ]),
];

// --- the district ---

const DISTRICT: FeatSpec[] = [
  ...chain(
    'quarters',
    'building_level',
    [
      {
        id: 'quarters_1',
        name: 'Somewhere to Sleep',
        blurb: 'Quarters at three. People stop leaving because of the beds.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: wages('early', 'medium'),
      },
      {
        id: 'quarters_2',
        name: 'A Full House',
        blurb: 'Quarters at twelve. Room for everybody you keep hiring.',
        era: 'mid',
        size: 'medium',
        target: 12,
        reward: wages('mid', 'medium'),
      },
      {
        id: 'quarters_3',
        name: 'Bunks to the Roof',
        blurb: 'Quarters at seventeen. The beds go up rather than out now.',
        era: 'late',
        size: 'medium',
        target: 17,
        reward: rise(1, 'coin'),
      },
      {
        id: 'quarters_4',
        name: 'Quarters, Finished',
        blurb: 'Twenty. There is no more room in this district to give anybody.',
        era: 'late',
        size: 'medium',
        target: 20,
        reward: rise(2, 'coin'),
      },
    ],
    'quarters',
  ),
  ...chain(
    'gauntlet',
    'building_level',
    [
      {
        id: 'gauntlet_1',
        name: 'A Place to Drill',
        blurb: 'A Gauntlet at three. Units come out of it better than they went in.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: wages('early', 'medium'),
      },
      {
        id: 'gauntlet_2',
        name: 'The Hard Yard',
        blurb: 'A Gauntlet at twelve. The drill is worse than most of the fights.',
        era: 'mid',
        size: 'medium',
        target: 12,
        reward: wages('mid', 'medium'),
      },
      {
        id: 'gauntlet_3',
        name: 'The Gauntlet Grinds',
        blurb: 'Seventeen levels of it. Nobody comes out of there the shape they went in.',
        era: 'late',
        size: 'medium',
        target: 17,
        reward: rise(1, 'coin'),
      },
      {
        id: 'gauntlet_4',
        name: 'The Gauntlet, Finished',
        blurb: 'Twenty. There is nothing left in that building to be taught.',
        era: 'late',
        size: 'medium',
        target: 20,
        reward: rise(2, 'coin'),
      },
    ],
    'gauntlet',
  ),
  ...chain(
    'scrapyard',
    'building_level',
    [
      {
        id: 'scrapyard_1',
        name: 'Somebody Who Can Cut',
        blurb: 'A Scrapyard at three. Things get taken apart properly now.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: wages('early', 'medium'),
      },
      {
        id: 'scrapyard_2',
        name: 'The Whole Works',
        blurb:
          'A Scrapyard at twelve. Most of the catalogue is open; the masterpieces wait above it.',
        era: 'mid',
        size: 'medium',
        target: 12,
        reward: wages('mid', 'medium'),
      },
      {
        id: 'scrapyard_3',
        name: 'The Yard Runs Deep',
        blurb: 'Seventeen levels of bench, press and cutting torch.',
        era: 'late',
        size: 'medium',
        target: 17,
        reward: rise(1, 'coin'),
      },
      {
        id: 'scrapyard_4',
        name: 'The Yard, Finished',
        blurb: 'Twenty. Every card the game has ever printed can be cut here.',
        era: 'late',
        size: 'medium',
        target: 20,
        reward: rise(2, 'coin'),
      },
    ],
    'scrapyard',
  ),
  ...chain(
    'greenhouse',
    'building_level',
    [
      {
        id: 'greenhouse_1',
        name: 'Something Growing',
        blurb: 'A Greenhouse at three. The crew eats without asking the city.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: wages('early', 'medium'),
      },
      {
        id: 'greenhouse_2',
        name: 'Fed and Watered',
        blurb: 'A Greenhouse at twelve. Nobody here has been hungry in a long time.',
        era: 'mid',
        size: 'medium',
        target: 12,
        reward: wages('mid', 'medium'),
      },
      {
        id: 'greenhouse_3',
        name: 'Glass to the Sky',
        blurb: 'Seventeen levels of it, and the lamps never go off.',
        era: 'late',
        size: 'medium',
        target: 17,
        reward: rise(1, 'coin'),
      },
      {
        id: 'greenhouse_4',
        name: 'The Greenhouse, Finished',
        blurb: 'Twenty. Nothing in this district goes hungry again.',
        era: 'late',
        size: 'medium',
        target: 20,
        reward: rise(2, 'coin'),
      },
    ],
    'greenhouse',
  ),
  ...chain(
    'generator',
    'building_level',
    [
      {
        id: 'generator_1',
        name: 'The Lights Stay On',
        blurb: 'A Generator at three. The district stops going dark at night.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: wages('early', 'medium'),
      },
      {
        id: 'generator_2',
        name: 'Off the Grid Entirely',
        blurb: 'A Generator at twelve. The Combine cannot switch you off any more.',
        era: 'mid',
        size: 'medium',
        target: 12,
        reward: wages('mid', 'medium'),
      },
      {
        id: 'generator_3',
        name: 'Seventeen Levels of Power',
        blurb: 'The lights in this district do not flicker any more.',
        era: 'late',
        size: 'medium',
        target: 17,
        reward: rise(1, 'coin'),
      },
      {
        id: 'generator_4',
        name: 'The Generator, Finished',
        blurb: 'Twenty. Whatever you plug into it, it runs.',
        era: 'late',
        size: 'medium',
        target: 20,
        reward: rise(2, 'coin'),
      },
    ],
    'generator',
  ),
  ...chain(
    'nexus',
    'building_level',
    [
      {
        id: 'nexus_1',
        name: 'A Roof and a Desk',
        blurb: 'Raise the Nexus to three. Everything else answers to it.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: wages('early', 'medium'),
      },
      {
        id: 'nexus_2',
        name: 'A Real Operation',
        blurb: 'Nexus eight. The permissions table stops being the thing in your way.',
        era: 'mid',
        size: 'medium',
        target: 8,
        reward: wages('mid', 'medium'),
      },
      {
        id: 'nexus_3',
        name: 'Headquarters',
        blurb: 'Nexus fifteen. People come to you now.',
        era: 'late',
        size: 'medium',
        target: 15,
        reward: wages('late', 'medium'),
      },
      {
        id: 'nexus_4',
        name: 'As High As It Goes',
        blurb: 'Nexus twenty. There is no level twenty one.',
        era: 'late',
        size: 'large',
        target: 20,
        reward: wages('late', 'large'),
      },
    ],
    'nexus',
  ),
  ...chain('raised', 'buildings_raised', [
    {
      id: 'raised_1',
      name: 'Something Standing',
      blurb: 'Finish five building levels. Concrete, not plans.',
      era: 'early',
      size: 'small',
      target: 5,
      reward: purse('early', 'small'),
    },
    {
      id: 'raised_2',
      name: 'A Skyline',
      blurb: 'Forty levels raised. The district looks different from the road.',
      era: 'mid',
      size: 'medium',
      target: 40,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'raised_3',
      name: 'Builders',
      blurb: 'A hundred and twenty levels. Somebody has poured a lot of floor.',
      era: 'late',
      size: 'medium',
      target: 120,
      reward: purse('late', 'medium'),
    },
    {
      id: 'raised_4',
      name: 'Two Hundred and Twenty Levels',
      blurb: 'Raised, one crew and one long afternoon at a time.',
      era: 'late',
      size: 'medium',
      target: 220,
      reward: rise(3, 'coin'),
    },
    {
      id: 'raised_5',
      name: 'Built and Rebuilt',
      blurb: 'Four hundred levels raised. Some of them twice, after somebody knocked them down.',
      era: 'late',
      size: 'large',
      target: 400,
      reward: rise(4, 'coin'),
    },
    {
      id: 'raised_6',
      name: 'The Builder',
      blurb: 'Seven hundred building levels raised over a lifetime of it.',
      era: 'late',
      size: 'large',
      target: 700,
      reward: rise(5, 'coin'),
    },
  ]),
  /*
   * Standing levels, against the district's true total rather than against eleven times the global
   * ceiling (2026-09-18).
   *
   * The top rung is "every roof at its ceiling", and that number stopped being 220 when the Garage
   * and the Infirmary were held to level 10: nine structures at 20 and two at 10 is 200, so the
   * rung as written could not be collected by anybody. `catalog.test.ts` derives the bound the
   * same way, per structure, so the next retune of a ceiling fails there instead of stranding this
   * ladder again.
   */
  ...chain('estate', 'buildings_total', [
    {
      id: 'estate_1',
      name: 'Ten Between Them',
      blurb: 'Ten levels of building standing at once, however you split them.',
      era: 'early',
      size: 'medium',
      target: 10,
      reward: wages('early', 'medium'),
    },
    {
      id: 'estate_2',
      name: 'Fifty',
      blurb: 'Fifty levels standing. Production you can feel.',
      era: 'mid',
      size: 'medium',
      target: 50,
      reward: wages('mid', 'medium'),
    },
    {
      id: 'estate_3',
      name: 'A Hundred and Forty',
      blurb: 'Every building you have, most of the way up.',
      era: 'late',
      size: 'large',
      target: 140,
      reward: wages('late', 'large'),
    },
    {
      id: 'estate_4',
      name: 'A Hundred and Ninety Standing',
      blurb: 'Levels of building, all of it upright at the same time.',
      era: 'late',
      size: 'large',
      target: 190,
      reward: rise(7, 'coin'),
    },
    {
      id: 'estate_5',
      name: 'Nothing Left to Raise',
      blurb: 'Two hundred levels standing. Every roof is at its ceiling.',
      era: 'late',
      size: 'large',
      target: 200,
      reward: rise(8, 'coin'),
    },
  ]),
  ...chain(
    'gate',
    'building_level',
    [
      {
        id: 'gate_1',
        name: 'Shut the Gate',
        blurb: 'Your Gate at three. The first thing anybody coming for you meets.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: purse('early', 'medium'),
      },
      {
        id: 'gate_2',
        name: 'A Serious Door',
        blurb: 'Gate ten. They will need a reason and a plan.',
        era: 'mid',
        size: 'medium',
        target: 10,
        reward: purse('mid', 'medium'),
      },
      {
        id: 'gate_3',
        name: 'Nothing Gets Through',
        blurb: 'A Gate at eighteen. Whatever is out there can stay out there.',
        era: 'late',
        size: 'large',
        target: 18,
        reward: wages('late', 'large'),
      },
      {
        id: 'gate_4',
        name: 'The Gate, Finished',
        blurb: 'Twenty levels of wall, door, and everything waiting behind it.',
        era: 'late',
        size: 'large',
        target: 20,
        reward: rise(7, 'coin'),
      },
    ],
    'gate',
  ),
  ...chain(
    'lab',
    'building_level',
    [
      {
        id: 'lab_1',
        name: 'Somewhere to Think',
        blurb: 'The Lab at two. Programmes and blueprints both start here.',
        era: 'early',
        size: 'medium',
        target: 2,
        reward: kit('early', 'medium'),
      },
      {
        id: 'lab_2',
        name: 'The Archive',
        blurb: 'Lab eight. The long programmes stop being out of reach.',
        era: 'mid',
        size: 'medium',
        target: 8,
        reward: kit('mid', 'medium'),
      },
      {
        id: 'lab_3',
        name: 'The Whole Library',
        blurb: 'A Lab at sixteen. Somebody in there is ahead of the Combine.',
        era: 'late',
        size: 'large',
        target: 16,
        reward: wages('late', 'large'),
      },
      {
        id: 'lab_4',
        name: 'The Lab, Finished',
        blurb: 'Twenty. There is no programme the bench cannot take on.',
        era: 'late',
        size: 'large',
        target: 20,
        reward: rise(7, 'schooling'),
      },
    ],
    'lab',
  ),
  /*
   * The Garage stops at level 10, not 20, so this ladder runs 1 / 4 / 7 / 10 (maintainer,
   * 2026-09-18).
   *
   * It used to ask for 8, 16 and 20. Two of those were rungs nobody could ever stand on once the
   * ceiling came down, and a feat pinned above its own ceiling is the failure this file's own doc
   * block describes: it sits at a percentage for ever and looks exactly like a feat nobody has got
   * round to. Same four feats and same rewards; only the numbers under them moved, and the top one
   * is a maxed Garage the way it always was.
   */
  ...chain(
    'garage',
    'building_level',
    [
      {
        id: 'garage_1',
        name: 'Under Cover',
        blurb: 'Put up a Garage. Nobody prefers going there on foot.',
        era: 'mid',
        size: 'medium',
        target: 1,
        reward: purse('mid', 'medium'),
      },
      {
        id: 'garage_2',
        name: 'A Real Yard',
        blurb: 'Garage four. The big machines need somewhere to be.',
        era: 'late',
        size: 'medium',
        target: 4,
        reward: purse('late', 'medium'),
      },
      {
        id: 'garage_3',
        name: 'A Yard With a Name',
        blurb: 'A Garage at seven. Machines come out of it that nobody else can build.',
        era: 'late',
        size: 'large',
        target: 7,
        reward: wages('late', 'large'),
      },
      {
        id: 'garage_4',
        name: 'The Garage, Finished',
        blurb: 'Ten levels. Everything the game can build has a bay in there.',
        era: 'late',
        size: 'large',
        target: 10,
        reward: rise(7, 'coin'),
      },
    ],
    'garage',
  ),
  // P14-B (2026-10-02): the two structures that had no ladder.
  ...chain(
    'apothecary',
    'building_level',
    [
      {
        id: 'apothecary_1',
        name: 'Shelves',
        blurb: 'An Apothecary at three. Somewhere to keep what the runs bring home.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: wages('early', 'medium'),
      },
      {
        id: 'apothecary_2',
        name: 'Nothing Goes Off',
        blurb: 'An Apothecary at twelve. The stores stop throwing things away.',
        era: 'mid',
        size: 'medium',
        target: 12,
        reward: wages('mid', 'medium'),
      },
      {
        id: 'apothecary_3',
        name: 'The Stores Run Deep',
        blurb: 'Seventeen levels of shelving. A siege would take a season to empty it.',
        era: 'late',
        size: 'medium',
        target: 17,
        reward: rise(1, 'coin'),
      },
      {
        id: 'apothecary_4',
        name: 'The Apothecary, Finished',
        blurb: 'Twenty. Every store in the district is as big as building alone will make it.',
        era: 'late',
        size: 'medium',
        target: 20,
        reward: rise(2, 'coin'),
      },
    ],
    'apothecary',
  ),
  ...chain(
    'infirmary',
    'building_level',
    [
      {
        id: 'infirmary_1',
        name: 'Clean Sheets',
        blurb: 'Put up an Infirmary. Some of the ones who fall in a won fight walk home.',
        era: 'mid',
        size: 'medium',
        target: 1,
        reward: purse('mid', 'medium'),
      },
      {
        id: 'infirmary_2',
        name: 'A Ward of Its Own',
        blurb: 'An Infirmary at four. The stretchers come back fuller than they went out.',
        era: 'late',
        size: 'medium',
        target: 4,
        reward: purse('late', 'medium'),
      },
      {
        id: 'infirmary_3',
        name: 'Surgeons on the Books',
        blurb: 'An Infirmary at seven. Wounds that used to be the end are a week off now.',
        era: 'late',
        size: 'large',
        target: 7,
        reward: wages('late', 'large'),
      },
      {
        id: 'infirmary_4',
        name: 'The Infirmary, Finished',
        blurb: 'Ten levels. If they are breathing when the fight ends, they are coming home.',
        era: 'late',
        size: 'large',
        target: 10,
        reward: rise(7, 'coin'),
      },
    ],
    'infirmary',
  ),
  /*
   * Two ladders since 2026-10-02 (maintainer ruling P11-B). The trap ladder counted traps cut at
   * the Scrapyard while its blurbs said "set" and "laid", and nothing counted a trap that actually
   * went off. Cutting one stays on `traps_built`; the rungs about laying one are on `traps_sprung`,
   * one for every trap that went off under a fight this crew was defending.
   */
  ...chain('traps', 'traps_built', [
    {
      id: 'traps_cut_1',
      name: 'Ten Surprises',
      blurb: 'Ten traps cut at the Scrapyard. The approach is not a walk any more.',
      era: 'mid',
      size: 'small',
      target: 10,
      reward: kit('mid', 'small'),
    },
    {
      id: 'traps_cut_2',
      name: 'The Whole Yard Is a Trap',
      blurb: 'Forty built. There is no safe line through what is stacked by the gate.',
      era: 'late',
      size: 'small',
      target: 40,
      reward: kit('late', 'small'),
    },
    {
      id: 'traps_cut_3',
      name: 'Nobody Walks In',
      blurb:
        'Four hundred and fifty traps built. The perimeter does the first half of every fight.',
      era: 'late',
      size: 'medium',
      target: 450,
      reward: rise(2, 'coin'),
    },
  ]),
  ...chain('sprung', 'traps_sprung', [
    {
      id: 'sprung_1',
      name: 'Something Nasty',
      blurb: 'Lay a trap under a fight you are defending, and let somebody walk onto it.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: kit('early', 'small'),
    },
    {
      id: 'sprung_2',
      name: 'Thirty Nasty Surprises',
      blurb: 'Thirty traps gone off under columns that came for you.',
      era: 'mid',
      size: 'small',
      target: 30,
      reward: kit('mid', 'small'),
    },
    {
      id: 'sprung_3',
      name: 'The Ground Bites',
      blurb: 'A hundred traps sprung. Walking here is a decision.',
      era: 'late',
      size: 'medium',
      target: 100,
      reward: rise(1, 'coin'),
    },
    {
      id: 'sprung_4',
      name: 'Every Way In Is Bad',
      blurb: 'Two hundred traps laid under two hundred visits, and every one of them went off.',
      era: 'late',
      size: 'medium',
      target: 200,
      reward: rise(3, 'coin'),
    },
  ]),
  /*
   * The deck (maintainer request, 2026-09-14).
   *
   * Building a modification in the Scrapyard and bolting it into a slot are two different acts,
   * and `addons_built` only ever counted the first. A crew could cut eighty fittings and hang none
   * of them and the board would call it finished, which is the shape this project keeps tripping
   * over: a mechanic shipped with nothing counting it.
   *
   * Two chains because the system asks two things. Fitting is the steady one, open from the first
   * slot at level 5. A set is three slots on one structure all of one family, so it needs a
   * structure at its last rung and belongs late; the targets stop at five because a sixth set is a
   * sixth building at maximum level, which is further than any other feat in the catalogue reaches.
   *
   * "All of them" is 33: eleven structures with three brackets each. It was 31 from 2026-09-18,
   * while the Garage and the Infirmary stopped at 10 under a third bracket that opened at 20; since
   * 2026-09-29 a ten-rung structure opens its last two at 10 (`modificationSlotLevelsFor`).
   */
  ...chain('fittings', 'modifications_fitted', [
    {
      id: 'fittings_1',
      name: 'Bolted In',
      blurb: 'One modification in a slot. The drawing is a thing now.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: kit('early', 'small'),
    },
    {
      id: 'fittings_2',
      name: 'Every Slot Earns',
      blurb: 'Eight fitted. Nothing in the district is standing as it was built.',
      era: 'mid',
      size: 'small',
      target: 8,
      reward: kit('mid', 'small'),
    },
    {
      id: 'fittings_3',
      name: 'Rebuilt From The Inside',
      blurb: 'Twenty in their slots, and none of them coming out again.',
      era: 'late',
      size: 'medium',
      target: 20,
      reward: kit('late', 'medium'),
    },
    {
      id: 'fittings_4',
      name: 'Twenty Seven Fitted',
      blurb: 'Cards in brackets across the whole district.',
      era: 'late',
      size: 'medium',
      target: 27,
      reward: rise(3, 'coin'),
    },
    {
      id: 'fittings_5',
      name: 'Every Bracket Full',
      blurb: 'Thirty three fittings, which is all of them. There is nowhere left to bolt anything.',
      era: 'late',
      size: 'large',
      target: 33,
      reward: rise(4, 'coin'),
    },
  ]),
  ...chain('sets', 'modification_sets', [
    {
      id: 'sets_1',
      name: 'Built Around One Idea',
      blurb: 'A structure with three of a kind in it. It does one thing very well.',
      era: 'late',
      size: 'small',
      target: 1,
      reward: kit('late', 'small'),
    },
    {
      id: 'sets_2',
      name: 'A Hand, Not A Pile',
      blurb: 'Three structures each committed to a family. The district reads as a plan.',
      era: 'late',
      size: 'medium',
      target: 3,
      reward: kit('late', 'medium'),
    },
    {
      id: 'sets_3',
      name: 'Nothing Here By Accident',
      blurb: 'Five sets. Every wall of it was chosen twice.',
      era: 'late',
      size: 'large',
      target: 5,
      reward: kit('late', 'large'),
    },
  ]),
  /*
   * The unit bench (2026-09-15): thirty five modification cards, three brackets a unit.
   *
   * Counted off the brackets rather than off the stock, for the reason the deck is: building a
   * card and bolting it on are two acts, and `addons_built` already counts the first. The yard
   * bills a card again for every unit it goes on (2026-09-16), so the same card may sit on several
   * units and the ceiling is the brackets, not the catalogue (`catalog.test.ts`). Forty at the top is
   * fourteen units kitted out, of the twenty four any card fits. The masterpiece feat stands alone:
   * a masterpiece card wants a whole rare document, off the pages or off the fence, and the first
   * one bolted on is the moment, not the fifth.
   */
  ...chain('kitted', 'unit_modifications_fitted', [
    {
      id: 'kitted_1',
      name: 'Taped Up',
      blurb: 'One card in one bracket. The squad is not standard issue any more.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: kit('early', 'small'),
    },
    {
      id: 'kitted_2',
      name: 'Three Full Racks',
      blurb: 'Nine cards bolted on. Three units built for the job they are sent to.',
      era: 'mid',
      size: 'small',
      target: 9,
      reward: kit('mid', 'small'),
    },
    {
      id: 'kitted_3',
      name: 'Nobody Standard',
      blurb: 'Twenty cards in brackets: seven units at the least, each one built for its job.',
      era: 'late',
      size: 'medium',
      target: 20,
      reward: kit('late', 'medium'),
    },
    {
      id: 'kitted_4',
      name: 'Thirty Cards in Brackets',
      blurb: 'Units carrying something that was never issued to them.',
      era: 'late',
      size: 'medium',
      target: 30,
      reward: rise(3, 'bodies'),
    },
    {
      id: 'kitted_5',
      name: 'Nothing Off the Shelf',
      blurb: 'Forty cards fitted. Every unit that matters has been improved by hand.',
      era: 'late',
      size: 'large',
      target: 40,
      reward: rise(4, 'bodies'),
    },
  ]),
  solo(
    {
      id: 'masterpiece_fitted',
      name: 'Known By Name',
      blurb:
        'A masterpiece card bolted to a unit. The plans are rare, and the fence prices them so.',
      era: 'late',
      size: 'small',
      target: 1,
      reward: kit('late', 'small'),
    },
    'masterpieces_fitted',
  ),
  ...chain('addons', 'addons_built', [
    {
      id: 'addons_1',
      name: 'Fitted Out',
      blurb: 'Three modifications, unit cards or traps out of the Scrapyard.',
      era: 'early',
      size: 'small',
      target: 3,
      reward: kit('early', 'small'),
    },
    {
      id: 'addons_2',
      name: 'The Yard Earns Its Keep',
      blurb: 'Twenty five fittings. Everything you own has been improved once.',
      era: 'mid',
      size: 'small',
      target: 25,
      reward: kit('mid', 'small'),
    },
    {
      id: 'addons_3',
      name: 'Nothing Left Standard',
      blurb: 'Eighty fittings cut, welded and bolted on.',
      era: 'late',
      size: 'medium',
      target: 80,
      reward: kit('late', 'medium'),
    },
    {
      id: 'addons_4',
      name: 'The Yard Never Cools',
      blurb: 'A hundred and eighty fittings. The Scrapyard has not been empty in months.',
      era: 'late',
      size: 'large',
      target: 180,
      reward: rise(6, 'coin'),
    },
    {
      id: 'addons_5',
      name: 'Four Hundred Off the Bench',
      blurb: 'Cut, welded and bolted on, one at a time, by people who no longer read the plans.',
      era: 'late',
      size: 'large',
      target: 400,
      reward: rise(7, 'coin'),
    },
    {
      id: 'addons_6',
      name: 'A Trade of Its Own',
      blurb: 'Nine hundred fittings. The yard is a business the crew happens to own.',
      era: 'late',
      size: 'large',
      target: 900,
      reward: rise(8, 'coin'),
    },
    {
      id: 'addons_7',
      name: 'Two Thousand Bolted On',
      blurb: 'Nothing in the district is any longer the shape it was delivered in.',
      era: 'late',
      size: 'large',
      target: 2_000,
      reward: rise(9, 'coin'),
    },
    {
      id: 'addons_8',
      name: 'The Second Yard',
      blurb: 'Four thousand four hundred fittings, and one bench was never going to be enough.',
      era: 'late',
      size: 'large',
      target: 4_400,
      reward: rise(10, 'coin'),
    },
    {
      id: 'addons_9',
      name: 'Everything Twice Over',
      blurb:
        'Nine and a half thousand. Whatever you own, you have rebuilt it and then rebuilt that.',
      era: 'late',
      size: 'large',
      target: 9_500,
      reward: rise(11, 'coin'),
    },
    {
      id: 'addons_10',
      name: 'Twenty Thousand Welds',
      blurb: 'There is nothing left in the district the yard has not had its hands inside.',
      era: 'late',
      size: 'large',
      target: 20_000,
      reward: rise(12, 'coin'),
    },
  ]),

  /*
   * The end of the build queue (maintainer request, 2026-09-18).
   *
   * `buildings_total` counts standing levels and climbs the whole game, which makes it a good
   * ladder and a bad answer to "is the district done". This is the other question, and the last
   * rung is the only feat in the file that can be finished by having nothing left to build.
   *
   * The ceiling is not one number: the Garage and the Infirmary stop at 10 and everything else at
   * 20 (`building/kinds.ts`), so the measure asks each structure about its own. The last target is
   * read off `BUILDING_KINDS` rather than typed, because a twelfth structure has to move it.
   */
  ...chain('finished', 'buildings_maxed', [
    {
      id: 'finished_1',
      name: 'As High as It Goes',
      blurb: 'Take one structure all the way to its ceiling.',
      era: 'late',
      size: 'medium',
      target: 1,
      reward: wages('late', 'medium'),
    },
    {
      id: 'finished_2',
      name: 'Five at the Top',
      blurb: 'Five structures with nowhere left to build. The queue is getting picky.',
      era: 'late',
      size: 'large',
      target: 5,
      reward: wages('late', 'large'),
    },
    {
      id: 'finished_3',
      name: 'The Finished District',
      blurb: 'Every structure you own standing at its ceiling. There is nothing left to raise.',
      era: 'late',
      size: 'large',
      target: BUILDING_KINDS.length,
      reward: rise(7, 'coin'),
    },
  ]),
];

// --- the crew ---

const CREW: FeatSpec[] = [
  /**
   * The first rung of the game, finished before the player has seen the board.
   *
   * The opening had no move in it (maintainer, 2026-09-18). A new crew stands a Nexus and a
   * Generator, holds 600 caps against the 512 a second Nexus level costs, produces six oil an
   * hour and no caps at all, and every unit in the game was behind a Gauntlet that needs Nexus 3
   * and Quarters 2, so whatever it is handed is the only bodies it will see until missions pay
   * for a barracks, and missions need bodies.
   *
   * The opening kit changed on 2026-09-23: a crew is handed eight **Scavengers** rather than
   * eight Razors (`crew/starting.ts`), because the board's first runs are minutes long now and
   * what they want is loot capacity. This feat still pays five more, for the one thing a player
   * has already done by the time they read this sentence, and it has to: the rule this rung is
   * held to below is that what it pays is **musterable by a bare district**, so the player can go
   * and buy more of what just landed, and every fighter in the game is behind a Gauntlet that
   * wants Nexus 3. Fighters are earned instead: the first mission feats pay Razors (`FIRST_SQUAD`),
   * and the muster bench sells them once the Gauntlet is up. The rung after this one is
   * `first_jobs`, which pays three more carriers.
   *
   * Standalone rather than the head of a ladder, because it is the one feat in the catalogue
   * whose measure can never reach two: `POST /overseer` refuses a second character.
   */
  solo(
    {
      id: 'overseer_taken',
      name: 'Whose Name It Goes Under',
      blurb: 'Pick the person the district answers to. Five Scavengers turn up the same evening.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: { units: { scavengers: 5 } },
    },
    'overseer_taken',
  ),
  solo(
    {
      id: 'skills_70',
      name: 'Sharpened',
      blurb: 'Three of the Overseer\u2019s skills above seventy. Not a generalist any more.',
      era: 'late',
      size: 'medium',
      target: 3,
      reward: lesson('late', 'medium'),
    },
    'overseer_skills_at',
    '70',
  ),
  ...chain('roster', 'army_units', [
    {
      id: 'roster_1',
      name: 'Twenty at Home',
      blurb: 'Twenty units standing in your district at once.',
      era: 'early',
      size: 'small',
      target: 20,
      reward: purse('early', 'small'),
    },
    {
      id: 'roster_2',
      name: 'A Hundred and Fifty',
      blurb: 'Enough to hold the ground and still send somebody out.',
      era: 'mid',
      size: 'small',
      target: 150,
      reward: purse('mid', 'small'),
    },
    {
      id: 'roster_3',
      name: 'Six Hundred',
      blurb: 'The Quarters are full and the Greenhouse is working for a living.',
      era: 'late',
      size: 'medium',
      target: 600,
      reward: purse('late', 'medium'),
    },
    {
      id: 'roster_4',
      name: 'A Thousand Under Arms',
      blurb: 'Held at once, fed and housed, before anybody is sent anywhere.',
      era: 'late',
      size: 'medium',
      target: 1_000,
      reward: rise(3, 'bodies'),
    },
    {
      id: 'roster_5',
      name: 'The Standing Host',
      blurb: 'Sixteen hundred units at home and at the gate at the same time.',
      era: 'late',
      size: 'large',
      target: 1_600,
      reward: rise(4, 'bodies'),
    },
  ]),
  ...chain('beds', 'army_unit_slots', [
    {
      id: 'beds_1',
      name: 'Forty Slots Full',
      blurb:
        'Units worth forty unit slots on your books, wherever they stand. The Quarters decide how many.',
      era: 'early',
      size: 'small',
      target: 40,
      reward: purse('early', 'small'),
    },
    {
      id: 'beds_2',
      name: 'Three Hundred',
      blurb: 'Three hundred unit slots on your books, home or away. Most of them eat.',
      era: 'mid',
      size: 'small',
      target: 300,
      reward: purse('mid', 'small'),
    },
    {
      id: 'beds_3',
      name: 'A Thousand on the Books',
      blurb: 'A thousand unit slots to feed, at home and out on the ground you hold.',
      era: 'late',
      size: 'medium',
      target: 1_000,
      reward: purse('late', 'medium'),
    },
    {
      id: 'beds_4',
      name: 'Fifteen Hundred Slots',
      blurb: 'Filled at once. The quartermaster has stopped sleeping.',
      era: 'late',
      size: 'medium',
      target: 1_500,
      reward: rise(3, 'coin'),
    },
    {
      id: 'beds_5',
      name: 'Every Bed Spoken For',
      blurb:
        'Two thousand two hundred unit slots, all of them occupied, wherever they sleep tonight.',
      era: 'late',
      size: 'large',
      target: 2_200,
      reward: rise(4, 'coin'),
    },
  ]),
  /*
   * The third place in the queue (maintainer, 2026-10-04). The floor holds two drills until the
   * Professor's fourth rung, and this is the one feat that says the rung is worth researching:
   * the tally only moves once a drill is queued with two already on the list.
   */
  solo(
    {
      id: 'second_chair',
      name: 'Third in Line',
      blurb:
        'Queue a third drill on the training floor. The Professor’s Second Chair opens the third place.',
      era: 'mid',
      size: 'small',
      target: 1,
      reward: lesson('mid', 'small'),
    },
    'drills_third_in_line',
  ),
  ...chain('mustered', 'units_mustered', [
    {
      id: 'mustered_1',
      name: 'Put Them Through It',
      blurb: 'Muster twenty five units, start to finish.',
      era: 'early',
      size: 'small',
      target: 25,
      reward: lesson('early', 'small'),
    },
    {
      id: 'mustered_2',
      name: 'The Busy Bench',
      blurb: 'Four hundred mustered. The queue never empties.',
      era: 'mid',
      size: 'medium',
      target: 400,
      reward: lesson('mid', 'medium'),
    },
    {
      id: 'mustered_3',
      name: 'Two Thousand Through the Gate',
      blurb: 'Most of them are not here any more. You mustered them anyway.',
      era: 'late',
      size: 'medium',
      target: 2_000,
      reward: lesson('late', 'medium'),
    },
    {
      id: 'mustered_4',
      name: 'A Generation',
      blurb: 'Ten thousand units through the yard. You are where soldiers come from.',
      era: 'late',
      size: 'large',
      target: 10000,
      reward: recruits('late', 'large'),
    },
    {
      id: 'mustered_5',
      name: 'Two Generations',
      blurb: 'Twenty two thousand off the bench. The veterans who run it came off it too.',
      era: 'late',
      size: 'large',
      target: 22_000,
      reward: rise(7, 'bodies'),
    },
    {
      id: 'mustered_6',
      name: 'Bigger Than the District',
      blurb:
        'Forty eight thousand units. More people have passed the gate than live on the street outside it.',
      era: 'late',
      size: 'large',
      target: 48_000,
      reward: rise(8, 'bodies'),
    },
    {
      id: 'mustered_7',
      name: 'A Hundred Thousand Through',
      blurb: 'Mustered, kitted and sent out. The yard runs whether anybody is watching it or not.',
      era: 'late',
      size: 'large',
      target: 105_000,
      reward: rise(9, 'bodies'),
    },
    {
      id: 'mustered_8',
      name: 'Nobody Mustered Anywhere Else',
      blurb:
        'Two hundred and thirty thousand. The city’s whole trade in soldiers runs through one gate.',
      era: 'late',
      size: 'large',
      target: 230_000,
      reward: rise(10, 'bodies'),
    },
    {
      id: 'mustered_9',
      name: 'Half a Million Mustered',
      blurb: 'The bench is older than most of the crews fielding units against you.',
      era: 'late',
      size: 'large',
      target: 500_000,
      reward: rise(11, 'bodies'),
    },
    {
      id: 'mustered_10',
      name: 'The Institution',
      blurb: 'A million and more through the yard. It will outlive everybody who ever ran it.',
      era: 'late',
      size: 'large',
      target: 1_100_000,
      reward: rise(12, 'bodies'),
    },
  ]),
  // P14-B (2026-10-02): the medics' work, counted after every won fight and battle job.
  ...chain('medics', 'casualties_recovered', [
    {
      id: 'medics_1',
      name: 'Walked Home',
      blurb: 'Ten of your dead brought round after fights you won.',
      era: 'mid',
      size: 'small',
      target: 10,
      reward: purse('mid', 'small'),
    },
    {
      id: 'medics_2',
      name: 'Stitched and Sent Back',
      blurb: 'A hundred patched up and back in the line. The medics drink with the crew now.',
      era: 'late',
      size: 'small',
      target: 100,
      reward: recruits('late', 'small'),
    },
    {
      id: 'medics_3',
      name: 'Nobody Is Left Behind',
      blurb: 'Four hundred brought back off fields you held.',
      era: 'late',
      size: 'medium',
      target: 400,
      reward: rise(2, 'bodies'),
    },
    {
      id: 'medics_4',
      name: 'The Ward Never Empties',
      blurb: 'A thousand who should have stayed where they fell, back on their feet.',
      era: 'late',
      size: 'large',
      target: 1_000,
      reward: rise(4, 'bodies'),
    },
  ]),
  ...chain('kinds', 'unit_kinds_held', [
    {
      id: 'kinds_1',
      name: 'Three Kinds of Trouble',
      blurb: 'Hold three different sorts of unit at once.',
      era: 'early',
      size: 'small',
      target: 3,
      reward: purse('early', 'small'),
    },
    {
      id: 'kinds_2',
      name: 'Combined Arms',
      blurb: 'Eight kinds on the roster. Something for every sort of ground.',
      era: 'mid',
      size: 'medium',
      target: 8,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'kinds_3',
      name: 'The Whole Catalogue',
      blurb: 'Fifteen kinds standing at once. Somebody has been collecting.',
      era: 'late',
      size: 'medium',
      target: 15,
      reward: purse('late', 'medium'),
    },
    {
      id: 'kinds_4',
      name: 'Twenty Kinds',
      blurb: 'On the roster at once. Somebody has to remember what they all do.',
      era: 'late',
      size: 'medium',
      target: 20,
      reward: rise(3, 'bodies'),
    },
    {
      id: 'kinds_5',
      name: 'One of Nearly Everything',
      blurb: 'Twenty six kinds of unit held at the same time.',
      era: 'late',
      size: 'large',
      target: 26,
      reward: rise(4, 'bodies'),
    },
  ]),
  ...chain('officers', 'officers_held', [
    {
      id: 'officers_1',
      name: 'Somebody in Charge',
      blurb: 'Keep one officer on the books.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: purse('early', 'medium'),
    },
    {
      id: 'officers_2',
      name: 'A Command',
      blurb: 'Four officers at once, and the payroll to hold them.',
      era: 'mid',
      size: 'medium',
      target: 4,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'officers_3',
      name: 'A Staff',
      blurb: 'Seven officers. Half the chairs filled with somebody good.',
      era: 'late',
      size: 'medium',
      target: 7,
      reward: purse('late', 'medium'),
    },
    {
      id: 'officers_4',
      name: 'Ten at the Table',
      blurb: 'Officers on the books, each with an opinion and a wage.',
      era: 'late',
      size: 'medium',
      target: 10,
      reward: rise(3, 'coin'),
    },
    {
      id: 'officers_5',
      name: 'A Full Table',
      blurb: 'Thirteen officers: every chair in the crew has somebody in it.',
      era: 'late',
      size: 'large',
      // Every chair (maintainer, 2026-10-04): thirteen of them since the chair rework.
      target: 13,
      reward: rise(4, 'coin'),
    },
  ]),
  /*
   * How wide the payroll book is (maintainer, 2026-09-30). A new crew holds 200 and a Nexus at 12
   * holds 500 on its own; 2,700 is a finished Nexus and Quarters with their four payroll cards
   * (1,400), twenty expansions (17,400 caps) and an A- Fixer.
   *
   * The three late rungs are sized for a crew with all eleven payroll cards fitted, which with a
   * finished Nexus and Quarters multiplies the Nexus's 700 by 3.2 to 2,240, and an A- Fixer, whose
   * passive adds a share of the whole book (35.7%, 2026-10-04). Expansions are a flat 30 on top at
   * 300 caps, then 60 more each (maintainer, 2026-10-01), so `n` of them cost `300n + 30n(n - 1)`.
   * 4,000 takes 24 (23,760 caps), 5,500 takes 61 (128,100) and 8,000 takes 122 (479,460), about
   * what the old scrap rungs cost at the market's 2.5 caps a scrap. A crew in
   * the progression simulation has earned 577,796 caps off its jobs by level ninety, so the top
   * rung is a late crew that has put most of its jobs' caps into the book. `catalog.test.ts` holds
   * the counts and the prices.
   */
  ...chain('payroll', 'payroll_capacity', [
    {
      id: 'payroll_1',
      name: 'Money on the Table',
      blurb: 'A payroll book of five hundred caps.',
      era: 'early',
      size: 'medium',
      target: 500,
      reward: purse('early', 'medium'),
    },
    {
      id: 'payroll_2',
      name: 'Wages on Friday',
      blurb: 'Twenty seven hundred caps promised, and every one of them good.',
      era: 'mid',
      size: 'medium',
      // With an A- Fixer, as the late rungs are sized (2026-10-04): twenty expansions on the
      // Nexus's and the Quarters' own cards.
      target: 2700,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'payroll_3',
      name: 'An Office for It',
      blurb: 'Four thousand caps. Somebody keeps the book full time now.',
      era: 'late',
      size: 'medium',
      target: 4000,
      reward: purse('late', 'medium'),
    },
    {
      id: 'payroll_4',
      name: 'The Big Book',
      blurb: 'Five and a half thousand caps on the payroll.',
      era: 'late',
      size: 'medium',
      target: 5500,
      reward: rise(3, 'coin'),
    },
    {
      id: 'payroll_5',
      name: 'Everybody Gets Paid',
      blurb: 'Eight thousand caps: a book the top of the Bar takes seriously.',
      era: 'late',
      size: 'large',
      target: 8000,
      reward: rise(4, 'coin'),
    },
  ]),
  /*
   * A signing is a Bar auction won, and a crew sits at two tables a day, three from level 40
   * (`maxOpenAuctionsFor`), about day 23 at the pace that puts level 50 on day 41. Retuned to the
   * three-month game on 2026-10-02 (maintainer ruling P8-B): the top rung, 260, is 87 days at
   * three tables a day, and 94 at the pace above, 23 + (260 - 2 * 23) / 3. `catalog.test.ts`
   * holds it there.
   */
  ...chain('hired', 'officers_hired', [
    {
      id: 'hired_1',
      name: 'Sign Somebody',
      blurb: 'Take on your first officer at the Bar.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: lesson('early', 'small'),
    },
    {
      id: 'hired_2',
      name: 'A Known Buyer',
      blurb: 'Ten signings. The room quietens a little when you come in.',
      era: 'mid',
      size: 'small',
      target: 10,
      reward: lesson('mid', 'small'),
    },
    {
      id: 'hired_3',
      name: 'Everybody Has Worked For You',
      blurb: 'Thirty signings. Half the city has your name on a contract.',
      era: 'late',
      size: 'small',
      target: 30,
      reward: lesson('late', 'small'),
    },
    {
      id: 'hired_4',
      name: 'Eighty Signed',
      blurb: 'Hired over a lifetime. Most of them moved on.',
      era: 'late',
      size: 'small',
      target: 80,
      reward: rise(0, 'coin'),
    },
    {
      id: 'hired_5',
      name: 'The Revolving Door',
      blurb: 'A hundred and fifty officers hired. The Bar keeps a stool for you.',
      era: 'late',
      size: 'medium',
      target: 150,
      reward: rise(1, 'coin'),
    },
    {
      id: 'hired_6',
      name: 'Two Hundred and Ten Signed On',
      blurb: 'Two hundred and ten signed. It is hard to find a crew you have not staffed.',
      era: 'late',
      size: 'medium',
      target: 210,
      reward: rise(2, 'coin'),
    },
    {
      id: 'hired_7',
      name: 'The Employer',
      blurb: 'Two hundred and sixty officers hired. Most of the city has worked under your name.',
      era: 'late',
      size: 'medium',
      target: 260,
      reward: rise(3, 'coin'),
    },
  ]),
  ...chain('mark', 'officer_best_mark', [
    {
      id: 'mark_1',
      name: 'Marked D',
      blurb: 'Hold an officer whose card reads D or better.',
      era: 'early',
      size: 'medium',
      target: markIndex('D'),
      reward: lesson('early', 'medium'),
    },
    {
      id: 'mark_2',
      name: 'Marked B',
      blurb: 'B or better. Whoever it is, they are the reason the numbers moved.',
      era: 'mid',
      size: 'medium',
      target: markIndex('B'),
      reward: lesson('mid', 'medium'),
    },
    {
      id: 'mark_3',
      name: 'Marked S',
      blurb: 'S. There are not many of these and you have one.',
      era: 'late',
      size: 'large',
      target: markIndex('S'),
      reward: lesson('late', 'large'),
    },
    {
      id: 'mark_4',
      name: 'The Last Mark',
      blurb: 'An officer at the top of the ladder. There is nothing above it to reach for.',
      era: 'late',
      size: 'large',
      target: 20,
      reward: rise(6, 'schooling'),
    },
  ]),
  /*
   * The Overseer's own grade (maintainer, 2026-10-04): what sizes the lift on every seated officer,
   * so a grade climbed is the whole room climbing with it. A fresh Overseer reads F- to F+.
   */
  ...chain('overseer_grade', 'overseer_grade', [
    {
      id: 'overseer_grade_1',
      name: 'Graded E',
      blurb: 'Your Overseer graded E or better on their own seat.',
      era: 'early',
      size: 'medium',
      target: markIndex('E'),
      reward: lesson('early', 'medium'),
    },
    {
      id: 'overseer_grade_2',
      name: 'Graded C',
      blurb: 'C or better. Every officer in a chair stands a little taller for it.',
      era: 'mid',
      size: 'medium',
      target: markIndex('C'),
      reward: lesson('mid', 'medium'),
    },
    {
      id: 'overseer_grade_3',
      name: 'Graded A',
      blurb: 'A or better: the room is lifted by somebody worth following.',
      era: 'late',
      size: 'large',
      target: markIndex('A'),
      reward: lesson('late', 'large'),
    },
  ]),
  ...chain(
    'overseer',
    'overseer_skills_at',
    [
      {
        id: 'overseer_1',
        name: 'Three Above Fifty',
        blurb: 'Get your Overseer to three skills of fifty or better.',
        era: 'early',
        size: 'medium',
        target: 3,
        reward: lesson('early', 'medium'),
      },
      {
        id: 'overseer_2',
        name: 'Six Above Fifty',
        blurb: 'Six. The drills are doing what drills do.',
        era: 'mid',
        size: 'medium',
        target: 6,
        reward: lesson('mid', 'medium'),
      },
      {
        id: 'overseer_3',
        name: 'Ten Above Fifty',
        blurb: 'Ten skills at fifty or better. There is very little you cannot lead yourself.',
        era: 'late',
        size: 'large',
        target: 10,
        reward: lesson('late', 'large'),
      },
      {
        id: 'overseer_4',
        name: 'Sixteen Over Fifty',
        blurb: 'Skills on your own sheet past halfway. Most people pick two and stop.',
        era: 'late',
        size: 'large',
        target: 16,
        reward: rise(6, 'schooling'),
      },
      {
        id: 'overseer_5',
        name: 'Good at Nearly Everything',
        blurb: 'Twenty four skills over fifty. The gaps are getting hard to find.',
        era: 'late',
        size: 'large',
        target: 24,
        reward: rise(7, 'schooling'),
      },
    ],
    '50',
  ),
  ...chain('peak', 'overseer_best_skill', [
    {
      id: 'peak_1',
      name: 'Good At One Thing',
      blurb: 'Sixty in any one of your Overseer’s skills.',
      era: 'early',
      size: 'medium',
      target: 60,
      reward: lesson('early', 'medium'),
    },
    {
      id: 'peak_2',
      name: 'Eighty',
      blurb: 'The band where a skill starts counting properly in a chair\u2019s grade.',
      era: 'mid',
      size: 'medium',
      target: 80,
      reward: lesson('mid', 'medium'),
    },
    {
      id: 'peak_3',
      name: 'Ninety Five',
      blurb: 'Five points off the ceiling. The last ones take the longest.',
      era: 'late',
      size: 'medium',
      target: 95,
      reward: lesson('late', 'medium'),
    },
    {
      id: 'peak_4',
      name: 'Perfect at One Thing',
      blurb: 'A skill at the ceiling. There is no number above it.',
      era: 'late',
      size: 'medium',
      target: 100,
      reward: rise(2, 'schooling'),
    },
  ]),
  ...chain('fleet', 'fleet_size', [
    {
      id: 'fleet_1',
      name: 'Something With Wheels',
      blurb: 'Keep one machine in the Garage.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'fleet_2',
      name: 'A Convoy',
      blurb: 'Five machines. The road stops being the slow part.',
      era: 'late',
      size: 'medium',
      target: 5,
      reward: purse('late', 'medium'),
    },
    {
      id: 'fleet_3',
      name: 'A Motor Pool',
      blurb: 'Twelve machines standing. Nobody walks anywhere.',
      era: 'late',
      size: 'large',
      target: 12,
      reward: purse('late', 'large'),
    },
    {
      id: 'fleet_4',
      name: 'Two Dozen Machines',
      blurb: 'In the bays at once, fuelled and waiting.',
      era: 'late',
      size: 'large',
      target: 24,
      reward: rise(6, 'coin'),
    },
    {
      id: 'fleet_5',
      name: 'The Motor Pool',
      blurb: 'Forty five machines. The garage has a traffic problem.',
      era: 'late',
      size: 'large',
      target: 45,
      reward: rise(7, 'coin'),
    },
  ]),
  ...chain('vehicles', 'vehicles_built', [
    {
      id: 'vehicles_1',
      name: 'Built, Not Bought',
      blurb: 'Put one machine together yourself.',
      era: 'mid',
      size: 'medium',
      target: 1,
      reward: kit('mid', 'medium'),
    },
    {
      id: 'vehicles_2',
      name: 'The Line',
      blurb: 'Six machines built. The Garage never goes cold.',
      era: 'late',
      size: 'medium',
      target: 6,
      reward: kit('late', 'medium'),
    },
    {
      id: 'vehicles_3',
      name: 'A Column of Your Own',
      blurb: 'Twenty machines built. That is not a garage, that is an industry.',
      era: 'late',
      size: 'large',
      target: 20,
      reward: kit('late', 'large'),
    },
    {
      id: 'vehicles_4',
      name: 'Fifty Off the Line',
      blurb: 'Machines built out of nothing but plans and parts.',
      era: 'late',
      size: 'large',
      target: 50,
      reward: rise(6, 'coin'),
    },
    {
      id: 'vehicles_5',
      name: 'The Works',
      blurb: 'A hundred and twenty machines built. The garage is a factory now.',
      era: 'late',
      size: 'large',
      target: 120,
      reward: rise(7, 'coin'),
    },
    {
      id: 'vehicles_6',
      name: 'Three Hundred Built',
      blurb: 'Most of them are somebody else’s problem by now.',
      era: 'late',
      size: 'large',
      target: 300,
      reward: rise(8, 'coin'),
    },
  ]),
];

// --- the trade ---

const TRADE: FeatSpec[] = [
  solo(
    {
      id: 'earn_scrap',
      name: 'Half a Million in Scrap',
      blurb: 'Take five hundred thousand scrap out of this city, all told.',
      era: 'late',
      size: 'medium',
      target: 500_000,
      reward: purse('late', 'medium'),
    },
    'resources_earned',
    'scrap',
  ),
  solo(
    {
      id: 'earn_oil',
      name: 'Everything Burns',
      blurb: 'Two hundred thousand oil, lifetime. Something of yours is always running.',
      era: 'late',
      size: 'medium',
      target: 200_000,
      reward: purse('late', 'medium'),
    },
    'resources_earned',
    'oil',
  ),
  solo(
    {
      id: 'earn_planks',
      name: 'Timber',
      blurb: 'A hundred and fifty thousand planks. Half the district is standing on them.',
      era: 'mid',
      size: 'medium',
      target: 150_000,
      reward: purse('mid', 'medium'),
    },
    'resources_earned',
    'planks',
  ),
  solo(
    {
      id: 'hold_caps',
      name: 'Cash on Hand',
      blurb: 'Sit on a quarter of a million caps at once. Options, is what that is.',
      era: 'late',
      size: 'large',
      target: 250_000,
      reward: purse('late', 'large'),
    },
    'resources_held',
    'caps',
  ),
  ...chain(
    'caps',
    'resources_earned',
    [
      {
        id: 'caps_1',
        name: 'Five Thousand Through the Till',
        blurb: 'Earn five thousand caps in total. Spending them does not undo it.',
        era: 'early',
        size: 'medium',
        target: 5_000,
        reward: purse('early', 'medium'),
      },
      {
        id: 'caps_2',
        name: 'A Quarter Million',
        blurb: 'Two hundred and fifty thousand caps earned, ever.',
        era: 'mid',
        size: 'medium',
        target: 250_000,
        reward: purse('mid', 'medium'),
      },
      {
        id: 'caps_3',
        name: 'A Million and a Half',
        blurb: 'Through your hands over a lifetime. Very little of it stayed.',
        era: 'late',
        size: 'large',
        target: 1_500_000,
        reward: purse('late', 'large'),
      },
      {
        id: 'caps_4',
        name: 'Three and a Half Million',
        blurb: 'Earned, and mostly spent again. The pile was never the point.',
        era: 'late',
        size: 'large',
        target: 3_500_000,
        reward: rise(6, 'coin'),
      },
      {
        id: 'caps_5',
        name: 'Six Million',
        blurb: 'Through the till over a lifetime. The till has been replaced twice.',
        era: 'late',
        size: 'large',
        target: 6_000_000,
        reward: rise(7, 'coin'),
      },
      {
        id: 'caps_6',
        name: 'The House Bank',
        blurb: 'Nine million earned. Other crews keep their float with you now.',
        era: 'late',
        size: 'large',
        target: 9_000_000,
        reward: rise(8, 'coin'),
      },
      {
        id: 'caps_7',
        name: 'Past the Counting House',
        blurb: 'Twelve million. Nobody audits you, because nobody could.',
        era: 'late',
        size: 'large',
        target: 12_000_000,
        reward: rise(9, 'coin'),
      },
      {
        id: 'caps_8',
        name: 'The Rate Is Whatever You Say',
        blurb: 'Fifteen and a half million earned. The market moves when you buy bread.',
        era: 'late',
        size: 'large',
        target: 15_500_000,
        reward: rise(10, 'coin'),
      },
      {
        id: 'caps_9',
        name: 'Eighteen and a Half Million',
        blurb: 'The figure stops meaning anything and you have it anyway.',
        era: 'late',
        size: 'large',
        target: 18_500_000,
        reward: rise(11, 'coin'),
      },
      {
        id: 'caps_10',
        name: 'Money Is a Thing You Do',
        blurb:
          'Twenty one million earned in one season. Currency is a habit of yours the city picked up.',
        era: 'late',
        size: 'large',
        target: 21_000_000,
        reward: rise(12, 'coin'),
      },
    ],
    'caps',
  ),
  ...chain(
    'metal',
    'resources_earned',
    [
      {
        id: 'metal_1',
        name: 'A Hundred Ingots',
        blurb: 'Earn a hundred high quality metal. It is the bottleneck for everything good.',
        era: 'early',
        size: 'medium',
        target: 100,
        reward: kit('early', 'medium'),
      },
      {
        id: 'metal_2',
        name: 'Five Thousand',
        blurb: 'Enough alloy to matter. Most of it is already spent.',
        era: 'mid',
        size: 'medium',
        target: 5_000,
        reward: kit('mid', 'medium'),
      },
      {
        id: 'metal_3',
        name: 'Fifty Thousand',
        blurb: 'A lifetime of pulling metal out of the city.',
        era: 'late',
        size: 'medium',
        target: 50_000,
        reward: kit('late', 'medium'),
      },
      {
        id: 'metal_4',
        name: 'Two Hundred Thousand of the Good Stuff',
        blurb: 'High quality metal earned over a lifetime of asking for it.',
        era: 'late',
        size: 'medium',
        target: 200_000,
        reward: rise(3, 'coin'),
      },
      {
        id: 'metal_5',
        name: 'The Smelter Never Cools',
        blurb: 'Six hundred thousand. Other crews buy theirs; you make yours.',
        era: 'late',
        size: 'large',
        target: 600_000,
        reward: rise(4, 'coin'),
      },
      {
        id: 'metal_6',
        name: 'A Million Ingots and More',
        blurb: 'The hard currency of anything worth building, through your hands.',
        era: 'late',
        size: 'large',
        target: 1_200_000,
        reward: rise(5, 'coin'),
      },
      {
        id: 'metal_7',
        name: 'Where the Metal Comes From',
        blurb: 'Two million earned. The city’s good steel has your fingerprints on it.',
        era: 'late',
        size: 'large',
        target: 2_000_000,
        reward: rise(6, 'coin'),
      },
    ],
    'highQualityMetal',
  ),
  ...chain(
    'stock',
    'resources_held',
    [
      {
        id: 'stock_1',
        name: 'Two Thousand Scrap',
        blurb: 'Hold it all at once. The Apothecary decides whether you can.',
        era: 'early',
        size: 'medium',
        target: 2_000,
        reward: purse('early', 'medium'),
      },
      {
        id: 'stock_2',
        name: 'Forty Thousand Scrap',
        blurb: 'Standing in the yard, right now. That is a lot of store.',
        era: 'mid',
        size: 'medium',
        target: 40_000,
        reward: purse('mid', 'medium'),
      },
      {
        id: 'stock_3',
        /*
         * Held at once, so the ceiling is the balance constraint rather than the grind.
         *
         * This asked for 400,000 against a store that tops out at 99,032: an Apothecary at twenty
         * is 42,686, and every storage card in the game fitted across the district is a little
         * under 2.4x of that. The rung was unclaimable for the life of the account and nothing said
         * so, because a feat stuck at 23% reads exactly like one nobody has got round to.
         *
         * 75,000 wants the Apothecary near its ceiling with its three storage cards in, plus
         * storage cards in three other structures, which is a district built around its store.
         * `catalog.test.ts` holds every `resources_held` target under what a maxed district can
         * hold, so a retune of `STORAGE_GROWTH` cannot quietly put this out of reach again.
         */
        name: 'Seventy-Five Thousand Scrap',
        blurb: 'Sit on seventy-five thousand scrap. Nothing gets built without asking you.',
        era: 'late',
        size: 'large',
        target: 75_000,
        reward: purse('late', 'large'),
      },
    ],
    'scrap',
  ),
  ...chain('trade', 'market_sales', [
    {
      id: 'trade_1',
      name: 'First Sale',
      blurb: 'Have somebody take a listing of yours worth 250 caps or more off the board.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: purse('early', 'small'),
    },
    {
      id: 'trade_2',
      name: 'A Going Concern',
      blurb: 'Fifteen sales. People check your listings first.',
      era: 'mid',
      size: 'small',
      target: 15,
      reward: purse('mid', 'small'),
    },
    {
      id: 'trade_3',
      name: 'The House Always Wins',
      blurb: 'Sixty sales off the board. You set the price now.',
      era: 'late',
      size: 'small',
      target: 60,
      reward: purse('late', 'small'),
    },
    {
      id: 'trade_4',
      name: 'The House Always Sells',
      blurb: 'A hundred and fifty sales. The board moves when you say it moves.',
      era: 'late',
      size: 'medium',
      target: 150,
      reward: purse('late', 'medium'),
    },
    {
      id: 'trade_5',
      name: 'Three Hundred Deals',
      blurb: 'Listings of yours taken by somebody else, one a day from each buyer.',
      era: 'late',
      size: 'medium',
      target: 300,
      reward: rise(3, 'coin'),
    },
    {
      id: 'trade_6',
      name: 'Your Prices Are the Prices',
      blurb: 'Five hundred sales. Your prices are the prices.',
      era: 'late',
      size: 'large',
      target: 500,
      reward: rise(4, 'coin'),
    },
    {
      id: 'trade_7',
      name: 'Seven Hundred and Fifty Handshakes',
      blurb: 'Sales closed. Nobody checks your goods any more.',
      era: 'late',
      size: 'large',
      target: 750,
      reward: rise(5, 'coin'),
    },
    {
      id: 'trade_8',
      name: 'The Market Is You',
      blurb: 'Nine hundred and fifty deals. The board is mostly your paper.',
      era: 'late',
      size: 'large',
      target: 950,
      reward: rise(6, 'coin'),
    },
  ]),
  ...chain('buys', 'market_buys', [
    {
      id: 'buys_1',
      name: 'Buy Something',
      blurb: 'Three deals worth 250 caps or more: off the board, from the supplier or the Broker.',
      era: 'early',
      size: 'small',
      target: 3,
      reward: purse('early', 'small'),
    },
    {
      id: 'buys_2',
      name: 'A Standing Order',
      blurb: 'Thirty deals taken. You know what everything is worth.',
      era: 'mid',
      size: 'small',
      target: 30,
      reward: purse('mid', 'small'),
    },
    {
      id: 'buys_3',
      name: 'The Best Customer',
      blurb: 'A hundred and twenty buys. The Runner keeps things back for you.',
      era: 'late',
      size: 'medium',
      target: 120,
      reward: purse('late', 'medium'),
    },
    {
      id: 'buys_4',
      name: 'Three Hundred Bought',
      blurb: 'Listings, supply runs, the Broker and the Runner, one deal a day with each.',
      era: 'late',
      size: 'medium',
      target: 300,
      reward: rise(3, 'coin'),
    },
    {
      id: 'buys_5',
      name: 'Six Hundred Times Paid',
      blurb: 'Bought rather than built, and faster for it.',
      era: 'late',
      size: 'large',
      target: 600,
      reward: rise(4, 'coin'),
    },
    {
      id: 'buys_6',
      name: 'First Call at the Broker',
      blurb: 'Nine hundred purchases. The Broker takes your call first.',
      era: 'late',
      size: 'large',
      target: 900,
      reward: rise(5, 'coin'),
    },
    {
      id: 'buys_7',
      name: 'Everything Has a Price',
      blurb: 'Twelve hundred deals taken. You have never once made your own rope.',
      era: 'late',
      size: 'large',
      target: 1_200,
      reward: rise(6, 'coin'),
    },
  ]),
  /*
   * The Tideline Market's buy-now (Ashfall rework, 2026-10-17): one lot a game day off the Runner
   * at its opening price, for the crew holding the market. A day held is a buy at most, so the top
   * rung asks for about six weeks of holding it and using it.
   */
  ...chain('buynow', 'runner_buy_nows', [
    {
      id: 'buynow_1',
      name: 'First Pick of the Barrow',
      blurb: 'Buy a lot off the Runner at his opening price, before anybody else can bid.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: purse('early', 'small'),
    },
    {
      id: 'buynow_2',
      name: 'He Sets Up at Your Pitch',
      blurb: 'Ten lots bought now at the Tideline. The Runner opens his barrow facing your stall.',
      era: 'mid',
      size: 'small',
      target: 10,
      reward: purse('mid', 'small'),
    },
    {
      id: 'buynow_3',
      name: 'Nothing Reaches the Auction',
      blurb: 'Forty lots bought at the opening price. The other crews bid on what you left.',
      era: 'late',
      size: 'medium',
      target: 40,
      reward: purse('late', 'medium'),
    },
  ]),
  /*
   * The fence lets a crew win one lot a day, two from level 50 (`blackMarketTakesPerDay`), which
   * the audit's pace puts at about day 41 (2026-09-28). Retuned to the three-month game on
   * 2026-10-02 (maintainer ruling P8-B): the top rung, 175, is 88 days at the two-a-day ceiling,
   * and about 108 at the audit's pace, 41 + (175 - 41) / 2. `catalog.test.ts` holds it there.
   */
  ...chain('contraband', 'contraband_taken', [
    {
      id: 'contraband_1',
      name: 'The Back Room',
      blurb: 'Win a lot in the back room behind the market. It costs a name, not caps.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: purse('early', 'small'),
    },
    {
      id: 'contraband_2',
      name: 'A Regular Back There',
      blurb: 'Fifteen crates won. They know your bid before you write it.',
      era: 'mid',
      size: 'medium',
      target: 15,
      reward: contraband(
        'adrenaline_syringes',
        'combat_stims',
        'banned_explosives',
        'combat_stims',
        'adrenaline_syringes',
      ),
    },
    {
      id: 'contraband_3',
      name: 'Nothing Is Not For Sale',
      blurb: 'Fifty lots out of the back room, every one of them outbid somebody.',
      era: 'late',
      size: 'medium',
      target: 50,
      reward: kit('late', 'medium'),
    },
    {
      id: 'contraband_4',
      name: 'A Standing Arrangement',
      blurb: 'Ninety won back there. They restock for you specifically.',
      era: 'late',
      size: 'large',
      target: 90,
      reward: spoils('late', 'large'),
    },
    {
      id: 'contraband_5',
      name: 'A Hundred and Twenty Off the Shelf',
      blurb: 'Back-room lots won at midnight and used by morning.',
      era: 'late',
      size: 'large',
      target: 120,
      reward: rise(4, 'coin'),
    },
    {
      id: 'contraband_6',
      name: 'The Back Room Regular',
      blurb: 'A hundred and fifty crates won. They stopped asking what it is for.',
      era: 'late',
      size: 'large',
      target: 150,
      reward: rise(5, 'coin'),
    },
    {
      id: 'contraband_7',
      name: 'Nothing Is Off Limits',
      blurb: 'A hundred and seventy five crates won in the back room in one season.',
      era: 'late',
      size: 'large',
      target: 175,
      reward: rise(6, 'coin'),
    },
  ]),
];

// --- the name ---

const NAME: FeatSpec[] = [
  ...chain('infamy', 'infamy_earned', [
    {
      id: 'infamy_1',
      name: 'Heard Of',
      blurb: 'Earn a hundred infamy, ever. Spending it does not take it back.',
      era: 'early',
      size: 'medium',
      target: 100,
      reward: purse('early', 'medium'),
    },
    {
      id: 'infamy_2',
      name: 'Talked About',
      blurb: 'Fifteen hundred earned. The street has an opinion.',
      era: 'mid',
      size: 'medium',
      target: 1_500,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'infamy_3',
      name: 'A Name Like a Threat',
      blurb: 'Four thousand infamy earned over a lifetime.',
      era: 'late',
      size: 'large',
      target: 4_000,
      reward: purse('late', 'large'),
    },
    {
      id: 'infamy_4',
      name: 'Told as a Warning',
      blurb: 'Seven thousand earned. People end arguments with your name.',
      era: 'late',
      size: 'large',
      target: 7_000,
      reward: rise(6, 'schooling'),
    },
    {
      id: 'infamy_5',
      name: 'No Introduction',
      blurb: 'Ten thousand. Nobody asks which crew.',
      era: 'late',
      size: 'large',
      target: 10_000,
      reward: rise(7, 'schooling'),
    },
    {
      id: 'infamy_6',
      name: 'Thirteen Thousand',
      blurb: 'Thirteen thousand, and every point of it paid for in somebody else’s blood.',
      era: 'late',
      size: 'large',
      target: 13_000,
      reward: rise(8, 'schooling'),
    },
    {
      id: 'infamy_7',
      name: 'Past Grading',
      blurb:
        'Sixteen and a half thousand. The street stopped grading you against other crews a while back.',
      era: 'late',
      size: 'large',
      target: 16_500,
      reward: rise(9, 'schooling'),
    },
    {
      id: 'infamy_8',
      name: 'A Story Told Wrong',
      blurb:
        'Twenty thousand. The versions people tell are worse than the truth, and you let them be.',
      era: 'late',
      size: 'large',
      target: 20_000,
      reward: rise(10, 'schooling'),
    },
    {
      id: 'infamy_9',
      name: 'Twenty Three Thousand Reasons',
      blurb: 'Earned one dead body and one taken street at a time.',
      era: 'late',
      size: 'large',
      target: 23_500,
      reward: rise(11, 'schooling'),
    },
    {
      id: 'infamy_10',
      name: 'The Name Itself',
      blurb:
        'Forty three and a half thousand infamy earned. The city has run out of ways of saying it.',
      era: 'late',
      size: 'large',
      // Ninety days of fights with a B Field Commander's share on them (maintainer, 2026-10-04).
      target: 43_500,
      reward: rise(12, 'schooling'),
    },
  ]),
  // P11-B (2026-10-02): what the wallet is for. A name bought on a fight's own screen.
  ...chain('names', 'names_burned', [
    {
      id: 'names_1',
      name: 'Spend It',
      blurb: 'Burn your name on a fight: buy a boost on the fight screen with infamy.',
      era: 'mid',
      size: 'small',
      target: 1,
      reward: purse('mid', 'small'),
    },
    {
      id: 'names_2',
      name: 'Debts Called In',
      blurb: 'Ten names burned. The street knows what your word buys.',
      era: 'late',
      size: 'small',
      target: 10,
      reward: spoils('late', 'small'),
    },
    {
      id: 'names_3',
      name: 'Nothing Left Owed',
      blurb: 'Forty names burned. Nobody in the city owes you a thing.',
      era: 'late',
      size: 'medium',
      target: 40,
      reward: spoils('late', 'medium'),
    },
  ]),
  // The Stackhouse (maintainer, 2026-10-05): one bet riding at a time, so these count fights.
  ...chain('stackhouse', 'stackhouse_bets', [
    {
      id: 'stackhouse_1',
      name: 'Put It Down',
      blurb: 'Place your first bet at the Stackhouse, in the back of the Black Market.',
      era: 'mid',
      size: 'small',
      target: 1,
      reward: purse('mid', 'small'),
    },
    {
      id: 'stackhouse_2',
      name: 'A Regular',
      blurb: 'Twenty five bets laid at the Stackhouse. They keep your chair warm.',
      era: 'late',
      size: 'small',
      target: 25,
      reward: spoils('late', 'small'),
    },
  ]),
  ...chain('stackhouse_wins', 'stackhouse_wins', [
    {
      id: 'stackhouse_wins_1',
      name: 'House Money',
      blurb: 'Win five bets at the Stackhouse.',
      era: 'mid',
      size: 'small',
      target: 5,
      reward: purse('mid', 'small'),
    },
    {
      id: 'stackhouse_wins_2',
      name: 'Called It',
      blurb: 'Twenty bets won. The book has started to watch which way you lean.',
      era: 'late',
      size: 'small',
      target: 20,
      reward: spoils('late', 'small'),
    },
    {
      id: 'stackhouse_wins_3',
      name: 'The House Pays You',
      blurb: 'Fifty bets won at the Stackhouse.',
      era: 'late',
      size: 'medium',
      target: 50,
      reward: spoils('late', 'medium'),
    },
  ]),
  ...chain('notoriety', 'notoriety', [
    {
      id: 'notoriety_1',
      name: 'Off Nobody',
      blurb: 'Buy the first rung of the ladder, and you have a name.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: purse('early', 'medium'),
    },
    {
      id: 'notoriety_2',
      name: 'Four Rungs Up',
      blurb: 'Four rungs bought. People have started asking who you are.',
      era: 'early',
      size: 'large',
      target: 4,
      reward: purse('early', 'large'),
    },
    {
      id: 'notoriety_3',
      name: 'Seven',
      blurb: 'Seven rungs, every one of them paid for in blood.',
      era: 'mid',
      size: 'large',
      target: 7,
      reward: purse('mid', 'large'),
    },
    {
      id: 'notoriety_4',
      name: 'Ten Rungs Up',
      blurb: 'Buy the tenth rank on the ladder. The old words for you are wearing out.',
      era: 'late',
      size: 'large',
      target: 10,
      reward: rise(6, 'schooling'),
    },
  ]),
  ...chain('research', 'research_done', [
    {
      id: 'research_1',
      name: 'Finish Something',
      blurb: 'Complete one programme in the Lab.',
      era: 'early',
      size: 'small',
      target: 1,
      reward: kit('early', 'small'),
    },
    {
      id: 'research_2',
      name: 'Fifteen Programmes',
      blurb: 'The tracks start reinforcing each other around here.',
      era: 'mid',
      size: 'medium',
      target: 15,
      reward: kit('mid', 'medium'),
    },
    {
      id: 'research_3',
      name: 'Forty Five',
      blurb: 'Forty five rungs finished. Whole tracks are behind you.',
      era: 'late',
      size: 'medium',
      // The ladder kept its shares of the catalogue when it went from 170 rungs to 130 with the
      // chair rework (2026-10-04): about a third, two thirds and nine tenths.
      target: 45,
      reward: kit('late', 'medium'),
    },
    {
      id: 'research_4',
      name: 'Eighty Five Programmes',
      blurb: 'Finished at the bench. The Lab has a filing problem.',
      era: 'late',
      size: 'medium',
      target: 85,
      reward: rise(3, 'schooling'),
    },
    {
      id: 'research_5',
      name: 'Most of What There Is to Know',
      blurb: 'A hundred and fifteen programmes done and written up.',
      era: 'late',
      size: 'large',
      target: 115,
      reward: rise(4, 'schooling'),
    },
    {
      id: 'research_6',
      name: 'The Whole Book',
      blurb: 'Every programme the Lab has ever been able to run.',
      era: 'late',
      size: 'large',
      // 130 since 2026-10-04: thirteen chairs, ten rungs each. It was 190 with the Scout's track,
      // 180 with the Consigliere's and 170 before the chair rework, and a target above the ceiling
      // is a feat that sits short of done for ever.
      target: 130,
      reward: rise(5, 'schooling'),
    },
  ]),
  ...chain('pages', 'pages_found', [
    {
      id: 'pages_1',
      name: 'A Page',
      blurb: 'Find one page of a blueprint. They come off jobs, shelves and barrows.',
      era: 'early',
      // A page is worth 540 caps, which is over the early-small ceiling. It is a medium reward for
      // a small ask on purpose: the first page is the one that teaches a player pages exist.
      size: 'medium',
      target: 1,
      reward: leaves('pg_snipers_barrel_liners', 1),
    },
    /*
     * Rungs 2 to 7 set against the page supply of 2026-09-29, when the mission prize went to four
     * pages in seven rotations and the categories were weighted by their pages
     * (`blueprints/prize.ts`). Simulated then, pages found at the end of the first and second
     * year: 588 and 1,063 for a player launching 8 runs a day, 1,407 and 2,707 at 24, 3,741 and
     * 7,377 at 72. So the player at 24 a day meets rung 4 in about the fourth month, rung 6 at
     * about a year and rung 7 near the end of the second; the player at 8 a day meets rung 5 in
     * the second year. At the old supply the top two rungs (1,000 and 2,200) came at two years
     * and four and a half for the player at 24 a day.
     */
    {
      id: 'pages_2',
      name: 'Forty Pages',
      blurb: 'Enough paper to finish something. Probably not the thing you wanted.',
      era: 'mid',
      size: 'medium',
      target: 40,
      reward: kit('mid', 'medium'),
    },
    {
      id: 'pages_3',
      name: 'A Hundred and Fifty Pages',
      blurb: 'A collection. Half of it is for things you will never build.',
      era: 'late',
      size: 'medium',
      target: 150,
      reward: kit('late', 'medium'),
    },
    {
      id: 'pages_4',
      name: 'Four Hundred Pages',
      blurb: 'Found in hauls, bought off fences, taken off the dead.',
      era: 'late',
      size: 'medium',
      target: 400,
      reward: rise(3, 'coin'),
    },
    {
      id: 'pages_5',
      name: 'The Library',
      blurb: 'Eight hundred pages. Somebody should bind these.',
      era: 'late',
      size: 'large',
      target: 800,
      reward: rise(4, 'coin'),
    },
    {
      id: 'pages_6',
      name: 'Fourteen Hundred Leaves',
      blurb: 'Pages found. Most blueprints came to you in pieces.',
      era: 'late',
      size: 'large',
      target: 1_400,
      reward: rise(5, 'coin'),
    },
    {
      id: 'pages_7',
      name: 'Paper Is a Habit',
      blurb: 'Two thousand six hundred pages recovered over a lifetime.',
      era: 'late',
      size: 'large',
      target: 2_600,
      reward: rise(6, 'coin'),
    },
  ]),
  /**
   * The Reimagining bench, paying out at the top tier.
   *
   * Three sheets in the sockets buy one the crew has never seen, and since the tiers went in
   * (`blueprints/reimagine-odds.ts`) what comes back depends on what went in: three Basic sheets
   * pay a Masterpiece once in two hundred, three Masterpiece sheets pay one four times in five.
   * That spread is the whole ladder. The first rung is a thing that happens to a crew and the
   * third is a thing a crew does on purpose, by spending dear paper to make dearer paper.
   *
   * Only three rungs, because the supply is small by construction: the game holds thirty eight
   * Masterpiece sheets against two hundred and fifty five pages, and a fourth rung would be asking
   * a player to run the bench for its own sake.
   */
  ...chain('bench', 'masterpieces_reimagined', [
    {
      id: 'bench_1',
      name: 'One Good Sheet',
      blurb:
        'The Lab hands back a Masterpiece page. On cheap paper that is one trade in two hundred.',
      era: 'mid',
      // A Masterpiece sheet back for a Masterpiece sheet out. The point of the rung is to show a
      // player what the sockets are for, and a page of the Colossus is the clearest way to say it.
      size: 'small',
      target: 1,
      reward: leaves('pg_colossus_reactor_housing', 1),
    },
    {
      id: 'bench_2',
      name: 'Five Off the Bench',
      blurb:
        'Five Masterpiece pages out of the Lab. You are choosing what goes in the sockets now.',
      era: 'late',
      size: 'medium',
      target: 5,
      reward: kit('late', 'medium'),
    },
    {
      id: 'bench_3',
      name: 'Nothing Cheap Goes In',
      blurb: 'Fifteen Masterpiece pages reimagined. The bench only gets fed the good stuff.',
      era: 'late',
      size: 'large',
      target: 15,
      reward: rise(4, 'coin'),
    },
  ]),
  /**
   * The Right Hand's standing orders (§C2b): parties that went out with nobody at the screen.
   *
   * Counted at the send rather than at the return, because what the ladder measures is trust in
   * the chair, not luck on the road. Four rungs and no more: at a fifteen minute gap a slot sends
   * about three parties an hour, two slots six, so four hundred is a month of leaving the board to
   * somebody else, which is as far as a feat should ask a player to look away from the game.
   */
  ...chain('orders', 'automated_parties', [
    {
      id: 'orders_1',
      name: 'Leave It With Me',
      blurb: 'One party out on a standing order. You were not there, and it went anyway.',
      era: 'mid',
      size: 'small',
      target: 1,
      reward: purse('mid', 'small'),
    },
    {
      id: 'orders_2',
      name: 'While You Were Out',
      blurb: 'Twenty five parties sent by the Right Hand. The board stopped waiting for you.',
      era: 'mid',
      size: 'medium',
      target: 25,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'orders_3',
      name: 'The Room Runs Itself',
      blurb: 'A hundred. A second slot, a shorter gap, and a chair that has stopped asking.',
      era: 'late',
      size: 'medium',
      target: 100,
      reward: kit('late', 'medium'),
    },
    {
      id: 'orders_4',
      name: 'Gone a Month',
      blurb: 'Four hundred parties out on standing orders. Come back and find it as you left it.',
      era: 'late',
      size: 'large',
      target: 400,
      reward: purse('late', 'large'),
    },
  ]),
  /**
   * The bench itself, pressed. `masterpieces_reimagined` above counts what came out at the top
   * tier; this counts the pressing, which is the habit the screen is trying to build.
   */
  ...chain('lever', 'bench_trades', [
    {
      id: 'lever_1',
      name: 'Three In, One Out',
      blurb: 'Run the Reimagining bench once. Three pages you had for one you did not.',
      era: 'mid',
      size: 'small',
      target: 1,
      reward: purse('mid', 'small'),
    },
    {
      id: 'lever_2',
      name: 'Feeding the Machine',
      blurb: 'Ten runs of the bench. The spares are not spares any more, they are fuel.',
      era: 'mid',
      size: 'medium',
      target: 10,
      reward: kit('mid', 'medium'),
    },
    {
      id: 'lever_3',
      name: 'The Lab Eats First',
      blurb: 'Forty runs. Every page that comes home goes past the sockets before the shelf.',
      era: 'late',
      size: 'medium',
      target: 40,
      reward: purse('late', 'medium'),
    },
  ]),
  solo(
    {
      id: 'lever_done',
      name: 'Nothing Left to Want',
      blurb:
        'Run the bench with every page in the game held or bound. It pays in experience now, and this is the receipt.',
      era: 'late',
      size: 'large',
      target: 1,
      reward: purse('late', 'large'),
    },
    'bench_experience',
  ),
  ...chain('blueprints', 'blueprints_unlocked', [
    {
      id: 'blueprints_1',
      name: 'Something New',
      blurb: 'Complete one blueprint and put it into the roster.',
      era: 'early',
      size: 'medium',
      target: 1,
      reward: kit('early', 'medium'),
    },
    {
      id: 'blueprints_2',
      name: 'Five Blueprints',
      blurb: 'Five things nobody could field when you started.',
      era: 'mid',
      size: 'medium',
      target: 5,
      reward: kit('mid', 'medium'),
    },
    {
      id: 'blueprints_3',
      name: 'Twelve',
      blurb: 'Twelve blueprints finished. The catalogue is yours.',
      era: 'late',
      size: 'large',
      target: 12,
      reward: kit('late', 'large'),
    },
    {
      id: 'blueprints_4',
      name: 'Twenty Five Blueprints',
      blurb: 'Unlocked and buildable, whether or not you ever build them.',
      era: 'late',
      size: 'large',
      target: 25,
      reward: rise(6, 'coin'),
    },
    {
      id: 'blueprints_5',
      name: 'Most of the Book',
      blurb: 'Forty five blueprints unlocked. The gaps are the expensive ones.',
      era: 'late',
      size: 'large',
      target: 45,
      reward: rise(7, 'coin'),
    },
    {
      id: 'blueprints_6',
      name: 'Every Plan There Is',
      blurb:
        'Every one, the fence’s four included. Nothing in this city is a mystery to your bench.',
      era: 'late',
      size: 'large',
      // Read off the catalogue: this said sixty eight while sixty nine documents existed, so the
      // feat could be earned one short of its own name.
      target: BLUEPRINTS.length,
      reward: rise(8, 'coin'),
    },
  ]),
  ...chain('level', 'level', [
    {
      id: 'level_1',
      name: 'Level Five',
      blurb: 'The Bar lets you in, and the Lab can go up once the Nexus is ready for it.',
      era: 'early',
      size: 'small',
      target: 5,
      reward: lesson('early', 'small'),
    },
    {
      id: 'level_2',
      name: 'Level Ten',
      blurb: 'The factions will talk to you now, and a seat at one is yours to ask for.',
      era: 'early',
      size: 'medium',
      target: 10,
      reward: lesson('early', 'medium'),
    },
    {
      id: 'level_3',
      name: 'Level Twenty',
      blurb: 'Twenty eight thousand experience. Most of it was walking.',
      era: 'mid',
      size: 'medium',
      target: 20,
      reward: lesson('mid', 'medium'),
    },
    {
      id: 'level_4',
      name: 'Level Thirty',
      blurb: 'Seventy five thousand experience. The city treats you differently.',
      era: 'mid',
      size: 'large',
      target: 30,
      reward: lesson('mid', 'large'),
    },
    {
      id: 'level_5',
      name: 'Level Fifty',
      blurb: 'A quarter of a million experience. There is not much left that is new.',
      era: 'mid',
      size: 'large',
      target: 50,
      reward: lesson('mid', 'large'),
    },
    {
      id: 'level_6',
      name: 'Level Seventy',
      blurb: 'Whatever the city was when you arrived, it is not that now.',
      era: 'late',
      size: 'large',
      target: 70,
      reward: rise(6, 'schooling'),
    },
    {
      id: 'level_7',
      name: 'Level One Hundred',
      blurb: 'There is nobody above you on any list that matters.',
      era: 'late',
      size: 'large',
      target: 100,
      reward: rise(7, 'schooling'),
    },
  ]),
];

// --- people ---

const PEOPLE: FeatSpec[] = [
  ...chain('seats', 'faction_seats', [
    {
      id: 'seats_1',
      name: 'A Table of Three',
      blurb: 'Sit at a faction with three people at it.',
      era: 'early',
      size: 'medium',
      target: 3,
      reward: purse('early', 'medium'),
    },
    {
      id: 'seats_2',
      name: 'Five Seats Filled',
      blurb: 'A full table. There is no sixth chair.',
      era: 'mid',
      size: 'medium',
      target: 5,
      reward: purse('mid', 'medium'),
    },
  ]),
  /*
   * Only fights feed a faction's infamy (`creditFaction` in `battle/resolve.ts`). The ladder reads
   * the member's **own** share, the "Earned here" on the member window (maintainer ruling P3-D,
   * 2026-10-02): it read the table's lifetime total, so a recruit joining a table with 300,000
   * banked collected nine rungs at once, left, and the next recruit did the same. One crew that
   * fights every day banks about 300 a day (the audit's figure, see the infamy ladder), so the top
   * rung, 43,500 with a B Field Commander's share (2026-10-04), is the three-month game of a crew
   * that fought at one table throughout.
   */
  ...chain('faction', 'faction_infamy', [
    {
      id: 'faction_1',
      name: 'Under One Badge',
      blurb: 'Earn five hundred infamy in fights at the table you sit at now.',
      era: 'mid',
      size: 'medium',
      target: 500,
      reward: purse('mid', 'medium'),
    },
    {
      id: 'faction_2',
      name: 'A Faction Worth the Name',
      blurb: 'Two and a half thousand of it won under the badge you wear.',
      era: 'late',
      size: 'medium',
      target: 2_500,
      reward: purse('late', 'medium'),
    },
    {
      id: 'faction_3',
      name: 'A Name Spoken Carefully',
      blurb: 'Five thousand won under one badge. Nobody calls a fight on your table lightly.',
      era: 'late',
      size: 'large',
      target: 5_000,
      reward: rise(4, 'bodies'),
    },
    {
      id: 'faction_4',
      name: 'The Badge Travels',
      blurb: 'Eight thousand under one badge. Wearing it gets you served first.',
      era: 'late',
      size: 'large',
      target: 8_000,
      reward: rise(6, 'bodies'),
    },
    {
      id: 'faction_5',
      name: 'A Table Nobody Sits At Twice',
      blurb: 'Eleven thousand of your own, banked at one table.',
      era: 'late',
      size: 'large',
      target: 11_000,
      reward: rise(7, 'bodies'),
    },
    {
      id: 'faction_6',
      name: 'Everybody Has Lost Somebody',
      blurb: 'Fourteen thousand under the badge. Every crew in the city has lost someone to yours.',
      era: 'late',
      size: 'large',
      target: 14_000,
      reward: rise(8, 'bodies'),
    },
    {
      id: 'faction_7',
      name: 'A Condition of the City',
      blurb: 'Seventeen and a half thousand. You are not a member, you are weather.',
      era: 'late',
      size: 'large',
      target: 17_500,
      reward: rise(9, 'bodies'),
    },
    {
      id: 'faction_8',
      name: 'What the Colours Mean',
      blurb:
        'Twenty one thousand won for the table. Nobody has to be told what they are looking at.',
      era: 'late',
      size: 'large',
      target: 21_000,
      reward: rise(10, 'bodies'),
    },
    {
      id: 'faction_9',
      name: 'The Other Government',
      blurb: 'Twenty four thousand under one badge. The Combine negotiates rather than declares.',
      era: 'late',
      size: 'large',
      target: 24_000,
      reward: rise(11, 'bodies'),
    },
    {
      id: 'faction_10',
      name: 'One Badge, One City',
      blurb:
        'Forty three and a half thousand. There is the city, and there is your table, and lately those are one sentence.',
      era: 'late',
      size: 'large',
      // Ninety days of fights with a B Field Commander's share on them (maintainer, 2026-10-04).
      target: 43_500,
      reward: rise(12, 'bodies'),
    },
  ]),
  solo(
    {
      id: 'inventory_kinds_1',
      name: 'A Full Inventory',
      blurb: 'Hold ten different sorts of thing in the inventory at once.',
      era: 'mid',
      size: 'small',
      target: 10,
      reward: kit('mid', 'small'),
    },
    'inventory_kinds',
  ),
  solo(
    {
      id: 'infamy_held_1',
      name: 'Money in the Bank',
      blurb: 'Hold five thousand infamy at once, unspent.',
      era: 'mid',
      size: 'large',
      target: 5_000,
      reward: purse('mid', 'large'),
    },
    'infamy_held',
  ),
];

/**
 * The whole catalogue, in the order the screen draws it.
 *
 * Order is load-bearing twice over. `evaluateFeats` resolves a chain in one pass and relies on a
 * step's predecessor coming first, and the screen groups by the run of entries sharing a chain, so
 * a chain split across the file would draw as two ladders. `catalog.test.ts` holds both.
 */
export const FEATS: readonly FeatSpec[] = shapeFeatRewards(
  [
    ...WORK,
    ...DISTRICT_WORK,
    ...FIGHTING,
    ...COMBINE,
    ...WEEK,
    ...CITY,
    ...FRONTIER,
    ...DISTRICT,
    ...CREW,
    ...TRADE,
    ...NAME,
    ...PEOPLE,
  ],
  // Paid in the era's mix (maintainer ruling P8-A, 2026-10-02); a reward written by hand stays.
  (reward) => BUILT_BY_HELPER.has(reward),
);

const BY_ID = new Map(FEATS.map((feat) => [feat.id, feat]));

export function findFeat(id: string): FeatSpec | undefined {
  return BY_ID.get(id);
}
