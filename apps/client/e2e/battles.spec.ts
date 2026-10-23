import { expect, test } from '@playwright/test';
import {
  COMBINE_LEADERS,
  effectiveStats,
  findUnit,
  fleetCapacity,
  labelText,
  noTerritoryEffects,
  type StatKey,
} from '@frontline/shared';
import { battles, districtDetailFor, lateGame } from './fixtures';
import {
  growPastTheFold,
  expectNoImagesClipped,
  expectNothingClippedVertically,
  installApi,
  settleFonts,
} from './harness';

test.use({ viewport: { width: 1280, height: 800 } });

/**
 * The Battles page (§A4, battle rework), through the browser.
 *
 * The unit tests already pin the rules. What only a browser can answer is whether the screen a
 * player actually gets **says** what the rules mean: that a fight you called and a fight you are
 * defending read as different things, that an enemy force you cannot count reads as unknown rather
 * than as zero, and that the report is a document somebody would read rather than a wall of
 * numbers. All three are things a green unit suite has shipped wrong before.
 *
 * The page is a list and a detail now, so the browser is also the only place that can say the two
 * halves agree: picking a row has to change what the detail is about.
 */

test('the list scans, and opening a fight says what is on the ground', async ({ page }) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles');

  await expect(page.getByRole('heading', { name: 'Battles' })).toBeVisible();
  // The infamy counter that stood in the title bar is gone (maintainer, 2026-09-28).
  await expect(page.getByTestId('board-infamy')).toHaveCount(0);

  const coming = page.getByTestId('coming-battles');
  await expect(coming.getByText('Kessler Press')).toBeVisible();
  await expect(coming.getByText('The Bonefield')).toBeVisible();

  // The first fight opens by default, so the page never lands on an empty column.
  const mine = battles.coming[0]!;
  const detail = page.getByTestId(`battle-detail-${mine.battle.id}`);
  await expect(detail).toBeVisible();

  // The board's own request: what you have there, unit by unit, rather than one unit count.
  const forces = page.getByTestId('battle-forces');
  for (const unitId of Object.keys(mine.muster!.army)) {
    await expect(forces.getByTestId(`force-${unitId}`)).toBeVisible();
  }

  /*
   * §A4: the location characteristics, on the fight, with their tiers.
   *
   * They decide a real share of every outcome and this screen said nothing about any of them: a
   * player could only learn that the Press is Crammed by walking into the district, opening the
   * location and remembering. Read off the fixture's own battlefield rather than typed, so the row
   * is asserted against what the server would send rather than against four words in this file.
   */
  const row = detail.getByTestId('battle-characteristics');
  await expect(row).toContainText('Characteristics');
  expect(mine.battlefield.labels.length, 'the fixture must carry some').toBeGreaterThan(1);
  for (const label of mine.battlefield.labels) {
    const chip = row.getByTestId(`label-${label.id}`);
    await expect(chip, label.id).toHaveText(labelText(label));
    await expect(chip, label.id).toHaveAttribute('data-tier', String(label.tier));
  }
  /*
   * The row's own shot, taken before anything is hovered.
   *
   * Order matters here: `hover()` scrolls its target into view, and the detail column is a
   * scroller taller than the frame, so a shot taken after the hover below is a shot of a pane
   * scrolled past its own heading. That is an artefact of the test rather than of the layout, and
   * it is exactly the kind of thing a screenshot gate goes on to enshrine.
   */
  await settleFonts(page);
  await page.screenshot({ path: 'e2e-out/battles-characteristics.png' });

  /*
   * The forecast, which is the number a player most needs before committing anybody.
   *
   * It runs `battle/forecast.ts` against the ground the fight will actually happen on, which is why
   * `BattleView` carries a battlefield at all. The feature existed and was tested for a long time
   * while being wired only into the garrison picker, where there is never an enemy: computed,
   * correct, and on no screen anybody could reach.
   */
  const odds = detail.getByTestId('battle-odds');
  await expect(odds).toBeVisible();
  await expect(odds).toContainText('runs of the real thing');
  await expect(odds).toContainText('%');

  /*
   * §A4: hovering a unit in the muster says what it will fight as *here*.
   *
   * The row above says the Press is Crammed II and Wet II. This is the other half: what those cost
   * a Sniper and what they buy a Razor, from `battle/effects.ts`, which is the function the fight
   * itself runs. A player could read both halves before and had no way to put them together.
   *
   * The expectation is computed rather than typed, and the assertion demands a *difference*: a card
   * that quietly printed the sheet twice would satisfy every "is it visible" check ever written.
   */
  const unitId = 'razors';
  const spec = findUnit(unitId)!;
  const effective = effectiveStats(
    spec,
    mine.battlefield,
    { defending: mine.side === 'defender', outnumbered: 0 },
    noTerritoryEffects(),
  );
  const key: StatKey = 'offense';
  const here = Math.round(effective.offense);
  expect(here, 'the ground must actually move this unit, or the gate proves nothing').not.toEqual(
    spec.stats[key],
  );

  await forces.getByTestId(`force-${unitId}`).hover();
  const sheetRow = page.getByTestId(`effective-${unitId}-${key}`);
  await expect(sheetRow).toBeVisible();
  await expect(sheetRow).toContainText(String(spec.stats[key]));
  await expect(sheetRow).toContainText(String(here));
  // And the reason it moved, in the words the report uses.
  await expect(page.getByTestId(`effective-${unitId}`)).toBeVisible();

  await page.screenshot({ path: 'e2e-out/battles-effective.png' });
  await page.mouse.move(0, 0);
  await expect(sheetRow).toBeHidden();

  // The one they are defending: the other side is running dark, so it says so rather than "0".
  const theirs = battles.coming[1]!;
  await page.getByTestId(`battle-${theirs.battle.id}`).click();
  const other = page.getByTestId(`battle-detail-${theirs.battle.id}`);
  await expect(other).toBeVisible();
  await expect(other.getByText('Unknown')).toBeVisible();
  await expect(other.getByText('Nothing. They are running dark.')).toBeVisible();

  // ...and with nothing counted there is no forecast, rather than a confident number built on air.
  await expect(other.getByTestId('odds-none')).toBeVisible();

  await settleFonts(page);
  /*
   * The fold taken out of the way first.
   *
   * This screen's scroll lives inside the sheet, and the fold of a scroller cuts its last row by
   * design: the detail column is taller than a laptop and is meant to be. Growing the viewport to
   * the height of the content is what lets the sweep measure the *layout* rather than how far down
   * the page happened to be, and it is what the market's and the district's sweeps already do.
   */
  await page.setViewportSize({ width: 1280, height: 2000 });
  await settleFonts(page);
  await expectNothingClippedVertically(page, '[data-testid="coming-battles"]');
  await expectNothingClippedVertically(page, '[data-testid="name-buys"]');
  await expectNoImagesClipped(page, 'main section');
  await page.screenshot({ path: 'e2e-out/battles-board.png', fullPage: true });
});

