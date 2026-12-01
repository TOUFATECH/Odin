// Ariane : la détection par RÈGLES sur les paquets lus (alerte par signature). Le format est le format public des
// règles de détection d'intrusion : « action protocole source port -> destination port (options;) ».
// Odin en lit une partie, et le dit : une règle qui emploie un mot qu'Odin ne sait pas appliquer (expression pcre,
// suivi d'état « flowbits », tests d'octets…) est ÉCARTÉE et comptée, jamais appliquée à moitié (une règle appliquée
// à moitié lèverait de fausses alertes). Ce qui est lu : msg, content (texte et |octets hex|), nocase, depth, offset,
// dsize, sid, rev, classtype, priority, et les options sans effet sur la correspondance (reference, metadata,
// fast_pattern). « flow » (sens et état de la connexion) est lu sans être appliqué : la règle peut alors répondre un
// peu plus large que prévu, jamais plus étroit.
// Bornes : 2 Mo de règles, 5 000 règles (pour le jeu public téléchargé : 8 Mo et 20 000), 16 contenus par règle, 512 octets
// par contenu ; une ligne de 8 000 caractères au plus. Rien ne s'emballe : pas d'expression régulière construite d'après une
// règle. « threshold: type limit » (au plus N alertes par période, par adresse source, destination ou pour la règle) est
// APPLIQUÉ quand l'alerte est rangée (ran.ts) : une adresse qui frappe à chaque paquet ne noie pas les autres alertes ; les
// alertes tues sont comptées et dites. Les autres « threshold » (alerter seulement au-delà d'un nombre) changent la
// correspondance : règle écartée.
// Les actions « drop », « reject » : lues comme « alert » (Odin ne bloque rien en ligne : il prévient).

import { isIP } from 'node:net';
import type { Decoded } from './ran-dissect.ts';
import { isBroadcast, isPrivate } from './ran-dissect.ts';

export interface Contenu { octets: Buffer; nocase: boolean; negatif: boolean; depth?: number; offset?: number }
export interface Regle {
  sid: number; rev: number; msg: string; action: string; proto: string; classtype: string; priority: number;
  src: Adresses; sport: Ports; dst: Adresses; dport: Ports; deuxSens: boolean;
  contenus: Contenu[]; dsize?: { op: string; a: number; b?: number }; texte: string;
  /** « threshold: type limit » : au plus `n` alertes par `ms`, comptées par adresse source, destination, les deux, ou pour la règle. */
  limite?: { suivi: 'src' | 'dst' | 'deux' | 'regle'; n: number; ms: number };
}
/** « type limit, track by_src, count 1, seconds 60 » (dans n'importe quel ordre) → la limite ; une erreur si illisible. */
function limite(v: string): NonNullable<Regle['limite']> {
  const champs = new Map<string, string>();
  for (const morceau of v.split(',').slice(0, 8)) { const [k, x] = morceau.trim().split(/\s+/); if (k && x) champs.set(k.toLowerCase(), x.toLowerCase()); }
  const suivi = new Map([['by_src', 'src'], ['by_dst', 'dst'], ['by_both', 'deux'], ['by_rule', 'regle']] as const).get(champs.get('track') as 'by_src');
  const n = Number(champs.get('count')), sec = Number(champs.get('seconds'));
  if (champs.get('type') !== 'limit' || !suivi || !Number.isInteger(n) || n < 1 || n > 1_000_000 || !Number.isInteger(sec) || sec < 1 || sec > 30 * 86_400) throw new Error('« threshold » illisible');
  return { suivi, n, ms: sec * 1000 };
}
type Adresses = { tout: boolean; non: boolean; liste: Array<{ var?: 'HOME' | 'EXT'; net?: [bigint, number, number]; non?: boolean }> };
type Ports = { tout: boolean; non: boolean; liste: Array<[number, number]> };

