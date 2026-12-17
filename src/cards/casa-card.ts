// casa-card — composable summary card with a native look.
//
// Header (tile-like icon, name, info line, state on the right) + a list of blocks:
//   line · bar · bars · tiles · image · actions · heading · text
// Any string field may be a Jinja template (rendered by Home Assistant, one subscription per card).

import { LitElement, html, nothing, css, type TemplateResult, type PropertyValues } from 'lit';
import { Press, withDefaults } from '../lib/actions';
import { cssColor } from '../lib/color';
import { lang, t } from '../lib/i18n';
import { baseStyles } from '../lib/styles';
import { TemplateSubscription, applyResults, asBool, asJson, asNumber, buildTemplate, collectTemplates } from '../lib/template';
import type { ActionConfig, Actionable, HassEntity, HomeAssistant } from '../lib/types';
import { entityIdsIn, onlyHassUnchanged } from '../lib/watch';

interface Base extends Actionable {
  visible?: unknown;
}

export interface HeaderConfig extends Base {
  name?: string;
  icon?: string;
  color?: string;
  info?: string;
  state?: string;
  state_info?: string;
  /** allow the info line to wrap (default: one line with ellipsis, so cards side by side stay aligned) */
  info_wrap?: boolean;
  /** small round badge on the icon (like the native tile): an icon, and its colour */
  badge?: string;
  badge_color?: string;
}

export interface LineBlock extends Base { type: 'line'; icon?: string; color?: string; text?: string; detail?: string; /** default true: › when it navigates */ chevron?: boolean; }
export interface HeadingBlock extends Base { type: 'heading'; icon?: string; text?: string; legend?: string; }
export interface TextBlock extends Base { type: 'text'; text?: string; }
export interface ImageBlock extends Base {
  type: 'image'; url?: string; width?: string; max_height?: string; height?: string;
  /** faded (e.g. a car that is away) */ dim?: unknown;
}
export interface BarBlock extends Base {
  type: 'bar'; value?: unknown; attribute?: string; min?: unknown; max?: unknown; marker?: unknown;
  color?: string; label?: string; caption?: string;
  /** moving stripes on the fill (e.g. charging) */ animated?: unknown;
}
export interface BarsRow extends Base {
  name?: string; icon?: string; value?: unknown; attribute?: string; display?: string; unit?: string;
  marker?: unknown; color?: string; secondary?: string; secondary_color?: string; precision?: number;
}
export interface BarsBlock extends Base {
  type: 'bars'; rows?: BarsRow[] | string; min?: unknown; max?: unknown; color?: string; precision?: number; unit?: string;
}
export interface TileItem extends Base {
  name?: string; icon?: string; value?: string; unit?: string; color?: string; bar?: unknown; attribute?: string;
  /** second line under the value (small, one line) */
  detail?: string;
  /** stacked bar: [{value, color}] (proportions of the total) */
  segments?: { value: unknown; color?: string }[] | string;
  /** rotate the icon (seconds per turn; 0/empty = still) — fans */
  spin?: unknown;
}
export interface TilesBlock extends Base {
  type: 'tiles'; items?: TileItem[] | string; columns?: number;
  /** icon + value only; the name becomes a tooltip */ compact?: boolean;
  /** false: no bar row under the tiles (default true, an empty track keeps tiles aligned) */ bar?: boolean;
  /** false: no chevron on tiles that navigate (default true: a small › marks the ones that open another view) */ chevron?: boolean;
}
export interface ActionItem extends Base { name?: string; icon?: string; color?: string; }
export interface ActionsBlock extends Base { type: 'actions'; items?: ActionItem[] | string; }

export type Block = LineBlock | HeadingBlock | TextBlock | ImageBlock | BarBlock | BarsBlock | TilesBlock | ActionsBlock;

export interface CasaCardConfig extends HeaderConfig {
  type: string;
  hide_header?: boolean;
  /** the card's tap/hold actions apply to the whole card (blocks with their own action keep theirs) */
  whole_card?: boolean;
  blocks?: Block[];
  variables?: Record<string, string>;
  prelude?: string;
}

