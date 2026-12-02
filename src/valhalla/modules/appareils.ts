// Appareils — un seul registre pour tous les appareils de la maison, quel que soit leur réseau radio.
// Tout passe par Mercure (le relais MQTT d'Odin) : les passerelles Zigbee (Mélissa), Z-Wave (Néréide),
// Matter (Atome), radio 433 MHz / BLE (Ondine) et les modules ESP ou prises flashées (Héphaïstos) s'y
// annoncent ; Odin les range, suit leur état, leur pile, leur signal, et leur envoie les ordres.

import { createHash, randomBytes } from 'node:crypto';
import { metrics, okName, type Point } from '../metrics.ts';
import { MqttBroker, type Msg } from '../mqtt.ts';
import type { ModCtx, Module } from '../types.ts';
import { GRAVE_MAISON } from '../../heimdall/maison.ts';
import { finsDeLAnnonce, finsTasmota, lireReglages, confirmerAttente, marcheClim, marcheJson, noterAttente, OrdreRefuse, ordreFin, type CodeReglage, type Fins, type Valeurs } from './appareils-reglages.ts';
/** Valeurs à deux états : l'inverse sert à annuler une manip. */
const INVERSE: Record<string, string> = { on: 'off', off: 'on', allumer: 'eteindre', eteindre: 'allumer', 'éteindre': 'allumer', ouvrir: 'fermer', fermer: 'ouvrir', verrouiller: 'deverrouiller', deverrouiller: 'verrouiller', 'déverrouiller': 'verrouiller', marche: 'arret', arret: 'marche', 'arrêt': 'marche' };

export interface Device {
  id: string; name: string; kind: string; room: string; network: string; state?: string; attrs: Record<string, unknown>;
  stateTopic?: string; commandTopic?: string; on?: string; off?: string; valueKey?: string; unit?: string; lastSeen?: string; battery?: number; signal?: number; model?: string;
  /** Autres sujets qui portent aussi l'état (un module Tasmota le publie à deux endroits). */
  stateTopics?: string[];
  /** Clés possibles de la valeur dans le message JSON, chemins à points acceptés (« ENERGY.Power »). */
  valueKeys?: string[];
  /** Sujet « en ligne / hors ligne » de l'appareil, et la valeur qui veut dire « en ligne ». */
  availTopic?: string; onlineValue?: string; online?: boolean;
  /** Réglages fins annoncés (intensité, couleur, consigne, position…) : appareils-reglages.ts. */
  fins?: Fins;
  /** Valeurs fines vraiment lues sur l'appareil, et l'heure de chaque lecture (jamais une valeur de départ). */
  valeurs?: Valeurs; valeursA?: Partial<Record<CodeReglage, number>>;
}
const s = (v: unknown) => String(v ?? '');
/** Le mot français de chaque genre d'appareil (son code neutre : la clé ; midgard.ts, genreDe, le rend à côté du mot). */
export const KIND: Record<string, string> = { light: 'lumière', switch: 'prise', sensor: 'capteur', binary_sensor: 'détecteur', cover: 'volet', climate: 'clim', fan: 'ventilateur', lock: 'serrure', button: 'bouton', number: 'réglage', select: 'choix', siren: 'sirène', camera: 'caméra', vacuum: 'aspirateur', valve: 'vanne' };
/** Annonce d'un appareil (format de découverte MQTT standard : <préfixe>/<type>/<nœud>/<objet>/config). */
export function fromDiscovery(topic: string, payload: string): Device | undefined {
  const m = /^[^/]+\/([^/]+)\/(?:([^/]+)\/)?([^/]+)\/config$/.exec(topic); if (!m) return undefined;
  let c: Record<string, unknown>; try { c = JSON.parse(payload); } catch { return undefined; }
  const dev = (c.device ?? c.dev ?? {}) as Record<string, unknown>;
  const base = s(c['~']), t = (x: unknown) => (x ? s(x).replace(/^~/, base) : undefined);
  const first = (Array.isArray(c.availability) ? c.availability[0] : undefined) as { topic?: string; payload_available?: string } | undefined;
  const avail = t(c.availability_topic ?? c.avty_t ?? first?.topic);
  const stateTopic = t(c.state_topic ?? c.stat_t), commandTopic = t(c.command_topic ?? c.cmd_t);
  // Les réglages fins (appareils-reglages.ts) ; un volet et une serrure gardent leurs mots « allumé » et « éteint » d'avant.
  const fins = finsDeLAnnonce(m[1], c, t, stateTopic, commandTopic);
  const net = /zigbee/i.test(`${s(dev.via_device)} ${s(dev.sw_version)} ${s(dev.manufacturer)} ${topic}`) ? 'Zigbee' : /zwave|z-wave/i.test(topic + s(dev.manufacturer)) ? 'Z-Wave' : /tasmota/i.test(`${s(dev.sw_version)} ${topic}`) ? 'Prise flashée' : /esphome/i.test(`${s(dev.sw_version)} ${topic}`) ? 'Module ESP' : 'MQTT';
  return {
    id: s(c.unique_id ?? c.uniq_id ?? `${m[2] ?? ''}_${m[3]}`), name: s(c.name ?? dev.name ?? m[3]) || m[3], kind: KIND[m[1]] ?? m[1], room: s(dev.suggested_area ?? dev.sa ?? ''), network: net,
    stateTopic, commandTopic, on: s(c.payload_on ?? c.pl_on ?? 'ON'), off: s(c.payload_off ?? c.pl_off ?? 'OFF'),
    valueKey: /value_json\.(\w+)/.exec(s(c.value_template ?? c.val_tpl))?.[1], unit: s(c.unit_of_measurement ?? c.unit_of_meas ?? '') || undefined, model: s(dev.model ?? dev.mdl ?? '') || undefined, attrs: {},
    ...(avail ? { availTopic: avail, onlineValue: s(c.payload_available ?? c.pl_avail ?? first?.payload_available ?? 'online') } : {}),
    ...(fins ? { fins } : {}),
  };
}
const at = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);
/**
 * Valeur lisible d'un message d'état (texte simple, ou JSON avec la clé attendue). Renvoie undefined
 * quand le message ne parle pas de cet appareil (autre clé) : son état ne doit alors pas bouger.
 */
