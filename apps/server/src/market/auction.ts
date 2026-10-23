import {
  ITEM_CATALOG,
  addItems,
  dealValue,
  discountedCaps,
  lotSeed,
  marketDay,
  nextLotBid,
  rankLotBids,
  vendorSessionsFor,
  canOpenLot,
  cityOfVendorLine,
  findVendorLine,
  vendorVisitAt,
  visitClosesAt,
  type Base,
  type ItemCost,
  type ItemId,
  type LotAuction,
  type LotOutcome,
  type VendorAuction,
  type VendorAuctionResult,
  type VendorBidView,
  type VendorLine,
  type VendorVisit,
} from '@frontline/shared';
import { missedLotTitle, outcomeAgainst, previousDay } from '../bar/auction.js';
import { tallyMarketDeal, tallyPagesIn, tallyRunnerBuyNow } from '../feats/tally.js';
import { standingEffectsFor } from '../crew/standing.js';
import type { Repositories } from '../db/repos/index.js';
import { adminCaps, adminWaives } from '../admin/mode.js';
import type { VendorBid, VendorLotResult } from '../db/repos/vendor-auctions.js';
import { notify } from '../social/notify.js';
import { tellPagesFound } from '../social/pages.js';
import { settleEach } from '../world/guard.js';
import { shownNameOf } from '../social/names.js';

/**
 * The Runner's lots (market extension, maintainer 2026-09-08), server side.
 *
 * The rules, the visit and the ranking live in `@frontline/shared`'s `market/auction.ts`, which
 * both ends of the wire read. What is here is the three things a server has to own: **taking a
 * bid**, **closing a visit** (ranking the bids and handing the unit to the leader), and
 * **projecting a lot** for one reader. It is the Bar's auction with the sealed phase taken out and
 * caps in place of a payroll book.
 *
 * ## The close is not a scheduled job
 *
 * `settleVendorAuctions` looks for lots with bids and no result row whose visit is over, so the
 * close happens on whichever comes first: the world clock's next tick, or the next read of the
 * market. Both call the same function on the same stored rows and reach the same answer, which is
 * what makes it safe to have two doors into it. The tie-break is a hash of the lot and the crew
 * rather than a draw from a stream, so it does not matter which door ran it or how many times.
 *
 * ## One reserve, and it is nobody's in particular
 *
 * A lot opens at the line's price with no crew discount on it. Two crews bidding against each
 * other have to be bidding against the same floor, or the same offer is legal for one of them and
 * under the reserve for the other. The winner's own ground (§A4's `marketDiscountPercent`) comes
 * off what they **pay**, exactly as a crew's negotiators come off a wage at the Bar, so it is
 * invisible to everybody they were bidding against: the price on the result row and in everybody's
 * bell is the number the lot closed at.
 *
 * ## A bid is paid for when it is placed
 *
 * Held bids (maintainer, 2026-10-06): the caps a bid would cost come off the stockpile the moment it
 * is placed, and the figure taken is kept on the row (`VendorBid.held`). Raising your own bid hands
 * the old hold back and takes the new one. At the close the winner's hold is the price and every
 * other bidder gets theirs back, so the close never has to ask whether somebody can still pay. The
 * Bar's tables hold payroll the same way (`wagesHeldByBids`): one table counts once, at the crew's
 * latest bid there.
 */

/** How many bids one lot shows. The wire caps it and so does the projection that fills it. */
export const MAX_LOT_BIDS_SHOWN = 20;

/** What one crew would actually be charged for a bid of theirs. */
function chargeFor(repos: Repositories, base: Base, amount: number, now: Date): number {
  return discountedCaps(amount, standingEffectsFor(repos, base, now).marketDiscountPercent);
}

/**
 * A bid, as the projection needs to read one.
 *
 * Structural rather than the barrow's row type, because the fence's shelf is an auction too and its
 * rows come out of a different table. Everything below works off these three fields and nothing
 * else, which is what lets one projection serve both counters.
 */
export interface OpenBid {
  userId: string;
  amount: number;
  at: string;
}

/** What this crew's own bid on a lot is holding, which a raise hands back before it takes. */
export function heldBy(bids: readonly { userId: string; held: number }[], userId: string): number {
  return bids.find((bid) => bid.userId === userId)?.held ?? 0;
}

