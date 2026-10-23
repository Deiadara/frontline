# Arca: the districts

Arca is the third city, the cathedral city: white stone, crimson banners, candles in every window
and a Combine that rules from the pulpit. Eight contested districts and four player plots, all
authored in `packages/shared/src/city/atlas.ts`. If this page and the source disagree, the source
is right.

Every contested district has a **gate**. The gate is not a location and cannot be captured on its
own: it comes with the district when one party holds every location in it, and it stays with the
ground when the district changes hands. A captured gate starts at level 1 and climbs to 5, each
level worth 5% of defence to everybody fighting behind it and priced as two levels of the home
Gate. Its price and clock are the same in every district. Spy jobs can target the gate directly
(`{kind: 'gate'}`), and a crew's units fighting as a gate's garrison are what the Ironmouth bonus in
Terminus rewards. Every district below lists its gate under the locations.

Every Arca district also has one tomb. The eight tombs are where Death Cloaks are mustered, and each
Mausoleum held adds +30 damage and vitality to every Death Cloak and lets the crew keep fifty more
of them. A tomb is never worked up (2026-10-23): it has no levels, no upgrade price and no Upgrade
control, because what it is worth is how many of the eight you hold.

## Candlemarket

`candlemarket`, called the Market. Difficulty 1 of 10, independent ground squatted by looters, at
0.12, 0.86 on the map: the bottom left corner, the first thing a new crew sees.

A street market in the shadow of the cathedral, under strings of bulbs that never go off: wax,
relics real and otherwise, knock-off implants, and a Combine confessional at the far end that takes
payment. The easy way into the city, and the loud one.

The vibe is noise and light. Everything is Crammed and Noisy, every road ends under the Martyr's
Plinth, and the transmitter in the loft means the whole market hears the whole market. It is the
pilgrims' first stop and the crews' first campaign.

**Unified bonus, Every Candle Lit:** +15% mission caps for holding every location.

| Location            | Ground                         | Fights as          | What holding it pays                                                                       |
| ------------------- | ------------------------------ | ------------------ | ------------------------------------------------------------------------------------------ |
| The Wax Stalls      | Crammed II, Noisy III          | urban              | +40 caps/h. Awnings, arguments, and more candles than the cathedral could burn in a year.  |
| Pilgrim Hostels     | Crammed II, Cold I, Noisy I    | open ground, urban | +50 unit slots. Thousands sleeping in doorways who came for a blessing and stayed.         |
| The Chandlery       | Toxic II, Hot I, Crammed I     | indoor, urban      | +20 oil/h. Tallow vats, solvent tanks and the chimney the whole market smells of.          |
| Martyr's Plinth     | Elevated I                     | open ground, urban | +10 morale for Rabble units. A saint nobody remembers, draped in crimson by the holder.    |
| The Night Watch     | Elevated III, Windy I          | open ground, urban | +35 spy points, everywhere in the city. A bell tower with the bell sold and a cabin built. |
| Bulb-String Loft    | Crammed II, Dark I, Elevated I | indoor, urban      | +5 Communication and +5 Signals on every officer. A transmitter on the bulbs' own wire.    |
| The Chandlers' Tomb | Eerie II, Cold I, Crammed I    | indoor, urban      | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.  |
| **The gate**        |                                |                    | Comes with the whole district. Level 1 to 5, +5% defence a level behind it.                |

## Gravefields

`gravefields`, called the Fields. Difficulty 2 of 10, independent ground squatted by looters, at
0.3, 0.93 on the map, below the walls.

The terraced cemetery outside the walls, white stone gone grey and a red lamp on every tomb. The
clans that live in the mausoleums bury the city and sell what the dead no longer need. The other
way in, and the quiet one.

The vibe is Eerie and commercial at once: a cemetery that is also a market, a wake every night, and
clans who have made family tombs into family houses. Where Candlemarket is loud, this is hushed, and
it pays in what the dead leave behind.

