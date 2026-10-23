import type { FactionCard } from './factions.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ATTRIBUTES, type Attributes } from '../attributes.js';
import {
  CARD_BY_SLOT,
  FACTION_CARD_SPECS,
  SEAT_SLOT_ORDER,
  cardValue,
  cardMark,
  cardPoints,
  dealCards,
  describeCardBonus,
  describeEmptySeatBonus,
  describeCardReads,
  seatOrder,
} from './cards.js';
import { FACTION_CARDS } from './factions.js';

/**
 * The deal is by seat, and a seat's worth is its holder's sheet.
 *
 * Two things can go quietly wrong here. The card can be dealt to the wrong person, which the room
 * would still draw plausibly; and the mark can read the wrong attributes, which would still print
 * a letter. Both are pinned against hand-worked cases.
 */

/** `joined` is a day of September: the smaller, the earlier they sat down. */
const seat = (
  username: string,
  rank: 'leader' | 'chief' | 'member',
  joined: number,
  card: FactionCard | null = null,
) => ({
  userId: `u-${username}`,
  username,
  rank,
  joinedAt: `2026-09-${String(joined).padStart(2, '0')}T12:00:00.000Z`,
  seat: card,
});

const sheet = (overrides: Partial<Attributes>): Attributes => ({
  ...DEFAULT_ATTRIBUTES,
  ...overrides,
});

describe('dealing the cards', () => {
  it('gives every card a slot, and the leader the ace of spades in the middle', () => {
    expect(CARD_BY_SLOT).toHaveLength(5);
    expect(new Set(CARD_BY_SLOT).size).toBe(5);
    expect(CARD_BY_SLOT[SEAT_SLOT_ORDER[0] ?? -1]).toBe('ace_spades');
    expect(SEAT_SLOT_ORDER[0]).toBe(2);
  });

  it('deals the unseated by rank, then by who sat down first, then by name', () => {
    const dealt = dealCards([
      seat('Marrow', 'member', 3),
      seat('Zed', 'member', 3),
      seat('Sable', 'chief', 20),
      seat('Nikos', 'leader', 1),
      seat('Abel', 'member', 3),
    ]);
    expect(dealt.get('u-Nikos')).toBe('ace_spades');
    expect(dealt.get('u-Sable')).toBe('king_diamonds');
    // The three members sat down the same day and fall back to the name: Abel, Marrow, Zed.
    expect(dealt.get('u-Abel')).toBe('queen_hearts');
    expect(dealt.get('u-Marrow')).toBe('joker');
    expect(dealt.get('u-Zed')).toBe('jack_clubs');
  });

  /**
   * The leader assigns the seats (maintainer ruling P3-C, 2026-10-02). Cards were dealt by the
   * army at home, so a member who marched out to a table-mate's fight lost theirs mid-fight.
   */
  it('keeps the seats the leader set and deals what is left to the rest', () => {
    const dealt = dealCards([
      seat('Nikos', 'leader', 1, 'joker'),
      seat('Sable', 'chief', 2),
      seat('Abel', 'member', 3, 'ace_spades'),
      seat('Marrow', 'member', 4),
    ]);
    expect(dealt.get('u-Nikos')).toBe('joker');
    expect(dealt.get('u-Abel')).toBe('ace_spades');
    // The rest of the row in its usual order, the middle first: king, then queen.
    expect(dealt.get('u-Sable')).toBe('king_diamonds');
    expect(dealt.get('u-Marrow')).toBe('queen_hearts');
  });

  it('gives a card two rows name to the higher seat and deals the other one a free card', () => {
    const dealt = dealCards([
      seat('Nikos', 'leader', 1, 'joker'),
      seat('Abel', 'member', 3, 'joker'),
    ]);
    expect(dealt.get('u-Nikos')).toBe('joker');
    expect(dealt.get('u-Abel')).toBe('ace_spades');
  });

  it('deals nothing to a sixth chair', () => {
    const six = Array.from({ length: 6 }, (_, at) => seat(`P${at}`, 'member', at + 1));
    const dealt = dealCards(six);
    expect(dealt.size).toBe(5);
    expect(dealt.has('u-P5')).toBe(false);
  });

  it('orders the table the way the roster reads', () => {
    const order = seatOrder([
      seat('Marrow', 'member', 1),
      seat('Sable', 'chief', 10),
      seat('Nikos', 'leader', 20),
    ]).map((entry) => entry.username);
    expect(order).toEqual(['Nikos', 'Sable', 'Marrow']);
  });
});

