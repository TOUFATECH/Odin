// Cyclope — la reconnaissance (ses réponses du 01/12 : « Tout ce qui bouge », les visages des personnes qu'il enrôle, les
// plaques ; et « Écrans d'abord » : les écrans maintenant, qui disent « pas encore »).
// Reconnaître demande le PROPRE modèle de vision d'Odin. Il n'existe pas encore : c'est un chantier à part, après les
// applis. Ce fichier est son POINT DE BRANCHEMENT :
//   - `ModeleVision` : ce que ce modèle devra savoir faire pour Cyclope (sortes d'un mouvement, gabarit d'un visage, plaques) ;
//   - `brancherModeleVision(m)` : l'appel unique qui le branchera, quand il sera prêt (rien d'autre à changer dans Cyclope) ;
//   - tant que rien n'est branché, tout ce qui en dépend répond « pas encore », et RIEN n'est calculé ni rangé qui ferait
//     croire qu'un visage ou une plaque est reconnu.
// Visages (règle posée avec lui) : seulement une personne qu'il enrôle LUI-MÊME, avec l'accord de cette personne, en
// local, gabarit chiffré ; éteint tant que personne n'est enrôlé ; retirer une personne efface son gabarit ; jamais une
// inconnue (une personne non enrôlée reste « une personne »). La règle elle-même est celle de Théia
// (`identificationPermise`, src/valhalla/theia/suivi.ts), reprise telle quelle.
// Plaques : la liste de celles qu'il nomme lui-même (rangée chiffrée) ; LIRE une plaque attend le modèle.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chiffrerChamp, dechiffrerChamp } from '../../vault.ts';
import { identificationPermise, type Boite } from '../theia/suivi.ts';

/** Ce qui a bougé : « Tout ce qui bouge ». Sans modèle, un événement n'a pas de sorte (il reste « mouvement »). */
export const SORTES = ['personne', 'animal', 'vehicule'] as const;
export type Sorte = typeof SORTES[number];

/** Ce que le modèle de vision d'Odin devra savoir faire pour Cyclope (une image JPEG de la caméra en entrée). */
export interface ModeleVision {
  nom: string;
  /** les choses vues sur l'image, avec leur sorte, leur boîte (pixels) et leur confiance (0 à 1) */
  sortes(jpeg: Buffer): Promise<Array<{ sorte: Sorte; boite: Boite; score: number }>>;
  /** le gabarit du visage d'UNE personne sur l'image (undefined : aucun visage, ou plusieurs) */
  gabaritVisage(jpeg: Buffer): Promise<number[] | undefined>;
  /** ressemblance de deux gabarits (0 à 1) */
  comparer(a: number[], b: number[]): number;
  /** les plaques lues sur l'image */
  lirePlaques(jpeg: Buffer): Promise<Array<{ texte: string; score: number }>>;
}
let modele: ModeleVision | undefined;
/** Le modèle de vision branché, ou rien (aujourd'hui : rien). */
export const modeleVision = (): ModeleVision | undefined => modele;
/** Le point de branchement : appelé une fois par le modèle de vision d'Odin quand il sera prêt (essais : un faux). */
export function brancherModeleVision(m?: ModeleVision): void { modele = m; }

export const PAS_ENCORE = {
  sortes: 'Trier par sorte (personne, animal, véhicule) : pas encore. Le modèle de vision d\'Odin n\'existe pas encore ; aujourd\'hui chaque événement est un « mouvement », non reconnu.',
  visages: 'Reconnaître les visages : pas encore. Le modèle de vision d\'Odin n\'existe pas encore : rien n\'est calculé ni rangé, et aucun visage n\'est reconnu.',
  plaques: 'Lire les plaques : pas encore. Le modèle de vision d\'Odin n\'existe pas encore : aucune plaque n\'est lue. La liste des plaques connues, elle, se tient déjà.',
} as const;

// ------------------------------------------------------------------ Les fichiers chiffrés (visages, plaques)
interface Lieu { home: string; dir: string }
function lire<T>(l: Lieu, nom: string): T[] {
  const f = join(l.dir, nom); if (!existsSync(f)) return [];
  const a = JSON.parse(dechiffrerChamp(l.home, readFileSync(f, 'utf8').trim())) as unknown;
  return Array.isArray(a) ? a as T[] : [];
}
function ecrire<T>(l: Lieu, nom: string, liste: T[]): void {
  const f = join(l.dir, nom), tmp = `${f}.${process.pid}.tmp`;
  writeFileSync(tmp, chiffrerChamp(l.home, JSON.stringify(liste)), { mode: 0o600 });
  renameSync(tmp, f);
}
const propre = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

