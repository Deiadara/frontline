import { z } from 'zod';
import { FleetSchema } from './building/vehicles.js';
import { CapturedGateViewSchema } from './api.district.js';
import { UnreadCountsSchema } from './api.social.js';
import { AttributeNameSchema, AttributesSchema } from './attributes.js';
import {
  JOIN_BLOCKERS,
  JoinRequirementSchema,
  BarAuctionResultSchema,
  BarAuctionSchema,
} from './bar/index.js';
import { BaseSchema, BaseSummarySchema, DistrictNameSchema } from './base.js';
import { BadgeSchema } from './factions/badge.js';
import { PayrollLedgerSchema } from './economy/payroll.js';
import { BattleResultSchema } from './battle/types.js';
import {
  ArmySchema,
  MusterQueueSchema,
  UnitStatsSchema,
  UnitTierSchema,
  UNIT_UPGRADE_SLOTS,
} from './units/index.js';
import { AcceptWasteSchema, BuildingKindSchema, BuildingSchema } from './building/index.js';
import {
  CityHomeOfferSchema,
  DEFAULT_CITY_ID,
  DistrictSchema,
  EnvLabelIdSchema,
  EnvLabelSchema,
  LocationHolderSchema,
  LocationSchema,
} from './city/index.js';
import { BlueprintPageIdSchema } from './blueprints/catalog.js';
import { CommanderSchema } from './commander.js';
import { OfficerMarkSchema } from './crew/marks.js';
import { MissionAreaIdSchema, MissionKindSchema, MissionSchema } from './missions.js';
import { EarlyRampBandSchema } from './missions.ramp.js';
import { LeaderHoldSchema, MissionLeaningSchema } from './missions.leading.js';
import { OverseerPresetSchema, OverseerSchema } from './overseer.js';
import { MoveDestinationSchema, MovePlaceSchema } from './moves/index.js';
import {
  SpyReportSchema,
  SpyRunViewSchema,
  SpyTargetSchema,
  SpyTierSchema,
} from './spying/index.js';
import { TrainingSessionSchema } from './crew/training.js';
import { InventorySchema } from './items/inventory.js';
import { ResourceKeySchema } from './resources.js';
import { MarketClaimSchema, MarketOfferSchema, TradeBundleSchema } from './market/offers.js';
import { SupplyBoardSchema, SupplyResourceSchema } from './market/supply.js';
import {
  RunnerBuyNowSchema,
  VendorAuctionResultSchema,
  VendorAuctionSchema,
} from './market/auction.js';
import { VendorLineSchema, VendorSessionSchema } from './market/vendor.js';
import { UnitModificationRaritySchema } from './units/modifications.js';
import { IdSchema, IsoDateTimeSchema, REQUEST_AMOUNT_MAX, UsernameSchema } from './primitives.js';
import { PasswordSchema, RESERVED_NAME_MESSAGE, isReservedName } from './accounts.js';
import { PlayerLevelGrantsSchema, PlayerLevelUnlockSchema } from './progression/index.js';
import { ActiveResearchSchema } from './research/index.js';
import { FractionalResourcesSchema, PartialResourcesSchema, ResourcesSchema } from './resources.js';
import { OfficerRoleSchema } from './roles.js';
import { PerksSchema } from './crew/perks.js';
import { UserSchema } from './user.js';

/**
 * API DTOs: the single source of truth for the REST contract in docs/SPEC-server.md.
 * The server validates request bodies with these schemas; the client parses responses with them.
 */

// --- player levelling (GDD §I) ---

/**
 * A level-up the *caller's own request* just paid for, so the path that caused it can announce it.
 *
 * Carried on every response whose call can award XP, and **present only when a level was actually
 * crossed**: presence is the whole signal, so no client compares two numbers to work out whether
 * something happened. `levelsGained > 1` when one settlement crossed several levels.
 *
 * §I3 unlocks ride along now that the board has filed the catalogue. Usually empty: most levels
 * open nothing, and that is the point: the levels that *do* open something are the ones a player
 * should be able to feel arriving, so the announcement names them rather than leaving a player to
 * notice that a door has stopped being locked.
 */
export const LevelUpSchema = z.object({
  /** `Base.level` after the award. */
  level: z.number().int().positive(),
  levelsGained: z.number().int().positive(),
  /** §I2 grants at the new level: what the level is actually worth. */
  grants: PlayerLevelGrantsSchema,
  /** §I3: every unlock this award crossed, oldest level first. Empty on most level-ups. */
  unlocks: z.array(PlayerLevelUnlockSchema).default([]),
});
export type LevelUp = z.infer<typeof LevelUpSchema>;

/** Every non-2xx response uses this envelope. */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
  /**
   * MOU-280: a refusal can still have banked a level-up on its way to refusing.
   *
   * The write routes settle lazily (`resolveDueMissions`, `economy/settle.ts`), so a request that
   * is about to be rejected may already have brought a crew home and crossed a threshold. That
   * write is not rolled back, and no later read re-resolves it, so the *refusal* is the only place
   * it can ever be announced. A sibling of `error` rather than a field inside it, because it is not
   * part of why the call failed.
   *
   * `.catch` for that same reason: this is an extra riding along, so a malformed one must not fail
   * the whole envelope and cost the player the refusal *message*: the client falls back to
   * `UNKNOWN`/`statusText` when this schema does not parse. The success responses keep a plain
   * `.optional()`: there the body is the contract and a bad one should be rejected loudly.
   */
  levelUp: LevelUpSchema.optional().catch(undefined),
  /**
   * `WOULD_WASTE`: what the request would have thrown away, for the dialog that asks first
   * (maintainer ruling, 2026-09-28). A sibling of `error` for the reason `levelUp` is one, and
   * caught for the same reason: a malformed figure must not cost the player the refusal itself.
   */
  waste: PartialResourcesSchema.optional().catch(undefined),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// --- auth ---
export const RegisterRequestSchema = z.object({
  // Reserved at the door rather than in `UsernameSchema`, which also parses the seeded bots' own
  // rows: `Vex_Holdings` is on the list precisely because a bot already holds it.
  username: UsernameSchema.refine((name) => !isReservedName(name), RESERVED_NAME_MESSAGE),
  password: PasswordSchema,
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  // Trimmed for the reason `UsernameSchema` is: a stored name never has a space at either end.
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

/**
 * The session also arrives as an httpOnly cookie (security pass, 2026-09-30), which is what the
 * browser client signs in with: it ignores `token` and never stores it. The token stays in the body
 * for scripted callers, the playthrough and the tests, which send it back as `Bearer`. Only these
 * two answers carry it, and both need the password, so a script injected into the page later has
 * no way to read one.
 */
export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  user: UserSchema,
});

/**
 * The header the client puts on every request, and the value it carries (security pass,
 * 2026-09-30).
 *
 * The session cookie is `SameSite=Strict`, so another site's page cannot make a browser send it.
 * This header is the second lock on the same door, for a browser or an embedded webview that gets
 * SameSite wrong: a cross-site form cannot set a header at all, and a cross-site `fetch` that sets
 * one has to ask first (a CORS preflight), which the server answers for its own origin only. The
 * server refuses any write that rides the cookie without it.
 */
export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_HEADER_VALUE = 'frontline';
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// --- session ---
/**
 * What the next level of each structure will actually cost this crew.
 *
 * On the wire because the client cannot work it out. The build dialog quoted
 * `buildingCost(kind, level, buildings)` off the catalogue, while the server charges that price
 * with two discounts taken off it: `buildCostPercent` (everything) and `buildingCostPercent[kind]`
 * (the §B7 perks that name a single structure). The second is a per-structure record and the
 * effects on the wire are flat numbers, so no client-side fix existed. Same shape as the Downtown
 * Market bug, where the shelf quoted the catalogue price and the till charged the discounted one,
 * and fixed the same way: the server does the arithmetic once and the screen reads the answer.
 *
 * A structure with nothing left to queue is absent rather than present and empty.
 */
export const BuildQuotesSchema = z.partialRecord(BuildingKindSchema, PartialResourcesSchema);
export type BuildQuotes = z.infer<typeof BuildQuotesSchema>;

/**
 * How long each structure's next level would take if ordered now, in seconds, after everything
 * the order itself applies: the crew's build-speed fold and the Generator's burn. The dialog used
 * to quote the catalogue's bare figure, which overstated the clock for any crew with a build-speed
 * effect, and none of that fold reaches the client.
 */
export const BuildClocksSchema = z.partialRecord(BuildingKindSchema, z.number().int().positive());
export type BuildClocks = z.infer<typeof BuildClocksSchema>;

