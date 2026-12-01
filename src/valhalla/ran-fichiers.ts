// Ariane : les fichiers échangés sur le web NON chiffré (HTTP en clair), retrouvés dans les conversations gardées.
// Pour chacun : son empreinte (SHA-256 du contenu tel qu'il a circulé), sa taille, son type, d'où vers où, quand.
// Le CONTENU n'est pas gardé : seule l'empreinte est calculée, puis le contenu est oublié. Ce qui est chiffré (HTTPS) reste
// illisible : rien à retrouver.
// Bornes : 16 Mo lus par conversation, 64 Mo par demande, 200 conversations, 500 fichiers, 16 ko d'en-têtes ; un fichier
// énorme ou sans fin n'est lu que jusqu'à la borne (il est dit « incomplet »). Un fichier dont un morceau manque (paquet
// perdu, ou gardé en partie : 4 ko par paquet au plus) est dit « incomplet », sans empreinte (elle serait fausse).
// Les noms et les types viennent du réseau : ce sont des textes écrits par d'autres (l'action est marquée « external »),
// nettoyés (caractères de contrôle retirés, longueur bornée) ; les jetons d'une adresse passent par le masqueur.

import { createHash } from 'node:crypto';
import { masquer } from './ran-masque.ts';

export interface Segment { at: number; cote: 'client' | 'serveur'; b64: string; seq?: number; vrai: number; octets: number }
export interface FichierWeb {
  at: number; sens: 'reçu' | 'envoyé'; de: string; vers: string; methode: string; hote: string; chemin: string; statut: number;
  nom: string; type: string; encodage: string; taille: number; annoncee?: number; complet: boolean; pourquoi?: string; sha256?: string; paquet: number;
}
export const CONV_OCTETS_MAX = 16 * 1024 * 1024, ENTETE_MAX = 16 * 1024, FICHIERS_MAX = 500;
// Les caract\u00e8res de contr\u00f4le, et ceux qui retournent le sens de l'\u00e9criture (\u00ab rapport\u202efdp.exe \u00bb se lirait \u00ab rapportexe.pdf \u00bb).
const propre = (t: string, n = 200) => t.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n);

/** Un côté de la conversation remis bout à bout dans l'ordre TCP ; les trous (octets jamais lus) sont notés. */
export function remettre(segs: Segment[], max = CONV_OCTETS_MAX): { buf: Buffer; trous: Array<[number, number]>; at: Array<[number, number]> } {
  const avecSeq = segs.every((s) => s.seq != null), trous: Array<[number, number]> = [], at: Array<[number, number]> = [], parts: Buffer[] = [];
  if (!segs.length) return { buf: Buffer.alloc(0), trous, at };
  // Le début : le plus petit numéro TCP vu (pas le premier arrivé : un morceau arrivé en avance ne fait pas oublier ceux
  // d'avant, ni décaler la n-ième réponse sur une autre requête). Les numéros bouclent à 2^32 : écart compté avec son signe.
  let s0 = segs[0].seq ?? 0;
  if (avecSeq) { let min = 0; for (const s of segs) { const d = (s.seq! - s0) | 0; if (d < min) min = d; } s0 = (s0 + min) >>> 0; }
  const rel = (s: Segment) => (avecSeq ? ((s.seq! - s0) >>> 0) : 0);
  const liste = avecSeq ? [...segs].sort((a, b) => rel(a) - rel(b)) : segs;
  let pos = 0; // octets déjà posés (en position TCP relative)
  for (const s of liste) {
    if (pos >= max) break;
    const b = Buffer.from(s.b64, 'base64'), debut = avecSeq ? rel(s) : pos;
    if (debut > 0x7fffffff) continue; // avant le premier octet vu (renvoi très ancien) : ignoré
    if (debut > pos) { const n = Math.min(debut - pos, max - pos); trous.push([pos, pos + n]); parts.push(Buffer.alloc(n)); pos += n; if (pos >= max) break; }
    const saute = pos - debut; // déjà posé (renvoi qui chevauche)
    if (saute < b.length) { const morceau = b.subarray(saute, saute + (max - pos)); at.push([pos, s.at]); parts.push(morceau); pos += morceau.length; }
    // Paquet gardé en partie : ce qui manque est un trou
    const fin = debut + s.vrai; if (s.vrai > b.length && fin > pos) { const n = Math.min(fin - pos, max - pos); trous.push([pos, pos + n]); parts.push(Buffer.alloc(n)); pos += n; }
  }
  return { buf: Buffer.concat(parts), trous, at };
}
const quandA = (at: Array<[number, number]>, off: number, def: number) => { let t = def; for (const [p, a] of at) { if (p > off) break; t = a; } return t; };
const troue = (trous: Array<[number, number]>, a: number, b: number) => trous.some(([x, y]) => x < b && y > a);

