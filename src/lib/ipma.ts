// IPMA warnings (api.ipma.pt warnings_www.json). Times come without timezone (Portugal local time).

export interface IpmaWarning {
  text?: string;
  awarenessTypeName: string;
  idAreaAviso: string;
  startTime: string;
  endTime: string;
  awarenessLevelID: string;
}

export interface Dismissed {
  type: string;
  level: string;
  /** end of the dismissed warning, "YYYY-MM-DDTHH:MM" */
  end: string;
}

export const LEVEL_RANK: Record<string, number> = { green: 0, yellow: 1, orange: 2, red: 3 };

/** Non-green warnings that have not ended: those already in force first, then the upcoming ones;
 *  each group most severe first, then by start. */
export function activeWarnings(all: IpmaWarning[], now: Date): IpmaWarning[] {
  const live = (w: IpmaWarning) => (new Date(w.startTime) <= now ? 1 : 0);
  return all
    .filter((w) => (LEVEL_RANK[w.awarenessLevelID] ?? 0) > 0 && new Date(w.endTime) > now)
    .sort((a, b) => live(b) - live(a)
      || (LEVEL_RANK[b.awarenessLevelID] ?? 0) - (LEVEL_RANK[a.awarenessLevelID] ?? 0)
      || a.startTime.localeCompare(b.startTime));
}

export function parseIgnored(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean);
}

export function parseDismissed(s: string): Dismissed[] {
  return s
    .split(';')
    .map((e) => e.split('|'))
    .filter((p) => p.length === 3 && p[0])
    .map(([type, level, end]) => ({ type, level, end }));
}

export function serializeDismissed(list: Dismissed[], max = 255): string {
  let l = [...list];
  let s = l.map((d) => `${d.type}|${d.level}|${d.end}`).join(';');
  while (s.length > max && l.length) {
    l = l.slice(1); // drop the oldest
    s = l.map((d) => `${d.type}|${d.level}|${d.end}`).join(';');
  }
  return s;
}

export const dismissKey = (w: IpmaWarning): Dismissed => ({ type: w.awarenessTypeName, level: w.awarenessLevelID, end: w.endTime.slice(0, 16) });

/** Same rule as custom_templates/ipma.jinja: same type, same level or lower, starting before the dismissed end. */
export function isDismissed(w: IpmaWarning, list: Dismissed[]): boolean {
  return list.some(
    (d) => d.type === w.awarenessTypeName && (LEVEL_RANK[w.awarenessLevelID] ?? 0) <= (LEVEL_RANK[d.level] ?? 0) && w.startTime.slice(0, 16) < d.end,
  );
}
