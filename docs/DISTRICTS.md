# The districts

The world has five cities and they are at three different stages, which is worth knowing before
reading any of this.

| City     | Ground                                                    | Documented here |
| -------- | --------------------------------------------------------- | --------------- |
| Ashfall  | Eight contested and four plots, playable                  | Yes, first      |
| Terminus | Eight contested and four plots, playable                  | Yes, at the end |
| Arca     | Eight contested and four plots, playable since 2026-10-07 | Yes, last       |
| Redline  | None. A name, a nickname and a blurb                      | Nothing to say  |
| Deepcut  | None. A name, a nickname and a blurb                      | Nothing to say  |

Saltmarch, a three-district sketch, held Arca's row until 2026-10-06 and was dropped when the
maintainer chose to keep the world screen at five.

Redline and Deepcut exist so the world screen can show five places (maintainer, 2026-09-24). A city
can be a row in the list long before anybody draws its districts, and `atlas.test.ts` holds the one
rule that keeps that honest: a city with no ground may not be `open`. The city list itself is
`packages/shared/src/city/cities.ts`.

Nothing about a map is generated: a map is only worth learning if it is the same map tomorrow.

Ashfall's half of this file is written from `packages/shared/src/city/districts.ts`, and Terminus's
and Arca's from `packages/shared/src/city/atlas.ts`. If a page and its source disagree, the source is right.

## An id is the name on the tag

A district's id is the name a player sees on its tag, lowercased and hyphenated, with a leading
"The" dropped (maintainer, 2026-09-25). The Steelbelt is `steelbelt` and its page is
`/game/city/steelbelt`; the Blacksite is `blacksite`, the Annexes are `annexes`, the CCS is `ccs`.
A location keeps its district's id as its prefix and adds its own word, so the Kessler Press is
`steelbelt-press`.

Nothing in an id says which city it is in. It used to: every district in Terminus carried a `tm-`
prefix and every one in Saltmarch an `sm-`, and code that wanted the city read the first three
characters. `cityOf` in `atlas.ts` is the question those readers were actually asking, and it is
the only one that still answers.

The four plots in each city are the exception, because they have no tag name to take: a plot's tag
shows whoever lives there, or "Open ground" when nobody does. They keep the names they were
authored under, which is what the tables below print in brackets.

## Ashfall at a glance

Ashfall, "the Frontline", has twelve districts: eight contested holding 61 locations between them,
and four residential plots holding none. (60 until the Steelbelt's Scrap Outpost, 2026-10-23.)

## The Signal Sources

Ashfall's one trait, as the Mausoleums are Arca's and the railway is Terminus's (batch A12,
maintainer 2026-10-23). Every contested district holds one **Signal Source**
(`SIGNAL_SOURCE_IDS` in `city/signal-sources.ts`), its sheet says so beside the district's name,
and it does one thing, `signal_source`, and nothing else:

| District          | Signal Source      | Id                       |
| ----------------- | ------------------ | ------------------------ |
| Neon Docks        | Crane Site         | `neon-docks-cranegate`   |
| Steelbelt         | Scrap Outpost      | `steelbelt-outpost`      |
| Glasshouse Fields | Berm               | `glasshouse-fields-berm` |
| The Annexes       | Unfinished Faculty | `annexes-scaffold`       |
| Chrome Row        | Cathode Tower      | `chrome-row-cathode`     |
| Blacksite         | Watchtower         | `blacksite-watchtower`   |
| The Undergrid     | Laundry Stair      | `undergrid-lair`         |
| CCS               | Command Broadcast  | `ccs-broadcast`          |

- Holding any one lets the crew muster the **Cyphon**, a Wonder of Engineering raised at the
  Garage: 380 damage, 90 vitality, speed 60, armour 20, range 60, morale 70, stealth 40,
  penetration 20, evasion 25, intimidation 5, explosive, two unit slots, 180 seconds a batch base,
  300 caps, 30 supplies, 80 scrap, 40 oil and 20 HQ metal, resistant to ballistic (20) and weak to
  energy (-35). OPEN GROUND and ELEVATED are its good ground, WET and FOGGY its bad. No portrait
  yet: the card draws the silhouette until the art lands.
- **SIGNAL:** a crew may keep fifty Cyphons for every Signal Source it holds
  (`UnitSpec.capPerHold`, `SIGNAL_CAP_PER_SOURCE`), counted everywhere its people stand and on
  the bench, and each Cyphon gains +5 evasion per Source held (`SIGNAL_EVASION_PER_SOURCE`). The
  card's SIGNAL hover prints the crew's own cap and evasion.
- **CROWD CONTROL:** +5% damage for every whole hundred unit slots the enemy side fields in the
  fight (`CROWD_CONTROL_PERCENT_PER_100_SLOTS`).

What each of them did before went with it: the Crane Site's location and gate clock, the Berm's
GUARD figures and its level-5 GUARD pick, the Unfinished Faculty's upgrade discount and sixth build
slot, the Cathode Tower's Signals and stealth, the Watchtower's spy points, the Laundry Stair's
Chemical damage and the Command Broadcast's social attributes. A Signal Source has **no levels**: no upgrade, no price, no pips on its sheet, and holding it is
all there is. A saved row from before 2026-10-23 that carries a level is read as level 1 everywhere
(`heldLevel`), beds included.

## Two kinds of ground

**Residential** districts hold crews. A crew's own district is its base, the eleven structures of
GDD §A1. It can be raided but never captured, so nobody loses everything they built because they
were asleep. There are four of them and they hold no capturable locations.

**Contested** districts hold **locations**: a substation, a pawn shop, a war machine graveyard. Each
is held by somebody, each is takeable on its own, and each pays for as long as you keep it. Take
every location in a district and the district is yours, which pays again through that district's
unified bonus. There are eight of them, holding 60 locations between them.

**A faction holds a district together** (maintainer, 2026-10-07). The members between them need
every location; then every member is paid the unified bonus, the gate is armed for all of them,
and whatever a location pays stays with the member holding it. The named defender of a fight on a
faction-held gate is the member holding the most locations there (ties to whoever held theirs
longest). When a member leaves, is kicked, or the faction disbands, any district that was whole
only because of them stops being whole: its gate falls to level 1 with any raise dropped, and the
units mates had posted on their ground walk home. On the map, a district held whole by your crew
or your faction wears a green tag and your faction's emblem; one held whole by anybody else (another
crew, another faction, the looters or the Combine) wears a red tag and their mark; one nobody holds
whole stays grey and bare. Location tags read the same way for their holder.

**Five levels** (maintainer, 2026-10-06). Every location outside a crew's own district is worked up
from 1 to 5, not 10: each level is a step up from the first, and the last level is a **double
step** (maintainer, 2026-10-09: `LEVEL_STEPS` is 0, 1, 2, 3, 5). So a Market pays 30, 60, 90, 120,
180 caps an hour; the locations whose figure is a share of a fight climb a gentler ladder to 4.75 times
(`COMBAT_LEVEL_SCALE` 1, 1.75, 2.5, 3.25, 4.75); an officer skill lift doubles, a +5 climbing 5,
6, 7, 8, 10 (`OFFICER_LEVEL_SCALE`, maintainer 2026-10-11); the per-level beds every held location gives are seven a step; and a
figure the maintainer gives as "X scaling up to Y" is six even steps from X to Y with level 5 on
the last (`fiveLevelLadder`). Arca's authored ladders keep levels 1 to 4 and pay level 5 at level
4 plus twice the step from 3 to 4 (2026-10-09), and so do the Condemned's door points; counts of
whole things, the pamphlet pins and the rarity odds keep their shape, and the two daily chances (the
Dispensary's stim, the Bounty Wall's golden jobs) take the double step under a 100% top
(2026-10-13). The upgrade to level n costs and takes what the old upgrade to 2n did, so the last one is still 33.7
times the location's own figure. Captured gates outside the home district cap at 5 too, each level priced
and timed as two of the home Gate's and worth 5% of defence; the home district's own structures
keep their 20 levels.

A unit tag a location grants from a level (SAFE DISTANCE, DRUNK, GOOD BOY, PERCEPTION,
and the rest) is on the unit card before the crew has it, greyed out with a cross, and its hover
says what it does and how to get it ("Hold Box Nine at level 5"); granted, it draws as any other
rule (maintainer, 2026-10-09; `city/level-tags.ts`).

A tag two held locations grant to the same unit is level II, its effect doubled, and reads II only
while both are held (maintainer, 2026-10-17). The II is never drawn as a locked tag of its own: the
card names the tag as held, "Good Boy II", with the doubled sentence. What doubling means per tag is
one table, `units/tag-levels.ts` (`TAG_FIGURES`, `TAG_LEVEL_II`); the fold counts the places in
`tagSources`, and `markedUnit` stamps the level the engine reads. Only three tags can reach II today
(maintainer, 2026-10-17, `TAGS_WITH_LEVEL_II`): Good Boy, Drunk and Holds the Line. The other rows
keep their definitions and stay at I however many places grant them. Every tag is one chip shown at
its current level: AD HOC ARMY reads AD HOC ARMY II in place at a level-5 Crate Ring, and no tag
draws a separate greyed II.

| Tag                           | Level I                                                          | Level II                                                          |
| ----------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| Holds the Line                | Morale does not drop                                             | Morale does not drop, and intimidation cannot stop it firing      |
| Safe Distance (not open)      | Intimidation half as effective; range below 50 cannot target     | Intimidation a quarter as effective; range below 70 cannot target |
| Drunk                         | Rabble first, +10% against them                                  | Rabble first, +20% against them                                   |
| Good Boy                      | +10 morale per covered Rabble unit; a dog covers its own 2 slots | +20 morale per covered Rabble unit; a dog covers 4 slots          |
| Perception (not open)         | Enemy stealth halved                                             | Enemy stealth quartered                                           |
| Radioactive (not open)        | A dead body's vitality on its killer over 5 rounds               | Twice its vitality                                                |
| A granted modifier (not open) | Its percentage once                                              | Counted twice: +32% on a shaken target, +80% on a wavering one    |

Where two places grant one tag today: the Kennels and the Doghouse (GOOD BOY on Cyberhounds), the
Mess Room and the Long Ladle (DRUNK on Breakers), and the Outer Berm and the Household Barricade
(Holds the Line on Ironsides). A perk's mark is not a
place and never makes a II.

Every unified bonus is deliberately something _other_ than what its own locations give, so a
district is worth finishing rather than worth farming its best hold. `city.test.ts` fails the suite
if a unified bonus repeats an effect kind already present inside its own district.

## Reading the map

`position` is normalized 0..1 and the renderer scales it to the viewport. **y = 0 is the top of the
frame**, so a lower `y` is further up the city.

The layout is a climb. Water and crews at the bottom (the Docks, Kettle Row, the Steelbelt: the
cheapest ground in the game), the Combine at the top, with the Combine Spire looking down the
middle of the frame from the highest point on it. Difficulty rises with height almost monotonically
across the contested districts, which `city.test.ts` pins as a rank correlation above 0.85, so "further up" and "harder" are the
same direction and a player can read the next rung off the map without opening anything. Distance
costs time: `geography.ts` charges 85 minutes per map unit, so the corner-to-corner journey is about
two hours before any travel bonus.

Allegiance reads across that climb, and since 2026-09-19 it reads as an occupation. The Combine
holds six of the eight contested districts: the water at the bottom (the Docks and the Steelbelt),
the fields on the left, and the whole centre-right climb through the Annexes and the Blacksite to
the Spire. Two are not its: Chrome Row, which is open ground with looters on its best four plots,
and the Undergrid, which the looters hold outright.

That is the shape of the game now. A crew starts in a city that has already been taken, and almost
every direction it can walk is Combine ground.

One caution for anyone editing the list: **order is the art seed**. `art/manifest.ts` seeds
`district-*` off each entry's index in `CITY_DISTRICTS`, so moving an entry renumbers the seed of
every district after it. The list stays in first-authored order and the two districts added later
are appended at the end rather than filed with their own kind. Read the map by `kind`, never by
position in the array.

## The city at a glance

In catalogue order, which is the order the array is authored in and the order the plot numbers
are handed out in. It is not map order and not difficulty order.

`Open` is how many of a district's plots start unoccupied. It is the number that decides whether
the district's gate is armed: one party holding all of it is what arms a gate, and a gate is the
only thing a crew can hit on shut ground. Chrome Row and Glasshouse Fields are the two ways in.

`Difficulty` is a number the server reads (garrison size, musters, spy counters, mission pay) and
no screen prints (maintainer, 2026-09-30). Plots have none, so their cell is empty.

| District                                     | Kind        | Held by                | Difficulty | Position (x, y) | Holds | Open | Leader          |
| -------------------------------------------- | ----------- | ---------------------- | ---------- | --------------- | ----- | ---- | --------------- |
| Neon Docks                                   | contested   | Combine                | 1          | 0.15, 0.9       | 7     | 0    |                 |
| Unclaimed Player District (`ashen-terraces`) | residential | independent            |            | 0.84, 0.62      | none  |      |                 |
| Unclaimed Player District (`kettle-row`)     | residential | independent            |            | 0.38, 0.82      | none  |      |                 |
| Steelbelt                                    | contested   | Combine                | 2          | 0.63, 0.83      | 7     | 0    |                 |
| Chrome Row                                   | contested   | looters                | 4          | 0.3, 0.62       | 8     | 4    |                 |
| The Undergrid                                | contested   | looters                | 5          | 0.55, 0.58      | 7     | 0    |                 |
| The Annexes                                  | contested   | Combine                | 6          | 0.76, 0.38      | 7     | 0    | The Syndic      |
| Glasshouse Fields                            | contested   | Combine                | 3          | 0.1, 0.58       | 8     | 2    |                 |
| Blacksite                                    | contested   | Combine, seat of power | 8          | 0.33, 0.3       | 8     | 0    | The Executioner |
| CCS                                          | contested   | Combine, seat of power | 10         | 0.57, 0.13      | 8     | 0    | Directive Xero  |
| Unclaimed Player District (`upper-roofs`)    | residential | independent            |            | 0.91, 0.79      | none  |      |                 |
| Unclaimed Player District (`south-quay`)     | residential | independent            |            | 0.78, 0.93      | none  |      |                 |

## The Combine

