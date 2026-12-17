import { css } from 'lit';

// Shared look: same metrics as the native tile card (36 px round icon tinted with the colour,
// 14 px / 500 primary text, 12 px secondary), theme variables only.
export const baseStyles = css`
  :host {
    --casa-gap: 12px;
    --casa-radius: var(--ha-card-border-radius, 12px);
    --casa-inner-radius: calc(var(--casa-radius) - 4px);
    --casa-track: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
    --casa-border: var(--ha-card-border-color, var(--divider-color, rgba(0, 0, 0, 0.12)));
  }
  ha-card {
    height: 100%;
    box-sizing: border-box;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: var(--casa-gap);
    overflow: hidden;
  }
  .clickable {
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
  }
  .clickable:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
    border-radius: var(--casa-inner-radius);
  }
  .icon {
    position: relative;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: var(--tile-icon-border-radius, 50%);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--c, var(--state-icon-color));
    background: color-mix(in srgb, var(--c, var(--state-icon-color)) 20%, transparent);
    --mdc-icon-size: 24px;
    transition: background-color 180ms ease-in-out, color 180ms ease-in-out;
  }
  .icon.small {
    width: 28px;
    height: 28px;
    --mdc-icon-size: 18px;
  }
  .primary {
    font-size: var(--ha-font-size-m, 14px);
    font-weight: var(--ha-font-weight-medium, 500);
    line-height: var(--ha-line-height-condensed, 20px);
    color: var(--primary-text-color);
    letter-spacing: 0.1px;
  }
  .secondary {
    font-size: var(--ha-font-size-s, 12px);
    font-weight: var(--ha-font-weight-normal, 400);
    line-height: 16px;
    color: var(--secondary-text-color);
    letter-spacing: 0.4px;
  }
  .ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .track {
    position: relative;
    height: 8px;
    border-radius: 4px;
    background: var(--casa-track);
  }
  .fill {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    border-radius: 4px;
    background: var(--c, var(--primary-color));
    transition: width 300ms ease-in-out;
  }
  .marker {
    position: absolute;
    top: -3px;
    bottom: -3px;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--primary-text-color);
  }
  .error {
    color: var(--error-color);
    font-size: 12px;
    white-space: pre-wrap;
  }
`;