/** The highest bid on a lot, or `undefined` on one nobody has opened. */
function leaderOf<T extends OpenBid>(bids: readonly T[]): T | undefined {
  return bids.reduce<T | undefined>(
    (best, bid) => (best === undefined || bid.amount > best.amount ? bid : best),
    undefined,
  );
}

/** How many of a line are left on the barrow today, across the whole city. */
function leftOnTheLine(repos: Repositories, day: string, line: VendorLine): number {
  return Math.max(0, line.stock - repos.market.vendorSold(day, line.id));
}

// --- taking a bid ---

export const VENDOR_BID_REFUSALS = [
  'vendor_closed',
  'unknown_line',
  'sold_out',
  'outbid_yourself',
  'too_low',
  'cannot_afford',
  /** §H7a on the barrow: `MAX_OPEN_LOTS` lots at once, counted over the visit. */
  'too_many_lots',
] as const;
export type VendorBidRefusal = (typeof VENDOR_BID_REFUSALS)[number];

/** The figures a refusal may need to name. Only `too_low` reads them. */
export interface RefusalFigures {
  /** The least this crew could have bid. */
  minimum: number;
  /** What the leader is at, or null on an untouched lot. */
  leading: number | null;
}

export type VendorBidResult =
  ({ kind: 'refused'; reason: VendorBidRefusal } & RefusalFigures) | { kind: 'placed' };

export interface VendorBidRequest {
  base: Base;
  userId: string;
  lineId: string;
  /** Caps. Rounded on the way in: the wire is an integer and so is the till. */
  amount: number;
  now: Date;
  /** Admin mode: the bid is not held to the crew's caps, and takes none of them. */
  admin?: boolean;
}

/**
 * A public bid on a lot, while he is in.
 *
 * The caps leave the stockpile here, not at the close: see "A bid is paid for when it is placed"
 * above. `base` has to be settled to `now`, which the route does, or production banked since the
 * last read would be missing from the stockpile this writes back.
 *
 * The order of the refusals is the order a player wants to hear them in, and `outbid_yourself` is
 * in it for the same reason it is at the Bar: raising your own leading bid is legal in most auction
 * software and costs the bidder caps for nothing, because there is nobody to outbid.
 *
 * `cannot_afford` is measured against what the bid would actually take, which is the bid after
 * this crew's ground, and against the caps the crew would have once its own earlier bid on this lot
 * came back.
 */
export function placeVendorBid(repos: Repositories, request: VendorBidRequest): VendorBidResult {
  const { base, userId, lineId, now } = request;
  const amount = Math.round(request.amount);
  const bare = (reason: VendorBidRefusal): VendorBidResult => ({
    kind: 'refused',
    reason,
    minimum: 0,
    leading: null,
  });

  const visit = vendorVisitAt(now);
  if (visit === null) return bare('vendor_closed');
  const line = findVendorLine(visit.day, lineId);
  if (!line) return bare('unknown_line');

  const bids = repos.vendorAuctions.bidsFor(visit.day, visit.session, lineId);
  const leader = leaderOf(bids);
  const leading = leader?.amount ?? null;
  const minimum = nextLotBid(line.price, leading);
  const refuse = (reason: VendorBidRefusal): VendorBidResult => ({
    kind: 'refused',
    reason,
    minimum,
    leading,
  });

  if (leftOnTheLine(repos, visit.day, line) === 0) return refuse('sold_out');
  // Taken off the auction by a buy-now this visit (the Tideline Market): nothing left to bid on.
  if (closedThisVisit(repos, visit, lineId)) return refuse('sold_out');
  if (leader?.userId === userId) return refuse('outbid_yourself');
  /*
   * §H7a's rule, on the barrow (maintainer, 2026-09-17).
   *
   * Two lots at once, counted over this visit. Checked against the ids rather than a count so that
   * raising on a lot this crew is already in is never refused: see `canOpenLot`. Before the price
   * checks, because "you are at every table you can hold" is true whatever they typed, and a crew
   * told to bid higher on a lot they cannot open at all has been sent to do something pointless.
   */
  /*
   * Counted **in this city**, which is the room the crew is standing in.
   *
   * `vendor_bids` is keyed `(day, session, line_id, user_id)` with no city column and does not need
   * one: a line id carries the barrow it was drawn for, so the split is a filter. Without it two
   * lots in Ashfall left a crew unable to bid on anything in Terminus, which is one budget shared
   * across cities rather than a decision about one barrow.
   */
  const room = cityOfVendorLine(lineId);
  const open = repos.vendorAuctions
    .bidsBy(userId, visit.day, visit.session)
    .map((bid) => bid.lineId)
    .filter((id) => cityOfVendorLine(id) === room);
  if (!canOpenLot(open, lineId)) return refuse('too_many_lots');
  if (amount < minimum) return refuse('too_low');
  const admin = request.admin ?? false;
  const back = heldBy(bids, userId);
  const charge = chargeFor(repos, base, amount, now);
  if (base.resources.caps + back < charge && !adminWaives('cannot_afford', admin)) {
    return refuse('cannot_afford');
  }

  const held = adminCaps(charge, admin);
  repos.bases.updateResources(base.id, {
    ...base.resources,
    caps: base.resources.caps + back - held,
  });
  repos.vendorAuctions.placeBid({
    day: visit.day,
    session: visit.session,
    lineId,
    userId,
    baseId: base.id,
    amount,
    held,
    at: now.toISOString(),
  });
  return { kind: 'placed' };
}

