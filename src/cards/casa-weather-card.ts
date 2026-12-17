// casa-weather-card — weather now + next hours + next days (native weather entity, forecast subscription)
// and, optionally, IPMA (Portugal) warnings for one area, read straight from the public API, with management:
// ignore warning types, dismiss a warning (until it ends or its level goes up), minimum level for notifications.
// The management lives in Home Assistant helpers, so the house-wide warning sensor and automations use it too.

import { LitElement, html, nothing, css, type TemplateResult, type PropertyValues } from 'lit';
import { Press } from '../lib/actions';
import { cssColor } from '../lib/color';
import { lang, t } from '../lib/i18n';
import { baseStyles } from '../lib/styles';
import {
  type IpmaWarning, activeWarnings, dismissKey, isDismissed, parseDismissed, parseIgnored, serializeDismissed,
} from '../lib/ipma';
import type { Actionable, HomeAssistant } from '../lib/types';
import { entityIdsIn, onlyHassUnchanged } from '../lib/watch';

interface Forecast {
  datetime: string;
  condition?: string;
  temperature?: number;
  templow?: number;
  precipitation_probability?: number;
}

export interface CasaWeatherConfig extends Actionable {
  type: string;
  entity: string;
  name?: string;
  hours?: number;
  days?: number;
  ipma?: {
    area: string;
    area_name?: string;
    ignored_entity?: string;
    dismissed_entity?: string;
    notify_entity?: string;
    /** entity to refresh after a change (e.g. the rest sensor that feeds the house warning) */
    refresh_entity?: string;
  };
}

const IPMA_URL = 'https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json';
const IPMA_REFRESH_MS = 10 * 60 * 1000;

const ICONS: Record<string, string> = {
  'clear-night': 'mdi:weather-night', cloudy: 'mdi:weather-cloudy', exceptional: 'mdi:alert-circle-outline',
  fog: 'mdi:weather-fog', hail: 'mdi:weather-hail', lightning: 'mdi:weather-lightning', 'lightning-rainy': 'mdi:weather-lightning-rainy',
  partlycloudy: 'mdi:weather-partly-cloudy', pouring: 'mdi:weather-pouring', rainy: 'mdi:weather-rainy', snowy: 'mdi:weather-snowy',
  'snowy-rainy': 'mdi:weather-snowy-rainy', sunny: 'mdi:weather-sunny', windy: 'mdi:weather-windy', 'windy-variant': 'mdi:weather-windy-variant',
};
const ICON_COLORS: Record<string, string> = {
  sunny: 'amber', partlycloudy: 'amber', 'clear-night': 'indigo', rainy: 'blue', pouring: 'blue', hail: 'light-blue',
  lightning: 'yellow', 'lightning-rainy': 'yellow', snowy: 'light-blue', 'snowy-rainy': 'light-blue', exceptional: 'red',
};
const LEVEL_COLORS: Record<string, string> = { yellow: 'yellow', orange: 'orange', red: 'red' };

