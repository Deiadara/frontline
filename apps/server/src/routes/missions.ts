import { randomUUID } from 'node:crypto';
import {
  chairPassiveOf,
  MISSION_FORCE_REFUSAL_TEXT,
  removeFleet,
  districtsOfCity,
  LEADER_HOLD_MESSAGES,
  LaunchMissionRequestSchema,
  MISC_AREA_ID,
  missionDealer,
  RecallMissionRequestSchema,
  areaIsOpen,
  canRecall,
  isMissionDue,
  concurrentMissionSlots,
  findDistrict,
  missionSpeedPercentIn,
  findMissionTemplate,
  FightLeaderQuoteRequestSchema,
  type FightLeaderQuoteResponse,
  missionForceRefusal,
  boardIsAutomated,
  type Base,
  type Fleet,
  type LaunchMissionResponse,
  type LevelUp,
  type Mission,
  type MissionForceRefusal,
  type MissionRoad,
  type MissionsResponse,
  HOME_LOCKED_TEXT,
} from '@frontline/shared';
import type { FastifyInstance } from 'fastify';
import { removeForce } from '../battle/forces.js';
import { AppError, parseBody, type ErrorCode } from '../errors.js';
import { areaStatesFor, projectAreas } from '../missions/board.js';
import { leadersFor, liftedBenchFor, runLedBy } from '../missions/leaders.js';
import { launchMission } from '../missions/launch.js';
import { namedCard } from '../missions/dealt.js';
import { chairOf, fightChanceFor, rankFightLeaders } from '../missions/fight-leaders.js';
import { standingEffectsFor } from '../crew/standing.js';
import { citiesFor, homeCityOf } from '../city/stakes.js';
import { officerDuty } from '../crew/duty.js';
import { settleAndResolveMissions } from '../missions/resolve.js';
import { missionXpBonusPercent, takeLevelUp } from '../progression/award.js';
import { goldenPercentFor } from '../missions/golden.js';
import { specialTermsFor } from '../missions/special.js';
import type { StoredMission } from '../db/repos/missions.js';
import { rampFor } from '../missions/pricing.js';
import { placeLocked } from '../battle/lock.js';
import { settledOwnBase } from './own-base.js';

/** Why a crew cannot go, in the player's words. */
const FORCE_ERRORS: Record<MissionForceRefusal, { code: ErrorCode; message: string }> = {
  no_force: { code: 'NO_FORCE', message: MISSION_FORCE_REFUSAL_TEXT.no_force },
  not_enough_units: { code: 'NO_FORCE', message: MISSION_FORCE_REFUSAL_TEXT.not_enough_units },
  needs_fighters: { code: 'MISSION_REFUSED', message: MISSION_FORCE_REFUSAL_TEXT.needs_fighters },
};

/** The caller's own base: a player runs missions from their one base or from nowhere. */
function requireOwnBase(app: FastifyInstance, ownerId: string): Base {
  const base = app.repos.bases.findByOwnerId(ownerId);
  if (!base) {
    throw new AppError('NO_BASE', 'You do not have a base yet');
  }
  return base;
}

/**
 * How many crews may be out at once: the level's grant, plus what research has opened (§E, the
 * Cartographer's tenth rung). Read through the standing fold so every door research opens comes
 * through the one seam.
 */
function missionSlotsFor(app: FastifyInstance, base: Base, now: Date): number {
  return (
    concurrentMissionSlots(base.level) + standingEffectsFor(app.repos, base, now).missionSlotsFlat
  );
}

/**
 * Whose boards this request is reading (maintainer, 2026-10-07).
 *
 * "You can only do missions in your starting city", so there is one answer and no parameter:
 * whichever city the crew's home district is in. It was the access model the Bar and the market
 * run on, a crew's own city or any city it holds ground in, and a crew with a plot in Terminus
 * read Terminus boards. Ground in a second city is ground to walk to and fight over now, not a
 * place anybody there hires.
 *
 * A `?city=` on the request is ignored rather than refused. It is not a wrong answer to give, the
 * way it would be for the Bar: there is only one board set in the game for a given crew, so a
 * request naming another city is asking for something that no longer exists, and answering with
 * the board that does, saying which it is (`MissionsResponse.cityId`), leaves a tab left open on
 * an older build working instead of broken.
 */