/**
 * §D7: what a name buys, and what it refuses to sell.
 *
 * The fixture's crew has finished no research and has one officer, so most of the shelf is on the
 * table only in the sense of being visible. That is the state worth pinning: a boost you cannot see
 * is a boost you never go and earn.
 */
test('the boost picker prices one fight, and says who has not offered the rest', async ({
  page,
}) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles');

  const buys = page.getByTestId('name-buys');
  await expect(buys).toBeVisible();
  await expect(page.getByTestId('buy-boost')).toBeDisabled();

  await page.getByTestId('boost-picker').click();
  const open = battles.coming[0]!.boosts.find((option) => option.available)!;
  const shut = battles.coming[0]!.boosts.find((option) => !option.available)!;
  await expect(page.getByRole('option', { name: new RegExp(open.name) })).toBeVisible();
  await expect(page.getByRole('option', { name: new RegExp(shut.name) })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await page.getByRole('option', { name: new RegExp(open.name) }).click();
  await expect(buys.getByText(open.effect)).toBeVisible();
  await expect(page.getByTestId('buy-boost')).toBeEnabled();

  await settleFonts(page);
  // Past the fold before sweeping. The Upcoming tab is one fixed frame now, so the detail column
  // is a scroller and the boost panel sits at the bottom of it: a scroller cutting its last row is
  // the fold's doing rather than the layout's, exactly as in the gate test below.
  await growPastTheFold(page);
  await expectNothingClippedVertically(page, '[data-testid="name-buys"]');
  await page.screenshot({ path: 'e2e-out/battles-boost.png', fullPage: true });
});

/**
 * Burning a name asks first, and then it is done (maintainer request, 2026-09-12).
 *
 * A name cannot be swapped, cleared or refunded, and the infamy is gone the moment the request
 * lands, so the only thing between a misclick on a drop-down and a rank's worth of points is the
 * question. Cancelling it must spend nothing and leave the fight as it was.
 */
