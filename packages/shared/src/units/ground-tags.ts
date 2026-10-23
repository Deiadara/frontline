import {
  ENV_LABEL_CATALOG,
  ENV_LABEL_IDS,
  GROUND_AFFINITY_PERCENT,
  type EnvLabelId,
} from '../city/labels.js';
import type { UnitSpec } from './catalog.js';
import {
  COMBAT_CONTEXT_LABELS,
  UNIT_MODIFIERS,
  type UnitModifierId,
  type UnitModifierSpec,
} from './stats.js';

/**
 * The tags on a unit card that read the ground, and the modifier rows every card draws
 * (maintainer, 2026-10-19).
 *
 * One place for the server's roster row and the client's catalogue card, so the two cannot name or
 * colour a tag differently. A ground tag is named exactly as the label or the context it reads
 * (NOISY, URBAN, UNDERGROUND), drawn blue where the unit has the advantage and red where it has
 * the disadvantage, and worth a flat 10% (a tier, for a label). Every other tag is drawn gold.
 */

/** One label a unit reacts to unusually: its advantage, its disadvantage or its immunity. */
export interface GroundAffinityRow {
  id: EnvLabelId;
  label: string;
  /** `+10% per tier`, `-10% per tier`, `Immune`, or both. */
  note: string;
  /** An advantage (blue) rather than a disadvantage (red). */
  good: boolean;
  /** What cancels a disadvantage for the crew's unit, by name, or null. */
  cancelledBy: string | null;
}

/**
 * The labels worth a tag: the ones the sheet has an opinion about, `affinities` and `immuneTo`.
 * Never the stat-driven baseline, which every unit has about every label: thirteen tags would bury
 * the one that matters.
 */
export function groundAffinityRows(
  unit: Pick<UnitSpec, 'affinities' | 'immuneTo'>,
  cancelled: Partial<Record<EnvLabelId, string>> = {},
): GroundAffinityRow[] {
  const rows: GroundAffinityRow[] = [];
  for (const id of ENV_LABEL_IDS) {
    const immune = unit.immuneTo?.includes(id) ?? false;
    const sign = unit.affinities?.[id] ?? 0;
    if (!immune && sign === 0) continue;
    /*
     * Both halves, when a sheet carries both (bug pass, 2026-09-19): `immuneTo` drops the baseline
     * and the affinity still applies, so the colour follows the affinity whenever there is one.
     */
    const rate = `${sign > 0 ? '+' : '-'}${GROUND_AFFINITY_PERCENT}% per tier`;
    rows.push({
      id,
      label: ENV_LABEL_CATALOG[id].name,
      note: sign === 0 ? 'Immune' : immune ? `Immune, ${rate}` : rate,
      good: sign === 0 ? immune : sign > 0,
      // Only a disadvantage can be cancelled: a label a unit is good on does not bite it.
      cancelledBy: sign < 0 ? (cancelled[id] ?? null) : null,
    });
  }
  return rows;
}

/** One modifier as a card draws it. */
export interface ModifierRow {
  label: string;
  description: string;
  when: string;
  /** The sheet's signature (`UnitSpec.goldenModifiers`), drawn first among the gold. */
  golden?: boolean;
  /** A ground-context tag, drawn blue. Absent means a gold tag. */
  ground?: boolean;
}

/** A modifier's row, `II` on its label when two sources hand it over. */
export function modifierRow(
  id: UnitModifierId,
  options: { golden?: boolean; doubled?: boolean } = {},
): ModifierRow {
  const spec: UnitModifierSpec = UNIT_MODIFIERS[id];
  return {
    label: options.doubled === true ? `${spec.label} II` : spec.label,
    description: spec.description,
    // The entry's own clause when it overrides its context's: one modifier does two things.
    when: spec.when ?? COMBAT_CONTEXT_LABELS[spec.context].when,
    ...(options.golden === true ? { golden: true } : {}),
    ...(spec.ground === true ? { ground: true } : {}),
  };
}