function boardCity(base: Base): string {
  return homeCityOf(base);
}

/**
 * A run as the client is shown it: without the page it may be carrying (maintainer, 2026-09-28).
 *
 * The offer stopped naming the prize so a player could not shop the board for it, and the row
 * still carried it. The launch answers with the row and every read of the board lists it, so a
 * player could launch, read the answer, call the crew back inside the window when it said
 * nothing, and try the next card. What a run found is `pageWon`, written on arrival; nothing on
 * the client reads the prize itself.
 */
function onTheWire(mission: Mission): Mission {
  return { ...mission, pagePrize: null };
}

/**
 * The history page, with every run still out added to it.
 *
 * The page is the newest `MISSION_HISTORY_LIMIT` launches, so a day-long job with two hundred short
 * ones launched after it is off the page while it is still out, and the screen works out what is
 * running (the in-flight rows, the recall, "every crew is out") from this list.
 */
function historyWithRunning(
  history: readonly StoredMission[],
  running: readonly StoredMission[],
): Mission[] {
  const shown = new Set(history.map((entry) => entry.mission.id));
  return [...history, ...running.filter((entry) => !shown.has(entry.mission.id))].map((entry) =>
    onTheWire(entry.mission),
  );
}

/**
 * The crew's own cuts off the road to a job, off the same fold and with the same clamps the launch
 * spends them with, so the send dialog's round trip is the one the run keeps (`MissionRoadSchema`).
 */
function missionRoad(app: FastifyInstance, base: Base, now: Date): MissionRoad {
  const effects = standingEffectsFor(app.repos, base, now);
  return {
    // With the road cut that pays on jobs in one city (the Bricked Arches), read for the crew's
    // own city: every board it is shown is there and the launch refuses work anywhere else, so
    // this is the figure `launchMission` adds for every card the dialog can send.
    travelSpeedPercent:
      Math.max(0, effects.travelSpeedPercent) +
      (effects.missionTravelPercentByCity[boardCity(base)] ?? 0),
    unitSpeedPercent: effects.unitSpeedPercent,
    baseCutPercent: chairPassiveOf(effects, 'cartographer', 'travel_time'),
    vehicleCapacityPercent: effects.vehicleCapacityPercent,
    vehicleSpeedPercent: effects.vehicleSpeedPercent,
  };
}

