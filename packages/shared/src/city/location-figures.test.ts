import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EVERY_LOCATION } from './atlas.js';
import { bonusesAt, upgradeCost, upgradeNote, type Location } from './locations.js';
import { PLAYER_UNITS, unitsUnlockedByLocation } from '../units/catalog.js';
import { describeRequirement, requirementMet, type UnlockContext } from '../units/unlocks.js';

/*
 * Location types came out of the game on 2026-10-14 (maintainer: "Remove just the types, keep
 * everything else the same everywhere"). Every location now carries what its kind used to lend
 * it, and these pins were taken off the old catalogue the moment before the types went: what each
 * location pays at every level, what its upgrades cost and say, its words, its contexts and its
 * defence. The one thing allowed to move was the ground labels, which were authored afresh per
 * location, so they are not in the digest.
 *
 * A digest rather than the figures, because the figures are 190 KB. A deliberate change to one
 * location changes its digest: print `figures(location)` for it, check the change is the one you
 * meant, and re-pin that line.
 */

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

const LEVELS = [1, 2, 3, 4, 5];

function figures(location: Location): unknown {
  return {
    icon: location.icon,
    blurb: location.blurb,
    reward: location.reward,
    bonuses: LEVELS.map((level) => bonusesAt(location, level)),
    weight: location.weight,
    upgradeCost: location.upgradeCost,
    costs: LEVELS.map((level) => upgradeCost(location, level)),
    notes: LEVELS.map((level) => upgradeNote(location, level)),
    contexts: location.contexts,
    levelScale: location.levelScale ?? null,
    captureInfamy: location.captureInfamy ?? null,
  };
}

function digest(location: Location): string {
  return createHash('sha256')
    .update(canonical(figures(location)))
    .digest('hex')
    .slice(0, 16);
}

/**
 * Taken off the catalogue with types, 2026-10-14. Every line re-pinned 2026-10-18 when `baseDefense`
 * became `weight` (the key is in the digest; no figure moved).
 */