/** Whether this visit's lot on a line already has its result: a buy-now took it. */
export function closedThisVisit(repos: Repositories, visit: VendorVisit, lineId: string): boolean {
  return repos.vendorAuctions
    .results(visit.day, visit.session)
    .some((result) => result.lineId === lineId);
}

// --- the Tideline Market's buy-now ---

export const RUNNER_BUY_NOW_REFUSALS = [
  'vendor_closed',
  'unknown_line',
  /** The crew holds no Tideline Market. */
  'no_buy_now',
  /** Today's buy is spent. */
  'buy_now_used',
  'sold_out',
  'cannot_afford',
] as const;
export type RunnerBuyNowRefusal = (typeof RUNNER_BUY_NOW_REFUSALS)[number];

export type RunnerBuyNowResult =
  { kind: 'refused'; reason: RunnerBuyNowRefusal } | { kind: 'bought'; price: number };

/** What a buy-now on `line` would charge this crew: the opening price, less its market ground. */
export function buyNowCharge(repos: Repositories, base: Base, line: VendorLine, now: Date): number {
  return chargeFor(repos, base, line.price, now);
}

/** How many buy-nows this account has left on the Runner's day: the held markets, less the used. */
export function buyNowsLeft(
  repos: Repositories,
  base: Base,
  userId: string,
  day: string,
  now: Date,
): number {
  const allowed = standingEffectsFor(repos, base, now).runnerBuyNows;
  return Math.max(0, allowed - repos.vendorAuctions.buyNowsBy(userId, day));
}

/**
 * The Tideline Market's buy-now (Ashfall rework, maintainer 2026-10-17).
 *
 * Once a game day, the holder takes one of the Runner's lots at its opening price, there and
 * then, whatever anybody else has bid and without waiting for him to pack up. The lot leaves the
 * auction: its result row is written here, flagged (0158), so the close never settles it, and
 * every hold on it goes back to its bidder the way a lost bid's does at the close. The price is
 * the line's own reserve with the buyer's market ground off it, which is how a won bid is charged.
 *
 * `base` has to be settled to `now`, as for a bid, or production banked since the last read would
 * be missing from the stockpile this writes back.
 */
