// Cyclope — les événements des caméras (la ligne du temps).
// Chaque mouvement retenu devient un événement : sa caméra, son moment, la part de l'image qui a changé, les zones où il a
// eu lieu, s'il tombait aux heures surveillées, le clip gardé (s'il y en a un) et s'il a été vu. Une caméra montre la
// maison : ce journal est PRIVÉ.
//   - Le fichier `evenements.odc` du dossier de Cyclope fait foi : la liste entière, chiffrée avec la clé de la machine
//     (chiffrerChamp, comme les champs privés d'Odin), jamais en clair sur le disque.
//   - La base CYCLOPE_ODIN (= nomBase('himinbjorg')) dans Alexandrie en reçoit une copie, chaque ligne déjà chiffrée ;
//     la vue que lit odin_lecture ne montre qu'un compteur. Sans base prête, rien n'est perdu (journal d'attente).
//   - Les événements plus vieux que la durée de garde des clips sont effacés (fichier ET base).
// Aucune image n'est rangée ici : un événement ne garde que le NOM de fichier de son clip.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chiffrerChamp, dechiffrerChamp } from '../../vault.ts';
import { BaseAttente, inscrireMigrable, quandBase, type AppliBase, type DefAppli } from '../base/index.ts';

export interface Evenement {
  id: string;
  /** nom de la caméra */
  cam: string;
  /** moment (ISO) */
  at: string;
  /** part de l'image (ou de la zone) qui a changé, en % */
  part: number;
  /** zones où le mouvement a eu lieu (vide : toute l'image) */
  zones: string[];
  /** tombé aux heures surveillées (alerte envoyée) */
  surveille: boolean;
  /** nom de fichier du clip gardé, s'il y en a un */
  clip?: string;
  /** vu par le propriétaire */
  vu: boolean;
  /** ce qui a bougé, quand le modèle de vision d'Odin l'aura dit (vision.ts) ; absent : « mouvement », non reconnu */
  sorte?: 'personne' | 'animal' | 'vehicule';
}

export const FICHIER = 'evenements.odc';
/** Au plus tant d'événements gardés (les plus anciens partent d'abord). */
export const MAX_EVENEMENTS = 5000;

export const DEF_CYCLOPE: DefAppli = {
  id: 'himinbjorg', schema: 'cyclope', appli: 'himinbjorg',
  migrations: [{
    v: 1, nom: 'les événements des caméras (chiffrés)',
    sql: `
CREATE TABLE evenements (id text PRIMARY KEY, at bigint NOT NULL, chiffre text NOT NULL);
CREATE INDEX evenements_at ON evenements (at);
-- Ce qu'Odin (compte odin_lecture) peut lire : SEULEMENT un compteur, jamais un événement (même chiffré).
CREATE VIEW v_compteurs AS SELECT 'evenements' AS table_, count(*) AS nombre FROM evenements;
GRANT SELECT ON v_compteurs TO odin_lecture`,
  }],
  ecritures: {
    evt_pose: 'INSERT INTO evenements (id, at, chiffre) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET at = EXCLUDED.at, chiffre = EXCLUDED.chiffre',
    evt_avant: 'DELETE FROM evenements WHERE at < $1',
  },
};

// ------------------------------------------------------------------ Branchement sur Alexandrie (comme Théia)
const appli = new Map<string, AppliBase>();
const branchees = new Set<string>();
/** Pose la base CYCLOPE_ODIN au démarrage de Cyclope (idempotent par dossier). */
export function brancherCyclope(dir: string, home: string): void {
  if (branchees.has(dir)) return;
  branchees.add(dir);
  let dansBase = false;
  quandBase((b) => {
    const a = b.appli(DEF_CYCLOPE, dir); appli.set(dir, a);
    // Prête : ce que le fichier a rangé avant (base pas encore prête, journal d'attente perdu) y est envoyé (rattrapage).
    const pret = () => { dansBase = true; rattraper({ home, dir }, a); };
    a.on('prete', pret); if (a.prete) pret();
  });
  inscrireMigrable({
    id: 'himinbjorg', nom: 'Cyclope',
    etat: () => ({ support: dansBase ? 'base' : 'fichiers', pret: dansBase, attente: appli.get(dir)?.attente.taille ?? 0, message: dansBase ? 'dans la base d\'Odin' : 'en fichier chiffré (passera dans la base dès qu\'elle sera prête)' }),
    attendre: async () => { await appli.get(dir)?.vider().catch((e) => { if (!(e instanceof BaseAttente)) throw e; }); },
    retour: async () => { dansBase = false; return '↩ Cyclope est revenu en fichier chiffré (les événements restent aussi dans la base).'; },
    repasser: async () => (dansBase ? '🗄 Cyclope est dans la base d\'Odin.' : '⏳ Cyclope passera dans la base dès qu\'elle sera prête.'),
  });
}
/** (essais) oublie les branchements. */
export function oublierBranchementsCyclope(): void { branchees.clear(); appli.clear(); }

