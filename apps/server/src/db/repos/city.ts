import {
  withoutRetiredUnits,
  EVERY_LOCATION,
  LocationControlSchema,
  groundStateOf,
  MAX_LOCATION_LEVEL,
  findDistrict,
  findLocation,
  startingControl,
  type Army,
  type LocationControl,
  type LocationHolder,
} from '@frontline/shared';
import { readJson } from '../json.js';
import type { Statement } from 'better-sqlite3';
import type { AppDatabase } from '../index.js';

/**
 * Who holds the city (GDD §A4).
 *
 * Control is world state, one row per location, shared by every crew and visible to every crew
 * (maintainer, 2026-09-29: "whole city visible"). What is *standing* on a location is the part a
 * crew has to pay to learn, and that lives with the spy reports (`repos/spying.ts`), not here.
 */

interface ControlRow {
  location_id: string;
  holder_kind: LocationHolder['kind'];
  holder_base_id: string | null;
  level: number;
  upgrading_until: string | null;
  /** Absent on a schema before 0144, which a migration test reads through this repo. */
  upgrade_paid_json?: string | null;
  /** Absent on a schema before 0157. */
  upgrade_seconds?: number | null;
  garrison_json: string;
  /** Arca's state on the ground (0153): the switch, the pins and the trophies. */
  ground_json?: string | null;
}

function rowToControl(row: ControlRow): LocationControl {
  return LocationControlSchema.parse({
    locationId: row.location_id,
    holder:
      row.holder_kind === 'crew'
        ? { kind: 'crew', baseId: row.holder_base_id }
        : { kind: row.holder_kind },
    // Clamped to today's ceiling (2026-10-06): a cap retuned below a level already stored made the
    // row unparseable, and every settle in the game reads every row.
    level: Math.min(row.level, MAX_LOCATION_LEVEL),
    upgradingUntil: row.upgrading_until,
    // Only while an upgrade is under way, so a row with nothing running reads as it always did.
    ...(row.upgrade_paid_json == null ? {} : { upgradePaid: readJson(row.upgrade_paid_json) }),
    ...(row.upgrade_seconds == null ? {} : { upgradeSeconds: row.upgrade_seconds }),
    garrison: withoutRetiredUnits(readJson(row.garrison_json)),
    ...groundFields(row.ground_json),
  });
}

/** The ground-state fields stored on a row (0153), for the schema above to parse with the rest. */
function groundFields(raw: string | null | undefined): object {
  return raw == null ? {} : (readJson(raw) as object);
}

/** The ground-state fields of a row, as one JSON blob, or null when every one is at its default. */
function groundJson(control: LocationControl): string | null {
  const state = groundStateOf(control);
  const bare =
    !state.switchedOn &&
    state.switchedAt === null &&
    state.pamphlets.length === 0 &&
    state.pamphletsPinnedAt === 0 &&
    state.pamphletsSwappedAt === null &&
    Object.keys(state.trophies).length === 0 &&
    state.trophiesSince === null &&
    state.heldSince === null &&
    state.reactorUnit === null &&
    state.reactorChosenAt === null;
  return bare ? null : JSON.stringify(state);
}

export interface CityRepo {
  /**
   * Every location's control row, keyed by location id.
   *
   * Creates any row the catalogue has and the table does not, so a location added to the map appears
   * held by whoever nominally garrisons its district without a migration. That is the only sane
   * location for this: the catalogue is TypeScript, and SQL cannot read it.
   *
   * The catalogue is the **world's** now rather than Ashfall's (2026-09-24). Minting off
   * `CITY_LOCATIONS` meant no control row could ever exist for a location in a second city, and a
   * location with no control row is ground nobody can hold, fight for or garrison: the whole city
   * was unreachable through a lazy insert that had never heard of it.
   */
  controls(): Map<string, LocationControl>;
  control(locationId: string): LocationControl | undefined;
  /** Replaces one location's whole control row. Holder, level and garrison move together. */
  put(control: LocationControl): void;
  /** Just the garrison: the common write, and the one that must not disturb an upgrade clock. */
  setGarrison(locationId: string, garrison: Army): void;
}

export function createCityRepo(db: AppDatabase): CityRepo {
  const allStmt = db.prepare('SELECT * FROM location_control');
  const oneStmt = db.prepare('SELECT * FROM location_control WHERE location_id = ?');
  // Prepared on the first write, not here: `upgrade_paid_json` arrives with 0144, and a repo built
  // over an older schema to read one (the migration tests do) must not fail at construction.
  let insertStmt: Statement | undefined;
  const insertSql =
    // `fortification` and `fortifying_until` are still columns on this table and are no longer
    // written or read: dug-in fortification left the game (maintainer, 2026-09-26), and dropping a
    // column needs a migration number of its own. Their defaults (0, null) fill new rows.
    `INSERT INTO location_control
       (location_id, holder_kind, holder_base_id, level, upgrading_until, upgrade_paid_json,
        upgrade_seconds, garrison_json, ground_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (location_id) DO UPDATE SET
       holder_kind = excluded.holder_kind,
       holder_base_id = excluded.holder_base_id,
       level = excluded.level,
       upgrading_until = excluded.upgrading_until,
       upgrade_paid_json = excluded.upgrade_paid_json,
       upgrade_seconds = excluded.upgrade_seconds,
       garrison_json = excluded.garrison_json,
       ground_json = excluded.ground_json`;
  const garrisonStmt = db.prepare(
    'UPDATE location_control SET garrison_json = ? WHERE location_id = ?',
  );

  const write = (control: LocationControl): void => {
    (insertStmt ??= db.prepare(insertSql)).run(
      control.locationId,
      control.holder.kind,
      control.holder.kind === 'crew' ? control.holder.baseId : null,
      control.level,
      control.upgradingUntil,
      control.upgradePaid == null || control.upgradingUntil === null
        ? null
        : JSON.stringify(control.upgradePaid),
      control.upgradingUntil === null ? null : (control.upgradeSeconds ?? null),
      JSON.stringify(control.garrison),
      groundJson(control),
    );
  };

  return {
    controls() {
      const rows = allStmt.all() as ControlRow[];
      const known = new Map(rows.map((row) => [row.location_id, rowToControl(row)]));

      for (const location of EVERY_LOCATION) {
        if (known.has(location.id)) continue;
        const district = findDistrict(location.districtId);
        if (!district) continue;
        const fresh = startingControl(location, district);
        write(fresh);
        known.set(location.id, fresh);
      }
      return known;
    },
    control(locationId) {
      const row = oneStmt.get(locationId) as ControlRow | undefined;
      if (row) return rowToControl(row);

      const location = findLocation(locationId);
      const district = location ? findDistrict(location.districtId) : undefined;
      if (!location || !district) return undefined;

      const fresh = startingControl(location, district);
      write(fresh);
      return fresh;
    },
    put: write,
    setGarrison(locationId, garrison) {
      garrisonStmt.run(JSON.stringify(garrison), locationId);
    },
  };
}