test('asks before it burns a name, and takes nothing when the answer is no', async ({ page }) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles');

  const open = battles.coming[0]!.boosts.find((option) => option.available && !option.held)!;
  await page.getByTestId('boost-picker').click();
  await page.getByRole('option', { name: new RegExp(open.name) }).click();

  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/battles/boost')) sent.push(request.postData() ?? '');
  });

  await page.getByTestId('buy-boost').click();
  const asking = page.getByTestId('confirm-boost');
  await expect(asking).toBeVisible();
  // The price and the name are both in the question: it is the last place either is readable.
  await expect(asking).toContainText(open.name);
  await expect(asking).toContainText(open.cost.toLocaleString());
  await expect(asking).toContainText(/cannot be swapped, cleared or refunded/i);

  await page.getByTestId('confirm-boost-no').click();
  await expect(asking).toHaveCount(0);
  expect(sent, 'a cancelled question still sent the request').toEqual([]);

  await page.getByTestId('buy-boost').click();
  await page.getByTestId('confirm-boost-yes').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toContain(open.id);
});

/**
 * One name to a fight, and the screen says so rather than offering a second.
 *
 * The fixture's board is served with the name already burned, which is the state a player is in
 * for the rest of the fight: the picker is shut, the button is dead, and the note names the rule.
 */
test('locks the picker once the fight has its name', async ({ page }) => {
  const open = battles.coming[0]!.boosts.find((option) => option.available && !option.held)!;
  await installApi(page, lateGame);
  await page.route('**/api/battles', (route) =>
    route.fulfill({
      json: {
        ...battles,
        coming: battles.coming.map((view, index) =>
          index === 0 ? { ...view, boostIds: [open.id], boostSlots: 1 } : view,
        ),
      },
    }),
  );
  await page.goto('/game/battles');

  const buys = page.getByTestId('name-buys');
  await expect(buys.getByTestId('boost-bought')).toContainText(open.name);
  await expect(page.getByTestId('buy-boost')).toBeDisabled();
  await expect(buys).toContainText('This fight has its name');
  // And nothing offering to undo it: a burned name is not a thing the screen can take back.
  await expect(buys.getByRole('button', { name: /clear|swap|refund/i })).toHaveCount(0);
});

/** The reports and your own ground are behind the switch now, so the switch has to work. */
test('the tabs move between what is coming, what came back and what you hold', async ({ page }) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles');

  await page.getByTestId('battles-tab-reports').click();
  await expect(page.getByTestId('battle-reports')).toBeVisible();
  // A won attack reads as a win, as the report it opens does (bug pass, 2026-10-06).
  await expect(page.getByTestId('read-fight-3')).toContainText('Won');

  await page.getByTestId('battles-tab-ground').click();
  await expect(page.getByTestId('structures')).toBeVisible();
  // The gate's level and its raw points of defence (maintainer, 2026-10-15), and nothing against
  // spies (maintainer, 2026-10-01).
  const gate = page.getByTestId('gate-defence');
  await expect(gate).toContainText('Toughness');
  await expect(gate).toContainText(/\+[\d.]+ points/);
  await expect(gate).not.toContainText(/spies|%/i);
  await page.screenshot({ path: 'e2e-out/battles-gate-block.png' });

  await page.getByTestId('battles-tab-coming').click();
  await expect(page.getByTestId('coming-battles')).toBeVisible();
});

/**
 * Picking another fight starts that fight's page at the top of it.
 *
 * The detail is the only scrolling region on this screen and it used to keep its offset across a
 * change of subject, so a player who had scrolled to the boost on one fight and then pressed
 * another row landed halfway down the new one, with the ground, the odds and the leader above the
 * fold. Nothing about the screen said anything had moved.
 *
 * Driven by setting `scrollTop` rather than by a wheel gesture: the pane is the third scroller on
 * the page and a wheel lands on whatever is under the pointer, which made the same assertion pass
 * against a pane that had never scrolled at all.
 */
test('opening another fight scrolls its page back to the top', async ({ page }) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles');
  await expect(page.getByTestId('coming-battles')).toBeVisible();

  const pane = page.getByTestId('battle-detail-pane');
  const scrollTop = () => pane.evaluate((el) => Math.round(el.scrollTop));
  await pane.evaluate((el) => {
    el.scrollTop = 400;
  });
  // The control: a pane that cannot scroll would make the assertion below vacuous.
  expect(await scrollTop(), 'the detail pane did not scroll, so this proves nothing').toBe(400);

  const other = battles.coming.find((view) => view.side === 'defender')!.battle.id;
  await page.getByTestId(`battle-${other}`).click();
  await expect(page.getByTestId(`battle-detail-${other}`)).toBeVisible();
  expect(await scrollTop(), 'the new fight opened part-way down its own page').toBe(0);
});