export function registerMissionRoutes(app: FastifyInstance): void {
  app.get('/missions', { preHandler: app.authenticate }, (request): MissionsResponse => {
    const now = new Date();
    const own = requireOwnBase(app, request.currentUser.id);
    // In a transaction, the way the world clock runs it: the settle marks a run resolved before it
    // pays, so a write failing halfway left a crew marked home with its units and its haul gone.
    const settlement = settleAndResolveMissions(app.repos, own, now);
    // Whatever this crew is owed, including a level the *world clock* banked while nobody was
    // looking: `takeLevelUp` reads the durable marker and clears it (migration 0083). Read off the
    // marker rather than off `settlement.levelUp`, so a threshold the clock crossed at 03:00 is
    // announced here rather than lost.
    const cityId = boardCity(settlement.base);
    const levelUp = takeLevelUp(app.repos, settlement.base.id);

    const stored = app.repos.missions.listByBaseId(settlement.base.id);
    // The runs still out, off their own query rather than off the history page above. That page is
    // the newest `MISSION_HISTORY_LIMIT` rows, so a day-long job with two hundred short ones
    // launched after it falls off the end of it: the bench would call its leader free while the
    // launch refuses them, and the area would offer work a crew is already in.
    const active = app.repos.missions.listActiveByBaseId(settlement.base.id);

    return {
      // Which city this board belongs to, which since 2026-10-07 is always the crew's own. `cities`
      // is the door list the Bar, the market and the back room share (`useCityDoor` on the client
      // learns it from whichever room answered first), kept on this payload because the board is
      // the most frequently polled read in the game and the list is free to carry.
      cityId,
      cities: citiesFor(app.repos, settlement.base),
      leaders: leadersFor({
        repos: app.repos,
        base: settlement.base,
        overseer: request.currentUser.overseerId
          ? app.repos.overseers.findById(request.currentUser.overseerId)
          : undefined,
        active,
        now,
      }),
      level: settlement.base.level,
      missions: historyWithRunning(stored, active),
      justResolved: settlement.resolved.map(onTheWire),
      resources: settlement.base.resources,
      activeLimit: missionSlotsFor(app, settlement.base, now),
      xpBonusPercent: missionXpBonusPercent(app.repos, settlement.base),
      homeLocked: placeLocked(app.repos, settlement.base, { kind: 'district' }, now),
      // The card quotes what the launch will freeze. Read from the same fold `POST /missions`
      // reads: a Smuggler's Tunnel shortens the clock and the crew's own fixer widens the cut, and
      // both used to be invisible to the board and frozen onto the run.
      areas: projectAreas(
        districtsOfCity(cityId),
        areaStatesFor(app.repos, settlement.base),
        active,
        settlement.base,
        now,
        (({
          missionSpeedPercent,
          missionSpeedPercentByDistrict,
          missionSpeedPercentByCity,
          missionSpoilsPercent,
          missionSpoilsPercentByCity,
          missionCapsPercent,
          leadLootPercent,
          goldenJobsByDistrict,
          specialJobPercent,
          specialJobLevel,
        }) => ({
          speedPercent: missionSpeedPercent,
          districtSpeedPercent: missionSpeedPercentByDistrict,
          citySpeedPercent: missionSpeedPercentByCity,
          spoilsPercent: missionSpoilsPercent,
          citySpoilsPercent: missionSpoilsPercentByCity,
          capsPercent: missionCapsPercent,
          leadLootPercent,
          goldenJobs: goldenJobsByDistrict,
          // The Annexe Uplink's finds on the Miscellaneous board (`missions/special.ts`).
          uplink: { specialJobPercent, specialJobLevel },
          xpBonusPercent: missionXpBonusPercent(app.repos, settlement.base),
          // The opening band, which shortens the first runs and pays the premium that keeps them
          // worth taking (`missions.ramp.ts`).
          ramp: rampFor(app.repos, settlement.base),
        }))(standingEffectsFor(app.repos, settlement.base, now)),
      ),
      road: missionRoad(app, settlement.base, now),
      army: settlement.base.army,
      serverNow: now.toISOString(),
      levelUp,
    };
  });

  app.post('/missions', { preHandler: app.authenticate }, (request): LaunchMissionResponse => {
    const { templateId, areaId, boardKey, grade, force, leaderId, vehicles } = parseBody(
      LaunchMissionRequestSchema,
      request.body,
    );
    const template = findMissionTemplate(templateId);
    if (!template) {
      throw new AppError('NOT_FOUND', 'That mission is not on the board');
    }
    const now = new Date();
    /*
     * Exactly the card the player read, or nothing (`namedCard`, maintainer 2026-09-29).
     *
     * The request names the board's key and the grade off the offer. A district's board turns
     * over at midnight, Athens, and `misc` hourly, so a tab left open is posting a card that is
     * no longer on the wall; the misc board's previous slot stays good, for a card read at 10:59
     * and sent at 11:00.
     *
     * Dealt at the crew's level before the settle, which is the board the player was reading: a
     * level banked by this very request must not swap the card they pressed for another one. The
     * board a level below stays open as well, announced or not (maintainer, 2026-09-29: "always
     * allow previous"), for a tab still showing the board from before a level-up.
     */
    const own = requireOwnBase(app, request.currentUser.id);
    const dealt = namedCard({
      areaId,
      templateId,
      boardKey,
      grade,
      level: own.level,
      now,
      dealer: missionDealer(own),
    });
    if (dealt === null) {
      throw new AppError('NOT_FOUND', 'That job is not on offer there');
    }

    /*
     * Who is leading it (maintainer, 2026-09-10).
     *
     * Naming somebody who is not on this crew's bench is a 404. Every run has a leader
     * (maintainer, 2026-09-28), and the Overseer is always on the bench, so a request with nobody
     * valid in it is a stale tab or a typo rather than a choice.
     *
     * This half is checked *before* the settle so a doomed request never banks one (MOU-280): the
     * settle's level-up can only be announced by the response that caused it, and this one is an
     * error envelope. It reads `base.commanders` and the Overseer, neither of which a settlement
     * touches, so hoisting it changes no answer. Whether that leader is *free* cannot follow it
     * up: the crew they are out with may be walking through the gate on this very request.
     */
    const overseer = request.currentUser.overseerId
      ? app.repos.overseers.findById(request.currentUser.overseerId)
      : undefined;
    if (!liftedBenchFor(app.repos, own, overseer, now).some((one) => one.id === leaderId)) {
      throw new AppError('NOT_FOUND', 'Nobody on your bench by that id');
    }

    // Settle first: a mission that came home while the player was reading the board frees a slot
    // they should be allowed to use on this very request.
    const { base } = settleAndResolveMissions(app.repos, own, now);
    /*
     * The leader as the settled crew fields them, lifted sheet and all (`benchFor`). Read after the
     * settle because the board quoted its odds off a settled crew too: a Lab rung that finished in
     * this settle lifts the sheet the odds are frozen on exactly as it lifted the one on screen.
     */
    // Drained here, before any refusal below, because every exit from this handler carries it.
    const levelUp = takeLevelUp(app.repos, base.id);
    const leader = liftedBenchFor(app.repos, base, overseer, now).find(
      (candidate) => candidate.id === leaderId,
    );
    if (!leader) {
      throw new AppError('NOT_FOUND', 'Nobody on your bench by that id', levelUp);
    }
    // The active runs, not the whole history filtered down to them: the repo has a query for this
    // and the launch path was loading a month of finished work to count what is out.
    const active = app.repos.missions.listActiveByBaseId(base.id);

    // One job at a time, for the Overseer as much as for an officer: a person who is out is out.
    // Read off the runs the settle left active, so the leader who just came home is free again.
    if (runLedBy(leader, active) !== null) {
      throw new AppError('MISSION_REFUSED', `${leader.name} ${LEADER_HOLD_MESSAGES.run}`, levelUp);
    }
    /*
     * §D4 and the rest of what can hold an officer: injured, leading a declared fight, or on the
     * bench. Refused, because the player picked a person. The Overseer answers to none of it: they are the player, not an employee.
     *
     * Below the settle with the rule above, and for the same reason: `officerDuty` reads the
     * crew's active runs too, so hoisted it would hold an officer whose run has just landed.
     */
    const officer =
      leader.kind === 'officer' ? base.commanders.find((held) => held.id === leader.id) : undefined;
    const duty = officer ? officerDuty(app.repos, base, officer, now) : null;
    if (officer && duty !== null) {
      throw new AppError(
        'MISSION_REFUSED',
        `${officer.name} ${LEADER_HOLD_MESSAGES[duty.held]}`,
        levelUp,
      );
    }

    if (active.length >= missionSlotsFor(app, base, now)) {
      throw new AppError(
        'MISSIONS_AT_CAPACITY',
        'Every crew you have is already out on a mission',
        levelUp,
      );
    }
    // One job per area at a time: taking one closes the other two until that crew is home. It is
    // what makes a district a commitment rather than a queue, and it is why the concurrency limit
    // above is not the whole rule.
    if (active.some((entry) => entry.mission.areaId === areaId)) {
      throw new AppError('MISSION_REFUSED', 'You already have a crew working that area', levelUp);
    }
    /*
     * §A4: a district's work is for the crew that holds it end to end (maintainer, 2026-10-07),
     * in its own city, which is the same rule the board draws with (`areaIsOpen`, and the city is
     * the enumeration's). Checked here as well as there because the screen is not the only way to
     * post: a crew that lost a plot while its tab was open still has yesterday's card on it.
     */
    if (areaId !== MISC_AREA_ID) {
      const cityId = boardCity(base);
      const district = findDistrict(areaId);
      // Worded without a possessive: the plot may be the reader's own, and "somebody's plot" read
      // oddly against a player's own hideout.
      if (district?.kind !== 'contested') {
        throw new AppError(
          'MISSION_REFUSED',
          'Nobody hires a crew on a plot. That is somewhere people live, not ground with work in it',
          levelUp,
        );
      }
      // The home city and nowhere else. Said before the whole-district refusal below, because a
      // crew holding every plot of a Terminus district would otherwise read "take the rest of it"
      // about ground it has already taken.
      if (district.cityId !== cityId) {
        throw new AppError(
          'MISSION_REFUSED',
          'Nobody out there is hiring. Work is offered in your own city',
          levelUp,
        );
      }
      const state = areaStatesFor(app.repos, base).get(areaId);
      if (!state || !areaIsOpen(district, state)) {
        throw new AppError(
          'MISSION_REFUSED',
          'Nobody there hires a crew that does not hold the district. Take the rest of it first',
          levelUp,
        );
      }
    }

    // Read once: two calls would be two settles of the same effects.
    const book = standingEffectsFor(app.repos, base, now);
    // §A5: who is going. Checked against the roster as the settle left it, so a crew that walked
    // back through the gate on this very request can be sent straight out again. The crew's line
    // rules come with it: under `carriers_fight` a porter is somebody who can fight.
    const forceRefusal = missionForceRefusal(force, base.army, template.kind, book);
    if (forceRefusal) {
      const { code, message } = FORCE_ERRORS[forceRefusal];
      throw new AppError(code, message, levelUp);
    }

    /*
     * §C2b: while any standing order is on, the board is the Right Hand's.
     *
     * The maintainer's rule is the strong one: not "the slots it is holding" but the whole board,
     * so the state a player is in is one sentence rather than a count they cannot see. Refused
     * here rather than hidden on the screen, because the screen is not the only way to post.
     */
    if (boardIsAutomated(app.repos.automations.forBase(base.id))) {
      throw new AppError(
        'MISSION_REFUSED',
        'Your Right Hand has the board. Switch the automation off to send a crew yourself',
        levelUp,
      );
    }

    /*
     * The party leaves from home, and nothing leaves home in the last hour before a raid on it
     * (`battle/lock.ts`, maintainer 2026-09-28): the district army is what that raid meets.
     */
    if (placeLocked(app.repos, base, { kind: 'district' }, now)) {
      throw new AppError('MISSION_REFUSED', HOME_LOCKED_TEXT, levelUp);
    }

    // §C3: the machines leave the yard with the crew, checked like the force above.
    refuseVehiclesNotHeld(base, vehicles, levelUp);

    const stored = launchMission({
      id: randomUUID(),
      base,
      template,
      areaId,
      // The Bounty Wall's premium, frozen with the rest of the card's terms (`golden.ts`).
      goldenPercent: goldenPercentFor(book, areaId, boardKey, template),
      // ...and the Annexe Uplink's find, if this card is one (`special.ts`).
      special: specialTermsFor(book, base.id, areaId, boardKey, template.id),
      // A fight's chance is what the practice fights say this leader is worth with this force
      // (`fight-leaders.ts`), frozen for the report; a plain job keeps its attribute grade.
      ...(template.kind === 'battle'
        ? {
            fightChance: fightChanceFor({
              base,
              template,
              grade,
              force,
              vehicles: vehicles ?? {},
              leader,
              effects: book,
            }),
          }
        : {}),
      // The grade this card was dealt: the odds, what a fight fields, the clock and the pay, frozen
      // with everything else the card promised.
      grade,
      force,
      vehicles,
      now,
      leader,
      // The band this crew is in, read before the run goes out and frozen on the row with the
      // clock and the pay it decides (`missions.ramp.ts`).
      ramp: rampFor(app.repos, base),
      admin: app.config.admin,
      // §A4/§E: the ground this crew holds takes time off the road (the Smuggler's Tunnel), and
      // the people on the books take a bigger cut of what the job pays. Read once: two calls would
      // be two settles of the same effects.
      /*
       * §D5: an officer's leading perks pay on a run they are actually on, and the two of them are
       * spent on **different** clocks.
       *
       * This used to hand `leading(...)` straight to the launch, which folds `leadArrivalPercent`
       * into `missionSpeedPercent`, and the launch priced the pay off that. `rewardScale` is
       * monotonic in the minutes, so a crew that sent their Short Way officer finished sooner and
       * was paid less than the card had quoted them: the §A4 bug `offerFor` was written against,
       * one channel along. The arrival cut goes to the running clock alone (`leadSpeedPercent`) and
       * the loot cut goes to the take, which is where a player would look for each of them.
       */
      ...(({
        missionSpeedPercent,
        missionSpeedPercentByDistrict,
        missionSpeedPercentByCity,
        missionSpoilsPercent,
        missionSpoilsPercentByCity,
        missionTravelPercentByCity,
        leadLootPercent,
        leadArrivalPercent,
        unitSpeedPercent,
        travelSpeedPercent,
        vehicleCapacityPercent,
        vehicleSpeedPercent,
        chairPoints,
      }) => ({
        // A district-scoped cut pays on that board alone.
        missionSpeedPercent: missionSpeedPercentIn(
          { missionSpeedPercent, missionSpeedPercentByDistrict, missionSpeedPercentByCity },
          areaId,
          base.districtId,
        ),
        // §C3: every walk in the game reads these, and a mission's road is a walk (maintainer,
        // 2026-09-23). Off the **unled** fold, so the leader's own Short Way is not counted twice:
        // `leading()` folds `leadArrivalPercent` into this channel, and it is spent separately
        // below as `leadSpeedPercent`.
        travelSpeedPercent,
        // The Cartographer's cut off the road's base (maintainer, 2026-10-04).
        roadBaseCutPercent: chairPassiveOf({ chairPoints }, 'cartographer', 'travel_time'),
        leadSpeedPercent: officer ? leadArrivalPercent : 0,
        missionSpoilsPercent: missionSpoilsPercent + (officer ? leadLootPercent : 0),
        missionSpoilsPercentByCity,
        missionTravelPercentByCity,
        // §C3: the same channel the march reads (`battle/movement.ts`). The Skate Ground says
        // "everything you field moves faster" and the road to a job is a road.
        unitSpeedPercent,
        vehicleCapacityPercent,
        vehicleSpeedPercent,
      }))(book),
    });
    // The row and the roster move together: a crew that is out is a crew that is not at home to
    // defend the district, and a split between these two would let the same people do both.
    app.db.transaction(() => {
      app.repos.missions.insert(stored);
      app.repos.bases.updateArmy(base.id, removeForce(base.army, force), base.musterQueue);
      // The yard empties with the roster, and for the same reason: a machine that is out on a run
      // is not in the yard to be sent to a fight.
      app.repos.bases.updateFleet(base.id, removeFleet(base.fleet, vehicles));
    })();
    // The settle above is the only place this level-up is ever reported: the next `GET /missions`
    // re-resolves nothing, so dropping it here loses it outright rather than deferring it.
    return { mission: onTheWire(stored.mission), serverNow: now.toISOString(), levelUp };
  });

  /**
   * §E: turn a crew around.
   *
   * Not a cancel: the mission stays on the books and still settles, it just settles as a failure
   * with nothing in the bag. The clock is not rewritten either: `recalledAt` is recorded and the
   * return leg is derived from it, so the report afterwards can still say how long the run was
   * meant to take and how far they got before the order reached them.
   */
  /**
   * Who should lead a fight, for the force the player is filling in (maintainer, 2026-09-28).
   *
   * Advice, not a launch: little is refused that the launch would refuse, because the window asks
   * as the force changes and a half-filled party is a fair question. A party bigger than the crew
   * has is the exception (see below).
   * Every leader on the bench is rated, held or not, so the row of somebody out on a run still
   * says what they would be worth; the window keeps its own rule about who can be picked. An
   * officer with no chair is the exception and is not fought at all: they cannot lead until they
   * are seated (maintainer, 2026-09-28), and the chair they would get changes what they are worth.
   */
  app.post(
    '/missions/leaders/quote',
    { preHandler: app.authenticate },
    (request): FightLeaderQuoteResponse => {
      const { templateId, grade, force, vehicles } = parseBody(
        FightLeaderQuoteRequestSchema,
        request.body,
      );
      const template = findMissionTemplate(templateId);
      if (!template) throw new AppError('NOT_FOUND', 'That mission is not on the board');
      if (template.kind !== 'battle') {
        throw new AppError('VALIDATION_ERROR', 'Only a fight is led by whoever wins it');
      }
      const now = new Date();
      const base = settledOwnBase(app, request.currentUser.id, now);
      /*
       * A party the crew could not send is not a question worth fighting out (audit, 2026-09-28).
       *
       * Every candidate is rated over practice fights, and each fight's cost grows with the force,
       * so nothing capping the force let one account ask about ten million of every unit and hold
       * the event loop for seconds a request. Half-filled parties and no fighters yet are still
       * fair questions; more than the roster or the yard holds is not.
       */
      if (missionForceRefusal(force, base.army, template.kind) === 'not_enough_units') {
        const { code, message } = FORCE_ERRORS.not_enough_units;
        throw new AppError(code, message);
      }
      refuseVehiclesNotHeld(base, vehicles ?? {});
      const bench = liftedBenchFor(
        app.repos,
        base,
        request.currentUser.overseerId
          ? app.repos.overseers.findById(request.currentUser.overseerId)
          : undefined,
        now,
      );
      return {
        leaders: rankFightLeaders({
          base,
          template,
          grade,
          force,
          vehicles: vehicles ?? {},
          candidates: bench.filter((one) => one.kind === 'overseer' || chairOf(base, one) !== null),
          effects: standingEffectsFor(app.repos, base, now),
          practice: `practice-leader:${base.id}:${template.id}:${grade}`,
        }),
      };
    },
  );

  app.post('/missions/recall', { preHandler: app.authenticate }, (request): MissionsResponse => {
    const { missionId } = parseBody(RecallMissionRequestSchema, request.body);
    const now = new Date();
    const base = requireOwnBase(app, request.currentUser.id);
    const cityId = boardCity(base);

    return app.db.transaction(() => {
      const stored = app.repos.missions.findById(missionId);
      if (!stored || stored.mission.baseId !== base.id) {
        throw new AppError('NOT_FOUND', 'No mission of yours by that id');
      }
      if (!canRecall(stored.mission, now)) {
        throw new AppError('MISSION_REFUSED', whyNoRecall(stored.mission, now));
      }
      app.repos.missions.markRecalled(missionId, now.toISOString());
      // Settled first, as the read is, so the board this answers with is the board the next read
      // would show: a crew that came home while the order was given frees its slot here.
      const settlement = settleAndResolveMissions(app.repos, base, now);
      const settled = settlement.base;
      const levelUp = takeLevelUp(app.repos, settled.id);
      const all = app.repos.missions.listByBaseId(settled.id);
      // Off its own query, for the reason `GET /missions` gives: the page above is bounded and the
      // runs that are out are not.
      const active = app.repos.missions.listActiveByBaseId(settled.id);
      return {
        // The same two fields the read answers with. A recall does not free the person leading the
        // crew: they are on the road home, and the row stays active until they are through the
        // gate. What has changed here is whoever landed in the settle above.
        leaders: leadersFor({
          repos: app.repos,
          base: settled,
          overseer: request.currentUser.overseerId
            ? app.repos.overseers.findById(request.currentUser.overseerId)
            : undefined,
          active,
          now,
        }),
        level: settled.level,
        cityId,
        cities: citiesFor(app.repos, settled),
        missions: historyWithRunning(all, active),
        justResolved: settlement.resolved.map(onTheWire),
        resources: settled.resources,
        activeLimit: missionSlotsFor(app, settled, now),
        xpBonusPercent: missionXpBonusPercent(app.repos, settled),
        homeLocked: placeLocked(app.repos, settled, { kind: 'district' }, now),
        // The same fold the read prices from. Without it every card was repainted at bare timings
        // and bare pay until the next poll put the crew's tunnel and fixer back on it.
        // The same city the read draws, which since 2026-10-07 is the crew's own and nothing else.
        areas: projectAreas(
          districtsOfCity(cityId),
          areaStatesFor(app.repos, settled),
          active,
          settled,
          now,
          (({
            missionSpeedPercent,
            missionSpeedPercentByDistrict,
            missionSpeedPercentByCity,
            missionSpoilsPercent,
            missionSpoilsPercentByCity,
            missionCapsPercent,
            leadLootPercent,
            goldenJobsByDistrict,
            specialJobPercent,
            specialJobLevel,
          }) => ({
            speedPercent: missionSpeedPercent,
            districtSpeedPercent: missionSpeedPercentByDistrict,
            citySpeedPercent: missionSpeedPercentByCity,
            spoilsPercent: missionSpoilsPercent,
            citySpoilsPercent: missionSpoilsPercentByCity,
            capsPercent: missionCapsPercent,
            leadLootPercent,
            goldenJobs: goldenJobsByDistrict,
            uplink: { specialJobPercent, specialJobLevel },
            xpBonusPercent: missionXpBonusPercent(app.repos, settled),
            ramp: rampFor(app.repos, settled),
          }))(standingEffectsFor(app.repos, settled, now)),
        ),
        road: missionRoad(app, settled, now),
        army: settled.army,
        serverNow: now.toISOString(),
        levelUp,
      };
    })();
  });
}

