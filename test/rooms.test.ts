import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, collect, floorIcon, group, type Category } from '../src/lib/rooms-model';
import type { HomeAssistant } from '../src/lib/types';

const st = (entity_id: string, state: string, attributes: Record<string, any> = {}) => ({
  entity_id, state, attributes, last_changed: '2026-12-16T10:00:00Z', last_updated: '2026-12-16T10:00:00Z',
});

const hass = {
  states: Object.fromEntries([
    st('light.sala', 'on'),
    st('light.grupo', 'on', { entity_id: ['light.sala'] }),
    st('light.quarto', 'off'),
    st('light.cozinha', 'on'),
    st('cover.estore_sala', 'open', { device_class: 'shutter' }),
    st('cover.portao', 'open', { device_class: 'gate' }),
    st('binary_sensor.janela', 'on', { device_class: 'window' }),
    st('binary_sensor.porta', 'on', { device_class: 'door' }),
    st('light.escondida', 'on'),
  ].map((s) => [s.entity_id, s])),
  entities: {
    'light.sala': { entity_id: 'light.sala', area_id: 'sala', labels: ['lights'] },
    'light.grupo': { entity_id: 'light.grupo', area_id: 'sala' },
    'light.quarto': { entity_id: 'light.quarto', area_id: 'quarto' },
    'light.cozinha': { entity_id: 'light.cozinha', device_id: 'd1' },
    'cover.estore_sala': { entity_id: 'cover.estore_sala', area_id: 'sala' },
    'cover.portao': { entity_id: 'cover.portao' },
    'binary_sensor.janela': { entity_id: 'binary_sensor.janela', area_id: 'quarto' },
    'binary_sensor.porta': { entity_id: 'binary_sensor.porta', area_id: 'cave_area' },
    'light.escondida': { entity_id: 'light.escondida', area_id: 'sala', hidden: true },
  },
  devices: { d1: { id: 'd1', area_id: 'cozinha' } },
  areas: {
    sala: { area_id: 'sala', name: 'Sala', floor_id: 'p0' },
    cozinha: { area_id: 'cozinha', name: 'Cozinha', floor_id: 'p0' },
    quarto: { area_id: 'quarto', name: 'Quarto', floor_id: 'p1' },
    cave_area: { area_id: 'cave_area', name: 'Cave', floor_id: 'm1' },
  },
  floors: {
    p0: { floor_id: 'p0', name: 'Principal', level: 0 },
    p1: { floor_id: 'p1', name: 'Quartos', level: 1 },
    m1: { floor_id: 'm1', name: 'Cave', level: -1 },
    p2: { floor_id: 'p2', name: 'Sótão', level: 2 },
  },
} as unknown as HomeAssistant;

describe('rooms model', () => {
  it('collects active entities, skipping hidden, groups and off', () => {
    const items = collect(hass, DEFAULT_CATEGORIES);
    const ids = items.map((i) => `${i.entity_id}:${i.category}:${i.area}`).sort();
    expect(ids).toEqual([
      'binary_sensor.janela:window:quarto',
      'binary_sensor.porta:door:cave_area',
      'cover.estore_sala:cover:sala',
      'cover.portao:gate:_',
      'light.cozinha:light:cozinha',
      'light.sala:light:sala',
    ]);
  });

  it('honours label filters', () => {
    const cats: Category[] = [{ ...DEFAULT_CATEGORIES[0], label: 'lights' }];
    expect(collect(hass, cats).map((i) => i.entity_id)).toEqual(['light.sala']);
  });

  it('groups by floor from the top, areas by name, unassigned last', () => {
    const g = group(hass, collect(hass, DEFAULT_CATEGORIES), DEFAULT_CATEGORIES, 'pt');
    expect(g.map((f) => f.floor_id)).toEqual(['p2', 'p1', 'p0', 'm1', '_']);
    expect(g[0].areas).toEqual([]);
    expect(g[2].areas.map((a) => a.area_id)).toEqual(['cozinha', 'sala']);
    expect(g[2].areas[1].categories).toEqual([
      { id: 'light', entities: ['light.sala'] },
      { id: 'cover', entities: ['cover.estore_sala'] },
    ]);
    expect(g[4].areas[0].categories[0].id).toBe('gate');
  });

  it('floor icons', () => {
    expect(floorIcon(-1)).toBe('mdi:home-floor-negative-1');
    expect(floorIcon(1)).toBe('mdi:home-floor-1');
    expect(floorIcon(0, 'mdi:x')).toBe('mdi:x');
  });
});
