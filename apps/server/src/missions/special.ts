import {
  MISC_AREA_ID,
  SPECIAL_JOB_CHANCE_PERCENT,
  mulberry32,
  seedFrom,
  specialPageRow,
  type TerritoryEffects,
} from '@frontline/shared';

/**
 * The Annexe Uplink's special missions (maintainer, 2026-10-19).
 *
 * Whenever the holder's Miscellaneous board is dealt, each job on it has
 * `SPECIAL_JOB_CHANCE_PERCENT` of being found by the Uplink: marked on the card, paying the
 * Uplink's percent more resources and XP, and sure of a blueprint page the crew does not hold.
 *
 * Rolled off the crew, the board's key and the job, the way the Bounty Wall rolls its gold
 * (`golden.ts`): the same card is special on every read of the same board, the next board rolls
 * afresh, and two crews holding Uplinks in turn do not see the same finds. The terms are frozen
 * on the mission at launch (`Mission.specialPercent`, `specialPageRow`), so losing the Uplink
 * while the crew is out does not re-price the run.
 */

export interface SpecialTerms {
  percent: number;
  pageRow: number;
}

type UplinkEffects = Pick<TerritoryEffects, 'specialJobPercent' | 'specialJobLevel'>;

/** Whether this card is one the Uplink found: the same answer for the same deal. */
export function dealtSpecial(crewId: string, boardKey: string, templateId: string): boolean {
  const roll = mulberry32(
    seedFrom(`deal:${MISC_AREA_ID}:${crewId}:${boardKey}:${templateId}:uplink`),
  )();
  return roll * 100 < SPECIAL_JOB_CHANCE_PERCENT;
}

/** The Uplink's terms on this card, or null: not the Miscellaneous board, no Uplink, or no find. */
export function specialTermsFor(
  effects: UplinkEffects,
  crewId: string,
  areaId: string,
  boardKey: string,
  templateId: string,
): SpecialTerms | null {
  if (areaId !== MISC_AREA_ID || effects.specialJobPercent <= 0) return null;
  if (!dealtSpecial(crewId, boardKey, templateId)) return null;
  return { percent: effects.specialJobPercent, pageRow: specialPageRow(effects.specialJobLevel) };
}

/** A job's XP with the Uplink's find on it, as the card quotes it and the launch freezes it. */
export function specialXp(xp: number, terms: SpecialTerms | null): number {
  return terms === null ? xp : Math.round(xp * (1 + terms.percent / 100));
}
