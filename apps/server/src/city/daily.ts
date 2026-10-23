import {
  BLACK_MARKET_GOODS,
  BLUEPRINTS,
  GAME_TIMEZONE,
  ITEM_CATALOG,
  ITEM_RARITIES,
  luckyRarityWeights,
  RARITY_ODDS_BY_LEVEL,
  TROPHY_PAY,
  TROPHY_PAY_SCALE,
  addItems,
  addToStash,
  blueprintStatus,
  dayInZone,
  drawWeighted,
  findLocation,
  groundStateOf,
  itemCount,
  mulberry32,
  pageRarity,
  seedFrom,
  trophyXpFor,
  type Base,
  type ItemId,
  type ItemRarity,
  type PartialResources,
  type ResourceKey,
} from '@frontline/shared';
import { standingEffectsFor } from '../crew/standing.js';
import type { Repositories } from '../db/repos/index.js';
import { creditBase } from '../district/stores.js';
import { awardPlayerXp } from '../progression/award.js';
import { notifyBase } from '../social/notify.js';
import { settleEach } from '../world/guard.js';
import { tallyComponentsDelivered, tallyPagesDelivered } from '../feats/tally.js';

/**
 * What held ground pays once a day (maintainer, 2026-10-06 and 2026-10-07).
 *
 * The Scriptorium's page, the Dispensary's stim, the Chop Shop's components and the Trophy Hall's
 * pay all land on the first world tick of each Athens day that finds the crew holding the ground,
 * the way the courier's report does (`spying/courier.ts`). Nothing is owed for a day the crew did
 * not hold the place at the tick. One claim a crew a day (`daily_grants`), taken before anything is
 * paid, so a restart or two ticks racing each other pay once; one notification a day, listing
 * what came.
 *
 * Every draw is seeded off the crew and the day, so a tick that pays after a crash pays what the
 * tick that crashed would have.
 */

export const STIM_GOOD_ID = 'adrenaline_syringes';

/** What one crew's ground paid on one day, for the notice and the ledger. */
export interface DailyGrant {
  pages: ItemId[];
  /** Which ground each page came off, by location name, in the same order. */
  pagesFrom?: string[];
  stim: boolean;
  components: ItemId[];
  /** Which ground each component came off, by location name, in the same order. */
  componentsFrom?: string[];
  /** Every trophy hall's take, added up. */
  trophyPay: PartialResources;
  /**
   * What each held trophy hall paid on its own (the Trophy Hall and the Courtroom are separate
   * sources, maintainer 2026-10-18), by location name: its take and its base XP.
   */
  trophyHalls?: { name: string; pay: PartialResources; xp: number }[];
  /** The player XP the halls paid, before the crew's XP bonus. */
  trophyXp?: number;
}

/**
 * A daily page: one of a blueprint the crew has not finished and a page it does not hold, its rarity
 * drawn at the odds of `level`'s row (the Scriptorium's level, or the row the Seized Goods Office
 * sets for its own).
 *
 * When nothing of the rarity drawn is left to give, the nearest rarity that has something is given
 * instead, the rarer side first (2026-10-09): a crew that holds every basic page is owed a page,
 * not an empty morning. Null only when the crew holds or has finished every page there is.
 */
export function drawDailyPage(base: Base, level: number, seed: string, luck = 0): ItemId | null {
  const rolled = drawRarity(level, `${seed}:rarity`, luck);
  const open = BLUEPRINTS.filter((spec) => blueprintStatus(base.inventory, spec) !== 'unlocked')
    .flatMap((spec) => spec.pages.map((page) => ({ spec, page })))
    // Not one it already has (bug pass, 2026-10-07): a second copy of a page fills no square, so
    // a wall of a crew eight-ninths of the way through a document paid it nothing on most days.
    // The caller threads its own growing inventory through, so two pages on one morning cannot
    // be the same sheet either.
    .filter(({ page }) => itemCount(base.inventory, page.id) === 0);
  const at = ITEM_RARITIES.indexOf(rolled);
  const nearest = [...ITEM_RARITIES]
    .map((rarity, index) => ({ rarity, distance: Math.abs(index - at), rarer: index > at }))
    .sort((a, b) => a.distance - b.distance || Number(b.rarer) - Number(a.rarer));
  for (const { rarity } of nearest) {
    const pool = open
      .filter(({ spec, page }) => pageRarity(spec, page) === rarity)
      .map(({ page }) => ({ id: page.id, weight: 1 }));
    if (pool.length > 0) return drawWeighted(pool, `${seed}:page`);
  }
  return null;
}