export const REGLES_MAX = 5000, TAILLE_MAX = 2 * 1024 * 1024, CONTENUS_MAX = 16, CONTENU_MAX = 512;
/** Les bornes d'un fichier de règles : celles d'un fichier ajouté par le propriétaire, ou plus larges (le jeu public). */
export interface Bornes { regles: number; taille: number }
/** Les mots qui changent la correspondance et qu'Odin ne sait pas appliquer : la règle est écartée. */
const NON_PRIS = new Set(['pcre', 'flowbits', 'byte_test', 'byte_jump', 'byte_extract', 'byte_math', 'isdataat', 'within', 'distance', 'threshold', 'detection_filter', 'xbits', 'lua', 'luajit', 'dataset', 'datarep', 'iprep', 'base64_decode', 'base64_data', 'flowint', 'stream_size', 'app-layer-event', 'pkt_data', 'file_data', 'http.uri', 'http_uri', 'http.header', 'http_header', 'http.method', 'http_method', 'http.host', 'http_host', 'http.user_agent', 'http_user_agent', 'http.cookie', 'http_cookie', 'http.request_body', 'http_client_body', 'http.response_body', 'http_server_body', 'http.stat_code', 'http_stat_code', 'tls.sni', 'tls_sni', 'dns.query', 'dns_query', 'ja3.hash', 'ja3_hash', 'tls.cert_subject', 'urilen', 'ssl_state', 'ssl_version', 'icode', 'itype', 'ttl', 'flags', 'tag', 'filestore', 'filemagic', 'filename', 'fileext', 'filemd5', 'filesha256', 'bsize', 'startswith', 'endswith', 'xor', 'ip_proto', 'id', 'seq', 'ack', 'window', 'sameip', 'fragbits', 'fragoffset', 'tos', 'ipopts', 'rawbytes', 'uricontent', 'replace']);
/** Options sans effet sur la correspondance : lues et ignorées. */
const SANS_EFFET = new Set(['reference', 'metadata', 'gid', 'target', 'noalert', 'msg', 'sid', 'rev', 'classtype', 'priority', 'content', 'nocase', 'depth', 'offset', 'dsize', 'fast_pattern', 'flow']);
const PROTOS = new Set(['ip', 'tcp', 'udp', 'icmp', 'http', 'tls', 'ssl', 'dns', 'ssh', 'dhcp', 'ntp', 'ftp', 'smtp', 'any', 'pkthdr']);
const ACTIONS = new Set(['alert', 'drop', 'reject', 'rejectsrc', 'rejectdst', 'rejectboth', 'pass']);

