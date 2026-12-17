// UI strings follow the user's language (hass.locale.language), English as fallback.

import type { HomeAssistant } from './types';

const STRINGS: Record<string, Record<string, string>> = {
  en: {
    'rooms.title': 'Around the house',
    'alarm.night': 'Night',
    'alarm.away': 'Away',
    'alarm.home': 'Home',
    'alarm.vacation': 'Vacation',
    'alarm.disarm': 'Disarm',
    'rooms.all_quiet': 'all off and closed',
    'rooms.no_area': 'No area',
    'rooms.other': 'Other',
    'rooms.closed_summary': 'Doors, windows and covers closed',
    'rooms.lights_on_one': 'light on',
    'rooms.lights_on_other': 'lights on',
    'rooms.open_one': 'open',
    'rooms.open_area': 'Room',
    'rooms.open_other': 'open',
    'rooms.turn_off_floor_one': 'Turn off light',
    'rooms.turn_off_floor_other': 'Turn off {n} lights',
    'action.turn_off': 'Turn off',
    'action.turn_off_all': 'Turn off all',
    'action.close': 'Close',
    'action.close_all': 'Close all',
    'action.stop': 'Stop',
    'action.pause': 'Pause',
    'action.play': 'Play',
    'state.opening': 'opening',
    'state.closing': 'closing',
    'state.open_since': 'open {t}',
    'state.on_since': 'on {t}',
    'state.since': 'since {t}',
    'confirm.close': 'Close {name}?',
    'error.template': 'Template error',
    'weather.until': 'until {t}',
    'weather.rain': 'rain',
    'weather.warnings': 'Warnings · {area}',
    'weather.no_warnings': 'No warnings',
    'weather.hidden': '{n} hidden',
    'weather.ignored': 'Ignored:',
    'weather.unignore': 'Stop ignoring',
    'weather.notify_from': 'Notify from',
    'weather.tag_ignored': 'ignored',
    'weather.tag_dismissed': 'dismissed',
    'weather.dismiss': 'Dismiss',
    'weather.undismiss': 'Show again',
    'weather.ignore_type': 'Ignore this type',
    'weather.unignore_type': 'Stop ignoring this type',
  },
  pt: {
    'rooms.title': 'Pela casa',
    'alarm.night': 'Noite',
    'alarm.away': 'Ausente',
    'alarm.home': 'Casa',
    'alarm.vacation': 'Férias',
    'alarm.disarm': 'Desarmar',
    'rooms.all_quiet': 'tudo apagado e fechado',
    'rooms.no_area': 'Sem divisão',
    'rooms.other': 'Outros',
    'rooms.closed_summary': 'Portas, janelas e estores fechados',
    'rooms.lights_on_one': 'luz acesa',
    'rooms.lights_on_other': 'luzes acesas',
    'rooms.open_one': 'aberto',
    'rooms.open_area': 'Divisão',
    'rooms.open_other': 'abertos',
    'rooms.turn_off_floor_one': 'Apagar luz',
    'rooms.turn_off_floor_other': 'Apagar {n} luzes',
    'action.turn_off': 'Apagar',
    'action.turn_off_all': 'Apagar todas',
    'action.close': 'Fechar',
    'action.close_all': 'Fechar todos',
    'action.stop': 'Parar',
    'action.pause': 'Pausar',
    'action.play': 'Continuar',
    'state.opening': 'a abrir',
    'state.closing': 'a fechar',
    'state.open_since': 'aberto {t}',
    'state.on_since': 'acesa {t}',
    'state.since': 'desde {t}',
    'confirm.close': 'Fechar {name}?',
    'error.template': 'Erro no template',
    'weather.until': 'até {t}',
    'weather.rain': 'chuva',
    'weather.warnings': 'Avisos · {area}',
    'weather.no_warnings': 'Sem avisos',
    'weather.hidden': '{n} ocultos',
    'weather.ignored': 'Ignorados:',
    'weather.unignore': 'Deixar de ignorar',
    'weather.notify_from': 'Notificar a partir de',
    'weather.tag_ignored': 'ignorado',
    'weather.tag_dismissed': 'dispensado',
    'weather.dismiss': 'Dispensar',
    'weather.undismiss': 'Mostrar outra vez',
    'weather.ignore_type': 'Ignorar este tipo',
    'weather.unignore_type': 'Deixar de ignorar este tipo',
  },
};

export function lang(hass?: HomeAssistant): string {
  return (hass?.locale?.language || hass?.language || 'en').toLowerCase();
}

export function t(hass: HomeAssistant | undefined, key: string, vars: Record<string, string | number> = {}): string {
  const l = lang(hass);
  const table = STRINGS[l] || STRINGS[l.split('-')[0]] || STRINGS.en;
  let s = table[key] ?? STRINGS.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

/** "5 min ago" / "há 5 min" in the user's language. */
export function relativeTime(hass: HomeAssistant | undefined, iso: string, now = Date.now()): string {
  const diff = (Date.parse(iso) - now) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang(hass), { numeric: 'auto', style: 'short' });
  const a = Math.abs(diff);
  if (a < 60) return rtf.format(Math.round(diff), 'second');
  if (a < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export function timeOfDay(hass: HomeAssistant | undefined, iso: string): string {
  return new Intl.DateTimeFormat(lang(hass), { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
