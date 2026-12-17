// Tap / hold actions handled by the Home Assistant frontend itself (event "hass-action"), so every native
// action type works: more-info, navigate, perform-action, toggle, url, assist… and `confirmation`.

import type { Actionable, ActionConfig } from './types';

const HOLD_MS = 500;
const MOVE_PX = 8;

export function fireAction(node: HTMLElement, config: Actionable, action: 'tap' | 'hold' | 'double_tap'): void {
  node.dispatchEvent(new CustomEvent('hass-action', { bubbles: true, composed: true, detail: { config, action } }));
}

export const hasAction = (a?: ActionConfig): boolean => !!a && a.action !== 'none';

/** Default for anything with an entity: more-info. */
export function withDefaults(c: Actionable, fallback: ActionConfig | undefined): Actionable {
  const tap = c.tap_action ?? (c.entity ? { action: 'more-info' } : fallback);
  return { ...c, tap_action: tap };
}

/**
 * Tap/hold detection that behaves like the native cards on touch screens.
 * Usage in a Lit template: @pointerdown=${(e) => press.down(e, el, cfg)} @click=${(e) => press.click(e, el, cfg)}
 *
 * - The tap is the browser's own `click`: it is not sent when the touch turns into a scroll, nor when a
 *   touch only stops a momentum scroll (pointerup was, and gave "ghost" more-info on phones).
 * - The press is cancelled (no tap, no hold) by any movement over MOVE_PX, pointercancel or a page scroll.
 * - After a hold, the click that follows is swallowed.
 */
export class Press {
  private start?: { x: number; y: number };
  private timer?: number;
  private held = false;
  private cancelled = false;
  private cleanup?: () => void;

  /** onHold: local hold handler (instead of the config's hold_action) */
  down(ev: PointerEvent, node: HTMLElement, config: Actionable, onHold?: () => void): void {
    ev.stopPropagation();
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    this.end();
    this.start = { x: ev.clientX, y: ev.clientY };
    this.held = false;
    this.cancelled = false;

    const move = (e: PointerEvent) => {
      if (e.pointerId !== ev.pointerId || !this.start) return;
      if (Math.abs(e.clientX - this.start.x) > MOVE_PX || Math.abs(e.clientY - this.start.y) > MOVE_PX) this.abort();
    };
    const abort = () => this.abort();
    const up = () => this.end();
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointercancel', abort, { passive: true });
    window.addEventListener('scroll', abort, { passive: true, capture: true });
    window.addEventListener('pointerup', up, { passive: true });
    this.cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointercancel', abort);
      window.removeEventListener('scroll', abort, { capture: true });
      window.removeEventListener('pointerup', up);
    };

    if (onHold || hasAction(config.hold_action)) {
      this.timer = window.setTimeout(() => {
        if (this.cancelled) return;
        this.held = true;
        if (onHold) onHold();
        else fireAction(node, config, 'hold');
      }, HOLD_MS);
    }
  }

  click(ev: MouseEvent, node: HTMLElement, config: Actionable): void {
    ev.stopPropagation();
    const skip = this.held || this.cancelled;
    this.held = false;
    this.cancelled = false;
    this.end();
    if (skip) return;
    if (hasAction(config.tap_action)) fireAction(node, config, 'tap');
  }

  /** movement / scroll / pointercancel: this press is no longer a tap or a hold */
  private abort(): void {
    this.cancelled = true;
    this.end();
  }

  /** stops listening (the hold timer and the window listeners); keeps the held/cancelled flags for click */
  private end(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    this.cleanup?.();
    this.cleanup = undefined;
    this.start = undefined;
  }

  cancel(): void {
    this.cancelled = true;
    this.end();
  }
}
