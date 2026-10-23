import {
  MAX_MUSTER_QUEUE,
  UNIT_TIERS,
  UNIT_TIER_LABELS,
  MUSTER_CANCEL_REFUND,
  findUnit,
  findVehicle,
  splitDueMuster,
  musterBatchProgress,
  musterClockMs,
  musterWaiting,
  musterCancelWindowMs,
  musterCancellable,
  timeSavingPercent,
  suppliesOnlyCut,
  musterSpeedAfterTaper,
  type BonusLine,
  type MusterOrder,
  type UnitTier,
  musterCost,
  type UnitsResponse,
} from '@frontline/shared';
import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CancelCell } from '../../components/ui/CancelMark';
import { Panel } from '../../components/ui/Panel';
import { EmptyQueueSlot, QueueSlot } from '../../components/ui/QueueSlot';
import { DrawnFace } from '../../components/ui/DrawnMarks';
import { HoverCard } from '../../components/ui/HoverCard';
import { Icon } from '../../components/ui/Icon';
import { DrawnDisc } from '../../components/ui/DrawnMarks';
import { InfoWindow } from '../../components/ui/InfoWindow';
import { cn } from '../../lib/cn';
import { announceWaived, useDeltaMarks } from '../../lib/deltas';
import {
  useCancelMuster,
  useMe,
  useRefreshCrew,
  useMusterUnits,
  useUnits,
} from '../../lib/queries';
import { HomeMark } from '../actions/CensusMarks';
import { formatRemaining } from '../base/format';
import { useServerClock } from '../missions/useServerClock';
import { BonusBreakdown } from './BonusBreakdown';
import { UnitCard } from './UnitCard';
import { PageShell, ScreenLoadSheet } from '../game/PageShell';
import { VehicleCatalogue } from '../garage/VehicleCatalogue';
import { PressError } from '../../components/ui/PressError';

/**
 * The tabs across the roster: the six tiers, then the machines (maintainer request, 2026-09-08).
 *
 * The Garage's catalogue is a tab here rather than a page of its own because a machine is chosen
 * against the legs of the people who will ride it, and `speed` on a vehicle card is the same 0 to
 * 100 a unit's sheet carries. `vehicles` is not a `UnitTier`: nothing in the domain calls a
 * machine a unit, so the tab is a fact about this screen and stays in it.
 */
type RosterTab = UnitTier | 'vehicles';
const ROSTER_TABS: readonly RosterTab[] = [...UNIT_TIERS, 'vehicles'];
const ROSTER_TAB_LABELS: Record<RosterTab, string> = { ...UNIT_TIER_LABELS, vehicles: 'Vehicles' };

function isRosterTab(value: string | null): value is RosterTab {
  return value !== null && (ROSTER_TABS as readonly string[]).includes(value);
}

/**
 * The roster (GDD §A5): what this crew can field, what it has, and what is on the bench.
 *
 * The whole catalogue is shown, locked entries included, with the clauses each one is still
 * waiting on. A list that hid what you cannot build yet would hide the campaign: the point of a
 * Colossus needing a war machine graveyard is that you can see it needs one.
 */