export function buyRunnerLotNow(
  repos: Repositories,
  request: { base: Base; userId: string; lineId: string; now: Date; admin?: boolean },
): RunnerBuyNowResult {
  const { base, userId, lineId, now } = request;
  const refuse = (reason: RunnerBuyNowRefusal): RunnerBuyNowResult => ({ kind: 'refused', reason });
  const visit = vendorVisitAt(now);
  if (visit === null) return refuse('vendor_closed');
  const line = findVendorLine(visit.day, lineId);
  if (!line) return refuse('unknown_line');
  if (standingEffectsFor(repos, base, now).runnerBuyNows <= 0) return refuse('no_buy_now');
  if (buyNowsLeft(repos, base, userId, visit.day, now) <= 0) return refuse('buy_now_used');
  if (leftOnTheLine(repos, visit.day, line) === 0) return refuse('sold_out');
  if (closedThisVisit(repos, visit, lineId)) return refuse('sold_out');

  const bids = repos.vendorAuctions.bidsFor(visit.day, visit.session, lineId);
  const back = heldBy(bids, userId);
  const charge = buyNowCharge(repos, base, line, now);
  const admin = request.admin ?? false;
  if (base.resources.caps + back < charge && !adminWaives('cannot_afford', admin)) {
    return refuse('cannot_afford');
  }

  // Every hold on the lot back, the buyer's own included, then the buyer pays the price.
  returnHeldCaps(repos, bids, null);
  const buyer = repos.bases.findById(base.id) ?? base;
  const won: ItemCost = { [line.item as ItemId]: 1 };
  const inventory = addItems(buyer.inventory, won);
  const paid = adminCaps(charge, admin);
  repos.bases.updateHoldings(
    buyer.id,
    { ...buyer.resources, caps: buyer.resources.caps - paid },
    inventory,
  );
  repos.market.recordVendorSale(visit.day, line.id, 1, now.toISOString());
  repos.vendorAuctions.recordBuyNow({
    day: visit.day,
    session: visit.session,
    lineId,
    item: line.item,
    winnerUserId: userId,
    price: line.price,
    settledAt: now.toISOString(),
  });
  tallyMarketDeal(repos, base.id, {
    side: 'buy',
    counterparty: 'runner',
    worth: dealValue({ resources: { caps: paid }, items: {} }, { resources: {}, items: won }),
    now,
  });
  tallyPagesIn(repos, base.id, won);
  tallyRunnerBuyNow(repos, base.id);
  tellPagesFound(repos, {
    userId,
    before: buyer.inventory,
    after: inventory,
    source: { kind: 'runner' },
    at: now,
  });
  tellBuyNow(repos, { item: line.item, lineId, bids, buyerUserId: userId, paid, at: now });
  return { kind: 'bought', price: paid };
}

/** The buyer's bell, and every other bidder's: the lot went before the close, their caps are back. */
function tellBuyNow(
  repos: Repositories,
  lot: {
    item: string;
    lineId: string;
    bids: readonly VendorBid[];
    buyerUserId: string;
    paid: number;
    at: Date;
  },
): void {
  const { item, lineId, bids, buyerUserId, paid, at } = lot;
  const name = itemName(item);
  notify(repos, {
    userId: buyerUserId,
    kind: 'market_won',
    title: `You bought ${name} off the Runner for ${paid.toLocaleString('en')} caps`,
    link: '/game/market',
    subjectId: lineId,
    at,
  });
  const buyer = shownNameOf(repos, buyerUserId, 'another crew');
  for (const bid of bids) {
    if (bid.userId === buyerUserId) continue;
    notify(repos, {
      userId: bid.userId,
      kind: 'market_outbid',
      title: `${buyer} bought ${name} off the Runner before he packed up. Your ${bid.held.toLocaleString('en')} caps are back`,
      link: '/game/market',
      subjectId: lineId,
      at,
    });
  }
}

// --- what one reader sees ---

export interface VendorAuctionView {
  /** The account reading. Its own bid is the only one marked. */
  reader: string;
  visit: VendorVisit;
  line: VendorLine;
  bids: readonly VendorBid[];
  usernames: ReadonlyMap<string, string>;
}

function bidView(
  bid: OpenBid,
  reader: string,
  usernames: ReadonlyMap<string, string>,
): VendorBidView {
  return {
    username: usernames.get(bid.userId) ?? 'Somebody',
    amount: bid.amount,
    at: bid.at,
    yours: bid.userId === reader,
  };
}

/**
 * Who has bid, by name.
 *
 * One lookup per distinct account on the barrow, which is at most a handful: everybody in the city
 * can bid, but only the crews at these six lots are on this payload.
 */
export function bidderNames(
  repos: Repositories,
  bids: readonly { userId: string }[],
): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const bid of bids) {
    if (names.has(bid.userId)) continue;
    names.set(bid.userId, shownNameOf(repos, bid.userId, 'Somebody'));
  }
  return names;
}

