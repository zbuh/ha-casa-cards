// casa-log-card — a logbook of relevant events, without the noise: drops changes to/from unknown/unavailable
// (a restart or a radio hiccup makes sensors go "unknown" and come back, which the native logbook shows as events).
// Entities = `entities` + every entity with one of `labels` (live, from the entity registry).
// Data: the native `logbook/event_stream` subscription (history of the period + live events).

import { LitElement, html, nothing, css, type PropertyValues, type TemplateResult } from 'lit';
import { lang, relativeTime } from '../lib/i18n';
import { baseStyles } from '../lib/styles';
import type { HomeAssistant } from '../lib/types';
import { onlyHassUnchanged } from '../lib/watch';

export interface CasaLogConfig {
  type: string;
  title?: string;
  icon?: string;
  hours?: number;
  /** most recent first, at most this many rows (default 15; an open → closed pair counts as one) */
  max?: number;
  entities?: string[];
  labels?: string[];
}

interface LogEvent {
  entity_id: string;
  state?: string;
  when: number; // seconds
  /** seconds it stayed open (open → closed pairs merged into one row) */
  duration?: number;
}

const OPEN = new Set(['on', 'open', 'opening']);
const CLOSED = new Set(['off', 'closed']);

/** Doors, windows, gates: an "open" followed by "closed" becomes one row (at the opening time, with how long it was open). */
export function mergeOpenClose(events: LogEvent[]): LogEvent[] {
  const asc = [...events].sort((a, b) => a.when - b.when);
  const out: LogEvent[] = [];
  const openAt = new Map<string, LogEvent>();
  for (const e of asc) {
    const d = e.entity_id.split('.')[0];
    const pairable = d === 'binary_sensor' || d === 'cover';
    if (pairable && OPEN.has(e.state!)) {
      if (openAt.has(e.entity_id)) continue; // already open (opening → open, or a repeat)
      const row = { ...e, state: e.state === 'opening' ? 'open' : e.state };
      openAt.set(e.entity_id, row);
      out.push(row);
      continue;
    }
    if (pairable && CLOSED.has(e.state!) && openAt.has(e.entity_id)) {
      const o = openAt.get(e.entity_id)!;
      o.duration = e.when - o.when;
      openAt.delete(e.entity_id);
      continue;
    }
    if (pairable && e.state === 'closing') continue;
    out.push(e);
  }
  return out.sort((a, b) => b.when - a.when);
}

const NOISE = new Set(['unknown', 'unavailable']);
/** resting states: coming back to one of these after unknown, with nothing known before, is a restore, not an event
 *  (a door OPEN or a leak WET after an outage is still shown) */
const QUIET = new Set(['off', 'closed', 'disarmed', 'idle', 'standby']);
const QUIET_DOMAINS = new Set(['person', 'input_boolean', 'input_select']);

/** Keeps the events that are real changes: not to unknown/unavailable, not the return from it, not a repeat. */
export function cleanEvents(events: LogEvent[]): LogEvent[] {
  const byEntity = new Map<string, LogEvent[]>();
  for (const e of [...events].sort((a, b) => a.when - b.when)) {
    if (!e.state) continue;
    const l = byEntity.get(e.entity_id) || [];
    l.push(e);
    byEntity.set(e.entity_id, l);
  }
  const out: LogEvent[] = [];
  for (const list of byEntity.values()) {
    let lastReal: string | undefined;
    let prev: string | undefined;
    for (const e of list) {
      const st = e.state!;
      if (NOISE.has(st)) {
        prev = st;
        continue;
      }
      // coming back from unknown/unavailable to the same state as before (or, with nothing known, to a resting state) = no event
      const restored = lastReal === undefined ? QUIET.has(st) || QUIET_DOMAINS.has(e.entity_id.split('.')[0]) : st === lastReal;
      if (prev !== undefined && NOISE.has(prev) && restored) {
        prev = st;
        continue;
      }
      if (st !== lastReal) out.push(e);
      lastReal = st;
      prev = st;
    }
  }
  return out.sort((a, b) => b.when - a.when);
}

export class CasaLogCard extends LitElement {
  static properties = { hass: { attribute: false }, _config: { state: true }, _events: { state: true } };

  hass?: HomeAssistant;
  private _config?: CasaLogConfig;
  private _events: LogEvent[] = [];
  private _unsub?: Promise<() => Promise<void>>;
  private _key = '';

  static getStubConfig(): CasaLogConfig {
    return { type: 'custom:casa-log-card', hours: 24, labels: ['door'] };
  }

  setConfig(config: CasaLogConfig): void {
    this._config = config;
    this._key = '';
    if (this.isConnected) this._start();
  }

  private _tick?: number;

