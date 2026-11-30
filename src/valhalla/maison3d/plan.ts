// Le plan de la maison en 3D : ses étages, ses pièces (leur place, leur sol, leurs murs, portes et fenêtres), le style
// de la maison (couleur des murs, des huisseries, le toit), et les objets posés dedans (des meubles, et des objets
// « appareil » qui peuvent être reliés à un vrai appareil d'Odin par son identifiant).
//
// Ce fichier ne dessine rien : il donne le modèle, sa validation, sa lecture et son écriture sûres, et le droit d'y
// toucher. La page qui le visite et l'outil qui l'aménage viennent ensuite.
//
// - Le plan est une donnée privée : il est chiffré avec la clé de la machine (vault.ts) ; il est écrit par le
//   propriétaire seul, et visité aussi par les membres, sans les appareils qu'ils n'ont pas le droit de voir
//   (droitSurPlan, planPour ; réponse du 30/11). Aucun appel réseau ici.
// - Où il est gardé (réponse du 30/11 : « Base d'Alexandrie ») : dans la base de Hestia, HESTIA_ODIN (maison3d/base.ts),
//   toujours chiffré. Le fichier chiffré du dossier de Hestia en est la copie de secours, lue sur-le-champ, même sans
//   base ; chaque écriture part aussi dans la base, et au branchement la base fait foi (un fichier perdu, abîmé ou plus
//   vieux qu'elle est reposé depuis elle), comme les réglages d'Odin et les autres applis (Vénus, Théia).
// - Au départ, le plan est vide : rien n'est inventé, aucune pièce ni aucun objet d'exemple.
// - Aucune phrase dans la donnée : des nombres, des codes, et les noms qu'il a tapés lui-même.
// - Les mesures sont en mètres, arrondies au centimètre. Une valeur hors des bornes, un nombre illisible, un code
//   inconnu, un nom trop long ou qui porte du balisage : la demande est refusée en entier, avec le chemin fautif ;
//   rien n'est corrigé en silence (un nom est seulement débarrassé de ses espaces au bord).
// - Écrire : le texte est écrit dans un fichier à côté, puis mis à la place de l'ancien d'un seul geste (renommage),
//   pour qu'une coupure ne laisse jamais un plan à moitié écrit. Un numéro de version (rev) refuse d'écraser un plan
//   changé entre-temps par un autre écran.
// - Un objet relié à un appareil qui n'existe plus est gardé tel quel : il est seulement dit « appareil retiré ».

import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { champChiffre, chiffrerChamp, dechiffrerChamp } from '../../vault.ts';

/** Version du format. Un fichier d'une autre version n'est pas lu comme celui-ci. */
export const VERSION_PLAN = 1;
/** Le nom du fichier, dans le dossier de données que donne l'appelant. */
export const FICHIER_PLAN = 'plan-maison.json';

/** Les bornes. Tout ce qui les dépasse est refusé. */
export const BORNES = {
  /** Étages, rez-de-chaussée compris. */
  niveaux: 8,
  pieces: 200,
  objets: 2000,
  /** Étendue du plan, en mètres, sur chaque axe (une pièce ou un objet ne sort pas de 0 à cette valeur). */
  etendue: 500,
  /** Plus petit côté d'une pièce, en mètres. */
  pieceMin: 0.5,
  /** Longueur d'un ruban lumineux, en mètres. */
  longueurMin: 0.1,
  longueurMax: 50,
  /** Nom d'une pièce ou d'un objet, en caractères. */
  nom: 40,
  /** Identifiant d'une pièce ou d'un objet. */
  id: 40,
  /** Identifiant d'un appareil d'Odin. */
  appareil: 200,
  /** Taille du plan écrit (texte JSON, avant chiffrement), en octets. */
  octets: 1_000_000,
} as const;