/**
 * A receipt takes you to **that** report, not to the pile of them (maintainer request, 2026-09-15).
 *
 * The bell named a fight and then landed the player on a screen listing every fight they had ever
 * had, with the one it was about somewhere in the list. A crew that fights twice in an evening
 * cannot tell which row the bell was for. The notification links at `?report=<battleId>` now, and
 * arriving that way opens the Reports tab with that fight's report already up.
 *
 * `fight-4` rather than `fight-3`, and that is the half that has teeth: `fight-3` is the first row
 * in the list, so a page that opened whatever was at the top would pass against it and fail here.
 * The two also draw different modals (fight-4 is redacted, so it is the silent one), which is what
 * lets this assert *which* report came up rather than only that one did.
 */
test('a battle report link opens that fight’s report, not just the reports list', async ({
  page,
}) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles?report=fight-4');

  // The tab followed the link rather than opening on what is coming.
  await expect(page.getByTestId('battle-reports')).toBeVisible();
  // fight-4's own modal, and not fight-3's, which is the row a naive open would have picked.
  await expect(page.getByTestId('battle-report-silent')).toBeVisible();
  await expect(page.getByTestId('battle-report')).toHaveCount(0);

  // The query is spent, so closing it does not put the modal back up on the next poll.
  await expect.poll(() => new URL(page.url()).search).not.toContain('report=');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('battle-report-silent')).toHaveCount(0);
});

test('a report reads as a document, and a silent one says so instead of showing an empty table', async ({
  page,
}) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles');

  await page.getByTestId('battles-tab-reports').click();
  await page.getByTestId('read-fight-3').click();
  const report = page.getByTestId('battle-report');
  await expect(report).toBeVisible();
  // The header states the outcome, the ground and how long it took (a one-round rout and a
  // five-round grind must not read the same), and the headline says what became of the ground.
  await expect(report.getByText('Won · Ninth Street Pawn · 5 rounds')).toBeVisible();
  await expect(report.getByRole('heading', { name: 'Ninth Street Pawn is yours' })).toBeVisible();
  // Final figures, not a story (maintainer, 2026-09-28): no round-by-round log on the sheet.
  await expect(page.getByRole('dialog').getByText(/^Round 4:/)).toHaveCount(0);
  // The outcome row: the ground, the infamy, the spoils and the rounds, each behind a drawn icon
  // that says what it means on the hover.
  const outcome = page.getByTestId('report-outcome');
  await expect(outcome).toContainText('Captured');
  await expect(outcome).toContainText('Spoils');
  await expect(outcome.getByTestId('report-glyph-infamy')).toHaveAttribute('data-tip', /Infamy/);
  await expect(outcome.getByTestId('report-glyph-spoils')).toHaveAttribute('data-tip', /Spoils/);
  // The things the maintainer asked a report to answer, on screen at once.
  await expect(page.getByText('Snipers').first()).toBeVisible();
  await expect(page.getByText('61%')).toBeVisible();

  /*
   * The template: both ledgers carry the same rows, in the same order.
   *
   * Each row used to be written `{side.infamy > 0 && <Row/>}`, one condition per side, so the two
   * columns grew different rows and stopped lining up exactly where a reader wants to compare them.
   * On this fixture only the attacker banked infamy, took anybody on the ring or was intimidated, so under
   * the old rule this assertion fails on three separate rows.
   */
  const dialog = page.getByRole('dialog');
  const labelsOf = (tone: 'mine' | 'theirs') =>
    dialog.getByTestId(`report-side-${tone}`).locator('dl dt').allTextContents();
  const mine = (await labelsOf('mine')).map((label) => label.trim());
  expect(mine, 'the ledger lost its rows').toContain('Caught by the ring');
  expect(mine).toContain('Infamy earned');
  expect(mine).toContain('Died');
  expect(mine).toContain('Fled');
  // §D3: intimidation is settled before the first shot and was never drawn anywhere at all.
  expect(mine, 'the intimidated are still invisible').toContain('Too intimidated to fire');
  // A ring is a fight now, so what it paid is a number the report has to carry.
  expect(mine).toContain('Lost holding the ring');
  // Less the infamy row: the other side here is the looters, and infamy is a crew's name
  // (maintainer, 2026-09-30). It is the last row, so every row above it still lines up.
  expect(mine.at(-1)).toBe('Infamy earned');
  expect(
    (await labelsOf('theirs')).map((label) => label.trim()),
    'the two ledgers do not line up',
  ).toEqual(mine.slice(0, -1));

  /*
   * Each side is headed by the crew it is about, in full.
   *
   * The heading was `truncate`, and at 0.2em of tracking in a 300px column that cut every
   * full-length crew name mid-word: the fixture's own read "Yours · The Ninth Street Reclamation
   * Comp…". Measured as scroll width against client width rather than by matching the string,
   * because a truncated line's `textContent` is the whole name and reads as correct in the DOM.
   */
  const cutHeadings = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid^="report-side-"] h3')]
      .filter((heading) => heading.scrollWidth > heading.clientWidth + 1)
      .map((heading) => heading.textContent?.trim() ?? ''),
  );
  expect(cutHeadings, `a side of the report is cut: ${cutHeadings.join(' | ')}`).toEqual([]);

  // §D1: who led and what came of them. On the analysis since officers could lead, drawn nowhere.
  await expect(dialog.getByTestId('report-officer-mine')).toContainText('led, and put out 940');

  await settleFonts(page);
  /*
   * Grown past the fold before the clipping sweep.
   *
   * The sweep treats any ancestor with a non-visible `overflow-y` as a clipping edge, and it is
   * right to: it cannot tell a reader who will scroll from one who will never see the row. The
   * report's unit is a scroller, so on a short window its last table row is legitimately under the
   * fold and the sweep calls it cut. That made the gate a knife edge on this screen: the report fit
   * by a few pixels, and adding the round count, the officer line and two ledger rows put it over,
   * which is a red for growing the document rather than for cutting anything.
   */
  await growPastTheFold(page);
  await expectNothingClippedVertically(page, '[role="dialog"]');
  await page.screenshot({ path: 'e2e-out/battles-report.png', fullPage: true });

  await page.keyboard.press('Escape');
  await page.getByTestId('read-fight-4').click();
  await expect(page.getByTestId('battle-report-silent')).toBeVisible();
  await expect(page.getByText(/stayed out there/)).toBeVisible();
});

