// Server-side Jinja for card fields.
//
// Every string field of the card config that contains "{{" or "{%" is a template. All templates of a card
// are rendered in ONE render_template subscription: each one is captured with a block assignment
// ({% set _cN %}…{% endset %}) and the result is a JSON list. `variables` (name → Jinja expression) and
// `prelude` (raw Jinja, e.g. imports from custom_templates) come first, so every field can use them.

import type { HomeAssistant } from './types';

const SKIP_KEYS = new Set(['type', 'variables', 'prelude', 'grid_options', 'view_layout', 'layout_options', 'visibility']);
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const isTemplate = (v: unknown): v is string => typeof v === 'string' && (v.includes('{{') || v.includes('{%'));

/** Collects template strings (depth-first, stable order). Returns the list of unique templates. */
export function collectTemplates(config: unknown, out: string[] = []): string[] {
  if (Array.isArray(config)) {
    config.forEach((c) => collectTemplates(c, out));
  } else if (config && typeof config === 'object') {
    for (const [k, v] of Object.entries(config as Record<string, unknown>)) {
      if (SKIP_KEYS.has(k)) continue;
      collectTemplates(v, out);
    }
  } else if (isTemplate(config) && !out.includes(config)) {
    out.push(config);
  }
  return out;
}

/** Builds the combined template. */
export function buildTemplate(templates: string[], variables?: Record<string, string>, prelude?: string): string {
  let t = prelude ? `${prelude}\n` : '';
  for (const [name, expr] of Object.entries(variables || {})) {
    if (!VAR_NAME.test(name)) throw new Error(`Invalid variable name: ${name}`);
    t += `{% set ${name} = (${expr}) %}`;
  }
  templates.forEach((tpl, i) => {
    t += `{% set _c${i} %}${tpl}{% endset %}`;
  });
  t += `{{ [${templates.map((_, i) => `_c${i} | string | trim`).join(', ')}] | to_json }}`;
  return t;
}

/** Replaces template strings in the config by their rendered values. */
export function applyResults<T>(config: T, templates: string[], results: string[] | undefined): T {
  const walk = (c: any, key?: string): any => {
    if (key && SKIP_KEYS.has(key)) return c;
    if (Array.isArray(c)) return c.map((x) => walk(x));
    if (c && typeof c === 'object') {
      const o: Record<string, any> = {};
      for (const [k, v] of Object.entries(c)) o[k] = walk(v, k);
      return o;
    }
    if (isTemplate(c)) {
      const i = templates.indexOf(c);
      return results && i >= 0 && i < results.length ? results[i] : undefined;
    }
    return c;
  };
  return walk(config);
}

/** Parses a rendered value that should be a list/object (templates that return JSON). */
export function asJson<T>(v: unknown, fallback: T): T {
  if (Array.isArray(v) || (v && typeof v === 'object')) return v as T;
  if (typeof v === 'string') {
    const s = v.trim();
    if (s.startsWith('[') || s.startsWith('{')) {
      try {
        return JSON.parse(s) as T;
      } catch {
        return fallback;
      }
    }
  }
  return fallback;
}

export const asBool = (v: unknown, fallback = true): boolean => {
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return !['false', 'off', 'no', '0', 'none', 'unavailable', 'unknown'].includes(String(v).trim().toLowerCase());
};

export const asNumber = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (v === undefined || v === null || v === '') return NaN;
  return parseFloat(String(v).replace(',', '.'));
};

type Listener = (results: string[] | undefined, error?: string) => void;

/** One subscription per card; re-subscribes only when the template text changes. */
export class TemplateSubscription {
  private unsub?: Promise<() => Promise<void>>;
  private current = '';

  constructor(private readonly listener: Listener) {}

  update(hass: HomeAssistant | undefined, template: string, variables: Record<string, unknown>): void {
    if (!hass || template === this.current) return;
    this.stop();
    this.current = template;
    if (!template) {
      this.listener([]);
      return;
    }
    this.unsub = hass.connection
      .subscribeMessage<{ result?: unknown; error?: string; level?: string }>(
        (msg) => {
          if (msg.error) {
            this.listener(undefined, msg.error);
            return;
          }
          const r = msg.result;
          const parsed = asJson<string[] | undefined>(typeof r === 'string' ? r : JSON.stringify(r), undefined);
          this.listener(parsed ?? (Array.isArray(r) ? (r as string[]) : undefined));
        },
        { type: 'render_template', template, variables, strict: false, report_errors: true },
      )
      .catch((err: any) => {
        this.listener(undefined, err?.message || String(err));
        this.current = '';
        return async () => {};
      });
  }

  stop(): void {
    if (this.unsub) {
      const u = this.unsub;
      this.unsub = undefined;
      u.then((f) => f()).catch(() => {});
    }
    this.current = '';
  }
}
