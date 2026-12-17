// Native Lovelace visibility conditions, evaluated in the card (for child elements the frontend does not manage):
// state (state / state_not, optional attribute), numeric_state (above / below), and, or, not, user, screen.
// Unknown condition types count as met, like a missing condition.

import type { HomeAssistant } from './types';

export interface Condition {
  condition: string;
  entity?: string;
  attribute?: string;
  state?: string | number | (string | number)[];
  state_not?: string | number | (string | number)[];
  above?: number | string;
  below?: number | string;
  conditions?: Condition[];
  users?: string[];
  media_query?: string;
}

type Ctx = Pick<HomeAssistant, 'states'> & { user?: { id: string } };

const list = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).map((x) => String(x));

function value(hass: Ctx, entity?: string, attribute?: string): unknown {
  if (!entity) return undefined;
  const s = hass.states[entity];
  if (!s) return undefined;
  return attribute ? s.attributes?.[attribute] : s.state;
}

/** A number, or the state of the entity it names ("sensor.x" as a bound, like the native condition). */
function bound(hass: Ctx, v: unknown): number {
  if (typeof v === 'string' && /^[a-z_]+\.[a-z0-9_]+$/.test(v)) return Number(hass.states[v]?.state);
  return Number(v);
}

export function conditionMet(hass: Ctx, c: Condition, matchMedia?: (q: string) => boolean): boolean {
  switch (c.condition) {
    case 'state': {
      const v = value(hass, c.entity, c.attribute);
      if (v === undefined) return c.state_not !== undefined && c.state === undefined;
      const s = String(v);
      if (c.state !== undefined && !list(c.state).includes(s)) return false;
      if (c.state_not !== undefined && list(c.state_not).includes(s)) return false;
      return true;
    }
    case 'numeric_state': {
      const n = Number(value(hass, c.entity, c.attribute));
      if (isNaN(n)) return false;
      if (c.above !== undefined && !(n > bound(hass, c.above))) return false;
      if (c.below !== undefined && !(n < bound(hass, c.below))) return false;
      return true;
    }
    case 'and':
      return (c.conditions || []).every((x) => conditionMet(hass, x, matchMedia));
    case 'or':
      return (c.conditions || []).some((x) => conditionMet(hass, x, matchMedia));
    case 'not':
      return !(c.conditions || []).every((x) => conditionMet(hass, x, matchMedia));
    case 'user':
      return !!hass.user && (c.users || []).includes(hass.user.id);
    case 'screen':
      return !c.media_query || !matchMedia || matchMedia(c.media_query);
    default:
      return true;
  }
}

/** All conditions met (a list is an implicit "and"); no conditions = visible. */
export function visible(hass: Ctx, conditions?: Condition[], matchMedia?: (q: string) => boolean): boolean {
  return !conditions?.length || conditions.every((c) => conditionMet(hass, c, matchMedia));
}