export function UnitsPage() {
  const me = useMe();
  const query = useUnits();
  const muster = useMusterUnits(me.data?.base?.id);
  const cancel = useCancelMuster(me.data?.base?.id);
  const now = useServerClock(query.data?.serverNow, query.dataUpdatedAt);
  /*
   * Carriers first (maintainer request).
   *
   * The tier a player opens this screen to look at is the one that decides whether a mission comes
   * home with the loot it earned, and it was four clicks down the list behind the fighting tiers.
   *
   * The open tab lives in the URL (`?tab=vehicles`), the way the Scrapyard's bench does, so the
   * Garage page can send a player to the machines with a plain link. `replace`, because picking
   * through the tabs is browsing rather than navigating: one press of Back leaves the roster.
   */
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: RosterTab = isRosterTab(requested) ? requested : 'carrier';
  const setTab = (next: RosterTab) => {
    // A refusal belongs to the tab it happened on (bug pass, 2026-10-06): it followed the player
    // across every tab until the next press.
    muster.reset();
    cancel.reset();
    setParams(next === 'carrier' ? {} : { tab: next }, { replace: true });
  };

  const data = query.data;

  /*
   * What the bench *is* right now, not what it was at the last poll.
   *
   * `data.queue` is a snapshot, and the roster only re-reads every `DISTRICT_POLL_MS`, so in
   * between a finished order sat on the bench at `1/1  0s` with a full bar while the next one
   * counted down beneath it. Two orders looked like they were running at once, which is the one
   * thing the queue is meant to say cannot happen.
   *
   * `splitDueMuster` is the function the *server* settles with, so deriving the display from it
   * means the bench shows exactly what the next read is going to leave, and a batch that is
   * part-way through shows its real delivered count instead of a stale one. Same rule in both
   * places, one implementation, which is why it cannot drift.
   */
  const bench = data ? splitDueMuster(data.queue, now).pending : [];
  const settled = data !== undefined && bench.length < data.queue.length;

  /*
   * Somebody walked off the bench since the last read, so their unit is not in the army yet.
   * Re-read now rather than waiting out the poll: without this the roster's count is the one
   * number on screen that is visibly behind, for up to a full interval.
   */
  /* `query.refetch` rather than `query`: the result object is new on every render, so the array
     never matched and the unit ran after every one of them. `settled` is derived from a clock that
     ticks every second, so once it flipped true this refetched in a burst until the response
     shrank the bench. `refetch` is a stable reference in react-query v5. */
  const refetchUnits = query.refetch;
  /*
   * And the crew with it, so the experience lands on the meter at the same moment the unit lands
   * on the card (maintainer request, 2026-09-12).
   *
   * One settle produces both: `settleMuster` stands the unit up *and* pays the §I1 experience
   * for having mustered it. The roster and the crew are two reads, though, so re-reading only the
   * roster showed the `+1` on the unit and left the experience waiting for the shell's own poll,
   * up to five seconds later. A player watching a batch land saw the two halves of one event
   * arrive separately, and the second one with nothing on screen to explain it.
   */
  const refreshCrew = useRefreshCrew();
  useEffect(() => {
    if (!settled) return;
    void refetchUnits();
    refreshCrew();
  }, [settled, refetchUnits, refreshCrew]);

  /*
   * What each count on the roster just did.
   *
   * Nothing trickles into a unit count, so there is no rate to write off: a unit appearing was
   * mustered and a unit vanishing marched out or died. Above the early return below, because a hook
   * cannot be called conditionally; `useDeltaMarks` announces nothing until it has two readings,
   * so a page that has not loaded yet costs it nothing.
   *
   * **`undefined` while the roster is loading, never `{}`** (maintainer, 2026-09-20: "when you
   * change between pages in units etc make sure the +12 etc doesn't show up, only when you get a
   * NEW unit"). `?? []` made the loading frame a perfectly good *first* reading of a crew that
   * owns nothing, so the reading that followed it was a crew that had just mustered its entire
   * roster: opening the tab threw a green `+12` off every card on it. The hook already refuses to
   * announce its first reading; what it cannot know is that the caller handed it a placeholder.
   * `undefined` is the one value it treats as "no reading yet", which is what this is.
   */
  const owned = useMemo(
    () =>
      data === undefined
        ? undefined
        : Object.fromEntries(data.units.map((unit) => [unit.id, unit.owned])),
    [data],
  );
  const mustered = useDeltaMarks(owned);

  if (!data) {
    return (
      <ScreenLoadSheet
        what="Your units"
        loading="Counting heads…"
        isError={query.isError}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const shown = data.units.filter((unit) => unit.tier === tab);
  const overSupply = data.unitSlotsUsed >= data.unitSlotsCap;

  return (
    <PageShell
      quote="It's the suffering that brings us together."
      /* §A4: the census, on the quotation's line (maintainer, 2026-09-18). `PageShell` puts an
         action there when a page has a quote and no title, which is exactly this page. */
      action={
        /*
         * The door to the census, drawn and about twice the plate it was (maintainer, 2026-09-19).
         *
         * It was a 25px brass-bordered chip at 10px type: correct as a chip and wrong as the only
         * way into a whole page, and the one control on this screen still struck out of metal
         * while the sheet under it is paper. `DrawnFace` is the box the archive's tabs and the
         * yard's benches wear, the roof mark is the census's own (`CensusMarks`), and the height
         * and padding roughly double the area it covers so it reads as a door rather than a tag.
         *
         * It points into the Monitor now, which is where the census lives. `PageShell` puts an
         * action on the quotation's line when a page has a quote and no title, which is this one.
         */
        <Link
          to="/game/actions/units"
          data-testid="total-units"
          data-sound="click"
          className="group/door relative flex h-[38px] shrink-0 items-center gap-2 px-3.5 font-display text-[12px] font-bold uppercase tracking-[0.14em] leading-none text-brass-100 transition-all duration-150 hover:-translate-y-px active:translate-y-px"
        >
          <DrawnFace face="fill-brass-500/25 transition-all duration-150 group-hover/door:fill-brass-500/40" />
          <HomeMark className="relative h-4 w-4 shrink-0 text-brass-300" />
          <span className="relative">Total Units</span>
        </Link>
      }
      wide
      // Ten pixels between the quotation, the figures, the bench and the roster rather than
      // twenty, so the Carriers fit on one screen (maintainer, 2026-10-08).
      tight
    >
      {/* The standing rule about unit slots used to be a paragraph pinned above the roster, read once
          and then in the way forever. It is on the figure it describes now: the number is the thing
          a player looks at, and the explanation belongs where they are already looking. */}
      <div className="flex flex-wrap items-center gap-2">
        <HoverCard
          data-testid="unit-slots"
          size="window"
          label={`Unit slots: ${data.unitSlotsUsed} of ${data.unitSlotsCap}`}
          // The two figures, and nothing under them. What was here explained what the ceiling
          // counts and which structures raise it, which is a paragraph about a mechanic printed
          // over the number the card was opened to read.
          card={
            <InfoWindow
              title="Unit Slots"
              tone={overSupply ? 'oxblood' : 'brass'}
              /*
               * The mark in the hand the infamy card's is drawn in (maintainer, 2026-09-23): a
               * ringed disc round a white glyph, standing on nothing. It used to be a brass icon
               * on the window's pale plate, under an eyebrow that said "The district", which was
               * a category nobody needed over a figure that is two numbers.
               */
              plate="none"
              icon={
                <span className="relative flex h-[4.25rem] w-[4.25rem] items-center justify-center text-ink-100">
                  <DrawnDisc />
                  <Icon name="unit-slots" className="relative h-8 w-8" />
                </span>
              }
              figure={
                <span className="font-display text-2xl font-bold tabular-nums text-ink-100">
                  {data.unitSlotsUsed} / {data.unitSlotsCap}
                </span>
              }
            />
          }
        >
          <span
            className={cn(
              'flex items-center gap-2 rounded-sm border px-2.5 py-1',
              'font-display text-[12px] uppercase tracking-[0.14em] tabular-nums',
              overSupply
                ? 'border-oxblood-500/60 bg-oxblood-500/10 text-oxblood-300'
                : 'border-surface-600 bg-surface-800/70 text-ink-200',
            )}
          >
            <Icon name="unit-slots" aria-hidden className="h-4 w-4" />
            {data.unitSlotsUsed} / {data.unitSlotsCap}
          </span>
        </HoverCard>
        {data.musterCostReduction > 0 && (
          <Tag
            // Rounded like the supplies chip beside it: the Chemistry share tapers, so the sum is
            // fractional, and it printed as "-14.900425863264273% cost".
            label={`-${Math.round(data.musterCostReduction)}% cost`}
            testId="muster-bonus-cost"
            title="Muster cost"
            meaning="Every material"
            lines={data.musterBreakdown?.cost}
            total={data.musterCostReduction}
          />
        )}
        {(data.musterSuppliesReduction ?? 0) > 0 && (
          <Tag
            // The roster ships the sum; the bill tapers it beside the cost cut (`suppliesLineCut`),
            // and the chip prints what it adds on top of the cost chip, so the two add up to the line.
            label={`-${Math.round(suppliesOnlyCut(data.musterCostReduction, data.musterSuppliesReduction ?? 0))}% supplies`}
            testId="muster-bonus-supplies"
            title="Supplies"
            // Not "§B5", which is where the rule is written down and not something a player has
            // read. What the line has to say is why there are two discounts on one price.
            meaning="Supplies only"
            lines={data.musterBreakdown?.supplies}
            total={suppliesOnlyCut(data.musterCostReduction, data.musterSuppliesReduction ?? 0)}
          />
        )}
        {(data.musterVeteranReduction ?? 0) > 0 && (
          // No breakdown page: one officer is the whole of it, and the hover says where it lands.
          <span
            className={TAG_CHIP}
            data-testid="muster-bonus-veteran"
            data-tip="The Veteran's cut comes off every line of the bill, after the other cuts."
          >
            -{Math.round(data.musterVeteranReduction ?? 0)}% cost (Veteran)
          </span>
        )}
        {data.musterSpeedBonus > 0 && (
          <Tag
            // The figure is a summed speed, which `musterSecondsFor` tapers and divides the clock
            // by: 60 of it is 59.5 after the taper and 37% off the time, not 60 (2026-10-01). The
            // page under it lists the speed.
            label={`-${timeSavingPercent(musterSpeedAfterTaper(data.musterSpeedBonus))}% muster time`}
            testId="muster-bonus-speed"
            title="Muster speed"
            meaning="Every unit"
            lines={data.musterBreakdown?.speed}
            total={musterSpeedAfterTaper(data.musterSpeedBonus)}
          />
        )}
        {/* The crew screen's line, running on from the last chip (maintainer, 2026-09-21). */}
        <span aria-hidden className="ink-rule block min-w-0 flex-1" />
      </div>

      {/* The bench, across the top, under a rule of its own.

          It used to be a 20rem rail down the right-hand side, which is a fifth of the screen spent
          permanently on two progress bars and, worse, a fifth taken off the roster: the cards had
          to carry a portrait, a twelve-row sheet and a price in what was left, at every width. A
          strip costs one row of height when there is something on it, and gives the roster the
          whole frame. */}
      {/* On the paper sheet the mission board's In flight list is drawn on (maintainer,
          2026-10-08): a framed panel with its title ruled off, so the bench reads as a defined
          template rather than boxes floating on the page. */}
      <Panel
        title="On the bench"
        tone="paper"
        dense
        data-testid="bench"
        className="min-w-0"
        action={
          <span className="font-display text-[12px] uppercase tracking-[0.16em] tabular-nums text-ink-300">
            {bench.length} / {MAX_MUSTER_QUEUE}
          </span>
        }
      >
        <div className="flex min-w-0 flex-col gap-2 px-3 pb-2.5 pt-2">
          {/* §A5: the cancel window is short and shuts the moment the first unit walks out, so
              `window_closed` is the refusal a player is most likely to meet. It used to be silent:
              the button un-dimmed, the order stayed, and nothing said why. */}
          {cancel.error && <PressError onDismiss={cancel.reset}>{cancel.error.message}</PressError>}

          {/* Every place the bench has, taken or free (maintainer, 2026-10-08): an order fills a box
              that was already drawn, so mustering never pushes the roster down the page. */}
          <ol className="grid grid-cols-5 gap-1.5" data-testid="muster-queue">
            {/* Never fewer than the bench holds: a save from before testing mode stopped waiving the
                cap can carry more than five, and an order with no box is one nobody can cancel. */}
            {Array.from({ length: Math.max(MAX_MUSTER_QUEUE, bench.length) }, (_, place) => {
              const order = bench[place];
              return order ? (
                <BenchRow
                  key={order.id}
                  order={order}
                  now={now}
                  head={place === 0}
                  pending={cancel.isPending}
                  onCancel={() => cancel.mutate({ orderId: order.id })}
                />
              ) : (
                <EmptyQueueSlot
                  key={`free-${place}`}
                  place={place + 1}
                  className={BENCH_SLOT}
                  data-testid={`bench-free-${place + 1}`}
                />
              );
            })}
          </ol>
        </div>
      </Panel>

      {/* The second rule the maintainer asked for: the bench is a different kind of thing from the
          roster under it, and a hand-drawn line is what the rest of this interface uses to say so. */}
      <span aria-hidden className="ink-rule -my-1" />

      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex flex-wrap gap-2">
          {ROSTER_TABS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setTab(option)}
              // The one control on this page a test could not reach: every card, mark row and
              // action box carries a handle and the tier tabs did not, so a check that wanted to
              // look at the Heavy roster had to match the label text through its uppercase CSS.
              data-testid={`tier-${option}`}
              aria-pressed={option === tab}
              className={cn(
                'brushed relative rounded-sm border px-3 py-1.5 font-display text-[11px] uppercase tracking-[0.18em] transition-colors',
                option === tab
                  ? 'border-brass-300 text-brass-300'
                  : 'border-surface-600 text-ink-300 hover:border-surface-500',
              )}
            >
              {ROSTER_TAB_LABELS[option]}
            </button>
          ))}
        </div>

        {/* Two cards to a row from 1280 up, one below it. The card is a fixed height and the
            portrait is that height at 3:4, so a *narrower* card is one where the picture takes a
            bigger share of it: at 1024 two-up the portrait was 54% of the card and the sheet beside
            it was being squeezed for the picture's sake. One card to a row there instead. */}
        {/* Two to a row only from 1440, which is where the card stops fighting for width.
            At 1280 two cards left each one 590px, and a 408px card with a full-height 3:4
            portrait puts 47% of that into the picture: the sheet beside it is then 271px, which
            is where `Penetration` started crossing its own bar. The roster's own layout gate
            already calls that ratio the defect, in those words. */}
        {/* The count field is bounded by `MUSTER_MAX_BATCH` rather than by what the crew can pay
            for and house (that figure is only the **Max** button's target), so a refused batch is
            an ordinary thing to do rather than an edge case. Named against the unit that was
            pressed, the way the mission board attributes a refused launch. */}
        {muster.error && (
          <PressError>
            {findUnit(muster.variables?.unitId ?? '')?.name ?? 'That order'}: {muster.error.message}
          </PressError>
        )}

        {tab === 'vehicles' ? (
          <VehicleCatalogue />
        ) : (
          <div
            className="grid gap-4 [@media(min-width:1440px)]:grid-cols-2"
            data-testid="unit-catalogue"
          >
            {shown.map((unit) => (
              <UnitCard
                key={unit.id}
                unit={unit}
                garrisoned={data.garrisoned[unit.id] ?? 0}
                // The gate garrison is the crew's own and stands in none of the other three
                // counts: left out, twenty Razors walked to the door vanished from the card. Its
                // own prop rather than folded into `garrisoned`, because the door is inside the
                // home district and the brass slice is what stands outside it.
                atGate={data.gateArmy[unit.id] ?? 0}
                abroad={data.abroad[unit.id] ?? 0}
                carriersFight={data.carriersFight ?? false}
                antiCombineLevels={data.antiCombineLevels}
                reactorHeld={data.reactorHeld ?? false}
                deltas={mustered[unit.id] ?? []}
                // The crew-wide half of the Bonuses chip. The unit's own half rides on the row.
                {...(data.musterBreakdown === undefined ? {} : { bonuses: data.musterBreakdown })}
                muster={{
                  resources: data.resources,
                  spare: Math.max(0, data.unitSlotsCap - data.unitSlotsUsed),
                  // §A4: the crew-wide cut plus what this unit's own ground takes off it, which is
                  // the same sum the muster route charges with. Quoting only the crew-wide figure
                  // would have **Max** offering a batch at a price the server does not charge.
                  discountPercent: data.musterCostReduction + (unit.homeCostReduction ?? 0),
                  suppliesPercent: data.musterSuppliesReduction ?? 0,
                  veteranPercent: data.musterVeteranReduction ?? 0,
                  suppliesCutPercent: unit.suppliesCutPercent ?? 0,
                  // §B6, the same sum on the clock: crew-wide plus this unit's own ground.
                  speedPercent: data.musterSpeedBonus + (unit.homeSpeedBonus ?? 0),
                  // What the route's own gates read, so Muster is greyed rather than refused.
                  benchFull: bench.length >= MAX_MUSTER_QUEUE,
                  held: heldEverywhere(data, unit.id),
                  waived: me.data?.admin === true,
                  // This card's order only: one press used to say "Working…" on every card.
                  pending: muster.isPending && muster.variables?.unitId === unit.id,
                  onMuster: (count) =>
                    muster.mutate(
                      { unitId: unit.id, count },
                      {
                        // Admin mode quotes the bill and does not take it, so the stockpile never
                        // moves and the HUD has no receipt to throw. The screen quoted the price;
                        // it announces the same price, marked waived. See `announceWaived`.
                        onSuccess: () => {
                          const spec = findUnit(unit.id);
                          if (me.data?.admin === true && spec !== undefined) {
                            announceWaived(
                              musterCost(
                                spec,
                                count,
                                data.musterCostReduction + (unit.homeCostReduction ?? 0),
                                data.musterSuppliesReduction ?? 0,
                                data.musterVeteranReduction ?? 0,
                                unit.suppliesCutPercent ?? 0,
                              ),
                            );
                          }
                        },
                      },
                    ),
                }}
              />
            ))}
          </div>
        )}
      </div>
    </PageShell>
  );
}