// ------------------------------------------------------------------ Le fichier chiffré
interface Lieu { home: string; dir: string }
const valide = (e: unknown): e is Evenement => {
  const x = e as Evenement;
  return Boolean(x) && typeof x.id === 'string' && typeof x.cam === 'string' && typeof x.at === 'string' && !Number.isNaN(Date.parse(x.at)) && Array.isArray(x.zones);
};
/** Tous les événements, du plus récent au plus ancien. Un fichier illisible (autre clé) rend une liste vide et n'est pas écrasé. */
export function lireEvenements(l: Lieu): Evenement[] {
  const f = join(l.dir, FICHIER); if (!existsSync(f)) return [];
  try {
    const t = dechiffrerChamp(l.home, readFileSync(f, 'utf8').trim());
    // Relu : une lecture ratée plus tôt ne le condamne plus.
    illisible.delete(f);
    const a = JSON.parse(t) as unknown[];
    return (Array.isArray(a) ? a.filter(valide) : []).map((e) => ({ ...e, zones: e.zones.map(String), vu: e.vu === true, surveille: e.surveille === true, part: Number(e.part) || 0, sorte: (['personne', 'animal', 'vehicule'] as const).find((x) => x === e.sorte) })).sort((a, b) => b.at.localeCompare(a.at));
  } catch { illisible.add(f); return []; }
}
const illisible = new Set<string>();
/** Le journal existe et ne se relit pas (relu à chaque appel : une lecture ratée une fois ne le condamne pas). */
export function journalIllisible(l: Lieu): boolean { const f = join(l.dir, FICHIER); if (!existsSync(f)) return false; lireEvenements(l); return illisible.has(f); }
function ecrire(l: Lieu, liste: Evenement[]): void {
  const f = join(l.dir, FICHIER);
  // Relu juste avant d'écrire : un journal qui ne se relit pas n'est jamais écrasé.
  if (existsSync(f) && (lireEvenements(l), illisible.has(f))) throw new Error('le journal des événements ne se relit pas avec la clé de cette machine : il n\'est pas écrasé');
  const tmp = `${f}.${process.pid}.tmp`;
  writeFileSync(tmp, chiffrerChamp(l.home, JSON.stringify(liste.slice(0, MAX_EVENEMENTS))), { mode: 0o600 });
  renameSync(tmp, f);
}
/** Ce que la base doit savoir écrire (une AppliBase ; remplaçable dans les essais). */
export interface BaseCyclope { ecrire(...ls: Array<[k: string, ...p: Array<string | number>]>): void }
/** Envoie à la base tout ce que le fichier contient (rejouable : la base remplace une ligne de même identifiant). */
export function rattraper(l: Lieu, a: BaseCyclope): number {
  const es = lireEvenements(l); if (!es.length) return 0;
  try { a.ecrire(...es.map((e) => ['evt_pose', e.id, Date.parse(e.at), chiffrerChamp(l.home, JSON.stringify(e))] as [string, string, number, string])); return es.length; } catch { return 0; }
}
function versBase(l: Lieu, es: Evenement[]): void {
  const a = appli.get(l.dir); if (!a) return;
  try { a.ecrire(...es.map((e) => ['evt_pose', e.id, Date.parse(e.at), chiffrerChamp(l.home, JSON.stringify(e))] as [string, string, number, string])); } catch { /* la base reprendra au prochain événement */ }
}

/** Range un nouvel événement ; rend l'événement rangé. */
export function ajouterEvenement(l: Lieu, e: Omit<Evenement, 'id' | 'vu'>): Evenement {
  const x: Evenement = { ...e, id: `${Date.parse(e.at).toString(36)}-${randomBytes(4).toString('hex')}`, vu: false };
  ecrire(l, [x, ...lireEvenements(l)]); versBase(l, [x]);
  return x;
}
/** Le clip d'un événement, quand son enregistrement est fini. */
export function poserClip(l: Lieu, id: string, clip: string): void {
  const liste = lireEvenements(l), e = liste.find((x) => x.id === id); if (!e) return;
  e.clip = clip; ecrire(l, liste); versBase(l, [e]);
}
/** Marque des événements vus (ou non vus) ; `ids` vide = tous ceux qui passent le filtre. Rend combien ont changé. */
export function marquerVus(l: Lieu, ids: string[], vu = true, filtre?: (e: Evenement) => boolean): number {
  const liste = lireEvenements(l), set = new Set(ids), ch: Evenement[] = [];
  for (const e of liste) if ((set.size ? set.has(e.id) : (filtre ? filtre(e) : true)) && e.vu !== vu) { e.vu = vu; ch.push(e); }
  if (ch.length) { ecrire(l, liste); versBase(l, ch); }
  return ch.length;
}
/** Efface les événements plus vieux que `gardeMs` (fichier et base). Rend combien sont partis. */
export function menageEvenements(l: Lieu, maintenant: number, gardeMs: number): number {
  const liste = lireEvenements(l), limite = maintenant - gardeMs, reste = liste.filter((e) => Date.parse(e.at) >= limite);
  if (reste.length === liste.length) return 0;
  ecrire(l, reste);
  try { appli.get(l.dir)?.ecrire(['evt_avant', limite]); } catch { /* rejoué au prochain ménage */ }
  return liste.length - reste.length;
}

/** `sorte` : vide = tout ce qui bouge ; « mouvement » = non reconnu ; sinon personne, animal ou vehicule. */
export interface Filtre { camera?: string; zone?: string; jour?: string; nonVus?: boolean; sorte?: string }
/** Les événements qui passent le filtre (caméra, zone, jour AAAA-MM-JJ en heure locale, non vus seulement). */
export function filtrer(liste: Evenement[], f: Filtre): Evenement[] {
  const cam = (f.camera ?? '').toLowerCase(), zone = f.zone ?? '';
  return liste.filter((e) => (!cam || e.cam.toLowerCase() === cam) && (!zone || e.zones.includes(zone)) && (!f.nonVus || !e.vu) && (!f.jour || jourLocal(new Date(e.at)) === f.jour) && (!f.sorte || (f.sorte === 'mouvement' ? !e.sorte : e.sorte === f.sorte)));
}
/** AAAA-MM-JJ en heure locale. */
export const jourLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Combien d'événements par heure (0 à 23) pour une journée : de quoi dessiner la ligne du temps. */
export function parHeure(liste: Evenement[]): number[] {
  const h = new Array<number>(24).fill(0);
  for (const e of liste) h[new Date(e.at).getHours()]++;
  return h;
}
