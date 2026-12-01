// Ariane : les paquets réseau, lus en entier et décodés couche par couche (voir ran-dissect.ts).
// Deux portées : une machine (son adresse IP) ou tout le réseau. Points de capture :
// - la machine d'Odin (tout ce qui passe par sa carte réseau) ;
// - chaque machine où Odin a un accès (Réglages → Droits et machines), par SSH : tout son trafic. Un hôte
//   Proxmox voit ainsi tout ce qu'échangent ses machines virtuelles ; un routeur Linux, tout le réseau.
// Sur un réseau avec switch ou box, une machine sans point de capture n'est vue que dans ses échanges avec un
// point de capture et dans ce qu'elle diffuse — l'interface le dit. Pause : plus aucune lecture ; « Lis les
// paquets » : la lecture reprend. Les paquets sont gardés 7 jours (250 000 au plus), avec leur contenu brut
// (4 ko au plus par paquet), en fichiers dans ~/.odin/memoire/paquets/ (jamais de base de données), sur la machine d'Odin seulement.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { isIP } from 'node:net';
import { appendFileSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Shelf, type Table } from '../muninn/tables.ts';
import { askpassScript, listMachines, sshArgs, withAdmin, type Machine } from '../machines/access.ts';
import { PcapReader, decode, hexdump, isBroadcast, isPrivate, type Decoded, type Layer } from './ran-dissect.ts';
import { filtre } from './ran-filtre.ts';
import { correspond, type Regle } from './ran-regles.ts';

export interface Packet { id: number; at: number; src: string; dst: string; sport?: number; dport?: number; proto: string; app: string; site: string; len: number; info: string; way: string; origin: string }
export interface PacketDetail extends Packet { layers: Layer[]; hex: string; story: string }
export type Scope = string; // « réseau » ou une adresse IP
export const NETWORK = 'réseau';

// ---------- Historique ----------
interface PkRow { id: number; at: number; src: string; dst: string; sport: number | null; dport: number | null; proto: string; app: string; site: string; len: number; info: string; way: string; origin: string; l4?: string; fl?: number; ja3?: string; [k: string]: unknown }
/** Une alerte levée par une règle de détection sur un paquet gardé. */
export interface HitRow { id: number; at: number; pk: number; sid: number; rev: number; msg: string; classtype: string; priority: number; src: string; dst: string; sport: number | null; dport: number | null; proto: string; [k: string]: unknown }
interface NameRow { ip: string; name: string; at: number; [k: string]: unknown }
interface SeenRow { dev: string; kind: string; val: string; first: number; [k: string]: unknown }
/** L'heure de confiance du ménage (voir `prune`) : une seule ligne. */
interface ClockRow { k: string; conf: number; vu: number; [k2: string]: unknown }
// En mémoire vive : la forme courte des paquets. Le détail (couches, contenu brut) est écrit à part, par lots
// de 1 000 paquets (detail-<lot>.jsonl), et relu seulement quand on ouvre un paquet.
let pk: Table<PkRow> | undefined, names: Table<NameRow> | undefined, seen: Table<SeenRow> | undefined, hits: Table<HitRow> | undefined, clock: Table<ClockRow> | undefined, dbHome = '', dir = '';
function store(home: string): { pk: Table<PkRow>; names: Table<NameRow>; seen: Table<SeenRow>; hits: Table<HitRow>; clock: Table<ClockRow> } {
  if (pk && names && seen && hits && clock && dbHome === home) return { pk, names, seen, hits, clock };
  dbHome = home; dir = join(home, 'memoire', 'paquets');
  // L'ancien historique SQLite (ran.db) n'est plus lu : ce ne sont que des paquets des 7 derniers jours.
  for (const f of ['ran.db', 'ran.db-wal', 'ran.db-shm']) rmSync(join(home, f), { force: true });
  const shelf = new Shelf(dir);
  pk = shelf.table<PkRow>('pk', (r) => r.id); names = shelf.table<NameRow>('names', (r) => r.ip);
  // Ce que chaque appareil a déjà fait (pays, services) : gardé longtemps, petit.
  seen = shelf.table<SeenRow>('seen', (r) => `${r.dev}|${r.kind}|${r.val}`);
  hits = shelf.table<HitRow>('alertes', (r) => r.id);
  clock = shelf.table<ClockRow>('horloge', (r) => r.k);
  return { pk, names, seen, hits, clock };
}
export const KEEP_DAYS = 7, KEEP_MAX = 250_000, RAW_MAX = 4096, HITS_MAX = 20_000;
// Les règles de détection en service (lues par l'appli : les siennes et celles que le propriétaire a ajoutées).
let rules: Regle[] = [];
export function setRules(list: Regle[]): void { rules = list; }
export const rulesCount = () => rules.length;
/**
 * Plafond de temps des règles : 200 ms au plus par lot de paquets gardés. Au-delà, les paquets suivants du lot sont gardés
 * sans être contrôlés (la capture ne ralentit jamais), et ils sont comptés : l'appli le dit.
 */
export const REGLES_MS_MAX = 200;
let nonControles = 0;
export const paquetsNonControles = () => nonControles;
// « threshold: type limit » d'une règle : au plus N alertes par période, comptées par adresse (ou pour la règle). La période
// suit l'heure des paquets ; une heure qui recule recommence la période (une alerte de trop plutôt qu'une perdue). Bornée :
// au-delà de 50 000 compteurs, tout recommence (même règle : une alerte de trop, jamais une mémoire qui enfle).
const limites = new Map<string, { debut: number; n: number }>();
let tues = 0;
/** Les alertes tues par « une alerte au plus par période » depuis le démarrage. */
export const alertesTues = () => tues;
function laisser(g: Regle, p: { at: number; src: string; dst: string }): boolean {
  const l = g.limite!; const qui = l.suivi === 'src' ? p.src : l.suivi === 'dst' ? p.dst : l.suivi === 'deux' ? `${p.src}|${p.dst}` : '';
  const k = `${g.sid}|${qui}`, e = limites.get(k);
  if (!e || p.at < e.debut || p.at >= e.debut + l.ms) { if (!e && limites.size >= 50_000) limites.clear(); limites.set(k, { debut: p.at, n: 1 }); return true; }
  if (e.n < l.n) { e.n++; return true; }
  tues++; return false;
}
export const currentRules = (): readonly Regle[] => rules;
const lot = (id: number) => join(dir, `detail-${Math.floor(id / 1000)}.jsonl`);
const row = (r: PkRow): Packet => ({ id: r.id, at: r.at, src: r.src ?? '', dst: r.dst ?? '', sport: r.sport == null ? undefined : r.sport, dport: r.dport == null ? undefined : r.dport, proto: r.proto ?? '', app: r.app ?? '', site: r.site ?? '', len: r.len ?? 0, info: r.info ?? '', way: r.way ?? '', origin: r.origin ?? '' });

