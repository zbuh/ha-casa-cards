// casa-rooms-card — "around the house": what is on/open, floor → area → category chips.
// A chip opens the list of its entities, with quick actions (turn off, close; gates ask first).
// Optional alarm row at the top (state, arm / disarm with confirmation, tap → native alarm dialog).

import { LitElement, html, nothing, css, type TemplateResult, type PropertyValues } from 'lit';
import { Press, fireAction } from '../lib/actions';
import { cssColor } from '../lib/color';
import { lang, relativeTime, t, timeOfDay } from '../lib/i18n';
import { baseStyles } from '../lib/styles';
import { TemplateSubscription, applyResults, buildTemplate, collectTemplates } from '../lib/template';
import { DEFAULT_CATEGORIES, DEFAULT_NAMES, collect, floorIcon, group, type Category, candidates } from '../lib/rooms-model';
import type { ActionConfig, Actionable, HomeAssistant } from '../lib/types';
import { entityIdsIn, onlyHassUnchanged } from '../lib/watch';

export interface CasaRoomsConfig extends Actionable {
  type: string;
  title?: string;
  icon?: string;
  info?: string;
  categories?: (Partial<Category> & { id: string })[];
  exclude?: string[];
  show_empty_floors?: boolean;
  /** subtitle when nothing is open (default: "Doors, windows and covers closed") */
  closed_summary?: string;
  /** text of a floor with nothing active (default: "all off and closed") */
  quiet_text?: string;
  /** link from an area's panel to a page of that area: "{area}" is replaced by the area id (e.g. /dashboard/div-{area}) */
  area_path?: string;
  /** alarm row at the top: state + quick arm / disarm buttons (with confirmation); tap → native alarm dialog */
  alarm?: string;
  /** arm buttons shown when disarmed (default: night, away — those the panel supports) */
  alarm_modes?: ('home' | 'away' | 'night' | 'vacation')[];
  variables?: Record<string, string>;
  prelude?: string;
}

