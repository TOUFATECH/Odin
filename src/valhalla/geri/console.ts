// Méduse : la console de sécurité (ses demandes du classeur : « une seule console qui relie alerte → paquets → machine →
// historique, et des cas d'enquête » ; « blocage avec ton accord »).
//
// - Les détections de Méduse (connexion vers une adresse des listes, port de pirate) sont gardées dans un fichier de son
//   dossier, 2 000 au plus : le ménage se fait au NOMBRE, jamais d'après l'heure (une horloge fausse n'efface rien). Une
//   même détection (même sorte, programme, adresse, port) revue ne fait pas une ligne de plus : son compte monte.
// - Les enquêtes (cas) : titre, description, statut, gravité, observables (adresses), événements (alertes escaladées),
//   commentaires, historique. 500 enquêtes au plus : au-delà, Odin refuse d'en ouvrir une nouvelle (rien n'est effacé
//   tout seul).
// - Tout ce qui vient d'une connexion (programme, adresse) a été écrit par d'autres : c'est du texte, borné, masqué par le
//   masqueur d'Odin avant d'aller à la page. Aucune expression régulière construite d'après une entrée.

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { masquer } from '../ran-masque.ts';

export const MAX_DETECTIONS = 2000;
export const MAX_ENQUETES = 500;
const MAX_COMMENTAIRES = 200, MAX_EVENEMENTS = 100, MAX_OBSERVABLES = 50, MAX_HISTORIQUE = 300;

export type SorteDetection = 'liste' | 'port';
export interface Detection {
  id: number; sorte: SorteDetection; niveau: 'critique' | 'haute';
  prog: string; ip: string; port: number; detail: string;
  premier: number; dernier: number; n: number;
  /** acquittée par le propriétaire (elle ne se montre plus par défaut) */ vu?: boolean;
  /** bannie par Cerbère (automatiquement pour une adresse des listes, ou par « Bannir » avec son accord) */ banni?: boolean;
  /** jusqu'à quand Cerbère l'a bannie, lu chez lui juste après (l'état du moment se relit toujours chez Cerbère) */ jusqua?: number;
  /** pourquoi la veille ne l'a PAS bannie (adresse protégée, IPv6, débannie par le propriétaire, Cerbère indisponible) */ pasBannie?: string;
  /** quand le propriétaire l'a débannie depuis Méduse (« Débannir », son accord) */ debannie?: number;
}
interface FichierDetections { prochain: number; lignes: Detection[] }

const court = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
/** Un texte venu de dehors, prêt pour la page ou pour Odin : borné et masqué. */
export const propre = (s: unknown, n = 200) => masquer(court(s, n)).slice(0, n);

/**
 * Lit un fichier de Méduse. Absent : la valeur par défaut. Illisible (abîmé) : `abime` le dit, et AUCUNE écriture ne le
 * remplace ensuite (relecture du 01/12 : un fichier abîmé est dit en clair, jamais écrasé en silence — sinon une
 * enquête neuve effaçait toutes les autres).
 */