const PINNED: Readonly<Record<string, string>> = {
  // Re-pinned 2026-10-17: Ashfall rework, batches A1 and A2 (every Docks location).
  'neon-docks-tideline': '043b85e9364ad25f',
  'neon-docks-pumphouse': 'a459e6f1daffdcbb',
  'neon-docks-runners': '4acce9184d4b5553',
  'neon-docks-galley': '3cdcf17f60844a72',
  'neon-docks-barges': '04c490f2089cbbba',
  'neon-docks-cranegate': 'c41e74476e5112e8',
  'neon-docks-chandler': '50a4394900fea5f8',
  // Re-pinned 2026-10-17: Ashfall rework, batch A3 (the Press House, the Breaker's Yard, Toolhouse
  // Pawn and the Slag Bowl).
  'steelbelt-press': '783ee7e9fcb13e10',
  'steelbelt-junkyard': 'e813b9bba031686f',
  'steelbelt-pawn': 'b8c7a561abbd934e',
  'steelbelt-ramp': '2b8b7ce59c8ccf6a',
  // Re-pinned 2026-10-17: Ashfall rework, batch A4 (the Pumps, the Doghouse and the Canteen).
  'steelbelt-pumps': '4eebae4660702b99',
  'steelbelt-kennels': '054424e0a9255787',
  'steelbelt-canteen': 'cab7477d6b72ef24',
  // New in batch A12 (2026-10-23): the Steelbelt's Signal Source, on the watchtower.
  'steelbelt-outpost': '907f3b01693c44ea',
  'chrome-row-courtroom': '7b38822ac298ed87',
  'chrome-row-cathode': 'c48ef819808856e6',
  'chrome-row-overlook': '3008941146fdd747',
  'chrome-row-ferrous': '28f4e904c2a08c69',
  'chrome-row-statue': 'dcbdb70e3f4eb536',
  'chrome-row-regal': '081704aaaad80af5',
  'chrome-row-anvil': '8ae8c9cee8ee329c',
  'chrome-row-coinop': '8b0c2fa75fefd2e5',
  'undergrid-substation': 'ee52ab8ebafc1a27',
  'undergrid-frankenstein': '14467307358566de',
  'undergrid-junction': '0e63e90471fbc2bc',
  'undergrid-camp': '40e8bc973066d8e6',
  'undergrid-customs': 'a3d34162e5786b85',
  'undergrid-depot': 'd36653247ddec1f6',
  'undergrid-lair': '07a72e290ba61eaf',
  'annexes-faculty': 'bd06618e1c947385',
  'annexes-uplink': 'd1a479cb3bd3a2f1',
  'annexes-ward': '9c86501e8bd80e16',
  'annexes-coldrow': '7c5a94377c041f79',
  'annexes-orrery': 'f4b8ed00b4d9ccd8',
  'annexes-umbral': '919502f43d65293c',
  'annexes-scaffold': '9183e7f910d18a1b',
  // Re-pinned 2026-10-17: Ashfall rework, batch A5 (the Intake, the Fieldgate Market, the Berm).
  'glasshouse-fields-intake': 'f09fc2c5c441756f',
  'glasshouse-fields-fieldgate': '57bbe1ac7f9e5504',
  'glasshouse-fields-berm': 'b9bdb9257c0fe4b2',
  'glasshouse-fields-haulers': '02cee1be3c6271ee',
  'glasshouse-fields-ladle': 'e201c19072737e95',
  'glasshouse-fields-fieldchapel': '01ddd83dd848c310',
  'glasshouse-fields-fence': '7d85e2ffcbdba93e',
  'glasshouse-fields-glasshouses': 'ee0dde0ca414ef0c',
  'blacksite-armory': '0a75506e63534cbd',
  'blacksite-outer': '6ced5c85daa9d7cf',
  'blacksite-watchtower': '91ac3498848ff59f',
  'blacksite-pit17': '2e92569bae4f9c35',
  // Re-pinned 2026-10-15, as the Breaker's Yard.
  'blacksite-motorpool': '08b4323c929c7fab',
  'blacksite-drill': '8027a832faad491c',
  'blacksite-blackward': '82606d76eb1ee156',
  'blacksite-pile': 'b26c2e528578f4eb',
  'ccs-uplink': '9a08a5955d0132fe',
  'ccs-armory': '1e9c90c0e0e16273',
  'ccs-household': '3bf11580513e8fe7',
  'ccs-broadcast': 'd8df34a1573a4c55',
  'ccs-ascension': '13d9dd211ac88562',
  'ccs-scaffold': '46f8062e9fb0e154',
  'ccs-martyrs': '68d02c034da11923',
  'ccs-chapel': 'c07171db2eb5c024',
  'coldwater-halt-platform': '6ea10f2b1fdd0fa6',
  'coldwater-halt-market': 'd632ae5867f336ac',
  'coldwater-halt-standpipe': '96c006198a7bebbb',
  'coldwater-halt-kitchens': 'a5d2c089b5613b44',
  'coldwater-halt-fuelling': 'd79e9bacaf2d2379',
  'coldwater-halt-tentrow': '0b146a9e935e074d',
  'coldwater-halt-signal': '333d2bbe59c5d141',
  'ironmouth-halt': '6ea10f2b1fdd0fa6',
  'ironmouth-shafts': 'a9b2d08cb1196fef',
  'ironmouth-arches': 'b84d1cd050636626',
  'ironmouth-shaftnine': 'a24e66c2bc54becf',
  'ironmouth-spoil': '78ae6a75daade1ba',
  'ironmouth-chapel': '4e9991bb0464ae06',
  'ironmouth-lampman': '99df86fae08fd481',
  'marshalling-yards-hump': 'eb98adac9572be1b',
  'marshalling-yards-platformfour': 'b87de6d59c5a8865',
  'marshalling-yards-coalstage': 'd4ab3a572f96d611',
  'marshalling-yards-breakers': '05ea8295b564e08a',
  'marshalling-yards-signalbox': '8519e878dd18af85',
  'marshalling-yards-messroom': 'f42e461538c4f714',
  'marshalling-yards-sheds': '31fc3ffc22a470b6',
  'bonded-row-halt': 'cf05868fe99eaa53',
  'bonded-row-longbond': 'ccff98d150b21d4e',
  'bonded-row-seized': 'de63c9c772fbeec6',
  'bonded-row-rendering': '384ecd2fdb7d65ce',
  'bonded-row-crated': '9bc05bed2a9e2da7',
  'bonded-row-kennels': 'b859b942e23e7a1b',
  'bonded-row-coldstore': '6189c8d2fab7bf0c',
  'bonded-row-ring': '410e008cfe605081',
  'telemetry-hill-uplink': '2e57558c0371ff5a',
  'telemetry-hill-repeater': '5e09eebfc5f09cf1',
  'telemetry-hill-quiet': '96076b5c4b356c0d',
  'telemetry-hill-lodge': '90901fa85e0dadfa',
  'telemetry-hill-dome': '1720f415bba661f6',
  'telemetry-hill-array': 'c0d4697db73d31a2',
  'telemetry-hill-bunkroom': 'fb7f4aac831f981c',
  'viaduct-halt': '04287a270184d66b',
  'viaduct-battery': 'd3f4123615c72a25',
  'viaduct-parapet': '31d7ddfcbf1c5185',
  'viaduct-gantry': 'c71ddf8e866694ef',
  'viaduct-workshop': 'ad7d70f50fa2454b',
  'viaduct-pierworks': '9cdc1d92e539a858',
  'viaduct-sappers': '297ecc73f40658b9',
  'viaduct-camp': '036c86408b3c01c9',
  'last-platform-platform': 'cc03954d1d11d41d',
  'last-platform-customs': '81ba7e7a4e27327f',
  'last-platform-holding': '8566dba06556226a',
  'last-platform-transit': '5668ea8cb8458669',
  'last-platform-armoury': 'f319d5d0fc0819eb',
  'last-platform-stationmaster': '41bb0d48931f0d5a',
  'last-platform-sidings': 'c3e1b074cba450af',
  'last-platform-footbridge': '864171f1ff05e149',
  'blockhouse-officershalt': '559f69f6ab29d7d6',
  'blockhouse-panel': 'ef857c30dce93fe3',
  'blockhouse-chapel': '067adea4e0274fc1',
  'blockhouse-interlocking': '4897f3963a98d69e',
  'blockhouse-records': '5d4356a5aae088e9',
  'blockhouse-parade': 'f3dd74437f2eea04',
  'blockhouse-reactor': '2c81801427752735',
  'blockhouse-towerbox': '862e6b8728a2c5ba',
  'candlemarket-waxstalls': 'd6c82ce4389f572b',
  'candlemarket-hostels': '43630c30d9a1bc4f',
  'candlemarket-chandlery': '05178e047fce024b',
  'candlemarket-plinth': '5a32779ad8718193',
  'candlemarket-nightwatch': 'e1d4a170ba471eea',
  'candlemarket-loft': '95f404c74783d420',
  // The eight Mausoleums re-pinned 2026-10-23: Arca's trait stopped being upgradable, so their
  // price, their notes and their own `unit_slots` ladder all left the digest.
  'candlemarket-tomb': '83e88f114d44df25',
  'gravefields-bonemarket': '1572ab7ac6799230',
  'gravefields-mourners': 'aa684fed5269a651',
  'gravefields-wakehouse': '14228569eb4fe25e',
  'gravefields-mausoleums': '473a6ffeb5988fd8',
  'gravefields-stonecutters': 'b5e5566145a68359',
  'gravefields-cemetery': 'a16c9151c3525d88',
  'bellfounders-clapperworks': 'b477b1a38b7c3ad6',
  'bellfounders-castingpit': '91ccd5138b8d588f',
  'bellfounders-tollingtower': 'ce348e0268965a04',
  'bellfounders-apprentices': '75689ab7032c7774',
  'bellfounders-strawsack': 'a84fcfb74873482f',
  'bellfounders-hammeryard': '36b3bde79d8fe6bd',
  'bellfounders-tomb': 'e4559b5d17c14012',
  'printworks-greatpress': '658768d8656d47c7',
  'printworks-boilerhouse': 'deaca1d89143f0c7',
  'printworks-scriptorium': 'c851173bfd4e4ccb',
  'printworks-pamphletwall': '731f6ef3cf8d78a2',
  'printworks-canteen': 'a0952e3113e2d011',
  'printworks-tunnels': 'e03859beb6b3d045',
  'printworks-tomb': '5543f12a1782676d',
  'saints-rest-dispensary': 'bd9ab55adcb93bf0',
  'saints-rest-infirmary': '511757ad95f3fd3d',
  'saints-rest-shrine': 'b72f70ed4e9cb61d',
  'saints-rest-watchcell': '530ce77abb0555e3',
  'saints-rest-yard': '76596bfa9aaedf7c',
  'saints-rest-wellhouse': '7c442d9529603b08',
  'saints-rest-inn': '157ec7b15d7ffa1a',
  'saints-rest-tomb': 'e4e4f5367758457b',
  'bloodstone-bountywall': '764095f24c81cc6b',
  'bloodstone-redlantern': 'a2d10c5afe1b05a1',
  'bloodstone-hiringhall': 'ab6e2955543e6b2a',
  'bloodstone-stage': '0cbb3a8958732241',
  'bloodstone-chopshop': 'e86da757fa72f388',
  'bloodstone-trophyhall': '4e7b78086e7fb818',
  'bloodstone-tomb': 'fa6e545efd317a2a',
  'cloisters-lab': 'b055ba1f66842ab1',
  'cloisters-chapter': 'ad7ad3b0bd9bf513',
  'cloisters-novitiate': 'ada43c756b97d164',
  'cloisters-coldvault': '689dadba6b0dc99b',
  'cloisters-choirloft': 'db394caa88e06eea',
  'cloisters-wall': '0e5cd1a40a28651f',
  'cloisters-tomb': 'b3ecc46b0458a1d2',
  'nave-choir': '284348352a2c0077',
  'nave-rosewindow': '09ed950eb81027a6',
  'nave-undercroft': '2e4177c75c6fd3ed',
  'nave-plate': '9c4c93d09740e13c',
  'nave-courtofarms': 'f91e46aeceee6698',
  'nave-close': '5d152859db68502f',
  'nave-tomb': 'abe3d3f1403cc7ca',
};

