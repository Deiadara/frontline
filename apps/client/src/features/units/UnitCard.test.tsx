import {
  UNIT_CATALOG,
  isCombatUnit,
  MUSTER_MAX_BATCH,
  MUSTER_REFUSAL_TEXT,
  UNIT_HEADLINE_KEYS,
  UNIT_RATING_KEYS,
  UNIT_STAT_EXPLAINERS,
  UNIT_STAT_LABELS,
  UNIT_TIER_LABELS,
  BUILDING_CATALOG,
  findUnit,
  groundAffinityRows,
  modifierRow,
  modificationsForUnit,
  unitRules,
  type UnitOption,
  type UnitSpec,
} from '@frontline/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { UnitCard } from './UnitCard';
import { splitResistances } from './UnitDamage';
import { ruleTone, walksAlways } from './rules';

/**
 * The marks band, and the one thing about it a class list cannot prove (maintainer request, 2026-09-08).
 *
 * Two claims, and they failed in different ways during the work:
 *
 * 1. **Every mark is on the card.** The band printed two and counted the rest into a `+N`, which
 *    hid exactly what a player opens a roster to compare.
 * 2. **A rule that takes something away is red.** This one shipped green in the browser with the
 *    chip's class list perfectly correct: `UnitOptionSchema.rules` is `{ id, label, description }`,
 *    so zod strips `tone` on the way in and `ruleTone` was reading a field that never arrived.
 *
 * The second is why the fixture below is built the way the *wire* builds it, `tone` stripped, and
 * why the assertion is on the painted colour rather than on the props: a card handed a tone it
 * would never receive in the game proves nothing about the game.
 */

/** One roster row, exactly as `api.ts` shapes it: no `tone`, because the schema does not carry one. */
function optionFor(spec: UnitSpec): UnitOption {
  return {
    id: spec.id,
    name: spec.name,
    tier: spec.tier,
    blurb: spec.blurb,
    musteredAt: spec.musteredAt,
    unique: spec.unique,
    stats: spec.stats,
    // The shared rows the roster sends (`units/ground-tags.ts`), so the test draws what it draws.
    modifiers: spec.modifiers.map((id) =>
      modifierRow(id, { golden: spec.goldenModifiers?.includes(id) === true }),
    ),
    rules: unitRules(spec).map((rule) => ({
      id: rule.id,
      label: rule.label,
      description: rule.description,
    })),
    affinities: groundAffinityRows(spec),
    cost: spec.cost,
    musterSeconds: spec.musterSeconds,
    unitSlots: spec.unitSlots,
    doorLevel: null,
    doorSteps: [],
    unlocked: true,
    missing: [],
    owned: 0,
    slots: [0, 1, 2].map((index) => ({
      upgradeId: null,
      name: `Slot ${index + 1}`,
      rarity: null,
      effect: {},
    })),
    eligible: modificationsForUnit(spec.id).map((card) => card.id),
  };
}

