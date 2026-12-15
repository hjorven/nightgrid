import { en, type Dict } from './en';
import { de } from './de';
import type { Lang } from './format';

const NAMES = {
  en: {
    r: ['Hut', 'Hamlet', 'Valley farms', 'River villages', 'Industrial plain', 'Small towns', 'Railway land', 'Cities', 'Capital'],
    c: ['Light bulb', 'House', 'Farm', 'Village', 'Factory', 'Town', 'Railway line', 'City', 'Capital district'],
    cp: ['Light bulbs', 'Houses', 'Farms', 'Villages', 'Factories', 'Towns', 'Railway lines', 'Cities', 'Capital districts'],
    g: ['Windmill', 'Watermill', 'Steam engine', 'Hydro plant', 'Gas plant', 'Solar field', 'Wind farm', 'Tidal plant'],
    gp: ['windmills', 'watermills', 'steam engines', 'hydro plants', 'gas plants', 'solar fields', 'wind farms', 'tidal plants'],
    s: ['Battery hall', 'Pumped storage', 'Hydrogen storage'],
    lands: ['Vale', 'Coastland', 'Dunes', 'Highlands', 'Isles'],
    lineTo: ['to the hut', 'to the hamlet', 'to the valley farms', 'to the river villages', 'to the industrial plain', 'to the small towns', 'to the railway land', 'to the cities', 'to the capital'],
    tide: 'Tidal basin', tidep: 'tidal basins',
    up: [
      ['Reading lamp', 'Two lamps', 'Lamp and radio'],
      ['Stove', 'Fridge', 'Heat pump'],
      ['Milking machine', 'Cold store', 'Grain dryer'],
      ['Street lights', 'Cinema', 'Electric school'],
      ['Assembly line', 'Electric furnace', 'Robots'],
      ['Trams', 'Hospital', 'Data centre'],
      ['Electric trains', 'Night trains', 'High-speed line'],
      ['Metro'],
      [],
    ],
  },
  de: {
    r: ['Hütte', 'Weiler', 'Talhöfe', 'Flussdörfer', 'Industrieebene', 'Kleinstädte', 'Bahnland', 'Großstädte', 'Hauptstadt'],
    c: ['Glühbirne', 'Haus', 'Hof', 'Dorf', 'Fabrik', 'Kleinstadt', 'Bahnstrecke', 'Großstadt', 'Hauptstadt-Bezirk'],
    cp: ['Glühbirnen', 'Häuser', 'Höfe', 'Dörfer', 'Fabriken', 'Kleinstädte', 'Bahnstrecken', 'Großstädte', 'Hauptstadt-Bezirke'],
    g: ['Windrad', 'Wassermühle', 'Dampfmaschine', 'Wasserkraftwerk', 'Gaskraftwerk', 'Solarfeld', 'Windpark', 'Gezeitenwerk'],
    gp: ['Windräder', 'Wassermühlen', 'Dampfmaschinen', 'Wasserkraftwerke', 'Gaskraftwerke', 'Solarfelder', 'Windparks', 'Gezeitenwerke'],
    s: ['Akkuhalle', 'Pumpspeicher', 'Wasserstoffspeicher'],
    lands: ['Talland', 'Küstenland', 'Wüstenland', 'Bergland', 'Inselreich'],
    lineTo: ['zur Hütte', 'zum Weiler', 'zu den Talhöfen', 'zu den Flussdörfern', 'zur Industrieebene', 'zu den Kleinstädten', 'ins Bahnland', 'zu den Großstädten', 'zur Hauptstadt'],
    tide: 'Gezeitenbecken', tidep: 'Gezeitenbecken',
    up: [
      ['Leselampe', 'Zwei Lampen', 'Lampe und Radio'],
      ['Herd', 'Kühlschrank', 'Wärmepumpe'],
      ['Melkmaschine', 'Kühlhaus', 'Korntrockner'],
      ['Straßenlaternen', 'Kino', 'Elektrische Schule'],
      ['Fließband', 'Elektroofen', 'Roboter'],
      ['Straßenbahn', 'Krankenhaus', 'Rechenzentrum'],
      ['E-Loks', 'Nachtzüge', 'Schnellfahrstrecke'],
      ['U-Bahn'],
      [],
    ],
  },
};

let lang: Lang = 'en';
let dict: Dict = en;

function pseudo(s: string): string {
  // +40 % with accents, for layout tests (?lang=xx)
  const map: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', A: 'Å', E: 'É', O: 'Ö' };
  const t = s.replace(/[aeiouAEO]/g, (c) => map[c] ?? c);
  return t + '·'.repeat(Math.ceil(s.length * 0.4));
}

export function setLang(l: Lang): void {
  lang = l;
  if (l === 'de') dict = de;
  else if (l === 'xx') {
    const d = {} as Record<string, string>;
    for (const [k, v] of Object.entries(en)) d[k] = v.replace(/[^{}]+(?=\{|$)/g, (m) => pseudo(m));
    dict = d as Dict;
  } else dict = en;
  document.documentElement.lang = l === 'xx' ? 'en' : l;
}
export function getLang(): Lang { return lang; }

export function t(key: keyof Dict, vars?: Record<string, string | number>): string {
  let s = dict[key] as string;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function names(): (typeof NAMES)['en'] {
  return lang === 'de' ? NAMES.de : NAMES.en;
}

export function detectLang(q: URLSearchParams, saved: string | null): Lang {
  const p = q.get('lang');
  if (p === 'de' || p === 'en' || p === 'xx') return p;
  if (saved === 'de' || saved === 'en') return saved;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  return langs[0]?.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export { en, de, NAMES };