/** Garde des paquets décodés ; rend leur forme courte (avec leur numéro). */
export function save(home: string, list: Array<Decoded & { origin: string }>): Packet[] {
  if (!list.length) return [];
  const d = store(home), now = Date.now(), t0 = performance.now();
  const out: Packet[] = [];
  for (const p of list) {
    for (const [ip, name] of p.names) if (isIP(ip) && name && name.length < 200) d.names.put({ ip, name, at: now });
    // Le site d'un paquet vers Internet : son nom appris plus tôt (réponse DNS, SNI) quand il ne le porte pas
    if (!p.site) { const far = !isPrivate(p.dst) && !isBroadcast(p.dst) ? p.dst : !isPrivate(p.src) ? p.src : ''; if (far) p.site = d.names.get(far)?.name ?? ''; }
    const r = d.pk.insert({ at: p.at, src: p.src, dst: p.dst, sport: p.sport ?? null, dport: p.dport ?? null, proto: p.proto, app: p.app, site: p.site, len: p.len, info: p.info, way: p.way, origin: p.origin, ...(p.l4 ? { l4: p.l4 } : {}), ...(p.flags != null ? { fl: p.flags } : {}), ...(p.ja3 ? { ja3: p.ja3 } : {}) });
    appendFileSync(lot(r.id), `${JSON.stringify({ id: r.id, story: p.story ?? '', layers: p.layers, raw: Buffer.from(p.raw.subarray(0, RAW_MAX)).toString('base64'), ...(p.link != null ? { link: p.link } : {}) })}\n`);
    // Les règles de détection : sur le paquet entier, avant que son contenu ne soit coupé à 4 ko.
    const aTemps = rules.length > 0 && performance.now() - t0 < REGLES_MS_MAX; if (rules.length && !aTemps) nonControles++;
    for (const g of aTemps ? correspond(p, rules) : []) {
      if (g.limite && !laisser(g, p)) continue; // « threshold: type limit » : répétition tue (comptée)
      d.hits.insert({ at: p.at, pk: r.id, sid: g.sid, rev: g.rev, msg: g.msg, classtype: g.classtype, priority: g.priority, src: p.src, dst: p.dst, sport: p.sport ?? null, dport: p.dport ?? null, proto: p.proto });
      if (d.hits.size > HITS_MAX) { let cut = Infinity; for (const y of d.hits.values()) if (y.id < cut) cut = y.id; cut += 1000; d.hits.deleteWhere((x) => x.id < cut); d.hits.compact(); }
    }
    out.push(row(r));
  }
  return out;
}
function dropLots(minId: number): void {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) { const m = /^detail-(\d+)\.jsonl$/.exec(f); if (m && (Number(m[1]) + 1) * 1000 <= minId) rmSync(join(dir, f), { force: true }); }
}
/**
 * Le ménage : 7 jours et 250 000 paquets au plus. Une horloge fausse n'efface rien : l'âge se compte depuis une « heure de
 * confiance » gardée sur le disque, qui n'avance que des pas normaux de l'horloge (entre deux ménages : de 0 à 2 jours).
 * Une heure qui recule, ou qui saute de plus de 2 jours en avant (ou Odin arrêté plus de 2 jours), ne la fait pas avancer :
 * rien n'est effacé de plus, les paquets restent seulement un peu plus longtemps. En marche normale, même sans nouveau
 * paquet (lecture en pause), l'heure de confiance avance et les vieux paquets partent bien.
 */