describe('what a card is worth', () => {
  it('reads three named attributes and nothing else', () => {
    for (const card of FACTION_CARDS) {
      const spec = FACTION_CARD_SPECS[card];
      expect(spec.reads).toHaveLength(3);
      expect(new Set(spec.reads).size).toBe(3);
    }
    // The ace is the plain mean of its three: 30, 60 and 90 make 60.
    expect(cardPoints('ace_spades', sheet({ strength: 30, strategy: 60, authority: 90 }))).toBe(60);
    // ...and an attribute the card does not read moves nothing.
    expect(
      cardPoints('ace_spades', sheet({ strength: 30, strategy: 60, authority: 90, logic: 100 })),
    ).toBe(60);
  });

  it('marks on the officer ladder, and pays up to its top figure by grade', () => {
    expect(cardMark('king_diamonds', sheet({ toughness: 10, organization: 10, resolve: 10 }))).toBe(
      'F-',
    );
    expect(
      cardMark('king_diamonds', sheet({ toughness: 100, organization: 100, resolve: 100 })),
    ).toBe('S+');
    // "Up to X" at S+, scaling down by grade (maintainer, 2026-10-15).
    expect(cardValue('ace_spades', 'F-')).toBe(0);
    expect(cardValue('ace_spades', 'B')).toBe(7);
    expect(cardValue('ace_spades', 'S+')).toBe(10);
    expect(cardValue('jack_clubs', 'B')).toBe(16);
    expect(cardValue('jack_clubs', 'S+')).toBe(25);
    expect(cardValue('joker', 'A')).toBe(8);
  });

  it('says what it reads and what it pays, in words', () => {
    expect(describeCardReads('queen_hearts')).toBe('Logic, Analysis and Logistics');
    expect(describeCardBonus('ace_spades', 'S+')).toBe('+10% damage when attacking');
    expect(describeCardBonus('king_diamonds', 'B')).toBe('+7% vitality when defending');
    expect(describeCardBonus('queen_hearts', 'B')).toBe('+7% mission rewards and experience');
    expect(describeCardBonus('jack_clubs', 'B')).toBe('+16% infamy from battles');
    expect(describeCardBonus('joker', 'B')).toBe(
      'Luck 7: better odds of rarer pages and components',
    );
  });

  /*
   * A seat nobody is in (maintainer, 2026-10-23): the channel in words, no figure. There is no
   * holder to read a grade off, and `+0%` would read as a card that does not work.
   */
  it('says what an empty seat would pay without putting a number on it', () => {
    expect(describeEmptySeatBonus('ace_spades')).toBe('Adds a bonus to damage when attacking');
    expect(describeEmptySeatBonus('joker')).toBe(
      'Adds a bonus to the luck on every page and component draw',
    );
    for (const card of FACTION_CARDS) {
      expect(describeEmptySeatBonus(card)).not.toMatch(/\d/);
    }
  });

  it('pushes its own channels, none of them another card`s', () => {
    const channels = FACTION_CARDS.flatMap((card) => FACTION_CARD_SPECS[card].channels);
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels).toHaveLength(6);
  });
});

/*
 * The Command Uplink's lift (batch A11, maintainer 2026-10-23): on the graded figure, rounded once,
 * and named on the card's line.
 */
describe('a card the Command Uplink lifts', () => {
  it('pays the Ace 13 at level 1 and 15 at level 5 at S+, and says what lifted it', () => {
    expect(cardValue('ace_spades', 'S+')).toBe(10);
    expect(cardValue('ace_spades', 'S+', 30)).toBe(13);
    expect(cardValue('ace_spades', 'S+', 50)).toBe(15);
    expect(cardValue('jack_clubs', 'S+', 30)).toBe(Math.round(25 * 1.3));
    expect(describeCardBonus('ace_spades', 'S+', { percent: 30, source: 'Command Uplink' })).toBe(
      '+13% damage when attacking (boosted by Command Uplink)',
    );
    expect(describeCardBonus('joker', 'S+', { percent: 50, source: 'Command Uplink' })).toBe(
      'Luck 15: better odds of rarer pages and components (boosted by Command Uplink)',
    );
    expect(describeCardBonus('ace_spades', 'S+')).toBe('+10% damage when attacking');
  });
});
