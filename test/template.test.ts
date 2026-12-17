import { describe, expect, it } from 'vitest';
import { applyResults, asBool, asJson, asNumber, buildTemplate, collectTemplates } from '../src/lib/template';

describe('collectTemplates', () => {
  it('finds unique template strings depth-first and skips type/variables/visibility', () => {
    const cfg = {
      type: 'custom:casa-card',
      name: 'Fixed',
      info: '{{ states("sensor.a") }}',
      variables: { x: '1' },
      visibility: [{ condition: 'user', users: ['{{ no }}'] }],
      blocks: [{ type: 'line', text: '{% if true %}a{% endif %}' }, { type: 'text', text: '{{ states("sensor.a") }}' }],
    };
    expect(collectTemplates(cfg)).toEqual(['{{ states("sensor.a") }}', '{% if true %}a{% endif %}']);
  });
});

describe('buildTemplate', () => {
  it('wraps each template in a block assignment and returns a JSON list', () => {
    const t = buildTemplate(['{{ 1 }}', 'x{% if a %}y{% endif %}'], { a: 'true' }, "{% from 'm.jinja' import f %}");
    expect(t).toContain("{% from 'm.jinja' import f %}");
    expect(t).toContain('{% set a = (true) %}');
    expect(t).toContain('{% set _c0 %}{{ 1 }}{% endset %}');
    expect(t).toContain('{% set _c1 %}x{% if a %}y{% endif %}{% endset %}');
    expect(t.endsWith('{{ [_c0 | string | trim, _c1 | string | trim] | to_json }}')).toBe(true);
  });
  it('rejects bad variable names', () => {
    expect(() => buildTemplate(['{{1}}'], { 'a-b': '1' })).toThrow();
  });
});

describe('applyResults', () => {
  it('replaces templates by results and keeps literals', () => {
    const cfg = { name: 'A', info: '{{ x }}', blocks: [{ text: '{{ x }}' }, { text: '{{ y }}' }], variables: { x: '{{ no }}' } };
    const out = applyResults(cfg, ['{{ x }}', '{{ y }}'], ['1', '2']);
    expect(out).toEqual({ name: 'A', info: '1', blocks: [{ text: '1' }, { text: '2' }], variables: { x: '{{ no }}' } });
  });
  it('gives undefined while results are pending', () => {
    expect(applyResults({ info: '{{ x }}' }, ['{{ x }}'], undefined)).toEqual({ info: undefined });
  });
});

describe('coercion', () => {
  it('parses JSON lists from rendered strings', () => {
    expect(asJson('[{"a":1}]', [])).toEqual([{ a: 1 }]);
    expect(asJson('nope', ['f'])).toEqual(['f']);
    expect(asJson([1], [])).toEqual([1]);
  });
  it('booleans', () => {
    expect(asBool('False')).toBe(false);
    expect(asBool('off')).toBe(false);
    expect(asBool('True')).toBe(true);
    expect(asBool(undefined)).toBe(true);
    expect(asBool('', false)).toBe(false);
  });
  it('numbers accept comma decimals', () => {
    expect(asNumber('22,5')).toBe(22.5);
    expect(asNumber('—')).toBeNaN();
  });
});