export const PAS_MAX = 2 * 864e5;
export function prune(home: string, now = Date.now()): number {
  const d = store(home), h = d.clock.get('ref');
  let conf: number;
  if (!h) { let newest = 0; for (const r of d.pk.values()) if (r.at > newest) newest = r.at; conf = Math.min(now, newest || now); }
  else { const pas = now - h.vu; conf = pas >= 0 && pas <= PAS_MAX ? h.conf + pas : h.conf; }
  d.clock.put({ k: 'ref', conf, vu: now });
  const ref = conf;
  let n = d.pk.deleteWhere((r) => r.at < ref - KEEP_DAYS * 864e5);
  d.hits.deleteWhere((r) => r.at < ref - KEEP_DAYS * 864e5);
  const c = d.pk.size;
  if (c > KEEP_MAX) { const cut = d.pk.all().map((r) => r.id).sort((a, b) => a - b)[c - KEEP_MAX - 1]; n += d.pk.deleteWhere((r) => r.id <= cut); }
  d.names.deleteWhere((r) => r.at < ref - 30 * 864e5);
  if (n) { d.pk.compact(); d.names.compact(); d.hits.compact(); let min = Infinity; for (const r of d.pk.values()) if (r.id < min) min = r.id; dropLots(min); }
  return n;
}
/** Le filtre d'affichage (voir ran-filtre.ts) ; un mot seul reste une recherche simple. Un filtre faux ne laisse rien passer. */
function filter(ip: string | undefined, q: string, since?: number, peer?: string): ((r: PkRow) => boolean) & { erreur?: string } {
  const f = filtre(q);
  const out = (r: PkRow) => (!ip || r.src === ip || r.dst === ip) && (!peer || r.src === peer || r.dst === peer) && (!since || r.at >= since) && f.test(r);
  return Object.assign(out, f.erreur ? { erreur: f.erreur } : {});
}
const count = <K>(rows: PkRow[], key: (r: PkRow) => K) => { const g = new Map<K, { n: number; bytes: number }>(); for (const r of rows) { const k = key(r), x = g.get(k) ?? { n: 0, bytes: 0 }; x.n++; x.bytes += r.len ?? 0; g.set(k, x); } return g; };
/** Les paquets gardés (d'une machine, ou de tout le réseau), les plus récents d'abord, avec quelques chiffres. */
export function history(home: string, ip: string | undefined, o: { limit?: number; q?: string; since?: number; peer?: string } = {}) {
  const d = store(home), lim = Math.min(2000, Math.max(1, o.limit ?? 300));
  const ft = filter(ip, o.q ?? '', o.since, o.peer), rows = d.pk.filter(ft);
  const packets = [...rows].sort((a, b) => b.id - a.id).slice(0, lim).map(row);
  const ats = rows.map((r) => r.at);
  const apps = [...count(rows, (r) => r.app || r.proto)].map(([app, x]) => ({ app, n: x.n, bytes: x.bytes })).sort((a, b) => b.n - a.n).slice(0, 15);
  const sites = [...count(rows.filter((r) => r.site !== ''), (r) => r.site)].map(([site, x]) => ({ site, n: x.n, bytes: x.bytes })).sort((a, b) => b.n - a.n).slice(0, 20);
  return { packets, total: rows.length, bytes: rows.reduce((s, r) => s + (r.len ?? 0), 0), first: ats.length ? ats.reduce((a, b) => (b < a ? b : a)) : undefined, last: ats.length ? ats.reduce((a, b) => (b > a ? b : a)) : undefined, apps, sites, ...(ft.erreur ? { filterError: ft.erreur } : {}) };
}
/** Un paquet en entier : ses couches (OSI), son contenu brut et ce qui se passe. */
export function packet(home: string, id: number): PacketDetail | undefined {
  const r = store(home).pk.get(id);
  if (!r) return undefined;
  let det: { story?: string; layers?: Layer[]; raw?: string } = {};
  try { for (const line of readFileSync(lot(id), 'utf8').split('\n')) { if (line.startsWith(`{"id":${id},`)) { det = JSON.parse(line); break; } } } catch { /* détail perdu */ }
  return { ...row(r), layers: det.layers ?? [], story: det.story ?? '', hex: hexdump(new Uint8Array(Buffer.from(det.raw ?? '', 'base64'))) };
}
/** Qui parle à qui : une ligne par sens (de → vers), avec ses applis, ses sites, ses paquets et ses octets. */
export function flows(home: string, ip: string | undefined, o: { since?: number; q?: string } = {}) {
  const d = store(home);
  const g = new Map<string, { src: string; dst: string; n: number; bytes: number; last: number; apps: Set<string>; site: string }>();
  const ft = filter(ip, o.q ?? '', o.since ?? Date.now() - 24 * 3600e3);
  for (const r of d.pk.filter(ft)) {
    const k = `${r.src}\u0000${r.dst}`, x = g.get(k) ?? { src: r.src, dst: r.dst, n: 0, bytes: 0, last: 0, apps: new Set<string>(), site: '' };
    x.n++; x.bytes += r.len ?? 0; x.last = Math.max(x.last, r.at); x.apps.add(r.app || r.proto); if ((r.site ?? '') > x.site) x.site = r.site; g.set(k, x);
  }
  const list = [...g.values()].sort((a, b) => b.n - a.n).slice(0, 600);
  const hosts = [...new Set(list.flatMap((x) => [x.src, x.dst]))].filter(Boolean);
  const nm = new Map<string, string>();
  for (const h of hosts) { const n = d.names.get(h)?.name; if (n) nm.set(h, n); }
  return { flows: list.map((x) => ({ src: x.src, dst: x.dst, n: x.n, bytes: x.bytes, last: x.last, apps: [...x.apps].filter(Boolean).slice(0, 6), site: x.site })), names: Object.fromEntries(nm), ...(ft.erreur ? { filterError: ft.erreur } : {}) };
}
// ---------- Trafic en direct ----------
/** Le sens d'un paquet vu de la maison : sortant (maison → Internet), entrant (Internet → maison) ou local. */
export const dirOf = (src: string, dst: string): 'sortant' | 'entrant' | 'local' => (isPrivate(src) && !isPrivate(dst) && !isBroadcast(dst) ? 'sortant' : !isPrivate(src) && isPrivate(dst) ? 'entrant' : 'local');
const appOf = (r: PkRow) => r.app || r.proto;
/** Le débit par tranche de temps (octets entrants, sortants, locaux). */
export function throughput(home: string, o: { since: number; bucketMs: number; ip?: string; until?: number }): Array<{ t: number; entrant: number; sortant: number; local: number }> {
  const d = store(home), until = o.until ?? Date.now(), n = Math.max(1, Math.min(720, Math.ceil((until - o.since) / o.bucketMs)));
  const out = Array.from({ length: n }, (_, i) => ({ t: o.since + i * o.bucketMs, entrant: 0, sortant: 0, local: 0 }));
  for (const r of d.pk.values()) { if (r.at < o.since || r.at >= until || (o.ip && r.src !== o.ip && r.dst !== o.ip)) continue; const i = Math.min(n - 1, Math.floor((r.at - o.since) / o.bucketMs)); out[i][dirOf(r.src, r.dst)] += r.len; }
  return out;
}
/** Les appareils de la maison : envoyé, reçu, paquets, applis, pairs d'Internet. */
export function devices(home: string, since: number) {
  const d = store(home), m = new Map<string, { ip: string; sent: number; recv: number; n: number; apps: Map<string, number>; peers: Map<string, number>; last: number }>();
  const get = (ip: string) => { let x = m.get(ip); if (!x) m.set(ip, x = { ip, sent: 0, recv: 0, n: 0, apps: new Map(), peers: new Map(), last: 0 }); return x; };
  for (const r of d.pk.values()) {
    if (r.at < since) continue;
    for (const [ip, me, other] of [[r.src, 'sent', r.dst], [r.dst, 'recv', r.src]] as const) {
      if (!isPrivate(ip) || isBroadcast(ip)) continue;
      const x = get(ip), a = appOf(r); x[me] += r.len; x.n++; x.last = Math.max(x.last, r.at); x.apps.set(a, (x.apps.get(a) ?? 0) + r.len);
      if (!isPrivate(other) && !isBroadcast(other)) x.peers.set(other, (x.peers.get(other) ?? 0) + r.len);
    }
  }
  return [...m.values()].map((x) => ({ ip: x.ip, name: d.names.get(x.ip)?.name ?? '', sent: x.sent, recv: x.recv, n: x.n, last: x.last,
    apps: [...x.apps].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k), peers: [...x.peers].sort((a, b) => b[1] - a[1]).slice(0, 50) }))
    .sort((a, b) => b.sent + b.recv - (a.sent + a.recv));
}
/** Les échanges avec Internet depuis `since` : (appareil, adresse, appli, site, octets) pour pays et nouveautés. */
export function external(home: string, since: number): Array<{ dev: string; far: string; app: string; site: string; bytes: number }> {
  const g = new Map<string, { dev: string; far: string; app: string; site: string; bytes: number }>();
  for (const r of store(home).pk.values()) {
    if (r.at < since) continue; const w = dirOf(r.src, r.dst); if (w === 'local') continue;
    const dev = w === 'sortant' ? r.src : r.dst, far = w === 'sortant' ? r.dst : r.src, app = appOf(r), site = r.site ?? '', k = `${r.src}|${r.dst}|${app}|${site}`;
    const x = g.get(k); if (x) x.bytes += r.len; else g.set(k, { dev, far, app, site, bytes: r.len });
  }
  return [...g.values()];
}
/** Retient ce qu'un appareil a déjà fait ; rend true la première fois (pays, service…). */
export function firstSeen(home: string, dev: string, kind: string, val: string, now = Date.now()): boolean {
  const t = store(home).seen; if (t.has(`${dev}|${kind}|${val}`)) return false; t.put({ dev, kind, val, first: now }); return true;
}
/** Depuis quand on connaît cet appareil (première chose retenue). */
export function knownSince(home: string, dev: string): number | undefined { let f: number | undefined; for (const r of store(home).seen.values()) if (r.dev === dev && (f === undefined || r.first < f)) f = r.first; return f; }
export function recentFirsts(home: string, since: number): Array<{ dev: string; kind: string; val: string; first: number }> {
  return store(home).seen.filter((r) => r.first >= since).sort((a, b) => b.first - a.first).slice(0, 40).map(({ dev, kind, val, first }) => ({ dev, kind, val, first }));
}