export const MeResponseSchema = z.object({
  user: UserSchema,
  overseer: OverseerSchema.nullable(),
  base: BaseSchema.nullable(),
  /**
   * Set when *this read's* settlement crossed a level (§I1).
   *
   * `/me` is the call the game shell polls, so it is where a build that finished while the player
   * was looking at another page gets announced. Without it the XP is banked and the level-up is
   * silently lost: MOU-227's rule is that presence is the whole signal, and a settle nobody
   * announces has no second chance to.
   */
  levelUp: LevelUpSchema.optional(),
  /**
   * The discounted price of each structure's next level. See {@link BuildQuotesSchema}.
   *
   * Optional so a response written before this existed still parses; a client with no quote falls
   * back to the catalogue price, which is what it drew before.
   */
  buildQuotes: BuildQuotesSchema.optional(),
  /** The clock beside each quote. See {@link BuildClocksSchema}. Optional for the same reason. */
  buildClocks: BuildClocksSchema.optional(),
  /**
   * What the Generator's burn costs this crew in oil, with the ground's cut off it (Shaft Nine,
   * `buildBoostOilFor`). Optional for the same reason; a client without it prices the burn off
   * the structures alone (`buildBoostOilCost`).
   */
  buildBoostOil: z.number().int().nonnegative().optional(),
  /**
   * What the burn takes off this crew's build queue (`buildBoostPercentFor`): 25, or 30 with
   * Furnace Row Pumps at level 5 (2026-10-17). Optional for the same reason; a client without it
   * prints `BUILD_BOOST_PERCENT`.
   */
  buildBoostPercent: z.number().int().positive().optional(),
  /**
   * What the district makes an hour right now, per resource, the way the settle pays it: the
   * structures, the ground held, the crew's line speed and yields, and any disruption running.
   *
   * The Production panel's figure. The client can fold the structures and nothing else, so it read
   * a +20% crew and a crew living off its ground as making less than it banked. Optional for the
   * same reason as the quotes: a client without it falls back to the structures alone.
   */
  productionRates: FractionalResourcesSchema.optional(),
  /**
   * The crew's half of those rates: line speed, per-resource yields and a raid's cut. A structure's
   * window runs `structureProductionRates` over it, so the figure it prints for one structure is
   * that structure's share of the panel's. Optional for the same reason as the rates.
   */
  productionYield: z
    .object({
      productionPercent: z.number(),
      storageCapacityPercent: z.number(),
      // One resource's shelf bigger still (the Glasshouse Intake, 2026-10-17).
      storagePercentByResource: FractionalResourcesSchema.optional(),
      resourceYieldPercent: FractionalResourcesSchema.optional(),
      // The Collection Plate's share per fitted modification; the structure window runs the same
      // rates over this object, and dropped it at the parser until 2026-10-11.
      modificationOutputPercent: z.number().optional(),
      raidCutPercent: z.number().optional(),
    })
    .optional(),
  /**
   * The two badges the HUD draws, on every screen.
   *
   * Folded into `/me` rather than polled separately, because the HUD is on every page and two more
   * intervals against two more endpoints to draw two numbers is three requests where one will do.
   * Optional so a response written before the mailbox existed still parses as "nothing waiting".
   */
  unread: UnreadCountsSchema.optional(),
  /**
   * Whether this build has an admin bench.
   *
   * On `/me` rather than discovered by calling the bench and catching a 404. The nav has to decide
   * whether to draw the door on every screen, so a 404-as-answer meant every production session
   * logged a failed request on every page, which is both noise in a console the board reads and
   * the kind of thing a monitor eventually pages somebody about. `/me` is already the call the
   * shell polls, so this costs nothing and is never wrong.
   */
  admin: z.boolean().default(false),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

// --- overseer creation ---
export const CreateOverseerRequestSchema = z.object({
  presetId: IdSchema,
  /**
   * The city the player picked to live in (maintainer, 2026-09-24).
   *
   * Optional, and the server picks a city with room when it is absent. Two callers rely on that
   * and both are real: a client that has not been redeployed yet, and the server's own test
   * helper, which takes a character on behalf of a few hundred fixtures that do not care where
   * they live and must not start failing the day a map fills up.
   *
   * When it *is* sent it is checked rather than trusted. The screen only offers cities with a map
   * and a free plot, but the screen is a browser: `POST /overseer` re-reads both facts inside its
   * own transaction, because the four plots of a city are the sort of thing two registrations can
   * want in the same second.
   */
  cityId: z.string().min(1).optional(),
});
export type CreateOverseerRequest = z.infer<typeof CreateOverseerRequestSchema>;

export const CreateOverseerResponseSchema = z.object({
  user: UserSchema,
  overseer: OverseerSchema,
  base: BaseSchema,
});
export type CreateOverseerResponse = z.infer<typeof CreateOverseerResponseSchema>;

/**
 * The characters this account may pick from (§F6, maintainer request 2026-09-15).
 *
 * The whole preset table is in `@frontline/shared` and the client already has it, so this could
 * have been a list of ids. It sends the presets themselves because the pool **drains**: an id the
 * client cannot find is either a character somebody took or a client a deploy behind, and the
 * screen has no way to tell those apart. Sending the four it is meant to draw removes the question.
 *
 * `remaining` is how many are left in the whole pool, which is the one fact that makes the screen
 * honest about what it is: four out of thirty at the start of a world and four out of five near the
 * end of one are very different choices.
 */
export const OverseerChoicesResponseSchema = z.object({
  choices: z.array(OverseerPresetSchema),
  remaining: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  /**
   * §F6: when this batch stops being held for this account.
   *
   * The offer used to reserve nothing, so four characters could be on four screens at once and
   * three of those players pressed a button that could not work. They are held now, and a hold has
   * to lapse or a closed tab takes four of thirty out of the world for ever. Null only when the
   * pool is too small to hold anything back.
   */
  expiresAt: IsoDateTimeSchema.nullable().default(null),
  /** The server's own clock, so a countdown does not drift with the reader's. */
  serverNow: IsoDateTimeSchema.default(() => new Date().toISOString()),
  /**
   * Where the player may live, city by city (maintainer, 2026-09-24).
   *
   * ## Why it rides on the character offer rather than a route of its own
   *
   * The two are one screen and one decision. A player who is being offered four characters is
   * exactly the player who is about to be offered five cities, nobody else may call either (both
   * are refused outright for an account that has already chosen), and the pair has to be read
   * again together every time the screen redraws: the character hold lapses on a clock, and a
   * plot fills up when somebody else registers. Two routes would be two round trips on the one
   * screen a player cannot get past, and two answers that can disagree by a second, which is how
   * you get a screen offering a city that its own refusal will reject.
   *
   * The counter-argument is that a city offer is not about characters, and it is a real one: the
   * day a second screen needs this list, it moves to `GET /cities/homes` and this field points at
   * it. Nothing else reads it today.
   *
   * Every city is listed, shut ones included, because the screen draws all five and says why each
   * one it will not take is refused. Defaulted so a response written before this existed still
   * parses.
   */
  cities: z.array(CityHomeOfferSchema).default([]),
});
export type OverseerChoicesResponse = z.infer<typeof OverseerChoicesResponseSchema>;

// --- the city (GDD §A4) ---

/**
 * One district as the map shows it *to this crew*.
 *
 * Every district is open to every crew (maintainer, 2026-09-29: "whole city visible"), so who holds
 * what is on the map for anybody to read. What is *standing* on somebody else's ground is not: a
 * garrison is known only through a spy report (`LocationView.latestSpyReport`).
 */
/** A faction as a map tag draws it: the name for the hover, the badge for the emblem. */
export const FactionMarkSchema = z.object({ name: z.string().min(1), badge: BadgeSchema });
export type FactionMark = z.infer<typeof FactionMarkSchema>;

/**
 * The crew's own spy strength, both ways, as points on the contest's scale (maintainer,
 * 2026-10-07): what its runners carry out, and what a rival's must beat. The crew's own numbers
 * and nobody else's; the fold they come off is private (`PRIVATE_CHANNELS`).
 */
export const SpyPointsSchema = z.object({ offence: z.number(), defence: z.number() });
export type SpyPoints = z.infer<typeof SpyPointsSchema>;

export const DistrictSummarySchema = z.object({
  district: DistrictSchema,
  /** Minutes from this crew's home district, with their travel bonuses already applied. */
  travelMinutes: z.number().int().nonnegative(),
  /** Who holds the whole district, if anyone does. Null while it is split. */
  holder: LocationHolderSchema.nullable(),
  /** How many places here this crew holds, of how many there are. */
  held: z.object({ mine: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
  /** The crew living here, for residential ground. Null for contested ground. */
  base: BaseSummarySchema.nullable(),
  /** This crew's own home. Exactly one district on the map has this set. */
  isHome: z.boolean(),
  /*
   * Whose the whole district is, for the tag on the city map (maintainer, 2026-10-07): green with
   * the faction emblem when it is the reader's crew's or their faction's; red with the holder's
   * mark when another crew, another faction, the looters or the Combine hold every location; grey
   * and bare while nobody holds it whole. A district is whole for a faction when its members
   * between them hold every location.
   */
  holderFaction: FactionMarkSchema.nullable().default(null),
  wholeBy: z.enum(['mine', 'ally', 'enemy']).nullable().default(null),
});
export type DistrictSummary = z.infer<typeof DistrictSummarySchema>;

export const CityResponseSchema = z.object({
  districts: z.array(DistrictSummarySchema),
  /**
   * Which city this map is of (2026-09-24).
   *
   * The read answers for a named city now (`?city=`), so the answer has to say which one it is
   * about: the districts on it are not always the crew's own, and `homeDistrictId` below is a fact
   * about the crew rather than about the map. The client used to put the two together itself,
   * running `homeDistrictId` back through `cityOf`, which was right only while every map was the
   * crew's own.
   */
  cityId: IdSchema,
  /** The crew's own front door, wherever it is. Not always a district on the map above. */
  homeDistrictId: IdSchema,
  /**
   * §B7: the gates on districts this crew holds outright, one per district and none otherwise.
   *
   * Defaulted so a response written before captured gates existed still parses as a crew that
   * holds nothing whole, which is what those saves meant.
   */
  capturedGates: z.array(CapturedGateViewSchema).default([]),
  serverNow: IsoDateTimeSchema,
});
export type CityResponse = z.infer<typeof CityResponseSchema>;

/** One place inside a district, as the district view shows it. */
export const LocationViewSchema = z.object({
  location: LocationSchema,
  holder: LocationHolderSchema,
  /** Who that is in words: a crew's name, or "The Combine". */
  holderName: z.string().min(1),
  /**
   * The player behind a crew-held location, by the name they go by (maintainer request, 2026-09-11).
   *
   * A crew's name is what the map prints; the *person* is who a player wants to size up before a
   * fight, and their name is the door to their file (`/crews/:id`). Null for the three holders
   * that are nobody's: looters, the Combine, and empty ground.
   */
  holderPlayer: z.string().min(1).nullable(),
  /** 1..`MAX_LOCATION_LEVEL`: how far the current holder has worked it up (§A4). */
  level: z.number().int().min(1),
  /** Set while a level is being worked on; null when nothing is under way. */
  upgradingUntil: IsoDateTimeSchema.nullable(),
  /** What the next level costs and what it actually *is*. Null at the ceiling. */
  upgrade: z
    .object({
      toLevel: z.number().int().min(2),
      cost: PartialResourcesSchema,
      note: z.string().min(1),
      seconds: z.number().int().positive(),
      /**
       * What the next level pays, line by line, through the same text as `bonuses`: a ladder's
       * step used to be bought blind (2026-10-13). Empty when the next level pays nothing new.
       */
      pays: z.array(z.string()).default([]),
    })
    .nullable(),
  /**
   * When the running upgrade began, so the sheet can offer to call it off inside its first tenth
   * (`time/cancel.ts`). Null when nothing is under way.
   */
  upgradingSince: IsoDateTimeSchema.nullable(),
  /**
   * How many are standing here: **only** for locations this crew holds. Null on anybody else's
   * ground, where nothing about the garrison is known until a spy report says it. It used to be a
   * blurred figure for free; the blur is gone with the intel it was sharpened by.
   */
  garrisonSize: z.number().int().nonnegative().nullable(),
  /**
   * Exactly who is standing here: **only** for locations this crew holds. Null otherwise, because
   * the composition of somebody else's garrison is the thing spying is for.
   */
  garrison: ArmySchema.nullable(),
  /**
   * The last spy report this crew wrote on this place, or null. The sheet quotes it rather than
   * a live figure: what the spies saw the night they looked is what the crew knows.
   */
  latestSpyReport: SpyReportSchema.nullable().default(null),
  /** Each hold bonus in one line, at this location's current level. */
  bonuses: z.array(z.string().min(1)),
  reward: z.string().min(1),
  /**
   * What the ground is like right now (§A4): the location's own labels folded with the day's
   * weather and the hour. This is what the player reads to decide what to bring.
   */
  labels: z.array(EnvLabelSchema),
  /** Names of units holding this kind of location would unlock. Usually empty. */
  unlocks: z.array(z.string()),
  /*
   * Arca (maintainer, 2026-10-07). Every field below is defaulted so a fixture written
   * before it still parses; the server fills what the ground has.
   */
  /** The holder's faction, for the tag's emblem; null for the looters, the Combine, and no table. */
  holderFaction: FactionMarkSchema.nullable().default(null),
  /** Whose side the holder is on, for the tag's colour: the reader's own, a faction mate, anybody else, or nobody. */
  holderSide: z.enum(['mine', 'ally', 'enemy', 'unoccupied']).default('unoccupied'),
  /** Whether the Noisy on this ground is the Tolling Tower's, drawn with a blue outline. */
  noisyFromTower: z.boolean().default(false),
  /** The Tolling Tower's switch, on its own sheet: on or off, and when it may next be thrown. */
  switch: z
    .object({ on: z.boolean(), changesAt: IsoDateTimeSchema.nullable() })
    .nullable()
    .default(null),
  /**
   * Lampman's Row (2026-10-09): lit or out, when the holder may next throw them, and how far they
   * reach at this level (`lampsReach`). Null on every other location.
   */
  lamps: z
    .object({
      lit: z.boolean(),
      changesAt: IsoDateTimeSchema.nullable(),
      tiers: z.number().int().positive(),
      wholeCity: z.boolean(),
    })
    .nullable()
    .default(null),
  /**
   * The Undergrid Substation (2026-10-19): on or off (public, the dark is on the map), when the
   * holder may next throw it, and the tier and reach a power cut lays at this level. Null elsewhere.
   */
  power: z
    .object({
      on: z.boolean(),
      changesAt: IsoDateTimeSchema.nullable(),
      tiers: z.number().int().positive(),
      wholeCity: z.boolean(),
    })
    .nullable()
    .default(null),
  /**
   * The Reactor Shed (2026-10-14): the unit type made RADIOACTIVE (public, it is on the holder's
   * cards and in their fights), and for the holder when the lock lifts and what they may name.
   * Null on every other location.
   */
  reactor: z
    .object({
      /**
       * What naming a unit does here: RADIOACTIVE at the Reactor Shed, or the Shift Canteen's flat
       * damage and vitality on a Rabble type (2026-10-17), which reuses this picker and its route.
       * At the Statue of the Revolutionary (`tier`, 2026-10-18) the choice is a unit tier, and
       * `unitId` and the options' ids are tier ids.
       */
      purpose: z.enum(['radioactive', 'canteen', 'tier']).default('radioactive'),
      unitId: z.string().nullable(),
      changesAt: IsoDateTimeSchema.nullable(),
      options: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .nullable()
    .default(null),
  /** The Pamphlet Wall: what is pinned, how many pins, and whether the pins may be set or swapped. */
  pamphlets: z
    .object({
      pins: z.array(z.string()),
      capacity: z.number().int().nonnegative(),
      unlocked: z.boolean(),
      swapCostCaps: z.number().int().nonnegative().nullable(),
      swapAvailableAt: IsoDateTimeSchema.nullable(),
    })
    .nullable()
    .default(null),
  /**
   * A trophy hall (the Trophy Hall or the Courtroom): kills by unit id since it was taken, what the
   * wall pays today, and the base player XP paid with it.
   */
  trophies: z
    .object({
      counted: z.record(z.string(), z.number().int().nonnegative()),
      perDay: PartialResourcesSchema,
      xpPerDay: z.number().int().nonnegative().default(0),
    })
    .nullable()
    .default(null),
  /** A unit's door: who is mustered here, at what level, and what each level gives them. */
  door: z
    .object({
      unitId: z.string().min(1),
      name: z.string().min(1),
      level: z.number().int().min(1),
      steps: z.array(z.string()),
    })
    .nullable()
    .default(null),
});
export type LocationView = z.infer<typeof LocationViewSchema>;

/**
 * The Combine legendary over a district, for the district screen (maintainer, 2026-09-19).
 *
 * Public, like the seat-of-power tag: which leader shadows which district is the thing everybody
 * in the city already knows. `alive` is derived from the world (`city/combine.ts`), and the
 * sentence is the leader's own `powerLine`, so the screen and the engine cannot disagree about
 * what he does. The card the hover draws is the unit's catalogue sheet, which the client already
 * has; only the facts about *this* world ride on the wire.
 */
export const CombineLeaderViewSchema = z.object({
  unitId: z.string().min(1),
  name: z.string().min(1),
  locationId: z.string().min(1),
  locationName: z.string().min(1),
  alive: z.boolean(),
  /** The power's name, for the chip on their card. See `CombineLeader.powerName`. */
  powerName: z.string().min(1),
  /**
   * How the screen speaks about this one. See `CombineLeader.pronoun`.
   *
   * On the wire because the lines that need it are written once for all three and one of the three
   * is a woman, so a screen picking a pronoun for itself would be wrong about a third of the cast.
   */
  pronoun: z.object({ subject: z.string(), object: z.string(), possessive: z.string() }),
  powerLine: z.string().min(1),
});
export type CombineLeaderView = z.infer<typeof CombineLeaderViewSchema>;

export const DistrictDetailResponseSchema = z.object({
  district: DistrictSchema,
  /**
   * The Combine legendary whose power covers this district, dead or alive, or `null` on ground
   * no legendary commands. His existence is public, what he has under him is not.
   */
  combineLeader: CombineLeaderViewSchema.nullable().default(null),
  travelMinutes: z.number().int().nonnegative(),
  /** Every location in the district. A garrison on ground not yours is left out of each. */
  locations: z.array(LocationViewSchema),
  holder: LocationHolderSchema.nullable(),
  /**
   * The faction of the crew holding every location here, for the "Held by" plaque on the painting
   * (maintainer, 2026-09-30). Null when nobody holds it whole, when the holder is not a crew, and
   * when that crew sits at no table. Public, like the badge the standings print beside a name.
   */
  holderFaction: z
    .object({ name: z.string().min(1), badge: BadgeSchema })
    .nullable()
    .default(null),
  /** The §A4 unified bonus for taking every location here, named and described. */
  unified: z.object({ title: z.string(), effect: z.string() }).nullable(),
  /** Set on residential ground: the crew that lives here, and whether they can be raided. */
  base: BaseSummarySchema.nullable(),
  /**
   * What is standing on their ground, for the district view to draw.
   *
   * Public by nature: a structure is a building on a street, and anyone who walks past can see how
   * far it has been built up. What stays hidden is everything a crew *knows*: the roles they have
   * worked out, the facts they have discovered, what is in their stockpile: none of which is here.
   *
   * Empty on ground nobody lives on.
   */
  residentBuildings: z.array(BuildingSchema),
  raidable: z.boolean(),
  /**
   * A home plot nobody lives on, seen by anybody else: closed until a crew claims it (maintainer,
   * 2026-09-28). No scene, nothing to call. Your own plot is never closed to you.
   */
  closed: z.boolean().default(false),
  /**
   * The spy jobs this crew has out, wherever they are looking (maintainer, 2026-09-22). On every
   * district read because a player pricing another job needs to know who is already out, and
   * where: one party at a time, two with Two Sets of Eyes (2026-09-28).
   */
  spyRuns: z.array(SpyRunViewSchema).default([]),
  /** How many jobs this crew may have out at once. */
  spyParties: z.number().int().positive().default(1),
  /**
   * The tiers this crew's rungs have opened (maintainer, 2026-09-28). The picker draws the rest
   * shut, naming the rung off `SpyTierSpec.opensWith`.
   */
  spyTiersOpen: z.array(SpyTierSchema).default(['loose_ears']),
  /**
   * How long a job on ground in this district would take, or null when none could be sent.
   * The caps are the tier's, off `SPY_TIER_SPECS`, and are not quoted twice.
   */
  spyQuote: z.object({ minutes: z.number().int().nonnegative() }).nullable().default(null),
  /**
   * Why no job can be sent today, or null. One reason: spying is gated on the chair alone
   * (maintainer, 2026-09-22), so there is no rung to be missing.
   */
  spyBlocker: z.literal('no_whispers').nullable().default(null),
  /**
   * The last report this crew wrote on **this district's gate**, or null.
   *
   * A location carries its own on `LocationView.latestSpyReport`; a gate is not a location and
   * had nowhere to put one, so the door's own window told a crew that had already read it that
   * nobody of theirs had ever looked.
   */
  spyGateReport: SpyReportSchema.nullable().default(null),
  /** The reader's own spy points, on their own district's reports. See `SpyPointsSchema`. */
  spyPoints: SpyPointsSchema.optional(),
  serverNow: IsoDateTimeSchema,
});
export type DistrictDetailResponse = z.infer<typeof DistrictDetailResponseSchema>;

/*
 * `AttackPlaceRequest`, `AttackPlaceResponse`, `RaidDistrictRequest` and `RaidDistrictResponse`
 * were here, and they are gone with the routes that carried them (board, battle rework).
 *
 * They described a fight resolved the instant a button was pressed. §A4 now says a fight is
 * declared in advance on a mark both sides can read, which is `api.battle.ts`: declare, deploy,
 * and a settler that runs when the mark passes. An instant path beside it would have been the only
 * path anybody used.
 */

/*
 * `GarrisonRequest` was here, the body of `POST /city/garrison`, and it is gone with the route
 * (maintainer, 2026-09-28: "Nothing sends units immediately, you need to move them"). It put units
 * on a held location and took them home again in the same instant, across cities. Every placement
 * walks now, through `POST /actions/move` (`moves/moves.ts`).
 */

/** §A4: work a location you hold up one level. */
export const UpgradeLocationRequestSchema = z.object({
  locationId: z.string().min(1),
});
export type UpgradeLocationRequest = z.infer<typeof UpgradeLocationRequestSchema>;

/*
 * Arca's three writes on a location the crew holds (maintainer, 2026-10-07), each answered
 * with the district like every other city write. The switch is the Tolling Tower's; the pins are
 * the Pamphlet Wall's, set all at once and locked until the wall is next worked up; the swap is
 * the one paid change a full, maxed wall allows, on a cooldown.
 */
export const ThrowSwitchRequestSchema = z.object({
  locationId: z.string().min(1),
  on: z.boolean(),
});
export type ThrowSwitchRequest = z.infer<typeof ThrowSwitchRequestSchema>;

/** `POST /city/lamps`: light Lampman's Row's lamps, or put them out (2026-10-09). */
export const ThrowLampsRequestSchema = z.object({
  locationId: z.string().min(1),
  lit: z.boolean(),
});
export type ThrowLampsRequest = z.infer<typeof ThrowLampsRequestSchema>;

/** `POST /city/power`: switch the Undergrid Substation on or off (2026-10-19). */
export const ThrowPowerRequestSchema = z.object({
  locationId: z.string().min(1),
  on: z.boolean(),
});
export type ThrowPowerRequest = z.infer<typeof ThrowPowerRequestSchema>;

/** `POST /city/reactor`: name the Reactor Shed's RADIOACTIVE unit type (2026-10-14). */
export const ChooseReactorRequestSchema = z.object({
  locationId: z.string().min(1),
  /** The picker's option: a unit id, or a tier id at the Statue of the Revolutionary. */
  unitId: z.string().min(1),
});
export type ChooseReactorRequest = z.infer<typeof ChooseReactorRequestSchema>;

export const PinPamphletsRequestSchema = z.object({
  locationId: z.string().min(1),
  pins: z.array(z.string().min(1)),
});
export type PinPamphletsRequest = z.infer<typeof PinPamphletsRequestSchema>;

export const SwapPamphletRequestSchema = z.object({
  locationId: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
});
export type SwapPamphletRequest = z.infer<typeof SwapPamphletRequestSchema>;

/** Every city write answers with the district it touched, so the client never re-derives state. */
export const CityMutationResponseSchema = z.object({
  district: DistrictDetailResponseSchema,
  base: BaseSchema,
});
export type CityMutationResponse = z.infer<typeof CityMutationResponseSchema>;

// --- units (GDD §A5) ---

/** What is in one bracket: a modification card the crew has built, or room for one. */
export const FittedSlotSchema = z.object({
  upgradeId: z.string().nullable(),
  name: z.string(),
  /** The card's rarity, which is what the bracket draws; null for an empty bracket. */
  rarity: UnitModificationRaritySchema.nullable(),
  /** Already folded into `stats`; here so the bracket can say what it is paying for. */
  effect: z.record(z.string(), z.number()),
});
export type FittedSlot = z.infer<typeof FittedSlotSchema>;

/**
 * One line of a "where does this come from" page: who, and how many points they are worth.
 *
 * Points rather than a multiplier, because that is what the channels are: the fold adds them and
 * the price is charged against the sum, so a page that listed factors would be describing a
 * different mechanic from the one the game runs.
 */
export const BonusLineSchema = z.object({
  /** The thing paying: an officer, a structure, a programme, a block of ground. */
  source: z.string().min(1),
  /** Why it pays, when the name alone does not say. "Chemistry", "level 12", "Masterpiece". */
  note: z.string().optional(),
  percent: z.number(),
});
export type BonusLine = z.infer<typeof BonusLineSchema>;

/** The three muster figures on the roster's head, each as the lines that add up to it. */
export const MusterBreakdownSchema = z.object({
  cost: z.array(BonusLineSchema),
  supplies: z.array(BonusLineSchema),
  speed: z.array(BonusLineSchema),
});
export type MusterBreakdown = z.infer<typeof MusterBreakdownSchema>;

export const UnitOptionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  tier: UnitTierSchema,
  blurb: z.string().min(1),
  musteredAt: BuildingKindSchema,
  unique: z.boolean(),
  stats: UnitStatsSchema,
  modifiers: z.array(
    z.object({
      label: z.string(),
      description: z.string(),
      when: z.string(),
      /** The sheet's signature, drawn first among the gold (`UnitSpec.goldenModifiers`). */
      golden: z.boolean().optional(),
      /** A ground-context tag (URBAN, UNDERGROUND), drawn blue; absent means gold (2026-10-19). */
      ground: z.boolean().optional(),
    }),
  ),
  /**
   * The flags that are rules rather than percentages (`units/catalog.ts` `UNIT_RULES`).
   *
   * Separate from `modifiers` because they are a different kind of thing and the roster draws them
   * differently: a modifier is "+25% somewhere", a rule is "the enemy has to shoot this first".
   * They were on the unit sheet and on no screen at all, so a player could field an Ironside
   * without ever learning that it is a shield line.
   */
  rules: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      description: z.string(),
      /**
       * The ground level behind a rule that grows with one: the Crate Ring's for AD HOC ARMY
       * (2026-10-09), which the card reads to draw the robot at that level. Absent elsewhere.
       */
      level: z.number().int().nonnegative().optional(),
    }),
  ),
  /**
   * §A4: the location characteristics this unit is unusually good or bad in.
   *
   * Only the labels where it differs from what its own sheet would predict: the Juggernaut's
   * misery in the heat is already legible from ninety-five points of armour, and listing it here
   * as well would bury the one line that is genuinely a surprise. What survives is the handful of
   * cases the sheet cannot say: Anodics fighting *better* in a room full of noise, the
   * Abomination not caring about chlorine.
   */
  affinities: z.array(
    z.object({
      id: EnvLabelIdSchema,
      label: z.string().min(1),
      /** `+10% per tier` / `-10% per tier`, or `Immune` (2026-10-19). */
      note: z.string().min(1),
      good: z.boolean(),
      /**
       * What stops this label biting this crew's unit, by name, or null (maintainer, 2026-10-15):
       * the Tolling Tower while its bells ring, the held place that makes the crew immune (the
       * Frontier Chapel's Eerie), or the unit's door ("The Crimson Stage at level 4"). The card
       * strikes the chip through and the hover names it.
       */
      cancelledBy: z.string().min(1).nullable().default(null),
    }),
  ),
  cost: PartialResourcesSchema,
  musterSeconds: z.number().int().positive(),
  unitSlots: z.number().int().positive(),
  /**
   * A unit raised on an authored door (Arca, 2026-10-07): the level of the best door the
   * crew holds, or null with none, and what each level gives it, for the roster to print.
   */
  doorLevel: z.number().int().min(1).nullable().default(null),
  doorSteps: z.array(z.string()).default([]),
  /**
   * The doubling ground's reading of the same ladder (the Ascension Clinic for the Juggernauts,
   * batch A12): its name, the level the crew holds it at or null, and the doubled steps with their
   * tags at II. Absent for a unit with no such ground.
   */
  doubledDoor: z
    .object({
      name: z.string(),
      level: z.number().int().min(1).nullable(),
      steps: z.array(z.string()),
    })
    .optional(),
  /**
   * §A4: percentage points this unit's *own* ground takes off, on top of `musterCostReduction`,
   * and a cut paid on its tier alone (the Hiring Hall's on the rabble).
   *
   * Per unit rather than on the response, because that is what the rule is: working the Doghouse
   * up makes Cyberhounds cheaper and quicker and does nothing at all for a Razor. The crew-wide
   * figures stay where they are; these two are added to them for this row and no other.
   *
   * Optional out of the parser like `musterSuppliesReduction`: the server always sends them, and
   * requiring them would mean writing two zeroes into every roster fixture in the tree. Read as
   * `?? 0`.
   */
  homeCostReduction: z.number().optional(),
  homeSpeedBonus: z.number().optional(),
  /**
   * This unit musters with no supplies on the bill (Carrier-tier units with the Steelbelt held
   * whole, 2026-10-17): the route charges `musterCost` with `suppliesCutPercent`, and the card quotes it
   * the same way. Optional out of the parser, read as `?? false`.
   */
  suppliesFree: z.boolean().optional(),
  /**
   * The plain share off this unit's supplies line (`musterCost`'s `suppliesCutPercent`): Glasshouse
   * Fields held whole pays 20, and a free Carrier 100. Optional, read as `?? 0`.
   */
  suppliesCutPercent: z.number().optional(),
  /**
   * The two figures above as named lines, for this unit's own Bonuses page.
   *
   * Just this unit's private half: the crew-wide lines are on the response once, in
   * `musterBreakdown`, and repeating them on forty rows would be forty copies of one answer. The
   * page a player opens concatenates the two.
   *
   * Absent, rather than an empty pair, when this crew holds none of the ground this unit calls
   * home or holds it only at level one, which is every unit on a new crew.
   *
   * `supplies` is the one line a raised cost cut costs the supplies-only points: they taper in the
   * room the cost cut leaves on the supplies line (`suppliesLineCut`, 2026-10-01). Absent when the
   * ground does not move the cost cut.
   */
  homeBonus: z
    .object({
      cost: z.array(BonusLineSchema),
      speed: z.array(BonusLineSchema),
      supplies: z.array(BonusLineSchema).optional(),
    })
    .optional(),
  /**
   * The held ground's flat points that reach this unit, each naming its plot: "+8 armour (The
   * Casting Pit)". The same lines the battle report gives as reasons; the card showed none of
   * them until 2026-10-13. Optional out of the parser like `homeCostReduction`, read as `?? []`.
   */
  groundStats: z.array(z.string()).optional(),
  unlocked: z.boolean(),
  /**
   * The most of this unit the crew may still add under a cap tied to held ground
   * (`UnitSpec.capPerHold`, 2026-10-06), everything standing and queued already counted. Absent
   * for a unit with no such cap; **Max** reads it beside the beds.
   */
  room: z.number().int().nonnegative().optional(),
  /** The clauses this crew has not met, in the player's words. Empty when unlocked. */
  missing: z.array(z.string()),
  /** How many are at home. Garrisoned units are counted separately. */
  owned: z.number().int().nonnegative(),
  /**
   * The three brackets on this unit, in slot order (`units/loadout.ts`).
   *
   * Always three, empty ones included, because the empty bracket is the thing the screen is for:
   * a unit with nothing in it should read as "there is room here" rather than as an absence.
   */
  slots: z.array(FittedSlotSchema).length(UNIT_UPGRADE_SLOTS),
  /**
   * The ids of every card in the catalogue this unit may take (`modificationsForUnit`).
   *
   * Empty for a legendary, which is the rule working rather than a gap. Sent so the picker can
   * grey out a card the route would refuse with `does_not_fit`, and read the answer off the same
   * function the route reads it off: the card's `fits` list is not on the wire and the screen
   * should not have to know it exists.
   */
  eligible: z.array(z.string()),
});
export type UnitOption = z.infer<typeof UnitOptionSchema>;

/** One line of the crew's stock, as the bracket picker needs it. */
export const BuiltUpgradeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  rarity: UnitModificationRaritySchema,
  description: z.string().min(1),
  effect: z.record(z.string(), z.number()),
  /**
   * §D5c: every unit wearing this card, empty while nothing is.
   *
   * On the payload rather than derived on the client, because "is it fitted" is a fact about the
   * whole roster and the units page only ever holds one unit's brackets at a time. A list, because
   * the yard sells the same card to several sheets and bills each.
   *
   * Defaulted so an older response still parses.
   */
  fittedTo: z.array(z.string()).default([]),
  /** Their names, comma-separated, for the line the picker prints. Empty while nothing wears it. */
  fittedToName: z.string().default(''),
});