/** Les quatre murs d'une pièce : devant (s), fond (n), gauche (o), droite (e). */
export const COTES = ['n', 's', 'e', 'o'] as const;
export type Cote = (typeof COTES)[number];
/** Ce que porte un mur. « auto » : décidé au dessin d'après sa place (mur de façade ou mur partagé). */
export const MURS = ['auto', 'plein', 'fenetre', 'baie', 'porte_fenetre', 'porte', 'ouvert'] as const;
export type Mur = (typeof MURS)[number];
/** Les sols. */
export const SOLS = ['parquet', 'parquet_clair', 'carrelage', 'moquette', 'faience', 'pelouse', 'beton'] as const;
export type Sol = (typeof SOLS)[number];
/** Les toits. */
export const TOITS = ['plat', 'vegetal', 'aucun'] as const;
export type Toit = (typeof TOITS)[number];
/** Les meubles (rien à commander). */
export const MEUBLES = ['canape', 'table_basse', 'meuble_tele', 'lit', 'armoire', 'bureau', 'chaise', 'plan_travail', 'frigo', 'table', 'baignoire', 'lavabo', 'plante', 'arbre', 'piscine', 'tapis'] as const;
/** Les objets « appareil » : seuls ceux-là peuvent être reliés à un appareil d'Odin. */
export const OBJETS_APPAREIL = ['lumiere', 'ruban', 'tele', 'camera', 'ventilateur', 'clim', 'enceinte', 'prise', 'serrure', 'capteur'] as const;
export type SorteObjet = (typeof MEUBLES)[number] | (typeof OBJETS_APPAREIL)[number];
/** Les sortes qui ont une longueur à elles (un ruban lumineux). */
export const AVEC_LONGUEUR: readonly SorteObjet[] = ['ruban'];

export interface StyleMaison {
  /** Couleur des murs, « #rrggbb ». */
  mur: string;
  /** Couleur des huisseries, des dalles et du toit, « #rrggbb ». */
  huisserie: string;
  toit: Toit;
}
export interface Piece {
  id: string;
  /** Le nom qu'il lui donne ; vide : la page dit le genre (« Pièce »). */
  nom: string;
  /** 0 = rez-de-chaussée. */
  niveau: number;
  x: number; y: number;
  /** Largeur (axe x) et profondeur (axe y), en mètres. */
  largeur: number; profondeur: number;
  sol: Sol;
  /** Une pièce sans murs (jardin, terrasse). */
  ouverte: boolean;
  /** Seulement les murs réglés ; un mur absent est « auto ». */
  murs: Partial<Record<Cote, Mur>>;
}
export interface ObjetPlan {
  id: string;
  sorte: SorteObjet;
  /** Vide : la page dit le genre de l'objet. */
  nom: string;
  niveau: number;
  x: number; y: number;
  /** Tourné d'un quart de tour. */
  tourne: boolean;
  /** Seulement pour un ruban. */
  longueur?: number;
  /** Identifiant d'un vrai appareil d'Odin ; seulement pour un objet « appareil ». */
  appareil?: string;
}
export interface PlanMaison {
  v: typeof VERSION_PLAN;
  /** Numéro de version : +1 à chaque écriture. 0 = jamais écrit. */
  rev: number;
  /** Nombre d'étages, rez-de-chaussée compris (au moins 1). */
  niveaux: number;
  style: StyleMaison;
  pieces: Piece[];
  objets: ObjetPlan[];
}

/** Le style de départ : les couleurs de départ de la maquette validée (un dessin, pas une donnée d'exemple). */
export const STYLE_DEPART: Readonly<StyleMaison> = Object.freeze({ mur: '#f2ede4', huisserie: '#1c1f26', toit: 'plat' });
/** Un plan vide : un étage, aucune pièce, aucun objet. */
export const planVide = (): PlanMaison => ({ v: VERSION_PLAN, rev: 0, niveaux: 1, style: { ...STYLE_DEPART }, pieces: [], objets: [] });

/** Le genre d'une sorte d'objet : meuble ou appareil ; undefined si la sorte est inconnue. */
export function genreObjet(sorte: unknown): 'meuble' | 'appareil' | undefined {
  if ((MEUBLES as readonly unknown[]).includes(sorte)) return 'meuble';
  if ((OBJETS_APPAREIL as readonly unknown[]).includes(sorte)) return 'appareil';
  return undefined;
}

// ------------------------------------------------------------------ Validation