export function clear(home: string, ip?: string): number {
  const d = store(home);
  const n = d.pk.deleteWhere((r) => !ip || r.src === ip || r.dst === ip);
  d.pk.compact(); if (!ip) dropLots(Infinity);
  return n;
}

// ---------- Capture ----------
export interface Source { label: string; machine?: Machine }
interface Session { scope: Scope; procs: Array<{ src: Source; proc?: ChildProcess; error?: string; count: number }>; listeners: Set<(p: Packet[]) => void>; status: Set<(s: string) => void>; recording: boolean; buf: Array<Decoded & { origin: string }>; until: number; seen: Map<string, number>; dropped: number }
const sessions = new Map<Scope, Session>();
let paused = false;
const MAX_PER_SECOND = 400;
let ownPort = 0;
/** Port de l'interface web d'Odin : ses propres échanges avec le navigateur ne sont jamais capturés (sinon le direct se capturerait lui-même). */
export function setOwnPort(p: number): void { ownPort = p; }

/** Machine du coffre qui correspond à cette adresse (ou à ce nom). */
export function machineFor(home: string, ip: string, hostname?: string): Machine | undefined {
  const hosts = new Set([ip, hostname, hostname?.replace(/\.(local|lan|home|box)$/i, '')].filter(Boolean).map((x) => String(x).toLowerCase()));
  return listMachines(home).find((m) => hosts.has(m.host.toLowerCase().replace(/^\[|\]$/g, '')));
}
/** Points de capture d'une portée : la machine elle-même si Odin y a accès, sinon Odin ; tout le réseau : Odin + chaque machine accessible. */
export function sourcesFor(home: string, scope: Scope, hostname?: string): Source[] {
  if (scope === NETWORK) return [{ label: 'Odin' }, ...listMachines(home).map((m) => ({ label: m.label, machine: m }))];
  const m = machineFor(home, scope, hostname);
  return m ? [{ label: m.label, machine: m }] : [{ label: 'Odin' }];
}
export const hasTcpdump = () => process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v tcpdump || [ -x /usr/sbin/tcpdump ] || [ -x /usr/bin/tcpdump ]'], { stdio: 'ignore' }).status === 0;
export function problem(err: string): string | undefined {
  if (/not found|introuvable|No such file|command not found/i.test(err)) return 'tcpdump n\'est pas installé. Sur la machine : « sudo apt install tcpdump » (Debian, Ubuntu, Proxmox) ou « sudo dnf install tcpdump ».';
  if (/password is required|a terminal is required|sudo: a password|Sorry, try again|not in the sudoers/i.test(err)) return 'Il faut les droits administrateur pour lire les paquets. Réglages → Droits et machines.';
  if (/Operation not permitted|permission/i.test(err)) return 'La capture des paquets demande les droits administrateur (ou la capacité « cap_net_raw » dans un conteneur).';
  if (/Permission denied \(publickey|Connection refused|timed out|Could not resolve|No route/i.test(err)) return `Connexion SSH impossible : ${err.trim().split('\n').pop()}`;
  return undefined;
}
/** Filtre tcpdump : la portée, sans les échanges de l'interface d'Odin avec le navigateur. */
export function bpf(scope: Scope): string {
  const parts: string[] = [];
  if (scope !== NETWORK) parts.push(`host ${scope}`);
  if (ownPort) parts.push(`not tcp port ${ownPort}`);
  return parts.join(' and ');
}

function launch(home: string, scope: Scope, src: Source): ChildProcess {
  const args = `-U -w - -s 0 -nn -i any`;
  const filt = bpf(scope);
  if (src.machine) {
    const m = src.machine;
    // Sur la machine : sans la connexion SSH de la capture elle-même
    const ssh = `not (host \${SSH_CLIENT%% *} and tcp port \${SSH_CLIENT##* })`;
    const cmd = `F="${filt}"; F="\${F:+($F) and }${ssh}"; exec sudo -S -p '' tcpdump ${args} "$F"`;
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (m.password) Object.assign(env, { SSH_ASKPASS: askpassScript(home), SSH_ASKPASS_REQUIRE: 'force', DISPLAY: env.DISPLAY || ':0', ODIN_ASKPASS_SECRET: m.password });
    const p = spawn('ssh', sshArgs(home, m, ['-T']).concat(cmd), { env, stdio: ['pipe', 'pipe', 'pipe'] });
    const pw = m.sudoPassword ?? m.password; p.stdin.end(pw ? `${pw}\n` : '');
    return p;
  }
  const w = withAdmin(`sudo tcpdump ${args}${filt ? ` '${filt}'` : ''}`, home);
  return spawn('sh', ['-c', `exec ${w.command}`], { env: { ...process.env, ...w.env }, stdio: ['ignore', 'pipe', 'pipe'] });
}
function begin(home: string, s: Session, slot: Session['procs'][number]): void {
  if (paused) return;
  const p = launch(home, s.scope, slot.src); slot.proc = p; slot.error = undefined;
  const reader = new PcapReader(slot.src.label);
  let second = 0, inSecond = 0, err = '';
  p.stdout?.on('data', (d: Buffer) => {
    let list: Decoded[] = [];
    try { list = reader.push(d); } catch (e) { err += (e as Error).message; p.kill('SIGTERM'); return; }
    for (const pk of list) {
      const sec = Math.floor(pk.at / 1000); if (sec !== second) { second = sec; inSecond = 0; }
      if (++inSecond > MAX_PER_SECOND) { s.dropped++; continue; }
      // Un même paquet vu par deux points de capture (Odin et l'hôte Proxmox, par exemple) n'est gardé qu'une fois
      const k = `${pk.src}|${pk.dst}|${pk.sport}|${pk.dport}|${pk.len}|${Buffer.from(pk.raw.subarray(Math.max(0, pk.raw.length - 24))).toString('base64')}`;
      const was = s.seen.get(k); if (was && pk.at - was < 1500) continue; s.seen.set(k, pk.at);
      if (s.scope !== NETWORK && pk.src !== s.scope && pk.dst !== s.scope && pk.proto !== 'ARP') continue;
      slot.count++; s.buf.push(Object.assign(pk, { origin: slot.src.label }));
    }
    if (s.seen.size > 20000) s.seen.clear();
  });
  p.stderr?.on('data', (d: Buffer) => { const t = d.toString(); if (!/listening on|verbose output suppressed|data link type|packets? (captured|received|dropped)/.test(t)) err = `${err}${t}`.slice(-2000); });
  p.on('error', (e) => { err += e.message; });
  p.on('close', (code) => {
    if (slot.proc !== p) return;
    slot.proc = undefined;
    if (code && slot.count === 0) { slot.error = problem(err) ?? (err.trim().split('\n').slice(-2).join(' ') || `tcpdump s'est arrêté (code ${code})`); for (const f of s.status) f(`${slot.src.label} : ${slot.error}`); }
    if (sessions.get(s.scope) === s && !paused && (s.recording || s.listeners.size) && !slot.error) setTimeout(() => { if (sessions.get(s.scope) === s && !slot.proc && !paused) begin(home, s, slot); }, 10_000);
  });
}
function flush(home: string, s: Session): void {
  if (!s.buf.length) return;
  const b = s.buf; s.buf = [];
  let saved: Packet[] = [];
  try { saved = save(home, b); } catch { saved = b.map((p, i) => ({ id: -i - 1, at: p.at, src: p.src, dst: p.dst, sport: p.sport, dport: p.dport, proto: p.proto, app: p.app, site: p.site, len: p.len, info: p.info, way: p.way, origin: p.origin })); }
  for (const f of s.listeners) { try { f(saved); } catch { /* écouteur fermé */ } }
}

/** Démarre (ou rejoint) la lecture d'une portée : une adresse IP, ou NETWORK pour tout le réseau. */
export function capture(home: string, scope: Scope, o: { hostname?: string; onPackets?: (p: Packet[]) => void; onStatus?: (s: string) => void; recording?: boolean; maxMs?: number } = {}) {
  if (scope !== NETWORK && !isIP(scope)) throw new Error('adresse IP invalide');
  let s = sessions.get(scope);
  if (!s) {
    const srcs = sourcesFor(home, scope, o.hostname);
    s = { scope, procs: srcs.map((src) => ({ src, count: 0 })), listeners: new Set(), status: new Set(), recording: false, buf: [], until: 0, seen: new Map(), dropped: 0 };
    sessions.set(scope, s);
    for (const slot of s.procs) { if (!slot.src.machine && !hasTcpdump()) slot.error = problem('tcpdump: command not found'); else begin(home, s, slot); }
  }
  const sess = s;
  if (o.recording) sess.recording = true;
  const fn = o.onPackets, st = o.onStatus;
  if (fn) sess.listeners.add(fn); if (st) sess.status.add(st);
  sess.until = Math.max(sess.until, Date.now() + (o.maxMs ?? 30 * 60_000));
  const all = sess.procs.every((x) => x.error);
  const stop = () => {
    if (fn) sess.listeners.delete(fn); if (st) sess.status.delete(st);
    if (!sess.listeners.size && !sess.recording) end(sess);
  };
  return { scope, sources: sess.procs.map((x) => ({ label: x.src.label, machine: Boolean(x.src.machine), error: x.error ?? null })), paused, stop, error: all ? sess.procs.map((x) => x.error).filter(Boolean).join(' · ') : undefined };
}
function end(s: Session): void { for (const x of s.procs) { const p = x.proc; x.proc = undefined; p?.kill('SIGTERM'); } if (sessions.get(s.scope) === s) sessions.delete(s.scope); }
export function stopRecording(scope: Scope): void { const s = sessions.get(scope); if (!s) return; s.recording = false; if (!s.listeners.size) end(s); }
/** Pause : plus aucun paquet n'est lu (captures arrêtées). Reprise : les lectures en cours redémarrent. */
export function setPaused(home: string, on: boolean): void {
  paused = on;
  for (const s of sessions.values()) {
    if (on) { for (const x of s.procs) { const p = x.proc; x.proc = undefined; p?.kill('SIGTERM'); } for (const f of s.status) f('En pause : Ariane ne lit plus les paquets.'); }
    else { for (const x of s.procs) if (!x.proc && !x.error) begin(home, s, x); for (const f of s.status) f('Lecture reprise.'); }
  }
}
export const isPaused = () => paused;
export function state(scope: Scope) {
  const s = sessions.get(scope);
  return { paused, live: Boolean(s && s.listeners.size), recording: Boolean(s?.recording), dropped: s?.dropped ?? 0, sources: s ? s.procs.map((x) => ({ label: x.src.label, machine: Boolean(x.src.machine), on: Boolean(x.proc), count: x.count, error: x.error ?? null })) : [] };
}
let timer: NodeJS.Timeout | undefined;
export function startPump(home: string): void {
  if (timer) return;
  let n = 0;
  timer = setInterval(() => {
    for (const s of [...sessions.values()]) {
      flush(home, s);
      if (!s.recording && s.listeners.size && Date.now() > s.until) { for (const f of s.status) f('Lecture arrêtée au bout de 30 minutes : relance-la si besoin.'); s.listeners.clear(); end(s); }
    }
    if (++n % 7200 === 1) { try { prune(home); } catch { /* base indisponible */ } }
  }, 500);
  timer.unref?.();
}
export function stopAll(): void { for (const s of [...sessions.values()]) end(s); if (timer) clearInterval(timer); timer = undefined; }
/** Arrêt d'Odin (ou de l'appli) : plus de lecture, et la base des paquets est fermée (Windows ne supprime pas un fichier ouvert). */
export function shutdown(): void { limites.clear(); tues = 0; stopAll(); pk = undefined; names = undefined; seen = undefined; hits = undefined; clock = undefined; dbHome = ''; }

// ---------- Analyse : suivre une conversation, statistiques, journaux par protocole, anomalies, fichier de capture ----------
interface Detail { id: number; story?: string; layers?: Layer[]; raw?: string; link?: number }
/** Le détail gardé de plusieurs paquets (un fichier de lot lu une seule fois). Au plus 20 000. */
function details(ids: number[]): Map<number, Detail> {
  const out = new Map<number, Detail>(), par = new Map<number, Set<number>>();
  for (const id of ids.slice(0, 20_000)) { const l = Math.floor(id / 1000); let s = par.get(l); if (!s) par.set(l, s = new Set()); s.add(id); }
  for (const [l, want] of par) {
    let txt = ''; try { txt = readFileSync(join(dir, `detail-${l}.jsonl`), 'utf8'); } catch { continue; }
    for (const line of txt.split('\n')) {
      const m = /^\{"id":(\d{1,12}),/.exec(line); if (!m || !want.has(Number(m[1]))) continue;
      try { out.set(Number(m[1]), JSON.parse(line) as Detail); } catch { /* ligne abîmée */ }
    }
  }
  return out;
}
const LINKS = [276, 113, 1, 101, 0];
/** Relit une trame gardée ; le type de lien est gardé depuis ce lot, sinon il est retrouvé (celui qui redonne les mêmes adresses). */
function relire(r: PkRow, det: Detail | undefined): { d: Decoded; link: number } | undefined {
  if (!det?.raw) return undefined;
  const raw = new Uint8Array(Buffer.from(det.raw, 'base64'));
  for (const link of det.link != null ? [det.link] : LINKS) {
    try { const d = decode(raw, link, r.at, r.len); if (d.src === r.src && d.dst === r.dst) return { d, link }; } catch { /* trame abîmée */ }
  }
  return undefined;
}
const SYN = (r: PkRow) => (r.fl != null ? (r.fl & 2) !== 0 && (r.fl & 16) === 0 : /^Ouverture de connexion(?! acceptée)/.test(r.info ?? ''));
const l4Row = (r: PkRow) => r.l4 || (['TCP', 'TLS', 'HTTP', 'SSH', 'Texte'].includes(r.proto) ? 'TCP' : r.sport != null ? 'UDP' : '');

/** Suivre une conversation (TCP ou UDP) : ce que chaque côté a envoyé, dans l'ordre. Le contenu est celui gardé (4 ko par paquet au plus). */
export function stream(home: string, id: number, o: { max?: number; octetsMax?: number } = {}) {
  const d = store(home), r0 = d.pk.get(id);
  if (!r0) return { error: 'Paquet introuvable (effacé ou trop ancien).' };
  if (r0.sport == null || r0.dport == null) return { error: 'Ce paquet n\'appartient pas à une conversation TCP ou UDP.' };
  const t = l4Row(r0), same = (r: PkRow) => l4Row(r) === t && ((r.src === r0.src && r.sport === r0.sport && r.dst === r0.dst && r.dport === r0.dport) || (r.src === r0.dst && r.sport === r0.dport && r.dst === r0.src && r.dport === r0.sport));
  const rows = d.pk.filter(same).sort((a, b) => a.id - b.id).slice(0, Math.min(20_000, o.max ?? 2000)), plafond = Math.min(32 * 1024 * 1024, o.octetsMax ?? 512 * 1024);
  const syn = rows.find(SYN), c = syn ?? rows[0];
  const client = { ip: c.src, port: c.sport as number }, serveur = { ip: c.dst, port: c.dport as number };
  const dets = details(rows.map((r) => r.id)), vus = new Set<string>();
  // seq : le numéro TCP du premier octet ; vrai : la longueur transportée (plus grande que `octets` quand le paquet n'a été gardé qu'en partie).
  const segments: Array<{ id: number; at: number; cote: 'client' | 'serveur'; octets: number; b64: string; coupe: boolean; seq?: number; vrai: number }> = [];
  let total = 0, coupes = 0, illisibles = 0;
  for (const r of rows) {
    const x = relire(r, dets.get(r.id)); if (!x) { illisibles++; continue; }
    const { d: p } = x; if (p.plAt == null || !p.plLen) continue;
    const cote = r.src === client.ip && r.sport === client.port ? 'client' : 'serveur';
    if (t === 'TCP' && p.seq != null) { const k = `${cote}|${p.seq}|${p.plLen}`; if (vus.has(k)) continue; vus.add(k); } // renvoi : gardé une fois
    const pl = p.raw.subarray(p.plAt, p.plAt + p.plLen), coupe = r.len > p.raw.length;
    if (coupe) coupes++;
    if (total + pl.length > plafond) break;
    total += pl.length; segments.push({ id: r.id, at: r.at, cote, octets: pl.length, b64: Buffer.from(pl).toString('base64'), coupe, ...(p.seq != null ? { seq: p.seq } : {}), vrai: p.plLen });
  }
  return { transport: t, client, serveur, paquets: rows.length, ids: rows.map((r) => r.id), segments, total, coupes, illisibles };
}

/** Statistiques : hiérarchie des protocoles, conversations, extrémités (sur la période et le filtre donnés). */
export function stats(home: string, ip: string | undefined, o: { since?: number; q?: string } = {}) {
  const d = store(home), ft = filter(ip, o.q ?? '', o.since), rows = d.pk.filter(ft);
  const tot = { n: rows.length, bytes: rows.reduce((s, r) => s + (r.len ?? 0), 0) };
  // Hiérarchie : réseau (IPv4, IPv6, ARP) → transport (TCP, UDP, ICMP) → appli.
  const arbre = new Map<string, { chemin: string[]; n: number; bytes: number }>();
  const add = (chemin: string[], len: number) => { const k = chemin.join('>'); const x = arbre.get(k) ?? { chemin, n: 0, bytes: 0 }; x.n++; x.bytes += len; arbre.set(k, x); };
  for (const r of rows) {
    const l3 = r.proto === 'ARP' ? 'ARP' : r.src.includes(':') ? 'IPv6' : 'IPv4', l4 = l4Row(r) || (r.proto === 'ICMP' || r.proto === 'ICMPv6' ? r.proto : '');
    add([l3], r.len); if (l4 && l3 !== 'ARP') { add([l3, l4], r.len); const app = r.proto !== l4 ? r.proto : ''; if (app) add([l3, l4, app], r.len); }
  }
  const hierarchie = [...arbre.values()].sort((a, b) => a.chemin.join('>').localeCompare(b.chemin.join('>'))).map((x) => ({ niveau: x.chemin.length - 1, nom: x.chemin[x.chemin.length - 1], paquets: x.n, octets: x.bytes, part: tot.n ? Math.round((x.n / tot.n) * 1000) / 10 : 0 }));
  const conv = (ports: boolean) => {
    const g = new Map<string, { a: string; pa: number | null; b: string; pb: number | null; t: string; ab: number; abB: number; ba: number; baB: number; debut: number; fin: number }>();
    for (const r of rows) {
      const t = l4Row(r); if (ports && !t) continue;
      const one = `${r.src}|${ports ? r.sport : ''}`, two = `${r.dst}|${ports ? r.dport : ''}`, fwd = one <= two;
      const k = `${t}|${fwd ? one : two}|${fwd ? two : one}`;
      const x = g.get(k) ?? { a: fwd ? r.src : r.dst, pa: ports ? (fwd ? r.sport : r.dport) : null, b: fwd ? r.dst : r.src, pb: ports ? (fwd ? r.dport : r.sport) : null, t: ports ? t : '', ab: 0, abB: 0, ba: 0, baB: 0, debut: r.at, fin: r.at };
      if (fwd) { x.ab++; x.abB += r.len; } else { x.ba++; x.baB += r.len; } x.debut = Math.min(x.debut, r.at); x.fin = Math.max(x.fin, r.at); g.set(k, x);
    }
    return [...g.values()].sort((p, q) => q.abB + q.baB - p.abB - p.baB).slice(0, 300).map((x) => ({ a: x.a, portA: x.pa, b: x.b, portB: x.pb, transport: x.t, paquets: x.ab + x.ba, octets: x.abB + x.baB, aVersB: x.ab, octetsAVersB: x.abB, bVersA: x.ba, octetsBVersA: x.baB, debut: x.debut, duree: (x.fin - x.debut) / 1000 }));
  };
  const ext = new Map<string, { ip: string; n: number; bytes: number; tx: number; rx: number }>();
  for (const r of rows) for (const [a, me] of [[r.src, 'tx'], [r.dst, 'rx']] as const) { const x = ext.get(a) ?? { ip: a, n: 0, bytes: 0, tx: 0, rx: 0 }; x.n++; x.bytes += r.len; x[me] += r.len; ext.set(a, x); }
  const extremites = [...ext.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 300).map((x) => ({ ip: x.ip, nom: d.names.get(x.ip)?.name ?? '', paquets: x.n, octets: x.bytes, emis: x.tx, recus: x.rx }));
  return { total: tot, hierarchie, conversationsIP: conv(false), conversations: conv(true), extremites, ...(ft.erreur ? { filterError: ft.erreur } : {}) };
}

export const JOURNAUX = ['dns', 'http', 'tls', 'ssh', 'alertes'] as const;
export type Journal = typeof JOURNAUX[number];
/** Les journaux par protocole : une ligne par question DNS, requête web, début de connexion chiffrée, connexion SSH. */
export function journal(home: string, kind: Journal, o: { since?: number; ip?: string; limit?: number } = {}) {
  const d = store(home), lim = Math.min(1000, Math.max(1, o.limit ?? 300)), since = o.since ?? 0;
  const pour = (r: { src: string; dst: string; at: number }) => r.at >= since && (!o.ip || r.src === o.ip || r.dst === o.ip);
  if (kind === 'alertes') return d.hits.filter(pour).sort((a, b) => b.id - a.id).slice(0, lim).map((h) => ({ id: h.id, at: h.at, paquet: h.pk, sid: h.sid, rev: h.rev, msg: h.msg, classe: h.classtype, priorite: h.priority, src: h.src, sport: h.sport, dst: h.dst, dport: h.dport, proto: h.proto }));
  const garde: Record<Exclude<Journal, 'alertes'>, (r: PkRow) => boolean> = {
    dns: (r) => r.proto === 'DNS' || r.proto === 'mDNS' || r.proto === 'LLMNR', http: (r) => r.proto === 'HTTP', tls: (r) => r.proto === 'TLS' && (Boolean(r.ja3) || /^Début/.test(r.info ?? '')), ssh: (r) => r.proto === 'SSH',
  };
  return d.pk.filter((r) => garde[kind](r) && pour(r)).sort((a, b) => b.id - a.id).slice(0, lim).map((r) => {
    const base = { at: r.at, paquet: r.id, src: r.src, sport: r.sport, dst: r.dst, dport: r.dport };
    if (kind === 'dns') { const rep = /^Réponse \S+ : /.test(r.info); return { ...base, sorte: rep ? 'réponse' : 'question', nom: r.site, reponse: rep ? r.info.replace(/^Réponse \S+ : [^→(]*/, '').replace(/^→ /, '').trim() : '' }; }
    if (kind === 'http') { const m = /^(\S+) (.*)$/.exec(r.info ?? ''); const rep = (r.info ?? '').startsWith('Réponse'); return { ...base, sorte: rep ? 'réponse' : 'requête', methode: rep ? '' : m?.[1] ?? '', hote: r.site, ligne: r.info }; }
    if (kind === 'tls') return { ...base, site: r.site, ja3: r.ja3 ?? '' };
    return { ...base, logiciel: (r.info ?? '').replace(/^SSH : /, '') };
  });
}

/** Une alerte des règles, par son numéro : ce qu'Odin a lu dans le paquet (jamais un texte venu de la page). */
export function alerte(home: string, id: number): HitRow | undefined { return Number.isSafeInteger(id) && id > 0 ? store(home).hits.get(id) : undefined; }
/**
 * Les conversations web en clair (TCP, au moins un paquet HTTP) de la période : le numéro d'un de leurs paquets, les plus
 * récentes d'abord, 200 au plus.
 */
export function conversationsWeb(home: string, o: { since?: number; ip?: string; max?: number } = {}): number[] {
  const d = store(home), vues = new Map<string, { id: number; last: number }>();
  for (const r of d.pk.values()) {
    if (r.proto !== 'HTTP' || r.sport == null || r.dport == null || (o.since && r.at < o.since) || (o.ip && r.src !== o.ip && r.dst !== o.ip)) continue;
    const a = `${r.src}|${r.sport}`, b = `${r.dst}|${r.dport}`, k = a < b ? `${a}|${b}` : `${b}|${a}`, x = vues.get(k);
    if (!x) vues.set(k, { id: r.id, last: r.id }); else if (r.id > x.last) x.last = r.id;
  }
  return [...vues.values()].sort((p, q) => q.last - p.last).slice(0, Math.min(200, o.max ?? 200)).map((x) => x.id);
}

/**
 * Les anomalies : un balayage (une machine qui frappe à beaucoup de portes en peu de temps) et une balise (une machine
 * de la maison qui rappelle le même serveur d'Internet à intervalle régulier, comme un logiciel piloté à distance).
 */
export function anomalies(home: string, now = Date.now(), o: { scanPortes?: number; baliseMin?: number } = {}) {
  const d = store(home), out: Array<{ sorte: 'balayage de ports' | 'balayage du réseau' | 'balise'; src: string; dst: string; detail: string; n: number; debut: number; fin: number }> = [];
  const seuil = o.scanPortes ?? 25, depuis = now - 10 * 60e3;
  const parSrc = new Map<string, PkRow[]>();
  for (const r of d.pk.values()) if (r.at >= depuis && r.at <= now && l4Row(r) === 'TCP' && SYN(r)) { const l = parSrc.get(r.src) ?? []; l.push(r); parSrc.set(r.src, l); }
  for (const [src, l] of parSrc) {
    const portsPar = new Map<string, Set<number>>(), hotesPar = new Map<number, Set<string>>();
    for (const r of l) { (portsPar.get(r.dst) ?? portsPar.set(r.dst, new Set()).get(r.dst)!).add(r.dport ?? -1); (hotesPar.get(r.dport ?? -1) ?? hotesPar.set(r.dport ?? -1, new Set()).get(r.dport ?? -1)!).add(r.dst); }
    let debut = Infinity, fin = 0; for (const r of l) { if (r.at < debut) debut = r.at; if (r.at > fin) fin = r.at; }
    for (const [dst, ps] of portsPar) if (ps.size >= seuil) out.push({ sorte: 'balayage de ports', src, dst, detail: `${ps.size} portes essayées en 10 minutes`, n: ps.size, debut, fin });
    for (const [port, hs] of hotesPar) if (hs.size >= seuil) out.push({ sorte: 'balayage du réseau', src, dst: `port ${port}`, detail: `${hs.size} machines essayées sur le port ${port} en 10 minutes`, n: hs.size, debut, fin });
  }
  // Balise : 8 ouvertures au moins sur 6 h, entre 10 s et 1 h d'écart, presque toujours le même écart (variation < 15 %).
  const paires = new Map<string, number[]>();
  for (const r of d.pk.values()) if (r.at >= now - 6 * 3600e3 && r.at <= now && SYN(r) && isPrivate(r.src) && !isPrivate(r.dst) && !isBroadcast(r.dst)) { const k = `${r.src}|${r.dst}`; const l = paires.get(k) ?? []; if (l.length < 2000) l.push(r.at); paires.set(k, l); }
  for (const [k, ts] of paires) {
    if (ts.length < (o.baliseMin ?? 8)) continue;
    ts.sort((a, b) => a - b); const gaps = ts.slice(1).map((t, i) => t - ts[i]);
    const moy = gaps.reduce((a, b) => a + b, 0) / gaps.length; if (moy < 10e3 || moy > 3600e3) continue;
    const ec = Math.sqrt(gaps.reduce((a, b) => a + (b - moy) ** 2, 0) / gaps.length);
    if (ec / moy < 0.15) { const [src, dst] = k.split('|'); out.push({ sorte: 'balise', src, dst, detail: `${ts.length} connexions, une toutes les ${Math.round(moy / 1000)} s environ`, n: ts.length, debut: ts[0], fin: ts[ts.length - 1] }); }
  }
  return out.slice(0, 50);
}

/** L'en-tête de liaison à retirer pour ne garder que le paquet IP (quand les types de lien se mélangent). */
function sansLiaison(raw: Uint8Array, link: number): Uint8Array | undefined {
  if (link === 1) { if (raw.length < 14) return undefined; const t = (raw[12] << 8) | raw[13]; const o = t === 0x8100 ? 18 : 14; const tt = t === 0x8100 ? (raw[16] << 8) | raw[17] : t; return tt === 0x0800 || tt === 0x86dd ? raw.subarray(o) : undefined; }
  if (link === 113) { const t = (raw[14] << 8) | raw[15]; return t === 0x0800 || t === 0x86dd ? raw.subarray(16) : undefined; }
  if (link === 276) { const t = (raw[0] << 8) | raw[1]; return t === 0x0800 || t === 0x86dd ? raw.subarray(20) : undefined; }
  if (link === 0) return raw.subarray(4);
  return raw;
}
export const EXPORT_MAX = 20_000;
/**
 * Un fichier de capture (.pcap, lisible par tout analyseur de paquets) des paquets gardés choisis par la période et le
 * filtre. Le contenu de chaque paquet est celui gardé (4 ko au plus) : la taille d'origine reste écrite.
 */
export function exportPcap(home: string, ip: string | undefined, o: { since?: number; q?: string; ids?: number[]; octetsMax?: number } = {}) {
  const d = store(home), ft = filter(ip, o.q ?? '', o.since);
  if (ft.erreur) return { error: `Filtre : ${ft.erreur}` };
  const want = o.ids ? new Set(o.ids) : undefined;
  const rows = d.pk.filter((r) => (want ? want.has(r.id) : ft(r))).sort((a, b) => a.id - b.id).slice(-EXPORT_MAX);
  const dets = details(rows.map((r) => r.id));
  const frames: Array<{ r: PkRow; raw: Uint8Array; link: number }> = []; let perdus = 0;
  for (const r of rows) { const x = relire(r, dets.get(r.id)); if (x) frames.push({ r, raw: x.d.raw, link: x.link }); else perdus++; }
  const links = new Set(frames.map((f) => f.link)), seul = links.size === 1 ? [...links][0] : 101;
  const parts: Buffer[] = [], g = Buffer.alloc(24);
  g.writeUInt32LE(0xa1b2c3d4, 0); g.writeUInt16LE(2, 4); g.writeUInt16LE(4, 6); g.writeUInt32LE(RAW_MAX, 16); g.writeUInt32LE(seul, 20); parts.push(g);
  let sansIP = 0;
  const recs: Array<{ h: Buffer; raw: Uint8Array; at: number }> = [];
  for (const f of frames) {
    const raw = seul === 101 && links.size > 1 ? sansLiaison(f.raw, f.link) : f.raw; if (!raw) { sansIP++; continue; }
    const h = Buffer.alloc(16); h.writeUInt32LE(Math.floor(f.r.at / 1000), 0); h.writeUInt32LE((f.r.at % 1000) * 1000, 4); h.writeUInt32LE(raw.length, 8); h.writeUInt32LE(Math.max(raw.length, f.r.len - (f.raw.length - raw.length)), 12);
    recs.push({ h, raw, at: f.r.at });
  }
  // Au-delà de `octetsMax` : seuls les paquets les plus récents qui tiennent sont gardés (comptés depuis la fin).
  let debut = 0, taille = 24;
  if (o.octetsMax != null) { debut = recs.length; while (debut > 0 && taille + 16 + recs[debut - 1].raw.length <= o.octetsMax) { debut--; taille += 16 + recs[debut].raw.length; } }
  for (let i = debut; i < recs.length; i++) parts.push(recs[i].h, Buffer.from(recs[i].raw));
  return { buf: Buffer.concat(parts), n: recs.length - debut, link: seul, perdus, sansIP, coupe: rows.length >= EXPORT_MAX, laisses: debut, depuis: debut < recs.length ? recs[debut].at : undefined };
}