/** §A4: plant a cell on a location this crew does not hold. See `sleepers.ts`. */
export const PlantSleepersRequestSchema = z.object({
  locationId: IdSchema,
  /** Unit ids to counts. Every one has to be a sheet that goes to ground. */
  army: ArmySchema,
});
export type PlantSleepersRequest = z.infer<typeof PlantSleepersRequestSchema>;

/** ...and turn one round. The walk home is as long as the walk out was. */
export const RecallSleepersRequestSchema = z.object({ cellId: IdSchema });
export type RecallSleepersRequest = z.infer<typeof RecallSleepersRequestSchema>;

export const UnitsResponseSchema = z.object({
  serverNow: IsoDateTimeSchema,
  units: z.array(UnitOptionSchema),
  army: ArmySchema,
  /** The gate garrison (2026-09-22): at the door, drawing the same beds as everybody else. */
  gateArmy: ArmySchema.default({}),
  /** Every place a column could be walked to, for the Move dialog: yours, then the faction's. */
  moveDestinations: z.array(MoveDestinationSchema).default([]),
  /** What stands on each held or posted location, by location id, for the Move dialog's source. */
  standingAt: z.record(z.string(), ArmySchema).default({}),
  /** The yard, for the machines a column from the district can ride in. */
  fleet: FleetSchema.default({}),
  /** Units standing on captured places, summed across the city. */
  garrisoned: ArmySchema,
  /**
   * Units committed to a fight: a force on the ground, or a column still walking to one.
   *
   * Sent for the same reason `garrisoned` is. Both are away and both are counted in `unitSlotsUsed`
   * (§A1: they are still people this crew feeds), so a roster that showed neither would report
   * unit slots the player could not account for from anything on the screen.
   */
  abroad: ArmySchema,
  unitSlotsUsed: z.number().int().nonnegative(),
  unitSlotsCap: z.number().int().nonnegative(),
  queue: MusterQueueSchema,
  resources: ResourcesSchema,
  /**
   * Everything territory is doing to mustering right now, so the page can explain a price.
   *
   * The cost cut is already stopped at the floor price. The speed (and `musterSuppliesReduction`
   * below) is the raw sum: `musterSecondsFor` and `musterCost` taper it together with a unit's own
   * ground, so a screen prints `musterSpeedAfterTaper` of it (and `suppliesOnlyCut` of the
   * supplies, beside the cost cut) and passes the sums on untouched.
   */
  musterCostReduction: z.number(),
  musterSpeedBonus: z.number(),
  /**
   * §B5: the Greenhouse's cut, which lands on the **supplies** line and on no other.
   *
   * A second field rather than a bigger `musterCostReduction`, for the same reason
   * `musterCost` takes it as a second argument: folding the two together would quote a Razor's
   * scrap as cheaper than the route charges for it.
   *
   * Optional on the way *out* of the parser, like `Base.addons`: the server always sends it, and
   * making it required would mean writing a zero into every roster fixture in the tree to say what
   * "absent" already says. Read it as `?? 0`.
   */
  musterSuppliesReduction: z.number().optional(),
  /**
   * The Veteran's passive: percent off every line of a muster bill, after the other cuts
   * (`musterCost`'s `veteranPercent`, 2026-10-04). Optional out of the parser like
   * `musterSuppliesReduction`; read it as `?? 0`.
   */
  musterVeteranReduction: z.number().optional(),
  /**
   * Where each of those three figures came from, line by line (maintainer, 2026-09-17).
   *
   * "When you hover over these make a page come up that breaks down where they are from, e.g. 20%
   * from X officer, 10% from Gauntlet." The chips print one number each, and a number a player
   * cannot account for is a number they cannot plan against: the difference between a Gauntlet
   * level and a chemist in the right chair is the whole of what they would do about it.
   *
   * Computed on the server rather than reassembled here, because the fold that produces the totals
   * reads the control table, the faction's cards and the crew's lifted sheets, none of which the
   * client has. `units/breakdown.ts` holds it, and a test there pins each list's sum to the total
   * it explains, which is what stops a new contributor landing in one and not the other.
   *
   * Optional out of the parser for the same reason `musterSuppliesReduction` is: every roster
   * fixture in the tree would otherwise have to write three empty lists to say what absent says.
   */
  musterBreakdown: MusterBreakdownSchema.optional(),
  /**
   * Every card the Scrapyard has built, whether or not it is in a bracket somewhere.
   *
   * The stock, in other words. Sent with the roster rather than fetched from `/scrapyard` when a
   * bracket is opened, because the one question the picker has to answer is "what can I put in
   * here", and a screen that has to go and ask cannot answer it while the menu is opening.
   */
  built: z.array(BuiltUpgradeSchema),
  /**
   * Whether this crew's porters may stand in a line (`carriers_fight`, 2026-09-18).
   *
   * The one thing that lifts the hardest rule on a unit sheet, and no payload carried it, so no
   * screen could ask. `features/faction/Fights.tsx` filtered carriers out of the ally
   * reinforcement picker on `tier === 'carrier'`, which was right until the doors started
   * accepting them: a crew holding Yard Discipline could send its Scavengers to its own fight
   * and not to an ally's, with nothing on screen saying why.
   *
   * Optional out of the parser for the same reason `musterSuppliesReduction` is: the server
   * always sends it, and making it required would mean writing `false` into every roster fixture
   * in the tree to say what absent already says. Read it as `?? false`, which is the strict
   * reading and the one every crew without the programme gets.
   */
  carriersFight: z.boolean().optional(),
  /** Levels of ANTI-COMBINE the crew holds, drawn as a tag on every unit card. */
  antiCombineLevels: z.number().int().nonnegative().default(0),
  /**
   * Whether the crew holds a Reactor Shed (2026-10-14): every fighting card then shows RADIOACTIVE
   * as a locked tag until the shed names it. Optional; `?? false` is a crew without one.
   */
  reactorHeld: z.boolean().optional(),
  /**
   * The crew's walking pace bonus (`unitSpeedPercent`, off the standing fold), which the march to a
   * fight puts on every walker (`battle/movement.ts`). The deploy window and the battle page read
   * a column's pace off this roster, and quoted it without the bonus (bug pass, 2026-10-02).
   * Optional for the reason `carriersFight` is; `?? 0` is the reading of a crew with none.
   */
  unitSpeedPercent: z.number().optional(),
  /**
   * The crew's extra seats on every machine (`vehicleCapacityPercent`, the Hump), which every door
   * that counts a seat reads through `vehicleSeats`. The deploy window, the battle page and the
   * mission dialog quote seats off this roster. Optional for the reason `carriersFight` is; `?? 0` is
   * the reading of a crew with none.
   */
  vehicleCapacityPercent: z.number().optional(),
  /**
   * The crew's extra pace on every machine (`vehicleSpeedPercent`, the Coaling Stage), read through
   * `machineSpeed`. Optional for the same reason; `?? 0` for a crew with none.
   */
  vehicleSpeedPercent: z.number().optional(),
  /**
   * §A4: the Sleepers this crew has planted on ground it does not hold (`sleepers.ts`).
   *
   * A **subset of `abroad`**, not a fourth place beside it: `unitsAbroad` folds cells in with
   * the fights and the jobs so the unit-slot ceiling counts them, and without this field the
   * Total Units page could only say "somewhere else" about people whose whole point is that you
   * know exactly where they are. Optional out of the parser, like the two above it.
   */
  sleeping: ArmySchema.optional(),
});
export type UnitsResponse = z.infer<typeof UnitsResponseSchema>;