/** Pourquoi un plan est refusé : un code, et où (« pieces.3.largeur »). Jamais une phrase. */
export interface RefusPlan { ok: false; erreur: CodeRefus; chemin: string }
export type CodeRefus =
  | 'pas_un_objet' | 'version' | 'trop_grand' | 'trop_de_pieces' | 'trop_d_objets' | 'nombre' | 'hors_bornes'
  | 'code_inconnu' | 'couleur' | 'identifiant' | 'identifiant_double' | 'nom' | 'nom_trop_long' | 'niveau'
  | 'appareil' | 'longueur';
export type ResultatPlan = { ok: true; plan: PlanMaison } | RefusPlan;

class Refus extends Error {
  readonly code: CodeRefus; readonly chemin: string;
  constructor(code: CodeRefus, chemin: string) { super(code); this.code = code; this.chemin = chemin; }
}
const refus = (code: CodeRefus, chemin: string): never => { throw new Refus(code, chemin); };

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const ID = /^[A-Za-z0-9_-]+$/;
const COULEUR = /^#[0-9a-fA-F]{6}$/;
/**
 * Refusés dans un nom : caractères de contrôle, séparateurs de ligne et de paragraphe, marques de sens d'écriture (dont
 * celle de l'arabe), et les signes invisibles qui ne servent à aucune écriture (espace sans largeur, gluon de mot,
 * opérateurs invisibles, marque d'ordre des octets, ancres d'annotation). Les liants sans largeur (U+200C, U+200D) sont
 * gardés : des écritures et des signes composés en ont besoin.
 */
const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]/;
/** Des identifiants qui ont un sens pour un objet JavaScript : refusés, pour qu'une page qui range par identifiant ne se piège pas. */
const ID_RESERVE = new Set(['__proto__', 'constructor', 'prototype']);
/** Un nom ne porte aucun balisage. */
const BALISAGE = /[<>]/;

/** Un nombre fini, dans [min, max], arrondi au centimètre. */
function mesure(v: unknown, chemin: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) refus('nombre', chemin);
  const n = Math.round((v as number) * 100) / 100;
  if (n < min || n > max) refus('hors_bornes', chemin);
  return n === 0 ? 0 : n; // jamais -0
}
function entier(v: unknown, chemin: string, min: number, max: number, code: CodeRefus = 'hors_bornes'): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) refus('nombre', chemin);
  if ((v as number) < min || (v as number) > max) refus(code, chemin);
  return (v as number) + 0; // jamais -0
}
function code<T extends string>(v: unknown, permis: readonly T[], chemin: string): T {
  if (typeof v !== 'string' || !(permis as readonly string[]).includes(v)) refus('code_inconnu', chemin);
  return v as T;
}
function identifiant(v: unknown, chemin: string, vus: Set<string>): string {
  if (typeof v !== 'string' || !v || v.length > BORNES.id || !ID.test(v) || ID_RESERVE.has(v)) refus('identifiant', chemin);
  if (vus.has(v as string)) refus('identifiant_double', chemin);
  vus.add(v as string); return v as string;
}
/** Un nom : facultatif, sans balisage ni caractère de contrôle, au plus BORNES.nom caractères (en points de code). */
function nom(v: unknown, chemin: string): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || CONTROLE.test(v) || BALISAGE.test(v)) refus('nom', chemin);
  // Normalisé AVANT de compter : la forme composée de certains signes est plus longue que la forme reçue ; compter
  // avant laisserait passer un nom qui, relu, dépasse la borne (et le plan gardé deviendrait illisible).
  const t = (v as string).normalize('NFC').trim();
  if ([...t].length > BORNES.nom) refus('nom_trop_long', chemin);
  return t;
}
const couleur = (v: unknown, chemin: string): string => (typeof v === 'string' && COULEUR.test(v) ? v.toLowerCase() : refus('couleur', chemin));
const booleen = (v: unknown): boolean => v === true || v === 1;