**Unified bonus, Buried With Honours:** 3 player XP for every unit slot of your own dead, for holding
every location.

| Location           | Ground                               | Fights as     | What holding it pays                                                                          |
| ------------------ | ------------------------------------ | ------------- | --------------------------------------------------------------------------------------------- |
| The Bone Market    | Eerie II, Noisy I, Dark I, Crammed I | urban, indoor | 12% of losses refunded (tapers). Where the city sells what is left of people and machines.    |
| Mourners' Row      | Crammed II, Dark I, Eerie I          | indoor, urban | +2 HQ metal/h. The grave-goods counters; the best of what the dead were buried with is metal. |
| The Wake House     | Crammed II, Noisy III                | indoor, urban | +5 Empathy and +5 Resolve on every officer. Where every clan drinks after a burial.           |
| The Mausoleums     | Eerie II, Dark I, Cold I, Crammed I  | indoor, urban | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.     |
| Stonecutters' Shed | Noisy III, Crammed I                 | urban, indoor | +24 scrap/h, +18 planks/h. Headstones and coffins made, and old ones broken down.             |
| The Cemetery       | Eerie II, Foggy I, Cold I            | open ground   | +5% infamy earned. The paupers' ground, the only part the city still buries in.               |
| **The gate**       |                                      |               | Comes with the whole district. Level 1 to 5, +5% defence a level behind it.                   |

## Bellfounders

`bellfounders`, called the Foundry. Difficulty 3 of 10, independent ground squatted by looters, at
0.3, 0.62 on the map, the middle of the lower city.

The old foundry streets, where the cathedral's bells were cast and where the last of them still
hangs. The furnaces pour plate now, and the quarter rings whether anybody wants it to or not.

The vibe is heat and din. Hot, Noisy, Crammed: hammers, furnaces, loudspeakers on the last bell and
bunk rooms full of unpaid apprentices. It is Arca's armourer, the one place that makes HQ metal in
quantity, and it feeds the Heavy and Blunt units.

**Unified bonus, Cast in Bell Metal:** +3 armour per modification fitted, for holding every location.

| Location            | Ground                             | Fights as          | What holding it pays                                                                              |
| ------------------- | ---------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------- |
| The Clapper Works   | Noisy III, Crammed II              | urban, indoor      | +24 scrap/h, +18 planks/h. Cracked bells and their frames broken down for anything worth keeping. |
| The Casting Pit     | Hot III, Noisy II, Crammed I       | indoor, urban      | +3 armour on every Heavy unit. The great bell pit, pouring armour plate instead of bronze.        |
| The Tolling Tower   | Elevated III, Windy II, Noisy I    | open ground        | A switch: on, every location here is Noisy and your units ignore Noisy everywhere. 12 h cooldown. |
| The Apprentice Rows | Crammed III, Noisy I, Cold I       | open ground, urban | +50 unit slots. Bunk rooms over the workshops, full of apprentices nobody pays.                   |
| The Straw Sack      | Crammed II, Hot II, Noisy I        | indoor, urban      | +5 loot slots on every carrier. A sack-maker's loft turning out straw bags by the hundred.        |
| The Hammer Yard     | Noisy III, Hot I                   | indoor, urban      | +10 damage on every Blunt unit. Hammers from the kind a man swings to the kind a crane drops.     |
| The Founders' Tomb  | Eerie II, Dark I, Hot I, Crammed I | indoor, urban      | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.         |
| **The gate**        |                                    |                    | Comes with the whole district. Level 1 to 5, +5% defence a level behind it.                       |

## The Printworks

`printworks`, called the Presses. Difficulty 7 of 10, Combine ground and a seat of power, at 0.54,
0.64 on the map, the centre of the city. The Curate stands on the Great Press.

Four storeys of presses that print the city its scripture and its propaganda, and a cellar that
prints everything else. The gutters run black and the walls are a street long of posters.

