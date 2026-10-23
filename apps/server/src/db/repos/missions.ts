import {
  OFFICER_MARKS,
  BLUEPRINT_CATEGORIES,
  BLUEPRINT_PAGE_IDS,
  MissionSchema,
  withoutRetiredUnits,
  withoutRetiredVehicles,
  type Mission,
  type PartialResources,
} from '@frontline/shared';
import { readJson } from '../json.js';
import type { Statement } from 'better-sqlite3';
import type { AppDatabase } from '../index.js';

interface MissionRow {
  id: string;
  base_id: string;
  template_id: string;
  area_id: string;
  pay_percent: number;
  xp: number;
  force_json: string;
  vehicles_json: string;
  priced_minutes: number;
  started_at: string;
  recalled_at: string | null;
  page_prize: string | null;
  page_won: string | null;
  grade: string | null;
  travel_minutes: number;
  duration_minutes: number;
  success_chance: number;
  seed: number;
  status: string;
  officer_id: string | null;
  overseer_led: number;
  lost_json: string;
  reported: number;
  outcome: string | null;
  rewards_json: string;
  spoils_json: string;
  found_json: string;
  /** Absent on a database stopped short of 0124, which the migration tests build. */
  wasted_json?: string;
  xp_paid?: number | null;
  /** Both absent on a database stopped short of 0137. */
  infamy_paid?: number | null;
  refund_json?: string | null;
  /** Absent on a database stopped short of 0147. */
  carry_capacity?: number | null;
  /** The Annexe Uplink's frozen terms (0159), null on any other run. */
  special_percent?: number | null;
  special_page_row?: number | null;
  /** The Bounty Wall's frozen premium (0160), null on a run that was not golden. */
  golden_percent?: number | null;
  resolved_at: string | null;
}

/**
 * A mission as persisted: the public record plus the two fields that decide its outcome and must
 * never reach a client. `seed` in particular is the whole reason the timer cannot be gamed: a
 * player who could read it would know how their mission ends before it does.
 */
export interface StoredMission {
  mission: Mission;
  seed: number;
  /** Frozen at launch, so retuning the board cannot re-price a run already in flight. */
  successChance: number;
}

/**
 * How much of a crew's mission history a screen carries.
 *
 * Two hundred is roughly a month of play for a level-40 crew running eight a day, which is more
 * than the missions screen has ever shown at once and enough that "what did I do this month" is
 * still answerable. It is not a retention policy: the rows stay, this is what one response carries.
 */
export const MISSION_HISTORY_LIMIT = 200;

export interface MissionResolution {
  outcome: 'success' | 'failure';
  /** Banked: the payout after the crew's carrying capacity. */
  rewards: PartialResources;
  /** Earned: the payout before it. The report draws the difference. */
  spoils: PartialResources;
  resolvedAt: string;
  /** §F1f: the page this run won, or null. Named by the mission report. */
  pageWon?: string | null;
  /** The units a battle job did not bring home. Empty on every standard run. */
  lost?: Mission['lost'];
  /** Whether anybody came back to tell it. False only on a battle job that was wiped out. */
  reported?: boolean;
  /** §F1f and the salvage roll: what they turned up, so the report can name it. */
  found?: Mission['found'];
  /** The part of `rewards` the stores had no room for, thrown away at the gate. */
  wasted?: PartialResources;
  /** The XP the return banked, bonuses on (`Mission.xpPaid`). */
  xpPaid?: number;
  /** The infamy and the Bone Market refund the return banked (`Mission.infamyPaid`, `refund`). */
  infamyPaid?: number;
  refund?: PartialResources;
  /** What the crew could lift at the mark (`Mission.carryCapacity`). */
  carryCapacity?: number;
}

export interface MissionsRepo {
  insert(stored: StoredMission): void;
  /** The most recent {@link MISSION_HISTORY_LIMIT} this base has run, newest launch first. */
  listByBaseId(baseId: string): StoredMission[];
  listActiveByBaseId(baseId: string): StoredMission[];
  countActiveByBaseId(baseId: string): number;
  /**
   * Every district with a crew still out, for the world clock.
   *
   * Deliberately not "every district with a crew that is *due*". Whether a run is home is decided
   * by `isMissionDue`, off the clock frozen on the row, and expressing that rule a second time in
   * SQL would be two definitions of the same thing waiting to disagree after the next retune. This
   * hands back the small set that could possibly be due and lets the one authority decide.
   */
  basesWithActiveRuns(): string[];
  markResolved(missionId: string, resolution: MissionResolution): void;
  /** §E: turn a crew around. The return leg is derived from this instant, not stored. */
  markRecalled(missionId: string, recalledAt: string): void;
  findById(missionId: string): StoredMission | undefined;
  /**
   * Every run this crew ever sent, out or home, gone: the Console's Clean slate (bug pass,
   * 2026-09-29). A run still out came home into the fresh crew with its haul, its people and its
   * report, and the history was the old life's.
   */
  forget(baseId: string): void;
}