function lirePiece(p: unknown, i: number, niveaux: number, vus: Set<string>): Piece {
  const c = `pieces.${i}`;
  if (!estObjet(p)) return refus('pas_un_objet', c);
  const id = identifiant(p.id, `${c}.id`, vus);
  const niveau = entier(p.niveau ?? 0, `${c}.niveau`, 0, niveaux - 1, 'niveau');
  const x = mesure(p.x, `${c}.x`, 0, BORNES.etendue), y = mesure(p.y, `${c}.y`, 0, BORNES.etendue);
  const largeur = mesure(p.largeur, `${c}.largeur`, BORNES.pieceMin, BORNES.etendue);
  const profondeur = mesure(p.profondeur, `${c}.profondeur`, BORNES.pieceMin, BORNES.etendue);
  if (x + largeur > BORNES.etendue) refus('hors_bornes', `${c}.largeur`);
  if (y + profondeur > BORNES.etendue) refus('hors_bornes', `${c}.profondeur`);
  const murs: Partial<Record<Cote, Mur>> = {};
  if (p.murs !== undefined && p.murs !== null) {
    if (!estObjet(p.murs)) refus('pas_un_objet', `${c}.murs`);
    for (const [k, m] of Object.entries(p.murs as Record<string, unknown>)) {
      const cote = code(k, COTES, `${c}.murs.${k}`), mur = code(m, MURS, `${c}.murs.${k}`);
      if (mur !== 'auto') murs[cote] = mur; // « auto » n'est pas gardé : c'est la valeur quand rien n'est dit
    }
  }
  return { id, nom: nom(p.nom, `${c}.nom`), niveau, x, y, largeur, profondeur, sol: code(p.sol ?? SOLS[0], SOLS, `${c}.sol`), ouverte: booleen(p.ouverte), murs };
}

function lireObjet(o: unknown, i: number, niveaux: number, vus: Set<string>): ObjetPlan {
  const c = `objets.${i}`;
  if (!estObjet(o)) return refus('pas_un_objet', c);
  const id = identifiant(o.id, `${c}.id`, vus);
  const sorte = code<SorteObjet>(o.sorte, [...MEUBLES, ...OBJETS_APPAREIL], `${c}.sorte`);
  const out: ObjetPlan = {
    id, sorte, nom: nom(o.nom, `${c}.nom`), niveau: entier(o.niveau ?? 0, `${c}.niveau`, 0, niveaux - 1, 'niveau'),
    x: mesure(o.x, `${c}.x`, 0, BORNES.etendue), y: mesure(o.y, `${c}.y`, 0, BORNES.etendue), tourne: booleen(o.tourne),
  };
  if (o.longueur !== undefined && o.longueur !== null) {
    if (!AVEC_LONGUEUR.includes(sorte)) refus('longueur', `${c}.longueur`);
    out.longueur = mesure(o.longueur, `${c}.longueur`, BORNES.longueurMin, BORNES.longueurMax);
  }
  if (o.appareil !== undefined && o.appareil !== null && o.appareil !== '') {
    // Seul un objet « appareil » se relie à un appareil d'Odin. L'identifiant est gardé tel quel (il vient du réseau
    // de la maison) : texte court, sans caractère de contrôle ni balisage. Qu'il existe encore n'est pas exigé ici.
    if (genreObjet(sorte) !== 'appareil') refus('appareil', `${c}.appareil`);
    const a = o.appareil;
    if (typeof a !== 'string' || a.length > BORNES.appareil || a.trim() !== a || CONTROLE.test(a) || BALISAGE.test(a)) refus('appareil', `${c}.appareil`);
    out.appareil = a as string;
  }
  return out;
}

/**
 * Valide un plan reçu (d'une page, ou relu du disque) et rend sa forme propre : seuls les champs connus sont gardés,
 * les mesures arrondies au centimètre. Le numéro de version (rev) est repris tel quel s'il est valide, sinon 0.
 * Ne lit ni n'écrit rien. Pur.
 */
