// Ariane : le filtre d'affichage des paquets. Une petite langue, lue sans expression régulière qui puisse s'emballer :
//   dns · tcp · not arp · ip.addr == 192.0.2.10 · tcp.port == 443 · frame.len > 1000 · site contains "exemple"
//   (ip.src == 192.0.2.1 or ip.dst == 192.0.2.1) and not udp · port in {80 443 8080}
// Opérateurs : == != > < >= <= contains in ; and or not (et && || !) ; parenthèses. Bornes : 400 caractères,
// 120 morceaux, 24 niveaux de parenthèses. Un filtre faux rend une erreur dite en clair, rien n'est montré à moitié.

/** Ce que le filtre lit d'un paquet (une ligne de l'historique). */
export interface Ligne { id: number; at: number; src: string; dst: string; sport: number | null | undefined; dport: number | null | undefined; proto: string; app: string; site: string; len: number; info: string; l4?: string; ja3?: string }

type Val = string | number;
type Noeud = { t: 'et' | 'ou'; a: Noeud; b: Noeud } | { t: 'non'; a: Noeud } | { t: 'proto'; p: string } | { t: 'cmp'; champ: string; op: string; v: Val | Val[] } | { t: 'a'; champ: string };

/** Transport d'une ligne : gardé depuis ce lot ; avant, deviné d'après le protocole. */
const TCP_APPS = new Set(['TCP', 'TLS', 'HTTP', 'SSH', 'Texte']);
const l4Of = (r: Ligne) => (r.l4 ? r.l4 : TCP_APPS.has(r.proto) ? 'TCP' : ['UDP', 'DNS', 'mDNS', 'LLMNR', 'DHCP', 'NTP', 'SSDP', 'QUIC', 'WireGuard'].includes(r.proto) ? 'UDP' : '');
const isV6 = (a: string) => a.includes(':');
/** Mots de protocole reconnus seuls (« dns », « tcp »…) : vrai si le paquet porte ce protocole. */
const PROTOS: Record<string, (r: Ligne) => boolean> = {
  tcp: (r) => l4Of(r) === 'TCP', udp: (r) => l4Of(r) === 'UDP',
  ip: (r) => r.proto !== 'ARP' && !isV6(r.src), ipv6: (r) => isV6(r.src) || isV6(r.dst), arp: (r) => r.proto === 'ARP',
  icmp: (r) => r.proto === 'ICMP' || r.proto === 'ICMPv6', dns: (r) => r.proto === 'DNS', mdns: (r) => r.proto === 'mDNS', llmnr: (r) => r.proto === 'LLMNR',
  http: (r) => r.proto === 'HTTP', tls: (r) => r.proto === 'TLS', ssl: (r) => r.proto === 'TLS', quic: (r) => r.proto === 'QUIC', ssh: (r) => r.proto === 'SSH',
  dhcp: (r) => r.proto === 'DHCP', ntp: (r) => r.proto === 'NTP', ssdp: (r) => r.proto === 'SSDP', wireguard: (r) => r.proto === 'WireGuard',
};
/** Les champs, et ce qu'ils valent pour une ligne (plusieurs valeurs : « l'une d'elles »). */
const CHAMPS: Record<string, (r: Ligne) => Val[]> = {
  'ip.addr': (r) => [r.src, r.dst], 'ip.src': (r) => [r.src], 'ip.dst': (r) => [r.dst],
  'ipv6.addr': (r) => [r.src, r.dst].filter(isV6), 'ipv6.src': (r) => [r.src].filter(isV6), 'ipv6.dst': (r) => [r.dst].filter(isV6),
  'port': (r) => [r.sport, r.dport].filter((x): x is number => x != null),
  'tcp.port': (r) => (l4Of(r) === 'TCP' ? [r.sport, r.dport].filter((x): x is number => x != null) : []),
  'udp.port': (r) => (l4Of(r) === 'UDP' ? [r.sport, r.dport].filter((x): x is number => x != null) : []),
  'tcp.srcport': (r) => (l4Of(r) === 'TCP' && r.sport != null ? [r.sport] : []), 'tcp.dstport': (r) => (l4Of(r) === 'TCP' && r.dport != null ? [r.dport] : []),
  'udp.srcport': (r) => (l4Of(r) === 'UDP' && r.sport != null ? [r.sport] : []), 'udp.dstport': (r) => (l4Of(r) === 'UDP' && r.dport != null ? [r.dport] : []),
  'frame.len': (r) => [r.len], 'frame.number': (r) => [r.id], 'len': (r) => [r.len],
  'proto': (r) => [r.proto], 'app': (r) => [r.app || r.proto], 'site': (r) => (r.site ? [r.site] : []), 'info': (r) => [r.info],
  'tls.ja3': (r) => (r.ja3 ? [r.ja3] : []), 'dns.qry.name': (r) => (r.proto === 'DNS' && r.site ? [r.site] : []), 'http.host': (r) => (r.proto === 'HTTP' && r.site ? [r.site] : []), 'tls.sni': (r) => (r.proto === 'TLS' && r.site ? [r.site] : []),
};
export const CHAMPS_CONNUS = Object.keys(CHAMPS);
export const PROTOS_CONNUS = Object.keys(PROTOS);
const OPS = new Set(['==', '!=', '>', '<', '>=', '<=', 'contains', 'in', 'eq', 'ne', 'gt', 'lt', 'ge', 'le']);
const ALIAS: Record<string, string> = { eq: '==', ne: '!=', gt: '>', lt: '<', ge: '>=', le: '<=' };

