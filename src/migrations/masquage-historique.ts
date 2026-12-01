// Migration « les clés des anciennes lignes masquées » : décision du propriétaire du 01/12/2026 (« Oui, au prochain
// démarrage », puis « Aucune copie » : le nettoyage est définitif, sans retour en arrière). Depuis cette date, les
// paramètres des outils et les consignes des sous-agents sont gardés masqués ; les lignes plus anciennes gardaient
// encore les clés en clair. Odin repasse UNE fois sur son historique et masque comme le fait maintenant l'écriture,
// SEULEMENT :
//   - les paramètres des appels d'outils (messages.tool_calls), par `masquerEntree`, dans TOUTES les conversations,
//     celles des membres de sa famille et des messageries comprises : ce sont les paramètres qu'Odin a donnés à un
//     outil, pas le message d'une personne. Cela comprend le texte qu'Odin avait écrit dans un fichier (le paramètre
//     « content » d'une écriture) : l'historique de l'écriture est masqué, le fichier lui-même n'est pas touché ;
//   - les consignes données aux sous-agents (le texte « user » des conversations `…:sub:<moment>:<n>`, écrit par le
//     modèle).
// JAMAIS le texte de ses messages, ni de ceux des membres de sa famille ou des autres personnes : il les garde tels
// quels (décision du 01/12 : « Masquer à l'affichage seulement »). Le texte des réponses d'Odin et des résultats
// d'outils l'était déjà à l'écriture : il n'est pas touché.
//
// Seulement depuis le service (src/runtime.ts, `service`), jamais pour une commande « odin … » lancée à la main ; et un
// verrou (memoire/masquage.lock, créé en exclusif) empêche deux passages en même temps. Dans cet ordre, une seule fois :
//   1. coffre présent mais fermé ou illisible au démarrage : rien, AUCUNE marque ; le passage attend un démarrage où
//      ses valeurs sont connues (sinon les mots de passe connus du coffre seul resteraient en clair pour de bon). Les
//      autres valeurs que les applis ajoutent au masqueur au démarrage sont chargées avant (src/runtime.ts) ;
//   2. une ligne de journal avant de commencer (combien de lignes à relire) ;
//   3. rien à masquer : la marque seule. Si un passage précédent avait été coupé juste après sa réécriture (avant la
//      marque), il le lui dit en une ligne (« nettoyage fait »), sans compte : il ne le connaît plus ;
//   4. les lignes masquées en mémoire, puis UNE réécriture du fichier des messages : fichier temporaire complet, forcé
//      sur le disque, relu et vérifié (même nombre de lignes, mêmes numéros dans le même ordre, seules les lignes
//      prévues diffèrent), puis renommé. Chaque ligne garde sa place : l'ordre des conversations ne peut pas bouger.
//      Une étape ratée (ou Odin arrêté avant le renommage) : rien n'est changé, aucune marque, le démarrage suivant
//      réessaie ; il en est prévenu une fois, puis au plus une fois par semaine si cela se répète (un fichier tenu par
//      un autre programme) ;
//   5. la marque, le temps pris au journal, et une ligne au propriétaire (file « deferred » : son prochain message
//      d'Odin ou le rapport du matin) : le nombre de lignes changées et de lignes laissées.
// Pas de copie d'avant (sa réponse) : donc, au moindre doute sur une ligne (paramètres qui ne sont pas du JSON, forme
// inconnue), elle est LAISSÉE telle quelle et comptée. Le mode privé ne garde rien sur le disque : rien à repasser.
// Hors de ce passage : la corbeille (conversations effacées, gardées 7 jours), les résumés et les fils écrits avant,
// la dernière trace de chaque conversation (`trace:*`, réécrite au tour suivant, masquée à l'affichage), et la copie
// laissée par la migration d'avant (memoire/avant-conversation-unique-*).

import { closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { Mnemosyne } from '../muninn/store.ts';
import { masquerEntree } from '../core/masquer-appel.ts';

export const MARQUE_MASQUAGE = 'migration-masquage-historique';
/** Posée juste avant la réécriture, retirée après : trouvée au passage suivant, elle dit qu'un passage a été coupé. */
export const EN_COURS_MASQUAGE = `${MARQUE_MASQUAGE}:en-cours`;
/** Le moment où l'échec lui a été dit (au plus une fois par semaine). */
const ECHEC_DIT = `${MARQUE_MASQUAGE}:echec-dit`;
export const VERROU_MASQUAGE = 'masquage.lock';
const SEMAINE = 7 * 86_400_000;
const VERROU_PERIME = 30 * 60_000;

export type MemoireMasquage = Pick<Mnemosyne, 'dir' | 'getKv' | 'setKv' | 'tousLesMessages' | 'remplacerMessages'>;
type Ligne = ReturnType<Mnemosyne['tousLesMessages']>[number];

export interface MasquageDeps {
  mu: MemoireMasquage;
  /** Le masqueur d'Odin, nourri au démarrage (variables, clés reçues, coffre, valeurs des applis). */
  masquer(texte: string): string;
  /** Faux quand le coffre existe mais n'a pas pu être lu au démarrage : le passage attend. */
  coffreLu?: boolean;
  /** La langue du propriétaire (Réglages → Voix), pour la ligne qui lui est dite. */
  langue?: string;
  /** Pour les essais : appelé juste avant le renommage du fichier réécrit (un arrêt simulé lève ici). */
  avantRenommage?(): void;
  maintenant?(): number;
}

export interface ResultatMasquage { fait: boolean; raison?: 'deja' | 'rien' | 'fait-avant' | 'sans-dossier' | 'coffre' | 'verrou' | 'ecriture'; lignes: number; laissees: number; ms?: number }

// Les lignes au propriétaire, dans sa langue ; une langue sans texte reçoit l'anglais, aucune (ou « auto ») le français.
const DIT: Record<string, { fait: (n: number, l: number) => string; faitAvant: string; rate: string }> = {
  fr: {
    fait: (n, l) => `🔐 J'ai masqué les clés restées lisibles dans ${n} ancienne(s) ligne(s) de mon historique : les paramètres de mes anciens appels d'outils (y compris le texte que j'avais écrit dans des fichiers — l'historique de l'écriture est masqué, le fichier lui-même n'est pas touché) et les consignes de mes sous-agents. Tes messages ne sont pas touchés.${l ? ` ${l} ligne(s) au format inattendu laissée(s) telle(s) quelle(s).` : ''} C'est définitif.`,
    faitAvant: '🔐 Le nettoyage des clés de mon ancien historique est fait (il avait été interrompu juste avant la fin ; je ne sais plus combien de lignes il a changées). Tes messages ne sont pas touchés.',
    rate: '🔐 Je n\'ai pas pu masquer les clés de mon ancien historique (l\'écriture du fichier a échoué) : rien n\'est changé, je réessaierai au prochain démarrage.',
  },
  en: {
    fait: (n, l) => `🔐 I masked the keys still readable in ${n} old line(s) of my history: the parameters of my old tool calls (including text I had written into files — the history of the write is masked, the file itself is untouched) and the instructions to my sub-agents. Your messages are untouched.${l ? ` ${l} line(s) in an unexpected format left as they were.` : ''} This is final.`,
    faitAvant: '🔐 The cleanup of the keys in my old history is done (it had been interrupted just before the end; I no longer know how many lines it changed). Your messages are untouched.',
    rate: '🔐 I could not mask the keys in my old history (writing the file failed): nothing was changed, I will try again at the next start.',
  },
  es: {
    fait: (n, l) => `🔐 He ocultado las claves que seguían legibles en ${n} línea(s) antigua(s) de mi historial: los parámetros de mis antiguas llamadas a herramientas (incluido el texto que había escrito en archivos — se oculta el historial de la escritura, el archivo no se toca) y las instrucciones a mis subagentes. Tus mensajes no se tocan.${l ? ` ${l} línea(s) con un formato inesperado se quedan como estaban.` : ''} Es definitivo.`,
    faitAvant: '🔐 La limpieza de las claves de mi historial antiguo está hecha (se había interrumpido justo antes del final; ya no sé cuántas líneas cambió). Tus mensajes no se tocan.',
    rate: '🔐 No he podido ocultar las claves de mi historial antiguo (falló la escritura del archivo): no se ha cambiado nada, lo intentaré en el próximo arranque.',
  },
  de: {
    fait: (n, l) => `🔐 Ich habe die noch lesbaren Schlüssel in ${n} alten Zeile(n) meines Verlaufs maskiert: die Parameter meiner alten Werkzeugaufrufe (auch Text, den ich in Dateien geschrieben hatte — der Verlauf des Schreibens ist maskiert, die Datei selbst bleibt unverändert) und die Anweisungen an meine Unteragenten. Deine Nachrichten bleiben unverändert.${l ? ` ${l} Zeile(n) in unerwartetem Format bleiben unverändert.` : ''} Das ist endgültig.`,
    faitAvant: '🔐 Die Bereinigung der Schlüssel in meinem alten Verlauf ist erledigt (sie wurde kurz vor dem Ende unterbrochen; ich weiß nicht mehr, wie viele Zeilen sie geändert hat). Deine Nachrichten bleiben unverändert.',
    rate: '🔐 Ich konnte die Schlüssel in meinem alten Verlauf nicht maskieren (das Schreiben der Datei ist fehlgeschlagen): nichts wurde geändert, ich versuche es beim nächsten Start erneut.',
  },
};
const dit = (langue: string | undefined) => { const code = (langue ?? '').toLowerCase().replace(/[-_].*$/, '').replace(/^auto$/, ''); return DIT[code] ?? (code ? DIT.en : DIT.fr); };
/** La ligne dite au propriétaire quand c'est fait, dans la langue donnée (sinon l'anglais, puis le français). Pur. */
export function ligneMasquage(langue: string | undefined, lignes: number, laissees: number): string { return dit(langue).fait(lignes, laissees); }

const estObjet = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
/** Une conversation de sous-agent : `<conversation>:sub:<moment>:<n>` (src/core/agent.ts, `delegate`). */
const SOUS_AGENT = /:sub:[a-z0-9]+:\d+$/;

/**
 * Une ligne telle qu'elle serait écrite aujourd'hui ; `undefined` si rien ne change ; `null` si sa forme laisse un
 * doute (elle est alors laissée telle quelle). Seuls les paramètres d'outils et la consigne d'un sous-agent. Pur.
 */
export function ligneMasquee(l: Ligne, masquer: (t: string) => string): Ligne | undefined | null {
  let tool_calls = l.tool_calls, content = l.content;
  if (l.tool_calls) {
    let appels: unknown;
    try { appels = JSON.parse(l.tool_calls); } catch { return null; }
    if (!Array.isArray(appels) || !appels.every((c) => estObjet(c) && typeof c.name === 'string' && estObjet(c.input))) return null;
    const masques = appels.map((c: Record<string, unknown>) => ({ ...c, input: masquerEntree(c.input, masquer, { outil: c.name as string }) }));
    const t = JSON.stringify(masques);
    if (t !== JSON.stringify(appels)) tool_calls = t;
  }
  if (l.role === 'user' && SOUS_AGENT.test(l.session_id)) {
    if (typeof l.content !== 'string') return null;
    content = masquer(l.content);
  }
  return tool_calls === l.tool_calls && content === l.content ? undefined : { ...l, tool_calls, content };
}

/** Ajoute une ligne à la file « deferred » (une seule fois) ; `sans` : une ligne d'avant à retirer (l'échec, réparé). */
function dire(mu: MemoireMasquage, texte: string, sans?: string): void {
  try {
    const l = JSON.parse(mu.getKv('deferred') || '[]') as unknown;
    const file = Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string' && x !== sans) : [];
    if (!file.includes(texte)) mu.setKv('deferred', JSON.stringify([...file, texte].slice(-30)));
  } catch { /* file illisible : le journal suffit */ }
}

const vivant = (pid: unknown): boolean => {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
};

/**
 * Le verrou : un fichier créé en exclusif (« wx »), avec le numéro du processus et l'heure. Un verrou laissé par un
 * processus qui n'existe plus, ou plus vieux que 30 minutes, est repris. Rend vrai si on l'a. Lève sur une autre erreur.
 */
export function prendreVerrou(fichier: string, maintenant: number): boolean {
  for (let essai = 0; essai < 2; essai++) {
    try {
      const fd = openSync(fichier, 'wx', 0o600);
      try { writeSync(fd, JSON.stringify({ pid: process.pid, at: maintenant })); } finally { closeSync(fd); }
      return true;
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
    let perime: boolean;
    try {
      const o = JSON.parse(readFileSync(fichier, 'utf8')) as { pid?: unknown; at?: unknown };
      perime = !vivant(o.pid) || typeof o.at !== 'number' || maintenant - o.at > VERROU_PERIME;
    } catch {
      // Illisible : peut-être en train d'être écrit par l'autre processus ; repris seulement s'il est vieux.
      try { perime = maintenant - statSync(fichier).mtimeMs > 60_000; } catch { perime = true; }
    }
    if (!perime) return false;
    rmSync(fichier, { force: true });
  }
  return false;
}

/** Au démarrage du service : masque une seule fois les clés des anciennes lignes (voir l'en-tête). Ne lève jamais. */
export function masquerHistorique(d: MasquageDeps): ResultatMasquage {
  const mu = d.mu, horloge = d.maintenant ?? Date.now, debut = horloge();
  let verrou: string | undefined;
  try {
    if (mu.getKv(MARQUE_MASQUAGE)) return { fait: false, raison: 'deja', lignes: 0, laissees: 0 };
    if (!mu.dir) return { fait: false, raison: 'sans-dossier', lignes: 0, laissees: 0 };
    if (d.coffreLu === false) {
      console.error('[masquage de l\'historique] coffre fermé ou illisible : j\'attends un démarrage où ses valeurs sont connues (rien n\'est changé)');
      return { fait: false, raison: 'coffre', lignes: 0, laissees: 0 };
    }
    const f = join(mu.dir, VERROU_MASQUAGE);
    if (!prendreVerrou(f, debut)) {
      console.error('[masquage de l\'historique] un autre processus d\'Odin le fait déjà : rien ici');
      return { fait: false, raison: 'verrou', lignes: 0, laissees: 0 };
    }
    verrou = f;
    // (Relue sous le verrou : l'autre processus a pu finir entre-temps.)
    if (mu.getKv(MARQUE_MASQUAGE)) return { fait: false, raison: 'deja', lignes: 0, laissees: 0 };
    const toutes = mu.tousLesMessages();
    console.error(`[masquage de l'historique] je repasse une fois sur ${toutes.length} ligne(s) (paramètres d'outils, consignes des sous-agents)`);
    const apres: Ligne[] = [];
    let laissees = 0;
    for (const l of toutes) {
      let m: Ligne | undefined | null;
      try { m = ligneMasquee(l, d.masquer); } catch { m = null; }
      if (m === null) { laissees++; continue; }
      if (m) apres.push(m);
    }
    const at = new Date(debut).toISOString();
    if (!apres.length) {
      const coupe = Boolean(mu.getKv(EN_COURS_MASQUAGE));
      mu.setKv(MARQUE_MASQUAGE, JSON.stringify({ at, etat: coupe ? 'fait-avant' : 'rien', lignes: 0, laissees }));
      if (coupe) { mu.setKv(EN_COURS_MASQUAGE, ''); dire(mu, dit(d.langue).faitAvant, dit(d.langue).rate); }
      console.error(`[masquage de l'historique] ${coupe ? 'déjà fait par un passage coupé avant sa marque' : 'rien à masquer'} (${horloge() - debut} ms)`);
      return { fait: false, raison: coupe ? 'fait-avant' : 'rien', lignes: 0, laissees };
    }
    mu.setKv(EN_COURS_MASQUAGE, at);
    let n: number;
    try { n = mu.remplacerMessages(apres, { avantRenommage: d.avantRenommage }); } catch (e) {
      mu.setKv(EN_COURS_MASQUAGE, '');
      // (Seulement le message de la réécriture, qui ne cite jamais une ligne lue.)
      console.error(`[masquage de l'historique] réécriture ratée, rien n'est changé : ${(e as Error).message}`);
      const dejaDit = Number(mu.getKv(ECHEC_DIT) || 0);
      if (!dejaDit || debut - dejaDit >= SEMAINE) { dire(mu, dit(d.langue).rate); mu.setKv(ECHEC_DIT, String(debut)); }
      return { fait: false, raison: 'ecriture', lignes: 0, laissees };
    }
    const ms = horloge() - debut;
    mu.setKv(MARQUE_MASQUAGE, JSON.stringify({ at, etat: 'fait', lignes: n, laissees, ms }));
    mu.setKv(EN_COURS_MASQUAGE, '');
    dire(mu, ligneMasquage(d.langue, n, laissees), dit(d.langue).rate);
    console.error(`[masquage de l'historique] ${n} ligne(s) masquée(s)${laissees ? `, ${laissees} laissée(s) telle(s) quelle(s)` : ''}, en ${ms} ms`);
    return { fait: true, lignes: n, laissees, ms };
  } catch (e) {
    // (Seulement le nom de l'erreur : son message pourrait citer une ligne lue.)
    console.error(`[masquage de l'historique] arrêté (${(e as Error).name}) : rien d'autre n'est changé, le démarrage continue`);
    return { fait: false, lignes: 0, laissees: 0 };
  } finally {
    if (verrou) try { rmSync(verrou, { force: true }); } catch { /* repris plus tard s'il reste (processus disparu) */ }
  }
}
