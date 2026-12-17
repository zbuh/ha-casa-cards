import { CasaCard } from './cards/casa-card';
import { CasaRoomsCard } from './cards/casa-rooms-card';
import { CasaWeatherCard } from './cards/casa-weather-card';
import { CasaBadge } from './cards/casa-badge';
import { CasaTopCard } from './cards/casa-top-card';
import { CasaLogCard } from './cards/casa-log-card';

const VERSION = '0.1.0';

function w0(): any {
  return window as any;
}

const define = (tag: string, cls: CustomElementConstructor) => {
  if (!customElements.get(tag)) customElements.define(tag, cls);
};

define('casa-card', CasaCard);
define('casa-rooms-card', CasaRoomsCard);
define('casa-weather-card', CasaWeatherCard);
define('casa-badge', CasaBadge);
define('casa-top-card', CasaTopCard);
define('casa-log-card', CasaLogCard);

w0().customBadges = w0().customBadges || [];
if (!w0().customBadges.some((x: any) => x.type === 'casa-badge')) {
  w0().customBadges.push({ type: 'casa-badge', name: 'Casa badge', description: 'Badge with a templated text', preview: true });
}

const w = window as any;
w.customCards = w.customCards || [];
for (const c of [
  { type: 'casa-card', name: 'Casa card', description: 'Summary card with a native look: header + bars, tiles, lines, image, actions' },
  { type: 'casa-rooms-card', name: 'Casa rooms', description: 'What is on or open, by floor and area' },
  { type: 'casa-top-card', name: 'Casa top bar', description: 'Full-width top bar: alarm, people and notification pills' },
  { type: 'casa-log-card', name: 'Casa log', description: 'Logbook of relevant events, without unknown/unavailable noise' },
  { type: 'casa-weather-card', name: 'Casa weather', description: 'Weather now, next hours and days, with optional IPMA warnings and their management' },
]) {
  if (!w.customCards.some((x: any) => x.type === c.type)) w.customCards.push({ ...c, preview: true });
}

console.info(`%c casa-cards %c ${VERSION} `, 'background:#03a9f4;color:#fff;border-radius:3px 0 0 3px', 'background:#444;color:#fff;border-radius:0 3px 3px 0');
