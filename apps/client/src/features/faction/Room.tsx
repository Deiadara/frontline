import {
  FACTION_CARD_SPECS,
  FACTION_RANK_LABELS,
  describeCardBonus,
  describeCardReads,
  describeEmptySeatBonus,
  describeOnboarding,
  plateAspect,
  type FactionMember,
  type FactionRank,
  memberName,
} from '@frontline/shared';
import { HoverCard } from '../../components/ui/HoverCard';
import { cn } from '../../lib/cn';
import { OnPlate, PlateRoom } from '../game/PlateRoom';
import { CARD_BY_SLOT, CardGlyph } from './CardGlyph';
import { SEAT_PLACES, seated } from './seats';
import { releaseHover } from './parts';

/**
 * The back room, with the five of you at the table.
 *
 * The room's own plate (`plate-faction-room`) drawn `width`, and the five seats as a row of plates
 * along its foot, the leader in the middle: the seat's card (`CardGlyph`), a name and a rank, or a
 * marked spare chair. The painted people stay the picture; nothing hangs on a face (`seats.ts`).
 *
 * `width` rather than `whole`, which is what the city and both district screens already use for
 * the same 21:10 plate. Under `whole` the picture is fitted by height whenever the band is wider
 * than 2.1:1, and the band is: measured at 118px of blurred surround down each side at 1280x720,
 * 34px at 1280x800 and 24px at 1024x768. That surround is the plate itself over-scaled and blurred,
 * which reads as glow on the Bar's warm plate and as a flat grey border on this dim interior one.
 * Filling the width instead crops a little off the top and the foot, and the seats ride it: they
 * are fractions of the picture and `OnPlate` clamps them into the part of it that is on screen.
 *
 * Nothing on this screen touches `features/bar`; the room borrowed the Bar's plate until the maintainer
 * delivered this one.
 */

/** Read off `plate-faction-room`'s delivery rather than restated, for the reason `BarPage` gives. */
const ROOM_ASPECT = plateAspect('faction-room');

/** One size at every viewport: a name is a name. `seats.ts` pins the same number for its test. */
const PLATE = 'w-[10.75rem] xl:w-[11.25rem]';

export function Room({
  members,
  myUserId,
  canAsk,
  onOpenMember,
  onInvite,
}: {
  members: readonly FactionMember[];
  myUserId: string;
  /** Whether this rank can fill an empty place, which is what an empty place offers. */
  canAsk: boolean;
  onOpenMember: (member: FactionMember) => void;
  onInvite: () => void;
}) {
  const places = seated(members);

  return (
    <PlateRoom plate="faction-room" aspect={ROOM_ASPECT} fit="width" testId="faction-room">
      {SEAT_PLACES.map((place, at) => {
        const member = places[at] ?? null;
        return (
          <OnPlate key={at} at={place} anchor="bottom">
            {member === null ? (
              <EmptySeat at={at} canAsk={canAsk} onInvite={onInvite} />
            ) : (
              <Seat
                at={at}
                member={member}
                isSelf={member.userId === myUserId}
                onOpen={() => onOpenMember(member)}
              />
            )}
          </OnPlate>
        );
      })}
    </PlateRoom>
  );
}

/** Three colours, the same ones the roster uses, so a rank reads the same wherever it is drawn. */
const RANK_TONE: Record<FactionRank, string> = {
  leader: 'text-oxblood-300',
  chief: 'text-brass-300',
  member: 'text-ink-400',
};

/**
 * One person at the table.
 *
 * A `HoverCard` rather than a plain button, and for the reason the roster card was one: the four
 * numbers an ally decides on do not fit on a plate the width of a name, and printing them there
 * would turn five plates into five spreadsheets. Hovering gives the full reading, pressing opens
 * their file.
 */