  connectedCallback(): void {
    super.connectedCallback();
    // relative times ("há 5 min") would freeze now that the card only re-renders on its own entities: refresh each minute
    this._tick = window.setInterval(() => this.requestUpdate(), 60_000);
    this._start();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._tick);
    this._stop();
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has('hass')) this._start();
  }

  getCardSize(): number {
    return 4;
  }

  private _ids: string[] = [];
  private _idsKey?: unknown;

  /** watched entities: the list + the labelled ones (cached by the entity registry, which is what the labels live in) */
  private _entityIds(): string[] {
    if (this._idsKey === this.hass?.entities && this._ids.length) return this._ids;
    this._idsKey = this.hass?.entities;
    this._ids = this._computeIds();
    return this._ids;
  }

  /** re-render only when a watched entity changed (icons/names) or new events arrived */
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (changed.has('_config')) this._idsKey = undefined;
    return !onlyHassUnchanged(changed, this.hass, this.hass ? this._entityIds() : []);
  }

  private _computeIds(): string[] {
    const c = this._config!;
    const set = new Set(c.entities || []);
    if (c.labels?.length && this.hass) {
      for (const [id, e] of Object.entries(this.hass.entities)) {
        if (e.labels?.some((l) => c.labels!.includes(l)) && !e.hidden) set.add(id);
      }
    }
    return [...set].sort();
  }

  private _start(): void {
    if (!this.hass || !this._config) return;
    const ids = this._entityIds();
    const key = `${ids.join(',')}|${this._config.hours ?? 24}`;
    if (key === this._key) return;
    this._stop();
    this._key = key;
    this._events = [];
    if (!ids.length) return;
    const start = new Date(Date.now() - (this._config.hours ?? 24) * 3600e3).toISOString();
    this._unsub = this.hass.connection
      .subscribeMessage<{ events: LogEvent[] }>(
        (msg) => {
          if (!msg?.events?.length) return;
          // keep a bounded raw list (the cleaning needs the unknown events to recognise the returns)
          this._events = [...this._events, ...msg.events.filter((e) => e.entity_id && e.state !== undefined)].slice(-2000);
        },
        { type: 'logbook/event_stream', start_time: start, entity_ids: ids },
      )
      .catch(() => async () => {});
  }

  private _stop(): void {
    this._unsub?.then((f) => f()).catch(() => {});
    this._unsub = undefined;
  }

  private _name(id: string): string {
    const s = this.hass!.states[id];
    if (!s) return id;
    try {
      // with the area: "Cozinha · Porta" (several areas have a "Porta")
      const n = this.hass!.formatEntityName?.(s, [{ type: 'area' }, { type: 'device' }, { type: 'entity' }], { separator: ' · ' });
      if (n) return n;
    } catch {
      /* older frontends */
    }
    return (s.attributes.friendly_name as string) || id;
  }

  private _dur(sec: number): string {
    const m = Math.max(1, Math.round(sec / 60));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  }

  private _time(when: number): string {
    const d = new Date(when * 1000);
    const today = new Date().toDateString() === d.toDateString();
    const hm = new Intl.DateTimeFormat(lang(this.hass), { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    return today ? hm : `${relativeTime(this.hass, d.toISOString())}`;
  }

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const rows = mergeOpenClose(cleanEvents(this._events)).slice(0, this._config.max ?? 15);
    return html`
      <ha-card>
        ${this._config.title
          ? html`<div class="heading secondary">
              ${this._config.icon ? html`<ha-icon .icon=${this._config.icon}></ha-icon>` : nothing}<span>${this._config.title}</span>
            </div>`
          : nothing}
        ${rows.length ? html`<div class="rows">${rows.map((e) => this._row(e))}</div>` : html`<div class="secondary empty">—</div>`}
      </ha-card>
    `;
  }

  private _row(e: LogEvent): TemplateResult {
    const hass = this.hass!;
    const s = hass.states[e.entity_id];
    const fake = s ? { ...s, state: e.state!, attributes: s.attributes } : undefined;
    const state = s ? hass.formatEntityState?.(s, e.state) ?? e.state : e.state;
    return html`<div class="row clickable" tabindex="0"
      @click=${() => this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId: e.entity_id } }))}>
      <div class="ico">${fake ? html`<ha-state-icon .hass=${hass} .stateObj=${fake}></ha-state-icon>` : html`<ha-icon icon="mdi:information-outline"></ha-icon>`}</div>
      <span class="name ellipsis">${this._name(e.entity_id)}</span>
      <span class="st ellipsis">${state}${e.duration !== undefined ? html`<span class="dur"> · ${this._dur(e.duration)}</span>` : nothing}</span>
      <span class="secondary when">${this._time(e.when)}</span>
    </div>`;
  }

  static styles = [
    baseStyles,
    css`
      .heading {
        display: flex;
        align-items: center;
        gap: 6px;
        --mdc-icon-size: 16px;
        font-weight: var(--ha-font-weight-medium, 500);
      }
      .rows {
        display: flex;
        flex-direction: column;
      }
      .row {
        display: grid;
        grid-template-columns: 28px minmax(0, 1fr) auto 44px;
        align-items: center;
        gap: 8px;
        min-height: 34px;
        padding: 0 6px;
        margin: 0 -6px;
        border-radius: var(--casa-inner-radius);
      }
      .row + .row {
        border-top: 1px solid var(--casa-border);
      }
      @media (hover: hover) {
        .row:hover {
          background-color: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
        }
      }
      .ico {
        display: flex;
        --mdc-icon-size: 20px;
        color: var(--state-icon-color);
      }
      .name {
        font-size: var(--ha-font-size-m, 14px);
        color: var(--primary-text-color);
      }
      .st {
        font-size: var(--ha-font-size-s, 12px);
        color: var(--primary-text-color);
        font-weight: var(--ha-font-weight-medium, 500);
        max-width: 150px;
      }
      .dur {
        font-weight: var(--ha-font-weight-normal, 400);
        color: var(--secondary-text-color);
      }
      .when {
        text-align: right;
        white-space: nowrap;
      }
      .empty {
        padding: 4px 0;
      }
    `,
  ];
}