interface Entete { premiere: string; champs: Map<string, string>; fin: number }
/** Les en-têtes HTTP qui commencent à `at` (rien si ce n'en est pas, ou s'ils dépassent 16 ko). */
function entete(b: Buffer, at: number): Entete | undefined {
  const fin = b.indexOf('\r\n\r\n', at); if (fin < 0 || fin - at > ENTETE_MAX) return undefined;
  const lignes = b.subarray(at, fin).toString('latin1').split('\r\n'), champs = new Map<string, string>();
  for (const l of lignes.slice(1, 200)) { const i = l.indexOf(':'); if (i > 0) champs.set(l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()); }
  return { premiere: lignes[0], champs, fin: fin + 4 };
}
/** Le corps qui suit des en-têtes : sa longueur annoncée ou découpée (« chunked ») ; rend les morceaux et où il finit. */
function corps(b: Buffer, at: number, e: Entete, sansCorps: boolean): { morceaux: Array<[number, number]>; fin: number; annoncee?: number; complet: boolean; pourquoi?: string } {
  if (sansCorps) return { morceaux: [], fin: at, complet: true };
  if (/chunked/i.test(e.champs.get('transfer-encoding') ?? '')) {
    const morceaux: Array<[number, number]> = []; let p = at;
    for (let i = 0; i < 100_000; i++) {
      const nl = b.indexOf('\r\n', p); if (nl < 0 || nl - p > 64) return { morceaux, fin: b.length, complet: false, pourquoi: 'la fin n\'a pas été lue' };
      const n = parseInt(b.subarray(p, nl).toString('latin1').split(';')[0].trim(), 16);
      if (!Number.isFinite(n) || n < 0) return { morceaux, fin: b.length, complet: false, pourquoi: 'découpage illisible' };
      p = nl + 2; if (n === 0) { const f = b.indexOf('\r\n\r\n', p - 2); return { morceaux, fin: f >= 0 ? f + 4 : b.length, complet: true }; }
      if (p + n > b.length) { morceaux.push([p, b.length]); return { morceaux, fin: b.length, complet: false, pourquoi: 'la fin n\'a pas été lue' }; }
      morceaux.push([p, p + n]); p += n + 2;
    }
    return { morceaux, fin: b.length, complet: false, pourquoi: 'trop de morceaux' };
  }
  const cl = e.champs.get('content-length');
  if (cl != null && /^\d{1,15}$/.test(cl)) { const n = Number(cl), f = Math.min(b.length, at + n); return { morceaux: [[at, f]], fin: f, annoncee: n, complet: at + n <= b.length, ...(at + n <= b.length ? {} : { pourquoi: 'la fin n\'a pas été lue' }) }; }
  // Ni longueur ni découpage : jusqu'à la fermeture de la connexion (sa fin exacte n'est pas sûre)
  return { morceaux: [[at, b.length]], fin: b.length, complet: false, pourquoi: 'taille non annoncée (jusqu\'à la fermeture)' };
}
function nomDe(chemin: string, e: Entete): string {
  const cd = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(e.champs.get('content-disposition') ?? '');
  let n = cd?.[1] ?? chemin.split('?')[0].split('#')[0].split('/').filter(Boolean).pop() ?? '';
  try { n = decodeURIComponent(n); } catch { /* laissé tel quel */ }
  return propre(n, 160) || '(sans nom)';
}

/**
 * Les fichiers d'UNE conversation web en clair : les réponses du serveur (fichiers reçus) et les envois du client qui ont
 * un corps (fichiers envoyés). `client` et `serveur` : « adresse:port ».
 */