Six districts, one regime, and four units that are never yours: the **Civic Levy** (conscripts with
surplus blades), the **Greycoats** (government infantry), the **Street Enforcers** (riot plate and
shock batons) and the **Suppressors** (a belt-fed gun on a tripod). They live in
`packages/shared/src/units/catalog.ts` behind `UnitSpec.faction`, which is what keeps them off
every roster, every muster bench, the census, the Scrapyard and the balance sheet.
`units/faction.test.ts` sweeps every feat, every mission and every blueprint to prove no content
path can put one on a player's books.

Which units stand where is `combineGarrison` in `packages/shared/src/city/combine.ts`, and it steps
with difficulty: Levy on the Docks, Greycoats behind them, Enforcers from the Annexes, Suppressors
from the Blacksite, all three in the CCS. How _many_ is `combineSlotBudget`, and it is measured in
**unit slots** rather than bodies, which matters: a Suppressor is four slots and a Levy is one, so
counting heads made the Blacksite four times the army the Annexes was at two rungs' difference.

The looters stand on the same budget (maintainer, 2026-09-29), in their own Razors and Scrapers
(`looterGarrison`), and a muster called out by a declaration is the same share of it for either
party. So a district's difficulty is one number whoever holds it: before, looters were a head count
on a flatter line of their own, and Chrome Row at 4 and the Undergrid at 5 fell to 20 Razors while
the Glasshouse Berm at 3 wanted 40. Measured on the real settle after the change (smallest Razor
column taking the district's hardest ordinary plot 9 fights in 12, leaders dead; pinned as a climb
by `apps/server/src/city/difficulty-ladder.test.ts`; re-walked 2026-10-01 after the Greycoat
went to 112 offense and the Suppressor to 400, which moved the Glasshouse and the Blacksite only,
and again 2026-10-02 after "outnumbered" started counting unit slots, which raised everything from
difficulty 6 up; the two top mixes were re-shared that day to keep the climb, 7 and 8 to 60%
Enforcers and 40% Suppressors, 9 and 10 to 10% Greycoats, 35% Enforcers and 55% Suppressors;
and again 2026-10-05 after morale started reading wounds, which lifted 7 and 8 a rung each and left
9 and 10 level with them, so 9 and 10 went to 5% Greycoats, 30% Enforcers and 65% Suppressors):

| District          | Holder, difficulty | Hardest ordinary plot         | Razors |
| ----------------- | ------------------ | ----------------------------- | ------ |
| Neon Docks        | Combine, 1         | `neon-docks-cranegate`        | 10     |
| Coldwater Halt    | looters, 1         | `coldwater-halt-signal`       | 14     |
| Steelbelt         | Combine, 2         | `steelbelt-junkyard`          | 20     |
| Ironmouth         | looters, 2         | `ironmouth-arches`            | 20     |
| Glasshouse Fields | Combine, 3         | `glasshouse-fields-berm`      | 24     |
| Marshalling Yards | looters, 3         | `marshalling-yards-signalbox` | 34     |
| Chrome Row        | looters, 4         | `chrome-row-cathode`          | 48     |
| Bonded Row        | looters, 4         | `bonded-row-crated`           | 57     |
| The Undergrid     | looters, 5         | `undergrid-lair`              | 68     |
| Telemetry Hill    | Combine, 6         | `telemetry-hill-array`        | 114    |
| The Annexes       | Combine, 6         | `annexes-scaffold`            | 114    |
| Viaduct           | Combine, 7         | `viaduct-workshop`            | 272    |
| Blacksite         | Combine, 8         | `blacksite-pile`              | 323    |
| Last Platform     | Combine, 9         | `last-platform-armoury`       | 323    |
| Blockhouse        | Combine, 10        | `blockhouse-chapel`           | 457    |
| CCS               | Combine, 10        | `ccs-armory`                  | 384    |

With its leader standing, a coarser walk (a root of two between rungs) read the Annexes at 113, the
Blacksite at 226 and the CCS past 320 before the 2026-10-02 re-walk, and was not re-taken then: the
leaders are a second climb on top of the garrison, and the figures above it moved up.

### The three who run it

Each commands a district and stands on exactly one plot in it. His power covers every Combine
defence in his district while he lives; his body fights only where it stands. Take that plot and he
is dead for the whole world, and the district fights without them from then on.

| Leader          | District  | Stands on        | What they are worth                                                                                                                                                                                             |
| --------------- | --------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Syndic      | Annexes   | Annexe Uplink    | Standing Orders: +25 penetration and +25 armour to the Combine's own line in the Annexes. Nothing at all on the sheet of whoever is sent against it. She is the one woman among the three.                      |
| The Executioner | Blacksite | Blacksite Armory | Any attacking unit brought down to 30% of its vitality is finished where it stands, and what it had left is lost.                                                                                               |
| Directive Xero  | CCS       | Chosen Chapel    | His side fights at 100 morale and cannot be intimidated, and the attackers who would have been intimidated change sides and fight for him, for that fight only. After it they are dead, on a plot as at a gate. |

Directive Xero is the wall the whole map climbs towards. Measured on 2026-09-20 against a crew mix
sized in unit slots: the CCS wants about 230 slots to take a plot without him, and more than 400
with him, because Change of Heart turns the part of your line that §D3 would have silenced into
part of his. The report counts his turncoats in Died, and so do the Bone Market's refund and the
flawless-win feats, with a line of its own saying how many he turned (maintainer, 2026-09-29).

## Contested districts

### Neon Docks

`neon-docks`, called the Docks. Difficulty 1 of 10, Combine ground, at 0.15, 0.9 on the map.

Container stacks and a waterfront the Combine stopped patrolling years ago. Cheap ground, and far enough from the spire that nobody important looks at it.

The starter target. Difficulty 1, seven cheap holds, and close enough to the residential plots that a new crew’s first campaign is a real one rather than a march. It used to be the starter _home_; it was opened up as contested ground so that there would be something a first crew could actually take.

Garrison before anybody takes it: a thin line of Civic Levy with surplus blades.

**Unified bonus, The Whole Waterfront:** 15% off what the supply run charges and a 15% better rate
at the Broker, flat, for holding every location in the district (Ashfall rework, batch A2,
maintainer 2026-10-17; it was 12 points off market prices). Everything not made in this city came
over this quay, so a crew holding all of it buys at the boat's price. Two lines on one bonus: the
`neon-docks` entry in `UNIFIED_BONUSES` carries `bonus` (`supply_discount`) and `also`
(`broker_rate`), both folded by `territoryEffectsFor` on the same condition.

Reworked in batches A1 and A2 of the Ashfall rework (maintainer, 2026-10-17). Every figure is
levels 1 to 5, the last step double.

| Location           | Ground                       | What holding it pays                                                                                                                                                                                                       |
| ------------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tideline Market    | Crammed II, Noisy II, Wet I  | Once a game day, buy one of the Runner's lots at its opening price, there and then: the lot leaves the auction and every bid on it goes back. The same at every level. No caps (`runner_buy_now`, `POST /market/buy-now`). |
| Dockside Pumphouse | Wet II, Noisy I, Crammed I   | Oil only: 25, 34, 43, 52, 70 an hour. No supplies.                                                                                                                                                                         |
| Runners' Tunnel    | Crammed II, Dark II, Eerie I | 5, 7, 9, 11, 15% off every mission's clock, in any city. Written as 5, 8, 10, 12 and 18 points into the mission clock so the time saved reads the maintainer's figures through `missionSpeedCut` and the divisor.          |
| The Wet Galley     | Crammed II, Noisy II         | Supplies only: 25, 34, 43, 52, 70 an hour. No morale, no beds.                                                                                                                                                             |
| Moored Barges      | Crammed II, Wet I, Noisy I   | Unit slots only: 30, 50, 70, 90, 130. No caps.                                                                                                                                                                             |
| Crane Site         | Elevated II, Windy II        | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. It was location upgrades and gate raises sooner.                            |
| Chandlery          | Crammed II, Dark I, Wet I    | Loot capacity: +5, 7, 9, 11, 15%.                                                                                                                                                                                          |

### Steelbelt

`steelbelt`, called the Belt. Difficulty 2 of 10, Combine ground, at 0.63, 0.83 on the map.

Rolling mills, press houses and a furnace row that has not gone cold in thirty years. The Combine holds every works on the Belt and keeps the gate shut behind them, and the crews who work it clock in under Greycoat guns.

Working industry, not a scrapyard: presses on shift, furnaces lit, a pump row selling to the hauliers. The id is still `steelbelt` because every location id and every saved control row is keyed on it.

Garrison before anybody takes it: Civic Levy with a squad of Greycoats behind them.

**Unified bonus, Hauled Off the Belt:** Carrier-tier units muster with no supplies on the bill, and carry 25% more loot, for holding every location in the district (Ashfall rework, batch A4, maintainer 2026-10-17; it was Run of the Belt, 2% off every muster). `tier_supplies_free` drops the supplies line in `musterCost` (`suppliesFree`, quoted on the roster as `UnitOption.suppliesFree`), and `tier_loot` lands in `lootPercentByTier`, which every carry quote and settle reads beside the Straw Sack's `carrierFlat`.

Every location here was reworked in batches A3 and A4 of the Ashfall rework (maintainer, 2026-10-17); every figure below is levels 1 to 5, the last step double.

| Location          | Ground                       | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Press House       | Noisy III, Crammed II        | Scrap only: 40, 65, 90, 115, 165 an hour. No planks. Renamed from No. 4 Press House; the id stays `steelbelt-press`, which already follows the name.                                                                                                                                                                                                                                                                                               |
| Junkyard          | Eerie II, Toxic I            | The one place the Colossus is mustered: its blueprint (a clause the document adds), the Gauntlet at 15, the Scrapyard at 18 and the Junkyard held. While held, the Colossus +150, 300, 450, 600, 900 vitality and +75, 150, 225, 300, 450 damage; at level 5 a golden SQUASH (any unit with speed under 40 takes double damage from it). Was the Breaker's Yard (`steelbelt-bonefield`) until 2026-10-19, which paid components and a machine cut. |
| Toolhouse Pawn    | Crammed III, Dark I          | 10, 12, 14, 16, 20% more caps off every mission (`mission_caps`, `withMissionCaps`, quoted on the board and paid at the return). Caps only. No loot capacity.                                                                                                                                                                                                                                                                                      |
| Slag Bowl         | Hot I                        | Rabble units only: +5, 6, 7, 8, 10 morale and the same evasion. No speed.                                                                                                                                                                                                                                                                                                                                                                          |
| Furnace Row Pumps | Toxic II                     | Oil only: 30, 50, 70, 90, 130 an hour. At level 5 the Generator's paid burn takes 30% off the build queue rather than 25% (`build_boost_extra`, `buildBoostPercentFor`): the purchase re-times, the order clock, the gate raise, `/me`'s `buildBoostPercent`, the burn notice and the button's tooltip all read it. No scrap.                                                                                                                      |
| Doghouse          | Noisy III, Crammed I, Dark I | Exactly the Kennels: opens Cyberhounds (the requirement names the Kennels or the Doghouse, with the Infirmary at 6); your Cyberhounds +5, 10, 15, 20, 30 armour and +30, 60, 90, 120, 180 vitality and damage; GOOD BOY at level 5. Held with the Kennels, both ladders pay (twice the figures) and GOOD BOY is GOOD BOY II. No intimidation.                                                                                                      |
| Shift Canteen     | Crammed II, Noisy II, Hot I  | The holder names one Rabble unit type, which takes +10, 18, 26, 34, 50 damage and vitality, flat (`canteen_choice`). Named on the Reactor Shed's picker and route (`POST /city/reactor`), locked 12 hours once named. No supplies, morale or beds.                                                                                                                                                                                                 |
| Scrap Outpost     | Elevated II, Windy II        | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. New on 2026-10-23, on the watchtower at the palisade's corner, left of the Press House (`steelbelt-outpost`).                                                                                                                                                                                       |

### Chrome Row

`chrome-row`, called the Old City Center. Difficulty 4 of 10, independent ground, at 0.3, 0.62 on the map.

What is left of downtown: bank halls turned into markets, a picture house that never closed, and a transmitter mast nobody has managed to hold for a whole season.

The old downtown. Eight holds, the widest spread of kinds on the map, and the district a crew usually takes second.

Garrison before anybody takes it: the looters on the plots they squat. The district screen counts
them rather than promising a sentence (maintainer, 2026-09-30).

**Unified bonus, The Row Keeps the Books:** every feat you collect pays 20% more resources and XP (`feat_reward`; items, units, boosts and pages as written), for holding every location in the district. It replaced 10% faster missions on 2026-10-18.