/**
 * A daily component: any component in the catalogue of the rarity the level rolled (the Chop
 * Shop), or of the rarity the ground fixes for its level (the Wagon Breakers, 2026-10-09). Luck
 * (the Joker, 2026-10-15) can lift a fixed rarity a step, as it lifts a rolled one.
 */
export function drawDailyComponent(
  level: number,
  seed: string,
  fixed?: ItemRarity,
  luck = 0,
): ItemId | null {
  const rarity =
    fixed === undefined
      ? drawRarity(level, `${seed}:rarity`, luck)
      : luck > 0
        ? drawFromWeights(
            luckyRarityWeights(
              Object.fromEntries(
                ITEM_RARITIES.map((one) => [one, one === fixed ? 100 : 0]),
              ) as Record<ItemRarity, number>,
              luck,
            ),
            `${seed}:rarity`,
          )
        : fixed;
  const pool = Object.values(ITEM_CATALOG)
    .filter((spec) => spec.kind === 'component' && spec.rarity === rarity)
    .map((spec) => ({ id: spec.id, weight: 1 }));
  return drawWeighted(pool, `${seed}:component`);
}

/**
 * One rarity off the level's row of `RARITY_ODDS_BY_LEVEL`, with the odds the row prints, moved
 * toward the rarer end by the Joker's luck (`items/luck.ts`, 2026-10-15).
 */
export function drawRarity(level: number, seed: string, luck = 0): ItemRarity {
  const row = RARITY_ODDS_BY_LEVEL[Math.min(RARITY_ODDS_BY_LEVEL.length, Math.max(1, level)) - 1]!;
  const weights = Object.fromEntries(
    ITEM_RARITIES.map((rarity, at) => [rarity, row[at] ?? 0]),
  ) as Record<ItemRarity, number>;
  return drawFromWeights(luckyRarityWeights(weights, luck), seed);
}

function drawFromWeights(weights: Readonly<Record<ItemRarity, number>>, seed: string): ItemRarity {
  const pool = ITEM_RARITIES.map((rarity) => ({ id: rarity, weight: weights[rarity] })).filter(
    (entry) => entry.weight > 0,
  );
  return drawWeighted(pool, seed) ?? 'basic';
}

/**
 * The Trophy Hall's day: 10 HQ metal and 100 of every other resource for each unit type killed
 * while the crew has held the hall, times the hall's level scale.
 */
export function trophyPayFor(kinds: number, level: number): PartialResources {
  if (kinds <= 0) return {};
  const scale = TROPHY_PAY_SCALE[Math.min(TROPHY_PAY_SCALE.length, Math.max(1, level)) - 1]!;
  const line = (each: number): number => Math.round(each * kinds * scale);
  return {
    caps: line(TROPHY_PAY.each),
    scrap: line(TROPHY_PAY.each),
    planks: line(TROPHY_PAY.each),
    oil: line(TROPHY_PAY.each),
    supplies: line(TROPHY_PAY.each),
    highQualityMetal: line(TROPHY_PAY.highQualityMetal),
  };
}

/**
 * After a fight: the kills a crew made, per unit id, onto the `trophies` of every Trophy Hall it
 * holds (maintainer, 2026-10-06). Only kills made while the hall is held count, and `putControl`
 * clears the tally when the hall changes hands, so a hall taken back starts from nothing.
 */
export function recordTrophyKills(
  repos: Repositories,
  baseId: string,
  killed: Readonly<Record<string, number>>,
  now: Date,
): void {
  const kills = Object.entries(killed).filter(([, count]) => count > 0);
  if (kills.length === 0) return;
  for (const control of repos.city.controls().values()) {
    if (control.holder.kind !== 'crew' || control.holder.baseId !== baseId) continue;
    if (!isTrophyHall(control.locationId)) continue;
    const ground = groundStateOf(control);
    const trophies = { ...ground.trophies };
    for (const [unitId, count] of kills) trophies[unitId] = (trophies[unitId] ?? 0) + count;
    repos.city.put({
      ...control,
      trophies,
      trophiesSince: ground.trophiesSince ?? now.toISOString(),
    });
  }
}