const ipNum = (a: string): [bigint, number] | undefined => {
  if (isIP(a) === 4) return [a.split('.').reduce((n, x) => (n << 8n) + BigInt(Number(x)), 0n), 32];
  if (isIP(a) === 6) {
    const [h, t] = a.split('::'); const g = (x?: string) => (x ? x.split(':') : []);
    const parts = t === undefined ? g(h) : [...g(h), ...Array(8 - g(h).length - g(t).length).fill('0'), ...g(t)];
    if (parts.length !== 8) return undefined;
    return [parts.reduce((n, x) => (n << 16n) + BigInt(parseInt(x || '0', 16)), 0n), 128];
  }
  return undefined;
};
function adresses(t: string, prof = 0): Adresses {
  if (prof > 4) throw new Error('liste d\'adresses trop imbriquée');
  let non = false; if (t.startsWith('!')) { non = true; t = t.slice(1); }
  if (t === 'any') return { tout: true, non, liste: [] };
  const items = t.startsWith('[') && t.endsWith(']') ? t.slice(1, -1).split(',') : [t];
  if (items.length > 64) throw new Error('liste d\'adresses trop longue');
  const liste: Adresses['liste'] = [];
  for (let x of items) {
    x = x.trim(); let n = false; if (x.startsWith('!')) { n = true; x = x.slice(1); }
    if (x === '$HOME_NET' || x === '$HTTP_SERVERS' || x === '$SMTP_SERVERS' || x === '$DNS_SERVERS' || x === '$SQL_SERVERS' || x === '$TELNET_SERVERS') { liste.push({ var: 'HOME', non: n }); continue; }
    if (x === '$EXTERNAL_NET') { liste.push({ var: 'EXT', non: n }); continue; }
    if (x === 'any') { liste.push({ net: [0n, 0, 0], non: n }); continue; }
    const [a, m] = x.split('/'); const v = ipNum(a); if (!v) throw new Error(`adresse illisible « ${x.slice(0, 40)} »`);
    const bits = m === undefined ? v[1] : Number(m); if (!Number.isInteger(bits) || bits < 0 || bits > v[1]) throw new Error('masque illisible');
    liste.push({ net: [v[0] >> BigInt(v[1] - bits), bits, v[1]], non: n });
  }
  return { tout: false, non, liste };
}
function ports(t: string): Ports {
  let non = false; if (t.startsWith('!')) { non = true; t = t.slice(1); }
  if (t === 'any') return { tout: true, non, liste: [] };
  const items = t.startsWith('[') && t.endsWith(']') ? t.slice(1, -1).split(',') : [t];
  if (items.length > 64) throw new Error('liste de ports trop longue');
  const liste: Array<[number, number]> = [];
  for (const x0 of items) {
    const x = x0.trim(); if (x.startsWith('$')) { liste.push([0, 65535]); continue; } // une variable de ports : tous
    if (x.startsWith('!')) throw new Error('port nié dans une liste : non pris');
    const [a, b] = x.split(':'); const lo = a === '' ? 0 : Number(a), hi = b === undefined ? lo : b === '' ? 65535 : Number(b);
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > 65535 || lo > hi) throw new Error(`port illisible « ${x.slice(0, 20)} »`);
    liste.push([lo, hi]);
  }
  return { tout: false, non, liste };
}
/** « abc|0d 0a|def » → octets. */
function contenu(v: string): Buffer {
  const out: number[] = []; let hex = false, h = '';
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (c === '|') { if (hex && h.trim()) throw new Error('octets hexadécimaux illisibles'); hex = !hex; h = ''; continue; }
    if (hex) { if (c === ' ') continue; h += c; if (h.length === 2) { const n = parseInt(h, 16); if (Number.isNaN(n)) throw new Error('octets hexadécimaux illisibles'); out.push(n); h = ''; } continue; }
    if (c === '\\' && i + 1 < v.length) { out.push(v.charCodeAt(++i) & 0xff); continue; }
    for (const b of Buffer.from(c, 'utf8')) out.push(b);
    if (out.length > CONTENU_MAX) throw new Error(`contenu de plus de ${CONTENU_MAX} octets`);
  }
  if (hex) throw new Error('« | » non fermé');
  if (out.length > CONTENU_MAX) throw new Error(`contenu de plus de ${CONTENU_MAX} octets`); // octets hexadécimaux et échappés compris
  return Buffer.from(out);
}
/** Découpe les options « mot:valeur; mot; » en tenant compte des guillemets. */
function options(t: string): Array<[string, string]> {
  const out: Array<[string, string]> = []; let k = '', v = '', dansV = false, guill = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (guill) { if (c === '\\' && i + 1 < t.length) { v += c + t[++i]; continue; } if (c === '"') guill = false; v += c; continue; }
    if (c === '"') { guill = true; v += c; continue; }
    if (c === ';') { if (k.trim()) out.push([k.trim().toLowerCase(), v.trim()]); k = ''; v = ''; dansV = false; if (out.length > 200) throw new Error('trop d\'options'); continue; }
    if (c === ':' && !dansV) { dansV = true; continue; }
    if (dansV) v += c; else k += c;
  }
  if (k.trim()) out.push([k.trim().toLowerCase(), v.trim()]);
  return out;
}
const sansGuillemets = (v: string) => (v.startsWith('"') && v.endsWith('"') && v.length >= 2 ? v.slice(1, -1) : v);

