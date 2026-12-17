import { describe, expect, it } from 'vitest';
import { entityIdsIn, hassChanged, onlyHassUnchanged } from '../src/lib/watch';

const st = (s: string) => ({ entity_id: 'x', state: s, attributes: {} });
const base = () => {
  const states: Record<string, any> = { 'light.sala': st('on'), 'sensor.temp': st('21'), 'switch.outro': st('off') };
  return { states, entities: {}, devices: {}, areas: {}, floors: {}, language: 'pt', user: { id: 'u' } } as any;
};

describe('entityIdsIn', () => {
  it('finds existing ids in config, templates and results', () => {
    const h = base();
    const ids = entityIdsIn(h, [{ entity: 'light.sala', info: "{{ states('sensor.temp') }}" }, ['sensor.nao_existe', 'mdi:home']]);
    expect([...ids].sort()).toEqual(['light.sala', 'sensor.temp']);
  });
});

describe('hassChanged', () => {
  it('ignores changes to entities the card does not show', () => {
    const a = base();
    const b = { ...a, states: { ...a.states, 'switch.outro': st('on') } };
    expect(hassChanged(a, b, ['light.sala'])).toBe(false);
    expect(hassChanged(a, b, ['switch.outro'])).toBe(true);
  });
  it('re-renders on registry / language / user changes', () => {
    const a = base();
    expect(hassChanged(a, { ...a, entities: {} }, [])).toBe(true);
    expect(hassChanged(a, { ...a, language: 'en' }, [])).toBe(true);
    expect(hassChanged(undefined, a, [])).toBe(true);
  });
});

describe('onlyHassUnchanged', () => {
  it('only skips when hass alone changed and nothing watched moved', () => {
    const a = base();
    const b = { ...a, states: { ...a.states, 'switch.outro': st('on') } };
    expect(onlyHassUnchanged(new Map([['hass', a]]), b, ['light.sala'])).toBe(true);
    expect(onlyHassUnchanged(new Map<PropertyKey, unknown>([['hass', a], ['_results', []]]), b, ['light.sala'])).toBe(false);
  });
});