/**
 * A frozen catalogue id, or null when the catalogue no longer has it.
 *
 * The repair `rowToStored` applies to three columns. Narrow rather than `as`: the cast it replaces
 * told the compiler the database held a legal value and told the runtime nothing at all.
 */
function known<T extends string>(stored: string | null, catalogue: readonly T[]): T | null {
  return stored !== null && (catalogue as readonly string[]).includes(stored)
    ? (stored as T)
    : null;
}

function rowToStored(row: MissionRow): StoredMission {
  return {
    mission: MissionSchema.parse({
      id: row.id,
      baseId: row.base_id,
      templateId: row.template_id,
      areaId: row.area_id,
      payPercent: row.pay_percent,
      xp: row.xp,
      force: withoutRetiredUnits(readJson(row.force_json)),
      // §C3: whatever carried them, frozen at launch like the force and the clock, and repaired
      // on the way out the same way the force is: a run launched with a machine the catalogue has
      // since dropped would otherwise fail `MissionSchema.parse` and take the whole board with it.
      vehicles: withoutRetiredVehicles(readJson(row.vehicles_json)),
      pricedMinutes: row.priced_minutes,
      startedAt: row.started_at,
      recalledAt: row.recalled_at,
      travelMinutes: row.travel_minutes,
      durationMinutes: row.duration_minutes,
      status: row.status,
      officerId: row.officer_id,
      overseerLed: row.overseer_led === 1,
      // Repaired on the way out like the force, and for the same reason: a unit the catalogue has
      // since dropped must not take the whole board down with a failed parse.
      lost: withoutRetiredUnits(readJson(row.lost_json)),
      reported: row.reported === 1,
      outcome: row.outcome,
      rewards: readJson(row.rewards_json),
      spoils: readJson(row.spoils_json),
      found: readJson(row.found_json),
      wasted: row.wasted_json === undefined ? {} : readJson(row.wasted_json),
      ...(row.xp_paid === null || row.xp_paid === undefined ? {} : { xpPaid: row.xp_paid }),
      ...(row.infamy_paid === null || row.infamy_paid === undefined
        ? {}
        : { infamyPaid: row.infamy_paid }),
      ...(row.refund_json === null || row.refund_json === undefined
        ? {}
        : { refund: readJson(row.refund_json) }),
      ...(row.carry_capacity === null || row.carry_capacity === undefined
        ? {}
        : { carryCapacity: row.carry_capacity }),
      ...(row.special_percent === null || row.special_percent === undefined
        ? {}
        : { specialPercent: row.special_percent }),
      ...(row.special_page_row === null || row.special_page_row === undefined
        ? {}
        : { specialPageRow: row.special_page_row }),
      ...(row.golden_percent === null || row.golden_percent === undefined
        ? {}
        : { goldenPercent: row.golden_percent }),
      resolvedAt: row.resolved_at,
      /*
       * The three frozen enum columns, repaired on the way out like the force and the fleet above,
       * and for the same reason spelled out there (bug pass, 2026-09-23).
       *
       * Each is a catalogue id written onto the row at launch and read back months later. A value
       * that has since left its catalogue fails `MissionSchema.parse`, and an unparseable row does
       * not merely break its own screen: `basesWithActiveRuns` feeds `settleCrewsComingHome`,
       * whose throw escapes `settleWorld` and skips everything sequenced after it, so one bad row
       * silently stops the automations, the spies and every auction in the world for
       * as long as it exists. The crew on that run never comes home either.
       *
       * Forgotten rather than repaired to a neighbour: a page category the game has dropped is not
       * some other category, and null is the shape both of these already carry for a run that won
       * nothing. A grade that has left the ladder reads as the bottom of the job's range, which is
       * what `resolveDueMissions` already does with a null grade.
       */
      pagePrize: known(row.page_prize, BLUEPRINT_CATEGORIES),
      pageWon: known(row.page_won, BLUEPRINT_PAGE_IDS),
      grade: known(row.grade, OFFICER_MARKS),
    }),
    seed: row.seed,
    successChance: row.success_chance,
  };
}