function lireJson<T>(f: string, defaut: T): { v: T; abime?: string } {
  if (!existsSync(f)) return { v: defaut };
  try { const j = JSON.parse(readFileSync(f, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? { v: j as T } : { v: defaut, abime: f }; } catch { return { v: defaut, abime: f }; }
}
const abimeTexte = (f: string) => `le fichier ${f.replace(/^.*[\\/]/, '')} de Méduse est abîmé (illisible) : il est gardé tel quel et rien n'y est écrit ; répare-le ou mets-le de côté`;
/** Écrit d'un coup (fichier temporaire puis renommage) : un arrêt brutal ne laisse pas un fichier à moitié écrit. */
function ecrireJson(f: string, v: unknown): void { const t = `${f}.tmp`; writeFileSync(t, JSON.stringify(v)); renameSync(t, f); }
const estLigne = (y: unknown): y is Detection => Boolean(y) && typeof y === 'object' && Number.isSafeInteger((y as Detection).id);

export function lireDetections(dir: string): FichierDetections & { abime?: string } {
  const { v: d, abime } = lireJson<FichierDetections>(join(dir, 'detections.json'), { prochain: 1, lignes: [] });
  const l = Array.isArray(d.lignes) ? d.lignes : [], bonnes = l.filter(estLigne);
  const pb = abime ? abimeTexte(abime) : bonnes.length !== l.length || (d.lignes !== undefined && !Array.isArray(d.lignes)) ? abimeTexte(join(dir, 'detections.json')) : undefined;
  return { prochain: Number.isSafeInteger(d.prochain) && d.prochain > 0 ? d.prochain : 1, lignes: bonnes, ...(pb ? { abime: pb } : {}) };
}
/** Le fichier des détections, pour l'écrire : jamais quand il est abîmé. */
function detectionsAEcrire(dir: string): FichierDetections { const d = lireDetections(dir); if (d.abime) throw new Error(d.abime); return d; }
/** Une même connexion encore là (revue moins de 10 minutes après) garde son acquittement : son compte monte, elle reste cachée. */
const SUITE_MS = 10 * 60_000;
/**
 * Note une détection (ou fait monter le compte d'une détection déjà notée). Rend la ligne. Une ligne acquittée absorbe la
 * même connexion qui continue (sinon « Acquitter » ne tenait que 45 secondes) ; revue plus tard, c'est une alerte neuve.
 * `quand` est l'heure de la machine : elle sert à l'affichage, au tri et à ce regroupement, jamais au ménage (une heure
 * qui recule ou saute fait au pire une ligne de plus, n'efface rien).
 */
export function noterDetection(dir: string, x: { sorte: SorteDetection; niveau: 'critique' | 'haute'; prog: string; ip: string; port: number; detail: string; banni?: boolean; jusqua?: number; pasBannie?: string }, quand: number): Detection {
  const d = detectionsAEcrire(dir), prog = court(x.prog, 120), ip = court(x.ip, 64), port = Number.isInteger(x.port) && x.port >= 0 && x.port <= 65535 ? x.port : 0;
  const meme = (y: Detection) => y.sorte === x.sorte && y.prog === prog && y.ip === ip && y.port === port;
  const jusqua = Number.isSafeInteger(x.jusqua) && x.jusqua! > 0 ? x.jusqua : undefined, pas = x.pasBannie ? court(x.pasBannie, 240) : undefined;
  let l = d.lignes.find((y) => meme(y) && !y.vu) ?? d.lignes.find((y) => meme(y) && y.vu && quand - y.dernier >= 0 && quand - y.dernier <= SUITE_MS);
  if (l) {
    l.dernier = quand; l.n = Math.min(l.n + 1, 1e9);
    if (x.banni) { l.banni = true; if (jusqua) l.jusqua = jusqua; delete l.pasBannie; } else if (pas) l.pasBannie = pas;
  } else {
    l = { id: d.prochain++, sorte: x.sorte, niveau: x.niveau, prog, ip, port, detail: court(x.detail, 300), premier: quand, dernier: quand, n: 1, ...(x.banni ? { banni: true, ...(jusqua ? { jusqua } : {}) } : pas ? { pasBannie: pas } : {}) };
    d.lignes.push(l);
    if (d.lignes.length > MAX_DETECTIONS) d.lignes.splice(0, d.lignes.length - MAX_DETECTIONS); // les plus anciennes NOTÉES partent (au nombre)
  }
  ecrireJson(join(dir, 'detections.json'), d);
  return l;
}
export function detection(dir: string, id: number): Detection | undefined { return Number.isSafeInteger(id) && id > 0 ? lireDetections(dir).lignes.find((x) => x.id === id) : undefined; }
/** Change une détection (acquitter, noter « bannie ») ; rend la ligne changée. */
export function changerDetection(dir: string, id: number, f: (x: Detection) => void): Detection | undefined {
  const d = detectionsAEcrire(dir), x = d.lignes.find((y) => y.id === id); if (!x) return undefined;
  f(x); ecrireJson(join(dir, 'detections.json'), d); return x;
}

// ---------- Enquêtes ----------
export const STATUTS = ['ouverte', 'en cours', 'fermée'] as const;
export const GRAVITES = ['basse', 'moyenne', 'haute', 'critique'] as const;
export type Statut = typeof STATUTS[number];
export type Gravite = typeof GRAVITES[number];
export interface Evenement { ref: string; source: 'Méduse' | 'Ariane'; titre: string; at: number; src: string; dst: string; paquet?: number }
export interface Enquete {
  id: number; titre: string; description: string; statut: Statut; gravite: Gravite; cree: number; maj: number;
  observables: string[]; evenements: Evenement[]; commentaires: Array<{ at: number; texte: string }>; historique: Array<{ at: number; quoi: string }>;
}
interface FichierEnquetes { prochain: number; liste: Enquete[] }
const estEnquete = (e: unknown): e is Enquete => Boolean(e) && typeof e === 'object' && Number.isSafeInteger((e as Enquete).id) && typeof (e as Enquete).titre === 'string'
  && ['observables', 'evenements', 'commentaires', 'historique'].every((k) => Array.isArray((e as unknown as Record<string, unknown>)[k]));
export function lireEnquetes(dir: string): FichierEnquetes & { abime?: string } {
  const { v: d, abime } = lireJson<FichierEnquetes>(join(dir, 'enquetes.json'), { prochain: 1, liste: [] });
  const liste = Array.isArray(d.liste) ? d.liste : [], bonnes = liste.filter(estEnquete);
  // Une enquête de forme inattendue : le fichier est dit abîmé (rien n'est écrit), plutôt que de la perdre à la prochaine écriture.
  const pb = abime ? abimeTexte(abime) : bonnes.length !== liste.length || (d.liste !== undefined && !Array.isArray(d.liste)) ? abimeTexte(join(dir, 'enquetes.json')) : undefined;
  return { prochain: Number.isSafeInteger(d.prochain) && d.prochain > 0 ? d.prochain : 1, liste: bonnes, ...(pb ? { abime: pb } : {}) };
}
function enquetesAEcrire(dir: string): FichierEnquetes { const d = lireEnquetes(dir); if (d.abime) throw new Error(d.abime); return d; }
const ecrireEnquetes = (dir: string, d: FichierEnquetes) => ecrireJson(join(dir, 'enquetes.json'), d);
const borner = <T>(l: T[], n: number) => { if (l.length > n) l.splice(0, l.length - n); };
/** Ajoute les adresses d'un événement aux observables (une adresse d'Internet ou de la maison ; pas deux fois). */
function observer(e: Enquete, ev: Evenement): void {
  for (const a of [ev.src, ev.dst]) if (a && isIP(a) && !e.observables.includes(a) && e.observables.length < MAX_OBSERVABLES) e.observables.push(a);
}
export function ouvrirEnquete(dir: string, x: { titre: string; description?: string; gravite?: string; evenement?: Evenement }, quand: number): Enquete {
  const d = enquetesAEcrire(dir);
  if (d.liste.length >= MAX_ENQUETES) throw new Error(`déjà ${MAX_ENQUETES} enquêtes : Odin n'en efface aucune tout seul`);
  const titre = court(x.titre, 140).trim(); if (!titre) throw new Error('donne un titre à l\'enquête');
  const gravite = (GRAVITES as readonly string[]).includes(String(x.gravite)) ? x.gravite as Gravite : 'moyenne';
  const e: Enquete = { id: d.prochain++, titre, description: court(x.description, 2000).trim(), statut: 'ouverte', gravite, cree: quand, maj: quand, observables: [], evenements: [], commentaires: [], historique: [{ at: quand, quoi: 'enquête ouverte' }] };
  if (x.evenement) { e.evenements.push(x.evenement); observer(e, x.evenement); e.historique.push({ at: quand, quoi: `alerte ajoutée : ${x.evenement.titre.slice(0, 120)}` }); }
  d.liste.push(e); ecrireEnquetes(dir, d); return e;
}
/** Change une enquête (par son numéro) ; rend l'enquête changée. */
export function changerEnquete(dir: string, id: number, quand: number, f: (e: Enquete) => string): Enquete {
  const d = enquetesAEcrire(dir), e = d.liste.find((x) => x.id === id); if (!e) throw new Error(`enquête n° ${Number(id) || '?'} introuvable`);
  const quoi = f(e); e.maj = quand; e.historique.push({ at: quand, quoi: court(quoi, 200) }); borner(e.historique, MAX_HISTORIQUE);
  ecrireEnquetes(dir, d); return e;
}
export function ajouterEvenement(e: Enquete, ev: Evenement): string {
  if (e.evenements.some((x) => x.ref === ev.ref)) return `alerte déjà dans l'enquête : ${ev.titre.slice(0, 120)}`;
  // Plein : refusé (une alerte jointe ne part jamais toute seule ; avant la relecture, la plus ancienne était effacée).
  if (e.evenements.length >= MAX_EVENEMENTS) throw new Error(`déjà ${MAX_EVENEMENTS} alertes dans cette enquête : ouvre-en une autre`);
  e.evenements.push(ev); observer(e, ev);
  return `alerte ajoutée : ${ev.titre.slice(0, 120)}`;
}
export function commenter(e: Enquete, texte: string, quand: number): string {
  const t = court(texte, 2000).trim(); if (!t) throw new Error('le commentaire est vide');
  if (e.commentaires.length >= MAX_COMMENTAIRES) throw new Error(`déjà ${MAX_COMMENTAIRES} commentaires dans cette enquête : ouvre-en une autre`);
  e.commentaires.push({ at: quand, texte: t });
  return 'commentaire ajouté';
}
export function changerStatut(e: Enquete, statut: string): string {
  if (!(STATUTS as readonly string[]).includes(statut)) throw new Error(`statut : ${STATUTS.join(', ')}`);
  const avant = e.statut; e.statut = statut as Statut; return `statut : ${avant} → ${statut}`;
}
export function changerGravite(e: Enquete, g: string): string {
  if (!(GRAVITES as readonly string[]).includes(g)) throw new Error(`gravité : ${GRAVITES.join(', ')}`);
  const avant = e.gravite; e.gravite = g as Gravite; return `gravité : ${avant} → ${g}`;
}
/** Une enquête prête pour la page : tout texte venu de dehors masqué (les commentaires du propriétaire aussi : il a pu y coller un journal). */
export function enqueteVue(e: Enquete) {
  return {
    ...e, titre: propre(e.titre, 140), description: propre(e.description, 2000),
    evenements: e.evenements.map((x) => ({ ...x, titre: propre(x.titre, 200), src: propre(x.src, 64), dst: propre(x.dst, 64) })),
    commentaires: e.commentaires.map((c) => ({ at: c.at, texte: propre(c.texte, 2000) })),
    historique: e.historique.map((h) => ({ at: h.at, quoi: propre(h.quoi, 200) })),
  };
}