export function validerPlan(entree: unknown): ResultatPlan {
  try {
    if (!estObjet(entree)) refus('pas_un_objet', '');
    const e = entree as Record<string, unknown>;
    if (e.v !== undefined && e.v !== VERSION_PLAN) refus('version', 'v');
    const pieces = e.pieces ?? [], objets = e.objets ?? [];
    if (!Array.isArray(pieces)) refus('pas_un_objet', 'pieces');
    if (!Array.isArray(objets)) refus('pas_un_objet', 'objets');
    if ((pieces as unknown[]).length > BORNES.pieces) refus('trop_de_pieces', 'pieces');
    if ((objets as unknown[]).length > BORNES.objets) refus('trop_d_objets', 'objets');
    const niveaux = entier(e.niveaux ?? 1, 'niveaux', 1, BORNES.niveaux);
    const st = e.style ?? {};
    if (!estObjet(st)) refus('pas_un_objet', 'style');
    const s = st as Record<string, unknown>;
    const style: StyleMaison = {
      mur: s.mur === undefined ? STYLE_DEPART.mur : couleur(s.mur, 'style.mur'),
      huisserie: s.huisserie === undefined ? STYLE_DEPART.huisserie : couleur(s.huisserie, 'style.huisserie'),
      toit: s.toit === undefined ? STYLE_DEPART.toit : code(s.toit, TOITS, 'style.toit'),
    };
    // Pièces et objets partagent un seul jeu d'identifiants : un geste « retirer » vise l'un ou l'autre sans doute.
    const vus = new Set<string>();
    const plan: PlanMaison = {
      v: VERSION_PLAN,
      rev: typeof e.rev === 'number' && Number.isSafeInteger(e.rev) && e.rev >= 0 ? e.rev : 0,
      niveaux, style,
      // Array.from et non map : map saute les cases vides d'un tableau creux, qui seraient écrites « null » et
      // rendraient le plan gardé illisible ; ici une case vide est lue (et refusée : ce n'est pas un objet).
      pieces: Array.from(pieces as unknown[], (p, i) => lirePiece(p, i, niveaux, vus)),
      objets: Array.from(objets as unknown[], (o, i) => lireObjet(o, i, niveaux, vus)),
    };
    if (Buffer.byteLength(JSON.stringify(plan), 'utf8') > BORNES.octets) refus('trop_grand', '');
    return { ok: true, plan };
  } catch (err) {
    if (err instanceof Refus) return { ok: false, erreur: err.code, chemin: err.chemin };
    throw err;
  }
}

// ------------------------------------------------------------------ Les appareils reliés

export type EtatLien = 'sans' | 'relie' | 'retire';
/**
 * L'état du lien de chaque objet, d'après les identifiants des appareils qu'Odin connaît aujourd'hui (la liste que
 * l'appelant lit par le registre des appareils). Un appareil qui n'existe plus : « retire » ; l'objet reste dans le
 * plan, rien n'est effacé. Pur.
 */
export function etatDesLiens(plan: Pick<PlanMaison, 'objets'>, appareilsConnus: Iterable<string>): Map<string, EtatLien> {
  const connus = new Set(appareilsConnus), out = new Map<string, EtatLien>();
  for (const o of plan.objets) out.set(o.id, o.appareil === undefined ? 'sans' : connus.has(o.appareil) ? 'relie' : 'retire');
  return out;
}

// ------------------------------------------------------------------ Les droits

/**
 * Qui demande. « tablette_maison » et « tablette_complet » : une clé de tablette de l'écran de la maison ; « cle » : la
 * clé d'accès d'Odin (elle lit et parle) ; « sans_session » : personne de connu.
 */
export type PublicPlan = 'proprietaire' | 'membre' | 'tablette_maison' | 'tablette_complet' | 'cle' | 'sans_session';
export type GestePlan = 'lire' | 'ecrire';
/**
 * Le droit de lire ou d'écrire le plan (sa réponse du 30/11 : « Les membres de la maison le visitent aussi, sans le
 * changer. ») : lire, le propriétaire et les membres ; écrire, le propriétaire seul. Une tablette, la clé d'accès, une
 * visite sans session, toute autre valeur ou un autre geste : non. À appeler AVANT de lire le fichier ; un membre ne
 * reçoit ensuite que planPour(plan, 'membre', …).
 */
export function droitSurPlan(qui: unknown, geste: unknown): boolean {
  if (geste === 'lire') return qui === 'proprietaire' || qui === 'membre';
  if (geste === 'ecrire') return qui === 'proprietaire';
  return false;
}

/**
 * Ce que reçoit celui qui a le droit de lire. Le propriétaire : le plan entier. Un membre : le plan, sans l'identifiant
 * des appareils qu'il n'a pas le droit de voir — l'objet reste à sa place, avec sa sorte, mais ne dit pas quel appareil
 * il est (aujourd'hui un membre ne voit aucun appareil de la maison : `voitAppareil` absent = aucun). Tout autre
 * public : rien (undefined). Une copie : le plan reçu n'est pas touché. Pur.
 */
