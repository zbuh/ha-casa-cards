// casa-top-card — the top bar of a view, full width: title, alarm, people, notifications and round action buttons.
// One row (alarm · people | notifications); notifications that do not fit wrap inside their own area.
// - Alarm: shield coloured by state; disarmed = icon only, otherwise icon + the state word (native translation).
// - People: avatars only. Home = full colour; away = faded; in another zone = faded + the zone's icon as a badge.
//   Name and place in the tooltip.
// - Notifications: casa-badge-like configs (icon, text, color, severity, tap_action) with native `visibility` conditions
//   (evaluated here). Critical ones = a banner with the text (full width). The others = a round icon in their colour,
//   no text, with a small counter when the text has a short value (auto: the part after the last " · ", e.g. "2",
//   "85%", "1h20", or `short:` explicitly). Hold = the full text in a native toast; desktop also has it as a tooltip.
//   All templates of the visible ones in one render_template subscription.

import { LitElement, html, nothing, css, type PropertyValues, type TemplateResult } from 'lit';
import { Press } from '../lib/actions';
import { cssColor } from '../lib/color';
import { type Condition, visible } from '../lib/conditions';
import { TemplateSubscription, applyResults, buildTemplate, collectTemplates } from '../lib/template';
import type { Actionable, HassEntity, HomeAssistant } from '../lib/types';
import { entityIdsIn, onlyHassUnchanged } from '../lib/watch';

interface Pill extends Actionable {
  icon?: string;
  text?: string;
  /** small value on the icon; default: derived from the text ("Baterias · 2" → "2"); "" = none */
  short?: string;
  color?: string;
  severity?: 'critical' | 'warning' | 'info';
  visibility?: Condition[];
}

/** "Baterias · 2" → "2", "Zoe · 18 %" → "18%", "Quarto a dormir · 1h 20" → "1h20", "Natal · faltam 8 dias" → "8"; no digit → "". */
export function shortValue(text?: string): string {
  if (!text || !text.includes(' · ')) return '';
  const last = text.slice(text.lastIndexOf(' · ') + 3).trim();
  if (!/\d/.test(last)) return '';
  const compact = last.replace(/\s+/g, '');
  if (compact.length <= 5) return compact;
  const n = last.match(/\d+(?:[.,]\d+)?/);
  return n ? n[0] : '';
}

export interface CasaTopConfig {
  type: string;
  /** view title on the left (the tabs only have icons) */
  title?: string;
  icon?: string;
  /** round buttons on the right (e.g. ⚙ → the view's settings), with native `visibility` conditions */
  actions?: Pill[];
  alarm?: string;
  alarm_tap_action?: Actionable['tap_action'];
  persons?: string[];
  pills?: Pill[];
}

const ALARM: Record<string, { icon: string; color: string }> = {
  disarmed: { icon: 'mdi:shield-off-outline', color: 'disabled' },
  armed_home: { icon: 'mdi:shield-home', color: 'green' },
  armed_away: { icon: 'mdi:shield-lock', color: 'green' },
  armed_night: { icon: 'mdi:shield-moon', color: 'indigo' },
  armed_vacation: { icon: 'mdi:shield-airplane', color: 'green' },
  armed_custom_bypass: { icon: 'mdi:security', color: 'green' },
  arming: { icon: 'mdi:shield-sync', color: 'amber' },
  pending: { icon: 'mdi:shield-alert-outline', color: 'amber' },
  triggered: { icon: 'mdi:shield-alert', color: 'red' },
};

export class CasaTopCard extends LitElement {
  static properties = { hass: { attribute: false }, _config: { state: true }, _results: { state: true } };

  hass?: HomeAssistant;
  private _config?: CasaTopConfig;
  private _results?: string[];
  private _tpl: string[] = [];
  /** last rendered value of each template, kept across changes of the visible set (no blink when one appears) */
  private _values = new Map<string, string>();
  private _sub = new TemplateSubscription((r) => {
    if (!r) return;
    this._tpl.forEach((t, i) => this._values.set(t, r[i]));
    this._results = r;
  });
  private _alarmPress = new Press();
  private _personPress = new Press();
  private _presses = new WeakMap<HTMLElement, Press>();

  static getStubConfig(hass: HomeAssistant): CasaTopConfig {
    const ids = Object.keys(hass?.states || {});
    return { type: 'custom:casa-top-card', alarm: ids.find((x) => x.startsWith('alarm_control_panel.')), persons: ids.filter((x) => x.startsWith('person.')) };
  }