/**
 * Directive Xero's turncoats count as dead (maintainer, 2026-09-29): "Count them as dead, but show a
 * separate line just in Xero-affected reports that shows how many were turned, and add a note that
 * says these are included in the Dead count." The unit tests pin the words; this pins that the
 * line fits the document at both widths the report is read at.
 */
test('a fight under Directive Xero says how many he turned, and that Died counts them', async ({
  page,
}) => {
  const xero = COMBINE_LEADERS.find((leader) => leader.unitId === 'directive_xero')!;
  const [first, ...rest] = battles.reports;
  const analysis = first!.analysis!;
  const underHim = {
    ...analysis,
    underLeader: { name: 'Directive Xero', powerName: xero.powerName },
    turned: { razors: 3 },
    // The three are in Died, on the Razors' row, as the settler writes them.
    attacker: {
      ...analysis.attacker,
      lost: analysis.attacker.lost + 3,
      survived: analysis.attacker.survived - 3,
      units: analysis.attacker.units.map((unit) =>
        unit.unitId === 'razors'
          ? { ...unit, lost: unit.lost + 3, survived: unit.survived - 3 }
          : unit,
      ),
    },
  };
  await installApi(page, lateGame);
  await page.route('**/api/battles', (route) =>
    route.fulfill({
      json: { ...battles, reports: [{ ...first!, analysis: underHim }, ...rest] },
    }),
  );

  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/game/battles');
    await page.getByTestId('battles-tab-reports').click();
    await page.getByTestId('read-fight-3').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('report-turned')).toHaveText(
      '3 turned by Directive Xero (included in Died): 3 Razors.',
    );
    await expect(dialog.getByTestId('report-under-leader')).toContainText('Directive Xero');

    await growPastTheFold(page);
    await expectNothingClippedVertically(page, '[role="dialog"]');
    await page.screenshot({ path: `e2e-out/battles-report-xero-${width}.png`, fullPage: true });
  }
});

/**
 * "The Combine's infamy is irrelevant. Don't show it anywhere." (maintainer, 2026-09-30). A fight
 * on the Combine's ground where the engine credited both sides: the reader's infamy is on their
 * tile and their ledger, and the Combine's column carries no infamy row at all.
 */
