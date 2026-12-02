// Migration « les clés des anciennes lignes du journal des actions masquées » : décision du propriétaire du 02/12/2026
// (« Nettoyer le journal des actions seulement »). Depuis le 01/12, le résumé de chaque action est masqué quand il est
// écrit (src/heimdall/executer.ts) ; les lignes plus anciennes de <mémoire>/tours-actions.jsonl gardaient parfois une
// clé en clair dans ce résumé. Odin repasse UNE fois sur ce fichier, au démarrage du service, comme pour l'historique
// (src/migrations/masquage-historique.ts, même verrou, même façon de réécrire, même règle « aucune copie ») :
//   - SEULEMENT le champ « resume » (texte) d'une ligne. Le numéro de l'action (calculé sur la vraie entrée, avec la clé
//     du journal), le tour, l'outil, l'état et l'heure ne changent pas d'un octet : « la même action refaite dans la
//     même demande » reste reconnue, une action « à confirmer » aussi ;
//   - JAMAIS le journal d'audit (audit.jsonl) : sa règle « jamais réécrit » est gardée, ses anciennes lignes gardent
//     les clés (sa décision).
// Ce qui est appliqué au résumé : on n'a plus l'entrée de l'appel, seulement son texte. Quand ce texte est un JSON
// entier (« outil {…} » ou « {…} »), il est relu et passe par `masquerEntree` (les valeurs rangées sous un nom de
// secret, les formulaires, les codes de confirmation…) ; dans tous les cas, ensuite, par le masqueur de texte d'Odin
// (clés reconnues par leur forme, valeurs connues : variables, clés reçues, coffre, applis). Ne sont PAS rattrapés :
// un JSON coupé (le résumé était coupé à 160 caractères, c'est le cas le plus fréquent) n'est lu que par le masqueur
// de texte, donc une valeur ordinaire sous un nom de secret (« "pin":"4821" ») y reste lisible ; une valeur cachée
// entière seulement par son nom dans l'entrée, quand le résumé de l'outil la citait sans son nom ; une clé dont la
// forme n'est pas connue et qui n'est ni dans le coffre ni dans les variables.
//
// Dans cet ordre, une seule fois, depuis le service seulement (src/runtime.ts, `service`) :
//   1. coffre présent mais fermé ou illisible : rien, aucune marque (le passage attend un démarrage où il est lu) ;
//   2. verrou (memoire/masquage-actions.lock, créé en exclusif) : un autre processus le fait déjà → rien ;
//   3. rien à masquer : la marque seule (et « nettoyage fait » si un passage d'avant a été coupé après sa réécriture) ;
//   4. le fichier est lu et réécrit EN OCTETS : les lignes changées en mémoire, toutes les autres recopiées telles
//      quelles (même une ligne coupée par une panne au milieu d'un caractère, laissée et comptée). UNE réécriture :
//      fichier temporaire complet, forcé sur le disque, relu, vérifié ligne à ligne en octets (même nombre de lignes,
//      une ligne non prévue identique à l'octet près, une ligne prévue identique sauf son résumé), le journal revu
//      juste avant (s'il a changé entre-temps, rien n'est fait), puis renommé. Une étape ratée, ou Odin arrêté avant
//      le renommage : rien n'est changé, aucune marque, le démarrage suivant réessaie ; il en est prévenu une fois,
//      puis au plus une fois par semaine. Linux, macOS : l'ancien fichier reste ouvert pendant le passage, ce qu'un
//      autre processus d'Odin y écrit entre la dernière relecture et le renommage est recopié à la fin du nouveau (reste
//      une fenêtre de l'ordre de la microseconde, une écriture commencée juste après cette copie). Windows refuse de
//      remplacer un fichier ouvert : l'ancien est revu (sa taille) puis fermé juste avant le renommage ; un autre
//      processus qui le tient ouvert fait échouer le renommage (rien n'est changé, le démarrage suivant réessaie) ;
//   5. la marque, et une ligne au propriétaire (file « deferred ») : le nombre de lignes changées et de lignes laissées.
// Au moindre doute sur une ligne (pas du JSON, ou une ligne qu'on ne saurait pas réécrire à l'identique), elle est
// LAISSÉE telle quelle et comptée.

