import { FACTION_CARD_SPECS, describeCardBonus } from '@frontline/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { factionScreen } from '../../../e2e/fixtures';
import { CARD_BY_SLOT } from './CardGlyph';
import { Room } from './Room';
import { seated } from './seats';

/**
 * The empty places at the table (maintainer, 2026-10-23).
 *
 * A seat nobody is in pays the table nothing, which is exactly why the plate has to say what it
 * would pay: the card is a property of the *slot*, not of whoever is in it, so a player deciding
 * whether to fill the Joker's chair can only weigh it if the chair says what it is for. The figure
 * is the one thing left off, because there is no holder to read a grade from and a printed `+0%`
 * reads as a card that does not work.
 */
const MEMBERS = factionScreen.members;
const LEADER = MEMBERS[0]!;

/** The first slot of the row nobody is in, and the card dealt to it. */
const EMPTY_AT = seated(MEMBERS).findIndex((member) => member === null);
if (EMPTY_AT < 0) throw new Error('the faction fixture fills every seat');
const EMPTY_CARD = CARD_BY_SLOT[EMPTY_AT]!;

function open(canAsk: boolean, onInvite = vi.fn()) {
  render(
    <Room
      members={MEMBERS}
      myUserId={LEADER.userId}
      canAsk={canAsk}
      onOpenMember={vi.fn()}
      onInvite={onInvite}
    />,
  );
  return onInvite;
}

describe('an empty seat', () => {
  it('says what the card would pay, with no figure on it', () => {
    open(true);
    fireEvent.mouseEnter(screen.getByTestId(`faction-empty-seat-${EMPTY_AT}`));
    const note = screen.getByTestId(`empty-seat-bonus-${EMPTY_AT}`);
    expect(note).toHaveTextContent('Adds a bonus to');
    expect(note).toHaveTextContent('pays nothing');
    // The whole point: the channel without the number. Nothing on the note is a percentage, and
    // nothing on it is the `Luck N` the Joker's holder would have shown.
    expect(note.textContent).not.toMatch(/%|\d/);
  });

  it('names the card and what it reads, the way a held seat does', () => {
    open(false);
    fireEvent.mouseEnter(screen.getByTestId(`faction-empty-seat-${EMPTY_AT}`));
    const card = screen.getByRole('tooltip');
    expect(card).toHaveTextContent(FACTION_CARD_SPECS[EMPTY_CARD].name);
    expect(card).toHaveTextContent(FACTION_CARD_SPECS[EMPTY_CARD].aspect);
    // A rank that cannot fill it is told who can rather than offered a control that would refuse.
    expect(card).toHaveTextContent('A chief or the leader fills it.');
  });

  it('presses through to the invite only for a rank that can fill it', () => {
    const asked = open(true);
    fireEvent.click(screen.getByTestId(`faction-empty-seat-${EMPTY_AT}`));
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('offers no invite to anybody else', () => {
    const asked = open(false);
    const seat = screen.getByTestId(`faction-empty-seat-${EMPTY_AT}`);
    expect(seat).not.toHaveAttribute('aria-label', 'Ask somebody to take this seat');
    fireEvent.click(seat);
    expect(asked).not.toHaveBeenCalled();
  });

  /* A held seat still prints the holder's own number, so the two notes cannot be confused. */
  it('leaves a held seat printing its figure', () => {
    open(true);
    fireEvent.mouseEnter(screen.getByTestId(`faction-seat-${LEADER.username}`));
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      describeCardBonus(LEADER.card, LEADER.cardMark),
    );
  });
});