/** One place on the bench, taken or free: a fixed height, so the strip never changes size. */
const BENCH_SLOT = 'h-[4.125rem]';

/**
 * One batch on the bench.
 *
 * Smaller than the bar it replaced, and about a different thing. A bar across the whole order was
 * right while a batch landed in a lump; they arrive one at a time now, so what a player wants is
 * how many are already theirs and how long until the next one. The bar tracks the *next unit*, not
 * the order, which is why it fills and resets rather than creeping once across seven minutes.
 */
function BenchRow({
  order,
  now,
  head,
  pending,
  onCancel,
}: {
  order: MusterOrder;
  now: Date;
  /** The only order actually running; the rest are queued behind it. */
  head: boolean;
  pending: boolean;
  onCancel: () => void;
}) {
  // A Garage order sits on the same bench, so a machine is named off its own catalogue.
  const name = findUnit(order.unitId)?.name ?? findVehicle(order.unitId)?.name ?? order.unitId;
  const { done, total, nextMs, nextProgress } = musterBatchProgress(order, now);
  // Only the batch being worked counts down (maintainer, 2026-10-08); one waiting its turn shows
  // its whole clock and holds it until it starts.
  const waiting = musterWaiting(order, now);
  return (
    <QueueSlot head={head} className={cn(BENCH_SLOT, 'relative')} data-testid={`bench-${order.id}`}>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        {/* Wrapping, not truncating: five places across a 1024 frame leave a hundred pixels for
            "The Crimson Dancer", and a cut name is the one thing the bar rules out. The place is
            tall enough for two lines, so a long name costs nothing. Its right-hand end is kept
            clear of the X's corner whether or not the X is there, so nothing moves when it goes. */}
        <span className="block pr-[4.75rem]">
          <span className="block break-words font-display text-[10.5px] uppercase leading-[1.15] tracking-[0.06em] text-ink-200">
            {name}
          </span>
        </span>
        <span className="flex items-baseline justify-between gap-2 font-display text-[10px] leading-none tabular-nums">
          <span className="text-ink-300">
            {done} / {total}
          </span>
          <span className="text-brass-300">
            {formatRemaining(waiting ? musterClockMs(order, now) : nextMs)}
          </span>
        </span>
        <span className="paint-track block h-1 w-full rounded-[1px]">
          <span
            className={cn('paint-fill block h-full', head ? 'bg-brass-300' : 'bg-iris-300')}
            style={{ width: `${Math.round(nextProgress * 100)}%` }}
          />
        </span>
      </span>
      {/* §A5: the window is a tenth of the batch's own clock and shuts the moment the first unit
          walks out, so it is there and gone. The same X every other clock in the game wears
          (maintainer request, 2026-09-12), laid over the box's top right corner (maintainer,
          2026-10-08) so the bar runs the full width and the X fades without moving a thing. */}
      <CancelCell
        size="sm"
        flip
        className="absolute right-1.5 top-1.5"
        windowMs={musterCancellable(order, now) ? musterCancelWindowMs(order, now) : 0}
        queued={waiting}
        label={`Call off the ${name} batch`}
        pending={pending}
        onCancel={onCancel}
        tip={`Call it off: ${Math.round(MUSTER_CANCEL_REFUND * 100)}% back`}
        data-testid={`cancel-${order.id}`}
      />
    </QueueSlot>
  );
}