/**
 * §D5c: burn a fitted modification off one unit. It is destroyed, not returned.
 *
 * `unitId` is required because the same card can be on several sheets, each one paid for.
 */
export const BurnUpgradeRequestSchema = z.object({
  unitId: z.string().min(1),
  upgradeId: z.string().min(1),
});
export type BurnUpgradeRequest = z.infer<typeof BurnUpgradeRequestSchema>;

export const MusterUnitsRequestSchema = z.object({
  unitId: z.string().min(1),
  count: z.number().int().positive().max(50),
});
export type MusterUnitsRequest = z.infer<typeof MusterUnitsRequestSchema>;

/** §A5: which batch on the bench to call off. See `musterCancellable` for when it is allowed. */
export const CancelMusterRequestSchema = z.object({
  orderId: IdSchema,
  acceptWaste: AcceptWasteSchema,
});
export type CancelMusterRequest = z.infer<typeof CancelMusterRequestSchema>;

// --- calling things off (maintainer request, 2026-09-12; `time/cancel.ts`) ---

/** `POST /base/cancel`: take a build order off the queue inside its first tenth. */
export const CancelBuildRequestSchema = z.object({
  orderId: IdSchema,
  acceptWaste: AcceptWasteSchema,
});
export type CancelBuildRequest = z.infer<typeof CancelBuildRequestSchema>;

/** `POST /research/cancel`: the one project on the bench. */
export const CancelResearchRequestSchema = z.object({ acceptWaste: AcceptWasteSchema });
export type CancelResearchRequest = z.infer<typeof CancelResearchRequestSchema>;

/** `POST /city/cancel-upgrade`: the work on one location. */
export const CancelLocationWorkRequestSchema = z.object({
  locationId: z.string().min(1),
  acceptWaste: AcceptWasteSchema,
});
export type CancelLocationWorkRequest = z.infer<typeof CancelLocationWorkRequestSchema>;

/** `POST /city/spy`: one place, one tier. The caps are the tier's and are taken at the send. */
export const SpyRequestSchema = z.object({
  target: SpyTargetSchema,
  tier: SpyTierSchema,
});
export type SpyRequest = z.infer<typeof SpyRequestSchema>;

/**
 * `POST /city/spy/recall`: one job out. The caps stay spent.
 *
 * Named by id since a crew may have two out (2026-09-28); with no id, the first one still open to
 * a recall, which is the only one there is for a crew without Two Sets of Eyes.
 */
export const RecallSpyRequestSchema = z.object({ runId: IdSchema.optional() });
export type RecallSpyRequest = z.infer<typeof RecallSpyRequestSchema>;

/** `POST /actions/move`: a column from one of the crew's places to another (2026-09-22). */
export const MoveUnitsRequestSchema = z.object({
  from: MovePlaceSchema,
  to: MovePlaceSchema,
  army: ArmySchema,
  /** Only from the district: the yard is at home. */
  vehicles: FleetSchema.default({}),
  /**
   * Put this column on Terminus's railway (maintainer, 2026-09-24).
   *
   * A choice rather than an optimisation, which is why it is on the request at all. Riding is not
   * always what you want: the train leaves the machines behind, and a hop between two neighbouring
   * districts is quicker on foot than fifteen minutes on the rails. Defaults to `false`, so a
   * client written before the railway existed keeps walking.
   *
   * Ignored, not refused, when there is no ride to take: the server quotes both clocks and the
   * player picks, so a request that asks for a ride it cannot have is a stale screen rather than a
   * bad request, and answering it with the walk is the useful thing to do.
   */
  byRail: z.boolean().default(false),
});
export type MoveUnitsRequest = z.infer<typeof MoveUnitsRequestSchema>;

/**
 * What a ride would cost, for the Move dialog to offer beside the walk.
 *
 * `null` on the quote means there is no ride: fewer than two platforms held, the two ends in
 * different cities, or a party carrying machines. The dialog draws the walk alone.
 */
export const RailQuoteSchema = z.object({
  minutes: z.number().int().nonnegative(),
  /** Where the column gets on, and where it gets off, by district name. */
  boardAt: z.string(),
  alightAt: z.string(),
  /** The walk to the first platform and off the last one, which the fifteen minutes does not buy. */
  walkMinutes: z.number().int().nonnegative(),
});
export type RailQuote = z.infer<typeof RailQuoteSchema>;

/** `POST /actions/move/quote`: the same body, answered with the clock and nothing moved. */
export const MoveQuoteResponseSchema = z.object({
  minutes: z.number().int().nonnegative(),
  /** The ride, if this crew can offer one for this journey. See {@link RailQuoteSchema}. */
  rail: RailQuoteSchema.nullable().default(null),
});
export type MoveQuoteResponse = z.infer<typeof MoveQuoteResponseSchema>;

/** `POST /actions/move/recall`: one column, inside its first tenth. */
export const RecallMoveRequestSchema = z.object({ moveId: IdSchema });
export type RecallMoveRequest = z.infer<typeof RecallMoveRequestSchema>;

/** `POST /training/cancel`: one officer's drill. */
export const CancelDrillRequestSchema = z.object({ sessionId: IdSchema });
export type CancelDrillRequest = z.infer<typeof CancelDrillRequestSchema>;

export const MusterUnitsResponseSchema = z.object({
  base: BaseSchema,
  queue: MusterQueueSchema,
});
export type MusterUnitsResponse = z.infer<typeof MusterUnitsResponseSchema>;