const clamp = (x: number, a = 0, b = 100) => Math.min(b, Math.max(a, x));

export class CasaCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _results: { state: true },
    _error: { state: true },
  };

  hass?: HomeAssistant;
  private _config?: CasaCardConfig;
  private _results?: string[];
  private _error?: string;
  private _templates: string[] = [];
  private _template = '';
  private _sub = new TemplateSubscription((r, e) => {
    this._error = e;
    if (r) this._results = r;
  });
  private _presses = new WeakMap<HTMLElement, Press>();

  static getStubConfig(): CasaCardConfig {
    return { type: 'custom:casa-card', name: 'Casa', icon: 'mdi:home', info: '{{ now().strftime("%H:%M") }}' };
  }

  setConfig(config: CasaCardConfig): void {
    if (!config) throw new Error('Invalid configuration');
    this._config = config;
    this._templates = collectTemplates(config);
    this._template = this._templates.length ? buildTemplate(this._templates, config.variables, config.prelude) : '';
    this._results = undefined;
    this._error = undefined;
    if (this.isConnected) this._subscribe();
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._subscribe();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._sub.stop();
  }

  private _watch?: Set<string>;

  /** re-render only when a watched entity (or the config / results) changed — see lib/watch.ts */
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (changed.has('_config') || changed.has('_results')) this._watch = undefined;
    if (!this._watch && this.hass) this._watch = entityIdsIn(this.hass, [this._config, this._results]);
    return !onlyHassUnchanged(changed, this.hass, this._watch || []);
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has('hass')) this._subscribe();
  }

  private _subscribe(): void {
    if (!this.hass || !this._config) return;
    this._sub.update(this.hass, this._template, { user: this.hass.user?.name ?? '', user_id: this.hass.user?.id ?? '' });
  }

  getCardSize(): number {
    return 1 + (this._config?.blocks?.length ?? 0);
  }

  getGridOptions() {
    return { columns: 12, min_columns: 4 };
  }

  // ---------------------------------------------------------------- helpers

  /** One Press per DOM element: config objects are rebuilt on every render (each state change), the element is not. */
  private _press(el: HTMLElement): Press {
    let p = this._presses.get(el);
    if (!p) {
      p = new Press();
      this._presses.set(el, p);
    }
    return p;
  }

  /** Spreads tap/hold handling on an element; returns nothing if the item has no action. */
  private _act(item: Actionable, fallback?: ActionConfig): { cfg: Actionable; on: boolean } {
    const cfg = withDefaults(item, fallback);
    const on = !!cfg.tap_action && cfg.tap_action.action !== 'none';
    return { cfg, on: on || !!(cfg.hold_action && cfg.hold_action.action !== 'none') };
  }

  private _bind(item: Actionable, fallback?: ActionConfig) {
    const { cfg, on } = this._act(item, fallback);
    if (!on) return { cls: '', down: undefined, click: undefined, key: undefined, tab: undefined, cfg: undefined as Actionable | undefined };
    return {
      cfg: cfg as Actionable | undefined,
      cls: 'clickable',
      down: (e: PointerEvent) => this._press(e.currentTarget as HTMLElement).down(e, e.currentTarget as HTMLElement, cfg),
      click: (e: MouseEvent) => this._press(e.currentTarget as HTMLElement).click(e, e.currentTarget as HTMLElement, cfg),
      key: (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          (e.currentTarget as HTMLElement).dispatchEvent(
            new CustomEvent('hass-action', { bubbles: true, composed: true, detail: { config: cfg, action: 'tap' } }),
          );
        }
      },
      tab: '0',
    };
  }

  private _stateObj(entity?: string): HassEntity | undefined {
    return entity ? this.hass?.states[entity] : undefined;
  }

  private _fmtNumber(v: number, precision?: number): string {
    if (isNaN(v)) return '—';
    return new Intl.NumberFormat(lang(this.hass), {
      maximumFractionDigits: precision ?? 1,
      minimumFractionDigits: precision ?? 0,
    }).format(v);
  }

  /** Numeric value: explicit value, else attribute, else state of the entity. */
  private _value(item: { value?: unknown; attribute?: string; entity?: string }): number {
    if (item.value !== undefined && item.value !== null && item.value !== '') return asNumber(item.value);
    const s = this._stateObj(item.entity);
    if (!s) return NaN;
    return asNumber(item.attribute ? s.attributes[item.attribute] : s.state);
  }

  private _display(item: BarsRow | TileItem, fallbackUnit?: string, precision?: number): string {
    if ('display' in item && item.display !== undefined) return String(item.display);
    const s = this._stateObj(item.entity);
    if ((item.value === undefined || item.value === '') && s && !item.attribute && this.hass?.formatEntityState) {
      return this.hass.formatEntityState(s);
    }
    const v = this._value(item);
    const unit = item.unit ?? fallbackUnit ?? (s && !item.attribute ? s.attributes.unit_of_measurement : undefined);
    return isNaN(v) ? String(item.value ?? '—') : `${this._fmtNumber(v, precision)}${unit ? ` ${unit}` : ''}`;
  }

  private _icon(icon: string | undefined, entity?: string): TemplateResult {
    const s = this._stateObj(entity);
    if (!icon && s) return html`<ha-state-icon .hass=${this.hass} .stateObj=${s}></ha-state-icon>`;
    return html`<ha-icon .icon=${icon || 'mdi:information-outline'}></ha-icon>`;
  }

  // ---------------------------------------------------------------- render

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const c = applyResults(this._config, this._templates, this._results);
    const pending = this._templates.length > 0 && !this._results;
    const blocks = (c.blocks || []).filter((b) => asBool(b.visible));
    return html`
      ${c.whole_card ? this._wholeCard(c, pending, blocks) : html`<ha-card>
        ${c.hide_header ? nothing : this._header(c, pending)}
        ${blocks.map((b) => this._block(b))}
        ${this._error ? html`<div class="error">${t(this.hass, 'error.template')}: ${this._error}</div>` : nothing}
      </ha-card>`}
    `;
  }

  private _wholeCard(c: CasaCardConfig, pending: boolean, blocks: Block[]): TemplateResult {
    const b = this._bind(c);
    return html`<ha-card class="whole ${b.cls}" tabindex=${b.tab ?? nothing} @pointerdown=${b.down} @click=${b.click} @keydown=${b.key}>
      ${c.hide_header ? nothing : this._header(c, pending, false)}
      ${blocks.map((x) => this._block(x))}
      ${this._error ? html`<div class="error">${t(this.hass!, 'error.template')}: ${this._error}</div>` : nothing}
    </ha-card>`;
  }

  private _header(c: CasaCardConfig, pending: boolean, act = true): TemplateResult {
    const s = this._stateObj(c.entity);
    const b = act ? this._bind(c) : { cls: '', down: undefined, click: undefined, key: undefined, tab: undefined, cfg: undefined };
    const state = c.state ?? (s && this.hass?.formatEntityState ? this.hass.formatEntityState(s) : undefined);
    const name = c.name ?? (s?.attributes.friendly_name as string | undefined) ?? '';
    return html`
      <div class="header ${b.cls}" tabindex=${b.tab ?? nothing} @pointerdown=${b.down} @click=${b.click} @keydown=${b.key}>
        <div class="icon" style="--c:${cssColor(c.color, 'var(--primary-color)')}">${this._icon(c.icon, c.entity)}
          ${c.badge ? html`<div class="badge" style="--b:${cssColor(c.badge_color, 'var(--c)')}"><ha-icon .icon=${c.badge}></ha-icon></div>` : nothing}
        </div>
        <div class="titles">
          <div class="primary ellipsis">${name}</div>
          ${c.info || pending ? html`<div class="secondary info ${c.info_wrap ? '' : 'ellipsis'}">${c.info ?? '\u00a0'}</div>` : nothing}
        </div>
        ${state
          ? html`<div class="state">
              <div class="value">${state}</div>
              ${c.state_info ? html`<div class="secondary">${c.state_info}</div>` : nothing}
            </div>`
          : nothing}
      </div>
    `;
  }

  private _block(b: Block): TemplateResult | typeof nothing {
    switch (b.type) {
      case 'line':
        return this._line(b);
      case 'heading': {
        // a heading can lead somewhere (e.g. "A consumir agora ›" → the consumption view)
        const k = this._bind(b);
        const nav = k.cfg?.tap_action?.action === 'navigate';
        return html`<div class="heading secondary ${k.cls}" tabindex=${k.tab ?? nothing} @pointerdown=${k.down} @click=${k.click} @keydown=${k.key}>
          ${b.icon ? html`<ha-icon .icon=${b.icon}></ha-icon>` : nothing}<span>${b.text}</span>
          ${b.legend ? html`<span class="legend"><i></i>${b.legend}</span>` : nothing}
          ${nav ? html`<ha-icon class="heading-chev" icon="mdi:chevron-right"></ha-icon>` : nothing}
        </div>`;
      }
      case 'text':
        return html`<div class="text secondary">${b.text}</div>`;
      case 'image':
        return this._image(b);
      case 'bar':
        return this._bar(b);
      case 'bars':
        return this._bars(b);
      case 'tiles':
        return this._tiles(b);
      case 'actions':
        return this._actions(b);
      default:
        return nothing;
    }
  }

  private _line(b: LineBlock): TemplateResult {
    const k = this._bind(b);
    return html`
      <div class="line ${k.cls}" style="--c:${cssColor(b.color, 'var(--primary-color)')}" tabindex=${k.tab ?? nothing}
        @pointerdown=${k.down} @click=${k.click} @keydown=${k.key}>
        <div class="icon small">${this._icon(b.icon, b.entity)}</div>
        <div class="line-text">
          <span class="primary">${b.text}</span>${b.detail ? html`<span class="secondary"> · ${b.detail}</span>` : nothing}
        </div>
        ${b.chevron !== false && k.cfg?.tap_action?.action === 'navigate' ? html`<ha-icon class="line-chev" icon="mdi:chevron-right"></ha-icon>` : nothing}
      </div>
    `;
  }

  private _image(b: ImageBlock): TemplateResult | typeof nothing {
    if (!b.url) return nothing;
    const k = this._bind(b);
    return html`<div class="image ${k.cls} ${asBool(b.dim, false) ? 'dim' : ''}" tabindex=${k.tab ?? nothing} @pointerdown=${k.down} @click=${k.click} @keydown=${k.key}>
      <img src=${b.url} alt="" draggable="false"
        style="width:${b.width ?? '80%'};${b.height ? `height:${b.height}` : `max-height:${b.max_height ?? '120px'}`}" />
    </div>`;
  }

  private _bar(b: BarBlock): TemplateResult {
    const v = this._value(b);
    const min = isNaN(asNumber(b.min)) ? 0 : asNumber(b.min);
    const max = isNaN(asNumber(b.max)) ? 100 : asNumber(b.max);
    const mk = asNumber(b.marker);
    const p = (x: number) => clamp((100 * (x - min)) / (max - min || 1));
    const k = this._bind(b);
    return html`
      <div class="bar ${k.cls}" tabindex=${k.tab ?? nothing} @pointerdown=${k.down} @click=${k.click} @keydown=${k.key}>
        <div class="track" style="--c:${cssColor(b.color, 'var(--primary-color)')}">
          <div class="fill ${asBool(b.animated, false) ? 'animated' : ''}" style="width:${isNaN(v) ? 0 : Math.max(2, p(v))}%"></div>
          ${isNaN(mk) ? nothing : html`<div class="marker" style="left:${p(mk)}%"></div>`}
        </div>
        ${b.label || b.caption
          ? html`<div class="bar-labels secondary"><span>${b.label ?? ''}</span><span>${b.caption ?? ''}</span></div>`
          : nothing}
      </div>
    `;
  }

  private _bars(b: BarsBlock): TemplateResult {
    const rows = asJson<BarsRow[]>(b.rows, []).filter((r) => asBool(r.visible));
    const vals = rows.map((r) => this._value(r));
    const marks = rows.map((r) => asNumber(r.marker));
    let min = asNumber(b.min);
    let max = asNumber(b.max);
    if (isNaN(min) || isNaN(max)) {
      const all = [...vals, ...marks].filter((x) => !isNaN(x));
      const lo = all.length ? Math.min(...all) : 0;
      const hi = all.length ? Math.max(...all) : 100;
      const pad = Math.max(1, (hi - lo) * 0.25);
      if (isNaN(min)) min = Math.floor(lo - pad);
      if (isNaN(max)) max = Math.ceil(hi + pad);
    }
    const p = (x: number) => clamp((100 * (x - min)) / (max - min || 1));
    return html`
      <div class="bars">
        ${rows.map((r, i) => {
          const k = this._bind(r);
          const v = vals[i];
          const color = cssColor(r.color ?? b.color, 'var(--primary-color)');
          return html`
            <div class="bars-row ${k.cls}" tabindex=${k.tab ?? nothing} @pointerdown=${k.down} @click=${k.click} @keydown=${k.key}>
              <span class="bars-name ellipsis">${r.name ?? this._stateObj(r.entity)?.attributes.friendly_name ?? ''}</span>
              <div class="track" style="--c:${color}">
                <div class="fill" style="width:${isNaN(v) ? 0 : Math.max(2, p(v))}%"></div>
                ${isNaN(marks[i]) ? nothing : html`<div class="marker" style="left:${p(marks[i])}%"></div>`}
              </div>
              <span class="bars-value">${this._display(r, b.unit, r.precision ?? b.precision)}</span>
              <span class="bars-secondary secondary" style=${r.secondary_color ? `color:${cssColor(r.secondary_color)}` : ''}>${r.secondary ?? ''}</span>
            </div>
          `;
        })}
      </div>
    `;
  }

  private _tiles(b: TilesBlock): TemplateResult {
    const items = asJson<TileItem[]>(b.items, []).filter((x) => asBool(x.visible));
    const cols = b.columns ?? Math.min(Math.max(items.length, 1), 4);
    return html`
      <div class="tiles" style="grid-template-columns:repeat(${cols}, minmax(0, 1fr))">
        ${items.map((it) => {
          const k = this._bind(it);
          const bar = asNumber(it.bar);
          const color = cssColor(it.color, 'var(--primary-color)');
          const spin = asNumber(it.spin);
          return html`
            <div class="tile ${k.cls} ${b.compact ? 'compact' : ''}" style="--c:${color}" tabindex=${k.tab ?? nothing}
              title=${b.compact ? it.name ?? '' : nothing}
              @pointerdown=${k.down} @click=${k.click} @keydown=${k.key}>
              <div class="tile-top">
                ${it.icon ? html`<div class="icon small ${spin > 0 ? 'spin' : ''}" style=${spin > 0 ? `--spin:${spin}s` : ''}>${this._icon(it.icon, it.entity)}</div>` : nothing}
                <div class="tile-text">
                  ${b.compact ? nothing : html`<div class="secondary tile-name">${it.name ?? ''}</div>`}
                  <div class="primary tile-value ellipsis">${it.value !== undefined ? html`${it.value}${it.unit ? html`<span class="unit"> ${it.unit}</span>` : nothing}` : this._display(it)}</div>
                  ${it.detail ? html`<div class="secondary tile-detail ellipsis" title=${it.detail}>${it.detail}</div>` : nothing}
                </div>
              </div>
              ${b.bar === false ? nothing : this._tileBar(it, bar)}
              ${b.chevron !== false && k.cfg?.tap_action?.action === 'navigate' ? html`<ha-icon class="nav-chev" icon="mdi:chevron-right"></ha-icon>` : nothing}
            </div>
          `;
        })}
      </div>
    `;
  }

  private _tileBar(it: TileItem, bar: number): TemplateResult | typeof nothing {
    const segs = asJson<{ value: unknown; color?: string }[]>(it.segments, []).map((x) => ({ v: Math.max(0, asNumber(x.value) || 0), c: x.color }));
    const total = segs.reduce((a, x) => a + x.v, 0);
    if (total > 0) {
      return html`<div class="track thin segments">${segs.filter((x) => x.v > 0).map(
        (x) => html`<div style="flex:${x.v / total};background:${cssColor(x.c, 'var(--primary-color)')}"></div>`,
      )}</div>`;
    }
    if (isNaN(bar)) return html`<div class="track thin empty"></div>`;
    return html`<div class="track thin"><div class="fill" style="width:${clamp(bar)}%"></div></div>`;
  }

  private _actions(b: ActionsBlock): TemplateResult {
    const items = asJson<ActionItem[]>(b.items, []).filter((x) => asBool(x.visible));
    return html`
      <div class="actions">
        ${items.map((it) => {
          const k = this._bind(it);
          return html`<div class="action ${k.cls}" style="--c:${cssColor(it.color, 'var(--primary-color)')}" tabindex=${k.tab ?? nothing}
            @pointerdown=${k.down} @click=${k.click} @keydown=${k.key}>
            ${it.icon ? html`<ha-icon .icon=${it.icon}></ha-icon>` : nothing}<span>${it.name ?? ''}</span>
          </div>`;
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
        min-height: 40px;
      }
      .titles {
        flex: 1;
        min-width: 0;
      }
      .state {
        text-align: right;
        flex: none;
        max-width: 50%;
      }
      .state .value {
        font-size: var(--ha-font-size-l, 16px);
        font-weight: var(--ha-font-weight-medium, 500);
        line-height: 20px;
        color: var(--primary-text-color);
        white-space: nowrap;
      }
      .line {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 6px 8px;
        border-radius: var(--casa-inner-radius);
        background: color-mix(in srgb, var(--c) 12%, transparent);
      }
      .line .icon.small {
        background: none;
      }
      .line-text {
        flex: 1;
        min-width: 0;
        line-height: 18px;
      }
      .line-text .primary {
        font-weight: var(--ha-font-weight-normal, 400);
      }
      .heading {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-bottom: -4px;
        --mdc-icon-size: 16px;
        text-transform: none;
        font-weight: var(--ha-font-weight-medium, 500);
      }
      .heading .legend {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: var(--ha-font-weight-normal, 400);
      }
      .heading .legend i {
        display: inline-block;
        width: 2px;
        height: 12px;
        border-radius: 1px;
        background: var(--primary-text-color);
      }
      .text {
        line-height: 18px;
      }
      .badge {
        position: absolute;
        right: -3px;
        bottom: -3px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--b);
        color: var(--white-color, #fff);
        --mdc-icon-size: 12px;
        box-shadow: 0 0 0 2px var(--ha-card-background, var(--card-background-color, #fff));
      }
      .badge ha-icon {
        display: flex;
      }
      .image.dim img {
        opacity: 0.4;
        filter: grayscale(0.5);
      }
      .fill.animated {
        background-image: linear-gradient(45deg, rgba(255, 255, 255, 0.28) 25%, transparent 25%, transparent 50%,
          rgba(255, 255, 255, 0.28) 50%, rgba(255, 255, 255, 0.28) 75%, transparent 75%, transparent);
        background-size: 16px 16px;
        animation: casa-stripes 1s linear infinite;
      }
      @keyframes casa-stripes {
        to {
          background-position: 16px 0;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .fill.animated {
          animation: none;
        }
      }
      .image {
        display: flex;
        justify-content: center;
      }
      .image img {
        object-fit: contain;
        pointer-events: none;
      }
      .bar-labels {
        display: flex;
        justify-content: space-between;
        margin-top: 6px;
      }
      .bars {
        display: grid;
        grid-template-columns: minmax(72px, auto) minmax(40px, 1fr) auto auto;
        align-items: center;
        column-gap: 10px;
        row-gap: 0;
      }
      .bars-row {
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: subgrid;
        align-items: center;
        padding: 5px 6px;
        margin: 0 -6px;
        border-radius: var(--casa-inner-radius);
        transition: background-color 120ms ease-in-out;
      }
      .bars-row.clickable:hover,
      .bars-row.clickable:focus-visible {
        background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
      }
      .bars-name {
        font-size: var(--ha-font-size-m, 14px);
        color: var(--primary-text-color);
      }
      .bars-row .track {
        padding: 0;
      }
      .bars-value {
        font-size: var(--ha-font-size-m, 14px);
        font-weight: var(--ha-font-weight-medium, 500);
        text-align: right;
        white-space: nowrap;
        color: var(--primary-text-color);
      }
      .bars-secondary {
        text-align: right;
        white-space: nowrap;
        min-width: 32px;
      }
      .tiles {
        display: grid;
        gap: 8px;
      }
      .nav-chev {
        position: absolute;
        top: 6px;
        right: 4px;
        --mdc-icon-size: 18px;
        color: var(--secondary-text-color);
        opacity: 0.7;
        pointer-events: none;
      }
      .heading-chev {
        margin-left: auto;
        --mdc-icon-size: 18px;
      }
      .line-chev {
        margin-left: auto;
        flex: none;
        --mdc-icon-size: 18px;
        color: var(--secondary-text-color);
      }
      .tile {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px 10px;
        border-radius: var(--casa-inner-radius);
        border: 1px solid var(--casa-border);
        min-width: 0;
      }
      ha-card.whole.clickable:hover {
        background-color: color-mix(in srgb, var(--primary-text-color) 4%, var(--ha-card-background, var(--card-background-color, #fff)));
      }
      .tile.clickable:hover,
      .line.clickable:hover,
      .image.clickable:hover {
        background-color: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
      }
      .line.clickable:hover {
        background-color: color-mix(in srgb, var(--c) 18%, transparent);
      }
      .tile-top {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .tile-text {
        min-width: 0;
        flex: 1;
      }
      /* narrow tiles (3 per row on a phone): icon above the text, so names and values keep their width */
      .tile {
        container-type: inline-size;
      }
      @container (max-width: 150px) {
        .tile-top {
          flex-direction: column;
          align-items: flex-start;
          gap: 6px;
        }
        .tile-text {
          width: 100%;
        }
      }
      .tile.compact {
        padding: 8px;
        gap: 6px;
      }
      .tile.compact .tile-top {
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
      }
      .tile.compact .tile-text {
        width: 100%;
      }
      .tile.compact .tile-value {
        font-size: var(--ha-font-size-m, 14px);
      }
      .icon.spin ha-icon,
      .icon.spin ha-state-icon {
        animation: casa-spin var(--spin, 2s) linear infinite;
      }
      @keyframes casa-spin {
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .icon.spin ha-icon,
        .icon.spin ha-state-icon {
          animation: none;
        }
      }
      .tile-name {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .tile-value {
        font-size: var(--ha-font-size-l, 16px);
      }
      .unit {
        font-size: var(--ha-font-size-s, 12px);
        font-weight: var(--ha-font-weight-normal, 400);
        color: var(--secondary-text-color);
      }
      .track.thin {
        height: 4px;
        margin-top: auto;
      }
      .track.empty {
        background: none;
      }
      .segments {
        display: flex;
        gap: 2px;
        overflow: hidden;
      }
      .segments > div {
        min-width: 3px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .action {
        display: flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        padding: 0 12px;
        border-radius: 16px;
        color: var(--c);
        background: color-mix(in srgb, var(--c) 14%, transparent);
        font-size: var(--ha-font-size-m, 14px);
        font-weight: var(--ha-font-weight-medium, 500);
        --mdc-icon-size: 18px;
      }
    `,
  ];
}