The vibe is industry in the service of the pulpit: steam, ink, three shifts fed from one kitchen,
tunnels carrying the morning sermon under the whole quarter, and a wall of posters that decides who
the city hates this week. It is the Combine's voice, and it is loud.

**Unified bonus, Every Press Running:** +10% payroll for holding every location.

| Location                 | Ground                                 | Fights as     | What holding it pays                                                                                                   |
| ------------------------ | -------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| The Great Press          | Noisy IV, Crammed II, Hot I            | urban, indoor | +24 scrap/h, +18 planks/h. A rotary press the size of a chapel. The Curate's plot.                                     |
| The Boiler House         | Hot III, Noisy II, Foggy II            | urban         | +20 oil/h. The steam plant that turns every press in the quarter.                                                      |
| The Scriptorium          | Crammed III, Dark II, Cold I           | indoor, urban | 1 blueprint page a day of a blueprint you have not finished; +7 Encyclopedia and +7 Logistics on every officer.        |
| The Pamphlet Wall        | Elevated III, Windy II                 | open ground   | 1 pamphlet: a pinned unit fights you at -5% damage and vitality. Swapping a pin at a full wall costs 5,000 caps, 12 h. |
| The Typesetters' Canteen | Crammed III, Noisy III, Hot I          | indoor, urban | +14 supplies/h, +35 unit slots. Three shifts fed from one kitchen, bunks above it.                                     |
| The Distribution Tunnels | Dark IV, Crammed III, Eerie I          | underground   | -10% mission time in this district (tapers). The paper tunnels that carry the sermon to every church.                  |
| The Printers' Vault      | Eerie III, Dark II, Crammed I, Noisy I | indoor, urban | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.                              |
| **The gate**             |                                        |               | Comes with the whole district. Level 1 to 5, +5% defence a level behind it. Combine regulars hold it until it falls.   |

## Saint's Rest

`saints-rest`, called the Hill. Difficulty 6 of 10, Combine ground, at 0.1, 0.36 on the map, the
hill on the west side.

A walled hospice-monastery on the hill, white stone and crimson banners, the best-run sick ward in
the city and the Saint's own shrine at the top of the steps. The Combine keeps it, and keeps it
quiet.

The vibe is clean, cold and devout. Elevated, Windy, Toxic where the tinctures are dispensed, the
deepest well in Arca under it and a hermit's cell on the highest rock where the condemned wait. It
is the city's hospital and its holiest ground, and two legendaries walk out of it.

**Unified bonus, The Saint Walks With You:** the Saint's aura, +2 offense and vitality to units
beside him, for holding every location.

| Location                | Ground                                | Fights as           | What holding it pays                                                                                    |
| ----------------------- | ------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------- |
| The Sisters' Dispensary | Toxic III, Crammed II, Dark II        | indoor, underground | 30% chance of a battle stim each day. Tinctures through a grille, no questions asked.                   |
| The Infirmary Cloister  | Crammed III, Toxic II, Noisy I        | indoor, urban       | +2 medic points (tapers). The monks' sick ward, still the best-run in the city.                         |
| The Saint's Shrine      | Elevated III, Eerie II                | open ground, urban  | The Saint mustered here, stronger at every level. The relic everybody climbs the hill to see.           |
| The Watch Cell          | Elevated IV, Windy II, Cold II        | open ground, urban  | Condemned mustered here, stronger at every level. A hermit's cell on the highest rock.                  |
| The Exercise Yard       | Noisy II, Cold I                      | indoor, urban       | -5% training time, +1 training session a day. The cloister garth where the novices drill at dawn.       |
| The Wellhouse           | Wet III, Dark II, Cold II             | indoor              | +26 supplies/h. The deep well under the hill, the cleanest water in Arca.                               |
| The Saint's Inn         | Crammed IV, Noisy III                 | indoor, urban       | +20 unit slots, and +20 more while the whole district is held. The guesthouse at the foot of the steps. |
| The Pilgrims' Tomb      | Eerie III, Dark II, Cold I, Crammed I | indoor, urban       | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.               |
| **The gate**            |                                       |                     | Comes with the whole district. Level 1 to 5, +5% defence a level behind it. Combine regulars hold it.   |

