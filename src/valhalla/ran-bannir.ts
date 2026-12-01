// Ariane : quelle adresse d'une alerte peut être proposée au bannissement (par Cerbère, avec l'accord du propriétaire
// à chaque fois). Jamais une adresse de la maison, de la machine d'Odin, de la passerelle, d'un serveur de noms réglé sur
// la machine, ni celle d'où le propriétaire se connecte ; jamais une adresse spéciale (bouclage, diffusion, multidiffusion,
// non routable). Cerbère refuse déjà le réseau local et sa liste blanche : ce qui suit s'y AJOUTE, Ariane le refuse avant
// même de lui demander. Une adresse IPv6 n'est pas proposée : le pare-feu de Cerbère ne bannit que l'IPv4 (il ne
// dirait pas « banni » pour rien). Une adresse IPv4 écrite à la façon IPv6 (« ::ffff:… ») redevient IPv4.

import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFileSync } from 'node:fs';
import { Accounts } from '../web/account.ts';

const v4 = (a: string) => a.split('.').map(Number);
/** Une adresse écrite d'une seule façon : IPv4 telle quelle, IPv4 écrite en IPv6 (« ::ffff:… ») rendue en IPv4, IPv6 en forme courte. */
export function normaliser(ip: string): string {
  const x = String(ip ?? '').trim().toLowerCase();
  if (isIP(x) !== 6) return x;
  let c: string; try { c = new URL(`http://[${x}]/`).hostname.slice(1, -1); } catch { return x; }
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(c);
  if (m) { const a = parseInt(m[1], 16), b = parseInt(m[2], 16); return [a >> 8, a & 255, b >> 8, b & 255].join('.'); }
  return c;
}
/** Pourquoi cette adresse ne peut pas être bannie (rien : elle peut l'être). Pur sur l'adresse. */
export function adresseSpeciale(ip0: string): string | undefined {
  const ip = normaliser(ip0);
  if (!isIP(ip)) return 'adresse invalide';
  if (isIP(ip) === 4) {
    const [a, b] = v4(ip);
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'adresse de la maison';
    if (a === 127) return 'la machine elle-même';
    if (a === 169 && b === 254) return 'adresse locale automatique';
    if (a === 100 && b >= 64 && b <= 127) return 'adresse partagée de l\'opérateur (peut être la tienne)';
    if (a === 0 || a >= 224) return 'adresse spéciale (diffusion, multidiffusion ou réservée)';
    if (ip.endsWith('.255')) return 'adresse de diffusion';
    return undefined;
  }
  if (ip === '::' || ip === '::1') return 'la machine elle-même';
  if (/^(fe[89ab]|fc|fd)/.test(ip)) return 'adresse de la maison';
  if (ip.startsWith('ff')) return 'adresse de multidiffusion';
  return undefined;
}
/** Les adresses de la machine d'Odin (toutes ses cartes réseau). */
export function adressesOdin(): string[] {
  const out: string[] = [];
  for (const l of Object.values(networkInterfaces())) for (const i of l ?? []) out.push(normaliser(i.address.replace(/%.*$/, '')));
  return out;
}
/**
 * La passerelle par défaut (la box), lue dans la table de routage du noyau Linux (un fichier : aucun programme lancé).
 * Ailleurs : rien (la box a presque toujours une adresse de la maison, déjà refusée).
 */
export function passerelle(fichier = '/proc/net/route'): string | undefined {
  try {
    for (const l of readFileSync(fichier, 'utf8').split('\n').slice(1)) {
      const c = l.trim().split(/\s+/); if (c[1] !== '00000000' || !/^[0-9A-Fa-f]{8}$/.test(c[2] ?? '')) continue;
      const n = parseInt(c[2], 16); return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24].join('.');
    }
  } catch { /* pas Linux */ }
  return undefined;
}
/**
 * Les serveurs de noms réglés sur la machine d'Odin (un fichier lu, aucun programme lancé). Un serveur de noms public
 * (celui de l'opérateur ou un autre) n'est jamais proposé : le bannir couperait les noms de toute la machine.
 */
export function serveursNoms(fichier = '/etc/resolv.conf'): string[] {
  try {
    return readFileSync(fichier, 'utf8').split('\n').map((l) => /^\s*nameserver\s+(\S+)/.exec(l)?.[1] ?? '').filter((x) => isIP(x.replace(/%.*$/, ''))).map((x) => normaliser(x.replace(/%.*$/, ''))).slice(0, 16);
  } catch { return []; }
}
/** Les adresses d'où le propriétaire est connecté (ses sessions ouvertes d'Odin). Lues, jamais changées. */
export function adressesProprio(home: string): string[] {
  try { return new Accounts(home).sessions().map((s) => normaliser(String(s.ip ?? ''))).filter(Boolean); } catch { return []; }
}
export interface ContexteBannir { home: string; passerelle?: string; odin?: string[]; dns?: string[]; proprio?: string[] }
/** Tout ce qu'il faut pour décider, lu une seule fois (une liste d'alertes ne relit pas les fichiers à chaque ligne). */
export function contexteBannir(home: string): ContexteBannir {
  return { home, passerelle: passerelle(), odin: adressesOdin(), dns: serveursNoms(), proprio: adressesProprio(home) };
}
/** Pourquoi Ariane refuse de proposer cette adresse (rien : elle peut l'être). */
export function refusBannir(ip: string, o: ContexteBannir): string | undefined {
  const sp = adresseSpeciale(ip); if (sp) return sp;
  const x = normaliser(ip);
  if ((o.odin ?? adressesOdin()).map(normaliser).includes(x)) return 'adresse de la machine d\'Odin';
  if (o.passerelle && normaliser(o.passerelle) === x) return 'adresse de la passerelle (la box)';
  if ((o.dns ?? serveursNoms()).map(normaliser).includes(x)) return 'serveur de noms de la machine d\'Odin';
  if ((o.proprio ?? adressesProprio(o.home)).includes(x)) return 'adresse d\'où tu es connecté à Odin';
  if (isIP(x) === 6) return 'adresse IPv6 : le pare-feu de Cerbère ne bannit que les adresses IPv4';
  return undefined;
}
/**
 * L'adresse à proposer pour une alerte : celle d'Internet (la source d'abord : c'est elle qui vient frapper), jamais une
 * adresse refusée. Rend l'adresse (écrite d'une seule façon), ou pourquoi aucune ne peut l'être.
 */
export function adresseABannir(a: { src: string; dst: string }, o: ContexteBannir): { ip: string } | { refus: string } {
  const rs = refusBannir(a.src, o); if (!rs) return { ip: normaliser(a.src) };
  const rd = refusBannir(a.dst, o); if (!rd) return { ip: normaliser(a.dst) };
  return { refus: `${a.src} : ${rs} ; ${a.dst} : ${rd}` };
}