export function planPour(plan: PlanMaison, qui: unknown, voitAppareil?: (id: string) => boolean): PlanMaison | undefined {
  if (!droitSurPlan(qui, 'lire')) return undefined;
  const copie: PlanMaison = { ...plan, style: { ...plan.style }, pieces: plan.pieces.map((p) => ({ ...p, murs: { ...p.murs } })), objets: plan.objets.map((o) => ({ ...o })) };
  if (qui === 'proprietaire') return copie;
  for (const o of copie.objets) {
    if (o.appareil === undefined) continue;
    let voit = false;
    try { voit = voitAppareil?.(o.appareil) === true; } catch { voit = false; }
    if (!voit) delete o.appareil;
  }
  return copie;
}

// ------------------------------------------------------------------ Lecture et écriture

export type LecturePlan =
  | { etat: 'vide'; plan: PlanMaison }
  | { etat: 'ok'; plan: PlanMaison }
  /** Le fichier existe mais ne se lit pas (abîmé, autre clé, autre version) : il n'est pas touché. */
  | { etat: 'illisible' };

const chemin = (dir: string) => join(dir, FICHIER_PLAN);

/**
 * Lit le plan gardé dans `dir`. Absent : un plan vide (rien n'est créé). Ne lève jamais d'erreur. Seul un vrai fichier
 * est lu : un lien, un dossier ou un tube à sa place est « illisible » (un tube bloquerait la lecture).
 */
export function lirePlan(home: string, dir: string): LecturePlan {
  const f = chemin(dir);
  let st;
  try { st = lstatSync(f); } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? { etat: 'vide', plan: planVide() } : { etat: 'illisible' };
  }
  try {
    if (!st.isFile()) return { etat: 'illisible' };
    // Un fichier démesuré n'est même pas lu (le texte chiffré pèse un peu plus que le plan lui-même).
    if (st.size > BORNES.octets * 2 + 4096) return { etat: 'illisible' };
    const t = readFileSync(f, 'utf8').trim();
    if (!champChiffre(t)) return { etat: 'illisible' }; // jamais gardé en clair : un texte en clair n'est pas le nôtre
    const r = validerPlan(JSON.parse(dechiffrerChamp(home, t)));
    return r.ok ? { etat: 'ok', plan: r.plan } : { etat: 'illisible' };
  } catch { return { etat: 'illisible' }; }
}

export type EcriturePlan =
  | { ok: true; plan: PlanMaison }
  | RefusPlan
  /** Le plan a changé depuis la version que la page avait lue : rien n'est écrit. */
  | { ok: false; erreur: 'conflit'; rev: number }
  /** L'écriture sur le disque a échoué : l'ancien plan est intact. */
  | { ok: false; erreur: 'disque' };

/** Combien de copies d'un plan illisible sont gardées à côté (« .illisible », « .illisible.1 », « .illisible.2 »). */
export const COPIES_ILLISIBLES = 3;
/** Un fichier temporaire plus vieux que cela vient d'une écriture coupée : il est effacé à l'écriture suivante. */
const TMP_PERIME_MS = 60_000;
const TMP = /^plan-maison\.json\.\d+\.[0-9a-f]+\.tmp$/;

/** Efface les fichiers temporaires laissés par une écriture coupée (arrêt brutal d'Odin). Ne lève jamais d'erreur. */
function effacerTmpPerimes(dir: string): void {
  let noms: string[];
  try { noms = readdirSync(dir); } catch { return; }
  for (const n of noms) {
    if (!TMP.test(n)) continue;
    try { const p = join(dir, n), s = lstatSync(p); if (s.isFile() && Date.now() - s.mtimeMs > TMP_PERIME_MS) rmSync(p, { force: true }); } catch { /* rien */ }
  }
}

/** Met l'illisible à côté, en décalant les copies déjà gardées ; la plus vieille au-delà de COPIES_ILLISIBLES part. */
function garderIllisible(f: string): void {
  const copie = (i: number) => (i === 0 ? `${f}.illisible` : `${f}.illisible.${i}`);
  const existe = (p: string) => { try { lstatSync(p); return true; } catch { return false; } };
  rmSync(copie(COPIES_ILLISIBLES - 1), { force: true }); // un dossier à cette place : erreur, rien n'a bougé
  for (let i = COPIES_ILLISIBLES - 2; i >= 0; i--) if (existe(copie(i))) renameSync(copie(i), copie(i + 1));
  renameSync(f, copie(0));
}