/** Une personne enrôlée : son nom (donné par lui), le jour de l'accord, son gabarit (rangé chiffré, jamais rendu). */
export interface Visage { id: string; nom: string; accord: string; gabarit: number[] }
export const FICHIER_VISAGES = 'visages.odc';
/** Les personnes enrôlées, SANS leur gabarit (ce qui peut aller à la page du propriétaire). */
export const visagesEnroles = (l: Lieu): Array<Omit<Visage, 'gabarit'>> => lire<Visage>(l, FICHIER_VISAGES).map(({ id, nom, accord }) => ({ id, nom, accord }));
/** La reconnaissance des visages est éteinte tant qu'il n'y a pas de modèle OU personne d'enrôlé. */
export const visagesAllumes = (l: Lieu): boolean => Boolean(modele) && lire<Visage>(l, FICHIER_VISAGES).length > 0;
/**
 * Enrôle une personne. Refusé sans son accord, sans nom, et sans modèle (« pas encore » : rien n'est calculé ni rangé).
 * `image` : la photo de la personne devant la caméra, prise au moment même (le fichier de la prise est effacé aussitôt
 * lu ; seule l'image en mémoire sert), demandée seulement APRÈS l'accord et le modèle vérifiés.
 */
export async function enrolerVisage(l: Lieu, o: { nom: unknown; accord: unknown; image: () => Promise<Buffer>; maintenant: Date }): Promise<Omit<Visage, 'gabarit'>> {
  const nom = propre(o.nom, 60); if (!nom) throw new Error('donne le nom de la personne');
  if (o.accord !== true) throw new Error('la personne doit être d\'accord (coche la case)');
  const m = modele; if (!m) throw new Error(PAS_ENCORE.visages);
  const g = await m.gabaritVisage(await o.image());
  if (!g || !g.length || g.some((x) => !Number.isFinite(x))) throw new Error('aucun visage seul sur l\'image : la personne doit être seule face à la caméra');
  // Réenrôler un nom déjà enrôlé le REMPLACE : la limite ne compte que les autres personnes.
  const liste = lire<Visage>(l, FICHIER_VISAGES);
  if (liste.filter((x) => x.nom !== nom).length >= 50) throw new Error('50 personnes au plus');
  const v: Visage = { id: randomBytes(6).toString('hex'), nom, accord: o.maintenant.toISOString().slice(0, 10), gabarit: g };
  ecrire(l, FICHIER_VISAGES, [...liste.filter((x) => x.nom !== nom), v]);
  return { id: v.id, nom: v.nom, accord: v.accord };
}
/** Retire une personne : son gabarit est effacé (le fichier est réécrit sans elle). */
export function retirerVisage(l: Lieu, id: unknown): boolean {
  const liste = lire<Visage>(l, FICHIER_VISAGES), reste = liste.filter((x) => x.id !== id);
  if (reste.length === liste.length) return false;
  ecrire(l, FICHIER_VISAGES, reste); return true;
}
/**
 * Qui est-ce ? Seulement parmi les personnes enrôlées, avec la règle de Théia ; une personne non enrôlée reste « une
 * personne » (undefined). Rien sans modèle.
 */
export function quiEst(l: Lieu, gabarit: number[], seuil = 0.8): string | undefined {
  const m = modele; if (!m) return undefined;
  let mieux: { v: Visage; s: number } | undefined;
  for (const v of lire<Visage>(l, FICHIER_VISAGES)) {
    if (!identificationPermise({ allumee: true, sourceDuProprietaire: true, enrolement: { id: v.id, nom: v.nom, consenti: true } })) continue;
    const s = m.comparer(gabarit, v.gabarit); if (s >= seuil && (!mieux || s > mieux.s)) mieux = { v, s };
  }
  return mieux?.v.nom;
}

/** Une plaque connue, nommée par lui. */
export interface Plaque { plaque: string; nom: string }
export const FICHIER_PLAQUES = 'plaques.odc';
/** Une plaque écrite sans espaces ni tirets, en majuscules (toutes écritures : lettres et chiffres de toutes les langues). */
export const normePlaque = (v: unknown) => propre(v, 20).normalize('NFKC').toUpperCase().replace(/[\s.\-_]/g, '');
export const plaquesConnues = (l: Lieu): Plaque[] => lire<Plaque>(l, FICHIER_PLAQUES);
export function poserPlaque(l: Lieu, plaque: unknown, nom: unknown): Plaque {
  const p = normePlaque(plaque), n = propre(nom, 60);
  if (!/^[\p{L}\p{N}]{2,12}$/u.test(p)) throw new Error('plaque attendue : 2 à 12 lettres ou chiffres');
  if (!n) throw new Error('donne un nom (à qui est cette voiture ?)');
  const liste = plaquesConnues(l).filter((x) => x.plaque !== p);
  if (liste.length >= 200) throw new Error('200 plaques au plus');
  ecrire(l, FICHIER_PLAQUES, [...liste, { plaque: p, nom: n }]);
  return { plaque: p, nom: n };
}
export function retirerPlaque(l: Lieu, plaque: unknown): boolean {
  const p = normePlaque(plaque), liste = plaquesConnues(l), reste = liste.filter((x) => x.plaque !== p);
  if (reste.length === liste.length) return false;
  ecrire(l, FICHIER_PLAQUES, reste); return true;
}