// --- base detail ---
export const BaseDetailResponseSchema = z.object({
  base: BaseSchema,
  /**
   * The clock the queue was settled against. The district's build countdowns tick off
   * `useServerClock`, which needs the server's time beside the moment the response arrived;
   * without it they ran on the browser's clock, which a skewed machine reads wrong.
   */
  serverNow: IsoDateTimeSchema,
});
export type BaseDetailResponse = z.infer<typeof BaseDetailResponseSchema>;

// --- the district (GDD §A1, §D3) ---

/**
 * Put one structure's next level into the build queue: construction when the plot is empty, an
 * upgrade when it is not. One request for both, because the district has one action per plot: the
 * order is placed, the materials come out immediately (§D3, oil among them on every structure) and
 * the level lands when the clock runs out.
 *
 * The structure is named by `kind` rather than by id since a district holds at most one of each,
 * and an id the client had to look up first would only be a second way to say the same thing. Note
 * there is no level on the request either: what a repeat order produces is the queue's business
 * (`nextQueuedLevel`), and letting the client name a level would be letting it name the wrong one.
 */
export const BuildStructureRequestSchema = z.object({
  kind: BuildingKindSchema,
  /**
   * The level the screen was quoting, as a guard rather than an instruction: the queue still decides
   * the level, and a mismatch is refused as stale (bug pass, 2026-10-02). Without it a second tab or
   * a retried press bought the level after, at a price neither screen showed. The same guard as
   * `fromNotoriety` and `fromSteps`; optional so an older client still builds.
   */
  level: z.number().int().positive().optional(),
});
export type BuildStructureRequest = z.infer<typeof BuildStructureRequestSchema>;

export const BuildStructureResponseSchema = z.object({
  /** The whole base after the order: the queue, the stockpile and anything that just landed. */
  base: BaseSchema,
  /** §I1 pays for building things: set when a *completed* build's XP crossed a level. */
  levelUp: LevelUpSchema.optional(),
});
export type BuildStructureResponse = z.infer<typeof BuildStructureResponseSchema>;

/**
 * Name the allegiance (§A1).
 *
 * The name is the crew's, not the district's, and it is the one thing about a player every other
 * player sees. Trimmed and length-bounded by `DistrictNameSchema` rather than by the input control,
 * so a name that came from anywhere other than the form is held to the same rule.
 */
export const RenameDistrictRequestSchema = z.object({
  name: DistrictNameSchema,
});
export type RenameDistrictRequest = z.infer<typeof RenameDistrictRequestSchema>;

export const RenameDistrictResponseSchema = z.object({
  base: BaseSchema,
});
export type RenameDistrictResponse = z.infer<typeof RenameDistrictResponseSchema>;

// --- battle ---
// `BattleRequestSchema` used to live here: one field, `targetDistrictId`, and no reader on either
// side. A fight is declared through `DeclareBattleRequestSchema` in `api.battle.ts`, which takes a
// `BattleTarget` and can name a location rather than a whole district. Removed rather than left as
// a second, wrong way to ask for the same thing.
export const BattleResponseSchema = z.object({
  result: BattleResultSchema,
  /** Attacker base resources AFTER rewards were applied. */
  resources: ResourcesSchema,
  /** §I1 pays for the raid: set when this raid's XP crossed a level. */
  levelUp: LevelUpSchema.optional(),
});
export type BattleResponse = z.infer<typeof BattleResponseSchema>;

// --- missions (GDD §E) ---

/**
 * The mission board plus everything in flight. One call backs both §E3 (the timers page) and
 * §E4 (the pre-commit screen), because the two are the same screen with different selections.
 *
 * `serverNow` is what makes the timers honest: the client renders every countdown against the
 * server's clock offset rather than its own, so a machine with a skewed or nudged clock shows
 * the same remaining time as everyone else, and still cannot make a mission land early.
 */
/**
 * One job on offer, priced and timed for the area it is offered in (§E4).
 *
 * Everything a card needs and nothing a player could not be told: the odds are deliberately
 * absent, as they always have been, and `missions.test.ts` asserts the board ships no
 * `successChance` at all.
 */
export const MissionOfferSchema = z.object({
  templateId: IdSchema,
  /**
   * The board this card was dealt from (`missionBoardKey`), which the launch sends back with the
   * grade so the server takes exactly the card the player read (maintainer, 2026-09-29).
   */
  boardKey: z.string().min(1),
  name: z.string().min(1),
  brief: z.string().min(1),
  kind: MissionKindSchema,
  /**
   * The grade this card was dealt (maintainer, 2026-09-28): the stamp on the brief, and what the
   * odds, a fight's force, the clock and the pay were all priced from. The same for everybody who
   * reads the card; which grades a crew is dealt is what its level decides.
   */
  grade: OfficerMarkSchema,
  /** §E6/§E8, broken out the way the card shows it. */
  travelMinutes: z.number().int().nonnegative(),
  durationMinutes: z.number().int().positive(),
  totalMinutes: z.number().int().positive(),
  /**
   * The clock before anything is taken off it, and what this crew's ground already takes.
   *
   * The three figures above are the **card's** clock: the job priced for this crew, with the
   * ground's cut in and nothing else, because that is what the board shows before anybody has
   * picked who goes. The send dialog has to answer a different question, the run this column will
   * actually walk, and it was answering it wrongly in two ways (maintainer request, 2026-09-13: show
   * the exact time based on the units and vehicles you choose).
   *
   * It applied the column's pace to `travelMinutes`, a figure that had already been reduced and
   * rounded, so it rounded twice where the launch rounds once; and it could not see the officer's
   * `leadArrivalPercent` at all, so a run led by somebody with Short Way was quoted up to ten per
   * cent long. These three let the dialog run `launchMission`'s own arithmetic instead of
   * approximating it: raw in, one division, one rounding.
   */
  rawTravelMinutes: z.number().int().nonnegative(),
  rawDurationMinutes: z.number().int().positive(),
  /** §A4: what the crew's ground takes off a run, as a percentage. Already in the card's clock. */
  speedPercent: z.number(),
  /** What it pays on a clean run, with the grade's and the area's premium already on it. */
  rewards: PartialResourcesSchema,
  /**
   * The same pay when an officer leads, present only when that is more (`leadLootPercent`).
   *
   * Officers' loot perks pay on a run one of them leads and never on one the Overseer leads, so
   * the send dialog swaps this in when the picker lands on an officer. Priced here rather than
   * rescaled on the client because both figures are rounded per line.
   */
  ledRewards: PartialResourcesSchema.optional(),
  /** Loot slots that payout takes up, so a player can size the crew before they send it. */
  payoutSlots: z.number().int().nonnegative(),
  /** §I1: allegiance XP a clean run pays. On the card, because it is half of what a job is worth. */
  xp: z.number().int().positive(),
  /** And what a run that came home empty still pays: `FAILED_MISSION_XP_SHARE` of it. */
  failedXp: z.number().int().nonnegative(),
  /*
   * No page prize here (maintainer, 2026-09-28). Whether a run finds a page is only ever learnt
   * when it comes home, from the receipt and the returned-runs list; an offer that carried it, even
   * as a category, let a player shop the board for it. The launch still freezes one onto the row
   * (`Mission.pagePrize`) and the settle pays it.
   */
  /** What the job leans on in its leader: the gauge grades the chosen leader against these. */
  leanings: z.array(MissionLeaningSchema).min(1),
  /**
   * The opening band this crew is in, or null once they are out of it (`missions.ramp.ts`).
   *
   * Here because the send dialog has to apply it and had no way to know about it. The three
   * `*Minutes` figures above already carry it, but the dialog cannot use them: it re-runs the
   * launch's arithmetic from `rawTravelMinutes` and `rawDurationMinutes` so the column's pace and
   * the leader's Short Way can come off, and those two are the bare template. With the band
   * missing from the payload the dialog was quoting the template's own clock, which on a new
   * crew's first three runs is 110 minutes for a job that takes 2.
   *
   * `launchMission` applies the band **last**, after the pace and every road cut, and the dialog
   * does the same, so the two arrive at the same figure.
   */
  ramp: EarlyRampBandSchema.nullable().default(null),
  /**
   * The Bounty Wall (maintainer, 2026-10-07): a battle job dealt golden on a board where the
   * crew holds one, drawn with a gold outline and paying `goldenPercent` more. Rolled off the
   * deal's seed, so the same card is golden on every read of the same day.
   */
  golden: z.boolean().default(false),
  goldenPercent: z.number().int().nonnegative().default(0),
  /**
   * The Annexe Uplink (2026-10-19): a Miscellaneous job the Uplink found, marked "Found by Annexe
   * Uplink", paying `specialPercent` more resources and XP (the quote already carries both) and
   * sure of a blueprint page the crew does not hold.
   */
  special: z.boolean().optional(),
  specialPercent: z.number().int().nonnegative().optional(),
});
export type MissionOffer = z.infer<typeof MissionOfferSchema>;

/** Somebody who can lead a run: the Overseer, or an officer on the books. */
export const MissionLeaderSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  kind: z.enum(['overseer', 'officer']),
  /**
   * The sheet they lead on: the lifted one the crew screen draws, not the card (maintainer,
   * 2026-09-29). The send dialog prices the odds off it and the launch freezes the same figure.
   */
  attributes: AttributesSchema,
  /**
   * What is holding them, or null when nothing is (maintainer, 2026-09-10).
   *
   * One reason for the whole screen: a held leader cannot be sent anywhere until they are free,
   * and every door refuses them in the same words (`LEADER_HOLD_MESSAGES`). The Overseer is only
   * ever held by `run`; the rest are things that can only happen to an officer. `bench` has no
   * clock: it lifts the moment the player gives them a chair.
   */
  /**
   * §D5: what this leader takes off the road, as a percentage, or 0.
   *
   * On the leader rather than on the offer because it is a fact about the person: the same job
   * walked by two different officers is two different clocks, and the dialog redraws the figure
   * when the picker changes. `launchMission` adds it to the ground's cut and spends the sum once;
   * see `rawTravelMinutes` on the offer for why the dialog has to be able to do the same.
   */
  arrivalPercent: z.number().default(0),
  held: LeaderHoldSchema.nullable(),
  /**
   * When they are free again, where a clock is known: the run's return or the end of the injury. Null on a fight, which has no clock until it settles, and null when
   * nothing holds them.
   */
  heldUntil: IsoDateTimeSchema.nullable(),
});
export type MissionLeader = z.infer<typeof MissionLeaderSchema>;

/**
 * Who should lead a fight, asked of the engine (maintainer, 2026-09-28).
 *
 * A plain job's odds are on the card; a fight's leader is settled by fighting it, and the fight
 * depends on the force the player is still filling in, so the send window asks as it changes.
 * The grade is the offer's own, sent back rather than re-derived: the quote is advice, and the
 * launch re-reads the board for the grade it actually goes out at.
 */
export const FightLeaderQuoteRequestSchema = z.object({
  templateId: IdSchema,
  grade: OfficerMarkSchema,
  force: ArmySchema,
  vehicles: FleetSchema.optional(),
});
export type FightLeaderQuoteRequest = z.infer<typeof FightLeaderQuoteRequestSchema>;

export const FightLeaderRatingSchema = z.object({
  id: IdSchema,
  /** Practice fights won, out of `fights`. */
  wins: z.number().int().nonnegative(),
  fights: z.number().int().positive(),
  /** Share of the force that walked home, averaged over the practice fights. */
  kept: z.number().min(0).max(1),
  /** What the bench is ordered on: wins plus half the survivors, per fight. */
  score: z.number().nonnegative(),
});
export type FightLeaderRating = z.infer<typeof FightLeaderRatingSchema>;

/** Every leader on the bench, best first. A held leader is rated like a free one. */
export const FightLeaderQuoteResponseSchema = z.object({
  leaders: z.array(FightLeaderRatingSchema),
});
export type FightLeaderQuoteResponse = z.infer<typeof FightLeaderQuoteResponseSchema>;

/** One board: a district, or the miscellaneous work that belongs to nobody's ground. */
export const MissionAreaSchema = z.object({
  id: MissionAreaIdSchema,
  name: z.string().min(1),
  /** One line about the ground, so the board says where the crew is going. */
  blurb: z.string().min(1),
  /** 1..10 for a district; the miscellaneous board is always 1. */
  difficulty: z.number().int().positive(),
  /** Percentage points the ground adds to every payout here. */
  payPercent: z.number().nonnegative(),
  /** The three on offer. Empty while a crew of this crew's is already working the area. */
  offers: z.array(MissionOfferSchema),
  /** The one that is running here, if any: the reason `offers` is empty. */
  activeMissionId: IdSchema.nullable(),
});
export type MissionArea = z.infer<typeof MissionAreaSchema>;

/**
 * What a crew takes off every road it walks to a job, which the card does not carry.
 *
 * `launchMission` spends all three on the run's own clock and none on the priced one: the crew's
 * `travelSpeedPercent` beside the ground's cut, and `unitSpeedPercent` on the pace of every walker.
 * The flat-minutes channel went on 2026-10-07, when the three things that paid it became
 * percentages on the travel channel. The send dialog
 * re-runs the launch's arithmetic to quote the run a column will actually walk, and without these
 * it quoted a longer round trip than the launch charged for any crew with Stamina, Navigation or
 * a Skate Ground.
 */
export const MissionRoadSchema = z.object({
  travelSpeedPercent: z.number(),
  unitSpeedPercent: z.number(),
  /**
   * The Cartographer's cut off the road's base, before everything else (`roadMinutes`,
   * 2026-10-04). Optional out of the parser; read it as `?? 0`.
   */
  baseCutPercent: z.number().optional(),
  /**
   * The crew's extra seats on every machine (`vehicleSeats`, the Hump, 2026-10-09), which the
   * launch spends on the column's pace. Optional out of the parser; read it as `?? 0`.
   */
  vehicleCapacityPercent: z.number().optional(),
  /** The crew's extra pace on every machine (`machineSpeed`, the Coaling Stage). `?? 0`. */
  vehicleSpeedPercent: z.number().optional(),
});
export type MissionRoad = z.infer<typeof MissionRoadSchema>;

