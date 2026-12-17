// Re-render only when something the card shows changed.
// Home Assistant hands every card a new `hass` on EVERY state change in the house (several per second); without this
// each card re-rendered (and the rooms card re-scanned every entity) on each of them.

import type { HomeAssistant } from './types';

const ENTITY_RE = /\b[a-z_]+\.[a-z0-9_]+\b/g;

/** Every existing entity id mentioned anywhere in `obj` (config, template text, rendered results): a superset of what
 *  the card shows, so watching it never leaves the card stale. */
export function entityIdsIn(hass: HomeAssistant, obj: unknown, out: Set<string> = new Set()): Set<string> {
  const visit = (v: unknown): void => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(ENTITY_RE)) if (m[0] in hass.states) out.add(m[0]);
    } else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(obj);
  return out;
}

/** true when the new hass differs from the old one in something that matters to a card watching `ids`. */
export function hassChanged(old: HomeAssistant | undefined, hass: HomeAssistant, ids: Iterable<string>): boolean {
  if (!old) return true;
  if (old.language !== hass.language || old.user !== hass.user || old.themes !== hass.themes || old.entities !== hass.entities
      || old.devices !== hass.devices || old.areas !== hass.areas || old.floors !== hass.floors) return true;
  for (const id of ids) if (old.states[id] !== hass.states[id]) return true;
  return false;
}

/** shouldUpdate helper: anything other than hass changed → update; only hass → update if a watched entity changed. */
export function onlyHassUnchanged(changed: Map<PropertyKey, unknown>, hass: HomeAssistant | undefined, ids: Iterable<string>): boolean {
  if (!hass || !changed.has('hass')) return false;
  if (changed.size > 1) return false;
  return !hassChanged(changed.get('hass') as HomeAssistant | undefined, hass, ids);
}