/** Une règle ; lève une erreur qui dit pourquoi elle est écartée. */
export function lireRegle(ligne: string): Regle {
  const t = ligne.trim(); if (t.length > 8000) throw new Error('règle trop longue');
  const p = t.indexOf('('); if (p < 0 || !t.endsWith(')')) throw new Error('il manque les options entre parenthèses');
  const tete = t.slice(0, p).trim().split(/\s+/);
  if (tete.length !== 7) throw new Error('en-tête : action protocole source port -> destination port');
  const [action, proto, sa, sp, dir, da, dp] = tete;
  if (!ACTIONS.has(action)) throw new Error(`action inconnue « ${action.slice(0, 20)} »`);
  if (!PROTOS.has(proto)) throw new Error(`protocole non pris « ${proto.slice(0, 20)} »`);
  if (dir !== '->' && dir !== '<>') throw new Error('sens : « -> » ou « <> »');
  const r: Regle = { sid: 0, rev: 1, msg: '', action, proto, classtype: '', priority: 3, src: adresses(sa), sport: ports(sp), dst: adresses(da), dport: ports(dp), deuxSens: dir === '<>', contenus: [], texte: t };
  for (const [k, v] of options(t.slice(p + 1, -1))) {
    // « type limit » ne change pas la correspondance : il tait les répétitions (appliqué quand l'alerte est rangée).
    if (k === 'threshold' && /^type\s+limit\s*,/i.test(v)) { r.limite = limite(v); continue; }
    if (k === 'threshold') throw new Error('« threshold » (sauf « type limit ») n\'est pas pris par Odin');
    if (NON_PRIS.has(k)) throw new Error(`« ${k} » n'est pas pris par Odin`);
    if (!SANS_EFFET.has(k)) throw new Error(`« ${k.slice(0, 30)} » inconnu`);
    const der = r.contenus[r.contenus.length - 1];
    if (k === 'msg') r.msg = sansGuillemets(v).slice(0, 300);
    else if (k === 'sid') r.sid = Number(v) || 0;
    else if (k === 'rev') r.rev = Number(v) || 1;
    else if (k === 'classtype') r.classtype = v.slice(0, 60);
    else if (k === 'priority') r.priority = Math.min(255, Math.max(1, Number(v) || 3));
    else if (k === 'content') {
      if (r.contenus.length >= CONTENUS_MAX) throw new Error('trop de contenus');
      const neg = v.startsWith('!'); r.contenus.push({ octets: contenu(sansGuillemets(neg ? v.slice(1).trim() : v)), nocase: false, negatif: neg });
    } else if (k === 'nocase') { if (!der) throw new Error('nocase sans contenu'); der.nocase = true; }
    else if (k === 'depth' || k === 'offset') { if (!der) throw new Error(`${k} sans contenu`); const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`${k} illisible`); der[k] = n; }
    else if (k === 'dsize') {
      const x = v.replace(/ /g, '').slice(0, 20), deux = /^(\d{1,5})<>(\d{1,5})$/.exec(x), un = /^([<>!]?)(\d{1,5})$/.exec(x);
      if (deux) r.dsize = { op: '<>', a: Number(deux[1]), b: Number(deux[2]) }; else if (un) r.dsize = { op: un[1] || '=', a: Number(un[2]) }; else throw new Error('dsize illisible');
    }
  }
  if (!r.sid) throw new Error('règle sans numéro (sid)');
  if (!r.msg) r.msg = `règle ${r.sid}`;
  return r;
}
/** Un fichier de règles : les règles lues, et celles écartées (avec la raison, les 20 premières). */
export function lireRegles(texte: string, bornes: Bornes = { regles: REGLES_MAX, taille: TAILLE_MAX }): { regles: Regle[]; ecartees: number; raisons: Array<{ ligne: number; raison: string }>; enTrop: number } {
  if (texte.length > bornes.taille) throw new Error(`fichier de règles de plus de ${bornes.taille / 1024 / 1024} Mo`);
  const regles: Regle[] = [], raisons: Array<{ ligne: number; raison: string }> = []; let ecartees = 0, enTrop = 0;
  const lignes = texte.split('\n'); let suite = '', debut = 0;
  for (let i = 0; i < lignes.length; i++) {
    let l = lignes[i].replace(/\r$/, ''); if (!suite) debut = i + 1;
    if (l.endsWith('\\')) { suite += l.slice(0, -1); continue; }
    l = (suite + l).trim(); suite = '';
    if (!l || l.startsWith('#')) continue;
    if (regles.length >= bornes.regles) { ecartees++; enTrop++; continue; } // au-delà de la borne : écartée, comptée à part
    try { const r = lireRegle(l); if (r.action !== 'pass') regles.push(r); } catch (e) { ecartees++; if (raisons.length < 20) raisons.push({ ligne: debut, raison: (e as Error).message }); }
  }
  if (enTrop && raisons.length < 21) raisons.push({ ligne: 0, raison: `${enTrop} règle(s) au-delà de ${bornes.regles} : non lues` });
  return { regles, ecartees, raisons, enTrop };
}

