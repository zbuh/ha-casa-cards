// casa-badge — a view badge that looks like the native one, with a templated text (Jinja, server side).
// Visibility uses the native `visibility` conditions of badges.

import { LitElement, html, nothing, css, type PropertyValues } from 'lit';
import { Press } from '../lib/actions';
import { cssColor } from '../lib/color';
import { TemplateSubscription, applyResults, buildTemplate, collectTemplates } from '../lib/template';
import type { Actionable, HomeAssistant } from '../lib/types';
import { entityIdsIn, onlyHassUnchanged } from '../lib/watch';

export interface CasaBadgeConfig extends Actionable {
  type: string;
  icon?: string;
  text?: string;
  color?: string;
  /** stronger look for critical badges (tinted background) */
  severity?: 'critical' | 'warning' | 'info';
  variables?: Record<string, string>;
  prelude?: string;
}

export class CasaBadge extends LitElement {
  static properties = { hass: { attribute: false }, _config: { state: true }, _results: { state: true } };

  hass?: HomeAssistant;
  private _config?: CasaBadgeConfig;
  private _results?: string[];
  private _templates: string[] = [];
  private _template = '';
  private _sub = new TemplateSubscription((r) => {
    if (r) this._results = r;
  });
  private _press = new Press();

  static getStubConfig(): CasaBadgeConfig {
    return { type: 'custom:casa-badge', icon: 'mdi:information-outline', text: '{{ now().strftime("%H:%M") }}' };
  }

  setConfig(config: CasaBadgeConfig): void {
    this._config = config;
    this._templates = collectTemplates(config);
    this._template = this._templates.length ? buildTemplate(this._templates, config.variables, config.prelude) : '';
    this._results = undefined;
    if (this.isConnected && this.hass) this._sub.update(this.hass, this._template, {});
  }

  connectedCallback(): void {
    super.connectedCallback();
    if (this.hass) this._sub.update(this.hass, this._template, {});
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
    if (changed.has('hass') && this.hass) this._sub.update(this.hass, this._template, {});
  }

  protected render() {
    if (!this._config || !this.hass) return nothing;
    const c = applyResults(this._config, this._templates, this._results);
    if (this._templates.length && !this._results) return nothing;
    const cfg: Actionable = { entity: c.entity, tap_action: c.tap_action ?? (c.entity ? { action: 'more-info' } : { action: 'none' }), hold_action: c.hold_action };
    const clickable = !!cfg.tap_action && cfg.tap_action.action !== 'none';
    return html`
      <div class="badge ${c.severity ?? 'info'} ${clickable ? 'clickable' : ''}" style="--c:${cssColor(c.color, 'var(--state-icon-color)')}"
        role=${clickable ? 'button' : nothing} tabindex=${clickable ? '0' : nothing}
        @pointerdown=${clickable ? (e: PointerEvent) => this._press.down(e, this, cfg) : undefined}
        @click=${clickable ? (e: MouseEvent) => this._press.click(e, this, cfg) : undefined}>
        ${c.icon ? html`<ha-icon .icon=${c.icon}></ha-icon>` : nothing}
        <span>${c.text ?? ''}</span>
      </div>
    `;
  }

  static styles = css`
    :host {
      display: inline-block;
      -webkit-tap-highlight-color: transparent;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: var(--ha-badge-size, 36px);
      padding: 0 14px 0 10px;
      box-sizing: border-box;
      border-radius: var(--ha-badge-border-radius, 18px);
      border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
      background: var(--ha-card-background, var(--card-background-color, #fff));
      color: var(--primary-text-color);
      font-size: var(--ha-badge-font-size, var(--ha-font-size-s, 12px));
      font-weight: var(--ha-font-weight-medium, 500);
      line-height: 16px;
      letter-spacing: 0.1px;
      white-space: nowrap;
      box-shadow: var(--ha-card-box-shadow, none);
    }
    .badge ha-icon {
      --mdc-icon-size: 18px;
      color: var(--c);
      display: flex;
    }
    .badge.critical {
      background: color-mix(in srgb, var(--c) 16%, var(--ha-card-background, var(--card-background-color, #fff)));
      border-color: color-mix(in srgb, var(--c) 50%, transparent);
    }
    .badge.warning {
      border-color: color-mix(in srgb, var(--c) 45%, transparent);
    }
    .clickable {
      cursor: pointer;
      user-select: none;
    }
    .clickable:hover {
      background: color-mix(in srgb, var(--primary-text-color) 5%, var(--ha-card-background, var(--card-background-color, #fff)));
    }
    .clickable:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
  `;
}