export function readState(d: Device, payload: string): { state: string; battery?: number; signal?: number; attrs: Record<string, unknown> } | undefined {
  let j: Record<string, unknown> | undefined; try { const x = JSON.parse(payload); if (x && typeof x === 'object') j = x; } catch { /* texte */ }
  const keys = d.valueKeys ?? (d.valueKey ? [d.valueKey] : []);
  if (!j) return keys.length && d.valueKeys ? undefined : { state: payload.slice(0, 60), attrs: {} };
  let v: unknown;
  if (keys.length) { for (const k of keys) { v = at(j, k); if (v !== undefined) break; } if (v === undefined && d.valueKeys) return undefined; }
  else v = j.state ?? j.POWER ?? j.contact ?? j.occupancy ?? j.temperature;
  const rssi = at(j, 'Wifi.RSSI');
  return { state: s(typeof v === 'boolean' ? (v ? 'ON' : 'OFF') : v ?? ''), battery: typeof j.battery === 'number' ? j.battery : undefined, signal: typeof j.linkquality === 'number' ? j.linkquality : typeof rssi === 'number' ? rssi : undefined, attrs: j };
}

// ---------------------------------------------------------------- Modules Tasmota (annonce native)
/** Annonce d'un module Tasmota : tasmota/discovery/<MAC>/config (format du micrologiciel d'aujourd'hui). */
export interface TasmotaConfig { ip?: string; dn?: string; fn?: Array<string | null>; hn?: string; mac: string; md?: string; ofln?: string; onln?: string; state?: string[]; sw?: string; t: string; ft: string; tp: string[]; rl?: number[]; /** sorte de lumière : 1 variateur … 5 couleur et blanc réglable */ lt_st?: number }
const tasmotaTopic = (c: TasmotaConfig, prefix: 0 | 1 | 2) => c.ft.replace('%hostname%', c.hn ?? '').replace('%id%', c.mac.slice(-6)).replace('%prefix%', c.tp[prefix] ?? ['cmnd', 'stat', 'tele'][prefix]).replace('%topic%', c.t);
export function parseTasmota(payload: string): TasmotaConfig | undefined {
  try { const c = JSON.parse(payload) as TasmotaConfig; return c && typeof c.mac === 'string' && typeof c.t === 'string' && typeof c.ft === 'string' && Array.isArray(c.tp) ? c : undefined; } catch { return undefined; }
}
/** Un appareil par relais (prise ou lumière). Les volets roulants pilotés par deux relais ne sont pas encore repris. */
export function tasmotaDevices(c: TasmotaConfig): Device[] {
  const relays = (c.rl ?? []).map((kind, i) => ({ kind, i })).filter((x) => x.kind === 1 || x.kind === 2);
  // Les réglages d'une lumière (intensité, blanc, couleur) : seulement quand le module n'en a qu'une.
  const lumieres = relays.filter((x) => x.kind === 2).length, etats = [`${tasmotaTopic(c, 1)}RESULT`, `${tasmotaTopic(c, 2)}STATE`];
  const finsLumiere = lumieres === 1 ? finsTasmota(c.lt_st, tasmotaTopic(c, 0), etats) : undefined;
  return relays.map(({ kind, i }) => ({
    id: `tasmota_${c.mac}_${i + 1}`, name: s(c.fn?.[i] || (relays.length > 1 ? `${c.dn ?? 'Tasmota'} ${i + 1}` : c.dn) || `Tasmota ${c.mac.slice(-6)}`), kind: kind === 2 ? 'lumière' : 'prise', room: '', network: 'Prise flashée',
    stateTopic: `${tasmotaTopic(c, 1)}RESULT`, stateTopics: [`${tasmotaTopic(c, 2)}STATE`], commandTopic: `${tasmotaTopic(c, 0)}POWER${i + 1}`,
    on: c.state?.[1] ?? 'ON', off: c.state?.[0] ?? 'OFF', valueKeys: i === 0 ? ['POWER1', 'POWER'] : [`POWER${i + 1}`],
    availTopic: `${tasmotaTopic(c, 2)}LWT`, onlineValue: c.onln ?? 'Online', model: c.md, attrs: { ip: c.ip, version: c.sw },
    ...(kind === 2 && finsLumiere ? { fins: finsLumiere } : {}),
  }));
}
const SENSOR: Record<string, { label: string; unit: string; classe: string }> = { Temperature: { label: 'température', unit: '°C', classe: 'temperature' }, Humidity: { label: 'humidité', unit: '%', classe: 'humidity' }, Pressure: { label: 'pression', unit: 'hPa', classe: 'pressure' }, Illuminance: { label: 'luminosité', unit: 'lx', classe: 'illuminance' }, CarbonDioxide: { label: 'CO₂', unit: 'ppm', classe: 'carbon_dioxide' }, Power: { label: 'puissance', unit: 'W', classe: 'power' }, Today: { label: 'énergie du jour', unit: 'kWh', classe: 'energy' }, Voltage: { label: 'tension', unit: 'V', classe: 'voltage' } };
/** Capteurs d'un module Tasmota : tasmota/discovery/<MAC>/sensors (température, humidité, consommation…). */
export function tasmotaSensors(c: TasmotaConfig, payload: string): Device[] {
  let sn: Record<string, unknown>; try { sn = (JSON.parse(payload) as { sn?: Record<string, unknown> }).sn ?? {}; } catch { return []; }
  const out: Device[] = [], unitT = sn.TempUnit === 'F' ? '°F' : '°C';
  for (const [group, vals] of Object.entries(sn)) {
    if (!vals || typeof vals !== 'object') continue;
    for (const [k, v] of Object.entries(vals as Record<string, unknown>)) {
      const def = SENSOR[k]; if (!def || typeof v !== 'number') continue;
      out.push({ id: `tasmota_${c.mac}_${group}_${k}`, name: `${c.dn ?? c.fn?.[0] ?? 'Tasmota'} ${def.label}`, kind: 'capteur', room: '', network: 'Prise flashée', stateTopic: `${tasmotaTopic(c, 2)}SENSOR`, valueKeys: [`${group}.${k}`], unit: k === 'Temperature' ? unitT : def.unit, availTopic: `${tasmotaTopic(c, 2)}LWT`, onlineValue: c.onln ?? 'Online', model: c.md, attrs: {}, fins: { schema: 'tasmota', classe: def.classe } });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Relevés gardés dans le temps
// Ce que mesurent les capteurs (dont la puissance et l'énergie d'une prise qui mesure) est rangé dans le
// magasin de mesures d'Odin, sur sa machine seulement. Seulement des nombres vrais : un état « on », vide,
// illisible ou invraisemblable n'est pas un relevé (rien n'est écrit, jamais un zéro à sa place).
export type MesureReleve = 'puissance' | 'energie' | 'valeur';
/** Ce que dit l'unité : la mesure et le facteur vers l'unité rangée (W pour la puissance, kWh pour l'énergie). */
const UNITE_RELEVE: Record<string, [MesureReleve, number]> = { W: ['puissance', 1], kW: ['puissance', 1000], kWh: ['energie', 1], Wh: ['energie', 0.001] };
/** Bornes au-delà desquelles une valeur n'est plus une mesure plausible. */
const BORNES_RELEVE: Record<MesureReleve, [number, number]> = { puissance: [-1e5, 1e5], energie: [0, 1e7], valeur: [-1e6, 1e6] };
/**
 * Le nom de série d'un appareil : « appareils.<empreinte de l'identifiant>.<mesure> », stable. L'identifiant
 * vient d'une annonce du réseau et reprend souvent le nom choisi ou la pièce (« salon_puissance »), ou une
 * adresse matérielle : il n'est jamais écrit tel quel, seulement les 16 premiers chiffres de son empreinte
 * sha256 (même identifiant, même série ; deux identifiants, deux séries). Ni le nom ni la pièce n'y entrent.
 */
export function nomSerie(id: string, mesure: MesureReleve): string | undefined {
  const brut = typeof id === 'string' ? id : ''; if (!brut) return undefined;
  const n = `appareils.${createHash('sha256').update(brut).digest('hex').slice(0, 16)}.${mesure}`; return okName(n) ? n : undefined;
}
/** Le relevé que porte l'état d'un capteur, ou undefined (pas un capteur, pas un nombre, invraisemblable). */
export function releve(d: Device, state: string): { mesure: MesureReleve; valeur: number } | undefined {
  if (d.kind !== 'capteur' || typeof state !== 'string') return undefined;
  const t = state.trim(); if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return undefined;
  const [mesure, facteur] = UNITE_RELEVE[d.unit ?? ''] ?? ['valeur', 1], v = Number(t) * facteur, [min, max] = BORNES_RELEVE[mesure];
  return Number.isFinite(v) && v >= min && v <= max ? { mesure, valeur: v } : undefined;
}
/**
 * Un point par série et par minute au plus : le premier relevé de la minute (un appareil bavard ne remplit
 * rien). Pour la puissance, c'est donc un échantillon de la minute, pas sa moyenne.
 */
let minuteReleves = -1; const vusReleves = new Set<string>();
/** Garde le relevé d'un capteur dans le magasin de mesures (absent : rien, sans erreur). Vrai s'il a été rangé. */
export function garderReleve(d: Device, state: string, t: number): boolean {
  const m = metrics(), r = m ? releve(d, state) : undefined; if (!m || !r || !Number.isFinite(t)) return false;
  const n = nomSerie(d.id, r.mesure); if (!n) return false;
  const minute = Math.floor(t / 60_000); if (minute !== minuteReleves) { minuteReleves = minute; vusReleves.clear(); }
  if (vusReleves.has(n)) return false;
  vusReleves.add(n); m.put({ [n]: r.valeur }, t); return true;
}
/** Écart toléré entre le dernier relevé de la veille et le premier du jour pour compter l'énergie de minuit. */
const PONT_MINUIT_MS = 15 * 60_000;
/** Au-delà, une avancée du compteur entre deux relevés est un relevé de travers (un abonnement de maison va jusqu'à 36 kVA). */
const MAX_KW_RELEVE = 40;
/**
 * L'énergie d'un jour (« AAAA-MM-JJ » au fuseau d'Odin, pas celui de la machine) à partir des relevés d'un
 * compteur d'énergie : la somme de ses avancées entre deux relevés dont le second tombe dans le jour (le
 * premier aussi, ou à moins de 15 minutes avant minuit). Un compteur qui tombe sous la moitié de sa valeur
 * est reparti de zéro (minuit, coupure) : sa nouvelle valeur s'ajoute ; un recul plus petit est un relevé
 * de travers, ignoré (rien n'est compté deux fois). Moins de deux relevés dans le jour, jour ou fuseau
 * illisible : undefined (pas de donnée), jamais 0.
 * Limite connue, elle sous-compte sans jamais inventer : un compteur reparti de zéro pendant un trou et déjà
 * remonté au-dessus de la moitié de l'ancienne valeur passe pour un recul (4 puis 3 donne 0, pas 3) ; un
 * très petit compteur reparti de zéro peut faire de même (0.004, 0.003, 0.0045 donne 0.0005).
 * Une avancée qui supposerait plus de 40 kW depuis le relevé de base (prise défaillante : 1, 1.1, 9 999 999, 1.2) est
 * ignorée comme un recul : la base ne bouge pas, rien n'est compté (1.1 puis 1.2 donne 0.1 ; seule, elle ne fait pas une
 * paire). L'écart se mesure sur une minute au moins. De même, un compteur « reparti de zéro » qui aurait déjà dépassé
 * 40 kW depuis la base n'est pas reparti : la base était de travers (9 999 999 puis 1 500), on repart de lui sans rien compter.
 */
export function energieDuJour(points: readonly Point[], jour: string, fuseau: string): number | undefined {
  // Sans fuseau, Intl prendrait celui de la machine : refusé.
  if (typeof jour !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(jour) || typeof fuseau !== 'string' || !fuseau) return undefined;
  let f: Intl.DateTimeFormat; try { f = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch { return undefined; }
  const jourDe = (t: number) => { const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
  const pts = (Array.isArray(points) ? points : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] >= 0).slice().sort((a, b) => a[0] - b[0]);
  let total = 0, paires = 0, base: number | undefined, baseT = 0, avantT: number | undefined, avantDansJour = false;
  for (const [t, v] of pts) {
    const j = jourDe(t);
    if (j < jour) { base = v; baseT = t; avantT = t; avantDansJour = false; continue; }
    if (j > jour) break;
    if (base === undefined || avantT === undefined || (!avantDansJour && t - avantT > PONT_MINUIT_MS)) { base = v; baseT = t; avantT = t; avantDansJour = true; continue; }
    if (v > base && (v - base) / Math.max((t - baseT) / 3_600_000, 1 / 60) > MAX_KW_RELEVE) { avantT = t; avantDansJour = true; continue; }
    paires++;
    if (v >= base) { total += v - base; base = v; baseT = t; } else if (v < base / 2) { if (v / Math.max((t - baseT) / 3_600_000, 1 / 60) <= MAX_KW_RELEVE) total += v; base = v; baseT = t; }
    avantT = t; avantDansJour = true;
  }
  return paires ? Math.round(total * 1e6) / 1e6 : undefined;
}

let broker: MqttBroker | undefined, appCtx: ModCtx | undefined;
export const brokerOf = () => broker;
/** Registre partagé (Midgard, Talos, mode sans IA). */
export const allDevices = (): Device[] => (appCtx ? Object.values(devs(appCtx)) : []);
const devs = (ctx: ModCtx): Record<string, Device> => (ctx.settings.devices as Record<string, Device> | undefined) ?? {};
let dirty = false, saver: ReturnType<typeof setInterval> | undefined, flush: (() => void) | undefined;
function remember(ctx: ModCtx, d: Device): void { const all = devs(ctx); const old = all[d.id]; all[d.id] = { ...d, name: old?.name ?? d.name, room: old?.room || d.room, state: old?.state, lastSeen: old?.lastSeen, ...(old?.online !== undefined ? { online: old.online } : {}), ...(old?.battery !== undefined ? { battery: old.battery } : {}), ...(old?.signal !== undefined ? { signal: old.signal } : {}), ...valeursGardees(old, d.fins) }; ctx.settings.devices = all; dirty = true; }
/**
 * Une nouvelle annonce garde les valeurs déjà lues des réglages qu'elle annonce encore et qui se lisent de la même façon
 * (mêmes sujets, même échelle, même sens : au redémarrage, l'annonce gardée revient) ; un réglage annoncé autrement (sens d'un volet,
 * échelle, kelvins…) oublie sa valeur, lue avec l'ancienne règle ; les autres s'oublient aussi.
 */
export function valeursGardees(old: Pick<Device, 'valeurs' | 'valeursA' | 'fins'> | undefined, fins: Fins | undefined): Pick<Device, 'valeurs' | 'valeursA'> {
  if (!old?.valeurs || !fins) return {};
  // Ce qui fait la valeur lue : ses sujets, son chemin, et sa conversion (échelle, sens, plage, kelvins, unité). Les bornes
  // d'un ordre, le pas, la liste ou le sujet de l'ordre peuvent changer sans fausser la valeur déjà lue.
  const lecture = (f: Fins | undefined, k: CodeReglage) => { const r = f?.[k] as ({ canal: { etats?: string[]; cle?: string; lisible?: boolean } } & Record<string, unknown>) | undefined; return r ? JSON.stringify([f!.schema, r.canal.etats, r.canal.cle, r.canal.lisible, r.echelle, r.kelvin, r.ouvert, r.ferme, r.bas, r.haut, r.modes, r.unite]) : undefined; };
  const pareil = (k: CodeReglage) => lecture(fins, k) !== undefined && lecture(fins, k) === lecture(old.fins, k);
  const codes = (Object.keys(old.valeurs) as CodeReglage[]).filter(pareil);
  return codes.length ? { valeurs: Object.fromEntries(codes.map((k) => [k, old.valeurs![k]])), valeursA: Object.fromEntries(codes.filter((k) => old.valeursA?.[k] !== undefined).map((k) => [k, old.valeursA![k]])) } : {};
}
/**
 * Lit les réglages fins qu'un message porte (appareils-reglages.ts) et les range dans l'appareil, avec l'heure de lecture.
 * Vrai si une valeur a été lue. Une clim sans sujet d'état prend son mode lu pour état (comme le format standard).
 */
export function rangerReglages(d: Device, sujet: string, contenu: string, t: number): boolean {
  if (!d.fins) return false;
  const lues = lireReglages(d.fins, sujet, contenu), codes = Object.keys(lues) as CodeReglage[]; if (!codes.length) return false;
  d.valeurs = { ...d.valeurs, ...lues }; d.valeursA = { ...d.valeursA, ...Object.fromEntries(codes.map((k) => [k, t])) };
  confirmerAttente(d.id, lues);
  return true;
}
const ALLUME = /^(on|allume|marche|ouvre|1|true)$/i, ETEINT = /^(off|eteins|éteins|arret|arrêt|ferme|0|false)$/i;
/** Ce qu'un ordre a fait : le texte rendu comme avant, et s'il peut être vérifié (l'appareil relit-il cette valeur ?). */
export interface Commande { texte: string; verifiable: boolean }
/** Un ordre à un appareil du relais, sous la forme qu'il attend (réglages fins : appareils-reglages.ts). */
export function commander(idOrName: string, value: string, t = Date.now()): Commande {
  const d = trouverAppareil(idOrName);
  if (!d) throw new Error(`appareil introuvable : ${idOrName}`);
  if (!d.commandTopic && !d.fins) throw new Error(`${d.name} ne reçoit pas d'ordre (capteur)`);
  if (!broker) throw new Error('relais de messages arrêté');
  const on = ALLUME.test(value), off = ETEINT.test(value);
  // Allumer, éteindre : comme avant ; une lumière au schéma JSON reçoit un message JSON ; une clim sans sujet d'ordre, son sujet « marche ».
  if (on || off) {
    if (!d.commandTopic) {
      const e = d.kind === 'clim' ? marcheClim(d.fins, on) : undefined; if (!e) throw new Error(`${d.name} ne reçoit pas cet ordre : ${value}`);
      broker.publish(e.sujet, e.contenu); return { texte: `${d.name} → ${e.contenu}`, verifiable: false };
    }
    const v = d.fins?.schema === 'json' ? marcheJson(on) : on ? d.on ?? 'ON' : d.off ?? 'OFF';
    broker.publish(d.commandTopic, v); return { texte: `${d.name} → ${v}`, verifiable: Boolean(d.stateTopic || d.stateTopics?.length) };
  }
  let o: ReturnType<typeof ordreFin>;
  try { o = ordreFin(d, value); } catch (e) { throw e instanceof OrdreRefuse ? new Error(`${d.name} : ${e.message}`) : e; }
  if (!o) {
    // Toute autre valeur part telle quelle, comme avant (un mot que l'appareil connaît, un nombre qu'il n'annonce pas).
    if (!d.commandTopic) throw new Error(`${d.name} ne reçoit pas cet ordre : ${value}`);
    broker.publish(d.commandTopic, value); return { texte: `${d.name} → ${value}`, verifiable: false };
  }
  for (const e of o.envois) broker.publish(e.sujet, e.contenu);
  if (o.code !== 'marche') noterAttente(d.id, o.code, o.voulu, t);
  const vu = o.code === 'marche' ? (d.off ?? 'OFF') : typeof o.voulu === 'string' ? `${o.code} ${o.voulu}` : `${o.code} ${o.voulu} ${o.code === 'blanc' ? 'K' : o.code === 'consigne' ? d.fins?.consigne?.unite ?? '' : '%'}`.trim();
  return { texte: `${d.name} → ${vu}${o.verifiable ? '' : ' (sans retour : l\'appareil ne relit pas cette valeur, l\'ordre ne peut pas être vérifié)'}`, verifiable: o.verifiable };
}
/** L'ordre, rendu comme avant : son texte seulement. */
export function command(ctx: ModCtx, idOrName: string, value: string): string { return commander(idOrName, value, ctx?.now ? ctx.now().getTime() : Date.now()).texte; }

/**
 * Trouver un appareil du relais par son code, son nom exact, ou un bout de son nom. La même règle sert à l'ordre
 * (commander) et à l'accord (unlockRisk, et sensitive dans midgard.ts) : jamais un appareil pour l'un, un autre pour l'autre.
 */
export function trouverAppareil(idOrName: string): Device | undefined {
  const all = allDevices(), q = idOrName.toLowerCase();
  return all.find((x) => x.id === idOrName) ?? all.find((x) => x.name.toLowerCase() === q) ?? all.find((x) => x.name.toLowerCase().includes(q));
}
const PORTE = /garage|portail|porte|gate|door/i;
/** Un relais ou un bouton qui commande un portail, un garage, une gâche : l'allumer, c'est ouvrir. */
const PORTAIL = /garage|portail|gate|g[aâ]che|verrou|serrure|lock/i;
/** Ce qui ferme une serrure ; tout le reste l'ouvre (un mot inconnu, un message JSON forgé, une forme de l'appareil). */
export const FERME_SERRURE = /^(lock|locked|verrouill(e|é|er)|ferme|fermer|close)$/;
/** Ce qui ferme (ou arrête) un garage, un portail, une porte ; tout le reste peut l'ouvrir, même partiellement. */
export const FERME_OUVERTURE = /^(off|ferme|fermer|close|closed|stop|arret|arrêt|eteins|éteins|eteindre|éteindre|rentre|false|0+(?:[.,]0+)?\s*%?)$/;
/** Ce qui arme une alarme ; tout le reste la désarme. */
export const ARME = /^arm[a-z_]*$/;
/**
 * L'ouverture qu'un ordre ferait sur cet appareil du relais (déverrouiller, ouvrir, désarmer), ou undefined. Liste
 * fermée de ce qui est libre (fermer, verrouiller, armer, arrêter) : toute autre valeur — nombre, degrés, mot anglais,
 * message JSON, forme que l'appareil seul connaît — demande l'accord (relecture du lot 49).
 */
export function risqueOuverture(d: Pick<Device, 'kind' | 'name' | 'id'> | undefined, value: string): string | undefined {
  if (!d) return undefined;
  const v = value.trim().toLowerCase(), qui = `${d.name} ${d.id}`;
  if (d.kind === 'serrure' && !FERME_SERRURE.test(v)) return `déverrouiller ${d.name}`;
  if (d.kind === 'volet' && PORTE.test(qui) && !FERME_OUVERTURE.test(v)) return `ouvrir ${d.name}`;
  if ((d.kind === 'prise' || d.kind === 'bouton') && PORTAIL.test(qui) && !FERME_OUVERTURE.test(v)) return `ouvrir ${d.name}`;
  if (d.kind === 'alarm_control_panel' && !ARME.test(v)) return `désarmer ${d.name}`;
  return undefined;
}
/** Déverrouiller une serrure, ouvrir un garage / portail, désarmer une alarme : toujours avec ton accord (refus d'office sans toi). */
export function unlockRisk(idOrName: string, value: string): string | undefined {
  const r = risqueOuverture(trouverAppareil(idOrName), value);
  // Le texte commence par GRAVE_MAISON : Heimdall refuse alors d'office depuis une tâche automatique, un invité, un contenu extérieur.
  return r ? `${GRAVE_MAISON} : ${r}` : undefined;
}
export const appareils: Module = {
  id: 'appareils', name: 'Appareils', family: 'Maison',
  what: 'Tous les appareils de la maison dans un seul registre : lumières, prises, capteurs, volets, clims…',
  does: ['relais de messages intégré (Mercure) auquel les appareils se connectent', 'reconnaissance automatique des appareils qui s\'annoncent (passerelles Zigbee, Z-Wave, modules ESP, prises flashées Tasmota au format d\'aujourd\'hui)', 'en ligne ou hors ligne, su tout de suite', 'état, pile, qualité du signal, dernière nouvelle de chaque appareil', 'allumer, éteindre, régler', 'pièces et noms', 'mode appairage des passerelles Zigbee (60 s)', 'alerte pile faible et appareil muet depuis longtemps'],
  from: ['Zigbee2MQTT', 'Z-Wave JS UI', 'Mosquitto', 'OpenMQTTGateway', 'Matter Server'], upstream: ['Koenkk/zigbee2mqtt', 'zwave-js/zwave-js-ui', 'eclipse-mosquitto/mosquitto', '1technophile/OpenMQTTGateway', 'home-assistant-libs/python-matter-server'],
  modes: ['Mélissa · Zigbee', 'Néréide · Z-Wave', 'Atome · Matter', 'Ondine · radio 433 MHz et BLE', 'Mercure · messages'],
  words: ['appareil', 'appareils', 'lumiere', 'lumière', 'lampe', 'prise', 'capteur', 'zigbee', 'z-wave', 'zwave', 'mqtt', 'appairer', 'pile', 'allume', 'eteins', 'éteins', 'volet', 'clim'],
  actions: [
    { id: 'lister', label: 'Appareils', what: 'Tous les appareils et leur état', read: true, words: ['liste', 'appareils', 'etat des appareils'], run: (ctx) => ({ text: Object.values(devs(ctx)).map((d) => `- ${d.name} (${d.kind}${d.room ? `, ${d.room}` : ''}) : ${d.online === false ? 'hors ligne' : `${d.state ?? '?'}${d.unit ? ` ${d.unit}` : ''}`}`).join('\n') || 'Aucun appareil : branche une passerelle ou un module sur le relais.' }) },
    { id: 'commander', undo: (i) => { const inv = INVERSE[String(i.valeur ?? '').trim().toLowerCase()]; return inv ? { action: 'commander', input: { appareil: i.appareil, valeur: inv }, label: `remis sur « ${inv} »` } : undefined; }, label: 'Commander', what: 'Allumer, éteindre ou régler un appareil', params: [{ key: 'appareil', label: 'Appareil', kind: 'text', required: true }, { key: 'valeur', label: 'Valeur (on, off, nombre…)', kind: 'text', required: true }], grave: (i) => unlockRisk(s(i.appareil), s(i.valeur)), words: ['allume', 'eteins', 'éteins', 'ouvre', 'ferme', 'regle', 'règle'], run: (ctx, i) => ({ text: `✓ ${command(ctx, s(i.appareil), s(i.valeur))}` }) },
    { id: 'ranger', label: 'Nom et pièce', what: 'Renommer un appareil et choisir sa pièce', params: [{ key: 'appareil', label: 'Appareil', kind: 'text', required: true }, { key: 'nom', label: 'Nouveau nom', kind: 'text' }, { key: 'piece', label: 'Pièce', kind: 'text' }], run: (ctx, i) => { const all = devs(ctx), d = Object.values(all).find((x) => x.id === s(i.appareil) || x.name === s(i.appareil)); if (!d) throw new Error('introuvable'); if (s(i.nom)) d.name = s(i.nom); if (s(i.piece)) d.room = s(i.piece); ctx.saveSettings({ devices: all }); return { text: `✓ ${d.name}${d.room ? ` · ${d.room}` : ''}` }; } },
    { id: 'appairer', label: 'Appairer (60 s)', what: 'Ouvre l\'appairage des passerelles Zigbee pendant 60 s', words: ['appaire', 'appairer', 'appaire un appareil', 'nouvel appareil'], grave: () => 'ouvrir l\'appairage Zigbee pendant 60 s : un appareil nouveau peut rejoindre la maison', run: () => { if (!broker) throw new Error('relais arrêté'); broker.publish('zigbee2mqtt/bridge/request/permit_join', JSON.stringify({ value: true, time: 60 })); return { text: '📡 Appairage ouvert 60 s : mets ton appareil en mode appairage.' }; } },
    { id: 'publier', label: 'Envoyer un message', what: 'Message brut sur le relais (avancé)', params: [{ key: 'sujet', label: 'Sujet', kind: 'text', required: true }, { key: 'contenu', label: 'Contenu', kind: 'text', required: true }], run: (_ctx, i) => { if (!broker) throw new Error('relais arrêté'); broker.publish(s(i.sujet), s(i.contenu)); return { text: `✉ ${s(i.sujet)} ← ${s(i.contenu)}` }; } },
    { id: 'acces', label: 'Accès au relais', what: 'Adresse, port, identifiant et mot de passe pour brancher un appareil', run: (ctx) => ({ text: `Relais MQTT : port ${ctx.settings.port ?? 1883}, utilisateur « ${ctx.settings.user ?? 'odin'} ». Le mot de passe est dans le coffre d'Odin (MQTT_PASSWORD), visible dans Réglages → Coffre.` }) },
  ],
  async start(ctx) {
    appCtx = ctx;
    let pass = process.env.MQTT_PASSWORD;
    if (!pass) { pass = randomBytes(12).toString('base64url'); ctx.saveSettings({ generatedPass: pass }); }
    broker = new MqttBroker({ user: s(ctx.settings.user ?? 'odin'), pass });
    await broker.listen(Number(ctx.settings.port ?? 1883));
    broker.on('+/+/+/config', (m) => { const d = fromDiscovery(m.topic, m.payload.toString()); if (d) remember(ctx, d); });
    broker.on('+/+/+/+/config', (m) => { const d = fromDiscovery(m.topic, m.payload.toString()); if (d) remember(ctx, d); });
    // Modules Tasmota : annonce native (le micrologiciel d'aujourd'hui n'envoie plus l'ancien format).
    const tasmotas = new Map<string, TasmotaConfig>(), pendingSensors = new Map<string, string>();
    broker.on('tasmota/discovery/+/config', (m) => {
      const mac = m.topic.split('/')[2], c = parseTasmota(m.payload.toString()); if (!c) return;
      tasmotas.set(mac, c);
      for (const d of tasmotaDevices(c)) remember(ctx, d);
      const waiting = pendingSensors.get(mac); if (waiting) { pendingSensors.delete(mac); for (const d of tasmotaSensors(c, waiting)) remember(ctx, d); }
    });
    broker.on('tasmota/discovery/+/sensors', (m) => {
      const mac = m.topic.split('/')[2], c = tasmotas.get(mac);
      if (!c) { pendingSensors.set(mac, m.payload.toString()); return; }
      for (const d of tasmotaSensors(c, m.payload.toString())) remember(ctx, d);
    });
    broker.on('#', (m: Msg) => {
      for (const d of Object.values(devs(ctx))) {
        // En ligne / hors ligne (message de « dernière volonté » de l'appareil).
        if (d.availTopic === m.topic) {
          const online = m.payload.toString() === (d.onlineValue ?? 'online');
          if (d.online !== online) { d.online = online; dirty = true; ctx.emit('disponibilite', { appareil: d.name, id: d.id, en_ligne: online }); }
          continue;
        }
        // Les réglages fins (intensité, consigne, position…) : sur leurs propres sujets ou dans le message d'état.
        if (d.fins && rangerReglages(d, m.topic, m.payload.toString(), ctx.now().getTime())) {
          Object.assign(d, { lastSeen: ctx.now().toISOString(), online: true }); dirty = true;
          // Une clim sans sujet d'état : son état est son mode lu (chaud, froid, arrêt…), comme le format standard.
          if (d.kind === 'clim' && !d.stateTopic && typeof d.valeurs?.mode === 'string' && d.valeurs.mode !== d.state) {
            const was = d.state; d.state = d.valeurs.mode; ctx.emit('etat', { appareil: d.name, id: d.id, type: d.kind, pièce: d.room, avant: was ?? '', après: d.state });
          }
        }
        if (d.stateTopic !== m.topic && !d.stateTopics?.includes(m.topic)) continue;
        const r = readState(d, m.payload.toString()); if (!r) continue;
        const was = d.state;
        Object.assign(d, { state: r.state, attrs: r.attrs, lastSeen: ctx.now().toISOString(), online: true }, r.battery !== undefined ? { battery: r.battery } : {}, r.signal !== undefined ? { signal: r.signal } : {});
        dirty = true;
        // Relevé gardé dans le temps (capteurs seulement, nombres vrais seulement, un par minute au plus).
        garderReleve(d, r.state, ctx.now().getTime());
        if (was !== r.state) ctx.emit('etat', { appareil: d.name, id: d.id, type: d.kind, pièce: d.room, avant: was ?? '', après: r.state });
      }
    });
    // États reçus : écrits sur le disque toutes les 10 s au plus (et une dernière fois à l'arrêt).
    flush = () => { if (!dirty) return; dirty = false; try { ctx.saveSettings({ devices: devs(ctx) }); } catch { /* dossier disparu (arrêt en cours) : rien à garder */ } };
    saver = setInterval(flush, 10_000); saver.unref();
  },
  stop() { if (saver) clearInterval(saver); saver = undefined; flush?.(); flush = undefined; broker?.close(); broker = undefined; },
  view(ctx) {
    const all = Object.values(devs(ctx)), nets = [...new Set(all.map((d) => d.network))];
    return {
      subtitle: `${all.length} appareil(s) · relais ${broker ? `en marche (port ${ctx.settings.port ?? 1883}, ${broker.connected().length} connexion(s))` : 'arrêté'}`,
      tabs: ['Tous', ...nets, 'Mercure · messages'],
      kpis: [{ label: 'Appareils', value: String(all.length) }, { label: 'Piles faibles', value: String(all.filter((d) => (d.battery ?? 100) < 20).length), tone: all.some((d) => (d.battery ?? 100) < 20) ? 'attention' : 'bon' }, { label: 'Muets depuis 24 h', value: String(all.filter((d) => d.lastSeen && Date.now() - Date.parse(d.lastSeen) > 86_400_000).length) }, { label: 'Hors ligne', value: String(all.filter((d) => d.online === false).length), tone: all.some((d) => d.online === false) ? 'attention' : 'bon' }, { label: 'Connexions au relais', value: String(broker?.connected().length ?? 0) }],
      sections: [{ kind: 'table', title: 'Appareils', columns: ['Appareil', 'Type', 'Pièce', 'Réseau', 'État', 'Pile', 'Signal', 'Dernière nouvelle'], empty: 'Aucun appareil : branche une passerelle ou un module sur le relais (voir « Accès au relais »).', rows: all.map((d) => ({ cells: [d.name, d.kind, d.room, d.network, d.online === false ? 'hors ligne' : `${d.state ?? '?'}${d.unit ? ` ${d.unit}` : ''}`, d.battery !== undefined ? `${d.battery} %` : '—', d.signal !== undefined ? String(d.signal) : '—', d.lastSeen ? new Date(d.lastSeen).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—'], tone: d.online === false ? 'mauvais' : (d.battery ?? 100) < 20 ? 'attention' : undefined, actions: d.commandTopic ? [{ action: 'commander', label: 'Allumer', input: { appareil: d.id, valeur: 'on' } }, { action: 'commander', label: 'Éteindre', input: { appareil: d.id, valeur: 'off' } }] : [] })) }],
      side: [{ kind: 'log', title: 'Mercure · derniers messages', lines: [...(broker?.retained.values() ?? [])].slice(-12).map((m) => `${m.topic} ${m.payload.toString().slice(0, 60)}`) }, { kind: 'form', title: 'Nom et pièce', action: 'ranger', submit: 'Enregistrer', params: appareils.actions.find((a) => a.id === 'ranger')?.params ?? [] }],
    };
  },
  watch: { every: 3600, run(ctx) {
    for (const d of Object.values(devs(ctx))) {
      if ((d.battery ?? 100) < 15) ctx.alert({ level: 'moyenne', title: `Pile faible : ${d.name} (${d.battery} %)`, key: `bat:${d.id}` });
      if (d.lastSeen && Date.now() - Date.parse(d.lastSeen) > 2 * 86_400_000 && d.kind !== 'bouton') ctx.alert({ level: 'info', title: `${d.name} ne donne plus de nouvelles`, key: `mute:${d.id}` });
    }
  } },
};
