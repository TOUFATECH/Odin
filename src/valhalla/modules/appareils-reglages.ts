// Réglages fins des appareils branchés sur le relais d'Odin, sans box : l'intensité, la couleur et le blanc d'une lumière,
// ses effets ; la vitesse et les modes d'un ventilateur ; la consigne, le mode et la température mesurée d'une clim ; la
// position d'un volet ; la classe d'un capteur. Ce que l'appareil sait faire vient de son annonce (format de découverte
// MQTT standard, en clair ou en abrégé, ou l'annonce native Tasmota) ; une capacité que l'annonce ne déclare pas n'existe
// pas. Une valeur n'existe que si elle a été lue sur l'appareil, avec l'heure de sa lecture : jamais une valeur de départ.
// Un ordre part sous la forme que l'appareil attend (message JSON, texte, échelle de l'appareil) ; un ordre hors des bornes
// annoncées ne part pas. Un réglage que l'appareil ne relit pas est dit « sans retour » : l'ordre ne peut pas être vérifié.
// Aucune phrase dans les données : des nombres, des codes, et les noms donnés par l'appareil lui-même (effets, modes).
// Rien n'a été essayé sur un vrai appareil : seulement sur des appareils simulés sur le relais d'essai.

import type { Device } from './appareils.ts';

/** Les réglages fins, par leur code neutre. */
export type CodeReglage = 'intensite' | 'couleur' | 'blanc' | 'effet' | 'position' | 'vitesse' | 'preset' | 'consigne' | 'mode' | 'mesure';
export const CODES_REGLAGES: readonly CodeReglage[] = ['intensite', 'couleur', 'blanc', 'effet', 'position', 'vitesse', 'preset', 'consigne', 'mode', 'mesure'];

/**
 * Où se lit et où s'écrit un réglage. `etats` : les sujets qui portent sa valeur ; `cle` : le chemin à points de la valeur
 * dans un message JSON (absent : le message entier) ; `lisible` faux : un gabarit de lecture qu'Odin ne sait pas lire
 * (la valeur n'est alors jamais lue, jamais devinée). `cmd` : le sujet de l'ordre ; `gabarit` : la forme de l'ordre, où
 * `{{ value }}` reçoit la valeur ; sans `cmd` (ou avec un gabarit illisible), le réglage ne se commande pas.
 */
export interface Canal { etats?: string[]; cle?: string; lisible?: boolean; cmd?: string; gabarit?: string }
export type ModeCouleur = 'rgb' | 'hs' | 'xy';
export interface Fins {
  /** `json` : un seul message JSON pour tout (lumière au schéma JSON) ; `tasmota` : commandes natives ; `simple` : un sujet par réglage. */
  schema: 'simple' | 'json' | 'tasmota';
  /** Échelle de l'appareil (255 d'habitude) ; la valeur rendue est en % de 0 à 100. */
  intensite?: { canal: Canal; echelle: number };
  couleur?: { canal: Canal; modes: ModeCouleur[] };
  /** Bornes en mireds ; `kelvin` : l'appareil parle en kelvins. La valeur rendue est en kelvins. */
  blanc?: { canal: Canal; min: number; max: number; kelvin: boolean };
  effet?: { canal: Canal; liste: string[] };
  /** Valeurs de l'appareil pour « ouvert » et « fermé » ; la valeur rendue est en % (0 fermé, 100 ouvert). */
  position?: { canal: Canal; ouvert: number; ferme: number };
  /** Plage des vitesses de l'appareil (1 à 100 d'habitude) ; la valeur rendue est en %. */
  vitesse?: { canal: Canal; bas: number; haut: number };
  preset?: { canal: Canal; liste: string[] };
  /** `bornesParDefaut` : l'annonce ne les donne pas, ce sont celles du format standard (7 à 35 °C). */
  consigne?: { canal: Canal; min: number; max: number; pas: number; unite: '°C' | '°F'; bornesParDefaut?: boolean };
  mode?: { canal: Canal; liste: string[] };
  mesure?: { canal: Canal; unite: '°C' | '°F' };
  /** Allumer et éteindre une clim par son sujet « marche ». */
  marche?: { cmd: string; on: string; off: string };
  /** `on_command_type` d'une lumière simple : quand envoyer « allumé » autour d'un réglage. */
  allumage?: 'last' | 'first' | 'brightness';
  /** La classe annoncée d'un capteur ou d'un détecteur (« temperature », « door »…), un code. */
  classe?: string;
}
/** Les valeurs lues : intensité, position, vitesse en % ; couleur en « #rrggbb » ; blanc en kelvins ; le reste tel quel. */
export type Valeurs = Partial<Record<CodeReglage, number | string>>;

const s = (v: unknown) => String(v ?? '');
const fini = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nb = (v: unknown): number | undefined => { if (fini(v)) return v; const t = s(v).trim(); return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t) && Number.isFinite(Number(t)) ? Number(t) : undefined; };
const borne = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const at = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
/** Un nom donné par l'appareil (effet, mode) : du texte court, sans caractère de contrôle. */
const nomAppareil = (v: unknown): string | undefined => { const t = s(v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40); return t || undefined; };
const listeAppareil = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(nomAppareil).filter((x): x is string => Boolean(x)))].slice(0, 60) : []);

