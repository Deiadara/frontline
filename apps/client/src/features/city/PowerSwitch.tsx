import type { LocationView } from '@frontline/shared';
import { Button } from '../../components/ui/Button';
import { PressError } from '../../components/ui/PressError';
import { cn } from '../../lib/cn';
import { useThrowPower } from '../../lib/queries';
import { formatRemaining } from '../base/format';

/*
 * The Undergrid Substation (maintainer, 2026-10-19): the holder switches the city's power on or
 * off, on the generator's own sheet, the way Lampman's Row's lamps are thrown. Refused on the
 * button first (greyed, the wait on hover); what slips past is a `PressError` beside it.
 */

const HEADING = 'font-display text-[11px] uppercase tracking-[0.16em] text-brass-300';
const NOTE = 'font-body text-[12px] leading-relaxed text-ink-200';
const NUMERALS = ['I', 'II', 'III', 'IV'];

export function PowerSwitch({
  power,
  now,
  baseId,
  districtId,
  locationId,
}: {
  power: NonNullable<LocationView['power']>;
  now: Date;
  baseId: string | undefined;
  districtId: string;
  locationId: string;
}) {
  const throwPower = useThrowPower(baseId, districtId);
  const waitMs = power.changesAt === null ? 0 : Date.parse(power.changesAt) - now.getTime();
  const refusal =
    waitMs > 0 ? `Switched recently, ${formatRemaining(waitMs)} before it switches again` : null;
  const where = power.wholeCity ? 'every location in the city' : 'every location in the district';
  const tier = NUMERALS[power.tiers - 1] ?? 'IV';
  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-sm border border-brass-500/30 bg-brass-300/5 p-2.5"
      data-testid={`power-${locationId}`}
    >
      <span className={HEADING} data-testid={`power-state-${locationId}`}>
        {power.on ? 'The power is on' : 'The power is off'}
      </span>
      <p className={cn(NOTE, 'min-w-0 flex-1')}>
        {power.on
          ? `Nothing changes while it runs. Switch it off and ${where} is at least Dark ${tier}, and Cold ${tier} on a cold day.`
          : `At least Dark ${tier} on ${where}, and Cold ${tier} on a cold day. Switch it on and the ground is its own again.`}
      </p>
      <Button
        size="sm"
        refusal={refusal}
        disabled={throwPower.isPending}
        data-testid={`power-throw-${locationId}`}
        onClick={() => throwPower.mutate({ locationId, on: !power.on })}
      >
        {throwPower.isPending ? 'Switching…' : power.on ? 'Switch it off' : 'Switch it on'}
      </Button>
      {throwPower.error && (
        <PressError onDismiss={throwPower.reset}>{throwPower.error.message}</PressError>
      )}
    </div>
  );
}