/**
 * One lot on the wire: who is in front, what the next number is, and the table.
 *
 * Every bid on it is public, which is the whole point of an open auction. Written against
 * {@link OpenBid} and a reserve rather than against a barrow line, because the fence's shelf runs
 * the same auction in infamy and a second copy of this would be a second chance for the two screens
 * to disagree about what "leading" means. See `blackmarket/shelf.ts`.
 */
export function projectLotAuction({
  reader,
  bids,
  reserve,
  closesAt,
  usernames,
}: {
  /** The account reading. Its own bid is the only one marked. */
  reader: string;
  bids: readonly OpenBid[];
  /** Where the lot opens, with nobody's standing on it. */
  reserve: number;
  closesAt: Date;
  usernames: ReadonlyMap<string, string>;
}): LotAuction {
  const leader = leaderOf(bids);
  const mine = bids.find((bid) => bid.userId === reader);
  const newestFirst = [...bids].sort((a, b) => b.at.localeCompare(a.at));

  return {
    closesAt: closesAt.toISOString(),
    reserve,
    leading: leader ? bidView(leader, reader, usernames) : null,
    nextBid: nextLotBid(reserve, leader?.amount ?? null),
    bids: newestFirst.slice(0, MAX_LOT_BIDS_SHOWN).map((bid) => bidView(bid, reader, usernames)),
    bidders: bids.length,
    yourBid: mine?.amount ?? null,
  };
}

/** One line on the barrow, as this reader sees it. */
export function projectVendorAuction({
  reader,
  visit,
  line,
  bids,
  usernames,
}: VendorAuctionView): VendorAuction {
  return {
    lineId: line.id,
    session: visit.session,
    ...projectLotAuction({
      reader,
      bids,
      reserve: line.price,
      closesAt: visit.closesAt,
      usernames,
    }),
  };
}

// --- the close ---

/** What a lot went for, and who took it. The price is the bid, not what their ground cut it to. */
interface LotWinner {
  userId: string;
  price: number;
}

/** Who took a lot, and the ranking the close walked to find them, which the bells read. */
interface LotAward {
  winner: LotWinner | null;
  ranked: readonly { userId: string }[];
}

/**
 * Closes every lot whose visit is over.
 *
 * One transaction per lot, and the result row is written inside it. Those two facts are the whole
 * of the safety argument: a crash between handing over the goods and recording the close would
 * otherwise leave the lot due again, and the second pass would hand a second unit off a line the
 * catalogue rations to one.
 */
export function settleVendorAuctions(repos: Repositories, now: Date): number {
  // Counted, so the world settle can tell every open tab the barrow changed. See `world/settle.ts`.
  return settleEach(
    repos,
    'runner lots',
    repos.vendorAuctions.unsettled(now),
    (lot) => `${lot.day}:${lot.session}:${lot.lineId}`,
    (lot) => closeLot(repos, lot, now),
  );
}

function closeLot(
  repos: Repositories,
  lot: { day: string; session: number; lineId: string },
  now: Date,
): void {
  const { day, session, lineId } = lot;
  const closedAt = visitClosedAt(day, session, now);
  const line = findVendorLine(day, lineId);
  const bids = repos.vendorAuctions.bidsFor(day, session, lineId);
  // A line id that names nothing on that day's barrow cannot be sold to anybody, and leaving it due
  // would settle it again on every read for ever. It goes down as a lot nobody took.
  const { winner, ranked } = line
    ? award(repos, { day, session, line, bids, now, closedAt })
    : { winner: null, ranked: [] };
  returnHeldCaps(repos, bids, winner?.userId ?? null);

  repos.vendorAuctions.recordResult({
    day,
    session,
    lineId,
    item: line?.item ?? lineId,
    winnerUserId: winner?.userId ?? null,
    price: winner?.price ?? null,
    settledAt: now.toISOString(),
  });
  tellTheBarrow(repos, { item: line?.item ?? null, lineId, bids, ranked, winner, closedAt });
}

/**
 * When the visit a lot stood in closed, which is what its bells are dated.
 *
 * `now` for a session its day no longer has, which `visitClosesAt` throws on and the repo's
 * `hasClosed` already treats as over.
 */
function visitClosedAt(day: string, session: number, now: Date): Date {
  try {
    return visitClosesAt(day, session);
  } catch {
    return now;
  }
}