function Seat({
  at,
  member,
  isSelf,
  onOpen,
}: {
  /** Which slot of the row this is: the card on the plate is the slot's, not the person's. */
  at: number;
  member: FactionMember;
  isSelf: boolean;
  onOpen: () => void;
}) {
  // Onboarding (2026-10-15): a seat whose holder changed in the last twelve hours pays nothing.
  const onboarding = describeOnboarding(member.onboardingUntil, new Date());
  return (
    <HoverCard
      className={PLATE}
      label={`${memberName(member)}: open their file`}
      onActivate={() => {
        releaseHover();
        onOpen();
      }}
      data-testid={`faction-seat-${member.username}`}
      card={
        <>
          <p className="font-display text-[11px] uppercase tracking-[0.16em] text-brass-300">
            {FACTION_RANK_LABELS[member.rank]}
            {member.isBot && ' · does not play'}
          </p>
          <p className="mt-1.5 font-body text-[12px] leading-snug text-ink-200">
            {FACTION_CARD_SPECS[member.card].aspect} at {member.cardMark}:{' '}
            {describeCardBonus(member.card, member.cardMark, member.cardBoost ?? null)} for the
            table.
          </p>
          {onboarding && (
            <p
              className="mt-1 font-body text-[12px] leading-snug text-ember-300"
              data-testid={`onboarding-hover-${member.username}`}
            >
              {onboarding}: the card pays nothing, and the seat cannot be changed, until then.
            </p>
          )}
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-body text-[12px] text-ink-200">
            <dt className="text-ink-400">District</dt>
            <dd className="truncate">{member.districtName}</dd>
            <dt className="text-ink-400">Level</dt>
            <dd className="tabular-nums">{member.level}</dd>
            <dt className="text-ink-400">Units</dt>
            <dd className="tabular-nums">{member.armySize.toLocaleString('en-US')}</dd>
            <dt className="text-ink-400">Earned here</dt>
            <dd className="tabular-nums">
              {Math.round(member.infamyEarned).toLocaleString('en-US')}
            </dd>
          </dl>
          <p className="mt-2 font-body text-[11px] italic text-ink-400">
            Press for their file, and what you may do about them.
          </p>
        </>
      }
    >
      <span
        className={cn(
          'glass-strong flex w-full items-center gap-2.5 rounded-sm border px-2 py-1.5 text-left',
          isSelf ? 'border-brass-300/80' : 'border-surface-500/70',
        )}
      >
        <CardGlyph card={CARD_BY_SLOT[at] ?? 'joker'} className="h-11" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span
            className={cn(
              'truncate font-stamp text-[14px] xl:text-[15px]',
              isSelf ? 'text-brass-100' : 'text-ink-100',
            )}
          >
            {memberName(member)}
          </span>
          <span
            className={cn(
              'truncate font-display text-[11px] uppercase tracking-[0.14em]',
              RANK_TONE[member.rank],
            )}
          >
            {FACTION_RANK_LABELS[member.rank]}
          </span>
          {onboarding && (
            <span
              className="truncate font-display text-[10px] uppercase tracking-[0.12em] text-ember-300"
              data-testid={`onboarding-${member.username}`}
            >
              {onboarding}
            </span>
          )}
        </span>
      </span>
    </HoverCard>
  );
}

/**
 * A place nobody is in.
 *
 * It presses through to the invite for a rank that can fill it and explains itself only for one
 * that cannot, because a button that refuses everybody who presses it is worse than no button.
 * `HoverCard` is both: given no `onActivate` its trigger takes a help cursor, makes no sound and
 * does nothing on a press.
 *
 * Either way the note says what the card would be worth (maintainer, 2026-10-23). An empty seat
 * pays nothing, so there is no holder and no grade to read a figure off, and the line names the
 * channel without one ({@link describeEmptySeatBonus}) where a held seat prints the holder's own
 * number. Three dashed plates in a row used to be the only part of the table that said nothing
 * about what it was for.
 */
function EmptySeat({
  at,
  canAsk,
  onInvite,
}: {
  /** Which of the five places this is, so three empty ones are three addressable things. */
  at: number;
  canAsk: boolean;
  onInvite: () => void;
}) {
  const card = CARD_BY_SLOT[at] ?? 'joker';
  const spec = FACTION_CARD_SPECS[card];
  return (
    <HoverCard
      className={cn(PLATE, canAsk && 'transition-opacity hover:opacity-90')}
      label={canAsk ? 'Ask somebody to take this seat' : `Empty seat: ${spec.name}`}
      // Spread rather than a ternary ending in `undefined`: under `exactOptionalPropertyTypes` an
      // optional prop is absent or a function, and absent is what makes the trigger help-only.
      {...(canAsk ? { onActivate: onInvite } : {})}
      data-testid={`faction-empty-seat-${at}`}
      card={
        <>
          <p className="font-display text-[11px] uppercase tracking-[0.16em] text-brass-300">
            {spec.name} · {spec.aspect}
          </p>
          <p className="mt-1.5 font-body text-[12px] leading-snug text-ink-200">
            {spec.blurb} Reads {describeCardReads(card)}.
          </p>
          <p
            className="mt-1.5 font-body text-[12px] leading-snug text-ink-200"
            data-testid={`empty-seat-bonus-${at}`}
          >
            {describeEmptySeatBonus(card)}, for everybody at the table. How much depends on who
            takes the seat and how well they hold it. Nobody is in it, so it pays nothing.
          </p>
          <p className="mt-2 font-body text-[11px] italic text-ink-400">
            {canAsk ? 'Press to ask somebody in.' : 'A chief or the leader fills it.'}
          </p>
        </>
      }
    >
      <span className="glass-strong flex w-full items-center gap-2.5 rounded-sm border border-dashed border-surface-500/70 px-2 py-1.5 text-left">
        <CardGlyph card={card} className="h-11 opacity-70" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate font-display text-[12px] uppercase tracking-[0.14em] text-ink-300">
            Empty seat
          </span>
          <span className="truncate font-body text-[12px] text-ink-400">
            {canAsk ? 'Ask somebody in' : 'A chief fills it'}
          </span>
        </span>
      </span>
    </HoverCard>
  );
}