| Location                    | Ground                        | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Courtroom                   | Noisy III, Crammed II         | Exactly the Trophy Hall (`trophies`), a separate source: its own wall of every unit type killed while it is held, paying 10 HQ metal and 100 of every other resource a day per ticked type, times 1, 1.5, 2, 2.5, 3.5 by level, plus 250, 500, 750, 1000, 1500 player XP a day for each ticked type (2026-10-19). Was the Exchange (`chrome-row-exchange`) until 2026-10-18; no ground cuts market prices now. |
| Cathode Tower               | Elevated III, Windy II        | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. It was Signals on every officer and stealth on Wonders and Specialists.                                                                                                                                                                                         |
| Overlook                    | Elevated II, Windy I          | Your Specialist-tier units +5, 6, 7, 8, 10 range. No defence.                                                                                                                                                                                                                                                                                                                                                  |
| Saint Ferrous               | Crammed II, Noisy II, Eerie I | An officer hurt in a fight is laid up 20, 24, 28, 32, 40% less of the twelve hours (`officer_healing`, stamped when they are hurt). The Cold Store's Stitcher aura: each of your Stitchers in a fight gives every other non-Stitcher unit on your side +1, 2, 3, 4, 5 vitality. Held with the Cold Store, the two auras add. No unit vitality.                                                                 |
| Statue of the Revolutionary | Elevated I                    | The holder names one unit tier (Rabble, Heavy, Wonders of Engineering, Legendary or Specialists, never Carriers) and every unit of it takes +15, 17, 19, 21, 25 morale (`tier_morale_choice`). Named on the Reactor Shed's picker and route (`POST /city/reactor`), locked 12 hours once named, the one lock every location choice shares (`LOCATION_CHOICE_LOCK_MS`). No flat morale.                         |
| The Regal                   | Dark III, Crammed II, Eerie I | Every officer +5, 6, 7, 8, 10 Diplomacy, Improvisation, Deception and Encyclopedia. No morale.                                                                                                                                                                                                                                                                                                                 |
| The Cracked Anvil           | Crammed III, Noisy II, Dark I | Your units +5, 6, 7, 8, 10 armour per modification fitted (`modification_armor`, the Bellfounders' channel, inside the 100 cap): three modifications at level 5 is +30. No morale.                                                                                                                                                                                                                             |
| Coin-Op Row                 | Noisy III, Dark II, Crammed I | Caps only: 70, 100, 130, 160, 220 an hour. No muster speed.                                                                                                                                                                                                                                                                                                                                                    |

### The Undergrid

`undergrid`, called the Power Spine. Difficulty 5 of 10, looter ground, at 0.55, 0.58 on the map.

The Combine meters the whole undercity from down here. Bundled conduit running the walls like roots, transformer housings the size of buildings, and older tunnels underneath that are on nobody’s drawings.

The Combine’s metering floor for the whole undercity, and the one district the looters hold outright: every plot squatted and the gate shut.

Garrison before anybody takes it: the looters on the plots they squat. The district screen counts
them rather than promising a sentence (maintainer, 2026-09-30).

**Unified bonus, The Spine Pays for Research:** every research rung costs 20% less, a plain share after the Lab's cut, for holding every location in the district (2026-10-19; it was 12% faster building).

| Location             | Ground                                | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Undergrid Substation | Noisy II, Toxic II, Crammed I         | The city's generator: a switch the holder throws ON or OFF (`power_switch`, `POST /city/power`, 6-hour cooldown like the lamps), taken ON. ON changes nothing. OFF makes every location in the district at least Dark I to IV by level, and Cold at the same tier on a day whose weather is Cold; at level 5 every location in the city at IV. Only while a crew holds it. No oil.                                              |
| Frankenstein’s Lab   | Dark II, Hot II, Noisy II             | The only place that musters the Abomination (Gauntlet 15 and the Lab held, plus the legendary infamy rank at the muster). While held it has +100, 200, 300, 400, 600 damage and vitality; at level 5 it is UNDEAD (it rises at half its vitality and damage until a rise would be under 100, and one standing at the end counts as never having fallen). Was Transformer Vault 9 (`undergrid-vault9`) until 2026-10-19. No oil. |
| Weeping Junction     | Crammed II, Dark II, Wet II           | The Ash Walkers only: holding it is part of their muster requirement, they have +25, 50, 75, 100, 150 damage and vitality while it is held, and a golden AMBUSH at level 5. No stealth.                                                                                                                                                                                                                                         |
| Underground Camp     | Toxic III, Noisy II, Crammed I        | +30, 45, 60, 75, 105 unit slots, and +50, 60, 70, 80, 100 vitality on every unit with an UNDERGROUND advantage (the Ash Walkers). Was the Reagent Works (`undergrid-reagent`) until 2026-10-19; its tag sits above the shacks left of the gate. No oil.                                                                                                                                                                         |
| Old Customs Run      | Crammed III, Dark II, Eerie I         | Travel inside Ashfall 10, 12, 14, 16, 20% shorter, on the Bricked Arches' per-city channel: the road legs of every mission worked in Ashfall, and the road of a unit move between the crew's places when both ends are in Ashfall. Never a battle column. No mission speed.                                                                                                                                                     |
| Lamplight Depot      | Dark II, Crammed II, Noisy I          | Supplies 40, 60, 80, 100, 140, HQ metal 10, 15, 20, 25, 35 and planks 40, 60, 80, 100, 140 an hour. No travel speed.                                                                                                                                                                                                                                                                                                            |
| Laundry Stair        | Toxic II, Eerie II, Dark I, Crammed I | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. It was more damage on Chemical units.                                                                                                                                                                                                                                            |

### The Annexes

`annexes`, called the Tech District. Difficulty 6 of 10, Combine ground, at 0.76, 0.38 on the map.

Faculty buildings the Combine never closed, because it was easier to move in. Everything worth knowing in this city is written down somewhere in here.

The university the Combine moved into instead of closing. Research, optics and signal, plus the only construction crane outside the Spire.

Garrison before anybody takes it: Greycoats with Street Enforcers on the corners.

**Unified bonus, Nobody Sees You Coming:** units with stealth above 50 in the fight are 10% stronger, +10% damage and vitality, for holding every location in the district. The stealth is the unit's as it fields it: sheet, cards and every ground bonus to stealth, before an enemy's PERCEPTION. It was +20% unit stealth.

| Location           | Ground                            | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Faculty Annexe     | Crammed III, Dark II, Noisy I     | A blueprint page a day, of a blueprint not finished and a page not held, two at level 5, on odds rows 1, 2, 3, 4, 4 of `RARITY_ODDS_BY_LEVEL` (the Joker's luck applies); every officer +5, 6, 7, 8, 10 Encyclopedia, Communication and Medicine. No research speed.                                                                                                                                                                                                      |
| Annexe Uplink      | Elevated III, Windy III           | Special missions and nothing else: each job dealt on the holder's Miscellaneous board has a 20% chance to be found by the Uplink, marked "Found by Annexe Uplink" on the card, paying 20, 24, 28, 32, 40% more resources and XP and sure of a blueprint page the crew does not hold (on odds row 1, row 2 at level 5; the Joker's luck applies). Rolled per crew and board, so the same card is special on every read. No spy points, and it no longer opens the Specter. |
| Quiet Ward         | Cold III, Eerie III, Crammed I    | The Twins only: the one place that trains them (their blueprint, the Lab at 12 and the Ward held); +50, 100, 150, 200, 300 damage and vitality on them; at level 5 a golden SCARECROW (the fight's ground turns Eerie I at 10 Twins on their side, allies' counted, II at 50, III at 200, IV at 500, never lowering what is there). No unit vitality, and the Juggernauts no longer come from it.                                                                         |
| Cold Row           | Hot III, Noisy III, Crammed I     | Scrap and HQ metal 20, 30, 40, 50, 70 an hour each.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Orrery             | Dark IV, Eerie II, Crammed I      | Research 10, 12, 14, 16, 20% cheaper (a plain share after the Lab's cut, added to the Undergrid's 20); every officer +5, 6, 7, 8, 10 Navigation, Analysis and Cybernetics. No research clock, no spy points.                                                                                                                                                                                                                                                              |
| Umbral Hideout     | Crammed III, Dark II, Elevated II | Ghosts only: holding it is what musters them, beside the Gauntlet at 6. Their sheet stealth is 75, and the Hideout makes it 75, 80, 85, 90, 90 with +50, 100, 150, 200, 200 damage; at level 5 they gain FOCUS. Called Nine Roofs until 2026-10-19 (`annexes-loft`); no spy points, no intimidation.                                                                                                                                                                      |
| Unfinished Faculty | Elevated III, Open II, Windy II   | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. It was cheaper location upgrades and a sixth build slot at level 5; the build queue tops out at five again.                                                                                                                                                                                                                |

### Glasshouse Fields

`glasshouse-fields`, called the Green Belt. Difficulty 3 of 10, Combine ground, at 0.1, 0.58 on the map.

State hydroponics behind a fence. Everything the undercity eats is grown here, and none of it is sold here.

State hydroponics on the western flank. Government ground, but the softest of it: difficulty 3, and the usual way in for a crew that is not ready for the Undergrid.

Garrison before anybody takes it: Civic Levy with a squad of Greycoats behind them.

**Unified bonus, The Green Belt Is Fed:** every unit costs 20% less supplies to muster, a plain share off the supplies line after its taper (`muster_supplies_cut`, `musterCost`'s `suppliesCutPercent`, quoted on the roster as charged), for holding every location in the district (Ashfall rework, batch A5, 2026-10-17; it was 15% muster speed).

Every location here was reworked in batch A5 of the Ashfall rework (maintainer, 2026-10-17); every figure below is levels 1 to 5, the last step double.

**The Loose End is pending a new area.** The Hauler Yard stopped opening her, and her ground clause now names no place (`UNITS_PENDING_AN_AREA`), so no crew can field her and her card reads "No place trains it yet" until the maintainer writes her area.

| Location             | Ground                      | What holding it pays                                                                                                                                                                                                                                                                                        |
| -------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Glasshouse Intake    | Wet III, Noisy I, Crammed I | The supplies and planks shelves 10, 14, 18, 22, 30% bigger (`storage_resource`, read through `storageCapacityFor` wherever a ceiling is). No supplies an hour.                                                                                                                                              |
| Fieldgate Market     | Crammed II, Noisy II        | 50, 70, 90, 110, 150 caps an hour, and supplies on the supply run a flat 20% cheaper at every level (`supply_discount` on `supplies`, quoted on the board as charged at the till, and held by the Broker's caps guard).                                                                                     |
| Berm                 | Elevated II, Windy II       | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. It was the GUARD units’ vitality and range, and a GUARD pick at level 5.                                                                                     |
| Hauler Yard          | Noisy I, Windy I            | Every officer +5, 6, 7, 8, 10 Strength, Stamina and Toughness. No vehicle or road cuts, and it no longer opens the Loose End.                                                                                                                                                                               |
| The Long Ladle       | Crammed III, Noisy I, Hot I | Exactly the Mess Room: opens the Breakers (their clause names the Mess Room or the Long Ladle, with Gauntlet 4); your Breakers +0, 20, 40, 60, 100 damage and +0, 30, 60, 90, 150 vitality; DRUNK at level 5. Held with the Mess Room, both ladders pay and DRUNK is DRUNK II. No supplies, morale or beds. |
| Chapel of the Furrow | Eerie II, Dark II, Cold I   | Rabble units only: +5, 6, 7, 8, 10 morale. No officer skills, no steady nerve (no ground pays that rule now; the Chaplain perk and the Veteran's rung still do).                                                                                                                                            |
| Fence Camp           | Crammed II, Noisy I, Cold I | Unit slots only: 50, 80, 110, 140, 200. No caps.                                                                                                                                                                                                                                                            |
| Glasshouses          | Hot III, Wet II, Crammed I  | Supplies 40, 60, 80, 100, 140 and planks 30, 45, 60, 75, 105 an hour.                                                                                                                                                                                                                                       |

### Blacksite

`blacksite`, called the Military District. Difficulty 8 of 10, Combine ground and a seat of Combine power, at 0.33, 0.3 on the map.

Hardened ferrocrete, layered berms, and a Combine rifle company that has never had to leave. The first place anyone learns not to walk into.

A seat of Combine power (`seatOfPower: true`), so taking it counts as replacing the Combine rather than robbing it.

Garrison before anybody takes it: Street Enforcers behind Suppressor positions.

**Unified bonus, Taught to Take Walls:** +5% damage on every unit in a fight at a district gate where you attack, as the principal or as an attacking ally (an ally's column carries its own crew's bonus), for holding every location in the district (batch A11, 2026-10-23). It was The Garrison Is Yours, +15% unit offense everywhere.

Every location below was reworked in batch A10 (maintainer, 2026-10-22) and does only what is written.

| Location         | Ground                                       | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blacksite Armory | Crammed IV, Dark II, Cold I                  | Every unit of yours that deals Ballistic damage takes +10, 12, 14, 16, 20 armour. No muster or modification cuts (batch A10, 2026-10-22).                                                                                                                                                                                                                                                                                                                                                                         |
| Outer Berm       | Crammed III, Elevated III, Windy I           | The first Ironsides muster ground (`IRONSIDES_MUSTER_GROUNDS`): holding one is required to muster Ironsides, on top of their buildings. Every muster ground pays the same (`IRONSIDES_MUSTER_GROUND`): Ironsides +75, 150, 225, 300, 450 vitality and HOLDS THE LINE, II while two Ironsides muster grounds are held (the CCS's Household Barricade granted the tag until 2026-10-23 and no longer does). No defence. Ironsides muster on eight minutes a batch base since 2026-10-23 (480 seconds; it was four). |
| Watchtower       | Elevated IV, Windy III                       | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. It was spy points and defensive spy points.                                                                                                                                                                                                                                                                                                                        |
| Robot Pit        | Noisy IV, Crammed III, Hot I                 | The enemy dead your Wonders of Engineering are credited with pay 20, 24, 28, 32, 40% more infamy, in declared fights and battle jobs (the Geppetto's robots count, being Wonders). It paid double for the intimidated dead before.                                                                                                                                                                                                                                                                                |
| Motor Pool       | Toxic II, Noisy II                           | Every vehicle carries 10, 12, 14, 16, 20% more units, rounded up per machine. No unit vitality.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Drill Hall       | Noisy III, Crammed II, Hot II                | One more training session a day at levels 1 to 4, two at level 5, and every officer +1, 2, 3, 3, 5 on every physical attribute (the Parade Ground's shape).                                                                                                                                                                                                                                                                                                                                                       |
| Psychic Ward     | Eerie IV, Crammed III, Toxic I               | Where Hollow Men are mustered (named in their requirements, beside their structures and their blueprint), taken over whole from Arch Nineteen. Your Hollow Men: +50, 100, 150, 200 vitality and +30, 60, 90, 120 damage at levels 1 to 4; level 5 keeps level 4's and adds Terror, the one Terror every unit shares. No battle stims.                                                                                                                                                                             |
| Pile             | Toxic IV, Hot II, Eerie II, Dark II, Foggy I | Scrap and planks 30, 45, 60, 75, 105, HQ metal 10, 15, 20, 25, 35 and oil 20, 30, 40, 50, 70 an hour. No oil efficiency.                                                                                                                                                                                                                                                                                                                                                                                          |

### CCS (Civic Command Sector)

`ccs`, called the Spire. Difficulty 10 of 10, Combine ground and a seat of Combine power, at 0.57, 0.13 on the map.

The surface spire the government rules from, and the household guard that has never been tested. Taking this is not a raid. It is the end of something.

The last district in the game. The other seat of power, difficulty 10, at the top of the frame.

Garrison before anybody takes it: Suppressors, Enforcers and Greycoats, and whatever the spire can wake.

**Unified bonus, The Spire Is Taken:** one level of **ANTI-COMBINE** (+10% damage and vitality against the Combine in declared battles) for holding every location in the district (maintainer, 2026-10-07: every city's last district pays this, and the levels stack to +30%). It was 20% off market prices until then.

| Location            | Ground                                      | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command Uplink      | Elevated IV, Windy III                      | The card your Overseer holds at the faction table pays 30, 34, 38, 42, 50% more, and the whole table is paid the lifted figure (the Ace's +10% damage at S+ is +13% at level 1, +15% at level 5). Only while you hold a seat, and only after its Onboarding; the faction window's card line says "boosted by Command Uplink". No spy points (batch A11, 2026-10-23).                                                                                                            |
| Combine Armory      | Crammed IV, Dark III, Cold II               | Per modification fitted to a unit: +5 armour at every level and +50, 60, 70, 80, 100 vitality. No muster or modification cuts (batch A11, 2026-10-23).                                                                                                                                                                                                                                                                                                                          |
| Household Barricade | Crammed IV, Elevated III, Cold I            | Your units fight 10, 12, 14, 16, 20% better defending at a gate, your home gate or a captured one you hold (+damage and +vitality, `gate_fight`). No defence, and no HOLDS THE LINE for the Ironsides (batch A11, 2026-10-23).                                                                                                                                                                                                                                                  |
| Command Broadcast   | Crammed III, Dark III, Eerie II             | A Signal Source (batch A12, 2026-10-23) and nothing else: opens the Cyphon, and every Source held is +50 to their cap and +5 to their evasion. It was social attributes on every officer.                                                                                                                                                                                                                                                                                       |
| Ascension Clinic    | Cold IV, Eerie III, Crammed II, Toxic I     | The Juggernauts only (batch A12, 2026-10-23): it musters them (their door clause names it beside the Reliquary Lab) and pays twice what the Lab's door pays at the same level: range 40 at 2, vitality 200 and Wet, Cold and Snowy as home at 3, damage 100 and TAUNT II at 4, BLOWOUT II at 5. TAUNT II counts the wall twice towards its share of the line; BLOWOUT II bursts over twice its slots. A crew holding both is paid the better of each. No vitality for everyone. |
| Unfinished Wing     | Elevated IV, Windy III, Noisy I             | Unit slots only: 125, 175, 225, 275, 375 (batch A12, 2026-10-23). No build speed and no planks.                                                                                                                                                                                                                                                                                                                                                                                 |
| Martyrs’ Ground     | Eerie IV, Dark II, Cold II                  | Remember the martyrs: +0.5, 0.6, 0.7, 0.8, 1 infamy for every unit slot of your own units that dies in combat, in declared fights and battle jobs, the fight's total rounded down (batch A12, 2026-10-23). No infamy percent, no caps.                                                                                                                                                                                                                                          |
| Chosen Chapel       | Elevated III, Eerie III, Dark II, Crammed I | Caps 300, 350, 400, 450, 550 an hour and +5, 6, 7, 8, 10 morale on every unit (batch A12, 2026-10-23). No intimidation. Still a Combine chapel for the feats.                                                                                                                                                                                                                                                                                                                   |

## Residential districts

Four plots, where crews live. They hold no locations, they cannot be captured, and they can be
raided by anybody but their own resident. They differ only in where they sit. A plot has no
difficulty (maintainer, 2026-09-30): what stands behind its gate is whatever its crew built, so no
number authored against the ground could say how hard it is to hit, and none is shown to players.
An unclaimed plot opens as a window over the city map rather than as a screen of its own.

### `ashen-terraces`

At 0.84, 0.62. No capturable locations.

Stepped tenements up the northern slope, burnt once and rebuilt out of what was left. Whoever holds it can see the whole city coming.

### `kettle-row`

At 0.38, 0.82. No capturable locations. The starter district: every new crew is settled here.

A long terrace along the southern cut, boilers venting into the street. Warm, loud, and nobody asks where anybody came from.

### `upper-roofs`

At 0.91, 0.79. No capturable locations. Home of the seeded AI rival.

Roofs stacked on roofs above the wall, reached by ladders somebody bolted on in the dark. Nothing official has been up here in years and the view is the whole northern approach.

### `south-quay`

At 0.78, 0.93. No capturable locations.

The tail of the market where the stalls give out and the cut comes back up to meet the street. Damp, cheap, and out of everybody else’s way.

### What a plot is called

All four are stored under the name `Unclaimed Player District` and a claimed one is never drawn
under it. `districtDisplayName` decides what a screen says: a plot answers with the name of the crew
living on it, yours or anybody's, and an empty one with `Unclaimed Player District` (maintainer,
2026-10-06). Until then the other plots were numbered `Player District I`, `II`, `III` to keep a
stranger's crew name off the map; the ruling is that a claimed plot is simply that crew's. The
empty plot's name is reserved: a crew cannot call itself `Unclaimed Player District`.

`kettle-row` is the starter district (`STARTER_DISTRICT_ID`) and `upper-roofs` is where the seeded
AI rival lives (`BOT_DISTRICT_ID`). Neither is arbitrary. A starter home has to be ground nobody can
take, and it has to sit low and left so that the Spire reads as the far side of the city: from Kettle
Row, downtown is 18 minutes away and the Spire is 61. The rival is never the starter district, or
the rival would be the player's landlord.

## Locations that gate units

A unit's requirement can name the ground it comes from, authored on the unit rather than on the map
(`units/catalog.ts`). Since 2026-10-14 there are no location types: a clause names the locations
that satisfy it, by id, so renaming a place cannot move a gate and a new place opens nothing until
a unit's list names it. A `location` clause (any one of a list held) also cuts the unit's muster by
the best level held among them; a `place` clause names one location and cuts nothing; a door is a
`unit_door` bonus on the ground itself, with any other locations that do as well listed on the
clause. The card reads "Hold X in Y, or Z in W".

| Unit               | Needs one of these held                                      | Where                            |
| ------------------ | ------------------------------------------------------------ | -------------------------------- |
| Cyberhounds        | The Kennels, the Doghouse                                    | Bonded Row (Terminus), Steelbelt |
| Juggernauts        | the Reliquary Lab (a door), the Ascension Clinic (doubled)   | The Cloisters (Arca), the Spire  |
| Cyphon             | any Signal Source (2026-10-23)                               | One in every Ashfall district    |
| Hollow Men         | the Psychic Ward, by name (2026-10-22)                       | Blacksite                        |
| Ironsides          | an Ironsides muster ground: the Outer Berm (2026-10-22)      | Blacksite                        |
| Condemned          | the Watch Cell, by name (a door)                             | Saint's Rest, Arca               |
| The Crimson Dancer | the Crimson Stage, by name (a door)                          | Bloodstone, Arca                 |
| The Specter        | nowhere yet: pending an area in the fourth city (2026-10-19) | none                             |
| The Abomination    | Frankenstein’s Lab, by name (2026-10-19)                     | The Undergrid                    |
| The Colossus       | the Junkyard, by name (2026-10-19)                           | Steelbelt                        |
| The Saint          | the Saint's Shrine, by name (a door)                         | Saint's Rest, Arca               |
| The Geppetto       | the Crate Ring, by name                                      | Bonded Row, Terminus             |
| Kite Crews         | the Repeater Mast, by name                                   | Telemetry Hill, Terminus         |
| Death Cloaks       | any of the eight tombs (`ARCA_TOMB_IDS`)                     | One in every Arca district       |
| The Loose End      | nowhere yet: pending a new area (2026-10-17)                 | none                             |
| The Cartographer   | the Old Dome, by name                                        | Telemetry Hill, Terminus         |
| Twins              | the Quiet Ward, by name (2026-10-19)                         | The Annexes                      |
| Ghosts             | the Umbral Hideout, by name (2026-10-19)                     | The Annexes                      |

Every legendary a player can hold asks for the same things since 2026-10-09 (maintainer): the
Gauntlet at 15, the ground in this table, and nothing else but what the ruling names on its own
sheet. The Colossus also needs a Scrapyard at 18 (it is built there now, not at the Garage) and its blueprint and the
Geppetto a Lab at 15. No legendary needs a Garage, and every other structure they asked for went:
the Specter's Lab and its Shielded Datacore, the Abomination's Lab and Infirmary, the Colossus's
Garage and Generator, the Saint's Quarters and Infirmary, the Cartographer's Lab, the Dancer's Lab
and Quarters, and the Loose End's Garage and Generator. The infamy rank every legendary carries is
the tier's own and did not change.

## Where this comes from

| What                                              | File                                                |
| ------------------------------------------------- | --------------------------------------------------- |
| The district list, unified bonuses, display names | `packages/shared/src/city/districts.ts`             |
| Hold bonuses, upgrade ladders                     | `packages/shared/src/city/locations.ts`             |
| Travel time                                       | `packages/shared/src/city/geography.ts`             |
| The city list                                     | `packages/shared/src/city/cities.ts`                |
| Every location's pay, ground and upgrades         | `packages/shared/src/city/districts.ts`, `atlas.ts` |
| Environment labels                                | `packages/shared/src/city/labels.ts`                |
| Mission boards per district                       | `packages/shared/src/missions.areas.ts`             |
| The gradient, spacing and naming tests            | `packages/shared/src/city/city.test.ts`             |

---

# Terminus

`terminus`, "the End of the Line". The second city, and the first one built to Ashfall's size:
**twelve districts, eight contested holding 60 locations between them, and four residential plots**.

It was authored as **Verge Station** in `packages/shared/src/city/atlas.ts` with three contested
districts and no server behind it. It was renamed and grown out on 2026-09-24. Three renames went
with that, and nothing was deleted:

| Was                                       | Is now                             |
| ----------------------------------------- | ---------------------------------- |
| The city `verge-station`                  | The city `terminus`                |
| The city nickname "the Last Platform"     | "the End of the Line"              |
| The district The Terminus (`vs-terminus`) | The district **The Last Platform** |

The nickname had to move because the district took the name. A city and its seat of power cannot
both be called the Last Platform on the same screen.

Built as a rail junction and abandoned as one, Terminus is where the Combine still keeps real
soldiers, because it is the only road out of the frontier. Where Ashfall is a city that was taken,
Terminus is a city that is still being held, and the difference shows in what there is to fight
over: not a power spine and a tech park, but a line, and everything the line needs to run.

## The railway

The city's one trait, and the reason to live here rather than in Ashfall.

**The line.** Seven of the eight contested districts hold exactly one **Station**, a new location
kind. Telemetry Hill does not: the line does not climb the ridge, which is the whole point of the
Hill being the odd district out.

**The link.** Hold the Station in two districts, yourself or through a mate at your faction's table
(maintainer, 2026-10-13), and you **may choose** to put a journey between them
on the train, whatever the map says the distance is. The rails take a time set by the level of the
Station the train **leaves** from (maintainer, 2026-10-09):

| Departure Station level | 1   | 2   | 3   | 4   | 5   |
| ----------------------- | --- | --- | --- | --- | --- |
| Minutes on the rails    | 15  | 13  | 11  | 9   | 5   |

So it is directional: from a level 2 Station to a level 1 one is 13 minutes, and the way back is 15.
It is a rule rather than a slider: `travel_speed` bonuses are a percentage of a clock, and this
replaces the clock, so a Rail Yard cannot make a linked run faster; only working the departure
platform up does (`RAIL_LINK_MINUTES` and `railLinkMinutes` in `city/locations.ts`).

**The ticket office.** Every Station also pays caps an hour. Coldwater Platform pays 20 at level 1;
every other Station pays ten per point of its district's difficulty. Each step adds half the
level 1 figure again, the last level two steps (`stationCapsLadder`, one line to change):

| Station            | District              | Difficulty | Caps/h at levels 1 to 5 |
| ------------------ | --------------------- | ---------- | ----------------------- |
| Coldwater Platform | Coldwater Halt        | 1          | 20, 30, 40, 50, 70      |
| Ironmouth Halt     | Ironmouth             | 2          | 20, 30, 40, 50, 70      |
| Platform Four      | The Marshalling Yards | 3          | 30, 45, 60, 75, 105     |
| Bond Street Halt   | Bonded Row            | 4          | 40, 60, 80, 100, 140    |
| Viaduct Halt       | The Viaduct           | 7          | 70, 105, 140, 175, 245  |
| Platform One       | The Last Platform     | 9          | 90, 135, 180, 225, 315  |
| Officers’ Halt     | The Blockhouse        | 10         | 100, 150, 200, 250, 350 |

A Station pays no beds of its own any more, past the ones every held location gives.

**What rides, and what does not** (maintainer, 2026-09-24). The railway carries **unit moves and
battle columns**, and nothing else. Both halves are built: a move between the crew's own places
(`moves/moves.ts`) and a column on its way to a declared fight (`battle/movement.ts`) each take a
`byRail` flag and each go through `city/railway.ts`, so the two cannot come to different answers
about the same journey. It does not count for missions, and it does not count for
spy jobs: those are crews sent out to work the ground rather than to arrive somewhere, and a
mission board priced off a railway would be pricing the wrong thing. **Vehicles and the Colossus
cannot board.** There is no flat bed on this line, so a column taking its machines is a column
walking, and that is a refusal rather than a penalty.

**The two ends are walked.** The rails buy the middle leg only. A journey is the road from where
the units are to the platform they board at, plus the rails out of that platform, plus the road
from the platform they get off at to where they are going. Board at home and get off at your destination and
those two legs are nothing, which is the common case and the reason a Station is worth taking in the
district you actually work in. Telemetry Hill has no platform, so a journey that ends there always
pays a walk off the far platform, and that walk is what stops the Hill being a quarter of an hour
from anywhere.

For scale, `geography.ts` charges 85 minutes per map unit, so the corner to corner walk across
Terminus is about two hours. Two held Stations turn that into fifteen minutes or less plus whatever
the two walks come to.

**The network.** Any two Stations you or your table hold are linked, not only neighbouring ones, because a train
runs the whole line. A crew holding Coldwater, Bonded Row and Platform One moves between all three
at fifteen minutes or less, each leg timed off the platform it leaves. Lose one and that node drops out; the others still link to each other.

**The counterplay.** A Station is one location, not a district. A rival does not have to break your city to break your railway, only to
take one platform, which is what makes the line the thing Terminus crews actually fight over.

## The city at a glance

In catalogue order. `Open` is how many of a district's plots start unoccupied, which is what decides
whether its gate is armed. Coldwater Halt and Bonded Row are the two ways in.

| District                                 | Kind        | Held by                | Difficulty | Position (x, y) | Holds | Open | Station |
| ---------------------------------------- | ----------- | ---------------------- | ---------- | --------------- | ----- | ---- | ------- |
| Coldwater Halt                           | contested   | looters                | 1          | 0.08, 0.9       | 7     | 3    | yes     |
| Ironmouth                                | contested   | looters                | 2          | 0.22, 0.8       | 7     | 0    | yes     |
| The Marshalling Yards                    | contested   | looters                | 3          | 0.34, 0.7       | 7     | 0    | yes     |
| Unclaimed Player District (`carriage`)   | residential | independent            |            | 0.14, 0.64      | none  |      |         |
| Bonded Row                               | contested   | looters                | 4          | 0.47, 0.6       | 8     | 3    | yes     |
| Unclaimed Player District (`watertower`) | residential | independent            |            | 0.38, 0.88      | none  |      |         |
| Telemetry Hill                           | contested   | Combine                | 6          | 0.62, 0.34      | 7     | 0    | no      |
| The Viaduct                              | contested   | Combine                | 7          | 0.58, 0.48      | 8     | 0    | yes     |
| Unclaimed Player District (`embankment`) | residential | independent            |            | 0.7, 0.84       | none  |      |         |
| The Last Platform                        | contested   | Combine, seat of power | 9          | 0.8, 0.34       | 8     | 0    | yes     |
| The Blockhouse                           | contested   | Combine, seat of power | 10         | 0.9, 0.16       | 8     | 0    | yes     |
| Unclaimed Player District (`signalrow`)  | residential | independent            |            | 0.94, 0.56      | none  |      |         |

The layout is a climb west to east along the line, bottom left to top right, so difficulty and
height run the same direction the way they do in Ashfall. Telemetry Hill is the one inversion: it
sits higher than the harder Viaduct because it is literally a hill, off the line and above it.

## Contested districts

### Coldwater Halt

`coldwater-halt`, called the Halt. Difficulty 1 of 10, independent ground, at 0.08, 0.9 on the map.

A request stop on the flats at the west end, where the line crosses forty miles of nothing. The
train stops here because there is a town, and there is a town because the train stops here.

The starter target, and the cheapest ground in the city. Three open plots and no gate, so a first
crew's first campaign is a fight against whoever else wants it rather than against a wall.

Garrison before anybody takes it: nobody official. A stationmaster with a shotgun and whoever owes
him.

**Unified bonus, Everything Off the Train:** +5% pay on every mission worked in Terminus, for holding
every location in the district (maintainer, 2026-10-09; it was +15% loot capacity). Whoever owns the
platform decides what comes off it, so every job your crews work in this city pays more. Scoped to
the city the job is worked in: a district board counts as its district's city, and the misc board as
the crew's own. Work in any other city is paid as before. It lands on `mission_spoils` with
`inCity`, read through `missionCityPercentIn` (`missions.areas.ts`) by the board, the launch and the
automations alike.

| Location           | Ground                       | What holding it pays                                                                                         |
| ------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Coldwater Platform | Windy II                     | The first stop on the line. On the line (15 to 5 minutes out by level), and 20, 30, 40, 50, 70 caps/h.       |
| Halt Market        | Crammed II, Noisy III        | A better number at the Broker: +10% worth back on every trade, scaling 10, 15, 20, 25, 35%. No caps/h.       |
| Standpipe          | Wet II, Crammed I, Noisy I   | Supplies: 35, 50, 65, 80, 110 an hour at levels 1 to 5.                                                      |
| Trackside Kitchens | Crammed II, Noisy II, Hot I  | Rabble units only: +10 vitality, rising 10, 12, 14, 16, 20. No supplies, morale or beds.                     |
| Fuelling Point     | Toxic I, Windy I             | Oil: 25, 35, 45, 55, 75 an hour. Vehicles cost 5, 6, 7, 8, 10% less scrap, quoted and charged at the Garage. |
| Tent Row           | Crammed II, Cold II, Noisy I | Unit slots only: 50, 75, 100, 125, 175. No caps.                                                             |
| Distant Signal     | Elevated III, Windy II       | Spy points: 40, 60, 80, 100, 140.                                                                            |

### Ironmouth

`ironmouth`, called the Cutting. Difficulty 2 of 10, looter ground, at 0.22, 0.8 on the map.

The west tunnel mouth, where the line goes under the ridge. A town grew in the cutting either side
of it and then grew into it: the ventilation shafts are streets, and the bricked arches are houses.

Looter ground, and the reason is simple. People who live inside a hill are hard to get out of it,
and the Combine decided a long time ago that it was not worth the company it would cost.

Garrison before anybody takes it: the looters on the plots they squat. The district screen counts
them rather than promising a sentence (maintainer, 2026-09-30).

**Unified bonus, Nobody Digs You Out:** +5% damage and +5% vitality for units defending at a gate,
for holding every location in the district (maintainer, 2026-10-09; it was +10% defence
everywhere). "At a gate" is a fight at the crew's own gate or at a captured gate it holds, where
the units are the gate's garrison; a fight over a plot pays nothing extra. Folded in `withGate`
(`battle/resolve.ts`) beside the gate's own defence.

| Location           | Ground                          | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ironmouth Halt     | Foggy I, Noisy I                | The last stop before the tunnel. On the line (15 to 5 minutes out by level), and 20 caps/h rising to 70.                                                                                                                                                                                                                                                                                                                                                                |
| Ventilation Shafts | Crammed II, Dark II, Wet I      | Flat stealth on every unit you field: +5, 6, 7, 8, 10. Counts in a fight, against a spy and against a ring.                                                                                                                                                                                                                                                                                                                                                             |
| Bricked Arches     | Crammed II, Dark II, Eerie I    | -10% mission travel time in this city, rising 10, 12, 14, 16, 20%: the road legs of Terminus jobs only, not the time on site.                                                                                                                                                                                                                                                                                                                                           |
| Shaft Nine         | Toxic II, Noisy II, Crammed I   | Oil: 30, 40, 50, 60, 80 an hour. The Generator's burn costs 10, 12, 14, 16, 20% less oil, quoted and charged.                                                                                                                                                                                                                                                                                                                                                           |
| Spoil Heap         | Noisy II, Elevated I, Crammed I | Player XP for every press that builds at the Scrapyard (a structure card, a unit card or a trap): 200, 360, 520, 680, 1000. No scrap or planks.                                                                                                                                                                                                                                                                                                                         |
| Tunnel Chapel      | Eerie II, Dark I, Cold I        | Every officer gets Craft, Resolve and Navigation: +5, 6, 7, 8, 10 each. No mental group lift and no steady nerve; the Chapel of the Furrow and the Veteran's research rung Standing Orders Under Fire still pay that rule.                                                                                                                                                                                                                                              |
| Lampman’s Row      | Crammed II, Dark II             | The lamps, a switch the holder throws. Lit: Dark and Foggy fall a tier per level on every location in the district (gone at nothing). Out: every location there is at least Dark and Foggy at that tier, and a label already heavier keeps its tier (2026-10-19: every source that adds a label never lowers one; until then the lamps out raised it by the level). At level 5 it reaches every location in Terminus, four tiers. Taken lit; six hours between changes. |

### The Marshalling Yards

`marshalling-yards`, called the Yards. Difficulty 3 of 10, independent ground, at 0.34, 0.7 on the map.

Sixty miles of siding with a thousand wagons parked on it. Whoever sorts the yard decides what
leaves this city and when.

Authored under Verge Station and carried over with one change: the Turntable is replaced by Platform
Four, because the working heart of the railway could not be the one part of it without a platform.

Garrison before anybody takes it: yard crews who have sorted out worse than you.

**Unified bonus, Built in the Yards:** every Heavy-tier unit you field is 10% stronger, +10% damage
and +10% vitality, for holding every location in the district (maintainer, 2026-10-09; it was "You
Sort the Yard", missions 12% faster).

Box Nine and the Mess Room came with two changes to the sheets themselves (maintainer, 2026-10-09),
for every crew whether it holds them or not: Snipers' range is 90 (it was 95), and Breakers'
vitality is 300 (it was 168), with Breaching drawn as their gold tag. Holding Box Nine is now what
lets a crew train Snipers (with the Gauntlet and the Gate at 7; the Live-Fire Range card no longer
does), and holding the Mess Room what lets it train Breakers (with the Gauntlet at 4), each named
on the unit card's requirement. SAFE DISTANCE and DRUNK are unit rules (`units/rules.ts`) granted
at level 5, so they show on the unit cards while the ground is held. Since 2026-10-09 SAFE DISTANCE
is one rule with two halves: intimidation is half as effective against the unit, and while anybody
without the rule is still fighting on its side, enemy units with range below 50 cannot target it.

| Location       | Ground                        | What holding it pays                                                                                                                                                                                                                                                                                            |
| -------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hump           | Noisy I, Windy I              | Every machine seats 10, 12, 14, 16, 20% more unit slots, each rounded up. Nothing else: it no longer opens the Rail Yard's units.                                                                                                                                                                               |
| Platform Four  | Windy II, Noisy I             | Four boards and a lamp. On the line (15 to 5 minutes out by level), and 30 caps/h to 105.                                                                                                                                                                                                                       |
| Coaling Stage  | Toxic II, Foggy I             | Every machine 5, 6, 7, 8, 10% faster, so every column a machine carries moves faster; and oil, 40, 60, 80, 100, 140 an hour.                                                                                                                                                                                    |
| Wagon Breakers | Noisy III, Crammed II         | Components each morning, of a rarity the level fixes: 1 basic, 1 intricate, 2 intricate, 2 advanced, 3 advanced. No scrap or planks.                                                                                                                                                                            |
| Box Nine       | Elevated III, Windy II        | Opens Snipers to the crew. Your Snipers: +0, 2, 4, 6, 10 range and +0, 20, 40, 60, 100 damage by level (range 90 to 100), and SAFE DISTANCE at level 5: intimidation is half as effective against them, and nothing with range below 50 can target them while anybody else on their side fights. No spy points. |
| Mess Room      | Crammed III, Noisy II, Dark I | Opens Breakers to the crew. Your Breakers: +0, 20, 40, 60, 100 damage and +0, 30, 60, 90, 150 vitality by level, and DRUNK at level 5: they go for the Rabble first and hit it 10% harder. No morale. It no longer opens the units a tavern opens.                                                              |
| Running Sheds  | Hot II, Noisy II, Foggy I     | Every Heavy-tier unit you field: +5, 6, 7, 8, 10 armour. Nothing else.                                                                                                                                                                                                                                          |

### Bonded Row

`bonded-row`, called the Bond. Difficulty 4 of 10, looter ground, at 0.47, 0.6 on the map.

Bonded warehouses, where freight waited for a clearance that stopped coming. The paperwork is still
in the office and the crates are still on the floor, and everybody in the city knows which is which.

The commercial end of the line, and the second way in: three open plots, the widest spread of kinds
in Terminus, and the district a crew usually takes second.

Garrison before anybody takes it: the looters on the plots they squat. The district screen counts
them rather than promising a sentence (maintainer, 2026-09-30).

**Unified bonus, Out of Bond:** every Wonders of Engineering unit is 10% stronger, +10% damage and
+10% vitality, for holding every location in the district, and nothing else (maintainer,
2026-10-09). It was 15% off the black market, under "The Bond Is Open". The Geppetto's robots
are Wonders of Engineering, so it reaches them too.

Its gate has a sign on the painting since 2026-10-13 (maintainer), on the red warehouse wall above
the train; Bond Street Halt's sign moved to the brick building at the top middle of the painting.

| Location            | Ground                        | What holding it pays                                                                                                                                                                                                                                                                                                             |
| ------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bond Street Halt    | Noisy II, Windy I             | The goods platform. On the line (15 to 5 minutes out by level), and 40 caps/h to 140.                                                                                                                                                                                                                                            |
| Long Bond           | Crammed II, Noisy III         | Resources bought on the supply run cost 10, 12, 14, 16, 20% less, quoted and charged. Nothing else.                                                                                                                                                                                                                              |
| Seized Goods Office | Crammed III, Dark II          | Blueprint pages each morning, never one you hold: 1, 1, 2, 2, 3 a day, with better odds of a rare page at levels 2 and 4. Nothing else.                                                                                                                                                                                          |
| Rendering Shed      | Eerie II, Toxic II, Crammed I | What you lose in a fight comes back as caps instead of coming back as nothing.                                                                                                                                                                                                                                                   |
| Crated Yard         | Elevated II, Windy II         | Planks 30, 55, 80, 105, 155 and supplies 20, 35, 50, 65, 95 an hour. Nothing else: no build clock, and it no longer opens the Colossus.                                                                                                                                                                                          |
| Kennels             | Noisy III, Crammed I, Dark I  | Opens Cyberhounds to the crew. Your Cyberhounds: +5, 10, 15, 20, 30 armour and +30, 60, 90, 120, 180 vitality and damage, and GOOD BOY at level 5: each lifts the morale of your Rabble by +10, as many as fit in its own unit slots. No intimidation. The Steelbelt's Doghouse is the same; with both, GOOD BOY II.             |
| Cold Store          | Cold II, Crammed II, Toxic I  | For every one of your Stitchers in a fight, every other unit on your side gets +1, 2, 3, 4, 5 vitality by level (not doubled at the top): three Stitchers at level 2 are +6 on everybody else. At level 5 your Stitchers have SAFE DISTANCE. No battle stims.                                                                    |
| Crate Ring          | Crammed III, Noisy III        | Opens The Geppetto to the crew (named in his requirements), and its level is his robots' (AD HOC ARMY): level 1 the base robot, +100 vitality and +20 damage a level to level 4, and at level 5 two robots a round (AD HOC ARMY II). Nothing else: no infamy for the intimidated, and it no longer opens what a Fight Pit opens. |

### Telemetry Hill

`telemetry-hill`, called the Hill. Difficulty 6 of 10, Combine ground, at 0.62, 0.34 on the map.

Dishes and masts on the only rise for forty miles. Everything the Combine knows about the frontier,
it knows through here.

Authored under Verge Station and carried over unchanged. The one contested district with no Station:
the line runs past the foot of the ridge and does not climb it, so the hardest intel ground in the
city is the ground the railway will not take you to.

Garrison before anybody takes it: Greycoats, with Street Enforcers on the gate.

**Unified bonus, Engineered on the Hill:** every Wonders of Engineering unit musters 10% faster and
costs 10% less, for holding every location in the district, and nothing else (maintainer,
2026-10-09). It was +18% unit stealth, under "The Hill Listens For You".

Every location on the Hill was reworked on 2026-10-09 (maintainer), and each does only what is
written below. The Uplink Farm does not open the Specter, who has no ground anywhere since 2026-10-19. The Cartographer is trained under the Old Dome
alone: Gauntlet 15 and the Dome, her rail yard and uplink gone, speed 70 (from 88), and SHORTCUT on
her sheet: any journey she is part of, a move, a column to a fight or a party on a job, rail
included, takes half its final time. Somebody’s Transmitter is Hilltop Lodge now, id
`telemetry-hill-lodge` (it was `telemetry-hill-pirate`; a save holding the old id drops it, as
pre-launch renames do). ROOFTOP became a unit rule that day; it left the game on 2026-10-19, off
the Snipers' sheet and off the Repeater Mast's level 5.

| Location              | Ground                                  | What holding it pays                                                                                                                                                                                                                                                                           |
| --------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uplink Farm           | Elevated III, Windy III, Cold I         | +5 Signals, Cryptography, Cybernetics and Navigation on every officer, rising 5, 6, 7, 8, 10 by level. No spy points.                                                                                                                                                                          |
| Repeater Mast         | Elevated III, Foggy II, Windy II        | Needed to muster Kite Crews, beside their structures. Your Kite Crews: +30, 60, 90, 120, 180 damage and vitality by level. The highest place in the city, perfect for paragliding.                                                                                                             |
| Quiet Room            | Crammed II, Dark II, Eerie II           | Drills take 2.5, 5, 7.5, 10% less time at levels 1 to 4; level 5 keeps 10% and adds one training session a day. Nothing else.                                                                                                                                                                  |
| Hilltop Lodge         | Crammed II, Elevated II, Cold I, Dark I | +80, 110, 140, 170, 230 unit slots by level. No spy points, no intimidation.                                                                                                                                                                                                                   |
| Old Dome              | Dark IV, Eerie II, Crammed I            | Where the Cartographer is trained (named in her requirements). Your Cartographer: +5, 10, 15, 20, 30 speed and +100, 200, 300, 400, 600 vitality by level, and PERCEPTION at level 5: while she is alive in a battle, every enemy unit's stealth is halved (at the ambush and on the way out). |
| Ground Array          | Noisy III, Toxic II                     | +10, 12, 14, 16, 20% damage for your units that deal Energy damage. Nothing else.                                                                                                                                                                                                              |
| Technicians’ Bunkroom | Crammed III, Cold II, Noisy II          | Each finished drill has a 10, 20, 30, 40, 50% chance by level of one point more in the attribute it trained, rolled once per session; at level 5 also one training session a day more. The drill's receipt says when it paid.                                                                  |

### The Viaduct

`viaduct`, called the Arches. Difficulty 7 of 10, Combine ground, at 0.58, 0.48 on the map.

Forty brick arches carrying the line over the river gorge, and the Combine holds every one of them,
because there is no line without them. Each arch is bricked up into something: a workshop, a
barracks, a clinic nobody asks about.

The last Combine ground before the Terminus itself.

Garrison before anybody takes it: Street Enforcers behind Suppressor positions on the parapet.

**Unified bonus, Everything Crosses the Arches:** every mission, in every city, pays 10% more
resources, for holding every location in the district, and nothing else (maintainer, 2026-10-13).
It was +15% infamy gain, under "They Watched You Take the Arches".

Its gate has a sign on the painting since 2026-10-13 (maintainer), on the bridge deck's stone
below the train where the Parapet's stood; the Parapet's moved onto the wall over the great arch.
Every location but the Halt was reworked on 2026-10-13 and each does only what is written below.
The Undercroft is Refugee's Camp now, id `viaduct-camp` (it was `viaduct-undercroft`; a save
holding the old id drops it, as pre-launch renames do), its sign moved onto the second arch right
of the Parapet's. Neither the Workshop nor the Camp is on the Twins' lists, so Twins need
another city's lair and clinic.

| Location         | Ground                                    | What holding it pays                                                                                                                                                                                                     |
| ---------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Viaduct Halt     | Elevated III, Windy III                   | The halt on the gorge side. On the line (15 to 5 minutes out by level), and 70 caps/h to 245.                                                                                                                            |
| Arch Battery     | Crammed III, Elevated II, Windy I         | Units with TAUNT get +10, 12, 14, 16, 20% vitality by level. Nothing else: no defence, and it no longer gives the Ironsides Holds the Line.                                                                              |
| Parapet          | Elevated IV, Windy II                     | Units with range above 50 deal +10, 12, 14, 16, 20% damage by level. No defence.                                                                                                                                         |
| Gantry Walk      | Elevated II, Crammed II, Dark II, Noisy I | Every mission in Terminus runs 10, 12, 14, 16, 20% faster by level, the whole clock (the misc board counts when home is in Terminus). No road cut.                                                                       |
| Viaduct Workshop | Crammed II, Toxic II, Dark II, Eerie II   | Every officer +5, 6, 7, 8, 10 Craft, Salvage, Cybernetics and Improvisation. Arch Nineteen until 2026-10-22 (`viaduct-archnineteen`, now `viaduct-workshop`); the Hollow Men went whole to the Blacksite's Psychic Ward. |
| Pier Works       | Hot III, Noisy III, Crammed I             | Scrap 30, 50, 70, 90, 130 and HQ metal 15, 25, 35, 45, 65 an hour. Nothing else.                                                                                                                                         |
| Sappers’ Store   | Crammed III, Dark II, Toxic I             | Each of your units gets +1, 1.8, 2.6, 3.4, 5% vitality by level for every modification fitted to it. No discounts.                                                                                                       |
| Refugee's Camp   | Crammed III, Cold III, Eerie I            | +70, 95, 120, 145, 195 unit slots by level. Nothing else.                                                                                                                                                                |

### The Last Platform

`last-platform`, called Platform One. Difficulty 9 of 10, Combine ground and a seat of Combine power,
at 0.8, 0.34 on the map.

Where the line ends and the checkpoints begin. Everyone who ever left the frontier left from
platform one, and the Combine counts every one of them.

Authored under Verge Station as The Terminus, renamed here, and carried over with one change:
Platform One is the Station rather than high ground, because the end of the line has to be on the
line. A seat of Combine power, so taking it counts as replacing the Combine rather than robbing it.

Garrison before anybody takes it: Suppressors on the concourse, Enforcers on the gates, and a
Greycoat company that lives on the platform.

**Unified bonus, Talked About Down the Line:** +25% infamy from fights, declared fights and battle
missions alike, for holding every location in the district, and nothing else (maintainer,
2026-10-14). It was +14% unit offense, under "The Last Platform Is Shut".

Every location but Platform One was reworked on 2026-10-13 and 2026-10-14 (maintainer), and each
does only what is written below. The Cold Sidings seat nothing on a machine, and since 2026-10-15
nothing anywhere does: the ride waiver (`any_ride`) left the game with all four of its sources,
and the Colossus never rides, on any road or rail. The Motor Pool keeps its +10% vitality and
nothing else (the Breaker's Yard, now the Junkyard, was reworked after); Load Plans pays machines 10% faster and Crane Hand 10% more seats.

| Location               | Ground                             | What holding it pays                                                                                                                                                                                                              |
| ---------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform One           | Windy III, Cold II                 | The end of the line. On the line (15 to 5 minutes out by level), and 90 caps/h to 315.                                                                                                                                            |
| Customs Hall           | Crammed III, Noisy III, Eerie II   | Planks 40, 60, 80, 100, 140; scrap 20, 30, 40, 50, 70; supplies 20, 30, 40, 50, 70; HQ metal 10, 15, 20, 25, 35 an hour. No price cut, no caps.                                                                                   |
| Holding Pens           | Crammed III, Cold II, Eerie II     | Your units deal +10, 12, 14, 16, 20% damage to Rabble-tier units. No defence, no Holds the Line.                                                                                                                                  |
| Transit Clinic         | Toxic III, Crammed II, Eerie II    | Whenever one of your units dies in a fight, your most hurt living unit (the one body, in any stack still fighting, with the most vitality missing) is healed by 10, 12, 14, 16, 20% of the dead one's vitality, never past full.  |
| Platform Armoury       | Crammed III, Dark III, Cold I      | Your legendary units get +25, 30, 35, 40, 50 armour.                                                                                                                                                                              |
| Stationmaster’s Office | Elevated II, Windy II, Cold II     | +5 Organization, Analysis, Logic, Diplomacy and Authority on every officer, rising 5, 6, 7, 8, 10 by level.                                                                                                                       |
| Cold Sidings           | Eerie III, Toxic II, Cold I        | For each of your units that dies in a fight, +5, 9, 13, 17, 25 scrap and +1, 1.8, 2.6, 3.4, 5 HQ metal (totals rounded down), credited after the fight through the stores and named in the report. No vitality, no seats for all. |
| Iron Footbridge        | Crammed III, Dark III, Elevated II | Every mission, in every city, runs 15, 17, 19, 21, 25% faster by level, on the whole clock. Nothing else.                                                                                                                         |

### The Blockhouse

`blockhouse`, called Control. Difficulty 10 of 10, Combine ground and a seat of Combine power, at
0.9, 0.16 on the map.

The signalling centre that owns every point and every signal on the frontier line, with the regional
garrison built around it. Whoever sits in Control decides which trains exist.

The last district in the city, and the other seat of power. Every hold in it is hard except the
parade ground.

Garrison before anybody takes it: Suppressors, Enforcers and Greycoats, and whatever Control can
call down the line.

**Unified bonus, The Blockhouse Is Taken:** one level of **ANTI-COMBINE** (+10% damage and
vitality against the Combine in declared battles) for holding every location in the district (maintainer, 2026-10-07:
every city's last district pays this, and the three levels stack to +30%). It replaced "Everything
Leaves Through You", twenty per cent off the time every job in Terminus took; that by-city scope
on `mission_speed` went with it, since nothing else paid it. The Marshalling Yards paid mission
speed at 12 until 2026-10-09, when they turned to the Heavies; no unified bonus in Terminus pays
on the mission clock now.

Every location but the Officers' Halt was reworked on 2026-10-14 (maintainer), and each does only
what is written below. The Blockhouse's, the Spire's and the Nave's whole-district bonus is the same
one, a level of ANTI-COMBINE; on 2026-10-14 Arca's three top Combine districts (the Nave, the
Cloisters, the Printworks) had their location figures lifted to sit beside the Blockhouse's, the
Last Platform's and the Viaduct's, each noted in its row.

| Location        | Ground                                     | What holding it pays                                                                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Officers’ Halt  | Windy III, Cold II, Noisy I                | The private platform the Combine's own trains use. On the line (15 to 5 minutes out by level), and 100 caps/h to 350.                                                                                                                                                                               |
| Panel           | Crammed III, Dark III, Eerie III           | +5 Engineering, Signals, Cybernetics and Chemistry on every officer, rising 5, 6, 7, 8, 10 by level; and blueprint pages each morning, never one you hold, the Seized Goods Office's way: 1, 1, 1, 2, 2 a day at the odds rows 1, 2, 3, 3, 5 (`RARITY_ODDS_BY_LEVEL`).                              |
| Frontier Chapel | Elevated II, Crammed II, Eerie III, Dark I | Your units are immune to Eerie ground in a fight, and +5, 6, 7, 8, 10 morale on all your units. Still counts for the chapel feats.                                                                                                                                                                  |
| Interlocking    | Noisy IV, Toxic III                        | +50, 55, 60, 65, 75 defensive spy points and 50, 60, 70, 80, 100 oil an hour. Nothing else.                                                                                                                                                                                                         |
| Records Office  | Crammed III, Dark III, Cold II             | Every location upgrade costs 15, 17, 19, 21, 25% less, quoted and charged (after the Engineer's cut). Captured gates are priced on their own and are not cut. Nothing else.                                                                                                                         |
| Parade Ground   | Hot III, Noisy III                         | +1, 1, 1, 1, 2 training sessions a day and +1, 2, 3, 3, 5 on every Physical attribute of every officer.                                                                                                                                                                                             |
| Reactor Shed    | Toxic IV, Dark III, Eerie III, Crammed I   | The holder names one unit type it can field to carry RADIOACTIVE (whenever one of them dies, it deals its vitality as damage to the stack that hit it hardest, a fifth a round over the next 5 rounds); the choice is locked for 12 hours once made. The same at every level for now. Nothing else. |
| Tower Box       | Elevated IV, Windy III, Cold III           | Your units with range 50 or more deal +20, 24, 28, 32, 40% damage (it stacks with the Parapet's, which is range over 50). No spy points.                                                                                                                                                            |

## Residential districts

Four plots, carried over from Verge Station with their ids re-prefixed. They hold no locations, they
cannot be captured, and they can be raided by anybody but their own resident. None of them has a
Station: a crew's own ground is never on the line, so the walk to the nearest platform is the price
of living here.

### `carriage`

At 0.14, 0.64. No capturable locations. Proposed starter district, and still only proposed: a crew is placed in Ashfall and reaches Terminus by marching (maintainer, 2026-09-24).

Old carriages set on blocks and lived in, a street of them with doors cut in the sides. It is at the
west end for the same reason Kettle Row is at the bottom of Ashfall: a starter home should be far
from the thing the city climbs towards, so the Blockhouse reads as the far side of the map.

### `watertower`

At 0.38, 0.88. No capturable locations.

A terrace in the shadow of a water tower nobody has drained in thirty years. Everybody who lives
there knows exactly how much is still in it.

### `embankment`

At 0.7, 0.84. No capturable locations.

Dug into the embankment itself, warm in winter and loud every time something rolls past.

### `signalrow`

At 0.94, 0.56. No capturable locations. Home of the seeded AI rival, the Signalmen (`seed/constants.ts`), since 2026-09-24.

The signalmen's cottages, the tidiest street on the frontier and the most watched. It sits under the
Blockhouse, which is the right address for a rival and the wrong one for a beginner.

## Units this city has to gate

A unit's requirement names the locations that satisfy it (`units/catalog.ts`), so a city with none
of them on its map locks its residents out of the units behind it until they take ground abroad.
Seven Terminus locations do only what the maintainer wrote (2026-10-09 and 2026-10-13) and are on
no unit's list: the Hump, the Mess Room (beyond the Breakers, by name), the Crated Yard, the Crate
Ring (beyond the Geppetto, by name), the Uplink Farm, the Viaduct Workshop and Refugee's Camp. The
Hollow Men left Terminus for the Blacksite's Psychic Ward on 2026-10-22. Until 2026-10-14 this was a list of exceptions to their location types
(`KIND_GATES_DROPPED`); with the types gone, the unit lists simply leave them out.

| Unit             | Where it is in Terminus                                    |
| ---------------- | ---------------------------------------------------------- |
| Cyberhounds      | The Kennels, Bonded Row (or the Doghouse in the Steelbelt) |
| Snipers          | Box Nine, the Marshalling Yards, by name                   |
| Breakers         | the Mess Room, the Marshalling Yards, by name              |
| Kite Crews       | the Repeater Mast, Telemetry Hill, by name                 |
| The Cartographer | the Old Dome, Telemetry Hill, by name                      |
| The Geppetto     | the Crate Ring, Bonded Row, by name                        |

The Abomination, the Colossus, the Juggernauts and the Twins are on no Terminus ground: their
lists name Frankenstein's Lab, the Junkyard, the Quiet Ward and the Ascension Clinic (and the
Reliquary Lab in Arca for the Juggernauts). The Loose End and the Specter are on no ground at all:
the Specter lost both uplinks on 2026-10-19 and the fourth city must give it an area (a TODO sits
on its requirement in `units/catalog.ts`).

## What this needs in code

**Written on 2026-09-24.** The list below is kept as the record of what the work was; every item is
done unless it says otherwise. In rough order:

1. `city/cities.ts`: rename `verge-station` to `terminus`, change the nickname, set `open: true`.
2. `city/locations.ts`: a new `rail_station` kind (since 2026-10-14 an icon in `LOCATION_ICONS`),
   **appended at the end** because `art/manifest.ts` seeds `icon-location-*` off each entry's
   index, and a new `{ kind: 'rail_link' }` hold bonus in the rules family, which carries no
   percentage.
3. `city/geography.ts`: the flat fifteen minute link, applied before any `travel_speed` percentage
   rather than inside it.
4. `city/atlas.ts`: the five new districts, the three carried-over ones edited, the `vs-` to `tm-`
   id re-prefix, and the `ATLAS_UNIFIED_BONUSES` entries for all eight.
5. `city/city.test.ts`: the unified bonus rule currently sweeps `CONTESTED_DISTRICTS`, which is
   Ashfall only. Point it at `ALL_DISTRICTS` so Terminus is held to the same rule.
6. A seeded world, a mission board and a control ledger for the city, which is what `open: true`
   actually costs.
7. Feats. The city scoped measures already exist, but nothing counts a rail
   link, and a mechanic with no feat is invisible on the one screen that tells a player what there
   is to do.

Every unified bonus above was checked against the rule the suite enforces: a district's unified
bonus may not be an effect kind that already appears inside that district.

## The Combine's standing army

Ruled on 2026-09-24, and it applies to both cities.

A Combine or looter district's garrisons fight every assault on its gate, and until this ruling they
were **immortal and counted as killed anyway**: nothing wrote a control row back for a gate target,
so a crew could farm the same regiment for kills, infamy and feat tallies every 24 hours. The same
defect had already been fixed for the Combine legendary alone.

- **They erode.** Survivors of a gate or district fight are written back to the rows they were drawn
  from. The regime's army genuinely shrinks across a week of assaults.
- **They come back on Sunday.** At midnight Athens time, the instant before Monday begins, every
  garrison is restored to its authored strength on **every location the Combine or the looters still
  hold**. Ground a crew is standing on is left alone: that garrison is theirs. A fight marked for
  midnight exactly is settled first, against what is left of last week's garrison, and a plot it
  takes is not regrown (maintainer, 2026-09-29).
- **Taken ground stays taken** (maintainer, 2026-09-29). Nothing hands a plot back to the Combine or
  the looters: another crew can take it off the first, and a plot a crew lets go stands empty, but
  the regime never retakes ground. So a named leader whose plot falls is gone for good. The only
  way one comes back on Monday is by dying in a fight the regime won, with the plot still its own.

## How far a city is from a city

Ruled on 2026-10-07: "make the base (0 speed) of between cities to be 4 hours. Assume that relative
geography only happens inside a city, so it takes time to go from location to location. But city to
city, it's always the same, adding then the bonuses."

So `INTER_CITY_MINUTES` in `city/geography.ts` is **240 and it is the whole crossing**. Every
district in one city is four hours from every district in another, whichever two cities they are.
Inside a city nothing changed: the road is still the straight line at 85 minutes per map unit.

The journey used to be the road out to the middle of your own map, plus a two-hour frontier, plus
the road in from the middle of theirs, which put a crossing between 135 and 214 raw minutes
depending on how central the two ends happened to be. Those legs are gone because a position is an
inside-a-city number: it says how far a district is from its neighbours, and nothing on either map
measures its distance from the other city.

It is still a road, so the column's pace, its vehicles, the travel channel, the Cartographer's chair
and `road_shortcut` are all spent on the whole four hours, with no floor under a crossing and no cap
over it. A crew with nothing pays 240 minutes; a crew at every ceiling pays single digits, which is
logged in `open-issues.md`.

## Still open

- **The two seats of power have no leaders.** Ashfall has the Syndic, the Executioner and Directive
  Xero, each standing on one plot and dying for the whole world when it falls. The Last Platform and
  the Blockhouse want the same treatment, and that is three sentences of rules each rather than
  flavour.
- **Whether the line needs tuning.** It carries marches, which lets a crew holding two platforms
  defend two districts at once. That is the maintainer's ruling and it is deliberate; it is also
  the number most likely to move, and the knob is `RAIL_LINK_MINUTES` in `city/locations.ts`.
- **Whether four hours is the right crossing.** The figure is the maintainer's and the shape is
  settled (see "How far a city is from a city" above); what is a guess until somebody plays it is
  whether four hours is the commitment a foothold abroad should be.

# Arca

`arca`, "the Old Quarter". The cathedral city the Combine never modernised, so it wired it
instead: white stone and crimson banners, bells that are transmitters, a camera in every saint, and
more dead than living. Every district, location and unified bonus was chosen by the maintainer,
card by card, on 2026-10-06 and 2026-10-07, and opened (`open: true`) on 2026-10-07 when its
painting (`plate-city-arca`, 3780x1800) and the three Combine leaders' portraits landed.
Candlemarket and Gravefields got their own paintings on 2026-10-19 (`plate-district-candlemarket`,
`plate-district-gravefields`, both 3780x1800), with a gate sign and a sign per location in
`features/city/marks.ts`; the other six Arca districts still open on the card list.

## The ladder

| District       | Held by                | Difficulty |
| -------------- | ---------------------- | ---------- |
| Candlemarket   | looters                | 1          |
| Gravefields    | looters                | 2          |
| Bellfounders   | looters                | 3          |
| Bloodstone     | Combine                | 4          |
| Saint's Rest   | Combine                | 6          |
| The Printworks | Combine, seat of power | 7          |
| The Cloisters  | Combine, seat of power | 9          |
| The Nave       | Combine, seat of power | 10         |

The four plots are `almshouses`, `chantry-lane`, `lamplighters` and `waxworks`, and like every plot
they carry no name until a crew moves in. `waxworks`, on the east side against the industrial wall,
is home to the seeded AI rival, the Sextons (`seed/constants.ts`, `ARCA_RIVAL_DISTRICT_ID`). Every
contested district has a Mausoleum, and every contested district has a gate, which arms the way
every captured gate does when the district is held whole.

## The Mausoleums

The city's one trait, as the railway is Terminus's. Every contested district here holds one
**Mausoleum** (`ARCA_TOMB_IDS` lists the eight), and it does three things:

- Holding any one lets the crew muster the **Death Cloaks**: rabble, three unit slots each, 300
  damage and 300 vitality, blunt, Collective, at home in Eerie and Dark ground and poor in Wet and
  Hot.
- Every Mausoleum held puts **+30 damage and +30 vitality** on each of them (their `faith` rule,
  `FAITH_PER_MAUSOLEUM` in `battle/effects.ts`).
- A crew may keep **fifty of them for every Mausoleum it holds** (`UnitSpec.capPerHold`), counted
  everywhere its people stand and on the muster bench; the roster's Max knows the ceiling and the
  route refuses past it (`at_the_cap`).

**A Mausoleum is never worked up** (maintainer, 2026-10-23). It carries no upgrade price and no
upgrade notes, the sheet shows no level and no Upgrade control, and `isFixedGround` holds the atlas
to that at load, exactly as it does for Ashfall's Signal Sources. What a tomb is worth is _how many_
you hold, so a ladder on one would have been a second axis nobody asked for, and the obvious play
would have been to work up the first tomb rather than go and take the second. Its old six beds went
with its levels: a tomb now houses what any held block houses, ten a point of its district's
difficulty.

## What a plot here pays

Every location in every city carries its own figures (`Location.bonuses`), and since 2026-10-14
its own words, ground, contexts, defence and upgrade notes as well: there are no location types
to fall back on. A figure the maintainer set level by level is written as a `ladder` on the
bonus, five entries for the five levels, and a bonus marked `whenDistrictWhole` is paid only while
the district is held whole. Seven icons exist for this city alone (`workshop`, `shrine`,
`bounty_wall`, `stage`, `trophy_hall`, `laboratory`, `stores`).

Four units are raised on **doors** authored on the ground itself (`unit_door`,
`UnitRequirement.door`): the Saint at his Shrine (his taverns no longer muster him), the Condemned
at the Watch Cell (not the Fight Pit), the Crimson Dancer at her Stage (not the Fight Pit), and the
Juggernauts at the Reliquary Lab, or at the Quiet Ward or the Ascension Clinic in Ashfall. The door's level is the unit's: each has a
ladder of four steps on the unit's card (`doorSteps`), spent by the engine (`battle/doors.ts`).

Three tags changed with the city. **GUARD** replaces Dug In and Bulwark on every sheet that held
ground, and goes on the Cyberhounds too: a quarter more damage and a quarter more vitality in any
fight on the defending side. **ANTI-COMBINE** is what every city's last district pays its holder:
+10% damage and vitality against the Combine in declared battles, three levels stacking to +30%; a
battle job on the board is not a declared battle and pays none of it (maintainer, 2026-10-11). The
**Fight Pit** (the Blacksite's Robot Pit) paid
double infamy for every enemy unit that was intimidated before it died until 2026-10-22, when it
went to paying more on what the crew's Wonders of Engineering kill; nothing pays on the
intimidated dead now.

## Candlemarket

`candlemarket`, called the Market. Difficulty 1 of 10, looter ground, at 0.12, 0.86 on the map.

A street market in the shadow of the cathedral under strings of bulbs, selling wax, relics and
knock-off implants, with a Combine confessional at the end that takes payment. The loud way in:
three of seven plots open and no gate.

**Unified bonus, Every Candle Lit:** +15% mission caps.

| Location         | Ground                              | What holding it pays                                                              |
| ---------------- | ----------------------------------- | --------------------------------------------------------------------------------- |
| Wax Stalls       | Crammed II, Noisy III               | 40 caps an hour (a Market elsewhere pays 30).                                     |
| Pilgrim Hostels  | Crammed II, Cold I, Noisy I         | 50 unit slots, and no caps: beds and nothing else.                                |
| Chandlery        | Toxic II, Hot I, Crammed I          | 20 oil an hour (14 elsewhere).                                                    |
| Martyr's Plinth  | Elevated I                          | +10 morale, on rabble only, rising 10, 12, 14, 16, 20 by level.                   |
| Night Watch      | Elevated III, Windy I               | +35 spy points, everywhere, rising 35, 50, 65, 80, 110 by level.                  |
| Bulb-String Loft | Crammed II, Dark I, Elevated I      | +5 Communication and +5 Signals on every officer, rising 5, 6, 7, 8, 10 by level. |
| Chandlers' Tomb  | Eerie II, Dark I, Cold I, Crammed I | The Death Cloaks. Never worked up.                                                |

## Gravefields

`gravefields`, called the Fields. Difficulty 2 of 10, looter ground, at 0.3, 0.93 on the map.

The terraced cemetery outside the walls, white stone gone grey and a red lamp on every tomb. The
clans that live in the mausoleums bury the city and sell what the dead no longer need. Held end to
end by the clans, so its gate is armed: Candlemarket is the way in, and this is the first thing
taken from inside.

**Unified bonus, Buried With Honours:** 3 XP for every unit slot of your own dead, after every fight.

| Location           | Ground                               | What holding it pays                                                                 |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------ |
| Bone Market        | Eerie II, Noisy I, Dark I, Crammed I | 12% of fight losses back as caps (tapers). Moved here from the Steelbelt.            |
| Mourners' Row      | Crammed II, Dark I, Eerie I          | 2 HQ metal an hour: the dead's valuables end up here. No bigger truck.               |
| Wake House         | Crammed II, Noisy III                | +5 Empathy and +5 Resolve on every officer, rising 5, 6, 7, 8, 10 by level.          |
| Mausoleums         | Eerie II, Dark I, Cold I, Crammed I  | The Death Cloaks. Never worked up.                                                   |
| Stonecutters' Shed | Noisy III, Crammed I                 | Scrap and planks, steadily.                                                          |
| Cemetery           | Eerie II, Foggy I, Cold I            | +5% infamy from fights (declared battles and mission battle jobs), and nothing else. |

## Bellfounders

`bellfounders`, called the Foundry. Difficulty 3 of 10, looter ground, at 0.3, 0.62 on the map.

The old foundry streets, where the cathedral's bells were cast and where the last of them still
hangs. The furnaces pour plate now, and the quarter rings whether anybody wants it to or not.

**Unified bonus, Cast in Bell Metal:** every modification a unit wears is also +3 armour, stacking,
inside the 100 cap.

| Location        | Ground                             | What holding it pays                                                                                                                                                     |
| --------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Clapper Works   | Noisy III, Crammed II              | Scrap and planks, as a Scrap Press pays.                                                                                                                                 |
| Casting Pit     | Hot III, Noisy II, Crammed I       | +3 armour on every Heavy-tier unit, rising 3, 4, 5, 6, 8 by level. No HQ metal.                                                                                          |
| Tolling Tower   | Elevated III, Windy II, Noisy I    | A switch (12-hour cooldown): on, every location in Bellfounders is Noisy I, for everybody who fights there, and your own units ignore Noisy everywhere. No intimidation. |
| Apprentice Rows | Crammed III, Noisy I, Cold I       | 50 unit slots, no caps.                                                                                                                                                  |
| Straw Sack      | Crammed II, Hot II, Noisy I        | +5 loot slots on every carrier, rising 5, 6, 7, 8, 10 by level.                                                                                                          |
| Hammer Yard     | Noisy III, Hot I                   | +10 damage on every blunt-damage unit, rising 10, 15, 20, 25, 35 by level. Not a Construction Site: it does not muster the Colossus and pays no build speed or planks.   |
| Founders' Tomb  | Eerie II, Dark I, Hot I, Crammed I | The Death Cloaks. Never worked up.                                                                                                                                       |

## The Printworks

`printworks`, called the Presses. Difficulty 7 of 10, Combine ground and a seat of power, at
0.54, 0.64 on the map. It was independent ground at difficulty 4 until the maintainer made it the
regime's third district here (2026-10-07): whoever decides what the presses print decides what the
city believes. It swapped rungs with Bloodstone, which took its 4.

Four storeys of presses that print the city its scripture and its propaganda, and a cellar that
prints everything else. The gutters run black and the walls are a street long of posters.

**Unified bonus, Every Press Running:** +10% payroll.

**The Combine leader: the Curate**, on the Great Press. Ballistic damage, 4 unit slots, and the
weakest legendary in the game: ten of her beat a force of 20 Razors on open ground where ten of the
Syndic beat 40. Her power is **Propaganda**: no location in the Printworks can be spied while she
is alive. Take the press hall and she is gone for good.

| Location             | Ground                                 | What holding it pays                                                                                                                                                                                                                                                                               |
| -------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Great Press          | Noisy IV, Crammed II, Hot I            | Scrap and planks, as a Scrap Press pays.                                                                                                                                                                                                                                                           |
| Boiler House         | Hot III, Noisy II, Foggy II            | 20 oil an hour.                                                                                                                                                                                                                                                                                    |
| Scriptorium          | Crammed III, Dark II, Cold I           | A blueprint page a day, of a blueprint you have not finished, at odds by level (basic/intricate/advanced/masterpiece 70/25/5/0 at level 1 to 30/35/25/10 at level 5), and +7 Encyclopedia and +7 Logistics on every officer, rising 7, 8, 9, 10, 12 (from 5 to 10, 2026-10-14). No research speed. |
| Pamphlet Wall        | Elevated III, Windy II                 | One pin a level: a pinned unit type fights you at -5% damage and -5% vitality, whoever fields it. Pins are set all at once and locked until the wall is next worked up; at level 5 with every pin set, one pin can be changed for 5,000 caps on a 12-hour cooldown. No intimidation.               |
| Typesetters' Canteen | Crammed III, Noisy III, Hot I          | 14 supplies an hour, and 35, 50, 65, 80, 110 unit slots by level (from 15 to 90, 2026-10-14). No morale.                                                                                                                                                                                           |
| Distribution Tunnels | Dark IV, Crammed III, Eerie I          | Missions on this district's board take 10, 15, 20, 25, 35% less time by level (written 11, 18, 25, 35, 86 as points into the mission clock's curve, which bends past 25).                                                                                                                          |
| Printers' Vault      | Eerie III, Dark II, Crammed I, Noisy I | The Death Cloaks. Never worked up.                                                                                                                                                                                                                                                                 |

## Saint's Rest

`saints-rest`, called the Hill. Difficulty 6 of 10, Combine ground, at 0.1, 0.36 on the map.

A walled hospice-monastery on the hill, white stone and crimson banners, the best-run sick ward in
the city and the Saint's own shrine at the top of the steps. The Combine keeps it, and keeps it
quiet.

**Unified bonus, The Saint Walks With You:** units fighting in a force with the Saint get +2%
damage and vitality while he is alive.

| Location            | Ground                                | What holding it pays                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sisters' Dispensary | Toxic III, Crammed II, Dark II        | Each day, a chance of one battle stim (an Adrenaline Syringes crate in the stash): 30% at level 1, 44, 58, 72, 100%. No standing stims.                                                                                                                                                                                                           |
| Infirmary Cloister  | Crammed III, Toxic II, Noisy I        | +2 medic points a level (2, 4, 6, 8, 12) into the recovery curve, so 12 points is about a tenth of the dead back. No unit vitality.                                                                                                                                                                                                               |
| Saint's Shrine      | Elevated III, Eerie II                | The Saint's one door. He costs 6,000 caps, 1,500 supplies and 600 HQ metal and takes 50 unit slots. Level 2: Holds the Line. Level 3: +10 evasion, speed and stealth. Level 4: INSPIRATION, every ally beside him ignores the ground that is bad for it. Level 5: +1 damage and vitality per unit slot beside him, to +1,000. His Dug In is gone. |
| Watch Cell          | Elevated IV, Windy II, Cold II        | Condemned's door (moved off the Fight Pit): +30 damage and vitality for every level above the first and +60 for the last (+30, +60, +90, +150), and at level 5 LAST CHANCE, one strike more as they die, one time in five. No spy points.                                                                                                         |
| Exercise Yard       | Noisy II, Cold I                      | -5% training time a level, 5, 10, 15, 20, 30, and at level 5 one more training session a day.                                                                                                                                                                                                                                                     |
| Wellhouse           | Wet III, Dark II, Cold II             | 26 supplies an hour.                                                                                                                                                                                                                                                                                                                              |
| The Saint's Inn     | Crammed IV, Noisy III                 | +20 unit slots a level, 20, 40, 60, 80, 120, and the same again while the whole hill is held. No morale; it musters nobody.                                                                                                                                                                                                                       |
| Pilgrims' Tomb      | Eerie III, Dark II, Cold I, Crammed I | The Death Cloaks. Never worked up.                                                                                                                                                                                                                                                                                                                |

## Bloodstone

`bloodstone`, called the Stone. Difficulty 4 of 10, Combine ground, at 0.62, 0.42 on the map. It
was the Ossuary until the maintainer re-themed it (2026-10-06), and it stood at 7 until it swapped
rungs with the Printworks (2026-10-07).

The sellswords' quarter, licensed by the Combine and run by nobody. Contracts on a wall, blood on a
stage, every strong crew in the city drinking in one hall, and the Crimson Dancer at the top of the
bill.

**Unified bonus, Her Blades Lead:** units fighting alongside the Crimson Dancer get +5 penetration
while she is alive.

| Location         | Ground                        | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bounty Wall      | Crammed III, Noisy II         | Each battle job dealt on this district's board is golden with a chance of 20% at level 1, 36, 52, 68, 100%: a gold outline on the card, and +10% pay rising 18, 26, 34 to +50%.                                                                                                                                                                                                                                  |
| The Red Lantern  | Crammed III, Noisy II, Dark I | 60 caps an hour. No morale.                                                                                                                                                                                                                                                                                                                                                                                      |
| Hiring Hall      | Crammed II, Noisy II, Cold I  | Rabble muster 4% cheaper a level, 4, 8, 12, 16, 24. No beds, no caps.                                                                                                                                                                                                                                                                                                                                            |
| Crimson Stage    | Dark III, Noisy II, Crammed I | The Crimson Dancer's door (moved off the Fight Pit). Level 2: +100 damage and vitality. Level 3: SPECTACLE, her kills pay double infamy. Level 4: Crammed and Wet no longer weaken her, and +100 evasion. Level 5: PAPERCUT, every attack strips 5 armour from every enemy unit for the rest of the fight, to 0.                                                                                                 |
| Chop Shop        | Toxic II, Noisy I             | One random component a day at levels 1 to 3, two from level 4, at rarities rising with level (the Scriptorium's table). No vitality, no seats for all.                                                                                                                                                                                                                                                           |
| Trophy Hall      | Eerie II, Dark II, Crammed I  | A list of every unit in the game, ticked as each is killed while the hall is held (reset when it is lost and retaken). Each ticked type pays 10 HQ metal and 100 of every other resource a day, times 1, 1.5, 2, 2.5, 3.5 by level. Each ticked type also pays 250, 500, 750, 1000, 1500 player XP a day by level (2026-10-19). The Courtroom in Chrome Row is the same hall and pays its own, off its own wall. |
| Sellswords' Tomb | Eerie III, Dark II, Cold I    | The Death Cloaks. Never worked up.                                                                                                                                                                                                                                                                                                                                                                               |

## The Cloisters

`cloisters`, called the Convent. Difficulty 9 of 10, a Combine seat of power, at 0.34, 0.24 on the
map.

A sealed convent-laboratory, four storeys of white wall with no doors on the outside. The sisters
copy the Combine's papers by hand, grow its soldiers in the old embalming rooms, and have not
spoken in forty years.

**Unified bonus, The Sisters' Blessing:** +5 morale on every rabble unit.

**The Combine leader: the Blood Priest**, in the Chapter of Silence. Chemical damage, 6 unit slots,
and level with Ashfall's Executioner on the strength ladder (ten of either beat 80 Razors on open
ground). His power is **Blood Baptism**: every location in the Cloisters is Eerie while he keeps
the rituals, and every Combine unit fighting there has +10 intimidation.

| Location           | Ground                                   | What holding it pays                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reliquary Lab      | Cold III, Eerie II, Crammed II, Toxic I  | A Juggernauts door (a gene clinic does as well; holding both stacks the clinic's vitality on top). They take 10 unit slots and lost Last Stand. Level 2: +20 range. Level 3: +100 vitality, and Wet, Cold and Snowy are home ground. Level 4: +50 damage and they taunt. Level 5: BLOWOUT, a dying Juggernaut deals its damage to enemy units covering up to its own unit slots, smallest units first, only units fully covered. |
| Chapter of Silence | Eerie IV, Dark II, Cold II               | +50, 55, 60, 65, 75 defensive spy points (from 20 to 70, 2026-10-14). No officer lift, no steady nerve. The crew's own offensive and defensive totals are printed on the Master of Whispers' seat, the Spy Reports tab and the district reports.                                                                                                                                                                                 |
| Novitiate          | Cold III, Crammed III, Noisy II          | +3 to every physical attribute of every officer, rising 3, 4, 5, 6, 8 by level. No sessions.                                                                                                                                                                                                                                                                                                                                     |
| Cold Vault         | Toxic IV, Dark II, Cold II, Crammed I    | Every other source of oil and HQ metal pays +5% more, rising 5, 7, 9, 11, 15 by level (from 2 to 7, 2026-10-14). No HQ metal of its own.                                                                                                                                                                                                                                                                                         |
| Choir Loft         | Dark III, Eerie III, Noisy I, Elevated I | +2% mission XP, rising 2, 3, 4, 5, 7 by level. No research speed, no spy points.                                                                                                                                                                                                                                                                                                                                                 |
| Cloister Wall      | Elevated IV, Windy III, Cold I           | Every unit with GUARD gets +10, 13, 15, 18, 24 range and +20, 24, 28, 32, 40 armour by level (armour from 10 to 24, 2026-10-14). No defence percent.                                                                                                                                                                                                                                                                             |
| Sisters' Crypt     | Eerie III, Dark III, Crammed II          | The Death Cloaks. Never worked up.                                                                                                                                                                                                                                                                                                                                                                                               |

## The Nave

`nave`, called the Cathedral. Difficulty 10 of 10, the Combine's seat, at 0.5, 0.1 on the map.

The great cathedral itself, the Combine's seat in the city. Eight hundred voices every night, a
window the light through which falls on everything, and vaults under the floor deep enough for a
siege.

**Unified bonus, The Nave Is Taken:** one level of ANTI-COMBINE (+10% damage and vitality against
the Combine in declared battles), stacking with the Spire's and the Blockhouse's.

**The Combine leader: the Hierarch**, under the Rose Window. Blunt damage, 10 unit slots, and level
with Directive Xero at the top of the strength ladder (ten of either beat 260 Razors on open
ground). Forty years a monk before the Combine made him its voice, and he still teaches every
morning. His power is **Martial Arts Instructor**: every Combine unit in the Nave fights with +15
evasion, 5% more damage and 5 more resistance to blunt.

| Location          | Ground                                  | What holding it pays                                                                                                                                                        |
| ----------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choir             | Noisy IV, Dark III, Crammed II, Eerie I | +7 Composure, Improvisation and Empathy on every officer, rising 7, 8, 9, 10, 12 by level (from 5 to 10, 2026-10-14). No morale.                                            |
| Rose Window       | Eerie III, Elevated III, Cold II        | Units you send into a faction mate's fight get +10% damage and vitality, rising 10, 12, 14, 16, 20 by level (from 2 to 12, 2026-10-14).                                     |
| Undercroft Stores | Dark IV, Cold III, Crammed II, Wet I    | +10% storage of HQ metal, planks, oil, scrap and supplies, rising 10, 13, 15, 18, 24 by level. Not caps.                                                                    |
| Collection Plate  | Crammed IV, Noisy IV                    | Every passively producing structure in your district makes +10% more per modification fitted on it, rising to +24% per modification by level (10, 13, 15, 18, 24). No caps. |
| Court of Arms     | Crammed III, Dark III, Cold II, Noisy I | Unit modifications 10% cheaper in resources, rising 10, 14, 18, 22, 30 by level. No muster cut.                                                                             |
| Cathedral Close   | Crammed IV, Noisy III, Cold II          | 50 unit slots and 6 caps an hour, as a Fence Camp pays.                                                                                                                     |
| Bishops' Crypt    | Eerie IV, Dark II, Cold II, Crammed II  | The Death Cloaks. Never worked up.                                                                                                                                          |

## The map

Tags on `plate-city-arca` (`DISTRICT_MARKS.arca` in `apps/client/src/features/game/CityView.tsx`).
These are where a player sees each district, which is not the atlas position above. The contested
and plot tags are where the maintainer placed them on a marked-up screenshot (2026-10-08);
Bellfounders was off its edge and keeps its first placement by eye. Almshouses stands on the crane
at the bottom of the river, inside the captured-gate panel's corner, so a crew holding a district
whole sees the panel over it.

| District     | Tag          |
| ------------ | ------------ |
| The Nave     | 0.409, 0.321 |
| Cloisters    | 0.471, 0.445 |
| Bellfounders | 0.895, 0.25  |
| Printworks   | 0.671, 0.235 |
| Saint's Rest | 0.198, 0.252 |
| Bloodstone   | 0.332, 0.544 |
| Candlemarket | 0.701, 0.784 |
| Gravefields  | 0.24, 0.445  |
| Almshouses   | 0.21, 0.8    |
| Chantry Lane | 0.491, 0.655 |
| Lamplighters | 0.122, 0.492 |
| Waxworks     | 0.708, 0.458 |

## What this still needs

- District plates, so a district can be walked into the way Ashfall's and Terminus's are.
- Painted icons for the seven new location icons (`workshop`, `shrine`, `bounty_wall`, `stage`,
  `trophy_hall`, `laboratory`, `stores`): on the manifest, still drawn procedurally.