## Bloodstone

`bloodstone`, called the Stone. Difficulty 4 of 10, Combine ground, at 0.62, 0.42 on the map, east
of centre.

The sellswords' quarter, licensed by the Combine and run by nobody. Contracts on a wall, blood on a
stage, every strong crew in the city drinking in one hall, and the Crimson Dancer at the top of the
bill.

The vibe is mercenary. Dark, Crammed, Noisy: a red-lit stage over a fighting pit, a hall that takes
its cut of every job, a wall of contracts in gold, and a trophy hall where the keeper writes down
whose kills are whose. The Combine licenses it and stays out of it.

**Unified bonus, Her Blades Lead:** the Crimson Dancer's aura, +5 penetration to units beside her,
for holding every location.

| Location             | Ground                        | Fights as          | What holding it pays                                                                                         |
| -------------------- | ----------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------ |
| The Bounty Wall      | Crammed III, Noisy II         | urban              | 20% of fight jobs on this district's board are golden, paying +10%; both climb with level.                   |
| The Red Lantern      | Crammed III, Noisy II, Dark I | indoor, urban      | +60 caps/h. The hall every crew in the city ends up in; the house takes its cut.                             |
| The Hiring Hall      | Crammed II, Noisy II, Cold I  | open ground, urban | -4% muster cost on Rabble units. Sellswords between contracts, sleeping where they drink.                    |
| The Crimson Stage    | Dark III, Noisy II, Crammed I | indoor, urban      | The Crimson Dancer mustered here, stronger at every level. Her home in the city.                             |
| The Chop Shop        | Toxic II, Noisy I             | open ground        | 1 component a day, delivered at the day's turn (1, 1, 1, 2, 2 by level). Stolen machines rebuilt by morning. |
| The Trophy Hall      | Eerie II, Dark II, Crammed I  | indoor, urban      | A daily pay for every kind of unit killed while holding it: 100 of each resource and 10 HQ metal per kind.   |
| The Sellswords' Tomb | Eerie III, Dark II, Cold I    | indoor, urban      | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.                    |
| **The gate**         |                               |                    | Comes with the whole district. Level 1 to 5, +5% defence a level behind it. Combine regulars hold it.        |

## The Cloisters

`cloisters`, called the Convent. Difficulty 9 of 10, Combine ground and a seat of power, at 0.34,
0.24 on the map, the upper west. The Blood Priest stands in the Chapter of Silence.

A sealed convent-laboratory, four storeys of white wall with no doors on the outside. The sisters
copy the Combine's papers by hand, grow its soldiers in the old embalming rooms, and have not spoken
in forty years.

The vibe is silence and cold science. Eerie IV in the chapter house, a reactor under the convent, a
centrifuge beside the saints' bones, and a wall with no doors. Nothing said inside leaves it. This is
where the Juggernauts are grown and where the Combine keeps its secrets.

**Unified bonus, The Sisters' Blessing:** +5 morale on Rabble units for holding every location.