import { closeSync, existsSync, fstatSync, fsyncSync, openSync, readFileSync, readSync, renameSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { FICHIER_ACTIONS } from '../heimdall/actions-journal.ts';
import { masquerEntree } from '../core/masquer-appel.ts';
import { table, type CleTexte } from '../langue/tables.ts';
import { prendreVerrou } from './masquage-historique.ts';

export const MARQUE_MASQUAGE_ACTIONS = 'migration-masquage-actions';
/** Posée juste avant la réécriture, retirée après : trouvée au passage suivant, elle dit qu'un passage a été coupé. */
export const EN_COURS_MASQUAGE_ACTIONS = `${MARQUE_MASQUAGE_ACTIONS}:en-cours`;
const ECHEC_DIT = `${MARQUE_MASQUAGE_ACTIONS}:echec-dit`;
export const VERROU_MASQUAGE_ACTIONS = 'masquage-actions.lock';
const SEMAINE = 7 * 86_400_000;
/** La longueur gardée d'un résumé (la même qu'à l'écriture, src/heimdall/executer.ts). */
const RESUME_MAX = 160;

export interface MemoireActions { dir: string | null; getKv(k: string): string | undefined; setKv(k: string, v: string): void }

export interface MasquageActionsDeps {
  mu: MemoireActions;
  /** Le masqueur d'Odin, nourri au démarrage (variables, clés reçues, coffre, valeurs des applis). */
  masquer(texte: string): string;
  /** Faux quand le coffre existe mais n'a pas pu être lu au démarrage : le passage attend. */
  coffreLu?: boolean;
  /** La langue du propriétaire (Réglages → Voix), pour la ligne qui lui est dite. */
  langue?: string;
  /** Pour les essais : appelé juste avant le renommage du fichier réécrit (un arrêt simulé lève ici). */
  avantRenommage?(): void;
  /** Pour les essais : appelé juste après le renommage (un autre processus qui écrit encore dans l'ancien fichier). */
  apresRenommage?(): void;
  maintenant?(): number;
}

export interface ResultatMasquageActions { fait: boolean; raison?: 'deja' | 'rien' | 'fait-avant' | 'sans-dossier' | 'coffre' | 'verrou' | 'ecriture'; lignes: number; laissees: number; ms?: number }

/** Un texte dit au propriétaire, dans sa langue (sinon l'anglais, puis le français ; sans langue : le français). */
function texte(cle: CleTexte, langue: string | undefined, v: Record<string, string | number> = {}): string {
  const code = langue && langue !== 'auto' ? langue.toLowerCase().replace(/[-_].*$/, '') : undefined;
  for (const c of [...new Set([code, ...(code ? ['en', 'fr'] : ['fr', 'en'])].filter(Boolean) as string[])]) {
    const brut = table(c)?.textes[cle];
    if (brut) return brut.replace(/\{(\w+)\}/g, (_m, k: string) => String(v[k] ?? ''));
  }
  return cle;
}
/** La ligne dite au propriétaire quand c'est fait. Pur, sauf la lecture des fichiers de langue. */
export function ligneMasquageActions(langue: string | undefined, lignes: number, laissees: number): string {
  return texte('masquageActionsFait', langue, { n: lignes, l: laissees });
}

const objetJson = (s: string): unknown => { try { const v: unknown = JSON.parse(s); return v && typeof v === 'object' ? v : undefined; } catch { return undefined; } };

/**
 * Le résumé d'une ancienne ligne tel qu'il serait écrit aujourd'hui, autant qu'un texte seul le permet (voir l'en-tête).
 * Rend le résumé lui-même quand rien ne change. Pur.
 */
export function resumeMasque(resume: string, outil: string, masquer: (t: string) => string): string {
  let t = resume;
  // Le résumé par défaut d'un outil sans résumé à lui : « <outil> <ses paramètres en JSON> » (coupé s'il était long).
  const devant = `${outil} `;
  const prefixe = resume.startsWith(devant) && objetJson(resume.slice(devant.length)) !== undefined ? devant : '';
  const v = prefixe ? objetJson(resume.slice(devant.length)) : objetJson(resume);
  if (v !== undefined) {
    const m = masquerEntree(v, masquer, { outil });
    // (Rien de caché par les noms : le texte d'origine est gardé tel quel, sans être remis en forme.)
    if (JSON.stringify(m) !== JSON.stringify(v)) t = `${prefixe}${JSON.stringify(m)}`;
  }
  const masque = masquer(t);
  return masque === resume ? resume : masque.replace(/\s+/g, ' ').slice(0, RESUME_MAX);
}

/**
 * Une ligne du fichier telle qu'elle serait écrite aujourd'hui : `undefined` si rien ne change, `null` si elle laisse
 * un doute (laissée telle quelle). Seul le champ « resume » peut changer ; tous les autres restent à l'octet près. Pur.
 */
export function ligneActionMasquee(ligne: string, masquer: (t: string) => string): string | undefined | null {
  let v: unknown;
  try { v = JSON.parse(ligne); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.resume === undefined) return undefined;
  if (typeof o.resume !== 'string' || typeof o.outil !== 'string') return null;
  const resume = resumeMasque(o.resume, o.outil, masquer);
  if (resume === o.resume) return undefined;
  // Réécrite par JSON.stringify, elle doit redonner la ligne d'origine à l'identique : sinon, doute.
  if (JSON.stringify(o) !== ligne) return null;
  return JSON.stringify({ ...o, resume });
}

/** Ajoute une ligne à la file « deferred » (une seule fois) ; `sans` : une ligne d'avant à retirer (l'échec, réparé). */
function dire(mu: MemoireActions, t: string, sans?: string): void {
  try {
    const l = JSON.parse(mu.getKv('deferred') || '[]') as unknown;
    const file = Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string' && x !== sans) : [];
    if (!file.includes(t)) mu.setKv('deferred', JSON.stringify([...file, t].slice(-30)));
  } catch { /* file illisible : le journal suffit */ }
}

/** Les lignes d'un fichier, EN OCTETS, coupées à chaque « \n » (le dernier morceau est ce qui suit le dernier « \n »). */
function lignesOctets(b: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let k = 0;
  for (let i = b.indexOf(0x0a); i >= 0; i = b.indexOf(0x0a, k)) { out.push(b.subarray(k, i)); k = i + 1; }
  out.push(b.subarray(k));
  return out;
}

/**
 * Le fichier relu, en octets : mêmes lignes, une ligne non prévue identique à l'octet près (même une ligne coupée au
 * milieu d'un caractère), une ligne prévue identique à ce qui a été écrit et qui ne diffère de l'ancienne que par son
 * résumé. Lève sinon.
 */
function verifier(avant: Buffer[], relu: Buffer, prevues: Map<number, string>): void {
  const apres = lignesOctets(relu);
  if (avant.length !== apres.length) throw new Error('nombre de lignes différent');
  for (let i = 0; i < avant.length; i++) {
    const prevue = prevues.get(i);
    if (prevue === undefined) { if (!apres[i].equals(avant[i])) throw new Error(`ligne ${i + 1} changée sans raison`); continue; }
    if (!apres[i].equals(Buffer.from(prevue, 'utf8'))) throw new Error(`ligne ${i + 1} relue différente`);
    const a = JSON.parse(avant[i].toString('utf8')) as Record<string, unknown>, b = JSON.parse(apres[i].toString('utf8')) as Record<string, unknown>;
    const sansResume = (x: Record<string, unknown>) => JSON.stringify(Object.entries(x).filter(([k]) => k !== 'resume'));
    if (sansResume(a) !== sansResume(b)) throw new Error(`ligne ${i + 1} : un autre champ que le résumé a changé`);
  }
}

/**
 * Réécrit le journal d'un bloc, en octets : seules les lignes prévues changent, toutes les autres sont recopiées
 * telles quelles. Temporaire forcé sur le disque, relu, vérifié, journal revu, renommé ; lève (rien de changé) avant
 * le renommage. `fdOriginal` reste ouvert sur l'ancien fichier : une ligne qu'un autre processus d'Odin y ajoute
 * entre la dernière relecture et le renommage (il écrit dans l'ancien fichier, qui disparaît) est recopiée à la fin
 * du nouveau.
 */
function reecrire(fichier: string, ouvert: { fd?: number }, original: Buffer, lignes: Buffer[], prevues: Map<number, string>, d: Pick<MasquageActionsDeps, 'avantRenommage' | 'apresRenommage'>): void {
  const fdOriginal = ouvert.fd!;
  const parties: Buffer[] = [];
  lignes.forEach((l, i) => { if (i) parties.push(Buffer.from([0x0a])); const p = prevues.get(i); parties.push(p === undefined ? l : Buffer.from(p, 'utf8')); });
  const nouveau = Buffer.concat(parties);
  const tmp = `${fichier}.masquage.tmp`;
  try {
    const fd = openSync(tmp, 'w', 0o600);
    try { writeSync(fd, nouveau); fsyncSync(fd); } finally { closeSync(fd); }
    const relu = readFileSync(tmp);
    if (!relu.equals(nouveau)) throw new Error('fichier temporaire relu différent');
    verifier(lignes, relu, prevues);
    // Une ligne ajoutée avant cette relecture (une commande lancée à la main) : rien n'est fait, le prochain démarrage réessaie.
    if (!readFileSync(fichier).equals(original)) throw new Error('le journal a changé pendant le passage');
    d.avantRenommage?.();
    if (process.platform === 'win32') {
      // Windows refuse de remplacer un fichier ouvert : l'ancien est d'abord revu (une ligne ajoutée depuis la relecture
      // → rien n'est fait), puis fermé. Un autre processus qui le tient ouvert fait échouer le renommage : rien n'est
      // changé, le démarrage suivant réessaie ; rien ne se perd.
      if (fstatSync(fdOriginal).size !== original.length) throw new Error('le journal a changé pendant le passage');
      closeSync(fdOriginal); ouvert.fd = undefined;
    }
    renameSync(tmp, fichier);
  } finally { if (existsSync(tmp)) rmSync(tmp, { force: true }); }
  d.apresRenommage?.();
  if (ouvert.fd === undefined) return;
  // Après le renommage : ce qu'un autre processus a ajouté à l'ancien fichier depuis la relecture est recopié (rien ne
  // se perd). Revu jusqu'à ce que la taille ne bouge plus (trois fois au plus).
  // (Le renommage est fait : une erreur ici ne défait rien, elle est seulement dite au journal technique.)
  let copie = original.length;
  try {
    for (let essai = 0; essai < 3; essai++) {
      const taille = fstatSync(fdOriginal).size;
      if (taille <= copie) break;
      const fin = Buffer.alloc(taille - copie);
      readSync(fdOriginal, fin, 0, fin.length, copie);
      const fdN = openSync(fichier, 'a', 0o600);
      try { writeSync(fdN, fin); fsyncSync(fdN); } finally { closeSync(fdN); }
      copie = taille;
    }
  } catch (e) { console.error(`[masquage du journal des actions] lignes ajoutées pendant le renommage non recopiées (${(e as Error).name})`); }
}

/** Au démarrage du service : masque une seule fois les clés des anciennes lignes du journal des actions. Ne lève jamais. */
export function masquerJournalActions(d: MasquageActionsDeps): ResultatMasquageActions {
  const mu = d.mu, horloge = d.maintenant ?? Date.now, debut = horloge();
  let verrou: string | undefined;
  // L'ancien fichier, ouvert pendant le passage (fermé plus tôt sous Windows, voir `reecrire`).
  const ouvert: { fd?: number } = {};
  try {
    if (mu.getKv(MARQUE_MASQUAGE_ACTIONS)) return { fait: false, raison: 'deja', lignes: 0, laissees: 0 };
    if (!mu.dir) return { fait: false, raison: 'sans-dossier', lignes: 0, laissees: 0 };
    if (d.coffreLu === false) {
      console.error('[masquage du journal des actions] coffre fermé ou illisible : j\'attends un démarrage où ses valeurs sont connues (rien n\'est changé)');
      return { fait: false, raison: 'coffre', lignes: 0, laissees: 0 };
    }
    const f = join(mu.dir, VERROU_MASQUAGE_ACTIONS);
    if (!prendreVerrou(f, debut)) {
      console.error('[masquage du journal des actions] un autre processus d\'Odin le fait déjà : rien ici');
      return { fait: false, raison: 'verrou', lignes: 0, laissees: 0 };
    }
    verrou = f;
    if (mu.getKv(MARQUE_MASQUAGE_ACTIONS)) return { fait: false, raison: 'deja', lignes: 0, laissees: 0 };
    const fichier = join(mu.dir, FICHIER_ACTIONS);
    // Lu EN OCTETS, par un descripteur gardé ouvert jusqu'à la fin (voir `reecrire`).
    if (existsSync(fichier)) ouvert.fd = openSync(fichier, 'r');
    const original = ouvert.fd === undefined ? Buffer.alloc(0) : readFileSync(ouvert.fd);
    const lignes = lignesOctets(original);
    console.error(`[masquage du journal des actions] je repasse une fois sur ${lignes.filter((l) => l.length).length} ligne(s) (le résumé de chaque action)`);
    const prevues = new Map<number, string>();
    let laissees = 0;
    lignes.forEach((b, i) => {
      if (!b.length) return;
      const l = b.toString('utf8');
      // Une ligne qui n'est pas de l'UTF-8 exact (coupée par une panne au milieu d'un caractère) : laissée, comptée.
      if (!Buffer.from(l, 'utf8').equals(b)) { laissees++; return; }
      let m: string | undefined | null;
      try { m = ligneActionMasquee(l, d.masquer); } catch { m = null; }
      if (m === null) laissees++; else if (m !== undefined) prevues.set(i, m);
    });
    const at = new Date(debut).toISOString();
    if (!prevues.size) {
      const coupe = Boolean(mu.getKv(EN_COURS_MASQUAGE_ACTIONS));
      mu.setKv(MARQUE_MASQUAGE_ACTIONS, JSON.stringify({ at, etat: coupe ? 'fait-avant' : 'rien', lignes: 0, laissees }));
      if (coupe) { mu.setKv(EN_COURS_MASQUAGE_ACTIONS, ''); dire(mu, texte('masquageActionsFaitAvant', d.langue), texte('masquageActionsRate', d.langue)); }
      console.error(`[masquage du journal des actions] ${coupe ? 'déjà fait par un passage coupé avant sa marque' : 'rien à masquer'} (${horloge() - debut} ms)`);
      return { fait: false, raison: coupe ? 'fait-avant' : 'rien', lignes: 0, laissees };
    }
    mu.setKv(EN_COURS_MASQUAGE_ACTIONS, at);
    try { reecrire(fichier, ouvert, original, lignes, prevues, d); } catch (e) {
      mu.setKv(EN_COURS_MASQUAGE_ACTIONS, '');
      // (Seulement le message de la réécriture, qui ne cite jamais une ligne lue.)
      console.error(`[masquage du journal des actions] réécriture ratée, rien n'est changé : ${(e as Error).message}`);
      const dejaDit = Number(mu.getKv(ECHEC_DIT) || 0);
      if (!dejaDit || debut - dejaDit >= SEMAINE) { dire(mu, texte('masquageActionsRate', d.langue)); mu.setKv(ECHEC_DIT, String(debut)); }
      return { fait: false, raison: 'ecriture', lignes: 0, laissees };
    }
    const ms = horloge() - debut, n = prevues.size;
    mu.setKv(MARQUE_MASQUAGE_ACTIONS, JSON.stringify({ at, etat: 'fait', lignes: n, laissees, ms }));
    mu.setKv(EN_COURS_MASQUAGE_ACTIONS, '');
    dire(mu, ligneMasquageActions(d.langue, n, laissees), texte('masquageActionsRate', d.langue));
    console.error(`[masquage du journal des actions] ${n} ligne(s) masquée(s)${laissees ? `, ${laissees} laissée(s) telle(s) quelle(s)` : ''}, en ${ms} ms`);
    return { fait: true, lignes: n, laissees, ms };
  } catch (e) {
    // (Seulement le nom de l'erreur : son message pourrait citer une ligne lue.)
    console.error(`[masquage du journal des actions] arrêté (${(e as Error).name}) : rien d'autre n'est changé, le démarrage continue`);
    return { fait: false, lignes: 0, laissees: 0 };
  } finally {
    if (ouvert.fd !== undefined) try { closeSync(ouvert.fd); } catch { /* rien */ }
    if (verrou) try { rmSync(verrou, { force: true }); } catch { /* repris plus tard s'il reste (processus disparu) */ }
  }
}