/**
 * Ce qui suit chaque écriture réussie d'un dossier : la copie du plan dans sa base d'Alexandrie (maison3d/base.ts). Elle
 * reçoit le texte DÉJÀ chiffré, jamais le plan en clair. Une erreur ici ne défait pas l'écriture du fichier.
 */
type SuiteEcriture = (texteChiffre: string, plan: PlanMaison) => void;
const suites = new Map<string, SuiteEcriture>();
/** (base.ts) Branche la suite des écritures d'un dossier ; rend de quoi la débrancher. */
export function suivreEcritures(dir: string, f: SuiteEcriture): () => void {
  const k = resolve(dir); suites.set(k, f);
  return () => { if (suites.get(k) === f) suites.delete(k); };
}

/**
 * Met un plan déjà validé dans le fichier : texte chiffré écrit à côté, poussé jusqu'au disque, l'illisible gardé à
 * côté s'il y en a un, puis renommage d'un geste. Rend le texte chiffré, ou undefined si le disque a refusé (l'ancien
 * fichier est alors intact et aucun fichier à côté ne reste). `dejaChiffre` : le texte chiffré de ce même plan, déjà
 * relu et vérifié (une version reposée depuis la base, écrite telle quelle pour rester la même version).
 */
export function poserFichierPlan(home: string, dir: string, plan: PlanMaison, ancienIllisible: boolean, dejaChiffre?: string): string | undefined {
  const f = chemin(dir), tmp = `${f}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  let fd: number | undefined;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    effacerTmpPerimes(dir);
    const texte = dejaChiffre ?? chiffrerChamp(home, JSON.stringify(plan));
    fd = openSync(tmp, 'wx', 0o600);
    writeSync(fd, texte); fsyncSync(fd); closeSync(fd); fd = undefined;
    // Garder l'illisible à côté ; si c'est impossible, ne rien remplacer.
    if (ancienIllisible) garderIllisible(f);
    renameSync(tmp, f);
    return texte;
  } catch {
    try { if (fd !== undefined) closeSync(fd); } catch { /* rien */ }
    try { rmSync(tmp, { force: true }); } catch { /* rien */ }
    return undefined;
  }
}

/**
 * Écrit un plan (après validation) dans `dir`, si `revLue` est bien la version gardée en ce moment (0 pour un plan
 * jamais écrit). Le texte chiffré est écrit dans un fichier à côté, poussé jusqu'au disque, puis mis à la place de
 * l'ancien par un renommage : une coupure ne laisse que l'ancien plan entier, ou le nouveau entier. Un fichier
 * illisible n'est pas écrasé sans trace : il est d'abord gardé à côté (« .illisible ») ; les copies plus anciennes sont
 * décalées, les COPIES_ILLISIBLES plus récentes sont gardées (une clé changée puis remise ne fait pas perdre le plan).
 * Puis la copie part dans la base d'Alexandrie, si elle est branchée (maison3d/base.ts).
 * Le droit (droitSurPlan, geste « ecrire ») se vérifie avant d'appeler.
 */
export function ecrirePlan(home: string, dir: string, entree: unknown, revLue: number): EcriturePlan {
  const r = validerPlan(entree);
  if (!r.ok) return r;
  const actuel = lirePlan(home, dir), revActuelle = actuel.etat === 'illisible' ? 0 : actuel.plan.rev;
  if (revLue !== revActuelle) return { ok: false, erreur: 'conflit', rev: revActuelle };
  const plan: PlanMaison = { ...r.plan, rev: revActuelle + 1 };
  const texte = poserFichierPlan(home, dir, plan, actuel.etat === 'illisible');
  if (texte === undefined) return { ok: false, erreur: 'disque' };
  const suite = suites.get(resolve(dir));
  if (suite) { try { suite(texte, plan); } catch { /* la base rattrapera au prochain branchement */ } }
  return { ok: true, plan };
}