/** Every location that opened a unit with types, and what it opened (kind, door and place). */
const OPENED: Readonly<Record<string, readonly string[]>> = {
  'steelbelt-kennels': ['cyber_dogs'],
  // The Abomination is Frankenstein's Lab's alone, and the Ash Walkers need the Junction (2026-10-19).
  'undergrid-frankenstein': ['the_abomination'],
  'undergrid-junction': ['ash_walkers'],
  'annexes-ward': ['the_twins'],
  'annexes-umbral': ['ghosts'],
  'blacksite-outer': ['ironsides'],
  // The Junkyard's alone since 2026-10-19; the scaffolds open nothing.
  'steelbelt-junkyard': ['the_colossus'],
  'marshalling-yards-signalbox': ['snipers'],
  'marshalling-yards-messroom': ['breakers'],
  // The Mess Room's twin since the Ashfall rework (2026-10-17).
  'glasshouse-fields-ladle': ['breakers'],
  'bonded-row-kennels': ['cyber_dogs'],
  'bonded-row-ring': ['the_geppetto'],
  'telemetry-hill-repeater': ['kite_crews'],
  'telemetry-hill-dome': ['the_cartographer'],
  'blacksite-blackward': ['hollow_men'],
  // The door clause's other way in, listed since batch A12 (2026-10-23).
  'ccs-ascension': ['juggernauts'],
  'candlemarket-tomb': ['death_cloaks'],
  'gravefields-mausoleums': ['death_cloaks'],
  'bellfounders-tomb': ['death_cloaks'],
  'printworks-tomb': ['death_cloaks'],
  'saints-rest-tomb': ['death_cloaks'],
  'bloodstone-tomb': ['death_cloaks'],
  'cloisters-tomb': ['death_cloaks'],
  'nave-tomb': ['death_cloaks'],
  // Ashfall's Signal Sources open the Cyphon (batch A12, 2026-10-23).
  'neon-docks-cranegate': ['cyphon'],
  'steelbelt-outpost': ['cyphon'],
  'glasshouse-fields-berm': ['cyphon'],
  'annexes-scaffold': ['cyphon'],
  'chrome-row-cathode': ['cyphon'],
  'blacksite-watchtower': ['cyphon'],
  'undergrid-lair': ['cyphon'],
  'ccs-broadcast': ['cyphon'],
};

