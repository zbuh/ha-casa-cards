import { describe, expect, it } from 'vitest';
import { cssColor } from '../src/lib/color';

describe('cssColor', () => {
  it('maps theme names, triplets and passes the rest through', () => {
    expect(cssColor('amber')).toBe('var(--amber-color)');
    expect(cssColor('34, 211, 238')).toBe('rgb(34, 211, 238)');
    expect(cssColor('#ff0000')).toBe('#ff0000');
    expect(cssColor('var(--energy-solar-color)')).toBe('var(--energy-solar-color)');
    expect(cssColor(undefined, 'x')).toBe('x');
    expect(cssColor('None', 'x')).toBe('x');
  });
});