| Location               | Ground                                   | Fights as           | What holding it pays                                                                                  |
| ---------------------- | ---------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| The Reliquary Lab      | Cold III, Eerie II, Crammed II, Toxic I  | indoor              | Juggernauts mustered here, stronger at every level. Saints' bones under glass and a centrifuge.       |
| The Chapter of Silence | Eerie IV, Dark II, Cold II               | indoor              | +50 defensive spy points. A room where nobody has spoken in forty years. The Blood Priest's plot.     |
| The Novitiate          | Cold III, Crammed III, Noisy II          | indoor, urban       | +3 to officer physical skills. Where the novices are drilled before dawn, every day.                  |
| The Cold Vault         | Toxic IV, Dark II, Cold II, Crammed I    | indoor, underground | Oil goes 5% further, HQ metal goes 5% further. The reactor under the convent.                         |
| The Choir Loft         | Dark III, Eerie III, Noisy I, Elevated I | indoor              | +2% mission XP. A domed loft with an instrument in it that is not an organ.                           |
| The Cloister Wall      | Elevated IV, Windy III, Cold I           | open ground         | +10 range and +20 armour on every unit with GUARD. Four storeys of white wall with no doors.          |
| The Sisters' Crypt     | Eerie III, Dark III, Crammed II          | indoor, urban       | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.             |
| **The gate**           |                                          |                     | Comes with the whole district. Level 1 to 5, +5% defence a level behind it. Combine regulars hold it. |

## The Nave

`nave`, called the Cathedral. Difficulty 10 of 10, Combine ground and the seat of power, at 0.5,
0.1 on the map, the top of the city. The Hierarch stands under the Rose Window. Taking it is the end
of the campaign.

The great cathedral itself, the Combine's seat in the city. Eight hundred voices every night, a
window the light through which falls on everything, and vaults under the floor deep enough for a
siege.

The vibe is overwhelming scale. Noisy IV from the choir, Dark and Cold in the vaults, Crammed IV in
the close around it, and a light through the rose window that reaches everything you own. The
collection plate takes every hour of every day, and the cathedral guard's armoury fits whoever holds
it.

**Unified bonus, The Nave Is Taken:** a level of ANTI-COMBINE, +10% damage and vitality against the
Combine, for holding every location.

| Location              | Ground                                  | Fights as          | What holding it pays                                                                                   |
| --------------------- | --------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------ |
| The Choir             | Noisy IV, Dark III, Crammed II, Eerie I | indoor             | +7 Composure, +7 Improvisation and +7 Empathy on every officer. Eight hundred voices and a light show. |
| The Rose Window       | Eerie III, Elevated III, Cold II        | indoor             | +10% damage and vitality for units sent into a faction mate's fight. The Hierarch's plot.              |
| The Undercroft Stores | Dark IV, Cold III, Crammed II, Wet I    | indoor             | +10% storage, every shelf but caps. Vaults deep enough for a siege.                                    |
| The Collection Plate  | Crammed IV, Noisy IV                    | urban              | +10% output per modification on a producing structure. The cathedral's takings, every hour.            |
| The Court of Arms     | Crammed III, Dark III, Cold II, Noisy I | indoor             | -10 points off unit modification cost (tapers). The cathedral guard's armoury.                         |
| The Cathedral Close   | Crammed IV, Noisy III, Cold II          | open ground, urban | +50 unit slots, +6 caps/h. The houses round the cathedral, every one of them full.                     |
| The Bishops' Crypt    | Eerie IV, Dark II, Cold II, Crammed II  | indoor, urban      | Death Cloaks mustered here; +30 damage and vitality on each per Mausoleum; +6 unit slots.              |
| **The gate**          |                                         |                    | Comes with the whole district. Level 1 to 5, +5% defence a level behind it. Combine regulars hold it.  |

## Player plots

Four residential districts, each one a home for one crew. No difficulty, no garrison, no gate of
this kind: a home district has the crew's own Gate building instead.

| Id             | Position   | What it is                                                                                                       |
| -------------- | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `almshouses`   | 0.2, 0.7   | Charity housing in the cathedral's shadow, built for the deserving poor and lived in by whoever got there first. |
| `chantry-lane` | 0.44, 0.8  | A narrow lane of small chapels with flats above them, one bell to every three doors.                             |
| `lamplighters` | 0.72, 0.86 | The streets that keep the city's lamps and candles lit at night, and sleep by day.                               |
| `waxworks`     | 0.9, 0.6   | The candle factories above the market, warm all year and never quiet.                                            |
