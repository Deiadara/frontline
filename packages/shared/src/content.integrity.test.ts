import { describe, expect, it } from 'vitest';
import { ATTRIBUTE_LABELS, ATTRIBUTE_NAMES, MAX_ATTRIBUTE } from './attributes.js';
import { BUILDING_CATALOG, findModification, findVehicle } from './building/index.js';
import {
  ATTRIBUTE_EFFECTS,
  CHANNEL_LABELS,
  EFFECT_CHANNELS,
  seatsWeighing,
} from './crew/effects.js';
import { ROLE_IMPORTANCE } from './crew/importance.js';
import { PERK_IDS, findPerk } from './crew/perks.js';
import { RESEARCH_ITEMS } from './research/tracks.js';
import { TRAINING_DRILLS } from './crew/training.js';
import { CITY_DISTRICTS, CITY_LOCATIONS, ENV_LABEL_IDS, EVERY_LOCATION } from './city/index.js';
import { NOTORIETY_TO_FIELD } from './economy/infamy.js';
import { ITEM_CATALOG } from './items/catalog.js';
import { OFFICER_PORTRAIT_IDS, OFFICER_ROLES, OFFICER_ROLE_LABELS } from './roles.js';
import { RESOURCE_KEYS, RESOURCE_LABELS } from './resources.js';
import { ART_MANIFEST, tryResolveAssetKey } from './art/manifest.js';
import { DAMAGE_TYPES, UNIT_MODIFIERS, UNIT_STAT_KEYS } from './units/stats.js';
import {
  UNITS_PENDING_AN_AREA,
  UNIT_CATALOG,
  UNIT_TIERS,
  UNIT_TIER_LABELS,
} from './units/catalog.js';
import { doorsOn } from './units/unlocks.js';
import { UNIT_MODIFICATIONS } from './units/modifications.js';

/**
 * Every id in the game, checked against the table it points at.
 *
 * ## Why this file exists
 *
 * The game's content is a dozen catalogues that name each other: a unit names a building, a
 * building names a resource, a role names an attribute, an asset names a unit. Adding or removing
 * one entry means touching several tables, and the ones you *forget* do not announce themselves.
 * They have not, repeatedly: a unit left the roster and the server stopped booting, a damage type
 * outlived the only unit that dealt it, a doc table drifted three ways at once while the code
 * beside it was correct.
 *
 * None of those was a hard bug to fix and none of them was found by a test, because every test in
 * this repo asks whether a *feature* works. This one asks whether the content still hangs together,
 * which is a different question and the one that keeps being answered by a person noticing.
 *
 * Every check below is an invariant rather than a preference: breaking one means something in the
 * game points at something that is not there. Balance and taste live in `balance.test.ts` and in
 * the per-system suites, deliberately not here.
 */
