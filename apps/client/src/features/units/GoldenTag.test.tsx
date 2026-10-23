import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ModifierTag } from './tags';

/**
 * The Breakers' Breaching, drawn in gold (maintainer, 2026-10-09). Since 2026-10-19 every tag that
 * is not about the ground is gold, so the signature flag only orders it; a ground tag is blue.
 */
describe('a signature modifier', () => {
  const breaching = {
    label: 'Breaching',
    description: 'Hits through the gate.',
    when: 'at a gate',
  };

  it('draws in gold whether or not the sheet marks it, and a ground tag in blue', () => {
    const { rerender } = render(<ModifierTag modifier={{ ...breaching, golden: true }} />);
    const chip = screen.getByText('Breaching');
    expect(chip.getAttribute('data-golden')).toBe('yes');
    expect(chip.getAttribute('data-tone')).toBe('gold');
    expect(chip.className).toContain('text-ember-100');

    rerender(<ModifierTag modifier={breaching} />);
    const plain = screen.getByText('Breaching');
    expect(plain.getAttribute('data-golden')).toBeNull();
    expect(plain.className).toContain('text-ember-100');

    rerender(
      <ModifierTag
        modifier={{ label: 'Urban', description: 'Hits 10% harder.', when: 'x', ground: true }}
      />,
    );
    const urban = screen.getByText('Urban');
    expect(urban.getAttribute('data-tone')).toBe('blue');
    expect(urban.className).toContain('text-hextech-100');
  });
});