/**
 * Every hold on a lot back to its bidder, except the winner's, which is the price.
 *
 * Caps have no store ceiling (`STORAGE_SHARES`), so the hold goes straight back onto the stored row
 * as the Stackhouse's payouts do. Read fresh per bidder: the winner's hand-over and an earlier
 * refund in the same close have both written stockpiles since the bids were read.
 */
function returnHeldCaps(
  repos: Repositories,
  bids: readonly VendorBid[],
  winnerUserId: string | null,
): void {
  for (const bid of bids) {
    if (bid.userId === winnerUserId || bid.held <= 0) continue;
    const base = repos.bases.findById(bid.baseId);
    if (!base) continue;
    repos.bases.updateResources(base.id, {
      ...base.resources,
      caps: base.resources.caps + bid.held,
    });
  }
}

/**
 * Walks the ranking and hands the unit to the first crew still standing.
 *
 * Every bid paid for itself when it was placed, so the leader takes it: the only crew passed over is
 * one whose district is gone. The stock counter moves by one, which is what makes a two-stock line a
 * lot again on his next visit.
 */
function award(
  repos: Repositories,
  lot: {
    day: string;
    session: number;
    line: VendorLine;
    bids: readonly VendorBid[];
    now: Date;
    closedAt: Date;
  },
): LotAward {
  const { day, session, line, bids, now, closedAt } = lot;
  // Nothing left on the line is not the same as nobody bidding: a lot can be closed after the city
  // cleared the line out on an earlier visit, and there is no unit to hand over.
  if (leftOnTheLine(repos, day, line) === 0) return { winner: null, ranked: [] };

  const ranked = rankLotBids(bids, line.price, lotSeed(day, session, line.id));
  for (const entry of ranked) {
    const bid = bids.find((row) => row.userId === entry.userId);
    const base = bid ? repos.bases.findById(bid.baseId) : undefined;
    if (!bid || !base) continue;
    // What the bid took when it was placed, which is what the lot cost this crew.
    const charge = bid.held;

    const won: ItemCost = { [line.item as ItemId]: 1 };
    const held = addItems(base.inventory, won);
    repos.bases.updateHoldings(base.id, base.resources, held);
    repos.market.recordVendorSale(day, line.id, 1, now.toISOString());
    /*
     * Counted here, where the goods change hands.
     *
     * The close charged the caps, moved the item, wrote the sale row and rang the bells, and
     * tallied nothing at all: `market_buys` names "a lot won" in its own doc and `pages_found`
     * names "a barrow" in its, and a crew that bought every page the Runner ever carried finished
     * on zero for both. `tallyPagesIn` picks the pages out of the bundle rather than counting the
     * unit, so a lot of salvage does not finish the blueprint ladder.
     */
    tallyMarketDeal(repos, base.id, {
      side: 'buy',
      counterparty: 'runner',
      worth: dealValue({ resources: { caps: charge }, items: {} }, { resources: {}, items: won }),
      now,
    });
    tallyPagesIn(repos, base.id, won);
    // Rung here rather than in `tellTheBarrow`, which is where the lot's own bells are: this one
    // is about the inventory, and the inventory is only in scope at the moment the goods change hands.
    // The winner gets both, and they say different things: one closed a lot, one found a page.
    tellPagesFound(repos, {
      userId: entry.userId,
      before: base.inventory,
      after: held,
      source: { kind: 'runner' },
      at: closedAt,
    });
    return { winner: { userId: entry.userId, price: entry.amount }, ranked };
  }
  return { winner: null, ranked };
}

/** What a line is called in a sentence. The wire carries the id; a bell carries the name. */
function itemName(item: string | null): string {
  if (item === null) return 'What he had';
  return ITEM_CATALOG[item as ItemId]?.name ?? item;
}

