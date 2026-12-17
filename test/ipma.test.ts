import { describe, expect, it } from 'vitest';
import { activeWarnings, dismissKey, isDismissed, parseDismissed, parseIgnored, serializeDismissed, type IpmaWarning } from '../src/lib/ipma';

const w = (type: string, level: string, start: string, end: string): IpmaWarning =>
  ({ awarenessTypeName: type, awarenessLevelID: level, idAreaAviso: 'PTO', startTime: start, endTime: end });

describe('ipma', () => {
  const now = new Date('2026-12-16T20:00:00');
  const all = [
    w('Precipitação', 'yellow', '2026-12-17T18:00:00', '2026-12-18T03:00:00'),
    w('Agitação Marítima', 'orange', '2026-12-18T12:00:00', '2026-12-19T07:00:00'),
    w('Vento', 'green', '2026-12-16T12:00:00', '2026-12-19T12:00:00'),
    w('Nevoeiro', 'yellow', '2026-12-15T00:00:00', '2026-12-16T10:00:00'),
  ];
  it('active = not green, not ended, most severe first', () => {
    expect(activeWarnings(all, now).map((x) => x.awarenessTypeName)).toEqual(['Agitação Marítima', 'Precipitação']);
  });
  it('in force first, then by level', () => {
    const l = [
      w('Precipitação', 'yellow', '2026-12-16T18:00:00', '2026-12-17T03:00:00'),
      w('Agitação Marítima', 'orange', '2026-12-17T12:00:00', '2026-12-18T07:00:00'),
      w('Vento', 'orange', '2026-12-16T12:00:00', '2026-12-17T12:00:00'),
    ];
    expect(activeWarnings(l, now).map((x) => x.awarenessTypeName)).toEqual(['Vento', 'Precipitação', 'Agitação Marítima']);
  });
  it('dismissed: same type, same or lower level, before the end', () => {
    const d = [dismissKey(all[0])];
    expect(d[0]).toEqual({ type: 'Precipitação', level: 'yellow', end: '2026-12-18T03:00' });
    expect(isDismissed(all[0], d)).toBe(true);
    expect(isDismissed(w('Precipitação', 'orange', '2026-12-17T18:00:00', '2026-12-18T03:00:00'), d)).toBe(false);
    expect(isDismissed(w('Precipitação', 'yellow', '2026-12-20T00:00:00', '2026-12-20T06:00:00'), d)).toBe(false);
  });
  it('round trip and length limit', () => {
    const l = parseDismissed('A|yellow|2026-12-18T03:00;B|red|2026-12-19T00:00');
    expect(l).toHaveLength(2);
    expect(serializeDismissed(l)).toBe('A|yellow|2026-12-18T03:00;B|red|2026-12-19T00:00');
    expect(serializeDismissed(l, 30)).toBe('B|red|2026-12-19T00:00');
    expect(parseIgnored(' Agitação Marítima , ,Vento')).toEqual(['Agitação Marítima', 'Vento']);
  });
});