/**
 * Who could satisfy each location clause with types: per unit, per clause, the locations of the
 * kind that still counted for kind gates (`KIND_GATES_DROPPED` folded in), plus a named place.
 */
const REACHED_BY: Readonly<Record<string, readonly (readonly string[])[]>> = {
  cyber_dogs: [['bonded-row-kennels', 'steelbelt-kennels']],
  // The Quiet Ward trains the Twins alone since 2026-10-19.
  juggernauts: [['ccs-ascension']],
  // No ground of its own since 2026-10-19: pending an area in the fourth city.
  the_specter: [[]],
  // The Twins are the Quiet Ward's by name since 2026-10-19: a place, not a location clause.
  // No ground of her own since the Hauler Yard stopped opening her (2026-10-17): pending an area.
  the_loose_end: [[]],
  death_cloaks: [
    [
      'bellfounders-tomb',
      'bloodstone-tomb',
      'candlemarket-tomb',
      'cloisters-tomb',
      'gravefields-mausoleums',
      'nave-tomb',
      'printworks-tomb',
      'saints-rest-tomb',
    ],
  ],
  // Any of Ashfall's eight Signal Sources (batch A12, 2026-10-23).
  cyphon: [
    [
      'annexes-scaffold',
      'blacksite-watchtower',
      'ccs-broadcast',
      'chrome-row-cathode',
      'glasshouse-fields-berm',
      'neon-docks-cranegate',
      'steelbelt-outpost',
      'undergrid-lair',
    ],
  ],
};