// ---------------------------------------------------------------- L'annonce
/** Les noms abrégés du format de découverte standard, pour les réglages lus ici. */
const ABREGE: Record<string, string> = {
  bri_cmd_t: 'brightness_command_topic', bri_cmd_tpl: 'brightness_command_template', bri_stat_t: 'brightness_state_topic', bri_val_tpl: 'brightness_value_template', bri_scl: 'brightness_scale',
  rgb_cmd_t: 'rgb_command_topic', rgb_cmd_tpl: 'rgb_command_template', rgb_stat_t: 'rgb_state_topic', rgb_val_tpl: 'rgb_value_template',
  hs_cmd_t: 'hs_command_topic', hs_stat_t: 'hs_state_topic', hs_val_tpl: 'hs_value_template', xy_cmd_t: 'xy_command_topic', xy_stat_t: 'xy_state_topic', xy_val_tpl: 'xy_value_template',
  clr_temp_cmd_t: 'color_temp_command_topic', clr_temp_cmd_tpl: 'color_temp_command_template', clr_temp_stat_t: 'color_temp_state_topic', clr_temp_val_tpl: 'color_temp_value_template',
  fx_cmd_t: 'effect_command_topic', fx_cmd_tpl: 'effect_command_template', fx_stat_t: 'effect_state_topic', fx_val_tpl: 'effect_value_template', fx_list: 'effect_list',
  min_mirs: 'min_mireds', max_mirs: 'max_mireds', sup_clrm: 'supported_color_modes', on_cmd_type: 'on_command_type',
  pct_cmd_t: 'percentage_command_topic', pct_cmd_tpl: 'percentage_command_template', pct_stat_t: 'percentage_state_topic', pct_val_tpl: 'percentage_value_template', spd_rng_min: 'speed_range_min', spd_rng_max: 'speed_range_max',
  pr_mode_cmd_t: 'preset_mode_command_topic', pr_mode_cmd_tpl: 'preset_mode_command_template', pr_mode_stat_t: 'preset_mode_state_topic', pr_mode_val_tpl: 'preset_mode_value_template', pr_modes: 'preset_modes',
  temp_cmd_t: 'temperature_command_topic', temp_cmd_tpl: 'temperature_command_template', temp_stat_t: 'temperature_state_topic', temp_stat_tpl: 'temperature_state_template',
  curr_temp_t: 'current_temperature_topic', curr_temp_tpl: 'current_temperature_template', mode_cmd_t: 'mode_command_topic', mode_cmd_tpl: 'mode_command_template', mode_stat_t: 'mode_state_topic', mode_stat_tpl: 'mode_state_template',
  temp_unit: 'temperature_unit', pow_cmd_t: 'power_command_topic',
  pos_t: 'position_topic', pos_tpl: 'position_template', set_pos_t: 'set_position_topic', set_pos_tpl: 'set_position_template', pos_open: 'position_open', pos_clsd: 'position_closed',
  dev_cla: 'device_class', stat_t: 'state_topic', cmd_t: 'command_topic', pl_on: 'payload_on', pl_off: 'payload_off',
};
/** Les clés abrégées remises en clair ; quand l'annonce donne les deux, le nom en clair l'emporte. */
const deplier = (c: Record<string, unknown>): Record<string, unknown> => { const o: Record<string, unknown> = {}; for (const [k, v] of Object.entries(c)) { const long = ABREGE[k] ?? k; if (!ABREGE[k] || !(long in c)) o[long] = v; } return o; };

/**
 * Le chemin d'une valeur dans un gabarit de lecture : « {{ value }} » (le message entier : ''), « {{ value_json.a.b }} »,
 * « {{ value_json['a'] }} », avec au plus un filtre de nombre (int, float, round). Tout autre gabarit : undefined (illisible).
 */
