// What is "active" around the house, grouped floor → area → category. Pure functions (tested).

import type { HassEntity, HomeAssistant } from './types';

export interface Category {
  id: string;
  /** singular / plural, already in the user's language (config) or from the defaults below */
  name?: [string, string];
  icon: string;
  color: string;
  domain: string;
  states: string[];
  /** only entities with this label (optional) */
  label?: string;
  /** only these device classes (optional) */
  device_class?: string[];
  /** only these entities (optional; e.g. the media players worth showing) */
  entities?: string[];
  /** quick action shown for each entity and for "all": turn_off | close | media (play/pause + off) | none */
  action?: 'turn_off' | 'close' | 'media' | 'none';
  /** ask before closing (gates) */
  confirm?: boolean;
}

export const OPEN_STATES = ['open', 'opening', 'closing'];

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'light', icon: 'mdi:lightbulb-on', color: 'amber', domain: 'light', states: ['on'], action: 'turn_off' },
  { id: 'cover', icon: 'mdi:window-shutter-open', color: 'green', domain: 'cover', states: OPEN_STATES,
    device_class: ['shutter', 'blind', 'curtain', 'shade', 'awning', 'window'], action: 'close' },
  { id: 'window', icon: 'mdi:window-open-variant', color: 'orange', domain: 'binary_sensor', states: ['on'], device_class: ['window'] },
  { id: 'door', icon: 'mdi:door-open', color: 'orange', domain: 'binary_sensor', states: ['on'], device_class: ['door', 'garage_door', 'opening'] },
  { id: 'gate', icon: 'mdi:gate-open', color: 'orange', domain: 'cover', states: OPEN_STATES, device_class: ['garage', 'gate'], action: 'close', confirm: true },
  { id: 'presence', icon: 'mdi:human', color: 'blue', domain: 'binary_sensor', states: ['on'], device_class: ['occupancy', 'presence', 'motion'] },
  { id: 'media', icon: 'mdi:play-circle', color: 'purple', domain: 'media_player', states: ['playing', 'paused'], action: 'media' },
];

export const DEFAULT_NAMES: Record<string, Record<string, [string, string]>> = {
  en: { light: ['light', 'lights'], cover: ['cover', 'covers'], window: ['window', 'windows'], door: ['door', 'doors'], gate: ['gate', 'gates'], presence: ['presence', 'presence'], media: ['playing', 'playing'] },
  pt: { light: ['luz', 'luzes'], cover: ['estore', 'estores'], window: ['janela', 'janelas'], door: ['porta', 'portas'], gate: ['portão', 'portões'], presence: ['presença', 'presença'], media: ['a tocar', 'a tocar'] },
};

export interface Item {
  entity_id: string;
  category: string;
  area: string;
}

export interface AreaGroup {
  area_id: string;
  categories: { id: string; entities: string[] }[];
}

export interface FloorGroup {
  floor_id: string;
  areas: AreaGroup[];
}

export function areaOf(hass: HomeAssistant, entityId: string): string {
  const e = hass.entities[entityId];
  if (!e) return '_';
  return e.area_id || (e.device_id ? hass.devices[e.device_id]?.area_id : undefined) || '_';
}

export function matches(cat: Category, s: HassEntity, labels: string[]): boolean {
  const domain = s.entity_id.split('.')[0];
  if (domain !== cat.domain || !cat.states.includes(s.state)) return false;
  if (cat.entities?.length && !cat.entities.includes(s.entity_id)) return false;
  if (cat.label && !labels.includes(cat.label)) return false;
  if (cat.device_class?.length && !cat.device_class.includes(s.attributes.device_class)) return false;
  if (domain === 'light' && Array.isArray(s.attributes.entity_id)) return false; // light groups
  return true;
}

/** First matching category wins (order of the list). */
export function collect(hass: HomeAssistant, categories: Category[], exclude: string[] = [], ids?: string[]): Item[] {
  const out: Item[] = [];
  for (const id of ids ?? Object.keys(hass.entities)) {
    const e = hass.entities[id];
    const s = hass.states[id];
    if (!e || !s || e.hidden || e.entity_category || exclude.includes(id)) continue;
    const cat = categories.find((c) => matches(c, s, e.labels || []));
    if (cat) out.push({ entity_id: id, category: cat.id, area: areaOf(hass, id) });
  }
  return out;
}

/** Floors ordered from the top (highest level) down; areas by name; categories in config order. */
export function group(hass: HomeAssistant, items: Item[], categories: Category[], language = 'en'): FloorGroup[] {
  const floors = Object.values(hass.floors || {}).sort((a, b) => (b.level ?? 0) - (a.level ?? 0));
  const byFloor = new Map<string, Map<string, Map<string, string[]>>>();
  for (const it of items) {
    const f = hass.areas[it.area]?.floor_id || '_';
    if (!byFloor.has(f)) byFloor.set(f, new Map());
    const areas = byFloor.get(f)!;
    if (!areas.has(it.area)) areas.set(it.area, new Map());
    const cats = areas.get(it.area)!;
    if (!cats.has(it.category)) cats.set(it.category, []);
    cats.get(it.category)!.push(it.entity_id);
  }
  const order = [...floors.map((f) => f.floor_id), ...(byFloor.has('_') ? ['_'] : [])];
  const areaName = (a: string) => (a === '_' ? '￿' : hass.areas[a]?.name || a);
  return order.map((floor_id) => {
    const areas = byFloor.get(floor_id);
    return {
      floor_id,
      areas: areas
        ? [...areas.keys()]
            .sort((a, b) => areaName(a).localeCompare(areaName(b), language))
            .map((area_id) => ({
              area_id,
              categories: categories
                .filter((c) => areas.get(area_id)!.has(c.id))
                .map((c) => ({ id: c.id, entities: areas.get(area_id)!.get(c.id)!.sort() })),
            }))
        : [],
    };
  });
}

export function floorIcon(level: number | null | undefined, icon?: string | null): string {
  if (icon) return icon;
  const l = level ?? 0;
  return l < 0 ? `mdi:home-floor-negative-${-l}` : `mdi:home-floor-${Math.min(l, 3)}`;
}

/** Entities that could ever match one of the categories (right domain, visible, not excluded) — the only ones worth
 *  checking on each update. Depends on the entity registry only, so it is cached by `hass.entities`. */
export function candidates(hass: HomeAssistant, categories: Category[], exclude: string[] = []): string[] {
  const doms = new Set(categories.map((c) => c.domain));
  return Object.entries(hass.entities)
    .filter(([id, e]) => doms.has(id.split('.')[0]) && !e.hidden && !e.entity_category && !exclude.includes(id))
    .map(([id]) => id);
}
