import { describe, expect, it } from 'vitest';
import { visible } from '../src/lib/conditions';

const hass = {
  states: {
    'alarm_control_panel.a': { entity_id: 'alarm_control_panel.a', state: 'triggered', attributes: {}, last_changed: '', last_updated: '' },
    'sensor.n': { entity_id: 'sensor.n', state: '12', attributes: { x: 3 }, last_changed: '', last_updated: '' },
  },
  user: { id: 'u1' },
} as any;

describe('conditions', () => {
  it('state, state_not, lists', () => {
    expect(visible(hass, [{ condition: 'state', entity: 'alarm_control_panel.a', state: 'triggered' }])).toBe(true);
    expect(visible(hass, [{ condition: 'state', entity: 'alarm_control_panel.a', state: ['disarmed', 'armed_away'] }])).toBe(false);
    expect(visible(hass, [{ condition: 'state', entity: 'alarm_control_panel.a', state_not: 'triggered' }])).toBe(false);
  });
  it('numeric, attribute, and/or/not, user', () => {
    expect(visible(hass, [{ condition: 'numeric_state', entity: 'sensor.n', above: 10, below: 20 }])).toBe(true);
    expect(visible(hass, [{ condition: 'numeric_state', entity: 'sensor.n', attribute: 'x', above: 5 }])).toBe(false);
    expect(visible(hass, [{ condition: 'or', conditions: [{ condition: 'state', entity: 'sensor.n', state: '1' }, { condition: 'user', users: ['u1'] }] }])).toBe(true);
    expect(visible(hass, [{ condition: 'not', conditions: [{ condition: 'user', users: ['u2'] }] }])).toBe(true);
    expect(visible(hass, [{ condition: 'and', conditions: [{ condition: 'user', users: ['u1'] }, { condition: 'state', entity: 'sensor.zz', state: 'on' }] }])).toBe(false);
  });
  it('no conditions = visible', () => {
    expect(visible(hass, undefined)).toBe(true);
    expect(visible(hass, [])).toBe(true);
  });
});