// ---------- Correspondance ----------
// Coût : ce qui ne dépend que du paquet (adresses en nombres, contenu en minuscules) est calculé une seule fois par
// paquet, jamais une fois par règle ; les listes d'adresses sont triées (oui / non) une fois, à la lecture de la règle.
type IpInfo = { v: [bigint, number] | undefined; maison: boolean; dehors: boolean };
const infoIp = (ip: string): IpInfo => { const m = isPrivate(ip) || isBroadcast(ip); return { v: ipNum(ip), maison: m, dehors: !isPrivate(ip) && !isBroadcast(ip) }; };
const tri = new WeakMap<Adresses, { pos: Adresses['liste']; neg: Adresses['liste'] }>();
const dans = (ip: IpInfo, a: Adresses): boolean => {
  if (a.tout) return !a.non;
  const v = ip.v;
  const un = (x: Adresses['liste'][number]) => {
    const r = x.var === 'HOME' ? ip.maison : x.var === 'EXT' ? ip.dehors : Boolean(v && x.net && (x.net[1] === 0 || (v[1] === x.net[2] && v[0] >> BigInt(v[1] - x.net[1]) === x.net[0])));
    return x.non ? !r : r;
  };
  let t = tri.get(a); if (!t) tri.set(a, t = { pos: a.liste.filter((x) => !x.non), neg: a.liste.filter((x) => x.non) });
  const ok = (t.pos.length ? t.pos.some(un) : true) && t.neg.every(un);
  return a.non ? !ok : ok;
};
const surPort = (p: number | undefined, x: Ports) => { if (x.tout) return !x.non; if (p == null) return false; const ok = x.liste.some(([a, b]) => p >= a && p <= b); return x.non ? !ok : ok; };
const PROTO_DE: Record<string, (d: Decoded) => boolean> = {
  ip: () => true, any: () => true, pkthdr: () => true, tcp: (d) => d.l4 === 'TCP', udp: (d) => d.l4 === 'UDP', icmp: (d) => d.proto === 'ICMP' || d.proto === 'ICMPv6',
  http: (d) => d.proto === 'HTTP', tls: (d) => d.proto === 'TLS', ssl: (d) => d.proto === 'TLS', dns: (d) => d.proto === 'DNS', ssh: (d) => d.proto === 'SSH', dhcp: (d) => d.proto === 'DHCP', ntp: (d) => d.proto === 'NTP',
  ftp: (d) => d.l4 === 'TCP' && (d.sport === 21 || d.dport === 21), smtp: (d) => d.l4 === 'TCP' && [25, 587].some((p) => d.sport === p || d.dport === p),
};
const minuscules = (b: Buffer) => { const o = Buffer.from(b); for (let i = 0; i < o.length; i++) if (o[i] >= 65 && o[i] <= 90) o[i] += 32; return o; };
const motifBas = new WeakMap<Contenu, Buffer>();
function trouve(pl: Buffer, bas: () => Buffer, c: Contenu): boolean {
  const from = c.offset ?? 0, to = c.depth != null ? Math.min(pl.length, from + c.depth) : pl.length;
  if (from >= to || c.octets.length > to - from) return false;
  if (!c.nocase) return pl.subarray(from, to).indexOf(c.octets) >= 0;
  let m = motifBas.get(c); if (!m) motifBas.set(c, m = minuscules(c.octets));
  return bas().subarray(from, to).indexOf(m) >= 0;
}
/**
 * Le tri préalable : chaque règle qui exige un contenu d'au moins 3 octets est rangée sous un groupe de 3 octets (en
 * minuscules) de ce contenu. Un paquet qui ne porte pas ces 3 octets ne peut pas lui répondre : elle n'est pas regardée.
 * Une règle qui ne vise que des machines précises est rangée sous leurs adresses (voir `hotes`). Les autres règles sont
 * toujours regardées. Calculé une fois par liste.
 */