/**
 * Why a crew cannot be turned round, in the player's words (bug pass, 2026-09-29).
 *
 * Every refusal said "They are already at the gate", and the one a player actually meets is a
 * press in the last second of the window, on a crew that is nowhere near the gate: the window is
 * the first tenth of the run, and the rest of it they are committed. A second press on a crew
 * already walking back read the same way.
 */
function whyNoRecall(mission: Mission, now: Date): string {
  if (mission.status !== 'active' || isMissionDue(mission, now)) {
    return 'They are already at the gate';
  }
  if (mission.recalledAt !== null) return 'They are already on their way back';
  return 'Too late to call them back. They are committed to the job now';
}

/**
 * §C3: the machines named are in the yard, or the request is refused whole.
 *
 * Checked against the yard rather than trusted: a client naming four trucks it does not own would
 * otherwise buy the speed of four trucks. Refused rather than silently trimmed, because a crew that
 * thought it was riding and is walking has made a different decision about a clock it cannot see.
 */
function refuseVehiclesNotHeld(base: Base, vehicles: Fleet, levelUp?: LevelUp): void {
  for (const [id, count] of Object.entries(vehicles)) {
    if ((base.fleet[id as keyof Fleet] ?? 0) < (count ?? 0)) {
      throw new AppError('FORBIDDEN', 'You do not have that many in the yard', levelUp);
    }
  }
}