/** What a launch is refused with in a raid's last hour, and what the board says before it. */
export const HOME_LOCKED_TEXT =
  'A raid lands on your district within the hour. Nobody leaves home now';

export const MissionsResponseSchema = z.object({
  missions: z.array(MissionSchema),
  /** Anything that came home on this read, so the UI can show what was banked. */
  justResolved: z.array(MissionSchema),
  resources: ResourcesSchema,
  activeLimit: z.number().int().positive(),
  /**
   * The percentage points every job's XP is paid with: the district's (`factionXpBonus`) and the
   * crew's (`xpGainPercent`). The card's `xp` is the job's own figure and the award adds this, so a
   * board that printed `xp` alone quoted 200 for a run that banked 214.
   */
  xpBonusPercent: z.number().default(0),
  /**
   * Whether a raid lands on the crew's district within the hour, which refuses every launch (bug
   * pass, 2026-10-02): the board offered Send and the player built a party to be refused at the
   * last press. Absent on a payload from before it, read as open.
   */
  homeLocked: z.boolean().optional(),
  /**
   * Every board this crew may read, `misc` first and then the districts in map order.
   *
   * A district's board is open while the crew holds at least one location in it, whole or not
   * (maintainer, 2026-09-29: `areaIsOpen`). `misc` is always open.
   */
  areas: z.array(MissionAreaSchema),
  /** What is at home to send, after everything already out has been taken off it. */
  army: ArmySchema,
  serverNow: IsoDateTimeSchema,
  /** Set when the crews *this read* banked levelled the player up (§I1). */
  levelUp: LevelUpSchema.optional(),
  /** Everybody who could lead a run, the Overseer first (maintainer, 2026-09-10). */
  leaders: z.array(MissionLeaderSchema),
  /** The crew's level: which grades it is dealt, and the level-up line on the board. */
  level: z.number().int().positive(),
  /**
   * Which city's board this is, and every city this crew may work in (2026-09-24).
   *
   * The same pair the Bar, the market and the back room carry, and for the same reason: the board
   * is per city now, and a screen that cannot say which one it drew cannot offer to draw the other.
   * Defaulted so a response written before the second city opened still parses.
   */
  cityId: z.string().min(1).default(DEFAULT_CITY_ID),
  cities: z.array(z.string().min(1)).default([DEFAULT_CITY_ID]),
  /** The crew's own cuts off the road to a job, for the send dialog's clock. Absent reads as none. */
  road: MissionRoadSchema.optional(),
});
export type MissionsResponse = z.infer<typeof MissionsResponseSchema>;

export const LaunchMissionRequestSchema = z.object({
  templateId: IdSchema,
  /** Which board it was taken off. The area is locked until this crew is home. */
  areaId: MissionAreaIdSchema,
  /**
   * The card as the player read it: the board's key and the grade it was dealt at, off the offer
   * (maintainer, 2026-09-29). The server launches exactly this card if it is on the current board
   * or the one just before it, and refuses anything else.
   */
  boardKey: z.string().min(1),
  grade: OfficerMarkSchema,
  /** §A5: the units going. A battle job needs at least one of them able to fight. */
  force: ArmySchema,
  /**
   * Who leads the run: the Overseer's id or an officer's (maintainer, 2026-09-10). Every run has
   * one (maintainer, 2026-09-28); the Overseer is there from the first day.
   */
  leaderId: IdSchema,
  /**
   * §C3: the machines carrying them, out of the Garage for the run.
   *
   * Optional and defaulted, so a client that has never heard of the Garage still launches a run on
   * foot. Empty is the walk, which is what every mission was before this.
   */
  vehicles: FleetSchema.default({}),
});
export type LaunchMissionRequest = z.infer<typeof LaunchMissionRequestSchema>;
/**
 * The same request as a *caller* writes it, with the defaulted fields optional.
 *
 * `z.infer` is the shape after parsing, where `vehicles` has already been filled in with `{}`.
 * That is the right type for the route, which reads a parsed body, and the wrong one for the
 * client, which writes an unparsed one: it made every call site that does not send vehicles a type
 * error, including the ones that predate the Garage. The wire has always accepted a unit without
 * it, and this is the type that says so.
 */
export type LaunchMissionInput = z.input<typeof LaunchMissionRequestSchema>;

export const LaunchMissionResponseSchema = z.object({
  mission: MissionSchema,
  serverNow: IsoDateTimeSchema,
  /**
   * A launch settles the board first, so a crew can land on this very call, and the next
   * `GET /missions` re-resolves nothing. Without this field that level-up is lost, not deferred.
   */
  levelUp: LevelUpSchema.optional(),
});
export type LaunchMissionResponse = z.infer<typeof LaunchMissionResponseSchema>;

// --- the Bar (GDD §H) ---

/**
 * One character on the Bar's roster.
 *
 * Everything here is either rolled onto the visible sheet or a judgement made *from* it. There is
 * deliberately no role, no affinity and no fit score: the roster is where role data would first
 * reach a player, and §B8a/INTERFACES R4 say it must not. A recruit has no role until the player
 * hires them into one (§C2), which is why `role` is on the hire request rather than on this DTO.
 */
export const BarRecruitSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  attributes: AttributesSchema,
  /** §B7: nought to three perks, the bonuses this person would bring to the whole crew. */
  perks: PerksSchema,
  /** §H3: what the crew has to be before they will consider signing. */
  requirement: JoinRequirementSchema,
  /** §H3 judged against *this* crew, so the client never re-derives the gate. */
  assessment: z.object({
    meetsNotoriety: z.boolean(),
    /** The wallet and the badge, which the standout seats ask about (maintainer, 2026-09-11). */
    meetsInfamy: z.boolean(),
    meetsFaction: z.boolean(),
    interested: z.boolean(),
    blockers: z.array(z.enum(JOIN_BLOCKERS)),
  }),
  /** §H7: the weekly fee in caps they open at. Absent until they are interested. */
  askingWage: z.number().int().positive().nullable(),
  /** Already on this crew's books: the roster is global, the hiring is not (§H2). */
  hired: z.boolean(),
  /**
   * The face they would sign with: free in the whole city today, and the one `signRecruit` keeps
   * (maintainer request, 2026-09-11). Sent rather than hashed on the client so the card and the
   * contract agree.
   */
  portraitId: z.string(),
});
export type BarRecruit = z.infer<typeof BarRecruitSchema>;

/**
 * A held officer as the Bar shows them: their sheet, and what they cost.
 *
 * The §H5 standing and the §H6 level used to be here too: a band, a threat to leave, and the
 * attribute points their mood was currently worth. All of it is gone with those mechanics. An
 * officer's sheet is now the sheet they were hired with, so there is no "effective" version of it
 * to send and nothing about them changes between reads except the wage the book is charged.
 */
export const BarOfficerSchema = z.object({
  commander: CommanderSchema,
  /** §H7: the agreed weekly fee, read back out of the payroll book. */
  weeklyWage: z.number().nonnegative(),
  /** What releasing them costs in caps, right now: `DISMISSAL_WEEKS` of the fee above. */
  dismissalFee: z.number().int().nonnegative(),
});
export type BarOfficer = z.infer<typeof BarOfficerSchema>;

/**
 * The Bar screen in one call (GDD §H).
 *
 * `day` is the game date the roster was generated from and `serverNow` is the clock it came from:
 * §H2a makes the roster a pure function of the date, so a client with a skewed clock must still
 * be told which day it is looking at rather than working it out locally. Every countdown on the
 * screen runs against `serverNow`, never the browser's clock.
 */
export const BarResponseSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  serverNow: IsoDateTimeSchema,
  recruits: z.array(BarRecruitSchema),
  officers: z.array(BarOfficerSchema),
  /**
   * §H8: officer slots, one with the Bar and another every two levels, plus research, never past
   * the chairs. `slotsUsed` can exceed it on an old save, which keeps everyone and hires nobody.
   */
  slotsUsed: z.number().int().nonnegative(),
  slotsTotal: z.number().int().nonnegative(),
  /**
   * Beds left in the district (`districtUnitSlots().spare`). An officer takes one, so at zero the
   * Bar refuses a bid with `NO_FREE_BED_TEXT` and the screen greys the control before it is pressed.
   * Optional so an older payload still parses; a screen without it leaves the refusal to the server.
   */
  bedsFree: z.number().int().nonnegative().optional(),
  /**
   * Two of the facts §H3 judges against (the faction's lifetime infamy is the third, judged on the
   * server), so the client can explain a refusal.
   */
  infamy: z.number(),
  notoriety: z.number().int().nonnegative(),
  /** The crew's level. Not a §H3 door since the maintainer took that one out on 2026-09-28. */
  level: z.number().int().positive(),
  caps: z.number(),
  /** §H7: the payroll book, so the Bar can refuse a fee that will not fit before it is offered. */
  payroll: PayrollLedgerSchema,
  /** Roles §C3 says are already filled, so the hire form cannot offer them. */
  filledRoles: z.array(OfficerRoleSchema),
  /**
   * §H7: one auction per recruit on the roster, in roster order.
   *
   * The whole table is public: every open bid, who made it, who is leading, and when it seals and
   * closes. Only the reader's own sealed value is on it, and only to the reader.
   */
  auctions: z.array(BarAuctionSchema),
  /** How many auctions the reader is in today, and how many they may be in at once. */
  auctionsUsed: z.number().int().nonnegative(),
  auctionsAllowed: z.number().int().positive(),
  /**
   * §H7a: the most this crew can put on any table, in caps a week.
   *
   * Not `payroll.available`. The book is charged the winning price after the crew's own negotiators
   * have talked it down (`committedWage`), so a crew with a good fixer can bid past what the raw
   * book shows and still hold the contract. The server refuses a bid above this and nothing else
   * about the book, so the screen can cap the field here and never draw a refusal it cannot
   * explain.
   */
  bidCeiling: z.number().int().nonnegative(),
  /**
   * The crew's negotiators, capped: what comes off a won table's price on the book
   * (`committedWage`). A table prints the bid beside what this crew would pay (maintainer,
   * 2026-09-29).
   */
  wageDiscountPercent: z.number().nonnegative().default(0),
  /** How yesterday's tables the reader sat at ended. Empty for a crew that bid on nobody. */
  results: z.array(BarAuctionResultSchema).default([]),
  /** Set when this read's settlement crossed a level (§I1). */
  levelUp: LevelUpSchema.optional(),
  /**
   * Which city's room this is, and which rooms the crew may walk into (maintainer, 2026-09-17).
   *
   * A bar belongs to a city, and a crew holding ground in a city may drink in it: see
   * `city/access.ts` for the rule and why holding one location is the whole of the price. `cities`
   * is the picker's contents, the crew's own first, and it is sent rather than worked out on the
   * client because the client cannot see who holds what.
   */
  cityId: z.string().min(1).default(DEFAULT_CITY_ID),
  cities: z.array(z.string().min(1)).default([]),
});
export type BarResponse = z.infer<typeof BarResponseSchema>;

/** §H7: let an officer go. Frees their slice of the book and charges `DISMISSAL_WEEKS` (ten) of it in caps. */
export const ReleaseOfficerRequestSchema = z.object({ officerId: IdSchema });
export type ReleaseOfficerRequest = z.infer<typeof ReleaseOfficerRequestSchema>;

export const ReleaseOfficerResponseSchema = z.object({
  officerId: IdSchema,
  /** Caps taken on the spot: `DISMISSAL_WEEKS` of what they were on. */
  fee: z.number().int().nonnegative(),
  resources: ResourcesSchema,
  payroll: PayrollLedgerSchema,
});
export type ReleaseOfficerResponse = z.infer<typeof ReleaseOfficerResponseSchema>;

/**
 * §H7: buy one more expansion of standing payroll.
 *
 * No amount on the request. An expansion is a fixed size at a price the server quotes, so a client
 * that could name its own number would be naming its own price.
 *
 * `fromSteps` is the step count the screen showed when the button was pressed. A step is bought
 * blind otherwise: two presses landing a second apart (a double click, two tabs) each buy "the
 * next one", and both are irreversible. Naming the rung the player thought they were buying lets
 * the server refuse the second press instead of selling it a rung it never saw. Optional, so an
 * older client still buys, at the old risk.
 */
export const IncreasePayrollRequestSchema = z.object({
  fromSteps: z.number().int().nonnegative().max(10_000).optional(),
});
export type IncreasePayrollRequest = z.infer<typeof IncreasePayrollRequestSchema>;

/** Buying the next rank of the notoriety ladder. `fromNotoriety`: see `IncreasePayrollRequest`. */
export const UpgradeNotorietyRequestSchema = z.object({
  fromNotoriety: z.number().int().nonnegative().max(10_000).optional(),
});
export type UpgradeNotorietyRequest = z.infer<typeof UpgradeNotorietyRequestSchema>;

export const IncreasePayrollResponseSchema = z.object({
  /** Scrap it cost (`PAYROLL_STEP_RESOURCE`). */
  spent: z.number().int().positive(),
  resources: ResourcesSchema,
  payroll: PayrollLedgerSchema,
});
export type IncreasePayrollResponse = z.infer<typeof IncreasePayrollResponseSchema>;

// --- research (GDD §C) ---

/**
 * One rung of one of §C's thirteen role tracks, as the screen shows it.
 *
 * `cost` is what this crew would actually pay: the catalogue price with the track officer's own cut
 * already taken off (§C1d, §C3b), so the number on the card is the number that leaves the
 * stockpile. The two marks are the thresholds (§C2a, §C2e); `blocker` is the first of them this
 * crew fails, in words.
 */