type Index = { toujours: number[]; parTri: Map<number, number[]>; parIp: Map<string, number[]> };
/**
 * Les adresses d'une règle qui ne vise que des machines précises (liste d'adresses seules, sans réseau, sans négation, sans
 * variable) : la règle est rangée sous chacune. Un paquet dont ni la source ni la destination n'en est ne peut pas lui
 * répondre : elle n'est pas regardée (les listes d'adresses connues pour attaquer du jeu public ne coûtent plus rien).
 */
const hotes = (a: Adresses): string[] | undefined => {
  if (a.tout || a.non || !a.liste.length) return undefined;
  const out: string[] = [];
  for (const x of a.liste) { if (x.non || x.var || !x.net || x.net[1] !== x.net[2]) return undefined; out.push(`${x.net[2]}:${x.net[0]}`); }
  return out;
};
const index = new WeakMap<readonly Regle[], Index>();
const tri3 = (b: Buffer, i: number) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
function indexDe(regles: readonly Regle[]): Index {
  let x = index.get(regles); if (x) return x;
  x = { toujours: [], parTri: new Map(), parIp: new Map() };
  // Les groupes de 3 octets de chaque contenu exigé ; la règle est rangée sous le plus rare d'entre eux (des règles qui
  // commencent toutes par « GET / » ne tombent pas toutes dans la même case).
  const tris = regles.map((r) => { const t = new Set<number>(); for (const c of r.contenus) if (!c.negatif && c.octets.length >= 3) { const b = minuscules(c.octets); for (let i = 0; i + 2 < b.length; i++) t.add(tri3(b, i)); } return t; });
  const combien = new Map<number, number>(); for (const t of tris) for (const k of t) combien.set(k, (combien.get(k) ?? 0) + 1);
  tris.forEach((t, i) => {
    const h = hotes(regles[i].src) ?? hotes(regles[i].dst);
    if (h) { for (const k of new Set(h)) { const l = x!.parIp.get(k); if (l) l.push(i); else x!.parIp.set(k, [i]); } return; }
    if (!t.size) { x!.toujours.push(i); return; }
    let k = -1, n = Infinity; for (const y of t) { const c = combien.get(y)!; if (c < n) { n = c; k = y; } }
    const l = x!.parTri.get(k); if (l) l.push(i); else x!.parTri.set(k, [i]);
  });
  index.set(regles, x); return x;
}
/** Les règles qui correspondent à ce paquet (dans l'ordre du fichier, 5 au plus). */
export function correspond(d: Decoded, regles: readonly Regle[]): Regle[] {
  if (!regles.length || !d.src || !d.dst) return [];
  const pl = d.plAt != null && d.plLen != null ? Buffer.from(d.raw.buffer, d.raw.byteOffset + d.plAt, Math.min(d.plLen, Math.max(0, d.raw.length - d.plAt))) : Buffer.alloc(0);
  let plBas: Buffer | undefined; const bas = () => (plBas ??= minuscules(pl)); // une seule copie en minuscules par paquet
  const src = infoIp(d.src), dst = infoIp(d.dst), proto = new Map<string, boolean>();
  const ix = indexDe(regles), a_voir = [...ix.toujours];
  if (ix.parTri.size && pl.length >= 3) {
    const b = bas(), vus = new Set<number>();
    for (let i = 0; i + 2 < b.length; i++) { const k = tri3(b, i); if (vus.has(k)) continue; vus.add(k); const l = ix.parTri.get(k); if (l) for (const n of l) a_voir.push(n); }
  }
  if (ix.parIp.size) for (const v of [src.v, dst.v]) { if (!v) continue; const l = ix.parIp.get(`${v[1]}:${v[0]}`); if (l) for (const n of l) a_voir.push(n); }
  if (a_voir.length > ix.toujours.length) a_voir.sort((p, q) => p - q);
  const out: Regle[] = [];
  let avant = -1;
  for (const n of a_voir) {
    if (n === avant) continue; avant = n; // rangée sous la source ET la destination du paquet : regardée une fois
    const r = regles[n];
    let p = proto.get(r.proto); if (p === undefined) proto.set(r.proto, p = PROTO_DE[r.proto]?.(d) ?? false);
    if (!p) continue;
    const sens = (s: IpInfo, sp: number | undefined, t: IpInfo, tp: number | undefined) => surPort(sp, r.sport) && surPort(tp, r.dport) && dans(s, r.src) && dans(t, r.dst);
    if (!sens(src, d.sport, dst, d.dport) && !(r.deuxSens && sens(dst, d.dport, src, d.sport))) continue;
    if (r.dsize) { const n = pl.length, { op, a, b } = r.dsize; if (!(op === '=' ? n === a : op === '>' ? n > a : op === '<' ? n < a : op === '!' ? n !== a : op === '<>' && b != null ? n > a && n < b : false)) continue; }
    if (!r.contenus.every((c) => trouve(pl, bas, c) !== c.negatif)) continue;
    out.push(r); if (out.length >= 5) break;
  }
  return out;
}