/** `UpgradeSlots` inside the card opens a mutation, so the card needs a client to render at all. */
function draw(node: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {/* A card's brackets are doors to the Scrapyard (2026-09-16), so the tree needs a router. */}
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const colossus = findUnit('the_colossus');
const ironsides = findUnit('ironsides');

describe('the marks band', () => {
  it('prints every rule, modifier and characteristic, and never a "+N"', () => {
    expect(colossus, 'the catalogue must still ship a Colossus').toBeDefined();
    const option = optionFor(colossus as UnitSpec);
    const total = option.rules.length + option.modifiers.length + option.affinities.length;
    // The precondition: a unit with two marks would pass this against the old two-and-a-chip band.
    expect(total, 'the widest unit must carry more marks than the old band showed').toBeGreaterThan(
      2,
    );

    draw(<UnitCard unit={option} garrisoned={0} abroad={0} />);
    const band = screen.getByTestId(`marks-${option.id}`);
    // The greyed tags a held place could still grant are drawn too (the Junkyard's SQUASH since
    // 2026-10-19), and are not the sheet's own.
    const own = within(band)
      .getAllByRole('listitem')
      .filter((item) => item.querySelector('[data-locked]') === null);
    expect(own).toHaveLength(total);
    expect(band.textContent).not.toMatch(/\+\d/);

    for (const rule of option.rules) expect(within(band).getByText(rule.label)).toBeInTheDocument();
    for (const modifier of option.modifiers) {
      expect(within(band).getByText(modifier.label)).toBeInTheDocument();
    }
    for (const affinity of option.affinities) {
      expect(within(band).getByText(affinity.label)).toBeInTheDocument();
    }
  });

  // Gold for a rule since 2026-10-19 (every tag that is not about the ground), red for a cost.
  it('draws a rule that takes something away in oxblood, and one that gives in gold', () => {
    const walker = optionFor(colossus as UnitSpec);
    const shield = optionFor(ironsides as UnitSpec);
    const negative = walker.rules.find((rule) => ruleTone(rule) === 'negative');
    const positive = shield.rules.find((rule) => ruleTone(rule) === 'positive');
    expect(negative, 'the Colossus must carry a rule it cannot do').toBeDefined();
    expect(positive, 'the Ironsides must carry a rule they can').toBeDefined();

    const { unmount } = draw(<UnitCard unit={walker} garrisoned={0} abroad={0} />);
    const red = screen.getByText((negative as { label: string }).label);
    expect(red.className).toContain('oxblood');
    expect(red.className).not.toContain('ember');
    unmount();

    draw(<UnitCard unit={shield} garrisoned={0} abroad={0} />);
    const gold = screen.getByText((positive as { label: string }).label);
    expect(gold.className).toContain('ember');
    expect(gold.className).not.toContain('oxblood');
  });
});

/**
 * Gold, then blue, then red (maintainer, 2026-09-26), read off the painted chips of every unit in
 * the catalogue rather than off the props, because the order is decided by tone and the tone of a
 * rule only exists after `ruleTone` has looked it up.
 */
describe('the line under the name', () => {
  // Maintainer, 2026-10-17: the tier alone; where a unit is trained left the card.
  it('prints the tier and not the structure it is mustered at', () => {
    const shield = optionFor(ironsides as UnitSpec);
    draw(<UnitCard unit={shield} garrisoned={0} abroad={0} />);
    const name = screen.getAllByText(shield.name)[0]!;
    const line = name.nextElementSibling;
    expect(line?.textContent).toBe(UNIT_TIER_LABELS[shield.tier]);
    expect(line?.textContent).not.toContain(BUILDING_CATALOG[shield.musteredAt].name);
  });
});

describe('the order of the marks band', () => {
  // Maintainer, 2026-10-17 and 2026-10-19: gold first (the signature, the rules, every tag not
  // about the ground), then blue (ground advantages), then red, and the greyed tags last.
  const RANK = ['ember', 'hextech', 'oxblood'] as const;
  const rankOf = (chip: Element | null): number =>
    chip?.getAttribute('data-locked') === 'yes'
      ? RANK.length
      : RANK.findIndex((ink) => chip?.className.includes(`border-${ink}`));

  it('draws gold first, then blue, then red, and the greyed tags last, on every unit', () => {
    let mixed = 0;
    for (const spec of UNIT_CATALOG) {
      const option = optionFor(spec);
      const { unmount } = draw(<UnitCard unit={option} garrisoned={0} abroad={0} />);
      const chips = within(screen.getByTestId(`marks-${option.id}`))
        .queryAllByRole('listitem')
        .map((item) => rankOf(item.querySelector('[class*="border-"]')));
      expect(chips, `${spec.id}: a chip with no colour this test knows`).not.toContain(-1);
      expect(chips, spec.id).toEqual([...chips].sort((a, b) => a - b));
      if (new Set(chips).size > 1) mixed += 1;
      unmount();
    }
    // Not vacuous: plenty of units carry more than one colour, so the sort is actually tested.
    expect(mixed).toBeGreaterThan(10);
  });
});

describe('walksAlways', () => {
  it('is true for the one sheet no vehicle takes, and false for a unit that fits', () => {
    expect(walksAlways('the_colossus')).toBe(true);
    expect(walksAlways('razors')).toBe(false);
    // A unit id the catalogue has never heard of is a unit with legs, not a refusal.
    expect(walksAlways('nobody')).toBe(false);
  });
});

/**
 * The locked box on the face of the card (maintainer pass, 2026-09-09).
 *
 * It joined every clause into one string and cut it at two lines, which is a cut that lands
 * wherever the line happens to end: the Abomination read `hold the Mad Scientist'…` and the
 * Colossus the same. Two clauses and a count of the rest is the same height, says how much is
 * hidden, and cannot cut a word in half. The whole list is still on the hover.
 */
describe('a locked unit on the roster', () => {
  const muster = {
    resources: { caps: 0, supplies: 0, oil: 0, scrap: 0, highQualityMetal: 0, planks: 0 },
    spare: 10,
    discountPercent: 0,
    veteranPercent: 0,
    suppliesPercent: 0,
    speedPercent: 0,
    pending: false,
    onMuster: () => {},
  };

  const shut = (missing: readonly string[]): UnitOption => ({
    ...optionFor(colossus as UnitSpec),
    unlocked: false,
    missing: [...missing],
  });

  it('names two clauses and counts the rest, rather than cutting the list mid-word', () => {
    const clauses = [
      'The Abomination Blueprint',
      'The Lab at level 16',
      'The Infirmary at level 12',
      "hold the Mad Scientist's Notes",
    ];
    draw(<UnitCard unit={shut(clauses)} garrisoned={0} abroad={0} muster={muster} />);

    const box = screen.getByTestId(`action-${(colossus as UnitSpec).id}`);
    expect(box.textContent).toContain(clauses[0]);
    expect(box.textContent).toContain(clauses[1]);
    expect(box.textContent).toContain('2 more');
    // The clauses that are only on the hover are not half-printed on the card.
    expect(box.textContent).not.toContain(clauses[2]);
    expect(box.textContent).not.toContain('Mad Scientist');
  });

  it('prints both clauses plainly when there is nothing left to count', () => {
    draw(
      <UnitCard
        unit={shut(['The Lab at level 4', 'The Nexus at level 6'])}

        garrisoned={0}
        abroad={0}
        muster={muster}
      />,
    );

    const box = screen.getByTestId(`action-${(colossus as UnitSpec).id}`);
    expect(box.textContent).toContain('The Lab at level 4 · The Nexus at level 6');
    expect(box.textContent).not.toMatch(/\d+ more/);
  });
});

/**
 * The count over the picture (maintainer request, 2026-09-15).
 *
 * `12 +6` read as a sum for the player to do rather than as a force split between home and a
 * fight, so the fight count is written after a slash and it is the only orange thing in the badge.
 * The hover is the one place the number says what it is, and it is unchanged.
 */
describe('a Combine sheet', () => {
  /**
   * Nothing of theirs sleeps in the player's beds and nothing of theirs carries anything home,
   * so the slot count and the loot chip are two numbers about the player printed on a card that
   * is about the enemy (maintainer, 2026-09-21).
   */
  it('leaves the slot count and the loot chip off', () => {
    const unit = optionFor(ironsides!);
    draw(<UnitCard unit={unit} garrisoned={0} abroad={0} enemy />);
    const card = screen.getByTestId(`unit-${unit.id}`);
    expect(card).toHaveTextContent('The Combine');
    expect(card).not.toHaveTextContent(/\bslots?\b/i);
    expect(screen.queryByTestId(`unit-slots-${unit.id}`)).toBeNull();
    expect(card.querySelector('[data-tip^="Loot slots"]')).toBeNull();
    // The dossier behind the name keeps the tier and drops the slots with it.
    fireEvent.focus(within(card).getByRole('button', { name: unit.name }));
    const dossier = screen.getByRole('tooltip');
    expect(dossier).toHaveTextContent(UNIT_TIER_LABELS[unit.tier]);
    expect(dossier).not.toHaveTextContent(/unit slots?/i);
  });

  it('keeps both on a sheet the player can muster', () => {
    const unit = optionFor(ironsides!);
    draw(<UnitCard unit={unit} garrisoned={0} abroad={0} />);
    const card = screen.getByTestId(`unit-${unit.id}`);
    // The slots in their own box between the bonuses and the loot (maintainer, 2026-09-27).
    const slots = screen.getByTestId(`unit-slots-${unit.id}`);
    expect(slots).toHaveTextContent(String(unit.unitSlots));
    const loot = card.querySelector('[data-tip^="Loot slots"]');
    expect(loot).not.toBeNull();
    expect(slots.compareDocumentPosition(loot!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(
      0,
    );
  });
});

describe('the sheet', () => {
  /**
   * The two figures have no hover (maintainer, 2026-09-21): a damage or hit-point count explains
   * itself, and a card where every word is a question is a card nobody hovers. The ratings keep
   * theirs, with the maintainer's copy behind each.
   */
  it('puts a hover on every rating and none on the two figures', () => {
    const unit = optionFor(ironsides!);
    draw(<UnitCard unit={unit} garrisoned={0} abroad={0} />);
    const card = screen.getByTestId(`unit-${unit.id}`);
    for (const key of UNIT_HEADLINE_KEYS) {
      expect(within(card).queryByRole('button', { name: UNIT_STAT_LABELS[key] })).toBeNull();
    }
    for (const key of UNIT_RATING_KEYS) {
      fireEvent.focus(within(card).getByRole('button', { name: UNIT_STAT_LABELS[key] }));
      expect(screen.getByRole('tooltip')).toHaveTextContent(UNIT_STAT_EXPLAINERS[key]);
      fireEvent.blur(within(card).getByRole('button', { name: UNIT_STAT_LABELS[key] }));
    }
  });

  /**
   * Two ratings to a row, in the order the shared list gives them: stealth beside speed on the
   * first row, and morale beside intimidation on the last, since those two are the two ends of
   * one mechanic (maintainer, 2026-09-21).
   */
  it('pairs speed with stealth and morale with intimidation', () => {
    const rows: string[][] = [];
    for (let index = 0; index < UNIT_RATING_KEYS.length; index += 2) {
      rows.push(UNIT_RATING_KEYS.slice(index, index + 2).map((key) => UNIT_STAT_LABELS[key]));
    }
    expect(rows[0]).toEqual(['Speed', 'Stealth']);
    expect(rows[rows.length - 1]).toEqual(['Morale', 'Intimidation']);
  });
});

describe('the count over the picture', () => {
  const shield = ironsides as UnitSpec;

  /*
   * A crew of twelve, however they are spread.
   *
   * `owned` is what is **at home**, because a deployed unit has already left `base.army`, so the
   * fixture works backwards from the roster the badge is supposed to print. The first cut of these
   * tests passed `owned: 12` and expected `12 / 6`, which was really eighteen units and a slash
   * that read as a fraction of a number it was not part of.
   */
  const ROSTER = 12;
  const badgeFor = (abroad: number, garrisoned = 0): HTMLElement => {
    draw(
      <UnitCard
        unit={{ ...optionFor(shield), owned: ROSTER - abroad - garrisoned }}

        garrisoned={garrisoned}
        abroad={abroad}
      />,
    );
    return screen.getByTestId(`unit-count-${shield.id}`);
  };

  it('writes the count away after a slash, in brass, under one hover', () => {
    const badge = badgeFor(6);
    // Twelve in the crew, six of them at a fight: the six is a slice of the twelve, not a second
    // number added to it.
    expect(badge.textContent).toBe('12 / 6');

    const away = within(badge).getByText('6');
    expect(away.className).toContain('brass');
    // The slash is punctuation between two figures, so the brass is the count and nothing else.
    expect(within(badge).getByText('/').className).not.toContain('brass');
    expect(away.closest('[data-tip]')?.getAttribute('data-tip')).toBe(
      '6 outside your home district: on held ground, at a fight, on a job or on the road',
    );
  });

  it('prints the one number, with no slash, when nobody is away', () => {
    const badge = badgeFor(0);
    expect(badge.textContent).toBe('12');
    expect(badge.textContent).not.toContain('/');
  });

  it('folds held ground into the same slice as the fight', () => {
    const badge = badgeFor(6, 2);
    // `12 +2 / 6` was three figures and two colours (2026-09-28); eight of the twelve are not in
    // the home district, and that is the one thing the badge says.
    expect(badge.textContent).toBe('12 / 8');
    expect(badge.textContent).not.toContain('+');
    expect(within(badge).getByText('8').className).toContain('brass');
  });

  it('counts the gate in the total and in neither slice', () => {
    draw(
      <UnitCard
        unit={{ ...optionFor(shield), owned: ROSTER - 5 }}
        garrisoned={0}
        abroad={0}
        atGate={5}
      />,
    );
    const badge = screen.getByTestId(`unit-count-${shield.id}`);
    expect(badge.textContent).toBe('12');
  });
});

/**
 * The damage line, under the marks (maintainer, 2026-09-18).
 *
 * "Have the damage type be displayed on the unit, and have their weaknesses also be visible in the
 * unit type. So right below the tags make another line on each unit that has their damage type."
 *
 * Both halves were on `UnitStats` and on no screen at all, and the half that matters is the one
 * with a sign in it: `resistances` writes a resistance and a weakness into the same record, so
 * `{ blade: 25, explosive: -20 }` is two opposite facts a player would otherwise have to decode.
 * The tests below are on which side of the line a figure lands on, because getting that backwards
 * is the one defect here that still looks completely correct on screen.
 *
 * **Every sheet here is built, not borrowed.** The first cut of these asserted against whichever
 * unit in the catalogue happened to carry the shape the test wanted, and the catalogue moved under
 * them the same afternoon: the roster now has to give every unit a resistance and a weakness
 * (`battle/matchup.test.ts`), so the empty table this component still has to draw is no longer
 * something any real unit produces. A fixture off the catalogue is a test of the catalogue.
 */
describe('the damage line', () => {
  const base = findUnit('wardens') as UnitSpec;

  /** One card, with the damage table this test is about and nothing the catalogue happens to say. */
  const sheet = (
    resistances: UnitOption['stats']['resistances'],
    damageType: UnitOption['stats']['damageType'] = 'ballistic',
  ): UnitOption => {
    const option = optionFor(base);
    return { ...option, stats: { ...option.stats, damageType, resistances } };
  };

  it('names what the unit hits with, on its own line under the tags', () => {
    draw(<UnitCard unit={sheet({ blade: 25 }, 'explosive')} garrisoned={0} abroad={0} />);

    const line = screen.getByTestId(`damage-line-${base.id}`);
    expect(line.textContent).toContain('Explosive');
    expect(line.textContent).toContain('damage');

    // Under the marks rather than among them, which is the half of the ask a text assertion cannot
    // see: `compareDocumentPosition` answers `DOCUMENT_POSITION_FOLLOWING` (4) for a node drawn
    // after the one it is asked of.
    const marks = screen.getByTestId(`marks-${base.id}`);
    expect(marks.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeGreaterThan(
      0,
    );
  });

  it('files the positives under Resistances and the negatives under Weaknesses', () => {
    draw(<UnitCard unit={sheet({ blade: 25, explosive: -20 })} garrisoned={0} abroad={0} />);

    fireEvent.mouseEnter(screen.getByTestId(`resistances-${base.id}`));
    const tough = screen.getByTestId(`resistances-sheet-${base.id}`);
    expect(tough.textContent).toContain('Blade');
    expect(tough.textContent).toContain('25% less');
    // The other half of the table is not on this page, sign stripped and read as a resistance.
    expect(tough.textContent).not.toContain('Explosive');

    fireEvent.mouseEnter(screen.getByTestId(`weaknesses-${base.id}`));
    const soft = screen.getByTestId(`weaknesses-sheet-${base.id}`);
    expect(soft.textContent).toContain('Explosive');
    expect(soft.textContent).toContain('20% more');
    expect(soft.textContent).not.toContain('Blade');
  });

  it('answers the question rather than opening an empty panel when the table is bare', () => {
    draw(<UnitCard unit={sheet({})} garrisoned={0} abroad={0} />);

    fireEvent.mouseEnter(screen.getByTestId(`weaknesses-${base.id}`));
    const soft = screen.getByTestId(`weaknesses-sheet-${base.id}`);
    expect(soft.textContent).toContain('Nothing lands on them harder');
    expect(soft.textContent).not.toMatch(/\d+%/);

    fireEvent.mouseEnter(screen.getByTestId(`resistances-${base.id}`));
    const tough = screen.getByTestId(`resistances-sheet-${base.id}`);
    expect(tough.textContent).toContain('Every type lands in full');
    expect(tough.textContent).not.toMatch(/\d+%/);
  });

  it('colours the word only when there is a table behind it', () => {
    const { unmount } = draw(
      <UnitCard unit={sheet({ explosive: -20 })} garrisoned={0} abroad={0} />,
    );
    const loud = screen.getByTestId(`weaknesses-${base.id}`).firstElementChild as HTMLElement;
    expect(loud.className).toContain('oxblood');
    unmount();

    // Greyed, not coloured: an oxblood **Weaknesses** on a unit nothing is strong against sends a
    // player to a page with nothing on it.
    draw(<UnitCard unit={sheet({})} garrisoned={0} abroad={0} />);
    const quiet = screen.getByTestId(`weaknesses-${base.id}`).firstElementChild as HTMLElement;
    expect(quiet.className).not.toContain('oxblood');
    expect(quiet.className).toContain('ink-400');
  });
});

describe('splitResistances', () => {
  it('reads the sign, and leaves a zero out of both lists', () => {
    // A zero is a type this unit has nothing to say about, not a resistance of nothing.
    const split = splitResistances({ blade: 40, explosive: -15, energy: 0 });
    expect(split.resistance).toEqual([{ type: 'blade', points: 40 }]);
    expect(split.weakness).toEqual([{ type: 'explosive', points: 15 }]);
  });

  it('walks the damage types in catalogue order, whatever order the sheet was written in', () => {
    // `the_loose_end` writes its weakness first; two cards listing the same two types in
    // different orders is a table nobody can compare across a roster.
    const split = splitResistances({ energy: 20, blade: 30 });
    expect(split.resistance.map((line) => line.type)).toEqual(['blade', 'energy']);
  });

  it('prints what the fight will use, not what the sheet was allowed to say', () => {
    // The Abomination is written at `chemical: 100` and the engine gives it 85 (`MAX_RESISTANCE`).
    // A card printing the 100 promises a player a fight that cannot happen.
    const split = splitResistances({ chemical: 100, blade: -80 });
    expect(split.resistance).toEqual([{ type: 'chemical', points: 85 }]);
    // And the floor at the other end: `MIN_RESISTANCE` is -60, so -80 lands as 60% more.
    expect(split.weakness).toEqual([{ type: 'blade', points: 60 }]);
  });
});

/**
 * §E: a carrier has no fighting numbers until the crew has the programme (maintainer,
 * 2026-09-19).
 *
 * "Have a lock on the carriers' vitality and damage, and have it say that you need to research
 * the equivalent programme that makes the fighters carry when you hover over it."
 *
 * The figures are *replaced* rather than greyed, and that is the point rather than a styling
 * choice: a dimmed 60 still reads as "sixty, dimmed", and until `carriers_fight` is finished
 * there is no answer at all. A Scavenger is never put in a line, never draws fire and deals
 * nothing, so printing hit points and damage is the sheet quoting a fight the unit is not
 * allowed in.
 */
describe('the lock on a carrier’s fighting numbers', () => {
  const carrier = UNIT_CATALOG.find((one) => !isCombatUnit(one));
  const fighter = UNIT_CATALOG.find((one) => isCombatUnit(one));

  it('has a carrier and a fighter in the catalogue to compare', () => {
    expect(carrier, 'no non-combat unit to test the lock on').toBeDefined();
    expect(fighter).toBeDefined();
  });

  it('locks both headline figures on a carrier, for a crew without the programme', () => {
    if (!carrier) throw new Error('no carrier');
    draw(<UnitCard unit={optionFor(carrier)} garrisoned={0} abroad={0} carriersFight={false} />);
    // Damage and Hit Points: the two headline figures, both behind the lock.
    expect(screen.getAllByTestId('carrier-combat-locked')).toHaveLength(2);
    expect(screen.queryByText(String(carrier.stats.vitality))).toBeNull();
  });

  it('names the programme that opens them', () => {
    if (!carrier) throw new Error('no carrier');
    draw(<UnitCard unit={optionFor(carrier)} garrisoned={0} abroad={0} carriersFight={false} />);
    // The hover's own label, which is what a reader gets before opening anything.
    expect(
      screen.getAllByLabelText(/Everybody Fights/).length,
      'the lock does not say what would unlock it',
    ).toBeGreaterThan(0);
  });

  it('prints them once the crew has it', () => {
    if (!carrier) throw new Error('no carrier');
    draw(<UnitCard unit={optionFor(carrier)} garrisoned={0} abroad={0} carriersFight />);
    expect(screen.queryByTestId('carrier-combat-locked')).toBeNull();
    expect(screen.getByText(String(carrier.stats.vitality))).toBeInTheDocument();
  });

  it('never locks a unit that fights, whichever way the flag is set', () => {
    if (!fighter) throw new Error('no fighter');
    for (const bought of [false, true]) {
      const view = draw(
        <UnitCard unit={optionFor(fighter)} garrisoned={0} abroad={0} carriersFight={bought} />,
      );
      expect(screen.queryByTestId('carrier-combat-locked'), `carriersFight=${bought}`).toBeNull();
      view.unmount();
    }
  });
});

/**
 * The ground's own ceiling on a unit (`UnitOption.room`, 2026-10-06): fifty Death Cloaks a
 * Mausoleum. **Max** is the smaller of what the crew can afford and house and what the tombs allow,
 * so it can never offer a batch the route then refuses as `at_the_cap`.
 */
describe('a unit the ground caps', () => {
  const rich = {
    resources: {
      caps: 1e9,
      supplies: 1e9,
      oil: 1e9,
      scrap: 1e9,
      highQualityMetal: 1e9,
      planks: 1e9,
    },
    spare: 300,
    discountPercent: 0,
    veteranPercent: 0,
    suppliesPercent: 0,
    speedPercent: 0,
    pending: false,
    onMuster: () => {},
  };
  const cloaks = findUnit('death_cloaks') as UnitSpec;

  it('lets Max go no further than the room the tombs leave', () => {
    draw(
      <UnitCard
        unit={{ ...optionFor(cloaks), unlocked: true, missing: [], room: 7 }}
        garrisoned={0}
        abroad={0}
        muster={rich}
      />,
    );
    fireEvent.click(screen.getByTestId(`max-${cloaks.id}`));
    expect(screen.getByTestId(`count-${cloaks.id}`)).toHaveValue('7');
  });

  /** Bug pass, 2026-10-06: Max wrote the figure once and went on asking for it after a muster. */
  it('keeps Max at the most there is room for as that falls, until a number is typed', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // The whole tree each time: a rerender replaces what `draw` wraps the card in.
    const card = (room: number) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <UnitCard
            unit={{ ...optionFor(cloaks), unlocked: true, missing: [], room }}
            garrisoned={0}
            abroad={0}
            muster={rich}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const view = render(card(7));
    fireEvent.click(screen.getByTestId(`max-${cloaks.id}`));
    expect(screen.getByTestId(`count-${cloaks.id}`)).toHaveValue('7');
    // A muster took four of the seven places.
    view.rerender(card(3));
    expect(screen.getByTestId(`count-${cloaks.id}`)).toHaveValue('3');
    // A typed number is the player's, and stays put.
    fireEvent.change(screen.getByTestId(`count-${cloaks.id}`), { target: { value: '2' } });
    fireEvent.blur(screen.getByTestId(`count-${cloaks.id}`));
    view.rerender(card(1));
    expect(screen.getByTestId(`count-${cloaks.id}`)).toHaveValue('2');
  });

  it('reads the beds alone for a unit with no such ceiling', () => {
    draw(
      <UnitCard
        unit={{ ...optionFor(cloaks), unlocked: true, missing: [] }}
        garrisoned={0}
        abroad={0}
        muster={rich}
      />,
    );
    fireEvent.click(screen.getByTestId(`max-${cloaks.id}`));
    // Three hundred spare slots at three a head is a hundred, and a batch is fifty at most.
    expect(screen.getByTestId(`count-${cloaks.id}`)).toHaveValue(String(MUSTER_MAX_BATCH));
  });
});

/*
 * Muster is greyed with the reason on hover whenever the route would refuse the order (maintainer,
 * 2026-10-06), in the route's own words. Only a race gets as far as a refusal now.
 */
describe('a Muster the route would refuse', () => {
  const razors = findUnit('razors') as UnitSpec;
  const legend = UNIT_CATALOG.find((one) => one.unique) as UnitSpec;
  const base = {
    resources: {
      caps: 1e9,
      supplies: 1e9,
      oil: 1e9,
      scrap: 1e9,
      highQualityMetal: 1e9,
      planks: 1e9,
    },
    spare: 300,
    discountPercent: 0,
    veteranPercent: 0,
    suppliesPercent: 0,
    speedPercent: 0,
    pending: false,
    onMuster: () => {},
  };
  const card = (spec: UnitSpec, over: Record<string, unknown> = {}, room?: number) =>
    draw(
      <UnitCard
        unit={{
          ...optionFor(spec),
          unlocked: true,
          missing: [],
          ...(room === undefined ? {} : { room }),
        }}
        garrisoned={0}
        abroad={0}
        muster={{ ...base, ...over }}
      />,
    );
  const button = (spec: UnitSpec) => screen.getByTestId(`muster-${spec.id}`);

  it('goes when nothing is in the way', () => {
    card(razors);
    expect(button(razors)).toBeEnabled();
    expect(button(razors)).not.toHaveAttribute('data-tip');
  });

  for (const [why, over, words] of [
    ['the bench is full', { benchFull: true }, MUSTER_REFUSAL_TEXT.queue_full],
    ['there are no beds', { spare: 0 }, MUSTER_REFUSAL_TEXT.no_unit_slots],
    ['the stores are short', { resources: {} }, MUSTER_REFUSAL_TEXT.cannot_afford],
  ] as const) {
    it(`is greyed, and says why, when ${why}`, () => {
      card(razors, over);
      expect(button(razors)).toBeDisabled();
      expect(button(razors)).toHaveAttribute('data-tip', words);
    });
  }

  it('is greyed for a second one-of-a-kind, testing mode or not', () => {
    card(legend, { held: 1, waived: true });
    expect(button(legend)).toHaveAttribute('data-tip', MUSTER_REFUSAL_TEXT.already_have_one);
  });

  it('is greyed past the ceiling the held ground sets', () => {
    card(razors, {}, 0);
    expect(button(razors)).toHaveAttribute('data-tip', MUSTER_REFUSAL_TEXT.at_the_cap);
  });

  it('goes in testing mode past the gates it waives', () => {
    card(razors, { spare: 0, resources: {}, waived: true });
    expect(button(razors)).toBeEnabled();
  });

  // The bench is five places in testing mode too (maintainer, 2026-10-08).
  it('is greyed on a full bench, testing mode or not', () => {
    card(razors, { benchFull: true, waived: true });
    expect(button(razors)).toHaveAttribute('data-tip', MUSTER_REFUSAL_TEXT.queue_full);
  });
});