  setConfig(config: CasaTopConfig): void {
    this._config = config;
    this._results = undefined;
    this._tpl = [];
    this._values.clear();
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._sub.stop();
  }

  getCardSize(): number {
    return 1;
  }

  getGridOptions() {
    return { columns: 'full', min_columns: 12 };
  }

  /** visible notifications (index into config.pills) */
  private _visible(): number[] {
    const hass = this.hass!;
    const mm = (q: string) => window.matchMedia(q).matches;
    return (this._config?.pills || []).map((p, i) => (visible(hass, p.visibility, mm) ? i : -1)).filter((i) => i >= 0);
  }

  private _visibleActions(): Pill[] {
    const mm = (q: string) => window.matchMedia(q).matches;
    return (this._config?.actions || []).filter((a) => visible(this.hass!, a.visibility, mm));
  }

  private _watch?: Set<string>;

  /** re-render only when a watched entity (or the config / results) changed — see lib/watch.ts */
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (changed.has('_config') || changed.has('_results')) this._watch = undefined;
    if (!this._watch && this.hass) this._watch = entityIdsIn(this.hass, [this._config, this._results]);
    return !onlyHassUnchanged(changed, this.hass, this._watch || []);
  }

  protected willUpdate(changed: PropertyValues): void {
    if (!this.hass || !this._config || !(changed.has('hass') || changed.has('_config'))) return;
    const shown = this._visible().map((i) => this._config!.pills![i]);
    const tpl = collectTemplates([...shown, ...this._visibleActions()]);
    const key = tpl.join('\u0000');
    if (key !== this._tpl.join('\u0000')) {
      this._tpl = tpl;
      // indexes change with the visible set: rebuild from the values already known, the new ones arrive with the next result
      this._results = tpl.map((t) => this._values.get(t) ?? '');
    }
    if (this.isConnected) this._sub.update(this.hass, tpl.length ? buildTemplate(tpl) : '', {});
  }

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const ready = !this._tpl.length || !!this._results;
    // a notification whose text is still unknown (just appeared) waits for its first result instead of showing raw Jinja
    const shown = (ready ? this._visible().map((i) => applyResults(this._config!.pills![i], this._tpl, this._results)) : [])
      // a notification whose template renders to an empty text is hidden (visibility by template, e.g. a problem count of 0)
      .filter((p) => p.text === undefined || String(p.text).trim() !== '');
    const critical = shown.filter((p) => p.severity === 'critical');
    // actions accept templates too (icon/colour by state), rendered in the same subscription
    const acts = (ready ? this._visibleActions() : []).map((a) => ({ ...applyResults(a, this._tpl, this._results), short: '' }));
    const others = [...shown.filter((p) => p.severity !== 'critical'), ...acts];
    return html`
      <ha-card>
        <div class="bar">
          <div class="who">
            ${this._config.title
              ? html`<div class="title">${this._config.icon ? html`<ha-icon .icon=${this._config.icon}></ha-icon>` : nothing}<span>${this._config.title}</span></div>`
              : nothing}
            ${this._alarm()}
            ${(this._config.persons || []).map((p) => this._person(p))}
          </div>
          ${others.length ? html`<div class="notes">${others.map((p) => this._note(p))}</div>` : nothing}
        </div>
        ${critical.map((p) => this._banner(p))}
      </ha-card>
    `;
  }

  private _press(el: HTMLElement): Press {
    let p = this._presses.get(el);
    if (!p) this._presses.set(el, (p = new Press()));
    return p;
  }

  private _cfg(p: Pill): Actionable {
    return { entity: p.entity, tap_action: p.tap_action ?? (p.entity ? { action: 'more-info' } : { action: 'none' }), hold_action: p.hold_action };
  }

  private _toast(text?: string): void {
    if (text) this.dispatchEvent(new CustomEvent('hass-notification', { bubbles: true, composed: true, detail: { message: text } }));
  }

  private _note(p: Pill): TemplateResult {
    const cfg = this._cfg(p);
    const short = p.short !== undefined ? p.short : shortValue(p.text);
    const hold = p.hold_action ? undefined : () => this._toast(p.text);
    return html`<div class="note ${p.severity ?? 'info'}" style="--c:${cssColor(p.color, 'var(--state-icon-color)')}" role="button" tabindex="0"
      title=${p.text ?? ''} aria-label=${p.text ?? ''}
      @pointerdown=${(e: PointerEvent) => this._press(e.currentTarget as HTMLElement).down(e, e.currentTarget as HTMLElement, cfg, hold)}
      @click=${(e: MouseEvent) => this._press(e.currentTarget as HTMLElement).click(e, e.currentTarget as HTMLElement, cfg)}
      @contextmenu=${(e: Event) => e.preventDefault()}>
      <ha-icon .icon=${p.icon || 'mdi:information-outline'}></ha-icon>
      ${short ? html`<span class="count">${short}</span>` : nothing}
    </div>`;
  }

  private _banner(p: Pill): TemplateResult {
    const cfg = this._cfg(p);
    return html`<div class="banner" style="--c:${cssColor(p.color, 'var(--error-color, var(--red-color))')}" role="button" tabindex="0"
      @pointerdown=${(e: PointerEvent) => this._press(e.currentTarget as HTMLElement).down(e, e.currentTarget as HTMLElement, cfg)}
      @click=${(e: MouseEvent) => this._press(e.currentTarget as HTMLElement).click(e, e.currentTarget as HTMLElement, cfg)}>
      <ha-icon .icon=${p.icon || 'mdi:alert'}></ha-icon><span>${p.text ?? ''}</span>
    </div>`;
  }

  private _alarm(): TemplateResult | typeof nothing {
    const id = this._config!.alarm;
    const s = id ? this.hass!.states[id] : undefined;
    if (!id || !s) return nothing;
    const m = ALARM[s.state] || { icon: 'mdi:shield-outline', color: 'disabled' };
    const word = s.state === 'disarmed' ? '' : this.hass!.formatEntityState?.(s) ?? s.state;
    const cfg: Actionable = { entity: id, tap_action: this._config!.alarm_tap_action ?? { action: 'more-info' }, hold_action: { action: 'more-info' } };
    return html`<div class="alarm ${s.state} ${word ? 'with-word' : ''}" style="--c:${cssColor(m.color, 'var(--state-icon-color)')}"
      role="button" tabindex="0" title=${this.hass!.formatEntityState?.(s) ?? s.state}
      @pointerdown=${(e: PointerEvent) => this._alarmPress.down(e, e.currentTarget as HTMLElement, cfg)}
      @click=${(e: MouseEvent) => this._alarmPress.click(e, e.currentTarget as HTMLElement, cfg)}>
      <ha-icon .icon=${m.icon}></ha-icon>${word ? html`<span>${word}</span>` : nothing}
    </div>`;
  }

  private _zone(s: HassEntity): HassEntity | undefined {
    if (s.state === 'home' || s.state === 'not_home') return undefined;
    return Object.values(this.hass!.states).find((z) => z.entity_id.startsWith('zone.') && z.attributes.friendly_name === s.state);
  }

  private _person(id: string): TemplateResult | typeof nothing {
    const s = this.hass!.states[id];
    if (!s) return nothing;
    const home = s.state === 'home';
    const zone = this._zone(s);
    const place = this.hass!.formatEntityState?.(s) ?? s.state;
    const name = (s.attributes.friendly_name as string) || id;
    const pic = s.attributes.entity_picture as string | undefined;
    const cfg: Actionable = { entity: id, tap_action: { action: 'more-info' } };
    return html`<div class="person ${home ? 'home' : 'away'}" role="button" tabindex="0" title="${name} · ${place}"
      @pointerdown=${(e: PointerEvent) => this._personPress.down(e, e.currentTarget as HTMLElement, cfg)}
      @click=${(e: MouseEvent) => this._personPress.click(e, e.currentTarget as HTMLElement, cfg)}>
      ${pic ? html`<img src=${pic} alt=${name} draggable="false" />` : html`<span class="initial">${name.slice(0, 1)}</span>`}
      ${zone ? html`<span class="zone"><ha-icon .icon=${(zone.attributes.icon as string) || 'mdi:map-marker'}></ha-icon></span>` : nothing}
    </div>`;
  }

  static styles = css`
    :host {
      display: block;
      -webkit-tap-highlight-color: transparent;
    }
    ha-card {
      padding: 8px 12px;
      container-type: inline-size;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: none;
    }
    /* notifications: right of the people; when they do not fit they wrap inside their own area */
    .notes {
      flex: 1 1 0;
      min-width: 84px;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: flex-end;
    }
    .note {
      position: relative;
      width: 36px;
      height: 36px;
      flex: none;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--c);
      background: color-mix(in srgb, var(--c) 18%, transparent);
      --mdc-icon-size: 20px;
      cursor: pointer;
      user-select: none;
      -webkit-touch-callout: none;
    }
    .note.warning {
      box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c) 60%, transparent);
    }
    .note ha-icon {
      display: flex;
    }
    .count {
      position: absolute;
      top: -5px;
      right: -6px;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      box-sizing: border-box;
      border-radius: 8px;
      background: var(--c);
      color: var(--white-color, #fff);
      font-size: 10px;
      font-weight: var(--ha-font-weight-bold, 700);
      line-height: 16px;
      text-align: center;
      white-space: nowrap;
      box-shadow: 0 0 0 2px var(--ha-card-background, var(--card-background-color, #fff));
    }
    .banner {
      margin-top: 8px;
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 40px;
      padding: 6px 12px;
      border-radius: var(--ha-card-border-radius, 12px);
      color: var(--c);
      background: color-mix(in srgb, var(--c) 16%, transparent);
      font-weight: var(--ha-font-weight-bold, 700);
      cursor: pointer;
      animation: casa-pulse 1.2s ease-in-out infinite;
    }
    .banner ha-icon {
      display: flex;
    }
    .banner span {
      color: var(--primary-text-color);
    }
    .title {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 36px;
      font-size: var(--ha-font-size-l, 16px);
      font-weight: var(--ha-font-weight-medium, 500);
      color: var(--primary-text-color);
      --mdc-icon-size: 22px;
      white-space: nowrap;
    }
    .title ha-icon {
      color: var(--state-icon-color);
      display: flex;
    }
    .alarm,
    .person {
      cursor: pointer;
      user-select: none;
    }
    .alarm {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 36px;
      min-width: 36px;
      box-sizing: border-box;
      border-radius: 18px;
      color: var(--c);
      background: color-mix(in srgb, var(--c) 18%, transparent);
      --mdc-icon-size: 20px;
      font-size: var(--ha-font-size-s, 12px);
      font-weight: var(--ha-font-weight-medium, 500);
      white-space: nowrap;
    }
    .alarm.with-word {
      padding: 0 14px 0 10px;
    }
    .alarm ha-icon {
      display: flex;
    }
    .alarm.triggered {
      animation: casa-pulse 1.2s ease-in-out infinite;
    }
    @keyframes casa-pulse {
      50% {
        background: color-mix(in srgb, var(--c) 40%, transparent);
      }
    }
    .person {
      position: relative;
      width: 36px;
      height: 36px;
      flex: none;
    }
    .person img,
    .person .initial {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      object-fit: cover;
      display: flex;
      align-items: center;
      justify-content: center;
      background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
      color: var(--primary-text-color);
      font-weight: var(--ha-font-weight-medium, 500);
      box-sizing: border-box;
    }
    .person.home img,
    .person.home .initial {
      box-shadow: 0 0 0 2px var(--ha-card-background, var(--card-background-color, #fff)), 0 0 0 4px var(--success-color, var(--green-color, #4caf50));
    }
    .person.away img,
    .person.away .initial {
      opacity: 0.45;
      filter: grayscale(0.7);
    }
    .zone {
      position: absolute;
      right: -4px;
      bottom: -4px;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--primary-color);
      color: var(--text-primary-color, #fff);
      --mdc-icon-size: 12px;
      box-shadow: 0 0 0 2px var(--ha-card-background, var(--card-background-color, #fff));
    }
    .zone ha-icon {
      display: flex;
    }
    @media (hover: hover) {
      .note:hover {
        background: color-mix(in srgb, var(--c) 30%, transparent);
      }
      .alarm:hover {
        background: color-mix(in srgb, var(--c) 28%, transparent);
      }
      .person:hover img,
      .person:hover .initial {
        opacity: 1;
        filter: none;
      }
    }
    .alarm:focus-visible,
    .note:focus-visible,
    .person:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
      border-radius: 18px;
    }
    @media (prefers-reduced-motion: reduce) {
      .alarm.triggered,
      .banner {
        animation: none;
      }
    }
  `;
}