/** Whether this location is a Trophy Hall: it keeps the kills (`trophies`). */
function isTrophyHall(locationId: string): boolean {
  return findLocation(locationId)?.bonuses.some((bonus) => bonus.kind === 'trophies') ?? false;
}

/**
 * What each trophy hall this crew holds pays today: its own wall's unit types at its own level, in
 * resources and in XP (`TROPHY_XP_PER_TYPE`, 250 to 1500 a type, 2026-10-19). Each hall is its own
 * source (maintainer, 2026-10-18), so the Trophy Hall and the Courtroom held together pay twice,
 * each off its own wall. A hall with nothing on its wall pays nothing.
 */
function trophyHallsPaying(
  repos: Repositories,
  baseId: string,
): { name: string; pay: PartialResources; xp: number }[] {
  const halls: { name: string; pay: PartialResources; xp: number }[] = [];
  for (const control of repos.city.controls().values()) {
    if (control.holder.kind !== 'crew' || control.holder.baseId !== baseId) continue;
    if (!isTrophyHall(control.locationId)) continue;
    const kinds = Object.values(groundStateOf(control).trophies).filter((kills) => kills > 0);
    if (kinds.length === 0) continue;
    halls.push({
      name: findLocation(control.locationId)?.name ?? 'Trophy Hall',
      pay: trophyPayFor(kinds.length, control.level),
      xp: trophyXpFor(kinds.length, control.level),
    });
  }
  return halls;
}

function addPay(into: PartialResources, more: PartialResources): PartialResources {
  const sum: PartialResources = { ...into };
  for (const [key, amount] of Object.entries(more) as [ResourceKey, number][]) {
    sum[key] = (sum[key] ?? 0) + amount;
  }
  return sum;
}

/** Pays one crew's ground for `day`. Null when nothing it holds pays daily. */
export function grantDaily(
  repos: Repositories,
  base: Base,
  day: string,
  now: Date,
): DailyGrant | null {
  const effects = standingEffectsFor(repos, base, now);
  const halls = trophyHallsPaying(repos, base.id);
  const owed =
    effects.dailyPages.length > 0 ||
    effects.dailyStimPercent > 0 ||
    effects.dailyComponents.length > 0 ||
    halls.length > 0;
  if (!owed) return null;

  const seed = `daily:${base.id}:${day}`;
  const grant: DailyGrant = { pages: [], stim: false, components: [], trophyPay: {} };
  let inventory = base.inventory;

  const pagesFrom: string[] = [];
  effects.dailyPages.forEach(({ level, locationId }, at) => {
    const page = drawDailyPage(
      { ...base, inventory },
      level,
      `${seed}:page:${at}`,
      effects.dropLuck,
    );
    if (page === null) return;
    inventory = addItems(inventory, { [page]: 1 });
    grant.pages.push(page);
    pagesFrom.push((locationId && findLocation(locationId)?.name) || 'the Scriptorium');
  });
  if (pagesFrom.length > 0) grant.pagesFrom = pagesFrom;
  const from: string[] = [];
  effects.dailyComponents.forEach(({ count, level, rarity, locationId }, at) => {
    const name = (locationId && findLocation(locationId)?.name) || 'your ground';
    for (let n = 0; n < count; n += 1) {
      const component = drawDailyComponent(
        level,
        `${seed}:component:${at}:${n}`,
        rarity,
        effects.dropLuck,
      );
      if (component === null) continue;
      inventory = addItems(inventory, { [component]: 1 });
      grant.components.push(component);
      from.push(name);
    }
  });
  if (from.length > 0) grant.componentsFrom = from;
  if (effects.dailyStimPercent > 0) {
    const roll = mulberry32(seedFrom(`${seed}:stim`))() * 100;
    grant.stim = roll < effects.dailyStimPercent;
  }
  grant.trophyPay = halls.reduce<PartialResources>((sum, hall) => addPay(sum, hall.pay), {});
  if (halls.length > 0) {
    grant.trophyHalls = halls;
    grant.trophyXp = halls.reduce((sum, hall) => sum + hall.xp, 0);
  }

  // Through the ordinary crediting path, so the stores' ceilings apply and the overflow is lost
  // the way any other credit's is.
  const credited = creditBase(repos, base, grant.trophyPay, now);
  repos.bases.updateHoldings(base.id, credited.resources, inventory);
  if (grant.stim) {
    repos.blackMarket.writeStash(
      base.id,
      addToStash(repos.blackMarket.stashFor(base.id), STIM_GOOD_ID),
    );
  }
  // After the holdings are written, so the award reads and writes the progression alone.
  if (grant.trophyXp !== undefined)
    awardPlayerXp(repos, base, 'trophyHall', 0, grant.trophyXp, now);
  tallyComponentsDelivered(repos, base.id, grant.components.length);
  tallyPagesDelivered(repos, base.id, grant.pages.length);
  repos.history.record({
    actorId: null,
    baseId: base.id,
    kind: 'daily.grant',
    payload: { day, ...grant },
    at: now.toISOString(),
  });
  notifyBase(repos, base.id, {
    kind: 'daily_grant',
    title: 'Your ground paid its daily take',
    body: dailyGrantSummary(grant),
    link: '/game/city',
    subjectId: `${base.id}:${day}`,
    at: now,
  });
  return grant;
}