export class CasaWeatherCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _daily: { state: true },
    _hourly: { state: true },
    _warnings: { state: true },
    _ipmaError: { state: true },
    _alertsOpen: { state: true },
    _daysOpen: { state: true },
    _busy: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: CasaWeatherConfig;
  private _daily?: Forecast[];
  private _hourly?: Forecast[];
  private _warnings?: IpmaWarning[];
  private _ipmaError?: string;
  private _alertsOpen = false;
  private _daysOpen = false;
  private _busy = false;
  private _unsubs: Promise<() => Promise<void>>[] = [];
  private _subscribedFor = '';
  private _timer?: number;
  private _press = new Press();

  static getStubConfig(hass: HomeAssistant): CasaWeatherConfig {
    const e = Object.keys(hass?.states || {}).find((x) => x.startsWith('weather.')) || 'weather.home';
    return { type: 'custom:casa-weather-card', entity: e };
  }

  setConfig(config: CasaWeatherConfig): void {
    if (!config?.entity) throw new Error('entity (weather.*) is required');
    this._config = config;
    this._subscribedFor = '';
    if (this.isConnected) this._start();
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._start();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._stop();
  }

  private _watch?: Set<string>;

  /** re-render only when the weather / warning entities in the config changed (or the card's own data) */
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (changed.has('_config')) this._watch = undefined;
    if (!this._watch && this.hass) this._watch = entityIdsIn(this.hass, this._config);
    return !onlyHassUnchanged(changed, this.hass, this._watch || []);
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has('hass')) this._start();
  }

  getCardSize(): number {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  // ---------------------------------------------------------------- data

  private _start(): void {
    if (!this.hass || !this._config || this._subscribedFor === this._config.entity) return;
    this._stop();
    this._subscribedFor = this._config.entity;
    for (const type of ['daily', 'hourly'] as const) {
      this._unsubs.push(
        this.hass.connection
          .subscribeMessage<{ forecast: Forecast[] }>(
            (m) => {
              if (type === 'daily') this._daily = m.forecast || [];
              else this._hourly = m.forecast || [];
            },
            { type: 'weather/subscribe_forecast', forecast_type: type, entity_id: this._config.entity },
          )
          .catch(() => async () => {}),
      );
    }
    if (this._config.ipma) {
      this._fetchIpma();
      this._timer = window.setInterval(() => this._fetchIpma(), IPMA_REFRESH_MS);
    }
  }

  private _stop(): void {
    this._unsubs.forEach((u) => u.then((f) => f()).catch(() => {}));
    this._unsubs = [];
    window.clearInterval(this._timer);
    this._subscribedFor = '';
  }

  private async _fetchIpma(): Promise<void> {
    try {
      const r = await fetch(IPMA_URL, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const all = (await r.json()) as IpmaWarning[];
      this._warnings = all.filter((w) => w.idAreaAviso === this._config?.ipma?.area);
      this._ipmaError = undefined;
    } catch (e: any) {
      this._ipmaError = e?.message || String(e);
    }
  }

  private _helper(id?: string): string {
    if (!id) return '';
    const s = this.hass?.states[id]?.state;
    return s && !['unknown', 'unavailable'].includes(s) ? s : '';
  }

  private async _setText(entity: string | undefined, value: string): Promise<void> {
    if (!entity || !this.hass) return;
    this._busy = true;
    try {
      await this.hass.callService('input_text', 'set_value', { entity_id: entity, value });
      const refresh = this._config?.ipma?.refresh_entity;
      if (refresh) await this.hass.callService('homeassistant', 'update_entity', { entity_id: refresh });
    } finally {
      this._busy = false;
    }
  }

  private _toggleIgnore(type: string): void {
    const ip = this._config!.ipma!;
    const list = parseIgnored(this._helper(ip.ignored_entity));
    const next = list.includes(type) ? list.filter((x) => x !== type) : [...list, type];
    this._setText(ip.ignored_entity, next.join(', '));
  }

  private _toggleDismiss(w: IpmaWarning): void {
    const ip = this._config!.ipma!;
    const now = new Date();
    let list = parseDismissed(this._helper(ip.dismissed_entity)).filter((d) => new Date(d.end) > now); // drop expired
    if (isDismissed(w, list)) list = list.filter((d) => d.type !== w.awarenessTypeName);
    else list = [...list.filter((d) => d.type !== w.awarenessTypeName), dismissKey(w)];
    this._setText(ip.dismissed_entity, serializeDismissed(list, 255));
  }

  private _setNotify(option: string): void {
    const e = this._config?.ipma?.notify_entity;
    if (e) this.hass?.callService('input_select', 'select_option', { entity_id: e, option });
  }

  // ---------------------------------------------------------------- formatting

  private _cond(c?: string): string {
    if (!c) return '';
    const h = this.hass as any;
    return h?.localize?.(`component.weather.entity_component._.state.${c}`) || c;
  }

  private _icon(c?: string, size = 24): TemplateResult {
    return html`<ha-icon .icon=${ICONS[c || ''] || 'mdi:weather-cloudy-clock'}
      style="--mdc-icon-size:${size}px;color:${cssColor(ICON_COLORS[c || ''], 'var(--state-icon-color)')}"></ha-icon>`;
  }

  private _num(x?: number, digits = 0): string {
    if (x === undefined || x === null || isNaN(x)) return '—';
    return new Intl.NumberFormat(lang(this.hass), { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(x);
  }

  private _day(d: Date, short = true): string {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const k = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / 864e5);
    if (k === 0 || k === 1) return new Intl.RelativeTimeFormat(lang(this.hass), { numeric: 'auto' }).format(k, 'day');
    return new Intl.DateTimeFormat(lang(this.hass), { weekday: short ? 'short' : 'long' }).format(d);
  }

  private _time(d: Date): string {
    return new Intl.DateTimeFormat(lang(this.hass), { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  }

  /** "18:00" today, otherwise "amanhã 06:00" / "sáb 09:00" */
  private _at(d: Date, withToday = false): string {
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay && !withToday ? this._time(d) : `${this._day(d)} ${this._time(d)}`;
  }

  /** compact: in force → "até dom 02:00"; upcoming → "hoje 18:00" (start only) */
  private _whenShort(w: IpmaWarning): string {
    const s = new Date(w.startTime);
    if (s <= new Date()) return t(this.hass, 'weather.until', { t: this._at(new Date(w.endTime)) });
    return this._at(s, true);
  }

  /** full: "hoje 18:00 – amanhã 03:00" */
  private _whenFull(w: IpmaWarning): string {
    const s = new Date(w.startTime);
    const e = new Date(w.endTime);
    return `${this._at(s, true)} – ${s.toDateString() === e.toDateString() ? this._time(e) : this._at(e, true)}`;
  }

  // ---------------------------------------------------------------- render

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const s = this.hass.states[this._config.entity];
    if (!s) return html`<ha-card><div class="error">${this._config.entity}?</div></ha-card>`;
    const unit = s.attributes.temperature_unit || '°';
    const d0 = this._daily?.[0];
    const pp = (x?: Forecast) => (x?.precipitation_probability ?? 0) >= 10 ? `${Math.round(x!.precipitation_probability!)} %` : '';
    const info = d0 ? `${this._num(d0.templow)}–${this._num(d0.temperature)}°${pp(d0) ? ` · ${t(this.hass, 'weather.rain')} ${pp(d0)}` : ''}` : '';
    const hdr: Actionable = { entity: this._config.entity, tap_action: this._config.tap_action ?? { action: 'more-info' } };
    return html`
      <ha-card>
        <div class="header clickable" tabindex="0"
          @pointerdown=${(e: PointerEvent) => this._press.down(e, this, hdr, this._config!.hold_action || !this._config!.ipma ? undefined : () => (this._alertsOpen = !this._alertsOpen))} @click=${(e: MouseEvent) => this._press.click(e, this, hdr)}>
          <div class="icon" style="--c:${cssColor(ICON_COLORS[s.state], 'var(--state-icon-color)')}">${this._icon(s.state)}</div>
          <div class="titles">
            <div class="primary ellipsis">${this._config.name ?? this._cond(s.state)}</div>
            <div class="secondary ellipsis">${info || ' '}</div>
          </div>
          <div class="state"><div class="value">${this._num(s.attributes.temperature, 1)} ${unit}</div></div>
        </div>
        ${this._config.ipma ? this._ipma() : nothing}
        ${this._hours()}
        ${this._days()}
      </ha-card>
    `;
  }

  /** Hour by hour: only the columns that fit whole (CSS grid, extra items fall into a hidden row). Tap → next days. */
  private _hours(): TemplateResult | typeof nothing {
    const n = this._config!.hours ?? 24;
    const from = Date.now() - 30 * 60e3;
    const hs = (this._hourly || []).filter((x) => new Date(x.datetime).getTime() >= from).slice(0, n);
    if (!hs.length) return nothing;
    const open = this._daysOpen;
    return html`<button class="forecast" aria-expanded=${open ? 'true' : 'false'} @click=${() => (this._daysOpen = !open)}>
      <div class="strip">
        ${hs.map((x) => html`<div class="col">
          <span class="secondary">${new Date(x.datetime).getHours().toString().padStart(2, '0')}h</span>
          ${this._icon(x.condition, 22)}
          <span class="primary">${this._num(x.temperature)}°</span>
          <span class="secondary rain">${(x.precipitation_probability ?? 0) >= 10 ? `${Math.round(x.precipitation_probability!)}%` : ''}</span>
        </div>`)}
      </div>
      <ha-icon class="chev ${open ? 'up' : ''}" icon="mdi:chevron-down"></ha-icon>
    </button>`;
  }

  /** Next days, only when the hourly forecast is open: list with rain and range bars. */
  private _days(): TemplateResult | typeof nothing {
    if (!this._daysOpen) return nothing;
    const n = this._config!.days ?? 6;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const ds = (this._daily || []).filter((x) => new Date(x.datetime).getTime() >= today.getTime() - 12 * 3600e3).slice(0, n);
    if (!ds.length) return nothing;
    const lo = Math.min(...ds.map((x) => x.templow ?? x.temperature ?? 0));
    const hi = Math.max(...ds.map((x) => x.temperature ?? 0));
    const p = (v: number) => (hi > lo ? (100 * (v - lo)) / (hi - lo) : 0);
    return html`<button class="days" @click=${() => (this._daysOpen = false)}>
      ${ds.map((x) => {
        const a = x.templow ?? x.temperature ?? 0;
        const b = x.temperature ?? 0;
        return html`<div class="day">
          <span class="day-name">${this._day(new Date(x.datetime))}</span>
          ${this._icon(x.condition, 20)}
          <span class="secondary rain">${(x.precipitation_probability ?? 0) >= 10 ? `${Math.round(x.precipitation_probability!)} %` : ''}</span>
          <span class="secondary lo">${this._num(x.templow)}°</span>
          <div class="track range"><div class="fill" style="left:${p(a)}%;width:${Math.max(4, p(b) - p(a))}%"></div></div>
          <span class="primary hi">${this._num(x.temperature)}°</span>
        </div>`;
      })}
    </button>`;
  }

  /**
   * Closed: one slim line per warning that matters (in force first, most severe first); nothing about hidden ones.
   * No warning that matters → no zone at all; holding the header (without a hold_action configured) opens it.
   * Open: period, text and Dismiss / Ignore for those; dismissed ones as grey lines with "show again";
   * ignored types only as pills; notification level. The chevron on the right opens and closes (like the forecast).
   */
  private _ipma(): TemplateResult | typeof nothing {
    const ip = this._config!.ipma!;
    const hass = this.hass!;
    const ignored = parseIgnored(this._helper(ip.ignored_entity));
    const dismissed = parseDismissed(this._helper(ip.dismissed_entity));
    const list = activeWarnings(this._warnings || [], new Date());
    const isIgn = (w: IpmaWarning) => ignored.includes(w.awarenessTypeName);
    const relevant = list.filter((w) => !isIgn(w) && !isDismissed(w, dismissed));
    const dism = list.filter((w) => !isIgn(w) && isDismissed(w, dismissed));
    if (this._ipmaError && !this._warnings) return html`<div class="error">IPMA: ${this._ipmaError}</div>`;
    const open = this._alertsOpen;
    // closed view shows nothing about hidden warnings ; holding the header opens the management anyway
    if (!relevant.length && !open) return nothing;
    const toggle = () => (this._alertsOpen = !open);
    const notify = ip.notify_entity ? hass.states[ip.notify_entity] : undefined;
    return html`
      <div class="ipma-wrap ${open ? 'open' : ''}">
        <div class="ipma">
          ${relevant.map((w) => this._warning(w, open, toggle))}
          ${open ? dism.map((w) => this._dismissedLine(w, toggle)) : nothing}
          ${open && ignored.length
            ? html`<div class="manage-row">
                <ha-icon icon="mdi:eye-off-outline" title=${t(hass, 'weather.ignored')}></ha-icon>
                ${ignored.map((x) => html`<button class="pill" ?disabled=${this._busy} @click=${() => this._toggleIgnore(x)}
                  title=${t(hass, 'weather.unignore')}>${x}<ha-icon icon="mdi:close"></ha-icon></button>`)}
              </div>`
            : nothing}
          ${open && notify
            ? html`<div class="manage-row">
                <ha-icon icon="mdi:bell-outline" title=${t(hass, 'weather.notify_from')}></ha-icon>
                <div class="segmented" title=${t(hass, 'weather.notify_from')}>
                  ${(notify.attributes.options as string[]).map((o) => html`<button class=${notify.state === o ? 'on' : ''}
                    @click=${() => this._setNotify(o)}>${o}</button>`)}
                </div>
              </div>`
            : nothing}
        </div>
        <button class="side-chev" aria-expanded=${open ? 'true' : 'false'} @click=${toggle}>
          <ha-icon class="chev ${open ? 'up' : ''}" icon="mdi:chevron-down"></ha-icon>
        </button>
      </div>
    `;
  }

  private _warning(w: IpmaWarning, open: boolean, toggle: () => void): TemplateResult {
    const hass = this.hass!;
    const color = cssColor(LEVEL_COLORS[w.awarenessLevelID], 'var(--state-icon-color)');
    return html`
      <div class="warning" style="--c:${color}">
        <button class="warning-main" aria-expanded=${open ? 'true' : 'false'} @click=${toggle}>
          <ha-icon class="lvl" icon=${w.awarenessLevelID === 'red' ? 'mdi:alert-octagon' : 'mdi:alert'}></ha-icon>
          <span class="primary ellipsis wtype">${w.awarenessTypeName}</span>
          <span class="secondary when">${open ? this._whenFull(w) : this._whenShort(w)}</span>
        </button>
        ${open
          ? html`<div class="warning-body">
              ${w.text ? html`<div class="secondary text">${w.text}</div>` : nothing}
              <div class="warning-actions">
                <button class="btn" ?disabled=${this._busy} @click=${() => this._toggleDismiss(w)}>${t(hass, 'weather.dismiss')}</button>
                <button class="btn" ?disabled=${this._busy} @click=${() => this._toggleIgnore(w.awarenessTypeName)}>${t(hass, 'weather.ignore_type')}</button>
              </div>
            </div>`
          : nothing}
      </div>
    `;
  }

  /** dismissed warning (open view only): grey line, no text, eye button to show it again */
  private _dismissedLine(w: IpmaWarning, toggle: () => void): TemplateResult {
    return html`
      <div class="warning muted">
        <button class="warning-main" @click=${toggle}>
          <ha-icon class="lvl" icon=${w.awarenessLevelID === 'red' ? 'mdi:alert-octagon' : 'mdi:alert'}></ha-icon>
          <span class="primary ellipsis wtype">${w.awarenessTypeName}</span>
          <span class="secondary when">${this._whenShort(w)}</span>
        </button>
        <button class="restore" ?disabled=${this._busy} title=${t(this.hass, 'weather.undismiss')} @click=${() => this._toggleDismiss(w)}>
          <ha-icon icon="mdi:eye-outline"></ha-icon>
        </button>
      </div>
    `;
  }

  static styles = [
    baseStyles,
    css`
      .header { display: flex; align-items: center; gap: 10px; }
      .titles { flex: 1; min-width: 0; }
      .state .value {
        font-size: var(--ha-font-size-xl, 20px);
        font-weight: var(--ha-font-weight-medium, 500);
        color: var(--primary-text-color);
        white-space: nowrap;
      }
      button { font: inherit; color: inherit; border: none; background: none; cursor: pointer; -webkit-tap-highlight-color: transparent; }
      button:disabled { opacity: 0.5; cursor: default; }
      .ipma-wrap { display: flex; gap: 4px; align-items: center; }
      .ipma-wrap.open { align-items: flex-start; }
      .ipma { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .side-chev { flex: none; display: flex; padding: 6px 0; border-radius: 50%; }
      .side-chev:hover .chev { color: var(--primary-text-color); }
      .warning.muted { display: flex; align-items: center; }
      .restore { flex: none; display: flex; padding: 6px 10px; color: var(--secondary-text-color); --mdc-icon-size: 18px; }
      .restore:hover { color: var(--primary-color); }
      .warning { border-radius: var(--casa-inner-radius); background: color-mix(in srgb, var(--c) 14%, transparent); }
      .warning.muted { background: color-mix(in srgb, var(--primary-text-color) 5%, transparent); --c: var(--disabled-color, var(--grey-color)); }
      .warning.muted .wtype { color: var(--secondary-text-color); }
      .warning-main { width: 100%; display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 4px 10px; text-align: left; box-sizing: border-box; }
      .warning-main:hover { background: color-mix(in srgb, var(--c) 10%, transparent); border-radius: var(--casa-inner-radius); }
      .lvl { --mdc-icon-size: 18px; color: var(--c); flex: none; display: flex; }
      .wtype { flex: 1; min-width: 0; }
      .when { flex: none; white-space: nowrap; }
      .warning-body { padding: 0 10px 10px 36px; display: flex; flex-direction: column; gap: 8px; }
      .warning-body .text { line-height: 18px; }
      .warning-actions { display: flex; flex-wrap: wrap; gap: 8px; }
      .btn, .pill {
        height: 28px;
        padding: 0 12px;
        border-radius: 14px;
        color: var(--primary-color);
        background: color-mix(in srgb, var(--primary-color) 12%, transparent);
        font-size: var(--ha-font-size-s, 12px);
        font-weight: var(--ha-font-weight-medium, 500);
        white-space: nowrap;
      }
      .pill { display: inline-flex; align-items: center; gap: 4px; padding: 0 8px 0 10px; --mdc-icon-size: 14px; color: var(--primary-text-color);
        background: color-mix(in srgb, var(--primary-text-color) 8%, transparent); }
      .manage { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
      .manage-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; --mdc-icon-size: 18px; }
      .manage-row > ha-icon { color: var(--secondary-text-color); padding: 0 10px 0 9px; }
      .segmented { display: inline-flex; border-radius: 14px; overflow: hidden; background: color-mix(in srgb, var(--primary-text-color) 8%, transparent); }
      .segmented button { height: 28px; padding: 0 10px; font-size: var(--ha-font-size-s, 12px); color: var(--secondary-text-color); }
      .segmented button.on { color: var(--text-primary-color, #fff); background: var(--primary-color); border-radius: 14px; }
      .forecast { width: 100%; display: flex; align-items: center; gap: 4px; text-align: left; border-radius: var(--casa-inner-radius); }
      .forecast:hover .chev, .days:hover { --hover: 1; }
      .forecast:hover .chev { color: var(--primary-text-color); }
      /* one row of whole columns: the ones that do not fit go to the next rows, which have no height */
      .strip {
        flex: 1;
        min-width: 0;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
        grid-template-rows: auto;
        grid-auto-rows: 0;
        column-gap: 4px;
        row-gap: 0;
        overflow: hidden;
      }
      .col { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; }
      .rain { color: var(--blue-color, #2196f3); min-height: 16px; }
      .days { width: 100%; display: flex; flex-direction: column; text-align: left; border-top: 1px solid var(--casa-border); padding-top: 8px; }
      .chev { --mdc-icon-size: 20px; color: var(--secondary-text-color); flex: none; transition: transform 180ms; }
      .chev.up { transform: rotate(180deg); }
      .day { display: grid; grid-template-columns: 64px 24px 40px 32px 1fr 32px; align-items: center; gap: 8px; min-height: 30px; width: 100%; }
      .day-name { font-size: var(--ha-font-size-m, 14px); color: var(--primary-text-color); text-transform: capitalize; }
      .lo { text-align: right; }
      .hi { text-align: left; }
      .track.range { height: 6px; }
      .track.range .fill { background: linear-gradient(90deg, var(--blue-color, #2196f3), var(--amber-color, #ffc107)); }
    `,
  ];
}
