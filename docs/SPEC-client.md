# SPEC: Client (`apps/client`)

The UI contract. Import every domain type/schema/constant from `@frontline/shared`; never
redeclare them.

**This document is the contract, not a progress report**: `STATUS.md` says what is actually
built. The screens below are all shipped; the layout rules at the bottom are the ones that keep
being worth re-reading.

## API client (`src/lib/api.ts`)

Implement the existing `apiFetch(path, schema, init?)` stub:

- Prefix `path` with `API_BASE_URL` (`/api`, proxied to `:4000` by Vite in dev).
- `Content-Type: application/json` and `X-Requested-With: frontline` (`CSRF_HEADER`) on every
  request, with `credentials: 'same-origin'`. The session is an httpOnly cookie the page never
  reads, so there is no token to attach; the token in a sign-in answer is ignored.
- 2xx → `schema.parse(await res.json())`: the return type is `z.infer<Schema>`; a malformed
  body must throw, never leak unvalidated data into the app.
- non-2xx → parse with `ApiErrorSchema` and throw a typed `ApiRequestError {status, code,
message}`; on `401` also clear the session (logout).
- **The waste warning** (maintainer, 2026-09-28): every endpoint that can credit more than the
  stores hold (barter, supply, accept and withdraw an offer, claim, and the five cancels) goes
  through `mindingWaste`. A `409 WOULD_WASTE` puts the server's figure (`waste` in the envelope) to
  the player through `askToWaste` and the one `WasteConfirmLayer` mounted at the root ("This would
  put you over your storage: 120 Scrap would go to waste. Go ahead?"); a yes resends the same
  request with `acceptWaste: true`, a no rejects with `WASTE_DECLINED` and an empty message, which
  `ErrorNote` draws as nothing. A feat claim keeps its own `WasteDialog`, because it can also lose
  units.
- On top of `apiFetch`, export one thin function per endpoint in `docs/SPEC-server.md`
  (`register`, `login`, `getMe`, `createOverseer`, `getCity`, `getBase`, `attack`), each using
  the matching shared request/response schema.

## State management

- **zustand** (`src/store/session.ts`): `{signedIn: boolean, epoch: number, user: User | null}` +
  `login/rotated/logout` actions. Persist ONLY `signedIn` to `localStorage` (key
  `frontline.session`), never a token; rehydrate on boot and refetch the user via `GET /api/me`.
  Signing out goes through `signOut()` in `lib/api.ts`, since only the server can clear the cookie.
- **react-query** for ALL server data: no server state copied into zustand. Query keys live in
  one place (`lib/queries.ts`): `['me']`, `['city']`, `['base', id]`, `['missions']`, `['bar']`,
  `['research']`, `['assignees']`. Mount one `QueryClientProvider` in `main.tsx`.
- **Invalidate on `onSettled`, not `onSuccess`, for any write that settles first.** The write
  routes settle lazily _before_ they validate, so a refusal can already have moved the stockpile,
  the meters and the level. Refreshing only on success leaves the HUD contradicting the banner
  beside it (MOU-280).
- **A level-up is announced by presence, never by comparing two numbers.** Every response whose
  call can award XP carries an optional `levelUp`; it is set only when a level was actually
  crossed: including on the _error_ envelope, because a refusal can be the only response that
  ever carries one.

## Routes (react-router-dom)

| Path                         | Screen                 | Guard                                                                 |
| ---------------------------- | ---------------------- | --------------------------------------------------------------------- |
| `/auth`                      | Auth (login/register)  | Redirect to `/game` if authenticated                                  |
| `/overseer`                  | Character Select       | Requires session; redirect to `/game` if user already has an overseer |
| `/game`                      | Game shell (city map)  | Requires session; redirect to `/overseer` if no overseer yet          |
| `/game/base`                 | The district (§A1)     | as `/game`                                                            |
| `/game/missions`             | Mission board (§E)     | as `/game`                                                            |
| `/game/bar`                  | The Bar (§H)           | as `/game`                                                            |
| `/game/research`             | Research (§B9, §F2)    | as `/game`, plus `RequireLevel area="research"`                       |
| `/game/research/blueprints`  | Blueprints (§D)        | as `/game/research`                                                   |
| `/game/research/reimagining` | Reimagining (§G2)      | as `/game/research`                                                   |
| `/game/assignees`            | Assignees (§G)         | as `/game`                                                            |
| `/game/market`               | The Market (§Market)   | as `/game`, plus `RequireLevel area="market"`                         |
| `/game/market/offers`        | The board (§Market)    | as `/game/market`                                                     |
| `/game/market/black`         | Black Market (§Market) | as `/game/market`                                                     |
| `*`                          | Redirect to `/game`    |                                                                       |

The archive is three tabs of one screen (`ResearchPage`, maintainer 2026-09-10): the officer tracks on
`/game/research`, the documents on `/game/research/blueprints`, and the Lab's bench on
`/game/research/reimagining`. The strip is the market's, and which tab is open is the URL, so a
link into a document lands on the document. **Only Programmes carries a count** (rungs finished over
rungs in the game); the other two are their label alone, because a document count next to Blueprints
reads as progress through the catalogue when it is progress through an inventory, and a page count next
to Reimagining is the size of a bag rather than of anything the tab does. Programmes also takes
`?track=<role>`, so a link can open one of the thirteen trades; an unknown value falls back to the
first.

Blueprints is one document per row: the cover, name, rarity and blurb in a fixed 14rem column, the
pages across the middle as `PageGlyph` sheets 88px wide, and "N of M pages" over an Unlock button on
the right that is live only on a complete set. The Colossus has eight pages and they sit on one line
at 1280; under that the strip wraps and `auto-rows-fr` squares the rows back up. A drawn switch,
**Show unlocked**, adds the finished documents to the list (stamped, no button); three drawer
buttons under it choose the category, and only the chosen one is rendered. Neither is persisted.

Reimagining is the bench: a triangle of three brass sockets with gearing and an outfeed beside it,
and the inventory's pages as a tray to its right. Shut, it is a door rather than a dead end: a crew
with no Researcher is sent to the Bar to hire one, because an empty chair shuts every rung on
every trade, and a crew with the chair but not the rung is sent to `/game/research?track=` on the
trade the rung actually sits on, read off the catalogue rather than written down. A tray tile puts its page in the first empty socket
and a filled socket gives it back; a page can go in as many times as it is held. With all three in,
the machinery lights and `Reimagine` posts `ReimagineRequestSchema` with the three page ids, the
sheets are drawn into the gearing, and the new page lands in the outfeed. The travel is off under
`prefers-reduced-motion`, and the states still change on the same presses. The screen's own
furniture (`.drafting-grid`, `.index-tab`, `.rubber-stamp`, `.brass-socket`, `.lab-bench`,
`.lab-gear`) lives in the research section at the foot of `index.css` and is used on no other screen.

The Market is three tabs of one place: the Runner, the Broker and the supply run on
`/game/market`, trading between crews on `/game/market/offers`, and the back room on
`/game/market/black`. The board is a page of its own rather than a panel on the front, because a
listing is two piles of goods and a verdict on them, which does not read in a shared column.

The Black Market is two equal halves from `xl` (maintainer, 2026-10-05): **On the shelf** on the
left, six lots (`BLACK_MARKET_SLOTS`, five until 2026-10-05) in two rows of three that share the
panel's height exactly, and **The Stackhouse** (`features/market/Stackhouse.tsx`) on the
right; below `xl` they stack. Both are the drawn `soot` panel (the paper menu's frame and rule in
tangerine ink on a soot sheet, `.ink-frame-tangerine`, `.card-soot`), and both run down to the
sheet's foot with the same 20px gap as at their sides (`PageShell stretch`). The shelf's header
carries its "Settles in" clock, which took the allowance chip's place; the allowance is the chip's
hover. Nothing scrolls at 1440x900 and up. Every good has its own drawn mark (`GoodIcon`, one per good,
one shared mark for every blueprint page), used on the card and the lot window; the battle stash's
`StashGlyph` draws the five boosts through it. The Stackhouse lists the fights on the book (never
one the crew called itself, which the server leaves out since 2026-10-05) with both sides (the crew's side marked "yours") and a countdown to the close, the bet riding, and the
last bet's result. A fight opens a window in the room's colours: pick a side, a stake, "Place the
bet", then a second step that names the stake and the side and "Lock it in". Locked, the panel
says so until the Fixer's rung is done.

On the board, **Your Offers** opens with what the board is holding for the crew (`claims` on
`GET /market`, maintainer 2026-09-28): a listing somebody took keeps its card with Claim where
Withdraw was, naming who took it, what the crew handed over and what it gets; a listing that ran
out, or a counter whose listing closed, says so and shows the one pile coming back. Each card counts
down its 24 hours (`ClaimCard`). Claim goes through the same waste question as every other credit
(`POST /market/claim`); after the 24 hours the server pays it anyway and the overflow is lost.

The front of the market fits one frame (`PageShell fills`, maintainer 2026-09-08): the tab strip with
the Runner's hours as its standing note on the right, a tape of the street's figures
(`.market-ticker`, hidden under 800px tall), then two columns, the Runner over the supply run and
the Broker beside them on the centre line. The Runner's six lots are a board split in six (three by
two from 860px tall, one row of six below that, never a finished blueprint: pages only, maintainer
2026-09-10), the row has a floor of one row of lots and the supply run is what gives on a short
screen, behind its own scroller; `visual.spec.ts` measures
that nothing on the sheet scrolls at 1280x720 and up, and only the barrow at 1024. Every line on
the barrow is a lot (`market/auction.ts`): the card carries the leading bid on a lit tag whose
edge is the reader's standing, and its button reads Bid, Raise or Your table. The button opens
`VendorAuctionWindow`, the Bar's bidding screen without the sealed phase: the lot on the left, the
standing figure, one bid control floored at the price with the server as the authority on the
step, and every bid on the table. `POST /market/bid` answers with the whole board. For a crew
holding the Tideline Market the window adds a "Buy now at N" button under the bid control
(`BuyNowPanel`, testid `buy-now-button`), priced by the server's `buyNow.price` and greyed with
`buyNow.refusal` on hover once the day's buy is spent or the caps fall short; a refusal that slips
past shows as a `PressError` beside it. `POST /market/buy-now` answers with the board, the lot
comes back with `auction: null` and the window closes. The Broker
says under his button how much of what he would hand over will not fit on the shelf, and leaves
the button live: the till asks again before anything is thrown away. His two pickers carry caps as
well as the five materials (maintainer, 2026-10-01), and the rate on his band is
`brokerPayoutRate` for the side being taken, so a trade into caps reads the figure the till pays.
The supply run still offers no more than the shelf has room for. Its header says the day's ration
left in units of the material on the picker ("3,120 scrap left"; `supplyRationUnits`), since the
ration itself is caps' worth and the field beside it counts units. The Runner's standing note adds
the crew's effective market discount and the raw sum it came from when there is one
(`effectiveMarketDiscount`); the cards that pay into it keep their own raw figures.

## Screens

1. **Auth**: centered card on the dark base, login/register toggle, username + password fields
   (client-side validation with the shared `RegisterRequestSchema` before submitting), inline
   server error display (`error.message`), submit disabled while pending.
2. **Character Select**: the 4 `OVERSEER_PRESETS` as cards: portrait area (see image rule
   below; placeholder gradient keyed to `portraitId` is fine), name, archetype tag, bio, and the
   34 attributes as a grouped 0..100 sheet PLUS a compact FM-style radar/spider (SVG is fine:
   one vertex per `ATTRIBUTE_GROUPS` entry, plotting the group's peak rating). Traits are shown
   as named badges. Selecting a card → confirm button → **choose a city**, on the same route: the
   wall of city paintings `CitiesView` draws for the world screen, in `choosing` mode. Pressing a
   card selects it rather than entering that city, and `Choose this city` sends
   `POST /api/overseer` with `{presetId, cityId}` → navigate to `/game`. Which cities may be
   picked comes from `cities` on `GET /api/overseer/choices`: a city with no map and a city whose
   four plots are taken are both drawn, unpressable, with a line saying which it is.
3. **Game shell** (`/game`): **the world is the page.** A fixed viewport with the routed screen
   filling it edge to edge and the chrome floating over the top, rather than a header over a
   sidebar-plus-content grid. The old frame spent a column and a header band of every screen on
   navigation, which forced the artwork into a box; here the artwork is the page and the chrome is
   a layer on it.
   - **Top HUD** (floating, translucent, one row): the crew's district plaque, the six resources as
     icon+value chips, the level and infamy chips, and the overseer on the right. Each chip is
     labelled by its accessible name rather than a printed word: six resources, two meters and an
     identity have to share one line, and a second row costs the painting ~40px on every screen.
   - **Spend and gain figures.** Whenever a number the HUD carries moves, a figure floats off the
     chip that moved: `-1,200` in oxblood for a spend, `+400` in verdigris for a gain, grouped with
     `toLocaleString`, rising 14px and fading over 1.6 seconds (`delta-rise`; `delta-fade`, no
     travel, under `prefers-reduced-motion`). Several in a row stack in their own lanes rather than
     overwriting, and the figures are portalled to `document.body` so a chip's box can never clip
     one. One hook (`lib/deltas.ts`) diffs consecutive readings for every readout that does this:
     the six stockpiles, the infamy wallet, the roster's unit counts and the inventory's item counts.
     The first reading announces nothing.
   - **What counts as the trickle.** Passive production lands on every `/me` poll, and a `+3 scrap`
     every ten seconds trains a player to stop reading the figures that matter. A rise on a
     stockpile that produces is written off when it is no larger than
     `max(GAIN_FLOOR, allowance)`, where the allowance is
     `(districtProduction(buildings).perHour + 100) * 2` over the window between the two readings'
     `economy.productionSettledAt`, which is the server's clock rather than the browser's, and
     never less than one whole unit. The margin covers the two things `/me` does not carry: the
     crew's own production perks, and the ground it holds (`city/locations.ts` is worth 94 caps an
     hour with every location held). The floor of two covers what the margin cannot: a stockpile is
     stored whole, so any read that crosses an accumulated fraction banks a whole unit however slow
     the rate, which is how launching a mission came to announce `+1 oil` and `+1 wood`. Two reward
     lines in the whole mission catalogue are small enough to go silent under it and no job is that
     small in every line, so a crew coming home always throws a figure. The floor applies only to
     readouts that carry production rates: the infamy wallet, the unit counts and the inventory
     announce every move, because one found servo is `+1` and there is nothing else it could be. A
     fall is never written off, whatever its size: nothing in the game quietly drains a stockpile,
     so every click that spends is a receipt. Nothing was added to the wire for this.
   - **The level chip's XP.** The same figures, in verdigris with an `XP` suffix, whenever the
     crew learns something. Diffed on `xpBehind(level, xpIntoLevel)` rather than on `xpIntoLevel`
     itself, because the award that matters most is the one that resets it: a mission that levels
     the crew leaves the progress figure lower than it was. No trickle and no floor, since nothing
     pays XP passively.
   - **Scenery switcher** (floating, along the bottom): City / District / Units / Missions / The
     Bar / Crew / Research / Faction / Training / Market / Scrapyard, with Feats pinned to the left
     of the row, Settings to the right, and the Console appearing only in an admin build. The
     Inventory door is gone: the parts bin is the Scrapyard's Components tab, and blueprint pages
     live under Research. Each entry is a _place_, with
     an icon large enough to read as a destination and its label under it. The row wraps rather
     than shrinking, and the shell measures whatever height that comes to. Gated doors (§I3) still
     draw and still link: they carry a padlock and the level that opens them.
   - **Backdrop**: one `SceneBackdrop` for the whole shell: the district plate, blurred and dimmed.
     The district and the city map paint over it completely; every document screen lets it show
     through, so the location never disappears between clicks.
   - **The city**: the maintainer's painted aerial (`plate-city`, 21:10), drawn whole inside the frame
     by `PlateRoom` and never cropped or stretched, with one hand-drawn tag per district taped onto
     the roof it names (`CityView`). It is not a map and not a canvas: the pan-and-zoom Pixi
     version was a diagram of a place, and a player standing over a city does not read a diagram.
     Tag positions are hand-placed fractions of the painting (`DISTRICT_MARKS`), so a tag stays on
     its building at every window size; a district with no mark would have no way in, which
     `CityView.test.tsx` refuses. Clicking a tag goes to `/game/city/:id`, except your own ground,
     which goes to the district. **Every district opens** (maintainer, 2026-09-29: "whole city
     visible"): there is no scouting and no fog, in the crew's own city or any other, so the tag is
     a plain link whatever the map's read says. The map's read is asked for the city on screen
     (`useCity(city)`, keyed per city) for the holdings and the captured gates it draws.
   - **All cities**: the world one step back, as state on this screen rather than a route of its
     own (`CitiesView`), reached by a control on the painting. Five cities (Arca took
     Saltmarch's place on 2026-10-06) as a staggered row of tall portraits filling the frame, each
     carrying a name, a nickname and what the place is, and nothing else. Ashfall and Terminus are
     the pressable ones; the rest are drawn at full strength and simply do not respond. The shell's corner sprites are suppressed here
     (`useBareCorners`) and the blurred district backdrop is kept.

   Both bars measure themselves (`ResizeObserver` → `--hud-h` / `--nav-h` on the shell root) and
   every screen clears them with those variables. A hard-coded `pt-24` is wrong at some viewport,
   and when it is wrong it hides a heading behind a bar.

4. **The district** (§A1): a place you look at and click, not a list of rows. Twelve plots on the
   delivered plate, positioned against lots the painting actually has; each is in exactly one of
   four states (standing, being worked on, vacant, locked) and the name plate carries all four,
   because it is the only part of a plot guaranteed to be readable at the smallest supported size.
   Clicking a plot opens its dialog, the Grepolis move, so the scene never has to make room for a
   detail column. Its "What it gives" line (`structureBonus`) quotes the structure's own share:
   where that share joins the crew's on one sum (the Generator's build points; maintainer,
   2026-10-01) the label says it is added to the crew's, so a player can add the plot's figure to
   the crew page's. The Lab's line is its cut off every research price and the tier of programmes
   every two levels opens (2026-10-02). A complete Plumbing set reads as +10% production for the
   whole district, wherever the three cards sit.

   The scene keeps the plate's aspect and is **contained**, never cropped: a cropped edge is a
   building you can see and cannot click. The faction's name sits on a plaque over it, and renaming
   is an affordance on that plaque.

   Everything written _about_ the district: build queue, power grid, production rates, the
   stockpile and its ceiling, standing, payroll, progression: is in a drawer that starts closed and
   slides up over the scene. While a raid's cut is running, the Production panel adds a row
   "Raided: -30% for 4h" off `disruptionPercentAt(base.economy.disruption, now)` and the record's
   `until`, the same stacked figure and window the settle charges; it is not drawn otherwise. **Nothing on this page computes a game rule.** Every figure comes from a
   shared function the server calls too (`districtProduction`, `powerGrid`, `storageCapacity`,
   `unitSlotCapacity`, `buildingCost`, `buildingBuildSeconds`), which is what keeps a dead
   button's _reason_ identical to the server's refusal.

   - **Somebody else's plot** (`VisitedDistrict`, `/game/city/:id` on residential ground) is the
     same screen with the same painting and the same plates. Their crew's name sits at the top on
     the plate `DistrictPlaque` draws yours on (`PLAQUE_PLATE`, `PlaqueFace`): the one screen that
     names a resident rather than numbering the plot, because the visitor has walked in.
   - **One call on the screen**, and which one it is comes from the board's `gates` row rather than
     from anything computed here: `Break the gate` while their gate stands, `Raid the district` with
     the breach's remaining time inside the 24 hours a broken gate is open for. A plate opens an
     info-only dialog, name and level. It used to offer a fight per roof, which meant thirteen
     declarations against a cap of three; the raid is one call on the whole district now (§A4).

5. **Battle result modal**: opens on `POST /api/battle` response: WIN/DEFEAT banner (cyan glow
   vs magenta glow), the `result.log` lines rendered as a terminal-style feed, rewards line, and
   updated resource totals. Dismiss → HUD resources already refreshed via query invalidation.

6. **The Bar** (§H7): a room with a stool in it, and a city-wide daily auction behind the stool.
   There is no negotiation and no hire button. Every crew in the city reads the same eight people
   and bids on them; the highest bid at Athens midnight signs them at exactly that figure, and that
   figure becomes their wage on the payroll book, shown in plain caps.

   - **The room** (`PlateRoom`, `plate-bar`): `Sit down` on the empty stool, plus four things on
     the glass over the painting. The standing note, a **Your tables** strip (`your-tables`: the
     cap as `used of allowed`, one chip per auction this crew has money on, each carrying the
     person's name, `Leading` / `Outbid` / `Locked` and a live countdown), and three doors: the
     payroll book, the crew, and **Last night** (`open-results`). The payroll door
     (`payroll-left`) is one box holding the **Payroll left** readout (`payroll-readout`), which
     is a figure and opens nothing, and on its right a drawn **Increase payroll** button
     (`bar-increase-payroll`), the only pressable part, which opens `PayrollBookDialog`: the same
     window the Nexus's `Increase payroll` opens (`components/Payroll.tsx`).
   - **The roster** is unchanged behind the stool: one person at a time, an arrow either side, the
     portrait, the perks, the §H3 doors and the thirty-three-row sheet with the role highlighter.
     Who sits in which chair is the server's business and the screen does not label it: the first
     card is pitched at the weakest crew in the city, the sixth at the strongest, the last two are
     the standouts, and the rest sit around the city's middle (SPEC-server, "Who the room is
     poured for"). A late city's sheets run past 40, which the radar already scales to.
     Under the dossier each card carries the **auction strip**: a phase badge (`Open` /
     `Sealed: final values only` / `Closed`), a `Leading` or `Outbid` mark, the reader's locked
     value when they have one, the leading bid with who holds it (or the reserve on an untouched
     table), the bidder count, a live countdown, and one door into the bidding screen.
   - **The bidding screen** (`auction-window`, a wide `Modal`): the person down the left, the
     table down the right. The right column is the leading figure in large tabular figures with
     `You are leading` / `You have been outbid` / `Nobody has bid`, the countdown (`mm:ss` inside
     the hour, oxblood inside the last five minutes), the bid ceiling (`bidCeiling`, the book after the crew's own negotiators) beside the table cap,
     the controls, and the open bids newest first with the reader's own rows marked.
   - **Three phases, and the controls are different in each.** _Open_: a `NumberField` prefilled
     with `nextBid`, three quick steps (the increment, +5%, +10%) and `Place bid`. The field is
     floored at the person's reserve rather than at `nextBid`, because the minimum is a race the
     client cannot win: a bid under the standing minimum is warned about on the screen and still
     sent, and the server's refusal lands in the window's `role="alert"` line. _Sealed_, the last
     thirty minutes: the open controls are gone entirely and a lock panel takes their place, one
     value floored at `max(reserve, your open bid, leading open bid)`, behind a `Confirm` saying it
     cannot be changed, and afterwards a sealed card reading `Locked: N. Revealed at midnight`.
     _Closed_: a line saying the results arrive with tomorrow's room.
   - **Refused before the request** when the client already knows the answer: the §H3 doors are
     shut, the crew is at its table cap, or this crew is already leading. Leading blocks an open
     bid only: the crew in front at the seal is exactly the one that has to decide how far it will
     really go, so the lock panel stays live.
   - **Last night** lists this crew's outcomes: `won` at N, `lost` to a named crew at N, `passed`
     (highest and could not take them), `unsold`.
   - **Every countdown runs off `serverNow` through `useServerClock`, never `Date.now()`**, and
     the phase is derived from `sealedFrom` / `closesAt` with the shared `auctionPhaseAt` rather
     than read off the response's `phase` field, which is a snapshot of when the response was
     built. The Bar polls every ten seconds because the tables are other people's; the clock ticks
     locally in between.

7. **Location characteristics** (§A4), the maintainer's name for what the code calls environment labels.
   Wet, Windy, Eerie, Dark and the rest, each at a tier in Latin numerals. Every screen that names
   the concept uses that name: the unit card's section is **Characteristics they notice**, and the
   two screens where they decide something carry a titled **Characteristics** row
   (`components/ui/LabelChip.tsx`, `Characteristics`).

   - **A location's card** (`DistrictView`) prints the row under the blurb, above the numbers,
     because it is what decides what to bring. Each chip keeps its own hover, and a characteristic
     the _sky_ put there says so (`features/city/characteristics.ts`): the sky is one roll a day
     over the whole city and lifts with the day, while a tunnel is Crammed for good. There is no
     hour in this. Darkness used to be read off the clock and is not any more, and since
     2026-10-22 it is the location's own `Dark` label and nothing else: the Unlit keyword and the
     `dark` combat context it needed are both gone, so nothing says "after dark".
   - **A coming fight** (`BattlePage`) carries the same row directly under the ground's name, with
     the frontage said in words beside it. The ground's own armour used to be said there too,
     until ground stopped defending anybody (2026-10-18).
   - **Hovering a unit inside a fight** (the muster's chips, the ring, the road, and a row in the
     deploy dialog) opens `EffectiveCard`: the seven stats a fight turns on with the sheet's figure,
     the effective figure and the percent change coloured by direction, and under it the `reasons`
     the shared `effectiveStats` returns. It is the engine's own function, so the card and the fight
     cannot disagree. Two inputs are not on `BattleView` and the card says so rather than guessing:
     the crew's territory effects (it passes `noTerritoryEffects()`) and the Scrapyard's unit
     modifications.

   - **Max on a roster card** is the smaller of `maxMusterable` (what the crew can afford and
     house) and `UnitOption.room`, the ground's own ceiling on a unit when it has one (the Death
     Cloaks' fifty a Mausoleum, 2026-10-06), so it never offers a batch the route refuses.

8. **The yard and the road** (§C3). A vehicle carries a **speed**, 0 to 100, on the same scale a
   unit's sheet uses, never a percentage off a clock: the machine's card reads `Speed 65` beside
   `Carries 2` in the same tabular treatment, so a machine is comparable with the legs of the
   people going in it. That is why the machines are the roster's last tab (`/game/units?tab=vehicles`,
   `features/garage/VehicleCatalogue.tsx`) rather than a page of their own: the Garage's page
   (`GaragePage`) is the yard's level and seats and one button to that tab. Every screen that quotes a journey spends that speed through the shared
   `columnSpeed(fleet, force, ...)` and `roadMinutes` / `travelMinutes`, which are the functions the
   server measures the real road with.

   - A column moves at its **slowest group**, so the screens say which one:
     `Held to 45 by 12 Scavengers walking` (`features/battle/column.ts`). The number is
     `columnSpeed`'s and is never recomputed; only the name is worked out here, by running that
     function's own three loading rules a second time. The third is the one it is easy to leave
     out and the one that makes the name wrong: **nobody boards a machine slower than their own
     legs**, so a Scrappy on 65 in front of two Road Reavers on 65 is carrying nobody and the
     Reavers are what the column is waiting for.
   - Every one of these quotes reads a unit off the sheet **the Scrapyard left it with**
     (`fittedFor(base.unitLoadouts, unitId)`, which is what the server folds in), because the
     armour line takes speed away: Scrap Plate is -2 and Hardshell Rig is -3. The printed sheet
     would quote a road the crew then overruns.
   - The deploy dialog quotes the column the typed deltas produce, the battle page's machines panel
     quotes the biggest column this crew could send (everybody at home), and the mission board's
     launch dialog quotes the travel leg. All three say **at most**, and the bound is only honest
     because everything they cannot see makes a road _shorter_: the crew's `travelSpeedPercent` and
     its `unitSpeedPercent` (the Skate Ground, an officer's Speed) are on neither `BattleView` nor
     `MissionsResponse`, and `GET /overseer/me` carries the crew half of that fold without the
     ground's, so it would not answer the Skate Ground either.
   - A unit whose sheet carries `no_ride` never boards. The row that offers it shows a small red
     **walks** note beside its count, and only while something is actually loaded: with an empty
     yard everybody walks and a note on every row says nothing.
   - **Nothing arrives in an instant** (maintainer, 2026-09-28). The Garrison control on a held
     location opens the Move dialog (`MoveDialog`, `towards` the location, from home), and the units
     walk; bringing them home is the same dialog from the location. The instant garrison picker and
     `POST /city/garrison` are gone.
   - **The deploy dialog says whether the column makes the mark** (`deploy-arrival`), off the
     quote's `arrivesAt` and `inTime` rather than its own sum: "Arrives 14:32, before the fight",
     or, in oxblood, "Arrives 15:10, after the fight. They will not be in it, and walk on to
     whatever it leaves". A late column can still be sent. The quote is re-asked every fifteen
     seconds, since its landing time is measured from when it was asked.
   - **Calling a fight** (`DeclareDialog`) asks for the mark and nothing else. Winners always hold
     what they take (maintainer, 2026-09-28), so there is no hold choice and none is sent; on a
     location the dialog says the survivors will garrison it. A fight that is only legal through a
     breach (a raid, or a location in a shut district) is offered only the marks before the gate
     comes back up, the same line the server refuses on. Before the price the dialog states the
     minimum (`declare-minimum`, maintainer 2026-10-05): the attack needs `MIN_ATTACK_UNIT_SLOTS`
     (20) unit slots committed, the caller's and its allies', an hour before it starts, or it is
     called off and what it cost stays spent.
   - **The battle page shows what is at the place.** Beside the muster (what has landed from
     columns), `Standing there` draws `muster.standing`: the garrison, the home army or gate
     garrison, faction postings and faction Sleepers that fight on the caller's side with no
     deployment. A neutral's units are never on it.

9. **The mission board** (§E3, §E4), and who takes a job out. Every job on the board carries what
   it leans on (`leanings`) and the grade it was dealt at (`grade`, F- to S+, maintainer
   2026-09-28); the payload also carries `leaders` (the Overseer first, then the officers, each
   with `held` naming what is holding them, and `heldUntil` the mark they are free at). Every run
   has a leader. **No arithmetic on this screen is the screen's own**:
   `missions.leading.ts` is what the launch is priced with, and the dial reads the same functions.
   The boards are `misc` plus every district of the crew's **home city** that the crew or its
   faction holds entirely (maintainer, 2026-10-07); the misc board's blurb says so, and the
   tutorial's missions card says it again. There is no city picker on this sheet, and the read
   sends no `?city=`: the Bar, the market and the back room keep theirs, and this page still learns
   their shared door list off the `cities` the payload carries.

   - **The card** says what the job leans on, as chips off `MISSION_LEANING_LABELS`
     (`A haul`, `Salvage`, `A long road`); each chip's hover is the attributes it reads and how much
     each matters, nothing else. A fight says its category first (`Skirmish`, `Battle`, `Siege` or
     `Mayhem`, off the grade's letter), in red, with no hover: what a fight actually fields is the
     job's secret. The grade is stamped in the brief's bottom right corner (`DifficultyStamp`), a
     chamfered checkpoint stamp with the grade stencilled under DIFFICULTY and a ruler marking where
     it sits between F- and S+, inked green for F to D, brass for C and B, red from A. There is no Standard
     or Battle keyword any more (maintainer, 2026-09-23): red is the mark of a fight. The band is a
     fixed height like every other band on the card, so three offers stay comparable line for line.
   - **What a run out is worth.** The In flight panel quotes each crew's haul and XP if it comes
     off, rebuilt from the row (`offerOfMission`). The Monitor's job rows do the same, and a job's
     name there is a hover that shows the card it was taken off (`OfferCard` read-only, no Send);
     a click pins it open so the things on it can be hovered in turn, with a Close.
   - **What the party carries home** (maintainer, 2026-09-30: keep the carry limit, but warn). The
     send window's readout row says how much of the card's pay the picked party brings home, in the
     loot slots the card prints its pay in (`Carries 25 of 100 loot slots`), trimmed the way the
     settle trims it (`carriedHome`). It moves as units are picked and reads in the warning tone
     until it is all of it. It replaced the separate `Can carry` and `Job pays` readouts.
   - **Room in the stores.** The send window quotes whether the stores could take the haul the
     chosen crew would carry (`Stores take: all of it / part of it`) against the stock held now,
     and names what would go to waste when some would. A warning, not a refusal: the stock moves
     before the crew is back. The report and the notification sheet name what did go to waste at
     the gate (`Mission.wasted`, `WastedAtTheGate`): a loot total and the resources, and in the
     report's haul each resource row carries its own `N wasted` line.
   - **The leader picker** in the send window lists everybody with their kind and their grade for
     _this_ job (`leaderMark(attributes, composeProfile(offer.leanings))`), and opens with the most
     suitable free leader picked. **A fight is different** (maintainer, 2026-09-28): a fight leans
     on the fight alone, and its bench is rated by fighting it. The window posts the force it is
     filling to `POST /api/missions/leaders/quote` (`useFightLeaderQuote`, re-asked as the party
     changes) and each row reads `wins 4 of 6 practice fights`; the pick follows the best rated
     free leader until the player chooses by hand, and the dial's band is the share of practice
     fights the picked leader won (`fightBand`), the force against the grade's figure until the
     answer lands. Somebody
     who is held is drawn dimmed, cannot be picked, and carries the reason in the server's own
     words off `LEADER_HOLD_LABELS`: `out leading a run`, `at a fight`, `laid up`, `on the bench`.
     Where `heldUntil` is set the row counts down to it (`laid up, back in 1h 35m`), so a
     player deciding whether to wait can see the wait; a fight has no such mark until it settles,
     the bench has none because it ends when the officer is seated, and the row says only what it
     is. Beside it, **Use the most suitable leader for this job**
     takes `bestLeader` over the ones who are free (`held === null`), never over the whole list.
     The launch sends `leaderId`, and the server refuses a held leader in the same words the row
     was dimmed with.
   - **The dial** (`MissionGauge`, the `.mission-gauge` block at the foot of `index.css`) is a
     brass-bezelled speedometer: five arcs of twenty points, red through blue, tick marks at each
     band edge, a needle that travels to the chance and the figure struck in the well in the
     colour of the band it is in. It reads
     `missionOdds({ grade, leader, profile })`, so it moves as the player picks. The
     needle's travel is a transition and it is off under `prefers-reduced-motion`. Whole points is
     the precision it prints and therefore the precision it reads: the chance is rounded once and
     the needle, the band and the figure all take that one number, so two jobs quoting `60%` are
     never struck in two different colours.
   - **A battle shows no number.** Same bezel, four bands, and the band from
     `battleOdds({ ours: fieldStrength(force), theirs: enemyStrength(grade), edge })` named
     in the well (`BATTLE_ODDS_LABELS`), recomputed as units are picked. The edge is the leader's
     fit on the fight's profile (`leaderEdge`).
   - **Nobody free to lead**: the send button is dead and the window says `Somebody has to lead
this.` There is no option to send nobody.
   - **In flight and returned.** Every run names who took it out: the Overseer (`overseerLed`), the
     officer (`officerId`); `Nobody leading them` is left only for rows from before every run had a
     leader (2026-09-28). The Overseer's name comes off the board's own
     `leaders`, which is where the row that needs it arrives from; `/me` is only the fallback, and
     reading it first left every such row saying `The Overseer` until that query landed. A returned
     battle says what came home and
     what did not (`force` less `lost`, and `lost`), or `Everybody came home`. A run with
     `reported: false` reads `Nobody came back`, with no outcome tag and no haul: there is nobody
     to have reported either.

## The Overseer's file

`/game/overseer` (`features/overseer/OverseerProfilePage.tsx`), reached from the identity in the
HUD. Redrawn as a dossier on 2026-09-23 (maintainer: more graphics, more of the game's hand, a card):
the person's card on the left on the feats ledger's paper (`ink-frame card-paper washed grain`),
sealed at the corner with a drawn rosette carrying the archetype's initial, the portrait in a brass
ink frame, the name in the stamp face over a hand-ruled line, the signature as ink chips and the
biography on a lighter slip; on the right "The file", the four-axis radar beside the best attribute
of each group in numbered ink boxes, then the four attribute groups on paper cards of their own
(`AttributeSheet` `paper`). The console shape is kept and pinned by the visual gate: the name fully
in view, the record beside it, only the record scrolls. Under 820px tall the painting sits beside
the words and the words scroll behind a fade rather than a cut.

## Training clocks

The Training tab (`features/overseer/TrainingPage.tsx`) carries a drawn `InfoNote` labelled "Train
Faster" on the quotation's line, top right, in iris ink like Research's note (maintainer,
2026-10-01). Its hover reads "Speed, Resolve and Organization all reduce the time it takes for an
officer to train." The drill dialog's button quotes the subject's own `sessionSeconds` (falling
back to the response's plain hour), which is what the route stores on the session.

The four attribute columns are ruled into as many equal rows as the longest one has (Technical,
eleven), and the rows grow with the screen past 900px of height, so Technical fills its box exactly
on a tall screen (maintainer, 2026-10-05). The row's name and figure grow with it
(`clamp(13px, 1.45vh, 16px)` and `clamp(14px, 1.55vh, 17px)`); up to 900px tall the sheet is as it
was.

The drill dialog says what a skill feeds for the person drilling it, with no figure (maintainer,
2026-10-04: a skill pays no channel of its own): the grade of the seat they are graded on at the
skill's tag, and through it the chair's passive or, for the Overseer, the lift on every seated
officer; nothing from the bench; and, for Signals and Cryptography, the guard against spies anybody
in the room gives.

Every attribute carries one line on what it is good for, `attributeUse` in `crew/effects.ts`: the
seats that grade it, and the spy guard for the two that give one. The Training tab's drill hover
leads with it; the officer, Overseer and Bar sheets dropped it on 2026-10-04, and a sheet row's tip
is the chair's tag line and the lift receipt, or nothing.

A chair taken in the last six hours gives nothing yet (maintainer, 2026-10-05). The officer's file
prints "Settling in: the chair gives nothing for another 5h 39m." under the chair's passive
(`ChairSettling`, `data-testid="chair-settling"`), and the "What the chairs give" list prints the
same under that chair's line, both off `chairFrom` and the browser's clock. Neither draws once the
time has passed, so a window left open over the hour never reads "another 0s". The seat cards on
the grid are unchanged.

The crew effects page (`features/crew/CrewEffectsPage.tsx`) never draws the two spy channels, paid
or not, and has no "Nothing there yet" list (maintainer, 2026-10-01: "these are not public
values"). How hard a crew is to read, and the officers' Signals and Cryptography modifier, are
printed nowhere; the attribute hovers are the only nudge. No spy figure of any kind is on a public
screen: the plot dialog's Gate line reads `+N points of defence`, the captured-gate panel on the
city map `+N points of defence holding it.`, and the battles board's gate block its Toughness alone,
in points. Every structure line that feeds a curve prints the raw points it adds (maintainer,
2026-10-15); only the Crew page's channel cards print the curved figure a fight or a bench spends. The medic card is one of those: it prints every medic point a won fight
is recovered on (the people's, the held ground's and the Infirmary's, `medicPoints`) and the share
they walk home (`medicSharePercent`), off the same sum the fights read (`medicPointsOf`).

A unit card strikes a ground-label weakness through in blue when something cancels it for the
crew's unit, and the hover names what: each affinity row carries `cancelledBy` (the Tolling Tower
while its bells ring, the held place that makes the crew immune, or the unit's door from the level
that cancels it, "The Crimson Stage at level 4"), built on the server beside the door rules. The
line under a unit's name on its card is the tier alone ("Heavy", "Wonders of Engineering"; an
enemy card adds "The Combine"): where it is trained left the card on 2026-10-17. A tag two held
places grant reads as held, "Good Boy II" with the doubled sentence, off the roster's rule row
(`level: 2`); it is never a separate locked chip, and AD HOC ARMY is one chip that reads AD HOC
ARMY II in place at a level-5 Crate Ring. The marks band runs gold first (a sheet's golden
modifier, then the brass rules), then green (modifiers and good ground), then red, and the greyed
tags a unit could still be granted last of all. The picker also names the Berm's GUARD unit
(`purpose: 'guard'`, "Given GUARD: Razors"). The Reactor Shed's picker (`ReactorPicker`) also
draws the Shift Canteen's choice, worded off `reactor.purpose` ("Fed at the canteen: Razors",
"Feed them"), and the Generator's burn button, its tooltip and the burn notice print `/me`'s
`buildBoostPercent` (30 with Furnace Row Pumps at level 5). A trophy hall's sheet (the Trophy
Hall, or the Courtroom since 2026-10-18) prints the hall's base XP beside its day's pay, "+1,500 XP"
(`trophies.xpPerDay`, testid `trophies-xp-<location id>`), and nothing while its wall is empty.
The Statue of the Revolutionary names a tier on the Reactor Shed's picker (`reactor.purpose`
`tier`: "It stands for: Heavy", "Raise them up", "Choose a tier first"), locked 12 hours like
every other location choice. The feats screen draws each reward through `liftedFeatReward` with
`rewardPercent` off `GET /feats`, so a crew holding Chrome Row whole reads the 20% it is paid.
The marks band is gold, blue, red, then the greyed tags (2026-10-19): gold for every
tag that is not about the ground (the sheet's signature first, then the rules, then the other
modifiers), blue for a ground advantage (the context tags URBAN, INDOOR, OPEN GROUND,
UNDERGROUND and the labels a unit is good on), red for a rule that takes something away and the
labels it is bad on. No tag is green. A ground tag is named exactly as its label or context.
The Undergrid Substation's sheet carries `PowerSwitch` (`POST /city/power`), the lamps' pattern.
A Miscellaneous job the Annexe Uplink found wears a tab on its card's top edge, "Found by
Annexe Uplink" (testid `uplink-<template id>`, `data-special` on the card), its hover naming the
percent and the sure page; the haul and XP the card quotes already carry the percent.
A faction card the holder's Command Uplink lifts prints the lifted figure and "(boosted by Command
Uplink)" wherever its line is drawn: the table's hover, the roster and the member window
(`describeCardBonus` with `FactionMember.cardBoost`, 2026-10-23).
A Signal Source's sheet reads "District · Signal Source" in its header (batch A12, 2026-10-23).
Perk cards describing
their own bonus are the one exception. The building dialog's Nexus
line quotes the payroll book its levels add beside the level it authorises, `Nexus 8 · +200 caps
payroll` (`basePayrollCapacity` over the bare book, 25 caps a level).

## Muster clocks

The Units page chips print the tapered figure: `musterSpeedAfterTaper` of the raw speed, and
`suppliesOnlyCut` of the raw supplies beside the cost cut, so the cost chip and the supplies chip
add up to the supplies line. The building dialog's Gauntlet and Greenhouse lines print the raw
points they add (maintainer, 2026-10-15), as the Gate's and the Infirmary's do. The breakdown pages
end on the server's `Tapering` line, so their totals are the same figures, and a unit's Bonuses page
adds its own `homeBonus.supplies` line to the crew's. A Scrapyard card that feeds a curve prints
its raw points ("+16 points of muster speed (tapers)" for Night Course's 16), the same reading the
Gauntlet's line takes (maintainer, 2026-10-15).

## Spying

One panel (`features/city/SpyPanel.tsx`), opened as a window from a location sheet, a player's
door and the caller at a shut gate, fed by `spyingOf(districtRead)`. The tiers are five cards;
the ones the Master of Whispers' track has not opened (`spyTiersOpen`) are drawn shut, dashed and
disabled, with "Opens with <rung>" in place of the price, so the ladder is visible before it is
climbed (maintainer, 2026-09-28). Every job out is a line with its countdown and, inside its first
tenth, the X that turns it round by id; while a party is free (`spyRuns.length < spyParties`, two
with Two Sets of Eyes) the picker and the send stay under them. One job per place (maintainer,
2026-10-05): while one of the crew's jobs is out on this place (`sameSpyTarget`) the picker and the
send are gone whatever parties are free, until the runners are called back or come home, and the
server refuses a second send as `watching_here`.

The report window (`features/battle/SpyReportModal.tsx`) draws what the report carries and nothing
it does not: before Written Reports a count of unit slots and no unit cards (`spy-slots-only`), the
unit cards after it; under them the exact slots from The Whole Wire (printed on a failed report
too), the accuracy, the estimate, and "Noticed" on a job on somebody's ground. The Turned Runners
courier's report is headed with his rung, not a tier, and says nobody paid. The board's list
labels a slots-only report "N slots" and the courier's with the rung. The Monitor's Spying
section lists every job out.

## The Monitor's In progress page

`/game/actions/progress` (`features/actions/InProgressPage.tsx`), between Total units and
Automations (maintainer, 2026-09-23). Every clock running _at home_, on one sheet in the road's own
row style (`features/actions/rows.tsx`): levels being built, the programme in the Archive, batches
on the bench (units and vehicles), officers' drills, places being worked up on ground the
crew holds (one section per held district, read off `/city/:id`), and officers laid up. Each row
carries where it is, the time left, a progress bar and, inside its first tenth, the X that calls it
off through the same write the owning page uses. Nothing here is the only copy: the district, the
Archive, the bench, the training floor and a location's sheet still draw their own. "On the road"
is everything that is somewhere else.

It replaced the strip of "In flight" chips that sat under the Monitor (`QueueRail`, gone). The
clock is the missions board's `serverNow` paired with its own arrival time; the rail once paired
that clock with the `/me` query's arrival and every countdown jumped twenty seconds as the two
polls interleaved.

## The Monitor's third page: Automations

`/game/actions/automations` (`features/actions/AutomationsPage.tsx`). Before the third rung of the
Right Hand's track it is a shut door naming that rung. After it: a ladder strip of what is earned,
each rung carrying its own one-line `data-tip`, and one drawn sheet per slot holding the order, who
goes (an exact party with a named officer, or a size the Right Hand fills), the resource to chase,
and a state line the poll keeps current (off, out, resting with a countdown, or waiting with the
reason). A slot is posted whole. While any slot is on, the mission board's every Send reads "The
Right Hand has the board" and the panel head links here.

Three things about the form are load-bearing and were each a bug first:

- **It is keyed, not re-seeded.** The sheet is seeded from the held row once and rebuilt only when
  the row's id or its switch changes (`key` in `AutomationsPage`). An effect watching the row put
  the whole form back every five seconds, because the poll's `force` is a fresh object each time,
  so a party being typed was wiped and "Best fit" fell back to "This party" while it was pressed.
- **The controls are the game's own.** `Dropdown` for the three menus (a native `<select>` drew its
  arrow outside the hand-inked box), and `NumberField` with `QuickAmount`'s Half and Max on every
  unit row, which is what the mission board's send dialog uses.
- **Best fit shows nothing.** The size is in unit slots (the beds' and the trucks' currency), with
  1/4, Half and All beside the field. Who goes and who leads are the Right Hand's to pick when the
  party leaves (`bestFitParty`: most suitable unit first, all of it, then the next, to the slot;
  for a fight "most suitable" is what wins practice fights against the job's grade),
  and the sheet says none of it. The player trusts the chair.

## Opening tutorial

Six cards, shown once each, on the screens they are about. `packages/shared/src/tutorial/steps.ts`
holds the catalogue and the rules; `apps/client/src/features/tutorial/Tutorial.tsx` is the element
a screen drops in, naming its own screen (`<Tutorial screen="missions" />`).

- **Trigger:** first visit to a screen, not first action. The city carries three (welcome, the
  Combine, the map) because it is the index route a player lands on straight from character
  select; missions, battles and the district carry one each.
- **Voice:** the game's, not a character's. The Combine card shows Directive Xero's portrait
  because he is the face of what it describes, and no card is a quotation.
- **Controls:** `Skip tutorial` and `Next`, and no close cross. Skip writes every step id, so
  "skipped" and "seen them all" are one state rather than two flags that can disagree.
- **Memory:** `user.tutorialSeen` on the account, so it survives a reload, a second tab and a
  second machine. Written by `POST /settings/tutorial`, which unions rather than replaces.
- Every fixture in `e2e/fixtures.ts` has the whole set marked seen except `meNewPlayer`, which is
  the one the tutorial's own specs use. A fixture with an empty set puts a modal in front of every
  test that touches those four screens.

## Layout rules (STRICT: these prevent the classic visual bugs)

- The app shell is `h-screen` flex; **every** scrollable descendant gets `min-h-0` (and
  `min-w-0` in row layouts) so flex children can actually shrink; scrolling happens only in
  designated `overflow-y-auto` panels: never on `body`.
- Modals are **portalled to `document.body`**. The shell gives the routed `<main>` a `z-index`,
  which makes it a stacking context, so a dialog rendered inside a screen can never rise above the
  floating chrome however large its own `z-index` is: it looked right and swallowed clicks on the
  primary button.
- Full-bleed artwork may run past the frame, and marks itself `data-scenery` so the layout gates
  skip it. The exemption covers that element only, never its subtree: the things standing _on_ the
  artwork are still content that has to be fully on screen.
- Images/portraits always `object-cover` inside a fixed aspect box (`aspect-[3/4]` for
  portraits): never intrinsic-size layout shifts.
- A full-bleed painting is fitted by arithmetic on the frame, never by `object-fit` alone: the
  room is measured with a **ResizeObserver**, the picture is sized from its own aspect ratio, and
  the leftover is filled with a blurred over-scaled copy of the same image (`PlateRoom`). `cover`
  crops a building off the edge and `fill` stretches faces; both are visual bugs the gates catch.
- Responsive down to **1024x768** with no overflow/overlap. The e2e layout gates run at five
  viewports and assert: no two plots or plates overlap, nothing is clipped by a scrolling edge, no
  image is drawn squeezed, and the document never scrolls horizontally.
- **A `max-h` flex column needs `shrink-0` on everything that is not the scroll body.** Otherwise
  flexbox takes the space out of whichever child will give, and a header that gives up four pixels
  clips its own text, which no assertion about the _body_ can see.
- **A wrapping row does not grow an auto grid row.** A `flex-wrap` band inside a grid item
  contributes its height as though it never wrapped, so the track keeps the one-line height and the
  item's own flex children shrink to fit inside it. The roster card hit this: the marks band went to
  two lines and the frame stayed put, squashing the price box from 96px to 77px and moving the Muster
  button on that card alone. `min-h` on the item does not help. Size the frame for the rows the
  content can take, put `shrink-0` on whatever must not give, and gate on it: the box that can
  shrink is the box that hides the overflow from every sweep.

## Sound

Six short interface sounds, one slider called Sounds in Settings, and one delegated listener at the
root (`lib/sound.ts`, mounted from `App`). A `button` clicks, an `a[href]` swishes, and
`data-sound="<kind>"` on the control or any ancestor overrides that (`data-sound="none"` silences a
subtree): no screen calls `playSound` from its own handler, the same way no screen positions its own
tooltip. Actions that spend or commit get the firmer `confirm`, calling a fight gets the drum, a
`role="alert"` appearing gets the refusal thud, and live events get the chime, all of them well
under the events in level. Nothing plays before the player's first gesture, because no browser lets
it. The level lives on the account as `soundVolume` (0 to 100, default 60) and is mirrored into
`localStorage` so the first click of a session is right before `/me` lands. The full design, the
gains, the rate limits and the licensing are `docs/SOUND.md`.

## Aesthetic

Cyberpunk/dystopian: dark `surface` base, `brass` for what the game is inviting, `oxblood` for
danger and for what you spent, `verdigris` for what you gained, `hextech` for what you have earned,
and `ink` greys for text. Two faces ship, both self-hosted in `src/fonts.css`: `Roboto Condensed`
sets the interface (`font-display` for headers and HUD labels, wide tracking; `font-body` for
copy) and `Special Elite` (`font-stamp`) is the typewriter. Use the existing utilities: `.grain`,
`.painted`, `.washed`, `.glass`, `.ink-rule`, `.paint-track`/`.paint-fill`, `.text-glow-cyan`,
`.text-glow-magenta`, `shadow-panel`/`shadow-lifted`/`shadow-brass`.

**A direct child of `.painted` or `.rusted` that needs positioning must say `!absolute`.** Both
utilities pin their direct children to `position: relative` so the contents sit above the wash, at
the same specificity as a plain positioning utility, and the custom rule is emitted later so it
wins. `Panel` is `painted`, so this reaches every panel in the game. It has now cost four sites:
the district plaque's corner brackets, the scenery switcher's Settings tile, the vehicle card's
picture, and the in-flight rail's progress underline, which never drew at all. The same trap
catches a class handed _in_ to a component whose own root already positions itself (`cn` is
`clsx`; it concatenates and does not resolve Tailwind conflicts): `OfficerPortrait` is `relative`,
so a caller's `absolute` needs the flag too.
Panels: 1px borders in `neon-cyan/20`-`/30` on `night-raised` surfaces; square corners or
minimal radius. All colors come from `src/theme/tokens.ts` / Tailwind theme: no ad-hoc hex.

## Testing

**Two real servers behind the browser suite.** `playwright.config.ts` starts the API twice: the
usual one on 4010 with `ADMIN=false`, which `live.spec.ts` depends on because it asserts a build
is actually charged, and an admin-mode twin on 4011 with its own database. `live-automations.spec.ts`
rewrites the browser's `/api` traffic to the twin at the network layer, so the Right Hand's standing
orders can be watched on five-second clocks in a real browser, shut and reopened between checks,
without touching the server every other spec relies on.

- Vitest + Testing Library (configured; see `App.test.tsx`): cover the auth form validation, the
  character-select rendering of all 4 presets, and the api client's parse/error paths (mock
  `fetch`).
- Playwright (chromium, dev-server auto-start): a screenshot spec per screen, the layout gates
  above at five viewports, and `live.spec.ts`: the one spec that runs against a **real** server
  and a throwaway database, end to end from registration through ordering a build and waiting for
  the lazy settle to stand it up.
- **Every visual gate has a positive control.** A gate that cannot fail proves nothing, and the
  ones here are exactly the kind that get quietly switched off by a well-meaning fix.

### The red mark

A fight called on the crew's ground is an oxblood tile on the left of the bottom bar on every screen (`unread.fightsOnYou` off `/me`), pulsing, with a count past one, linking to the Battles board. The console's Fights panel calls one on the reviewer for review.