test('a report on the Combine’s ground prints no infamy for the Combine', async ({ page }) => {
  const [first, ...rest] = battles.reports;
  const analysis = first!.analysis!;
  const againstTheCombine = {
    ...analysis,
    attacker: { ...analysis.attacker, infamy: 64 },
    defender: { ...analysis.defender, name: 'The Combine', infamy: 212 },
  };
  await installApi(page, lateGame);
  await page.route('**/api/battles', (route) =>
    route.fulfill({
      json: {
        ...battles,
        reports: [
          { ...first!, analysis: againstTheCombine, defenderKind: 'government' as const },
          ...rest,
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/game/battles');
  await page.getByTestId('battles-tab-reports').click();
  await page.getByTestId('read-fight-3').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('report-outcome')).toContainText('+64');
  await expect(dialog.getByTestId('report-side-mine')).toContainText('Infamy earned');
  const theirs = dialog.getByTestId('report-side-theirs');
  await expect(theirs).toContainText('The Combine');
  await expect(theirs).not.toContainText('Infamy earned');
  await expect(theirs.getByTestId('report-glyph-infamy')).toHaveCount(0);

  await settleFonts(page);
  await growPastTheFold(page);
  await expectNothingClippedVertically(page, '[role="dialog"]');
  await page.screenshot({ path: 'e2e-out/battles-report-combine-1280.png', fullPage: true });
});

/**
 * §K2 to K5: two buttons, two windows, and one column in each.
 *
 * The line and the ring used to be two steppers on the same row of the same dialog, which put the
 * whole line-or-ring decision in front of somebody who had pressed a button that already said
 * where they were going. They are separate windows now, and what only a browser can say is that
 * each one carries the stepper it is for and *not* the other one: both write into the same state
 * and the same request, so a mode wired to the wrong half draws an identical screen.
 */
test('the line and the ring are two windows, each with one column and its own Half and Max', async ({
  page,
}) => {
  await installApi(page, lateGame);
  await page.goto('/game/battles');

  const comingFight = battles.coming[0]!;
  const fight = comingFight.battle.id;
  await page.getByTestId(`deploy-open-${fight}`).click();
  await expect(page.getByTestId('deploy-rows')).toBeVisible();

  // The line, on its own. The ring's stepper is not in this window at all.
  await expect(page.getByTestId('line-razors')).toBeVisible();
  await expect(page.getByTestId('ring-razors')).toHaveCount(0);

  // Half and Max against the stepper, so a crew with a roster at home is not pressing a chevron
  // forty times. Half of what is at home, and everybody, both read back off the field.
  const home = lateGame.base!.army.razors!;
  await page.getByTestId('deploy-half-razors').click();
  await expect(page.getByTestId('line-razors')).toHaveValue(String(Math.floor(home / 2)));

  /*
   * Max fills the seats, not the barracks (maintainer request, 2026-09-15).
   *
   * Once a machine is loaded, the column is capped at what it carries: this fight has one bike
   * committed, and a bike seats two. Max used to read back every Razor at home, which is the
   * behaviour before the cap and is now only right for a crew sending everybody on foot.
   *
   * Derived from the fixture's own committed fleet rather than written as `2`, so retuning the
   * bike's capacity moves this with it instead of turning it red.
   */
  const seats = fleetCapacity(comingFight.vehicles);
  await page.getByTestId('deploy-max-razors').click();
  await expect(page.getByTestId('line-razors')).toHaveValue(String(Math.min(home, seats)));
  await expect(page.getByTestId('deploy-seats')).toContainText(`of ${seats}`);

  // §K3: the name opens the roster's own card, portrait, sheet and marks, in the window where a
  // player is choosing who to send.
  await page
    .getByTestId('deploy-razors')
    .getByRole('button', { name: 'Razors', exact: true })
    .hover();
  const card = page.getByTestId('unit-razors');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('marks-razors')).toBeVisible();
  await expect(card).toBeInViewport();

  await settleFonts(page);
  await expectNothingClippedVertically(page, '[role="dialog"]');
  await page.screenshot({ path: 'e2e-out/battles-deploy.png', fullPage: true });

  // The ring, behind its own button, with the same controls over the other half of the request.
  // Only a defender has the button (maintainer, 2026-09-23), so the board is re-served with this
  // crew on the defending side of the same fight; the deploy write below still goes to the harness.
  await page.keyboard.press('Escape');
  await page.route('**/api/battles', (route) =>
    route.fulfill({
      json: {
        ...battles,
        coming: battles.coming.map((view, index) =>
          index === 0 ? { ...view, role: 'defender', side: 'defender' } : view,
        ),
      },
    }),
  );
  await page.reload();
  await page.getByTestId(`perimeter-open-${fight}`).click();
  await expect(page.getByTestId('perimeter-dialog')).toBeVisible();
  await expect(page.getByTestId('ring-razors')).toBeVisible();
  await expect(page.getByTestId('line-razors')).toHaveCount(0);
  await page.getByTestId('deploy-max-razors').click();
  await expect(page.getByTestId('ring-razors')).toHaveValue(String(Math.min(home, seats)));
  // A window that will not send what it just took is worse than no window: the confirm reads the
  // ring's deltas, and it used to read a state the ring never wrote to. The opacity is the same
  // assertion made in paint: the button fades up from its disabled state over 100ms, and a
  // screenshot taken inside that window shows a live control looking dead.
  await expect(page.getByTestId('deploy-confirm')).toBeEnabled();
  await expect(page.getByTestId('deploy-confirm')).toHaveCSS('opacity', '1');

  await settleFonts(page);
  await expectNothingClippedVertically(page, '[role="dialog"]');
  await page.screenshot({ path: 'e2e-out/battles-periphery.png', fullPage: true });
});

test('a district that is held end to end offers the gate and nothing else', async ({ page }) => {
  await installApi(page, lateGame);
  // `chrome-row` is the shut district in the fixture; the district page reads its gate off the
  // board rather than working it out from who holds what. It is a painted district now, so the
  // gate is a sign on the painting and clicking it is how a fight at the gate is called: there is
  // no `call-gate` button on a contested district, that one is the residential raid.
  await page.goto('/game/city/chrome-row');
  const gate = page.getByTestId('site-gate-chrome-row');
  await expect(gate).toBeVisible();
  await settleFonts(page);

  // The ground behind it is this crew's own in the fixture, so a location's window says so and
  // offers the work you do on your own ground, never a fight: the gate is the only thing here
  // that opens a caller.
  const anyLocation = page.locator('[data-testid^="site-chrome-row-"]').first();
  await expect(anyLocation).toBeVisible();
  await anyLocation.click();
  const window = page.getByTestId('location-window');
  await expect(window).toBeVisible();
  await expect(window.getByText(/yours/i).first()).toBeVisible();
  await expect(window.getByRole('button', { name: /Call a fight/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(window).toHaveCount(0);

  // And the gate is the one thing that does offer one.
  await gate.click();
  const caller = page.getByRole('dialog');
  await expect(caller).toBeVisible();
  await expect(caller.getByTestId('declare-confirm')).toBeVisible();
  await page.keyboard.press('Escape');

  await expectNothingClippedVertically(page, '[data-testid="district-painting-chrome-row"]');
  await page.screenshot({ path: 'e2e-out/battles-gate.png', fullPage: true });
});

/**
 * The red mark (maintainer request, 2026-09-08): a fight called on your ground is a mark on the left
 * of the bottom bar on every screen, and pressing it opens the board.
 */
test('a fight called on you is a red mark on the bar that opens the board', async ({ page }) => {
  await installApi(page, {
    ...lateGame,
    unread: { messages: 0, notifications: 0, fightsOnYou: 2, featsReady: 0 },
  });
  await page.goto('/game/units');
  const mark = page.getByTestId('nav-fights');
  await expect(mark).toBeVisible();
  await expect(page.getByTestId('nav-fights-count')).toHaveText('2');
  await mark.click();
  await expect(page).toHaveURL(/\/game\/battles$/);
});

test('a quiet day draws no mark', async ({ page }) => {
  await installApi(page, lateGame);
  await page.goto('/game/units');
  await expect(page.getByTestId('nav-units')).toBeVisible();
  await expect(page.getByTestId('nav-fights')).toHaveCount(0);
});

/**
 * The legendary over the ground is in the forecast (maintainer, 2026-09-20).
 *
 * He was not, and of everything the estimate leaves out this is the one that reverses the answer
 * rather than shading it. The engine reads a leader through `SideSetup.presence`, and the page
 * built both sides without one, so a fight in his district was forecast as a fight nobody
 * commands. `battle/combine.test.ts` measures the Syndic at 20 Greycoats holding 3 of 80 seeds
 * bare against 75 of 80 under her, at 24 Razors.
 *
 * Not fog of war: the district header names him, his card is public and his power is the first
 * chip on it. The only thing missing was the sum.
 *
 * Asserted as the swing rather than as two pinned percentages, so a retune of her power moves the
 * measurement with it instead of turning this red. The fixture is 54 Razors against a count of 12:
 * 60 against 6 became a walkover with or without her (100% both ways) at the 2026-09-21 ratings
 * retune, and 50 against 12 fell to about a third without her once morale started reading wounds
 * (2026-10-05). Searched on the fixture's own ground (a scrap press under rain) with `forecast`
 * over four seeds: **65 to 77% without her and 3 to 8% under her**.
 */
test('the forecast counts the Combine legendary standing over the ground', async ({ page }) => {
  const leaderDistrict = 'annexes';
  const fight = battles.coming[0]!;
  /*
   * A fight against the regime, on his ground, with a force big enough for his power to decide it.
   *
   * Eighty-four Razors: fifty-four until 2026-10-07, when the Combine sheets picked up GUARD (a
   * quarter more damage and vitality on ground they hold), and sixty-eight until 2026-10-15, when
   * every location's ground labels were authored afresh and the Uplink's changed under this fight.
   * The press house is ten unit slots wide, so a fight there is attritional and its forecast is
   * close to a step. Measured on 2026-10-15: 68 reads 38% with the Syndic dead, 70 reads 55, 72
   * reads 68 and 74 reads 83, each with her alive at least 25 points worse, so 72 sat inside the
   * band. Eighty-four since 2026-10-19, when the ground tags went to a flat 10% (the Razors' URBAN
   * was 20%): measured then, 80 reads 48% with her dead, 82 reads 52, 84 reads 73 and 86 reads
   * 90, with her alive 0, 3, 5 and 12. Both guards below are what catches the next time that band
   * moves.
   */
  const against = {
    ...battles,
    coming: [
      {
        ...fight,
        battle: {
          ...fight.battle,
          target: { kind: 'location' as const, districtId: leaderDistrict, locationId: 'uplink' },
          defender: { kind: 'government' as const },
        },
        role: 'attacker' as const,
        side: 'attacker' as const,
        muster: { army: { razors: 84 }, perimeter: {}, size: 84 },
        enemySize: 12,
      },
      ...battles.coming.slice(1),
    ],
  };

  /** Whatever the board is showing as the crew's chance, right now. */
  const chance = async (): Promise<number | null> => {
    const text = (await page.getByTestId('battle-odds').textContent()) ?? '';
    const found = /(\d+)%/.exec(text);
    return found ? Number(found[1]) : null;
  };

  const open = async (alive: boolean): Promise<void> => {
    await installApi(page, lateGame);
    await page.route('**/api/battles', (route) => route.fulfill({ json: against }));
    await page.route(`**/api/city/${leaderDistrict}`, (route) => {
      const detail = districtDetailFor(leaderDistrict);
      const leader = detail.combineLeader;
      return route.fulfill({
        json: { ...detail, combineLeader: leader ? { ...leader, alive } : null },
      });
    });
    await page.goto('/game/battles');
    await expect(page.getByTestId('battle-odds')).toBeVisible();
  };

  /*
   * The dead reading first, and it is the one that holds still: with nobody standing there is no
   * presence before the district answers and none after, so there is nothing to wait for.
   */
  await open(false);
  const dead = (await chance())!;
  // The precondition. With him dead this has to be a fight the crew would take, or the assertion
  // below could be satisfied by a forecast that was hopeless either way.
  expect(dead, 'the fixture must be a fight worth calling').toBeGreaterThan(40);

  /*
   * ...and the live one, polled rather than read once: the leader lands one request after the
   * board, so the first paint of this screen is the leaderless number in both cases. That is also
   * why the presence is part of the forecast's memo key.
   */
  await open(true);
  await expect
    .poll(chance, {
      message: `the Syndic must cost a real share of the fight, against ${dead}% without her`,
    })
    .toBeLessThanOrEqual(dead - 25);
});

/**
 * The Inventory tab on a short screen (bug pass, 2026-10-06).
 *
 * The sheet is `overflow-hidden` and every other tab sits in a scroller; the shelf did not, so on a
 * short window the trap rack ran off the bottom of the sheet with no way to reach it. Measured
 * against whatever clips it after everything that can scroll has been scrolled to its end.
 */
test('the inventory tab reaches the end of the shelf on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 560 });
  await installApi(page, lateGame);
  await page.goto('/game/battles');
  await page.getByTestId('battles-tab-inventory').click();
  await expect(page.getByTestId('battle-stash')).toBeVisible();
  await settleFonts(page);

  const { last, clip } = await page.evaluate(() => {
    const stash = document.querySelector('[data-testid="battle-stash"]')!;
    // Only what a player can scroll: a script can move an `overflow-hidden` box too, and doing
    // so here slid the tabs off the top and called the shelf reachable.
    for (let at = stash.parentElement; at; at = at.parentElement) {
      const { overflowY } = getComputedStyle(at);
      if (overflowY === 'auto' || overflowY === 'scroll') at.scrollTop = at.scrollHeight;
    }
    const bottom = stash.lastElementChild!.getBoundingClientRect().bottom;
    for (let at = stash.parentElement; at; at = at.parentElement) {
      if (getComputedStyle(at).overflowY !== 'visible') {
        return { last: bottom, clip: at.getBoundingClientRect().bottom };
      }
    }
    return { last: bottom, clip: window.innerHeight };
  });
  await page.screenshot({ path: 'e2e-out/battles-inventory-short.png' });
  expect(last, 'the end of the shelf is past what clips it').toBeLessThanOrEqual(clip + 1);
});