export function cheminDuGabarit(tpl: unknown): string | undefined {
  if (tpl === undefined || tpl === null || tpl === '') return '';
  const m = /^\s*\{\{\s*value(_json((?:\.[A-Za-z_][\w]*|\[\s*'[^'\]]{1,40}'\s*\]|\[\s*"[^"\]]{1,40}"\s*\])+))?\s*(\|\s*(int|float|round(\(\s*\d\s*\))?)\s*)?\}\}\s*$/.exec(s(tpl));
  if (!m) return undefined;
  if (!m[1]) return '';
  return m[2].replace(/\[\s*['"]([^'"]+)['"]\s*\]/g, '.$1').replace(/^\./, '');
}
/** Un gabarit d'ordre qu'Odin sait remplir : sans gabarit, ou un texte où « {{ value }} » (filtre de nombre permis) est la seule expression. */
export function gabaritOrdre(tpl: unknown): string | undefined {
  if (tpl === undefined || tpl === null || tpl === '') return '{{ value }}';
  const t = s(tpl); if (t.length > 300) return undefined;
  const exprs = t.match(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{#[\s\S]*?#\}/g) ?? [];
  return exprs.length === 1 && /^\{\{\s*value\s*(\|\s*(int|float|round(\(\s*\d\s*\))?)\s*)?\}\}$/.test(exprs[0]) ? t : undefined;
}
// Une fonction de remplacement : un « $& » ou un « $' » dans un nom donné par l'appareil reste du texte.
const remplir = (gabarit: string, v: string) => gabarit.replace(/\{\{[\s\S]*?\}\}/, () => v);
/** Un canal « un sujet par réglage » (schéma simple) : sa lecture et son ordre, d'après les clés de l'annonce. */
function canalSimple(c: Record<string, unknown>, etat: string | undefined, lecture: string | undefined, cmd: string | undefined, ordre: string | undefined, base: (x: unknown) => string | undefined): Canal | undefined {
  const e = base(c[etat ?? '']), w = base(c[cmd ?? '']); if (!e && !w) return undefined;
  const chemin = e ? cheminDuGabarit(c[lecture ?? '']) : undefined, g = w ? gabaritOrdre(c[ordre ?? '']) : undefined;
  return { ...(e ? { etats: [e], ...(chemin === undefined ? { lisible: false } : chemin ? { cle: chemin } : {}) } : {}), ...(w && g ? { cmd: w, ...(g !== '{{ value }}' ? { gabarit: g } : {}) } : {}) };
}
const UNITE = (u: unknown): '°C' | '°F' => (/^(°?f)$/i.test(s(u).trim()) ? '°F' : '°C');

/**
 * Les réglages fins d'après une annonce au format de découverte standard (`type` : light, fan, climate, cover, sensor,
 * binary_sensor). `base` remplace « ~ » comme pour les autres sujets ; `etat` et `commande` : les sujets principaux déjà
 * lus. Rien (undefined) quand l'annonce ne déclare aucun réglage fin.
 */
export function finsDeLAnnonce(type: string, brute: Record<string, unknown>, base: (x: unknown) => string | undefined, etat: string | undefined, commande: string | undefined): Fins | undefined {
  const c = deplier(brute), f: Fins = { schema: 'simple' };
  const classe = /^[a-z][a-z0-9_]{0,39}$/.test(s(c.device_class)) ? s(c.device_class) : undefined;
  if ((type === 'sensor' || type === 'binary_sensor') && classe) f.classe = classe;
  if (type === 'light' && s(c.schema) === 'json') {
    // Schéma JSON : l'état et l'ordre sont un seul message JSON sur les sujets principaux.
    f.schema = 'json';
    const canal = (cle: string): Canal => ({ ...(etat ? { etats: [etat], cle } : {}), ...(commande ? { cmd: commande } : {}) });
    const modes = Array.isArray(c.supported_color_modes) ? c.supported_color_modes.map(s) : [];
    const couleurs = (['rgb', 'hs', 'xy'] as ModeCouleur[]).filter((m) => modes.includes(m) || c[m] === true);
    if (c.brightness === true || modes.some((m) => m !== 'onoff')) f.intensite = { canal: canal('brightness'), echelle: nb(c.brightness_scale) && nb(c.brightness_scale)! > 0 ? nb(c.brightness_scale)! : 255 };
    if (couleurs.length) f.couleur = { canal: canal('color'), modes: couleurs };
    if (modes.includes('color_temp') || c.color_temp === true) f.blanc = { canal: canal('color_temp'), ...bornesBlanc(c), kelvin: c.color_temp_kelvin === true };
    const fx = listeAppareil(c.effect_list); if (c.effect === true && fx.length) f.effet = { canal: canal('effect'), liste: fx };
  } else if (type === 'light') {
    const bri = canalSimple(c, 'brightness_state_topic', 'brightness_value_template', 'brightness_command_topic', 'brightness_command_template', base);
    if (bri) f.intensite = { canal: bri, echelle: nb(c.brightness_scale) && nb(c.brightness_scale)! > 0 ? nb(c.brightness_scale)! : 255 };
    for (const m of ['rgb', 'hs', 'xy'] as ModeCouleur[]) {
      const k = canalSimple(c, `${m}_state_topic`, `${m}_value_template`, `${m}_command_topic`, `${m}_command_template`, base);
      if (k && !f.couleur) f.couleur = { canal: k, modes: [m] };
    }
    const ct = canalSimple(c, 'color_temp_state_topic', 'color_temp_value_template', 'color_temp_command_topic', 'color_temp_command_template', base);
    if (ct) f.blanc = { canal: ct, ...bornesBlanc(c), kelvin: c.color_temp_kelvin === true };
    const fx = canalSimple(c, 'effect_state_topic', 'effect_value_template', 'effect_command_topic', 'effect_command_template', base), liste = listeAppareil(c.effect_list);
    if (fx && liste.length) f.effet = { canal: fx, liste };
    const oct = s(c.on_command_type); if (oct === 'first' || oct === 'brightness') f.allumage = oct;
  } else if (type === 'fan') {
    const pct = canalSimple(c, 'percentage_state_topic', 'percentage_value_template', 'percentage_command_topic', 'percentage_command_template', base);
    const bas = nb(c.speed_range_min) ?? 1, haut = nb(c.speed_range_max) ?? 100;
    if (pct && Number.isInteger(bas) && Number.isInteger(haut) && bas >= 1 && haut >= bas) f.vitesse = { canal: pct, bas, haut };
    const pr = canalSimple(c, 'preset_mode_state_topic', 'preset_mode_value_template', 'preset_mode_command_topic', 'preset_mode_command_template', base), liste = listeAppareil(c.preset_modes);
    if (pr && liste.length) f.preset = { canal: pr, liste };
  } else if (type === 'climate') {
    const unite = UNITE(c.temperature_unit);
    const t = canalSimple(c, 'temperature_state_topic', 'temperature_state_template', 'temperature_command_topic', 'temperature_command_template', base);
    if (t) {
      const min = nb(c.min_temp), max = nb(c.max_temp), pas = nb(c.temp_step);
      const defaut = unite === '°F' ? [45, 95] : [7, 35];
      f.consigne = { canal: t, min: min ?? defaut[0], max: max ?? defaut[1], pas: pas && pas > 0 ? pas : 1, unite, ...(min === undefined || max === undefined ? { bornesParDefaut: true } : {}) };
      if (!(f.consigne.max > f.consigne.min)) delete f.consigne;
    }
    const mo = canalSimple(c, 'mode_state_topic', 'mode_state_template', 'mode_command_topic', 'mode_command_template', base), liste = listeAppareil(c.modes);
    // Sans la liste des modes dans l'annonce, aucun mode n'est proposé (la liste du format standard n'est pas supposée) ; le mode lu reste dit.
    if (mo) f.mode = { canal: { ...mo, ...(liste.length ? {} : { cmd: undefined, gabarit: undefined }) }, liste };
    const cur = canalSimple(c, 'current_temperature_topic', 'current_temperature_template', undefined, undefined, base);
    if (cur) f.mesure = { canal: cur, unite };
    const pw = base(c.power_command_topic); if (pw) f.marche = { cmd: pw, on: s(c.payload_on ?? 'ON'), off: s(c.payload_off ?? 'OFF') };
  } else if (type === 'cover') {
    const p = canalSimple(c, 'position_topic', 'position_template', 'set_position_topic', 'set_position_template', base);
    const ouvert = nb(c.position_open) ?? 100, ferme = nb(c.position_closed) ?? 0;
    if (p && ouvert !== ferme) f.position = { canal: p, ouvert, ferme };
  }
  return Object.keys(f).some((k) => k !== 'schema') ? f : undefined;
}
function bornesBlanc(c: Record<string, unknown>): { min: number; max: number } {
  // En mireds : 153 à 500 par défaut (le format standard), ou les kelvins annoncés.
  const kmin = nb(c.min_kelvin), kmax = nb(c.max_kelvin), mmin = nb(c.min_mireds), mmax = nb(c.max_mireds);
  let min = mmin ?? (kmax ? 1e6 / kmax : 153), max = mmax ?? (kmin ? 1e6 / kmin : 500);
  if (!(min > 0 && max > min)) { min = 153; max = 500; }
  return { min: Math.round(min), max: Math.round(max) };
}

/**
 * Les réglages fins d'une lumière Tasmota (annonce native, champ « lt_st » : 1 variateur, 2 blanc réglable, 3 couleur,
 * 4 couleur et blanc, 5 couleur et blanc réglable). Seulement quand le module n'a qu'une lumière. `cmnd` : le préfixe de
 * ses commandes ; `etats` : ses sujets d'état (réponses et télémétrie).
 */
export function finsTasmota(sousType: unknown, cmnd: string, etats: string[]): Fins | undefined {
  const t = nb(sousType); if (!t || !Number.isInteger(t) || t < 1 || t > 5) return undefined;
  const canal = (cle: string, cmd: string): Canal => ({ etats, cle, cmd: `${cmnd}${cmd}` });
  return {
    schema: 'tasmota', intensite: { canal: canal('Dimmer', 'Dimmer'), echelle: 100 },
    ...(t === 2 || t === 5 ? { blanc: { canal: canal('CT', 'CT'), min: 153, max: 500, kelvin: false } } : {}),
    ...(t >= 3 ? { couleur: { canal: canal('Color', 'Color'), modes: ['rgb'] as ModeCouleur[] } } : {}),
  };
}

// ---------------------------------------------------------------- Les couleurs
const hex2 = (n: number) => Math.round(borne(n, 0, 255)).toString(16).padStart(2, '0');
export const versHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const deHex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
/** Teinte (0-360) et saturation (0-100), à pleine lumière. */
export function hsVersRgb(h: number, sat: number): [number, number, number] {
  const S = borne(sat, 0, 100) / 100, H = ((h % 360) + 360) % 360 / 60, c = S, x = c * (1 - Math.abs((H % 2) - 1)), m = 1 - c;
  const [r, g, b] = H < 1 ? [c, x, 0] : H < 2 ? [x, c, 0] : H < 3 ? [0, c, x] : H < 4 ? [0, x, c] : H < 5 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
export function rgbVersHs(r: number, g: number, b: number): [number, number] {
  const R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  const h = d === 0 ? 0 : max === R ? 60 * (((G - B) / d) % 6) : max === G ? 60 * ((B - R) / d + 2) : 60 * ((R - G) / d + 4);
  return [Math.round(((h % 360) + 360) % 360 * 10) / 10, Math.round((max === 0 ? 0 : d / max) * 1000) / 10];
}
const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const degamma = (v: number) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
/** Un point de couleur (x, y) en rouge, vert, bleu, à pleine lumière. */
export function xyVersRgb(x: number, y: number): [number, number, number] | undefined {
  if (!(x > 0 && y > 0 && x + y <= 1.0001)) return undefined;
  const X = x / y, Z = (1 - x - y) / y;
  let r = X * 1.656492 - 0.354851 - Z * 0.255038, g = -X * 0.707196 + 1.655397 + Z * 0.036152, b = X * 0.051713 - 0.121364 + Z * 1.011530;
  r = Math.max(0, r); g = Math.max(0, g); b = Math.max(0, b);
  const m = Math.max(r, g, b); if (!(m > 0)) return undefined;
  [r, g, b] = [r / m, g / m, b / m].map(gamma);
  const m2 = Math.max(r, g, b);
  return [r / m2 * 255, g / m2 * 255, b / m2 * 255];
}
export function rgbVersXy(r: number, g: number, b: number): [number, number] | undefined {
  const [R, G, B] = [r / 255, g / 255, b / 255].map(degamma);
  const X = R * 0.664511 + G * 0.154324 + B * 0.162028, Y = R * 0.283881 + G * 0.668433 + B * 0.047685, Z = R * 0.000088 + G * 0.072310 + B * 0.986039, t = X + Y + Z;
  return t > 0 ? [Math.round(X / t * 1e4) / 1e4, Math.round(Y / t * 1e4) / 1e4] : undefined;
}
/** La couleur lue, quelle que soit sa forme : objet {r,g,b}, {h,s}, {x,y} ; texte « r,g,b », « h,s », « x,y » ; hexadécimal. */
function couleurLue(v: unknown, mode: ModeCouleur | undefined): string | undefined {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ([o.r, o.g, o.b].every((x) => nb(x) !== undefined)) return versHex(nb(o.r)!, nb(o.g)!, nb(o.b)!);
    if (nb(o.h) !== undefined && nb(o.s) !== undefined) return versHex(...hsVersRgb(nb(o.h)!, nb(o.s)!));
    if (nb(o.x) !== undefined && nb(o.y) !== undefined) { const c = xyVersRgb(nb(o.x)!, nb(o.y)!); return c ? versHex(...c) : undefined; }
    return undefined;
  }
  const t = s(v).trim();
  const h = /^#?([0-9a-f]{6})([0-9a-f]{2,4})?$/i.exec(t); if (h) return `#${h[1].toLowerCase()}`;
  const p = t.split(',').map((x) => nb(x));
  if (p.some((x) => x === undefined) || p.length < 2) return undefined;
  if (mode === 'hs' && p.length === 2) return versHex(...hsVersRgb(p[0]!, p[1]!));
  if (mode === 'xy' && p.length === 2) { const c = xyVersRgb(p[0]!, p[1]!); return c ? versHex(...c) : undefined; }
  return p.length >= 3 && p.slice(0, 3).every((x) => x! >= 0 && x! <= 255) ? versHex(p[0]!, p[1]!, p[2]!) : undefined;
}

// ---------------------------------------------------------------- Lire
const vraiPourcent = (v: number) => Math.round(borne(v, 0, 100));
/** La valeur d'un réglage tirée de sa forme brute, dans l'unité rendue ; undefined si elle n'est pas lisible. */
function convertir(f: Fins, code: CodeReglage, brut: unknown): number | string | undefined {
  switch (code) {
    case 'intensite': { const n = nb(brut); return n === undefined || n < 0 ? undefined : vraiPourcent(n / f.intensite!.echelle * 100); }
    case 'couleur': return couleurLue(brut, f.schema === 'simple' ? f.couleur!.modes[0] : undefined);
    case 'blanc': { const n = nb(brut); if (n === undefined || n <= 0) return undefined; return Math.round(f.blanc!.kelvin ? n : 1e6 / n); }
    case 'position': { const n = nb(brut); if (n === undefined) return undefined; const p = f.position!; return vraiPourcent((n - p.ferme) / (p.ouvert - p.ferme) * 100); }
    case 'vitesse': { const n = nb(brut); if (n === undefined || n < 0) return undefined; const v = f.vitesse!; return n === 0 ? 0 : vraiPourcent((n - v.bas + 1) * 100 / (v.haut - v.bas + 1)); }
    case 'consigne': case 'mesure': { const n = nb(brut); return n === undefined || Math.abs(n) > 1000 ? undefined : n; }
    case 'effet': case 'preset': case 'mode': return nomAppareil(brut);
  }
}
/**
 * Ce qu'un message dit des réglages fins d'un appareil : les valeurs lues (dans l'unité rendue), par code. Vide quand
 * le message ne parle d'aucun de ses réglages, ou qu'il est illisible : rien n'est alors changé.
 */
export function lireReglages(f: Fins, sujet: string, contenu: string): Valeurs {
  const out: Valeurs = {};
  let json: unknown, essaye = false;
  for (const code of CODES_REGLAGES) {
    const r = f[code] as { canal: Canal } | undefined; if (!r || r.canal.lisible === false || !r.canal.etats?.includes(sujet)) continue;
    let brut: unknown;
    if (r.canal.cle) {
      if (!essaye) { essaye = true; try { json = JSON.parse(contenu); } catch { json = undefined; } }
      if (!json || typeof json !== 'object') continue;
      brut = at(json, r.canal.cle);
      // Une lumière au schéma JSON éteinte ne dit pas d'intensité : rien n'est lu (la dernière reste, avec son heure).
      if (brut === undefined || brut === null) continue;
    } else brut = contenu;
    const v = convertir(f, code, brut); if (v !== undefined) out[code] = v;
  }
  return out;
}

// ---------------------------------------------------------------- Commander
export interface Envoi { sujet: string; contenu: string }
export interface OrdreFin { envois: Envoi[]; code: CodeReglage | 'marche'; voulu: number | string; verifiable: boolean }
/** Un ordre fin refusé : l'appareil ne sait pas, ou la valeur est hors de ses bornes. Rien ne part. */
export class OrdreRefuse extends Error {}
const ROLE: Record<string, CodeReglage> = { 'lumière': 'intensite', volet: 'position', ventilateur: 'vitesse', clim: 'consigne' };
const NOMBRE = /^([-+]?\d{1,4}(?:[.,]\d{1,2})?)\s*(%|°\s*[cf]?)?$/i;
/** Une valeur de réglage fin, reconnue par sa forme (codes neutres, toutes langues) : sinon undefined. */
export function formeFine(kind: string, valeur: string): { code: CodeReglage; v: number | string } | undefined {
  const t = valeur.trim();
  if (/^#[0-9a-f]{6}$/i.test(t)) return { code: 'couleur', v: t.toLowerCase() };
  const k = /^(\d{3,5})\s*k$/i.exec(t); if (k) return { code: 'blanc', v: Number(k[1]) };
  const fx = /^effet:(.+)$/i.exec(t); if (fx) return { code: 'effet', v: fx[1].trim() };
  const mo = /^mode:(.+)$/i.exec(t); if (mo) return { code: kind === 'ventilateur' ? 'preset' : 'mode', v: mo[1].trim() };
  const n = NOMBRE.exec(t); if (n && ROLE[kind]) return { code: ROLE[kind], v: Number(n[1].replace(',', '.')) };
  return undefined;
}
const arrondiPas = (v: number, pas: number) => Math.round(Math.round(v / pas) * pas * 1000) / 1000;
const dansListe = (liste: string[], v: string) => liste.find((x) => x === v) ?? liste.find((x) => x.toLowerCase() === v.toLowerCase());
/**
 * Les messages d'un ordre fin, sous la forme que l'appareil attend. undefined : ce n'est pas un ordre fin (la valeur suit
 * le chemin d'avant). OrdreRefuse : l'appareil ne sait pas faire, la valeur sort de ses bornes ou n'est pas dans sa liste.
 * `d` : l'appareil (son sujet d'ordre et ses mots « allumé » et « éteint » servent à une lumière simple).
 */
export function ordreFin(d: Pick<Device, 'kind' | 'commandTopic' | 'on' | 'off' | 'fins'>, valeur: string): OrdreFin | undefined {
  const forme = formeFine(d.kind, valeur); if (!forme) return undefined;
  const f = d.fins, nom = forme.code;
  const r = f?.[nom] as { canal: Canal } | undefined;
  if (!f || !r) {
    // Un nombre sur un appareil qui ne l'annonce pas suit le chemin d'avant (il part tel quel) ; un code d'Odin, jamais.
    if (NOMBRE.test(valeur.trim())) return undefined;
    throw new OrdreRefuse(`ne sait pas régler : ${nom}`);
  }
  if (!r.canal.cmd) throw new OrdreRefuse(`réglage lu seulement, il ne se commande pas : ${nom}`);
  const verifiable = r.canal.lisible !== false && Boolean(r.canal.etats?.length);
  const simple = (brut: string | number): Envoi => ({ sujet: r.canal.cmd!, contenu: remplir(r.canal.gabarit ?? '{{ value }}', String(brut)) });
  const json = (o: Record<string, unknown>): Envoi => ({ sujet: r.canal.cmd!, contenu: JSON.stringify({ state: 'ON', ...o }) });
  const lumiere = (e: Envoi): Envoi[] => {
    // Lumière simple : « allumé » envoyé après le réglage (ou avant, ou pas du tout), comme le format standard le décrit.
    if (f.schema !== 'simple' || d.kind !== 'lumière' || !d.commandTopic || f.allumage === 'brightness') return [e];
    const on = { sujet: d.commandTopic, contenu: d.on ?? 'ON' };
    return f.allumage === 'first' ? [on, e] : [e, on];
  };
  const v = forme.v;
  switch (nom) {
    case 'intensite': {
      const p = v as number; if (!(p >= 0 && p <= 100)) throw new OrdreRefuse('intensité de 0 à 100 %');
      if (p === 0) { // 0 % : éteindre
        if (f.schema === 'json') return { envois: [{ sujet: r.canal.cmd, contenu: JSON.stringify({ state: 'OFF' }) }], code: 'intensite', voulu: 0, verifiable };
        if (!d.commandTopic) throw new OrdreRefuse('intensité de 1 à 100 %');
        return { envois: [{ sujet: d.commandTopic, contenu: d.off ?? 'OFF' }], code: 'marche', voulu: 0, verifiable };
      }
      const brut = Math.max(1, Math.round(p / 100 * f.intensite!.echelle));
      return { envois: f.schema === 'json' ? [json({ brightness: brut })] : lumiere(simple(brut)), code: 'intensite', voulu: Math.round(p), verifiable };
    }
    case 'couleur': {
      const [R, G, B] = deHex(v as string); if (R + G + B === 0) throw new OrdreRefuse('une lumière ne se règle pas sur le noir : éteins-la');
      const mode = f.couleur!.modes[0];
      if (f.schema === 'tasmota') return { envois: [simple((v as string).toUpperCase())], code: 'couleur', voulu: v, verifiable };
      if (mode === 'rgb') return { envois: f.schema === 'json' ? [json({ color: { r: R, g: G, b: B } })] : lumiere(simple(`${R},${G},${B}`)), code: 'couleur', voulu: v, verifiable };
      if (mode === 'hs') { const [h, sat] = rgbVersHs(R, G, B); return { envois: f.schema === 'json' ? [json({ color: { h, s: sat } })] : lumiere(simple(`${h},${sat}`)), code: 'couleur', voulu: v, verifiable }; }
      const xy = rgbVersXy(R, G, B); if (!xy) throw new OrdreRefuse('couleur illisible');
      return { envois: f.schema === 'json' ? [json({ color: { x: xy[0], y: xy[1] } })] : lumiere(simple(`${xy[0]},${xy[1]}`)), code: 'couleur', voulu: v, verifiable };
    }
    case 'blanc': {
      const b = f.blanc!, kmin = Math.round(1e6 / b.max), kmax = Math.round(1e6 / b.min), K = v as number;
      if (!(K >= kmin && K <= kmax)) throw new OrdreRefuse(`blanc de ${kmin} K à ${kmax} K`);
      const brut = b.kelvin ? K : borne(Math.round(1e6 / K), b.min, b.max);
      return { envois: f.schema === 'json' ? [json({ color_temp: brut })] : lumiere(simple(brut)), code: 'blanc', voulu: K, verifiable };
    }
    case 'effet': case 'preset': case 'mode': {
      const liste = (r as unknown as { liste: string[] }).liste, x = dansListe(liste, v as string);
      if (!x) throw new OrdreRefuse(liste.length ? `pas dans la liste de l'appareil : ${liste.join(', ')}` : 'l\'appareil ne donne pas la liste de ses modes');
      return { envois: f.schema === 'json' ? [json({ effect: x })] : nom === 'effet' ? lumiere(simple(x)) : [simple(x)], code: nom, voulu: x, verifiable };
    }
    case 'position': {
      const p = v as number; if (!(p >= 0 && p <= 100)) throw new OrdreRefuse('position de 0 à 100 %');
      const q = f.position!; return { envois: [simple(Math.round(q.ferme + (q.ouvert - q.ferme) * p / 100))], code: 'position', voulu: Math.round(p), verifiable };
    }
    case 'vitesse': {
      const p = v as number; if (!(p >= 0 && p <= 100)) throw new OrdreRefuse('vitesse de 0 à 100 %');
      if (p === 0) { if (!d.commandTopic) throw new OrdreRefuse('vitesse de 1 à 100 %'); return { envois: [{ sujet: d.commandTopic, contenu: d.off ?? 'OFF' }], code: 'marche', voulu: 0, verifiable }; }
      const q = f.vitesse!, brut = Math.ceil(q.bas - 1 + p * (q.haut - q.bas + 1) / 100);
      return { envois: [simple(borne(brut, q.bas, q.haut))], code: 'vitesse', voulu: vraiPourcent((borne(brut, q.bas, q.haut) - q.bas + 1) * 100 / (q.haut - q.bas + 1)), verifiable };
    }
    case 'consigne': {
      const c = f.consigne!, t = arrondiPas(v as number, c.pas);
      // Hors des bornes annoncées (ou de celles du format standard quand l'annonce n'en donne pas) : rien ne part.
      if (!(t >= c.min && t <= c.max)) throw new OrdreRefuse(`consigne de ${c.min} à ${c.max} ${c.unite}`);
      return { envois: [simple(t)], code: 'consigne', voulu: t, verifiable };
    }
    default: throw new OrdreRefuse(`réglage lu seulement, il ne se commande pas : ${nom}`);
  }
}
/** Allumer ou éteindre une clim qui n'a pas de sujet d'ordre principal : son sujet « marche », ou le mode « off » pour éteindre. */
export function marcheClim(f: Fins | undefined, allumer: boolean): Envoi | undefined {
  if (f?.marche) return { sujet: f.marche.cmd, contenu: allumer ? f.marche.on : f.marche.off };
  const off = !allumer && f?.mode?.canal.cmd ? dansListe(f.mode.liste, 'off') : undefined;
  return off ? { sujet: f!.mode!.canal.cmd!, contenu: remplir(f!.mode!.canal.gabarit ?? '{{ value }}', off) } : undefined;
}
/** L'ordre « allumé » ou « éteint » d'une lumière au schéma JSON : un message JSON, pas un mot seul. */
export const marcheJson = (allumer: boolean) => JSON.stringify({ state: allumer ? 'ON' : 'OFF' });

// ---------------------------------------------------------------- En attente de confirmation (mémoire seulement)
/** Un ordre envoyé reste « en attente » tant que l'appareil n'a pas relu la valeur voulue, deux minutes au plus. */
const ATTENTE_MS = 120_000;
const attentes = new Map<string, Map<CodeReglage, { voulu: number | string; depuis: number }>>();
export function noterAttente(id: string, code: CodeReglage, voulu: number | string, t: number): void {
  const m = attentes.get(id) ?? new Map(); m.set(code, { voulu, depuis: t }); attentes.set(id, m);
}
const egal = (code: CodeReglage, a: number | string, b: number | string): boolean => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= (code === 'blanc' ? Math.max(30, b * 0.02) : code === 'consigne' ? 0.05 : code === 'vitesse' ? 2 : 1);
  if (code === 'couleur' && typeof a === 'string' && typeof b === 'string' && /^#[0-9a-f]{6}$/.test(a) && /^#[0-9a-f]{6}$/.test(b)) {
    // Une couleur passée par un autre espace (teinte, point x/y) revient arrondie par l'appareil.
    const x = deHex(a), y = deHex(b); return x.every((c, i) => Math.abs(c - y[i]) <= 24);
  }
  return s(a).toLowerCase() === s(b).toLowerCase();
};
/** Une valeur relue : l'attente qu'elle confirme s'efface. */
export function confirmerAttente(id: string, lues: Valeurs): void {
  const m = attentes.get(id); if (!m) return;
  for (const [code, v] of Object.entries(lues) as Array<[CodeReglage, number | string]>) { const a = m.get(code); if (a && egal(code, v, a.voulu)) m.delete(code); }
  if (!m.size) attentes.delete(id);
}
export function attentesDe(id: string, t: number): Partial<Record<CodeReglage, { voulu: number | string; depuis: number }>> | undefined {
  const m = attentes.get(id); if (!m) return undefined;
  for (const [code, a] of m) if (t - a.depuis > ATTENTE_MS || a.depuis > t + 60_000) m.delete(code);
  if (!m.size) { attentes.delete(id); return undefined; }
  return Object.fromEntries(m);
}
/** Pour les essais : tout oublier. */
export const oublierAttentes = () => attentes.clear();

// ---------------------------------------------------------------- Ce que voient les écrans
/** Un réglage vu : sa valeur lue et l'heure de sa lecture (seulement si elle a été lue), s'il se relit et s'il se commande. */
export interface ReglageVu { valeur?: number | string; vuA?: number; lu: boolean; commande: boolean; min?: number; max?: number; pas?: number; unite?: string; liste?: string[]; bornesParDefaut?: true }
export interface ReglagesVus { reglages: Partial<Record<CodeReglage, ReglageVu>>; classe?: string; attente?: Partial<Record<CodeReglage, { voulu: number | string; depuis: number }>> }
/**
 * Ce qu'un écran reçoit des réglages fins d'un appareil : ni sujet, ni gabarit, ni rien du relais ; des nombres, des
 * codes et les noms de l'appareil. undefined : l'appareil n'a ni réglage fin ni classe.
 */
export function reglagesVus(d: Pick<Device, 'id' | 'fins' | 'valeurs' | 'valeursA'>, t: number): ReglagesVus | undefined {
  const f = d.fins; if (!f) return undefined;
  const reglages: Partial<Record<CodeReglage, ReglageVu>> = {};
  for (const code of CODES_REGLAGES) {
    const r = f[code] as ({ canal: Canal } & Record<string, unknown>) | undefined; if (!r) continue;
    const v = d.valeurs?.[code], a = d.valeursA?.[code];
    const vu: ReglageVu = { ...(v !== undefined ? { valeur: v, ...(fini(a) ? { vuA: a } : {}) } : {}), lu: r.canal.lisible !== false && Boolean(r.canal.etats?.length), commande: code !== 'mesure' && Boolean(r.canal.cmd) };
    if (code === 'blanc') Object.assign(vu, { min: Math.round(1e6 / f.blanc!.max), max: Math.round(1e6 / f.blanc!.min), unite: 'K' });
    if (code === 'intensite' || code === 'position') Object.assign(vu, { min: 0, max: 100, unite: '%' });
    if (code === 'vitesse') { const n = f.vitesse!.haut - f.vitesse!.bas + 1; Object.assign(vu, { min: 0, max: 100, unite: '%', ...(n <= 10 ? { pas: Math.round(100 / n * 1000) / 1000 } : {}) }); }
    if (code === 'consigne') Object.assign(vu, { min: f.consigne!.min, max: f.consigne!.max, pas: f.consigne!.pas, unite: f.consigne!.unite, ...(f.consigne!.bornesParDefaut ? { bornesParDefaut: true } : {}) });
    if (code === 'mesure') vu.unite = f.mesure!.unite;
    if (code === 'effet' || code === 'preset' || code === 'mode') vu.liste = [...(r.liste as string[])];
    reglages[code] = vu;
  }
  const attente = d.id ? attentesDe(d.id, t) : undefined;
  if (!Object.keys(reglages).length && !f.classe) return undefined;
  return { reglages, ...(f.classe ? { classe: f.classe } : {}), ...(attente ? { attente } : {}) };
}