describe('location types removed, figures kept', () => {
  it('covers the same locations', () => {
    expect(EVERY_LOCATION.map((location) => location.id).sort()).toEqual(
      Object.keys(PINNED).sort(),
    );
  });

  it.each(EVERY_LOCATION.map((location) => [location.id, location] as const))(
    '%s pays, costs and reads exactly as it did',
    (id, location) => {
      expect(digest(location), JSON.stringify(figures(location))).toBe(PINNED[id]);
    },
  );

  it('opens the same units at the same locations', () => {
    const opened: Record<string, string[]> = {};
    for (const location of EVERY_LOCATION) {
      const units = unitsUnlockedByLocation(location.id).map((unit) => unit.id);
      if (units.length > 0) opened[location.id] = units.sort();
    }
    // A door clause's other locations are not "opened by" them on the sheet, as before.
    expect(opened).toEqual(OPENED);
  });

  it('lets exactly the same locations satisfy every location clause', () => {
    const context = (held: string): UnlockContext => ({
      buildings: [],
      heldDoors: new Set(),
      heldPlaces: new Set([held]),
      buildableVehicles: new Set(),
      inventory: {},
      notoriety: 0,
    });
    const reached = Object.fromEntries(
      PLAYER_UNITS.flatMap((unit) => {
        const clauses = unit.requires.filter(
          (need) => need.kind === 'location' || (need.kind === 'door' && need.orLocationIds),
        );
        if (clauses.length === 0) return [];
        return [
          [
            unit.id,
            clauses.map((need) =>
              EVERY_LOCATION.filter((location) => requirementMet(need, context(location.id)))
                .map((location) => location.id)
                .sort(),
            ),
          ],
        ];
      }),
    );
    expect(reached).toEqual(REACHED_BY);
  });
});

describe('a clause that names its ground', () => {
  it('names up to three places in full, and counts the rest', () => {
    const cloaks = PLAYER_UNITS.find((unit) => unit.id === 'death_cloaks')!;
    const tombs = cloaks.requires.find((need) => need.kind === 'location')!;
    expect(describeRequirement(tombs)).toBe(
      'Hold Chandlers’ Tomb in Candlemarket, or Mausoleums in Gravefields, or one of 6 other places',
    );
    const hounds = PLAYER_UNITS.find((unit) => unit.id === 'cyber_dogs')!;
    expect(describeRequirement(hounds.requires.find((need) => need.kind === 'location')!)).toBe(
      'Hold Kennels in Bonded Row, or Doghouse in Steelbelt',
    );
  });
});