function tellTheBarrow(
  repos: Repositories,
  lot: {
    item: string | null;
    lineId: string;
    bids: readonly VendorBid[];
    ranked: readonly { userId: string }[];
    winner: LotWinner | null;
    closedAt: Date;
  },
): void {
  const { item, lineId, bids, ranked, winner, closedAt } = lot;
  const name = itemName(item);
  if (winner) {
    notify(repos, {
      userId: winner.userId,
      kind: 'market_won',
      title: `You took ${name} off the Runner for ${winner.price.toLocaleString('en')} caps`,
      link: '/game/market',
      subjectId: lineId,
      at: closedAt,
    });
  }

  const winnerName = winner ? shownNameOf(repos, winner.userId, 'another crew') : '';
  for (const bid of bids) {
    if (bid.userId === winner?.userId) continue;
    notify(repos, {
      userId: bid.userId,
      kind: 'market_outbid',
      title: missedLotTitle({
        name,
        passed: outcomeAgainst(ranked, winner?.userId ?? null, bid.userId) === 'passed',
        winner: winner
          ? { name: winnerName, price: `${winner.price.toLocaleString('en')} caps` }
          : null,
        nobody: 'went unsold',
      }),
      link: '/game/market',
      subjectId: lineId,
      at: closedAt,
    });
  }
}

// --- the last visit, as this reader saw it ---

/** How far back the results panel looks for the last visit this crew bid at. */
export const LOT_RESULTS_LOOKBACK_DAYS = 7;

/**
 * How the lots this crew bid on at one visit ended.
 *
 * `passed` needs the ranking rather than the result row: a crew whose bid was over the winner's and
 * who could not cover it when he packed up is not the same story as one that was simply outbid, and
 * the row alone cannot tell them apart. See `outcomeAgainst`.
 */
export function lotResultsFor(
  repos: Repositories,
  userId: string,
  day: string,
  session: number,
  cityId: string,
): VendorAuctionResult[] {
  // One barrow's lots, because this panel is drawn beside one barrow. A crew that bid in Terminus
  // this morning was shown those closes under Ashfall's stock, naming lines nobody there carries.
  const mine = repos.vendorAuctions
    .bidsBy(userId, day, session)
    .filter((bid) => cityOfVendorLine(bid.lineId) === cityId);
  if (mine.length === 0) return [];
  const closed = new Map(
    repos.vendorAuctions.results(day, session).map((result) => [result.lineId, result]),
  );

  return mine.flatMap((bid) => {
    const result = closed.get(bid.lineId);
    if (!result) return [];
    return [
      {
        day,
        session,
        lineId: bid.lineId,
        item: result.item,
        outcome: outcomeFor(repos, result, userId),
        price: result.price,
        winner: result.winnerUserId ? shownNameOf(repos, result.winnerUserId, null) : null,
        yourBid: bid.amount,
      },
    ];
  });
}

/**
 * The last visit's results, not strictly the last visit's.
 *
 * He is in twice a day, so a crew that bid this morning and opened the market this evening would
 * find an empty panel if this only ever read the visit before this one. It walks visits newest
 * first for a week and stops at the first one this crew bid at: two visits are never shown
 * together, or a player could not tell which morning a lot they lost belonged to.
 */
export function latestLotResultsFor(
  repos: Repositories,
  userId: string,
  now: Date,
  cityId: string,
): VendorAuctionResult[] {
  let day = marketDay(now);
  for (let back = 0; back <= LOT_RESULTS_LOOKBACK_DAYS; back += 1) {
    const sessions = vendorSessionsFor(day);
    for (let session = sessions.length - 1; session >= 0; session -= 1) {
      // A visit still running has no results yet, and the one before it is the one to show.
      if (visitClosesAt(day, session).getTime() > now.getTime()) continue;
      const results = lotResultsFor(repos, userId, day, session, cityId);
      if (results.length > 0) return results;
    }
    day = previousDay(day);
  }
  return [];
}

function outcomeFor(repos: Repositories, result: VendorLotResult, reader: string): LotOutcome {
  if (result.winnerUserId === reader) return 'won';
  // A buy-now took it before the close: nobody was passed over, whatever they had bid.
  if (repos.vendorAuctions.wasBoughtNow(result.day, result.session, result.lineId)) return 'lost';
  const line = findVendorLine(result.day, result.lineId);
  if (line) {
    const bids = repos.vendorAuctions.bidsFor(result.day, result.session, result.lineId);
    const ranked = rankLotBids(
      bids,
      line.price,
      lotSeed(result.day, result.session, result.lineId),
    );
    return outcomeAgainst(ranked, result.winnerUserId, reader);
  }
  return result.winnerUserId === null ? 'unsold' : 'lost';
}