/** Les règles d'Odin, écrites pour lui (numéros 9 100 001 et suivants) : ce qui se voit en clair sur le réseau. */
export const REGLES_ODIN = [
  'alert http any any -> any any (msg:"Mot de passe envoyé en clair sur le web (en-tête d\'authentification simple)"; content:"Authorization: Basic "; nocase; classtype:policy-violation; priority:2; sid:9100001; rev:1;)',
  'alert tcp any any -> any 21 (msg:"Mot de passe FTP envoyé en clair"; content:"PASS "; depth:5; classtype:policy-violation; priority:2; sid:9100002; rev:1;)',
  'alert tcp any any -> any [110,143] (msg:"Mot de passe de messagerie envoyé en clair"; content:"PASS "; nocase; classtype:policy-violation; priority:2; sid:9100003; rev:1;)',
  'alert tcp any any -> any 23 (msg:"Connexion Telnet (tout passe en clair, mots de passe compris)"; dsize:>0; classtype:policy-violation; priority:2; sid:9100004; rev:1;)',
  'alert tcp $HOME_NET any -> $EXTERNAL_NET 445 (msg:"Partage de fichiers Windows (SMB) vers Internet"; classtype:policy-violation; priority:1; sid:9100005; rev:1;)',
  'alert tcp $EXTERNAL_NET any -> $HOME_NET [23,445,3389,5900] (msg:"Accès depuis Internet à un service sensible de la maison"; classtype:attempted-admin; priority:1; sid:9100006; rev:1;)',
  'alert http any any -> any any (msg:"Requête web qui tente de remonter les dossiers (../)"; content:"/../"; classtype:web-application-attack; priority:1; sid:9100007; rev:1;)',
];