/** One line naming what came, for the notice. */
export function dailyGrantSummary(grant: DailyGrant): string {
  const lines: string[] = [];
  if (grant.pages.length > 0) {
    const bySource = new Map<string, string[]>();
    grant.pages.forEach((id, at) => {
      const source = grant.pagesFrom?.[at] ?? 'the Scriptorium';
      bySource.set(source, [...(bySource.get(source) ?? []), ITEM_CATALOG[id]?.name ?? id]);
    });
    for (const [source, names] of bySource) lines.push(`${names.join(', ')} from ${source}`);
  }
  if (grant.stim) {
    lines.push(`one ${BLACK_MARKET_GOODS[STIM_GOOD_ID]?.name ?? 'stim'} from the Dispensary`);
  }
  if (grant.components.length > 0) {
    // Grouped by the ground that paid them, in the order they came.
    const bySource = new Map<string, string[]>();
    grant.components.forEach((id, at) => {
      const source = grant.componentsFrom?.[at] ?? 'the Chop Shop';
      bySource.set(source, [...(bySource.get(source) ?? []), ITEM_CATALOG[id]?.name ?? id]);
    });
    for (const [source, names] of bySource) lines.push(`${names.join(', ')} from ${source}`);
  }
  const halls = grant.trophyHalls ?? [{ name: 'Trophy Hall', pay: grant.trophyPay, xp: 0 }];
  for (const hall of halls) {
    const pay = Object.entries(hall.pay).filter(([, amount]) => (amount ?? 0) > 0);
    const words = pay.map(([key, amount]) => `${amount} ${RESOURCE_WORDS[key as ResourceKey]}`);
    if (hall.xp > 0) words.push(`${hall.xp} XP`);
    if (words.length > 0) lines.push(`${words.join(', ')} from ${hall.name}`);
  }
  return lines.length > 0 ? `${lines.join('; ')}.` : 'Nothing came in today.';
}

const RESOURCE_WORDS: Readonly<Record<ResourceKey, string>> = {
  caps: 'caps',
  scrap: 'scrap',
  planks: 'planks',
  oil: 'oil',
  supplies: 'supplies',
  highQualityMetal: 'HQ metal',
};

/**
 * Pays every crew whose ground owes it something for today, once. Returns how many were paid.
 *
 * The claim is taken before the pay for every crew that has not got today's row, whether or not
 * anything turns out to be owed: a crew with nothing paying daily costs one row a day and never a
 * second walk of its holdings on the same day.
 */
export function settleDaily(repos: Repositories, now: Date): number {
  const day = dayInZone(now, GAME_TIMEZONE);
  const due = repos.bases
    .listSummaries()
    .map((crew) => crew.id)
    .filter((baseId) => !repos.dailyGrants.claimed(baseId, day));
  let paid = 0;
  settleEach(
    repos,
    'daily grants',
    due,
    (baseId) => baseId,
    (baseId) => {
      const base = repos.bases.findById(baseId);
      if (!base || !repos.dailyGrants.claim(baseId, day, now.toISOString())) return;
      if (grantDaily(repos, base, day, now) !== null) paid += 1;
    },
  );
  return paid;
}
