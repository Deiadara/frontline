import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { PowerSwitch } from './PowerSwitch';

/** The Undergrid Substation's switch (maintainer, 2026-10-19), on the lamps' pattern. */

const NOW = new Date('2026-10-19T12:00:00Z');
const withQueries = (children: ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('the Undergrid Substation', () => {
  it('says what switching it off would do, and is greyed while it cools', () => {
    const later = new Date(NOW.getTime() + 3 * 3_600_000).toISOString();
    const { rerender } = render(
      withQueries(
        <PowerSwitch
          power={{ on: true, changesAt: later, tiers: 3, wholeCity: false }}
          now={NOW}
          baseId="b1"
          districtId="undergrid"
          locationId="undergrid-substation"
        />,
      ),
    );
    expect(screen.getByTestId('power-state-undergrid-substation')).toHaveTextContent(
      'The power is on',
    );
    expect(screen.getByTestId('power-undergrid-substation')).toHaveTextContent(
      'every location in the district is at least Dark III, and Cold III on a cold day',
    );
    const button = screen.getByTestId('power-throw-undergrid-substation');
    expect(button).toHaveTextContent('Switch it off');
    expect(button.getAttribute('data-refusal')).toMatch(/3h/);

    rerender(
      withQueries(
        <PowerSwitch
          power={{ on: false, changesAt: null, tiers: 4, wholeCity: true }}
          now={NOW}
          baseId="b1"
          districtId="undergrid"
          locationId="undergrid-substation"
        />,
      ),
    );
    expect(screen.getByTestId('power-undergrid-substation')).toHaveTextContent(
      'At least Dark IV on every location in the city',
    );
    expect(screen.getByTestId('power-throw-undergrid-substation')).toHaveTextContent(
      'Switch it on',
    );
    expect(screen.getByTestId('power-throw-undergrid-substation')).toBeEnabled();
  });
});