export function fichiersConversation(segs: Segment[], o: { client: string; serveur: string; paquet: number }): FichierWeb[] {
  const c = remettre(segs.filter((s) => s.cote === 'client')), s = remettre(segs.filter((x) => x.cote === 'serveur'));
  const out: FichierWeb[] = [], requetes: Array<{ methode: string; chemin: string; hote: string }> = [];
  const empreinte = (b: Buffer, m: Array<[number, number]>) => { const h = createHash('sha256'); for (const [a, z] of m) h.update(b.subarray(a, z)); return h.digest('hex'); };
  // Les requêtes, dans l'ordre (et leurs envois de fichiers)
  for (let p = 0, i = 0; p < c.buf.length && i < 2000; i++) {
    const at = c.buf.indexOf('HTTP/1.', p); if (at < 0) break;
    const debut = c.buf.lastIndexOf('\r\n', at); const d = debut < p ? p : debut + 2;
    const e = entete(c.buf, d); if (!e) break;
    const m = /^([A-Z]{3,10}) (\S{1,4000}) HTTP\/1\.[01]$/.exec(e.premiere); if (!m) { p = e.fin; continue; }
    const r = { methode: m[1], chemin: masquer(propre(m[2], 300)), hote: propre(e.champs.get('host') ?? '', 120) }; requetes.push(r);
    const k = corps(c.buf, e.fin, e, !e.champs.has('content-length') && !/chunked/i.test(e.champs.get('transfer-encoding') ?? ''));
    const taille = k.morceaux.reduce((t, [a, z]) => t + z - a, 0);
    if (taille > 0 && out.length < FICHIERS_MAX) {
      const trou = k.morceaux.some(([a, z]) => troue(c.trous, a, z)), complet = k.complet && !trou;
      out.push({ at: quandA(c.at, e.fin, segs[0]?.at ?? 0), sens: 'envoyé', de: o.client, vers: o.serveur, methode: r.methode, hote: r.hote, chemin: r.chemin, statut: 0, nom: masquer(nomDe(m[2], e)), type: propre(e.champs.get('content-type') ?? '', 100), encodage: propre(e.champs.get('content-encoding') ?? '', 40), taille, ...(k.annoncee != null ? { annoncee: k.annoncee } : {}), complet, ...(complet ? { sha256: empreinte(c.buf, k.morceaux) } : { pourquoi: trou ? 'un morceau n\'a pas été lu' : k.pourquoi }), paquet: o.paquet });
    }
    p = Math.max(k.fin, e.fin);
  }
  // Les réponses, dans l'ordre : la n-ième répond à la n-ième requête
  for (let p = 0, n = 0; p < s.buf.length && n < 2000; n++) {
    const at = s.buf.indexOf('HTTP/1.', p); if (at < 0) break;
    const e = entete(s.buf, at); if (!e) break;
    const m = /^HTTP\/1\.[01] (\d{3})/.exec(e.premiere); if (!m) { p = at + 7; continue; }
    const statut = Number(m[1]), r = requetes[n] ?? { methode: '', chemin: '', hote: '' };
    const k = corps(s.buf, e.fin, e, r.methode === 'HEAD' || statut < 200 || statut === 204 || statut === 304);
    const taille = k.morceaux.reduce((t, [a, z]) => t + z - a, 0);
    if (taille > 0 && out.length < FICHIERS_MAX) {
      const trou = k.morceaux.some(([a, z]) => troue(s.trous, a, z)), complet = k.complet && !trou;
      out.push({ at: quandA(s.at, at, segs[0]?.at ?? 0), sens: 'reçu', de: o.serveur, vers: o.client, methode: r.methode, hote: r.hote, chemin: r.chemin, statut, nom: masquer(nomDe(r.chemin, e)), type: propre(e.champs.get('content-type') ?? '', 100), encodage: propre(e.champs.get('content-encoding') ?? '', 40), taille, ...(k.annoncee != null ? { annoncee: k.annoncee } : {}), complet, ...(complet ? { sha256: empreinte(s.buf, k.morceaux) } : { pourquoi: trou ? 'un morceau n\'a pas été lu' : k.pourquoi }), paquet: o.paquet });
    }
    p = Math.max(k.fin, e.fin);
  }
  return out;
}