export const LabTechSchema = z.object({
  id: z.string(),
  track: OfficerRoleSchema,
  /** 1 to 10, bottom rung first. */
  step: z.number().int().positive(),
  name: z.string(),
  description: z.string(),
  cost: PartialResourcesSchema,
  /** The clock this crew would get, after the Lab, the crew and the Researcher. */
  minutes: z.number().int().positive(),
  /** What it lands on, and how much, in the player's words. */
  effect: z.string(),
  requiresMark: OfficerMarkSchema,
  requiresHeadMark: OfficerMarkSchema.nullable(),
  known: z.boolean(),
  blocker: z.string().nullable(),
});
export type LabTech = z.infer<typeof LabTechSchema>;

/**
 * One track, and who is standing on it.
 *
 * An array on the response rather than a record keyed by role: role-keyed structured data is a fit
 * hint by shape (§B8a) and the leak guard refuses it wholesale. Nothing here is the score itself.
 * `passive` is derived from it, which is the point of §C3b: a bonus that reads the points has to be
 * visible or the player cannot tell training worked.
 */
export const ResearchTrackStatusSchema = z.object({
  role: OfficerRoleSchema,
  /** The officer in that chair, or null when it is empty. */
  officerName: z.string().nullable(),
  mark: OfficerMarkSchema.nullable(),
  /**
   * What that officer's chair does for the crew and by how much (`describeChairPassive`), or null
   * with the chair empty. It said what they took off every price on their track until no officer
   * cut a programme's price any more (maintainer, 2026-10-04).
   */
  passive: z.string().nullable(),
  /** How many of the ten are finished. */
  done: z.number().int().nonnegative(),
});
export type ResearchTrackStatus = z.infer<typeof ResearchTrackStatusSchema>;

/** §C1c/§C3a: the one officer every track needs, and what their sheet is worth to the clock. */
export const ResearchHeadSchema = z.object({
  name: z.string(),
  mark: OfficerMarkSchema,
  timeCutPercent: z.number(),
  /**
   * What the Researcher adds to the clock cut once it is joined with the Lab's cards and the crew's
   * points and curved (P7-C, 2026-10-02): the share off a clock with them, less the share without.
   */
  addsPercent: z.number(),
  /**
   * Whether the chair has settled (`chairSettlesAt`): until it has, both cuts above are nothing and
   * the page says so, rather than promising that research is 0.0% faster.
   */
  settled: z.boolean(),
});
export type ResearchHead = z.infer<typeof ResearchHeadSchema>;

export const StartTechRequestSchema = z.object({ techId: z.string().min(1) });
export type StartTechRequest = z.infer<typeof StartTechRequestSchema>;

/**
 * The research screen in one call.
 *
 * Note what is *not* here: no fit score, no weight, no ordering, nothing keyed by role id. The
 * marks are the coarse hint §B8a allows and nothing behind them reaches the wire.
 */
export const ResearchResponseSchema = z.object({
  serverNow: IsoDateTimeSchema,
  active: ActiveResearchSchema.nullable(),
  /** When `active` lands. Null when nothing is running. */
  completesAt: IsoDateTimeSchema.nullable(),
  /** §C: every rung of every track, with what is finished, what is reachable and why not. */
  technologies: z.array(LabTechSchema).default([]),
  /** §C1b: the thirteen tracks in `OFFICER_ROLES` order, with who is standing on each. */
  tracks: z.array(ResearchTrackStatusSchema).default([]),
  /** §C1c: null when nobody holds the post, which shuts every track at once. */
  head: ResearchHeadSchema.nullable().default(null),
  caps: z.number(),
  /** Set when this read's settlement crossed a level (§I1). */
  levelUp: LevelUpSchema.optional(),
});
export type ResearchResponse = z.infer<typeof ResearchResponseSchema>;

// --- the crew (GDD §G) ---

/** One officer on the §G screen: who stands under them, and what §G7 pays for it. */
export const CrewOfficerSchema = z.object({
  officerId: IdSchema,
  name: z.string(),
  /** The stored face (`Commander.portraitId`); null only for an officer not yet backfilled. */
  portraitId: z.string().nullable(),
  /** `null` for somebody on the bench: signed and unassigned. */
  role: OfficerRoleSchema.nullable(),
  /**
   * Who this person actually is (§B6, §B7, §H6).
   *
   * The crew screen used to be a list of names with a pip counter beside each, which is a
   * spreadsheet of a roster rather than a roster: the whole reason a player agonised over hiring
   * somebody at the Bar is on their sheet, and the screen where that person lives never showed it.
   * Carried on the same payload rather than fetched per officer. It is one small object and the
   * alternative is thirteen round trips to open thirteen cards.
   */
  attributes: AttributesSchema,
  /**
   * The same sheet as the crew actually fields it, teaching perks and held ground folded in.
   *
   * Both halves are on the wire because the card shows both: the bar runs to `lifted` and is cut
   * by a line at `attributes`, so a player can see at a glance how much of a figure is the person
   * they hired. Sent rather than derived, because the lift depends on who else is on the books,
   * what the crew holds and what the Lab has finished, and a client that could compute it would
   * need all three.
   */
  lifted: AttributesSchema,
  /**
   * Where every point of the difference came from, one line per source per attribute.
   *
   * Named, because "+2" with no author is the same mystery as no breakdown at all: the hover on a
   * bar reads "20 base, +2 from Sergeant Vantner". Empty for a crew of one with nothing held,
   * which is most of the early game.
   */
  lift: z.array(
    z.object({
      attribute: AttributeNameSchema,
      from: z.string(),
      amount: z.number().int().positive(),
    }),
  ),
  /** §B7: the nought-to-three bonuses they bring, which is what the card leads with. */
  perks: PerksSchema,
  /**
   * How well they fit the chair they are in, as a mark (maintainer brief, 2026-09-03).
   *
   * `null` on the bench, because a mark is about a *fit* and somebody with no chair has nothing to
   * fit: the same person reads differently in two different roles, which is the whole point of
   * showing it. Computed by the server, because the weights behind the score are
   * server-side only (B8/B8a) and a client that could compute this could reconstruct the table.
   */
  mark: OfficerMarkSchema.nullable(),
  /**
   * What their chair gives the crew and by how much (`describeChairPassive`, maintainer
   * 2026-10-04), or null on the bench. Optional out of the parser; read it as `?? null`.
   */
  passive: z.string().nullable().optional(),
  /**
   * When their chair starts giving its passive, or null when it already does (`chairSettlesAt`,
   * maintainer 2026-10-05). Optional out of the parser; read it as `?? null`.
   */
  chairFrom: IsoDateTimeSchema.nullable().optional(),
  /**
   * §H7: the weekly fee agreed when they signed, in caps.
   *
   * On the crew payload rather than only on the Bar's, because "what am I paying this person" is a
   * question about somebody already on the books, and the screen that lists the books is where it
   * gets asked.
   */
  weeklyWage: z.number().int().nonnegative(),
  /** §D4: when they are back on their feet, or null while they are fit. */
  injuredUntil: IsoDateTimeSchema.nullable().default(null),
});
export type CrewOfficer = z.infer<typeof CrewOfficerSchema>;

/**
 * The crew in one call (GDD §G): who is in which chair, and everything about them.
 *
 * It used to be the assignee layer, and most of it was pool arithmetic: a level-granted unit count,
 * how much of it was placed, what one more unit under an officer would pay. All of that is gone.
 * What is left is the part a player was ever actually looking at, which is the people.
 */
export const CrewResponseSchema = z.object({
  /** `Base.level` (INTERFACES R1): echoed so the page can explain where the cap came from. */
  level: z.number().int().min(1),
  /**
   * §A1: the Quarters' ceiling and what is standing under it, officers included.
   *
   * Reported rather than derived client-side because the same two numbers gate hiring at the Bar,
   * and a screen that computed its own would be the second place the rule lives.
   */
  housing: z.object({
    used: z.number().int().nonnegative(),
    capacity: z.number().int().nonnegative(),
  }),
  /** §H7: the payroll book, which the Crew screen shows and widens (maintainer, 2026-09-30). */
  payroll: PayrollLedgerSchema,
  /**
   * The Overseer, drawn first on the crew screen (maintainer, 2026-10-04): in no chair, never on
   * the bench and never let go, graded on their own seat (`ROLE_IMPORTANCE.overseer`). Null before
   * one is chosen. Optional out of the parser; read it as `?? null`.
   */
  overseer: z
    .object({
      name: z.string(),
      portraitId: z.string(),
      attributes: AttributesSchema,
      /** Their sheet as the crew fields it: their own, lifted by the Right Hand alone. */
      lifted: AttributesSchema,
      lift: z.array(
        z.object({
          attribute: AttributeNameSchema,
          from: z.string(),
          amount: z.number().int().positive(),
        }),
      ),
      perks: PerksSchema,
      mark: OfficerMarkSchema,
      /** The one passive their grade pays (`describeOverseerPassive`). */
      passive: z.string(),
    })
    .nullable()
    .optional(),
  officers: z.array(CrewOfficerSchema),
});
export type CrewResponse = z.infer<typeof CrewResponseSchema>;
export type CrewOverseer = NonNullable<CrewResponse['overseer']>;

/** The one write answers with the refreshed screen, so the client never re-derives state. */
export const CrewMutationResponseSchema = z.object({
  crew: CrewResponseSchema,
});
export type CrewMutationResponse = z.infer<typeof CrewMutationResponseSchema>;

// --- training (§F2) ---

/**
 * One person the Training tab can put through an hour.
 *
 * The Overseer and the officers are the same shape here on purpose: the tab treats them
 * identically, and a screen that branched on which kind of person it was drawing would have two
 * of every control. `role` is already written for a player: "Overseer", or the officer's title,
 * so nothing on the client maps an enum to a word a second time.
 */
export const TrainingSubjectSchema = z.object({
  /** `OVERSEER_SUBJECT`, or the officer's id. */
  id: z.string().min(1),
  name: z.string().min(1),
  /** What their chair is called, for the screen. */
  role: z.string().min(1),
  /**
   * ...and which chair it *is*, for anything that has to look it up.
   *
   * `null` for the Overseer, who is in no seat. Separate from `role` above because that one is a
   * display label and this one is a key: the training sheet edges every skill by how much the
   * chair cares (`ROLE_IMPORTANCE`), and a label cannot be looked up in a table.
   */
  officerRole: OfficerRoleSchema.nullable(),
  /** Everybody has a portrait: the Overseer's preset, or one off the officer pool. */
  portraitId: z.string().nullable(),
  /**
   * The mark the rest of the game stamps on them for their chair (`CrewOfficer.mark`), drawn on
   * their portrait. Null on the bench and, until the Overseer has a grade of their own, for the
   * Overseer. Optional so a fixture written before it still reads.
   */
  mark: OfficerMarkSchema.nullable().optional(),
  attributes: AttributesSchema,
  perks: PerksSchema,
  /** What they are doing right now, if anything. */
  session: TrainingSessionSchema.nullable(),
  /** What they did last, which is the one thing they may not do next. */
  lastAttribute: AttributeNameSchema.nullable(),
  /** §D4: when they are back on their feet, or null while they are fit. Always null for the Overseer. */
  injuredUntil: IsoDateTimeSchema.nullable().default(null),
  /**
   * What keeps them off the floor right now, or null: a run, a fight or an injury
   * (`drillHoldBlocker`). The bench is never a hold here: somebody benched still drills.
   */
  held: LeaderHoldSchema.nullable().default(null),
  /**
   * How long an hour on the floor takes this person, in seconds (maintainer, 2026-10-01).
   *
   * `drillSeconds` of their lifted sheet: their Speed, Resolve and Organization take up to half
   * of `sessionSeconds` off. Optional out of the parser so a fixture without it still reads; a
   * screen falls back to the response's `sessionSeconds`.
   */
  sessionSeconds: z.number().int().positive().optional(),
});
export type TrainingSubject = z.infer<typeof TrainingSubjectSchema>;

export const TrainingResponseSchema = z.object({
  serverNow: IsoDateTimeSchema,
  /** Sessions still available today, and the daily allowance they come out of. */
  sessionsLeft: z.number().int().nonnegative(),
  perDay: z.number().int().positive(),
  /** Drills the floor's queue holds, the running one included: `TRAINING_QUEUE_SLOTS` plus the Professor's rung. */
  queueSlots: z.number().int().positive(),
  /** The hour before anybody's sheet shortens it (`TRAINING_SECONDS`). Each subject has its own. */
  sessionSeconds: z.number().int().positive(),
  subjects: z.array(TrainingSubjectSchema),
});
export type TrainingResponse = z.infer<typeof TrainingResponseSchema>;

export const StartTrainingRequestSchema = z.object({
  subjectId: z.string().min(1),
  attribute: AttributeNameSchema,
});
export type StartTrainingRequest = z.infer<typeof StartTrainingRequestSchema>;

/**
 * What the crew's perks, chairs and Lab are currently worth, channel by channel.
 *
 * Sent as the whole {@link CrewEffects} struct rather than a hand-picked few, so the profile can
 * show every lever a player has moved. It is derived from the player's own sheets and leaks
 * nothing about role requirements (§B8a): the hidden table is a different thing entirely.
 */