/** The look every chip on the roster's head shares. */
/*
 * A fixed height and its own flex box, so every chip on the row is the same size (maintainer,
 * 2026-10-07). Three of the four sit inside a `HoverCard` trigger and one does not, and an inline
 * span with vertical padding measures differently inside a block button than it does as a flex
 * item: the Veteran chip stood a few pixels taller than its neighbours and off their baseline.
 */
const TAG_CHIP =
  'inline-flex h-6 items-center border border-surface-600 px-2 font-display text-[11px] uppercase leading-none tracking-[0.16em] text-ink-300';

/**
 * One of the three figures on the roster's head, and the page behind it.
 *
 * A bare chip while the roster has not sent a breakdown, which is the older fixtures and any
 * response from a server that predates it: a hover that opens an empty sheet is worse than one that
 * does nothing, and the chip on its own is what this screen shipped with.
 */
function Tag({
  label,
  title,
  meaning,
  lines,
  total,
  testId,
}: {
  label: string;
  title: string;
  meaning: string;
  lines: readonly BonusLine[] | undefined;
  total: number;
  /** Written out rather than derived from the title: a copy edit should not move a test's handle. */
  testId: string;
}) {
  const chip = <span className={TAG_CHIP}>{label}</span>;
  if (lines === undefined) return chip;
  return (
    <HoverCard
      size="window"
      label={label}
      // `flex`, not the trigger's own `block`: a block button puts the chip on a line box with
      // the button's own strut under it, which is the extra height `TAG_CHIP` is sized to avoid.
      className="flex"
      data-testid={testId}
      card={<BonusBreakdown title={title} meaning={meaning} lines={lines} total={total} />}
    >
      {chip}
    </HoverCard>
  );
}

/**
 * How many of one unit the crew has anywhere, the bench included: what the route's one-of-a-kind
 * check counts (`legendaryRoom`), so the card can grey Muster on the same answer.
 */
function heldEverywhere(data: UnitsResponse, unitId: string): number {
  const queued = data.queue
    .filter((order) => order.unitId === unitId)
    .reduce((total, order) => total + order.count - order.delivered, 0);
  return (
    (data.army[unitId] ?? 0) +
    (data.garrisoned[unitId] ?? 0) +
    (data.abroad[unitId] ?? 0) +
    (data.gateArmy[unitId] ?? 0) +
    queued
  );
}