export const LONGUEUR_MAX = 400, MORCEAUX_MAX = 120, PROFONDEUR_MAX = 24;

function decouper(q: string): string[] {
  const out: string[] = []; let i = 0;
  while (i < q.length) {
    const c = q[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    if (out.length > MORCEAUX_MAX) throw new Error(`filtre trop long (${MORCEAUX_MAX} morceaux au plus)`);
    if (c === '"') { let j = i + 1, v = ''; while (j < q.length && q[j] !== '"') { if (q[j] === '\\' && j + 1 < q.length) j++; v += q[j]; j++; } if (j >= q.length) throw new Error('guillemet non fermé'); out.push(`"${v}`); i = j + 1; continue; }
    const deux = q.slice(i, i + 2);
    if (['==', '!=', '>=', '<=', '&&', '||'].includes(deux)) { out.push(deux); i += 2; continue; }
    if ('()<>!{},'.includes(c)) { out.push(c); i++; continue; }
    let j = i; while (j < q.length && !' \t\n\r()<>!={},"&|'.includes(q[j])) j++;
    if (j === i) throw new Error(`caractère inattendu « ${c} »`);
    out.push(q.slice(i, j)); i = j;
  }
  return out;
}
const valeur = (m: string): Val => (m.startsWith('"') ? m.slice(1) : /^\d+$/.test(m) && m.length < 12 ? Number(m) : m);

/** Lit un filtre ; lève une erreur en clair s'il est faux. Vide : undefined (tout passe). */
export function lire(q: string): Noeud | undefined {
  q = String(q ?? '').trim(); if (!q) return undefined;
  if (q.length > LONGUEUR_MAX) throw new Error(`filtre trop long (${LONGUEUR_MAX} caractères au plus)`);
  const m = decouper(q); let i = 0;
  const voir = () => m[i]?.toLowerCase(), prendre = () => m[i++];
  const ou = (d: number): Noeud => { let a = et(d); while (voir() === 'or' || voir() === '||') { i++; a = { t: 'ou', a, b: et(d) }; } return a; };
  const et = (d: number): Noeud => { let a = non(d); while (voir() === 'and' || voir() === '&&') { i++; a = { t: 'et', a, b: non(d) }; } return a; };
  const non = (d: number): Noeud => {
    if (d > PROFONDEUR_MAX) throw new Error('trop de niveaux');
    if (voir() === 'not' || voir() === '!') { i++; return { t: 'non', a: non(d + 1) }; }
    if (voir() === '(') { i++; const a = ou(d + 1); if (prendre() !== ')') throw new Error('parenthèse non fermée'); return a; }
    const mot = prendre(); if (mot === undefined) throw new Error('filtre incomplet');
    const k = mot.toLowerCase();
    if (k in PROTOS && !OPS.has(voir() ?? '') && voir() !== '=') return { t: 'proto', p: k };
    if (!(k in CHAMPS)) throw new Error(`« ${mot.slice(0, 40)} » : ni un protocole ni un champ connu`);
    const op0 = voir();
    if (op0 === undefined || op0 === ')' || ['and', 'or', '&&', '||'].includes(op0)) return { t: 'a', champ: k };
    if (!OPS.has(op0)) throw new Error(`opérateur inconnu après ${k} : « ${op0.slice(0, 20)} »`);
    i++; const op = ALIAS[op0] ?? op0;
    if (op === 'in') {
      if (prendre() !== '{') throw new Error('« in » attend une liste entre accolades : port in {80 443}');
      const v: Val[] = []; while (m[i] !== undefined && m[i] !== '}') { const x = prendre(); if (x !== ',') v.push(valeur(x)); if (v.length > 50) throw new Error('liste trop longue'); }
      if (prendre() !== '}') throw new Error('accolade non fermée'); return { t: 'cmp', champ: k, op, v };
    }
    const x = prendre(); if (x === undefined || '(){}'.includes(x)) throw new Error(`valeur manquante après ${k} ${op}`);
    if (['>', '<', '>=', '<='].includes(op) && typeof valeur(x) !== 'number') throw new Error(`« ${op} » compare des nombres`);
    return { t: 'cmp', champ: k, op, v: valeur(x) };
  };
  const arbre = ou(0);
  if (i < m.length) throw new Error(`en trop à la fin : « ${String(m[i]).slice(0, 30)} »`);
  return arbre;
}
const egal = (a: Val, b: Val) => (typeof a === 'number' || typeof b === 'number' ? Number(a) === Number(b) : a.toLowerCase() === b.toLowerCase());
function vrai(n: Noeud, r: Ligne): boolean {
  switch (n.t) {
    case 'et': return vrai(n.a, r) && vrai(n.b, r);
    case 'ou': return vrai(n.a, r) || vrai(n.b, r);
    case 'non': return !vrai(n.a, r);
    case 'proto': return PROTOS[n.p](r);
    case 'a': return CHAMPS[n.champ](r).length > 0;
    case 'cmp': {
      const vs = CHAMPS[n.champ](r), v = n.v;
      switch (n.op) {
        case '==': return vs.some((x) => egal(x, v as Val));
        case '!=': return vs.length > 0 && vs.every((x) => !egal(x, v as Val));
        case '>': return vs.some((x) => Number(x) > Number(v)); case '<': return vs.some((x) => Number(x) < Number(v));
        case '>=': return vs.some((x) => Number(x) >= Number(v)); case '<=': return vs.some((x) => Number(x) <= Number(v));
        case 'contains': return vs.some((x) => String(x).toLowerCase().includes(String(v).toLowerCase()));
        case 'in': return vs.some((x) => (v as Val[]).some((y) => egal(x, y)));
      }
    }
  }
  return false;
}
/** Un filtre prêt à servir ; un texte qui n'a rien d'un filtre (« youtube ») reste une recherche simple dans la ligne. */
export function filtre(q: string): { test: (r: Ligne) => boolean; erreur?: string; simple: boolean } {
  const t = String(q ?? '').trim().toLowerCase();
  if (!t) return { test: () => true, simple: true };
  try { const n = lire(q)!; return { test: (r) => vrai(n, r), simple: false }; } catch (e) {
    // Un mot seul, sans opérateur ni champ : la recherche d'avant (appli, site, adresse, port, texte de la ligne).
    if (!/[=<>!(){}&|]|\b(and|or|not|contains|in)\b/.test(t) && !CHAMPS_CONNUS.some((c) => c.includes('.') && t.startsWith(c)) && t.length <= 200) {
      const like = (v: unknown) => String(v ?? '').toLowerCase().includes(t);
      return { test: (r) => like(r.proto) || like(r.app) || like(r.site) || like(r.src) || like(r.dst) || like(r.info) || String(r.sport) === t || String(r.dport) === t, simple: true };
    }
    return { test: () => false, erreur: (e as Error).message, simple: false };
  }
}