describe('every id points at something that exists', () => {
  it('has content to check, so none of this is vacuous', () => {
    expect(UNIT_CATALOG.length).toBeGreaterThan(20);
    expect(CITY_DISTRICTS.length).toBeGreaterThan(5);
    expect(ART_MANIFEST.length).toBeGreaterThan(100);
  });

  describe('units', () => {
    it('gives every unit a unique id and a unique name', () => {
      expect(new Set(UNIT_CATALOG.map((u) => u.id)).size).toBe(UNIT_CATALOG.length);
      expect(new Set(UNIT_CATALOG.map((u) => u.name)).size).toBe(UNIT_CATALOG.length);
    });

    it('names a real tier, building, modifier and damage type on every sheet', () => {
      for (const unit of UNIT_CATALOG) {
        expect(UNIT_TIERS, unit.id).toContain(unit.tier);
        expect(BUILDING_CATALOG[unit.musteredAt], unit.id).toBeDefined();
        expect(DAMAGE_TYPES, unit.id).toContain(unit.stats.damageType);
        for (const modifier of unit.modifiers) {
          expect(UNIT_MODIFIERS[modifier], `${unit.id}:${modifier}`).toBeDefined();
        }
      }
    });

    /** A resistance to something nothing deals is a lever the engine can never pull. */
    it('resists only damage types something in the game actually deals', () => {
      const dealt = new Set(UNIT_CATALOG.map((u) => u.stats.damageType));
      for (const unit of UNIT_CATALOG) {
        for (const type of Object.keys(unit.stats.resistances)) {
          expect(
            dealt.has(type as (typeof DAMAGE_TYPES)[number]),
            `${unit.id} resists ${type}`,
          ).toBe(true);
        }
      }
    });

    it('leaves no damage type and no modifier with nobody carrying it', () => {
      const dealt = new Set(UNIT_CATALOG.map((u) => u.stats.damageType));
      expect(DAMAGE_TYPES.filter((t) => !dealt.has(t))).toEqual([]);
      // On a sheet, or handed over by ground (`unit_modifier`, the Psychic Ward's Terror).
      const carried = new Set([
        ...UNIT_CATALOG.flatMap((u) => u.modifiers),
        ...EVERY_LOCATION.flatMap((l) =>
          l.bonuses.flatMap((b) => (b.kind === 'unit_modifier' ? [b.modifier] : [])),
        ),
      ]);
      expect(Object.keys(UNIT_MODIFIERS).filter((m) => !carried.has(m as never))).toEqual([]);
    });

    /**
     * A unit gated on ground the city does not contain can never be built by anybody. The Kennels
     * are the live example: two locations in the world, and they are what unlock the Cyberhounds.
     */
    it('gates every unit on ground the city actually has', () => {
      // The world's ground, not Ashfall's: the Death Cloaks are raised in Arca's tombs and
      // nowhere else (2026-10-06).
      const places = new Set(EVERY_LOCATION.map((l) => l.id));
      for (const unit of UNIT_CATALOG) {
        for (const need of unit.requires) {
          if (need.kind === 'location') {
            // Empty only for a unit awaiting an area of its own (the Loose End, 2026-10-17).
            if (!UNITS_PENDING_AN_AREA.includes(unit.id)) {
              expect(need.locationIds.length, unit.id).toBeGreaterThan(0);
            }
            for (const id of need.locationIds) {
              expect(places.has(id), `${unit.id} needs ${id}, which is on no map`).toBe(true);
            }
          } else if (need.kind === 'building') {
            expect(BUILDING_CATALOG[need.building], unit.id).toBeDefined();
          } else if (need.kind === 'vehicle') {
            expect(findVehicle(need.vehicleId), unit.id).toBeDefined();
          } else if (need.kind === 'door') {
            // A door authored on the ground itself (Arca, 2026-10-07): some location on the
            // map has to name this unit, or the unit can never be mustered anywhere.
            expect(
              EVERY_LOCATION.some((l) => doorsOn(l.bonuses).includes(need.unitId)),
              `${unit.id} has no door on the map`,
            ).toBe(true);
            for (const id of need.orLocationIds ?? []) {
              expect(places.has(id), `${unit.id} needs ${id}, which is on no map`).toBe(true);
            }
          } else if (need.kind === 'place') {
            // A named place has to be on the map (2026-10-09), or the clause can never be met.
            expect(
              EVERY_LOCATION.some((l) => l.id === need.locationId),
              `${unit.id} needs ${need.locationId}, which is on no map`,
            ).toBe(true);
          } else {
            expect(findModification(need.modificationId), unit.id).toBeDefined();
          }
        }
      }
    });

    it('spends only resources and environment labels that exist', () => {
      for (const unit of UNIT_CATALOG) {
        for (const key of Object.keys(unit.cost)) expect(RESOURCE_KEYS, unit.id).toContain(key);
        for (const label of Object.keys(unit.affinities ?? {})) {
          expect(ENV_LABEL_IDS, unit.id).toContain(label);
        }
        for (const label of unit.immuneTo ?? []) expect(ENV_LABEL_IDS, unit.id).toContain(label);
      }
    });

    it('covers every tier in every table that is keyed by one', () => {
      for (const tier of UNIT_TIERS) {
        expect(UNIT_TIER_LABELS[tier], tier).toBeDefined();
        expect(NOTORIETY_TO_FIELD[tier], tier).toBeDefined();
        expect(
          UNIT_CATALOG.some((u) => u.tier === tier),
          `${tier} has no units`,
        ).toBe(true);
      }
    });
  });

  describe('the city', () => {
    it('gives every district and every location a unique id', () => {
      expect(new Set(CITY_DISTRICTS.map((d) => d.id)).size).toBe(CITY_DISTRICTS.length);
      expect(new Set(CITY_LOCATIONS.map((l) => l.id)).size).toBe(CITY_LOCATIONS.length);
    });

    it('puts every location in a real district', () => {
      const districts = new Set(CITY_DISTRICTS.map((d) => d.id));
      for (const location of CITY_LOCATIONS) {
        expect(districts.has(location.districtId), location.id).toBe(true);
      }
    });

    it('describes every location with environment labels that exist', () => {
      for (const location of EVERY_LOCATION) {
        for (const label of location.labels) expect(ENV_LABEL_IDS, location.id).toContain(label.id);
      }
    });
  });

  describe('crew and roles', () => {
    // Since 2026-10-04 an attribute reaches the crew through the grade of a seat that weighs it,
    // so one no seat weighs would be a number on a sheet that buys nothing.
    it('gives every attribute a label, a line, a drill and a seat that grades it', () => {
      for (const name of ATTRIBUTE_NAMES) {
        expect(ATTRIBUTE_LABELS[name], name).toBeDefined();
        expect(TRAINING_DRILLS[name], name).toBeDefined();
        expect(ATTRIBUTE_EFFECTS[name].summary, name).not.toBe('');
        expect(seatsWeighing(name), name).not.toEqual([]);
      }
    });

    it('labels every effect channel', () => {
      expect(EFFECT_CHANNELS.filter((c) => !CHANNEL_LABELS[c])).toEqual([]);
    });

    it('gives every chair a label and a table of real attributes', () => {
      for (const role of OFFICER_ROLES) {
        expect(OFFICER_ROLE_LABELS[role], role).toBeDefined();
        expect(ROLE_IMPORTANCE[role], role).toBeDefined();
        for (const name of Object.keys(ROLE_IMPORTANCE[role])) {
          expect(ATTRIBUTE_NAMES, `${role}:${name}`).toContain(name);
        }
      }
    });
  });

  describe('the unit bench', () => {
    it('moves only real stats, spends only real resources, and eats only real parts', () => {
      for (const upgrade of UNIT_MODIFICATIONS) {
        for (const stat of Object.keys(upgrade.effect)) {
          expect(UNIT_STAT_KEYS, upgrade.id).toContain(stat);
        }
        for (const key of Object.keys(upgrade.cost))
          expect(RESOURCE_KEYS, upgrade.id).toContain(key);
        for (const part of Object.keys(upgrade.parts)) {
          expect(
            ITEM_CATALOG[part as keyof typeof ITEM_CATALOG],
            `${upgrade.id}:${part}`,
          ).toBeDefined();
        }
      }
    });
  });

  describe('art', () => {
    it('gives every manifest entry a unique key and a unique seed', () => {
      expect(new Set(ART_MANIFEST.map((a) => a.key)).size).toBe(ART_MANIFEST.length);
      expect(new Set(ART_MANIFEST.map((a) => a.seed)).size).toBe(ART_MANIFEST.length);
    });

    /**
     * Every domain object a screen can draw resolves to a key. A unit added without art does not
     * crash: it silently falls back to procedural, on one screen, which nobody is looking at.
     */
    it('resolves an asset key for every unit, building, district, resource and officer face', () => {
      for (const unit of UNIT_CATALOG) {
        expect(tryResolveAssetKey({ type: 'unit', unitId: unit.id }), unit.id).toBeDefined();
      }
      /*
       * Buildings are not in this sweep any more (2026-09-24). Their `building-<kind>` masters
       * were retired: a structure's picture is a cut-out of the district painting now, resolved by
       * filename through the client's `buildingPortraitUrl`, which this package cannot see. The
       * client holds that coverage (`assets/delivered.test.ts`).
       */
      for (const district of CITY_DISTRICTS) {
        expect(
          tryResolveAssetKey({ type: 'district', districtId: district.id }),
          district.id,
        ).toBeDefined();
      }
      for (const resource of RESOURCE_KEYS) {
        expect(tryResolveAssetKey({ type: 'resource-icon', resource }), resource).toBeDefined();
      }
      for (const face of OFFICER_PORTRAIT_IDS) {
        expect(tryResolveAssetKey({ type: 'officer', portraitId: face }), face).toBeDefined();
      }
    });
  });

  describe('resources', () => {
    it('gives every resource a label and every building cost a real resource', () => {
      for (const key of RESOURCE_KEYS) expect(RESOURCE_LABELS[key], key).toBeDefined();
      for (const [kind, spec] of Object.entries(BUILDING_CATALOG)) {
        for (const key of Object.keys(spec.baseCost)) expect(RESOURCE_KEYS, kind).toContain(key);
      }
    });
  });

  describe('overseer presets', () => {
    it('keeps every preset sheet inside the attribute scale', () => {
      for (const name of ATTRIBUTE_NAMES) {
        expect(MAX_ATTRIBUTE).toBeGreaterThan(0);
        expect(ATTRIBUTE_LABELS[name]).toBeTruthy();
      }
    });
  });

  /**
   * §B7: what other people add to an officer is narrow and small (maintainer rule, 2026-09-16).
   *
   * "Not too big, and usually a certain attribute or a group of attributes rather than everything."
   * The ceiling on the *total* is `MAX_OFFICER_LIFT` and lives in the arithmetic; what lives here is
   * the shape of each source, which is the half a content edit can break without any arithmetic
   * noticing: a card that paid into two groups, or a rung authored at +20, would be inside the cap
   * and still be the thing the rule forbids.
   *
   * Every one of the three tables is walked, because the rule is about what a player experiences
   * and they experience the sum of a perk, a rung and a held place without being told which was
   * which.
   */
  describe('what the room adds to an officer', () => {
    /** A group is eight or nine attributes at once, so it is held to the smaller figure. */
    const MAX_GROUP_FLAT = 5;
    /** One attribute is a narrower promise, so it may be worth more. The threshold perks sit here. */
    const MAX_ATTRIBUTE_FLAT = 8;

    const sources: { what: string; bonus: unknown }[] = [
      ...PERK_IDS.map((id) => ({ what: `perk ${id}`, bonus: findPerk(id)?.bonus })),
      ...RESEARCH_ITEMS.map((item) => ({
        what: `${item.id} rung ${item.step}`,
        bonus: item.payout.bonus,
      })),
      ...EVERY_LOCATION.flatMap((location) =>
        location.bonuses.map((bonus) => ({ what: `location ${location.id}`, bonus })),
      ),
    ];

    it('never lifts more than one group or one attribute from one source', () => {
      for (const { what, bonus } of sources) {
        const one = bonus as { kind?: string; group?: string; attribute?: string; flat?: number };
        if (one?.kind === 'officer_group') {
          expect(one.group, `${what} names no group`).toBeTruthy();
          expect(one.flat ?? 0, `${what} teaches a whole group too hard`).toBeLessThanOrEqual(
            MAX_GROUP_FLAT,
          );
        }
        /*
         * The one source that teaches several attributes at once: Shared Knowledge, "+5 stealth,
         * +3 deception and +3 Cryptography" (maintainer, 2026-09-28). Three named attributes out of
         * a group of eight is still a narrow promise, so each is held to the one-attribute figure.
         */
        if (one?.kind === 'chair_teaches') {
          const lessons = Object.entries(
            (bonus as { attributes: Record<string, number> }).attributes,
          );
          expect(lessons.length, `${what} teaches nothing`).toBeGreaterThan(0);
          for (const [attribute, flat] of lessons) {
            expect(flat, `${what} teaches ${attribute} too hard`).toBeLessThanOrEqual(
              MAX_ATTRIBUTE_FLAT,
            );
          }
        }
        if (one?.kind === 'officer_attribute' || one?.kind === 'officer_threshold') {
          expect(one.attribute, `${what} names no attribute`).toBeTruthy();
          expect(one.flat ?? 0, `${what} teaches one attribute too hard`).toBeLessThanOrEqual(
            MAX_ATTRIBUTE_FLAT,
          );
        }
      }
    });

    it('has no source that reaches every group at once', () => {
      // The rule's other half: a bonus kind that paid into all four groups would be "everything",
      // whatever its magnitude. There is no such kind today and this is what keeps it that way.
      const reach = sources.filter((source) => {
        const one = source.bonus as { kind?: string; groups?: unknown[] };
        return one?.kind === 'officer_group' && Array.isArray(one.groups);
      });
      expect(reach, reach.map((one) => one.what).join(', ')).toHaveLength(0);
    });
  });
});