export const CrewStandingResponseSchema = z.object({
  overseer: OverseerSchema,
  /**
   * What each working chair gives the crew, in `OFFICER_ROLES` order (maintainer, 2026-10-04).
   *
   * It was the crew's best-of sheet, the highest rating anybody in the room had in each skill,
   * until a chair's work became its one passive and nothing else. An array, not a record keyed by
   * role: role-keyed structured data is refused by the leak guard (§B8a). Everything here is read
   * off the public tags.
   */
  chairs: z.array(
    z.object({
      role: OfficerRoleSchema,
      officerName: z.string(),
      mark: OfficerMarkSchema,
      passive: z.string(),
      /** When the chair starts giving, or null when it already does (`chairSettlesAt`). */
      chairFrom: IsoDateTimeSchema.nullable().optional(),
    }),
  ),
  /** The Overseer's own grade and the one passive it pays (`overseerLift`). */
  overseerGrade: z.object({ mark: OfficerMarkSchema, passive: z.string() }),
  /**
   * The payroll book as the Bar charges it (`ledgerFor`), the Fixer's share included. The client
   * cannot rebuild it: the Fixer's points are not on the wire (bug pass, 2026-10-04). Optional out
   * of the parser; a screen without it falls back to the book before the Fixer.
   */
  payroll: PayrollLedgerSchema.optional(),
  effects: z.record(z.string(), z.number()),
  /**
   * The marks this crew's research and holdings have granted, per unit id (`unit_mark`).
   *
   * Not a number, so it cannot ride on `effects`, and the screens need it: a granted `picker` is
   * worth a flat load per unit on every haul, and a board that read the printed sheet quoted a
   * smaller bag than the settle paid for a crew that had finished Haul Rigging.
   */
  /**
   * What "Holding your ground" is actually worth in a fight at home (maintainer, 2026-10-13):
   * the standing fold's defence sum with the Gate's percentage on it, through the held-ground
   * taper (`heldDefense`). The raw channel on `effects` is what the card used to print, and a crew
   * at 60 raw with a level 20 Gate is spent as 80 of 110.
   */
  heldDefensePercent: z.number().default(0),
  /**
   * Every medic point a won fight is recovered on (maintainer, 2026-10-15): the crew's own, its
   * held ground's and the Infirmary's, added (`medicPointsOf`). The raw channel on `effects` is
   * the people alone, which is what the medic card used to print.
   */
  medicPoints: z.number().default(0),
  /** ...and the share of the dead they walk home, through the recovery curve. */
  medicSharePercent: z.number().default(0),
  marks: z.record(z.string(), z.array(z.string()).readonly()).default({}),
  /**
   * What a haul is **actually** multiplied by, which `effects` above cannot say.
   *
   * `effects` is the people-only fold (`crewEffectsFor`), and that is correct for what it is for:
   * `CrewEffectsPage` calls itself "a ledger of what thirteen people between them are worth", and
   * folding the ground into it would credit the officers with the district's work.
   *
   * `lootCapacityPercent` is the one channel on that struct where the difference is not cosmetic.
   * A held Pawn Shop pays it through `territoryEffectsFor`, and Salvage Drones, the Sally Port and
   * Haulage Rigs pay it through `raidLootBonus`; both live in `standingEffectsFor` and neither is
   * in the people fold. The settle reads the standing fold (`missions/resolve.ts`), so a board
   * quoting off `effects` promised a smaller bag than the job brought home. That is the same
   * failure the note on `marks` above records, one channel along.
   *
   * Beside the struct rather than folded into it, for the reason `marks` is: the two numbers mean
   * different things and one screen needs each.
   */
  haulPercent: z.number().default(0),
  /**
   * The Straw Sack's bags (`carrierLootFlat`, Arca 2026-10-07): loot slots on every carrier,
   * flat, off the same standing fold and spent by the same two settles as `haulPercent`.
   */
  carrierFlat: z.number().default(0),
  /**
   * More loot by tier (`lootPercentByTier`, the Steelbelt held whole pays the Carriers 25%,
   * 2026-10-17), spent by the same settles and quoted by the same screens as `carrierFlat`.
   */
  lootPercentByTier: z.record(z.string(), z.number()).optional(),
  /**
   * Cap Counter's cut of a job's caps (`withMissionCaps`), off the same standing fold and for the
   * same reason: the return pays it, and a crew that is out is quoted what it will bring home.
   */
  missionCapsPercent: z.number().default(0),
  /**
   * The payroll book's bonus, people and ground together (the Printworks held whole), for the
   * Quarters' line and the ledger drawn before the served one lands. `effects` is people-only,
   * so a reader of it never saw the ground's share (2026-10-13). Optional out of the parser like
   * `homeCostReduction`, read as `?? 0`.
   */
  payrollPercent: z.number().optional(),
  /** The crew's own spy points, for the Master of Whispers' seat. See `SpyPointsSchema`. */
  spyPoints: SpyPointsSchema.optional(),
});
export type CrewStandingResponse = z.infer<typeof CrewStandingResponseSchema>;

// --- the market, the inventory and the workshop ---

/**
 * One line on the Runner's barrow, as a player sees it.
 *
 * The line is a lot now (`market/auction.ts`): what is on the wire beside it is the auction as
 * this reader sees it, or null on a line with nothing left to sell this visit.
 */
export const VendorOfferSchema = z.object({
  line: VendorLineSchema,
  auction: VendorAuctionSchema.nullable(),
  /** The Tideline Market's buy-now on this lot, for a crew holding one; null otherwise. */
  buyNow: RunnerBuyNowSchema.nullable().optional(),
});
export type VendorOffer = z.infer<typeof VendorOfferSchema>;

export const MarketResponseSchema = z.object({
  serverNow: IsoDateTimeSchema,
  /**
   * Which city's market this is, and which markets the crew may walk into (maintainer, 2026-09-17).
   *
   * The same pair the Bar's response carries, for the same rule: a market belongs to a city and a
   * crew holding ground in one may trade there. See `city/access.ts`. Sent rather than worked out on
   * the client, which cannot see who holds what.
   */
  cityId: z.string().min(1).default(DEFAULT_CITY_ID),
  cities: z.array(z.string().min(1)).default([]),
  caps: z.number().nonnegative(),
  /**
   * The most this crew can bid on a lot: the caps it holds, stretched by its market ground, which
   * comes off what the winner pays (`largestBidWithin`). Optional so an older payload still parses;
   * a screen without it caps the field at `caps`.
   */
  bidCeiling: z.number().int().nonnegative().optional(),
  resources: ResourcesSchema,
  inventory: InventorySchema,
  /** §Market: the Runner's hours today, whether he is in, and when he next is. */
  vendor: z.object({
    open: z.boolean(),
    sessions: z.array(VendorSessionSchema),
    /** Which of today's sessions is running, or null while he is away. */
    session: z.number().int().nonnegative().nullable(),
    closesAt: IsoDateTimeSchema.nullable(),
    opensAt: IsoDateTimeSchema,
    stock: z.array(VendorOfferSchema),
    /** How the lots this crew bid on ended, from the last visit it bid at. */
    results: z.array(VendorAuctionResultSchema),
  }),
  /** This city's public board, plus any counter aimed at this crew pinned to it. */
  offers: z.array(MarketOfferSchema),
  /** This crew's own standing listings, in every city: the five-listing limit is the crew's. */
  mine: z.array(MarketOfferSchema),
  /** Goods the board is holding for this crew until it claims them, soonest to lapse first. */
  claims: z.array(MarketClaimSchema).default([]),
  /** Caps into materials, and how much of today's run is left. */
  supply: SupplyBoardSchema,
  /**
   * What the Broker gives back, at this crew's level and after its market discount. Quoted so the
   * client cannot guess wrong.
   */
  barterRate: z.number().positive(),
  /**
   * The crew's market discount as the **raw sum** of its sources (`market/discount.ts`): what comes
   * off a lot bid when it is placed, off the supply run's price and off the Broker's cut. Raw because
   * every shared price function puts it through the curve itself; a curved figure passed to one
   * would be discounted twice. A screen that prints the discount prints
   * `effectiveMarketDiscount` of this.
   */
  marketDiscountPercent: z.number().nonnegative().default(0),
  /*
   * §G4: whether the Lab will do the Reimagining trade for this crew, decided on the server.
   *
   * Both halves live somewhere the Blueprints screen cannot see: the seat is on the crew and the
   * research is on the base. Sending the booleans rather than the raw sheets keeps the panel from
   * having to load two more screens' worth of payload to draw one lock icon, and keeps the answer
   * to "is it open" in one place, since the route re-checks the same predicate before trading.
   */
  reimagining: z.object({
    hasResearcher: z.boolean(),
    hasReimaginingResearch: z.boolean(),
    /** See `ReimaginingContext.researcherBackInSeconds`. Optional for older payloads. */
    researcherBackInSeconds: z.number().int().nonnegative().nullable().optional(),
  }),
  /**
   * Whether a Trader fit to work sits in the chair (2026-09-29). Without one the offers board
   * refuses a post, a counter and an accept with `NO_TRADER_TEXT`, and the screen says so first.
   * Optional so an older payload still parses; a screen without it leaves the refusal to the server.
   */
  traderAtWork: z.boolean().optional(),
  /**
   * The working Trader's seat points, or null with the chair empty: what the shared rate functions
   * take to price the broker and the supply run as the till does (`traderRates`, 2026-10-04).
   * Optional out of the parser; read it as `?? null`.
   */
  traderPoints: z.number().nullable().optional(),
  /**
   * The ground's cut off the supply run alone (the Long Bond, 2026-10-09), which every shared
   * supply price function takes last. Optional out of the parser; read it as `?? 0`.
   */
  supplyCutPercent: z.number().optional(),
  /**
   * ...and the cut on one material's line alone, added to it for that line (the Fieldgate
   * Market's supplies, 2026-10-17). Optional out of the parser; read it as `?? {}`.
   */
  supplyCutByResource: FractionalResourcesSchema.optional(),
});
export type MarketResponse = z.infer<typeof MarketResponseSchema>;

/** The supply run: caps out, one material in, inside the day's ration. */
export const BuySupplyRequestSchema = z.object({
  // Same derived enum the maintainer's own lines are parsed with: see `market/supply.ts`.
  key: SupplyResourceSchema,
  units: z.number().int().positive().max(REQUEST_AMOUNT_MAX),
  acceptWaste: AcceptWasteSchema,
});
export type BuySupplyRequest = z.infer<typeof BuySupplyRequestSchema>;

// Buying off the barrow went with the maintainer's 2026-09-08 rework: every line is a lot, and the
// request for one is `PlaceVendorBidRequestSchema` in `market/auction.ts`.

/** The Broker: give one resource, caps included, and take half its worth in another. */
export const BarterRequestSchema = z.object({
  give: ResourceKeySchema,
  want: ResourceKeySchema,
  amount: z.number().int().positive().max(REQUEST_AMOUNT_MAX),
  acceptWaste: AcceptWasteSchema,
});
export type BarterRequest = z.infer<typeof BarterRequestSchema>;

export const PostOfferRequestSchema = z.object({
  give: TradeBundleSchema,
  want: TradeBundleSchema,
  /** Set to counter somebody else's listing rather than post a public one. */
  counterTo: IdSchema.optional(),
  /**
   * The city whose board this goes up on: the tab the player is looking at. The crew's own city
   * when absent. A counter ignores it and goes up on its listing's board.
   */
  cityId: z.string().min(1).optional(),
});
export type PostOfferRequest = z.infer<typeof PostOfferRequestSchema>;

export const OfferActionRequestSchema = z.object({
  offerId: IdSchema,
  acceptWaste: AcceptWasteSchema,
});
export type OfferActionRequest = z.infer<typeof OfferActionRequestSchema>;

/** Takes goods the board is holding (`MarketClaim`), warned first about what would not fit. */
export const ClaimMarketRequestSchema = z.object({
  claimId: IdSchema,
  acceptWaste: AcceptWasteSchema,
});
export type ClaimMarketRequest = z.infer<typeof ClaimMarketRequestSchema>;

/** Every market write answers with the refreshed board, so the client never re-derives it. */
export const MarketMutationResponseSchema = z.object({ market: MarketResponseSchema });

/**
 * §G2/§G3: the Reimagining trade.
 *
 * The request names the three pages and nothing else (maintainer, 2026-09-10): the machine has three
 * sockets and the player fills them, so the Lab no longer picks the most duplicated pages on their
 * behalf. Typed as a tuple rather than an array with a length rule, so "exactly three" is a parse
 * failure at the door rather than a refusal further in.
 *
 * What comes back is still not the player's choice. Letting the client name that would turn a
 * guaranteed trade into a shopping trip, and would let a refused request be retried until it
 * offered something better.
 */
export const ReimagineRequestSchema = z.object({
  pages: z.tuple([BlueprintPageIdSchema, BlueprintPageIdSchema, BlueprintPageIdSchema]),
});
export type ReimagineRequest = z.infer<typeof ReimagineRequestSchema>;

export const ReimagineResponseSchema = z.object({
  market: MarketResponseSchema,
  /** The page ids spent, so the report can name them. Three of them, possibly the same one thrice. */
  spent: z.array(z.string()),
  /** The page that came back, or null when the crew's collection is complete and it paid in XP. */
  gained: z.string().nullable(),
  /** The experience paid instead of a page. Zero whenever a page came out. */
  xp: z.number().int().nonnegative(),
});
export type ReimagineResponse = z.infer<typeof ReimagineResponseSchema>;
export type MarketMutationResponse = z.infer<typeof MarketMutationResponseSchema>;

/**
 * §D10: turn a complete set of pages into the blueprint itself.
 *
 * Answers with the refreshed market board, the same as every other write that moves the inventory.
 * The Blueprints page reads its pages off `MarketResponse.inventory`, so one payload puts the row
 * in its unlocked state, empties the pages it spent and updates the inventory behind it.
 */
export const UnlockBlueprintRequestSchema = z.object({ blueprintId: z.string().min(1) });
export type UnlockBlueprintRequest = z.infer<typeof UnlockBlueprintRequestSchema>;

// The yard's own request lives in `api.garage.ts` now: §B11 gave the Garage a page of its own.
// The workshop's (`/workshop`, `/workshop/fit`) is gone with the page: the Scrapyard is the one
// door to a refit (maintainer request, 2026-09-10), and `api.district.ts` carries its schemas.

/** §E: turn a crew around. They walk back the way they came and arrive with nothing. */
export const RecallMissionRequestSchema = z.object({ missionId: IdSchema });
export type RecallMissionRequest = z.infer<typeof RecallMissionRequestSchema>;

/** §C2: move an officer into a different position. The Overseer is not a position. */
export const ReassignOfficerRequestSchema = z.object({
  officerId: IdSchema,
  /** `null` takes them out of the chair and puts them on the bench, without ending their job. */
  role: OfficerRoleSchema.nullable(),
});
export type ReassignOfficerRequest = z.infer<typeof ReassignOfficerRequestSchema>;