export class CasaRoomsCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _open: { state: true },
    _results: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: CasaRoomsConfig;
  private _open?: string;
  private _results?: string[];
  private _templates: string[] = [];
  private _template = '';
  private _sub = new TemplateSubscription((r) => {
    if (r) this._results = r;
  });
  private _headerPress = new Press();
  private _alarmPress = new Press();

  static getStubConfig(): CasaRoomsConfig {
    return { type: 'custom:casa-rooms-card' };
  }

  setConfig(config: CasaRoomsConfig): void {
    if (!config) throw new Error('Invalid configuration');
    this._config = config;
    this._templates = collectTemplates({ info: config.info, tap_action: config.tap_action });
    this._template = this._templates.length ? buildTemplate(this._templates, config.variables, config.prelude) : '';
    if (this.isConnected && this.hass) this._sub.update(this.hass, this._template, {});
  }

  private _tick?: number;

  connectedCallback(): void {
    super.connectedCallback();
    // relative times ("há 5 min") would freeze now that the card only re-renders on its own entities: refresh each minute
    this._tick = window.setInterval(() => this.requestUpdate(), 60_000);
    if (this.hass) this._sub.update(this.hass, this._template, {});
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._tick);
    this._sub.stop();
  }

  private _cand: string[] = [];
  private _candKey?: unknown;
  private _watch?: Set<string>;

  /** candidate entities, recomputed only when the entity registry (or the config) changes */
  private _candidates(): string[] {
    const h = this.hass!;
    if (this._candKey !== h.entities) {
      this._cand = candidates(h, this._categories, this._config?.exclude);
      this._candKey = h.entities;
      this._watch = undefined;
    }
    return this._cand;
  }

  /** re-render only when a candidate entity, the alarm or the template results changed — see lib/watch.ts */
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!this.hass) return true;
    if (changed.has('_config')) this._candKey = undefined;
    if (changed.has('_config') || changed.has('_results')) this._watch = undefined;
    const cand = this._candidates();
    if (!this._watch) this._watch = entityIdsIn(this.hass, [this._config, this._results], new Set(cand));
    return !onlyHassUnchanged(changed, this.hass, this._watch);
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has('hass') && this.hass) this._sub.update(this.hass, this._template, {});
  }

  getCardSize(): number {
    return 4;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  private get _categories(): Category[] {
    const custom = this._config?.categories;
    const l = lang(this.hass).split('-')[0];
    const names = DEFAULT_NAMES[l] || DEFAULT_NAMES.en;
    const base = DEFAULT_CATEGORIES.map((c) => ({ ...c, name: names[c.id] }));
    if (!custom) return base;
    // categories listed in the config, in that order; unknown ids are new categories
    return custom.map((o) => ({ ...(base.find((b) => b.id === o.id) || ({} as Category)), ...o }) as Category);
  }

  private _name(id: string): string {
    const s = this.hass!.states[id];
    try {
      const n = this.hass!.formatEntityName?.(s, [{ type: 'device' }, { type: 'entity' }], { separator: ' ' });
      if (n) return n;
    } catch {
      /* older frontends */
    }
    return (s.attributes.friendly_name as string) || id;
  }

  private _qty(cat: Category, n: number): string {
    const [one, many] = cat.name || [cat.id, cat.id];
    return cat.id === 'presence' && n === 1 ? one : `${n} ${n === 1 ? one : many}`;
  }

  private _service(svc: string, ids: string[], confirm?: string): void {
    const [domain, service] = svc.split('.');
    const action: ActionConfig = {
      action: 'perform-action',
      perform_action: `${domain}.${service}`,
      target: { entity_id: ids },
      ...(confirm ? { confirmation: { text: confirm } } : {}),
    };
    fireAction(this, { tap_action: action }, 'tap');
  }

  private _actionFor(cat: Category, ids: string[], single: boolean): TemplateResult | typeof nothing {
    const st = (id: string) => this.hass!.states[id]?.state;
    if (cat.action === 'turn_off') {
      const label = single ? t(this.hass, 'action.turn_off') : t(this.hass, 'action.turn_off_all');
      return this._btn(label, () => this._service(`${cat.domain === 'light' ? 'light' : 'homeassistant'}.turn_off`, ids));
    }
    if (cat.action === 'close') {
      if (single && ['opening', 'closing'].includes(st(ids[0]))) {
        return this._btn(t(this.hass, 'action.stop'), () => this._service('cover.stop_cover', ids));
      }
      if (!ids.every((i) => st(i) === 'open')) return nothing;
      const label = single ? t(this.hass, 'action.close') : t(this.hass, 'action.close_all');
      const confirm = cat.confirm ? t(this.hass, 'confirm.close', { name: single ? this._name(ids[0]) : this._qty(cat, ids.length) }) : undefined;
      return this._btn(label, () => this._service('cover.close_cover', ids, confirm));
    }
    if (cat.action === 'media') {
      if (!single) return nothing;
      const s = this.hass!.states[ids[0]];
      const feat = Number(s?.attributes.supported_features) || 0;
      const playing = s?.state === 'playing';
      return html`<div class="media-btns">
        ${feat & (playing ? 1 : 16384)
          ? this._iconBtn(playing ? 'mdi:pause' : 'mdi:play', t(this.hass, playing ? 'action.pause' : 'action.play'), () => this._service('media_player.media_play_pause', ids))
          : nothing}
        ${feat & 256 ? this._iconBtn('mdi:power', t(this.hass, 'action.turn_off'), () => this._service('media_player.turn_off', ids)) : nothing}
      </div>`;
    }
    return nothing;
  }

  private _iconBtn(icon: string, label: string, fn: () => void): TemplateResult {
    return html`<button class="btn icon-btn" title=${label} aria-label=${label} @click=${(e: Event) => { e.stopPropagation(); fn(); }}>
      <ha-icon .icon=${icon}></ha-icon></button>`;
  }

  private _alarm(): TemplateResult | typeof nothing {
    const id = this._config?.alarm;
    const s = id ? this.hass!.states[id] : undefined;
    if (!id || !s) return nothing;
    const hass = this.hass!;
    const M: Record<string, [string, string]> = {
      disarmed: ['mdi:shield-off-outline', 'disabled'], armed_home: ['mdi:shield-home', 'green'], armed_away: ['mdi:shield-lock', 'green'],
      armed_night: ['mdi:shield-moon', 'indigo'], armed_vacation: ['mdi:shield-airplane', 'green'], armed_custom_bypass: ['mdi:security', 'green'],
      arming: ['mdi:shield-sync', 'amber'], pending: ['mdi:shield-alert-outline', 'amber'], triggered: ['mdi:shield-alert', 'red'],
    };
    const [icon, color] = M[s.state] || ['mdi:shield-outline', 'disabled'];
    const word = hass.formatEntityState?.(s) ?? s.state;
    const feat = Number(s.attributes.supported_features) || 0;
    const BIT: Record<string, number> = { home: 1, away: 2, night: 4, vacation: 32 };
    const MODE_ICON: Record<string, string> = { home: 'mdi:shield-home', away: 'mdi:shield-lock', night: 'mdi:shield-moon', vacation: 'mdi:shield-airplane' };
    const modes = (this._config!.alarm_modes ?? ['night', 'away']).filter((m) => !feat || feat & BIT[m]);
    const act = (service: string, label: string): ActionConfig => ({
      action: 'perform-action', perform_action: `alarm_control_panel.${service}`, target: { entity_id: id },
      confirmation: { text: `${label}?` },
    });
    const press = (cfg: ActionConfig) => fireAction(this, { tap_action: cfg }, 'tap');
    const modeName = (m: string) => hass.formatEntityState?.(s, `armed_${m}`) ?? m;
    const buttons = s.state === 'disarmed'
      ? modes.map((m) => html`<button class="btn alarm-btn" title=${modeName(m)}
          @click=${(e: Event) => { e.stopPropagation(); press(act(`alarm_arm_${m}`, modeName(m))); }}>
          <ha-icon .icon=${MODE_ICON[m]}></ha-icon>${t(hass, `alarm.${m}`)}</button>`)
      : html`<button class="btn alarm-btn" @click=${(e: Event) => { e.stopPropagation(); press(act('alarm_disarm', t(hass, 'alarm.disarm'))); }}>
          <ha-icon icon="mdi:shield-off-outline"></ha-icon>${t(hass, 'alarm.disarm')}</button>`;
    const cfg: Actionable = { entity: id, tap_action: { action: 'more-info' } };
    return html`<div class="alarm-row clickable ${s.state}" style="--c:${cssColor(color, 'var(--state-icon-color)')}" tabindex="0"
      @pointerdown=${(e: PointerEvent) => this._alarmPress.down(e, e.currentTarget as HTMLElement, cfg)}
      @click=${(e: MouseEvent) => this._alarmPress.click(e, e.currentTarget as HTMLElement, cfg)}>
      <div class="icon small"><ha-icon .icon=${icon}></ha-icon></div>
      <span class="primary alarm-word ellipsis">${word}</span>
      <div class="alarm-btns">${buttons}</div>
    </div>`;
  }

  private _btn(label: string, fn: () => void): TemplateResult {
    return html`<button class="btn" @click=${(e: Event) => { e.stopPropagation(); fn(); }}>${label}</button>`;
  }

  private _detail(cat: Category, id: string): string {
    const s = this.hass!.states[id];
    const since = relativeTime(this.hass, s.last_changed);
    if (s.state === 'opening') return t(this.hass, 'state.opening');
    if (s.state === 'closing') return t(this.hass, 'state.closing');
    if (cat.domain === 'light') {
      const b = s.attributes.brightness;
      return [b != null ? `${Math.round(b / 2.55)} %` : '', t(this.hass, 'state.on_since', { t: since })].filter(Boolean).join(' · ');
    }
    if (cat.id === 'presence') return t(this.hass, 'state.since', { t: timeOfDay(this.hass, s.last_changed) });
    if (cat.domain === 'media_player') {
      const a = s.attributes;
      const what = [a.media_artist, a.media_title].filter(Boolean).join(' – ') || a.app_name || a.source || '';
      return [s.state === 'paused' ? this.hass!.formatEntityState?.(s) ?? s.state : '', what].filter(Boolean).join(' · ');
    }
    if (cat.domain === 'cover' && s.attributes.current_position != null && cat.id !== 'gate') return `${s.attributes.current_position} %`;
    return t(this.hass, 'state.open_since', { t: since });
  }

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const hass = this.hass;
    const cfg = applyResults({ info: this._config.info, tap_action: this._config.tap_action }, this._templates, this._results);
    const cats = this._categories;
    const items = collect(hass, cats, this._config.exclude, this._candidates());
    const floors = group(hass, items, cats, lang(hass));
    const count = (id: string) => items.filter((i) => i.category === id).length;
    const lights = cats.filter((c) => c.action === 'turn_off').reduce((n, c) => n + count(c.id), 0);
    const open = cats.filter((c) => c.action !== 'turn_off' && c.id !== 'presence' && count(c.id) > 0);
    const summary = open.length ? open.map((c) => this._qty(c, count(c.id))).join(' · ') : this._config.closed_summary ?? t(hass, 'rooms.closed_summary');
    // without a light category (e.g. a "doors and windows" card) the number on the right counts what is open
    const hasLights = cats.some((c) => c.action === 'turn_off');
    const opened = open.reduce((n, c) => n + count(c.id), 0);
    const big = hasLights ? lights : opened;
    const bigLabel = hasLights ? t(hass, lights === 1 ? 'rooms.lights_on_one' : 'rooms.lights_on_other') : t(hass, opened === 1 ? 'rooms.open_one' : 'rooms.open_other');
    const headerCfg: Actionable = { tap_action: cfg.tap_action };
    const clickable = !!cfg.tap_action && cfg.tap_action.action !== 'none';

    return html`
      <ha-card>
        <div class="header ${clickable ? 'clickable' : ''}" tabindex=${clickable ? '0' : nothing}
          @pointerdown=${clickable ? (e: PointerEvent) => this._headerPress.down(e, this, headerCfg) : undefined}
          @click=${clickable ? (e: MouseEvent) => this._headerPress.click(e, this, headerCfg) : undefined}>
          <div class="icon" style="--c:var(--primary-color)"><ha-icon .icon=${this._config.icon || 'mdi:floor-plan'}></ha-icon></div>
          <div class="titles">
            <div class="primary ellipsis">${this._config.title ?? t(hass, 'rooms.title')}${cfg.info ? html`<span class="secondary"> · ${cfg.info}</span>` : nothing}</div>
            <div class="secondary">${summary}</div>
          </div>
          <div class="state">
            <div class="value">${big}</div>
            <div class="secondary">${bigLabel}</div>
          </div>
        </div>
        ${this._alarm()}
        ${floors.map((f) => this._floor(f, cats))}
      </ha-card>
    `;
  }

  private _floor(f: ReturnType<typeof group>[number], cats: Category[]): TemplateResult | typeof nothing {
    const hass = this.hass!;
    const fl = hass.floors?.[f.floor_id];
    const name = f.floor_id === '_' ? t(hass, 'rooms.no_area') : fl?.name || f.floor_id;
    const icon = f.floor_id === '_' ? 'mdi:help-circle-outline' : floorIcon(fl?.level, fl?.icon);
    if (!f.areas.length) {
      if (this._config?.show_empty_floors === false) return nothing;
      return html`<div class="floor quiet"><ha-icon .icon=${icon}></ha-icon><span class="primary">${name}</span><span class="secondary">${this._config?.quiet_text ?? t(hass, 'rooms.all_quiet')}</span></div>`;
    }
    const lightCat = cats.filter((c) => c.action === 'turn_off');
    const floorLights = f.areas.flatMap((a) => a.categories.filter((c) => lightCat.some((l) => l.id === c.id)).flatMap((c) => c.entities));
    return html`
      <div class="floor">
        <ha-icon .icon=${icon}></ha-icon><span class="primary">${name}</span>
        ${floorLights.length
          ? this._btn(
              floorLights.length === 1 ? t(hass, 'rooms.turn_off_floor_one') : t(hass, 'rooms.turn_off_floor_other', { n: floorLights.length }),
              () => this._service('light.turn_off', floorLights),
            )
          : nothing}
      </div>
      <div class="areas">
        ${f.areas.map((a) => {
          const aname = a.area_id === '_' ? t(hass, 'rooms.other') : hass.areas[a.area_id]?.name || a.area_id;
          const keys = a.categories.map((c) => `${a.area_id}|${c.id}`);
          const rowOpen = keys.includes(this._open ?? '');
          return html`
            <div class="area clickable ${rowOpen ? 'selected' : ''}" aria-expanded=${rowOpen ? 'true' : 'false'}
              @click=${() => (this._open = rowOpen ? undefined : keys[0])}>
              <span class="area-name ellipsis">${aname}</span>
              <div class="chips">
                ${a.categories.map((c) => {
                  const cat = cats.find((x) => x.id === c.id)!;
                  const key = `${a.area_id}|${c.id}`;
                  return html`<button class="chip ${this._open === key ? 'selected' : ''}" style="--c:${cssColor(cat.color)}"
                    title=${this._qty(cat, c.entities.length)} aria-expanded=${this._open === key ? 'true' : 'false'}
                    @click=${(e: Event) => { e.stopPropagation(); this._open = this._open === key ? undefined : key; }}>
                    <ha-icon .icon=${cat.icon}></ha-icon>${c.entities.length > 1 ? html`<span>${c.entities.length}</span>` : nothing}
                  </button>`;
                })}
              </div>
            </div>
            ${a.categories.map((c) => {
              const key = `${a.area_id}|${c.id}`;
              if (this._open !== key) return nothing;
              const cat = cats.find((x) => x.id === c.id)!;
              return html`<div class="panel" style="--c:${cssColor(cat.color)}">
                ${c.entities.map((id) => html`
                  <div class="entity">
                    <div class="entity-main clickable" tabindex="0"
                      @click=${() => this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId: id } }))}>
                      <ha-state-icon .hass=${hass} .stateObj=${hass.states[id]}></ha-state-icon>
                      <span class="ellipsis"><span class="primary">${this._name(id)}</span><span class="secondary"> · ${this._detail(cat, id)}</span></span>
                    </div>
                    ${this._actionFor(cat, [id], true)}
                  </div>`)}
                ${c.entities.length > 1 || this._config?.area_path
                  ? html`<div class="all">
                      ${this._config?.area_path && a.area_id !== '_'
                        ? html`<button class="btn link" @click=${(e: Event) => { e.stopPropagation(); fireAction(this, { tap_action: { action: 'navigate', navigation_path: this._config!.area_path!.replace('{area}', a.area_id) } }, 'tap'); }}>
                            ${t(hass, 'rooms.open_area')}<ha-icon icon="mdi:chevron-right"></ha-icon></button>`
                        : nothing}
                      ${c.entities.length > 1 ? this._actionFor(cat, c.entities, false) : nothing}
                    </div>`
                  : nothing}
              </div>`;
            })}
          `;
        })}
      </div>
    `;
  }

  static styles = [
    baseStyles,
    css`
      .header {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .titles {
        flex: 1;
        min-width: 0;
      }
      .state {
        text-align: right;
      }
      .state .value {
        font-size: var(--ha-font-size-xl, 20px);
        font-weight: var(--ha-font-weight-medium, 500);
        line-height: 24px;
        color: var(--primary-text-color);
      }
      .floor {
        display: flex;
        align-items: center;
        gap: 8px;
        --mdc-icon-size: 18px;
        color: var(--secondary-text-color);
        margin-bottom: -6px;
      }
      .floor .primary {
        color: var(--primary-text-color);
      }
      .floor .btn {
        margin-left: auto;
      }
      .floor.quiet {
        margin-bottom: 0;
      }
      .areas {
        display: flex;
        flex-direction: column;
        border: 1px solid var(--casa-border);
        border-radius: var(--casa-inner-radius);
        overflow: hidden;
      }
      .area {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 6px 6px 12px;
        min-height: 36px;
      }
      .area + .area,
      .panel + .area {
        border-top: 1px solid var(--casa-border);
      }
      .area-name {
        flex: 1;
        min-width: 0;
        font-size: var(--ha-font-size-m, 14px);
        color: var(--primary-text-color);
      }
      .chips {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
        justify-content: flex-end;
      }
      button {
        font: inherit;
        border: none;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .chip {
        display: flex;
        align-items: center;
        gap: 2px;
        height: 32px;
        min-width: 32px;
        padding: 0 8px;
        border-radius: 16px;
        color: var(--c);
        background: color-mix(in srgb, var(--c) 18%, transparent);
        --mdc-icon-size: 18px;
        font-size: var(--ha-font-size-s, 12px);
        font-weight: var(--ha-font-weight-medium, 500);
        justify-content: center;
      }
      .chip.selected {
        box-shadow: inset 0 0 0 2px var(--c);
      }
      .panel {
        padding: 4px 6px 8px 12px;
        background: color-mix(in srgb, var(--c) 7%, transparent);
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .entity {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 36px;
      }
      .entity-main {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 8px;
        --mdc-icon-size: 20px;
        color: var(--c);
      }
      .entity-main .primary {
        font-weight: var(--ha-font-weight-normal, 400);
      }
      .all {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
      }
      .btn.link {
        margin-right: auto;
        display: inline-flex;
        align-items: center;
        padding: 0 4px 0 12px;
        color: var(--primary-text-color);
        background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
        --mdc-icon-size: 16px;
      }
      /* hover like the other cards (rows 5 % of the text colour), only where there is a real pointer */
      @media (hover: hover) {
        .area.clickable:hover,
        .entity-main:hover {
          background-color: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
        }
        .chip:hover {
          background: color-mix(in srgb, var(--c) 30%, transparent);
        }
        .btn:hover {
          background: color-mix(in srgb, var(--primary-color) 22%, transparent);
        }
      }
      .area.selected {
        background-color: color-mix(in srgb, var(--primary-text-color) 3%, transparent);
      }
      .entity-main {
        margin-left: -6px;
        padding: 0 6px;
        min-height: 36px;
        border-radius: var(--casa-inner-radius);
        cursor: pointer;
      }
      .media-btns {
        display: flex;
        gap: 6px;
      }
      .icon-btn {
        width: 32px;
        padding: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        --mdc-icon-size: 18px;
      }
      .alarm-row {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 40px;
        padding: 4px 6px 4px 6px;
        border-radius: var(--casa-inner-radius);
        background: color-mix(in srgb, var(--c) 12%, transparent);
      }
      .alarm-row.disarmed {
        background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
      }
      .alarm-row.triggered {
        animation: casa-alarm 1.2s ease-in-out infinite;
      }
      @keyframes casa-alarm {
        50% {
          background: color-mix(in srgb, var(--c) 30%, transparent);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .alarm-row.triggered {
          animation: none;
        }
      }
      .alarm-row .icon.small {
        background: none;
      }
      .alarm-word {
        flex: 1;
        min-width: 0;
      }
      .alarm-btns {
        display: flex;
        gap: 6px;
      }
      .alarm-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 0 10px 0 8px;
        --mdc-icon-size: 16px;
      }
      @media (hover: hover) {
        .alarm-row:hover {
          background: color-mix(in srgb, var(--c) 18%, transparent);
        }
        .alarm-row.disarmed:hover {
          background: color-mix(in srgb, var(--primary-text-color) 7%, transparent);
        }
      }
      .btn {
        height: 28px;
        padding: 0 12px;
        border-radius: 14px;
        color: var(--primary-color);
        background: color-mix(in srgb, var(--primary-color) 12%, transparent);
        font-size: var(--ha-font-size-s, 12px);
        font-weight: var(--ha-font-weight-medium, 500);
        white-space: nowrap;
      }
    `,
  ];
}
