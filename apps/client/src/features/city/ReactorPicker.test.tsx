import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ReactorPicker } from './ReactorPicker';

/** The Reactor Shed on its own sheet (maintainer, 2026-10-14): guarded first, the lock on hover. */

const NOW = new Date('2026-10-14T12:00:00Z');
const later = new Date(NOW.getTime() + 5 * 3600 * 1000).toISOString();
const OPTIONS = [
  { id: 'razors', name: 'Razors' },
  { id: 'wardens', name: 'Wardens' },
];

const withQueries = (children: ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('the Reactor Shed’s choice', () => {
  it('says who is Radioactive, and asks for a pick before it will choose', () => {
    render(
      withQueries(
        <ReactorPicker
          reactor={{ purpose: 'radioactive', unitId: 'razors', changesAt: null, options: OPTIONS }}
          mine
          now={NOW}
          baseId="b1"
          districtId="blockhouse"
          locationId="blockhouse-reactor"
        />,
      ),
    );
    expect(screen.getByTestId('reactor-state-blockhouse-reactor')).toHaveTextContent(
      'Radioactive: Razors',
    );
    const button = screen.getByTestId('reactor-choose-blockhouse-reactor');
    expect(button).toBeDisabled();
    expect(button.getAttribute('data-refusal')).toBe('Choose a unit first');
  });

  it('is greyed with the time left while the choice is locked', () => {
    render(
      withQueries(
        <ReactorPicker
          reactor={{ purpose: 'radioactive', unitId: 'razors', changesAt: later, options: OPTIONS }}
          mine
          now={NOW}
          baseId="b1"
          districtId="blockhouse"
          locationId="blockhouse-reactor"
        />,
      ),
    );
    fireEvent.click(screen.getByTestId('reactor-unit-blockhouse-reactor'));
    fireEvent.click(screen.getByText('Wardens'));
    const button = screen.getByTestId('reactor-choose-blockhouse-reactor');
    expect(button).toBeDisabled();
    expect(button.getAttribute('data-refusal')).toMatch(/Locked, 5h/);
  });

  it('shows a visitor the choice and no control', () => {
    render(
      withQueries(
        <ReactorPicker
          reactor={{ purpose: 'radioactive', unitId: null, changesAt: null, options: [] }}
          mine={false}
          now={NOW}
          baseId="b1"
          districtId="blockhouse"
          locationId="blockhouse-reactor"
        />,
      ),
    );
    expect(screen.getByTestId('reactor-state-blockhouse-reactor')).toHaveTextContent(
      'Nobody is Radioactive yet',
    );
    expect(screen.queryByTestId('reactor-choose-blockhouse-reactor')).toBeNull();
  });
});

/** The Shift Canteen names its Rabble on the same picker (Ashfall rework, 2026-10-17). */
describe('the Shift Canteen’s choice', () => {
  it('says who is fed, in the canteen’s words, and refuses the unit already fed', () => {
    render(
      withQueries(
        <ReactorPicker
          reactor={{
            purpose: 'canteen',
            unitId: 'razors',
            changesAt: null,
            options: [{ id: 'razors', name: 'Razors' }],
          }}
          mine
          now={NOW}
          baseId="b1"
          districtId="steelbelt"
          locationId="steelbelt-canteen"
        />,
      ),
    );
    expect(screen.getByTestId('reactor-state-steelbelt-canteen')).toHaveTextContent(
      'Fed at the canteen: Razors',
    );
    expect(screen.queryByText(/Radioactive/)).toBeNull();
    fireEvent.click(screen.getByTestId('reactor-unit-steelbelt-canteen'));
    fireEvent.click(screen.getAllByText('Razors').at(-1)!);
    const button = screen.getByTestId('reactor-choose-steelbelt-canteen');
    expect(button).toHaveTextContent('Feed them');
    expect(button.getAttribute('data-refusal')).toBe('They are already fed here');
  });
});

describe('the Statue of the Revolutionary’s choice', () => {
  it('names a tier in the statue’s words, says it can change at once, and asks for a tier', () => {
    render(
      withQueries(
        <ReactorPicker
          reactor={{
            purpose: 'tier',
            unitId: 'heavy',
            changesAt: null,
            options: [
              { id: 'rabble', name: 'Rabble' },
              { id: 'heavy', name: 'Heavy' },
            ],
          }}
          mine
          now={NOW}
          baseId="b1"
          districtId="chrome-row"
          locationId="chrome-row-statue"
        />,
      ),
    );
    expect(screen.getByTestId('reactor-state-chrome-row-statue')).toHaveTextContent(
      'It stands for: Heavy',
    );
    expect(screen.getByText(/locked for 12 hours/)).toBeInTheDocument();
    const button = screen.getByTestId('reactor-choose-chrome-row-statue');
    expect(button.getAttribute('data-refusal')).toBe('Choose a tier first');
    fireEvent.click(screen.getByTestId('reactor-unit-chrome-row-statue'));
    fireEvent.click(screen.getByText('Rabble'));
    expect(button).toHaveTextContent('Raise them up');
    expect(button.getAttribute('data-refusal')).toBeNull();
  });
});