export function createMissionsRepo(db: AppDatabase): MissionsRepo {
  /*
   * Compiled on first use, not at construction. `db.prepare` compiles immediately, and the
   * migration tests build the repos against a database deliberately stopped part-way up the
   * chain; this statement names `grade`, which did not exist until 0123, so an eager
   * prepare threw `no such column` before those tests could assert anything.
   */
  let insertHeld: Statement | null = null;
  const insertStmt = (): Statement =>
    (insertHeld ??= db.prepare(
      `INSERT INTO missions
       (id, base_id, template_id, area_id, pay_percent, xp, force_json, vehicles_json,
        priced_minutes, started_at, travel_minutes, duration_minutes, success_chance, seed, status,
        officer_id, overseer_led, outcome, rewards_json, resolved_at, page_prize, grade,
        special_percent, special_page_row, golden_percent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ));
  const markRecalledStmt = db.prepare('UPDATE missions SET recalled_at = ? WHERE id = ?');
  const byIdStmt = db.prepare('SELECT * FROM missions WHERE id = ?');
  const forgetStmt = db.prepare('DELETE FROM missions WHERE base_id = ?');
  /*
   * Bounded, because nothing ever deletes a mission.
   *
   * `GET /missions` mapped the whole result into its response and this query had no `LIMIT`. Eight
   * runs a day is about 2,900 rows after a year, each carrying its force, vehicles, rewards,
   * spoils, timings and outcome, and every read of a daily screen serialised all of them on the
   * 600/min read bucket. The screen got slower every week it was played.
   *
   * `MISSION_HISTORY_LIMIT` is a *history* bound and nothing else. An active run **can** fall off
   * the end of it: rows come back newest-launch-first, so a day-long job with two hundred short
   * ones launched after it is off the page while it is still out. Nothing may read this to work
   * out what is running. `listActiveByBaseId` is the unbounded query for that, and it is bounded
   * by the game instead: a crew has a handful of slots.
   */
  const byBaseStmt = db.prepare(
    'SELECT * FROM missions WHERE base_id = ? ORDER BY started_at DESC, id DESC LIMIT ?',
  );
  const activeByBaseStmt = db.prepare(
    "SELECT * FROM missions WHERE base_id = ? AND status = 'active' ORDER BY started_at ASC, id ASC",
  );
  const countActiveStmt = db.prepare(
    "SELECT COUNT(*) AS count FROM missions WHERE base_id = ? AND status = 'active'",
  );
  const activeBasesStmt = db.prepare(
    "SELECT DISTINCT base_id FROM missions WHERE status = 'active'",
  );
  // Lazy for the reason `insertStmt` is: it names `wasted_json` (0124), `xp_paid` (0136), the
  // two from 0137 and `carry_capacity` (0147).
  let resolveHeld: Statement | null = null;
  const resolveStmt = (): Statement =>
    (resolveHeld ??= db.prepare(
      `UPDATE missions
          SET status = 'resolved', outcome = ?, rewards_json = ?, spoils_json = ?, resolved_at = ?,
              page_won = ?, lost_json = ?, reported = ?, found_json = ?, wasted_json = ?,
              xp_paid = ?, infamy_paid = ?, refund_json = ?, carry_capacity = ?
        WHERE id = ?`,
    ));

  return {
    insert({ mission, seed, successChance }) {
      insertStmt().run(
        mission.id,
        mission.baseId,
        mission.templateId,
        mission.areaId,
        mission.payPercent,
        mission.xp,
        JSON.stringify(mission.force),
        JSON.stringify(mission.vehicles),
        mission.pricedMinutes,
        mission.startedAt,
        mission.travelMinutes,
        mission.durationMinutes,
        successChance,
        seed,
        mission.status,
        mission.officerId,
        mission.overseerLed ? 1 : 0,
        mission.outcome,
        JSON.stringify(mission.rewards),
        mission.resolvedAt,
        mission.pagePrize,
        mission.grade,
        mission.specialPercent ?? null,
        mission.specialPageRow ?? null,
        mission.goldenPercent ?? null,
      );
    },
    listByBaseId(baseId) {
      return (byBaseStmt.all(baseId, MISSION_HISTORY_LIMIT) as MissionRow[]).map(rowToStored);
    },
    listActiveByBaseId(baseId) {
      return (activeByBaseStmt.all(baseId) as MissionRow[]).map(rowToStored);
    },
    basesWithActiveRuns() {
      return (activeBasesStmt.all() as { base_id: string }[]).map((row) => row.base_id);
    },
    countActiveByBaseId(baseId) {
      return (countActiveStmt.get(baseId) as { count: number }).count;
    },
    markRecalled(missionId, recalledAt) {
      markRecalledStmt.run(recalledAt, missionId);
    },
    findById(missionId) {
      const row = byIdStmt.get(missionId) as MissionRow | undefined;
      return row ? rowToStored(row) : undefined;
    },
    forget(baseId) {
      forgetStmt.run(baseId);
    },
    markResolved(
      missionId,
      {
        outcome,
        rewards,
        spoils,
        resolvedAt,
        pageWon,
        lost,
        reported,
        found,
        wasted,
        xpPaid,
        infamyPaid,
        refund,
        carryCapacity,
      },
    ) {
      resolveStmt().run(
        outcome,
        JSON.stringify(rewards),
        JSON.stringify(spoils),
        resolvedAt,
        pageWon ?? null,
        JSON.stringify(lost ?? {}),
        reported === false ? 0 : 1,
        JSON.stringify(found ?? {}),
        JSON.stringify(wasted ?? {}),
        xpPaid ?? null,
        infamyPaid ?? null,
        refund === undefined ? null : JSON.stringify(refund),
        carryCapacity ?? null,
        missionId,
      );
    },
  };
}
