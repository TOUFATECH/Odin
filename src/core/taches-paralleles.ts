// Plusieurs demandes en même temps dans une conversation (demande du propriétaire, 01/12) : chaque demande devient
// une tâche (une mission) qui avance tout de suite, en même temps que les autres. Sans limite pour LUI seul ; pour tout
// autre (famille, inconnus, clé d'accès, courriels, appels), une tâche à la fois par conversation, comme avant (la
// passerelle garde sa file pour eux).
//
//   - Deux tâches qui touchent à la même chose passent l'une après l'autre, et Odin le dit. « La même chose » se voit
//     au moment où l'action s'exécute (après la décision de Heimdall et ton accord : une action qui attend ton « oui »
//     ne bloque rien), jamais par les mots de la demande : la cible de l'action (un chemin de fichier, un appareil, une
//     appli), sinon l'outil d'action lui-même. Une commande sur la machine peut toucher n'importe quel fichier : elle
//     passe seule face aux fichiers et aux autres commandes de SA conversation (pas face aux lumières, aux envois, aux
//     rappels, ni aux autres conversations). Le navigateur est un seul appareil : la tâche qui s'en sert le garde
//     jusqu'à sa fin. Les lectures restent libres.
//   - Une tâche qui a besoin du résultat d'une autre l'attend (outil `tache_attendre`), puis reprend avec lui ; un
//     message qui parle d'une tâche en cours agit sur elle (`tache_arreter`, `tache_preciser`) au lieu de refaire. Le
//     modèle décide, d'après la liste des tâches en cours qu'il reçoit (toutes les langues) ; le code ne lit aucun mot.
//   - Pas d'attente en rond : verrous et attentes forment un seul graphe « qui attend qui », vérifié à chaque nouvelle
//     attente ; une attente qui fermerait la boucle est refusée tout de suite, avec la raison.
//
// Le registre vit dans le processus (une tâche ne survit pas à un redémarrage d'Odin : la mission, elle, reste dans la
// mémoire, avec son état). Il ne garde rien du contenu au-delà de quelques heures. Ce qu'il dit à la personne vient des
// fichiers de langue (src/langue/langues/*.json, textes « tache… ») : la langue réglée, sinon l'anglais, puis le français.

import { resolve } from 'node:path';
import { wrapUntrusted } from '../heimdall/injection.ts';
import { table, type CleTexte } from '../langue/tables.ts';
import { dansLaMission, missionCourante } from '../muninn/mission-courante.ts';
import { obj, str, type Tool, type ToolResult } from '../tools/registry.ts';
import type { Risk } from '../types.ts';

/** Un identifiant de mission neuf (même forme que ceux de l'agent). */
export function nouvelleMission(): string { return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

/** Un texte dit à la personne, dans sa langue (sinon l'anglais, puis le français). Pur, sauf la lecture des tables. */
export function texteTache(cle: CleTexte, langue: string | undefined, v: Record<string, string | number> = {}): string {
  const code = langue && langue !== 'auto' ? langue.toLowerCase().replace(/[-_].*$/, '') : undefined;
  // (Comme « pas encore » : sans langue réglée, le français d'abord, puis l'anglais.)
  for (const c of [...new Set([code, ...(code ? ['en', 'fr'] : ['fr', 'en'])].filter(Boolean) as string[])]) {
    const brut = table(c)?.textes[cle];
    if (brut) return brut.replace(/\{(\w+)\}/g, (_m, k: string) => String(v[k] ?? ''));
  }
  return cle;
}

export interface Tache {
  id: string; sessionId: string; numero: number; demande: string;
  /** La demande complète, ses mots tels quels (ses messages sont gardés tels quels, masqués à l'affichage), pour la
   *  transmettre comme précision à une autre tâche. `demande`, elle, est masquée : elle est montrée. */
  texteDemande: string;
  /** La demande vient d'une personne de confiance (son texte peut être cité aux autres tâches de la conversation). */
  fiable: boolean;
  /** La langue réglée d'Odin, pour ce qu'il dit de cette tâche. */
  langue?: string;
  debut: number; fin?: number;
  etat: 'en cours' | 'finie' | 'arrêtée' | 'échouée';
  raison?: string; texte?: string; tainted?: boolean;
  /** Une autre tâche de la conversation a tourné en même temps : la réponse dit à quelle demande elle répond. */
  enParallele: boolean;
  /** Ce qu'Odin dit en fin de réponse (une attente sur une autre tâche). */
  notices: string[];
  /** Les tâches dont elle attend le résultat (tache_attendre). */
  attend: Set<string>;
  /** Les précisions de lui arrivées par une autre demande : lues au prochain pas (`lue` dit à l'envoyeur si elles l'ont été). */
  precisions: Array<{ texte: string; lue: (oui: boolean) => void; de: number; plusAttendue?: boolean }>;
  /** La conversation a lu un contenu extérieur (posé à chaque appel d'outil par l'agent). */
  marquee?: boolean;
  /** La dernière action lancée (pour dire où elle en est). */
  dernierOutil?: string;
  fini: Promise<void>;
  finir: () => void;
}

/** Ce que renvoie un tour de l'agent (seuls ces champs servent ici). */
interface TourLike { text: string; tainted: boolean; stopReason: string; notices: string[] }

export class AttenteEnRond extends Error {}

type Mode = 'appel' | 'tache';
type Sorte = 'navigateur' | 'commande' | 'fichier' | 'objet' | 'outil';
export interface Ressource { cle: string; mode: Mode; sorte: Sorte; outil: string }
interface Pris extends Ressource { tache: string; session: string }
interface Tenu extends Pris { jeton: number }
interface EnFile { jeton: number; tache: string; res: Pris[]; ok: () => void }

/**
 * Deux ressources se gênent : même clé (un fichier, un appareil, l'outil, le navigateur) ; ou une commande sur la
 * machine face à un fichier ou une autre commande de la MÊME conversation.
 */
function gene(a: Pris, b: Pris): boolean {
  if (a.sorte === 'commande' || b.sorte === 'commande') {
    if (a.session !== b.session) return false;
    const autre = a.sorte === 'commande' ? b : a;
    return autre.sorte === 'commande' || autre.sorte === 'fichier';
  }
  return a.cle === b.cle;
}

const GARDE_MS = 6 * 3600_000, GARDE_PAR_CONVERSATION = 50, RANG_MAX_MS = 10_000;
/** Les plafonds de la conversation entière (les mêmes nombres que ceux de Heimdall pour un tour). */
const ENVOIS_MAX = 3, ECRITURES_MAX = 10;
const extrait = (s: string, n = 100) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export class Taches {
  private readonly parId = new Map<string, Tache>();
  private readonly parSession = new Map<string, Tache[]>();
  private readonly compteurs = new Map<string, number>();
  /** Arrêter une tâche (posé par la passerelle, qui tient son signal d'arrêt). */
  private readonly arrets = new Map<string, () => void>();
  private tenus: Tenu[] = [];
  private file: EnFile[] = [];
  private jeton = 0;

  // ---------- Les tâches d'une conversation ----------

  /** Lance `fn` comme la tâche `info.id` de la conversation : rangée, suivie, ses verrous rendus à la fin. */
  async executer<T extends TourLike>(info: { id: string; sessionId: string; demande: string; texte?: string; fiable: boolean; langue?: string }, fn: () => Promise<T>): Promise<T> {
    const t = this.ouvrir(info);
    try {
      const r = await dansLaMission({ id: t.id, sessionId: t.sessionId }, fn);
      this.fermer(t, r.stopReason === 'aborted' ? 'arrêtée' : 'finie', r.stopReason, r.text, r.tainted);
      for (const n of t.notices) if (!r.notices.includes(n)) r.notices.push(n);
      return r;
    } catch (e) {
      this.fermer(t, 'échouée', 'error', (e as Error)?.message ?? String(e), false);
      // Finie en erreur : ce qu'elle avait à dire (une précision arrivée trop tard) part avec l'erreur ; la passerelle
      // l'envoie à la personne (src/bifrost/gateway.ts, `runTurn`).
      if (t.notices.length && e && typeof e === 'object') { try { (e as { notices?: string[] }).notices = [...((e as { notices?: string[] }).notices ?? []), ...t.notices]; } catch { /* erreur gelée : rien */ } }
      throw e;
    } finally { this.rendreTout(t.id); }
  }

  private ouvrir(info: { id: string; sessionId: string; demande: string; texte?: string; fiable: boolean; langue?: string }): Tache {
    this.menage();
    const autres = this.enCours(info.sessionId);
    // Les numéros repartent de 1 quand plus rien ne tourne dans la conversation (« la demande n°2 » reste courte).
    const numero = (autres.length ? this.compteurs.get(info.sessionId) ?? 0 : 0) + 1;
    // Plus rien ne tournait : les compteurs de la conversation repartent de zéro (rien de ce qu'une tâche seule a fait n'y entre).
    if (!autres.length) this.compteursActions.delete(info.sessionId);
    this.compteurs.set(info.sessionId, numero);
    let finir = () => {};
    const fini = new Promise<void>((r) => { finir = r; });
    const t: Tache = { ...info, texteDemande: (info.texte ?? info.demande).slice(0, 4000), demande: extrait(info.demande, 300), numero, debut: Date.now(), etat: 'en cours', enParallele: false, notices: [], attend: new Set(), precisions: [], fini, finir };
    if (autres.length) { t.enParallele = true; for (const a of autres) a.enParallele = true; }
    this.parId.set(t.id, t);
    const l = this.parSession.get(t.sessionId) ?? [];
    l.push(t); this.parSession.set(t.sessionId, l);
    return t;
  }

  private fermer(t: Tache, etat: Tache['etat'], raison: string, texte: string, tainted: boolean): void {
    Object.assign(t, { etat, raison, texte, tainted, fin: Date.now() });
    t.attend.clear();
    // Une précision arrivée trop tard (la tâche finissait) n'est pas perdue en silence : l'envoyeur l'apprend ; s'il
    // n'attend plus (il a déjà répondu « pas encore lue »), c'est la réponse de cette tâche qui le dit.
    for (const p of t.precisions.splice(0)) {
      p.lue(false);
      if (p.plusAttendue) { const note = texteTache('tachePrecisionNonLue', t.langue, { n: p.de }); if (!t.notices.includes(note)) t.notices.push(note); }
    }
    t.finir();
  }

  private menage(): void {
    const limite = Date.now() - GARDE_MS;
    for (const [s, l] of this.parSession) {
      const garde = l.filter((t) => t.etat === 'en cours' || (t.fin ?? 0) >= limite).slice(-GARDE_PAR_CONVERSATION);
      for (const t of l) if (!garde.includes(t)) this.parId.delete(t.id);
      if (garde.length) this.parSession.set(s, garde); else this.parSession.delete(s);
    }
  }

  /**
   * Pour les essais seulement : oublie tout (tâches, verrous, files, billets, compteurs). Ce qui attendait un verrou ou
   * un rang est libéré, pour qu'un essai rouge ne laisse rien qui fasse rougir les suivants.
   */
  viderPourEssais(): void {
    const enFile = this.file.splice(0);
    const attentes = [...this.billets.values()].flatMap((b) => b.attentes);
    this.parId.clear(); this.parSession.clear(); this.compteurs.clear(); this.arrets.clear(); this.compteursActions.clear();
    this.tenus = []; this.billets.clear(); this.chaines.clear();
    for (const f of enFile) f.ok();
    for (const f of attentes) f();
  }

  get(id: string): Tache | undefined { return this.parId.get(id); }
  /** La tâche du fil d'exécution (sous-agents compris : ils travaillent pour elle). */
  courante(): Tache | undefined { const m = missionCourante(); return m ? this.parId.get(m.id) : undefined; }
  enCours(sessionId: string): Tache[] { return (this.parSession.get(sessionId) ?? []).filter((t) => t.etat === 'en cours'); }
  /** D'autres tâches que `ici` tournent dans la conversation (la compaction attend alors). */
  autresEnCours(sessionId: string, ici: string | undefined): boolean { return this.enCours(sessionId).some((t) => t.id !== ici); }

  /** La passerelle dit comment arrêter la tâche `id` (son signal) ; rendu : de quoi l'oublier. */
  brancherArret(id: string, arreter: () => void): () => void { this.arrets.set(id, arreter); return () => { if (this.arrets.get(id) === arreter) this.arrets.delete(id); }; }

  /** En tête de la réponse d'une tâche qui a tourné avec d'autres : à quelle demande elle répond. Vide sinon. */
  enTete(id: string): string {
    const t = this.parId.get(id);
    if (!t?.enParallele) return '';
    return `${t.fiable ? texteTache('tacheEnTete', t.langue, { n: t.numero, demande: extrait(t.demande, 80) }) : texteTache('tacheEnTeteSeul', t.langue, { n: t.numero })}\n\n`;
  }

  /** La ligne qui dit à quelle tâche appartient une demande de validation (vide quand une seule tâche tourne). */
  ligneValidation(): string {
    const t = this.courante();
    if (!t?.enParallele) return '';
    return t.fiable ? texteTache('tacheValidation', t.langue, { n: t.numero, demande: extrait(t.demande, 80) }) : texteTache('tacheValidationSeul', t.langue, { n: t.numero });
  }

  /**
   * Pour le prompt de la tâche `ici` : les autres demandes de la conversation qu'elle ne voit pas dans son historique
   * (celles qui tournent encore, avec où elles en sont ; celles finies après son départ). Vide quand elle est seule.
   */
  blocPrompt(ici: string | undefined): string | undefined {
    const moi = ici ? this.parId.get(ici) : undefined;
    if (!moi) return undefined;
    const autres = (this.parSession.get(moi.sessionId) ?? []).filter((t) => t.id !== moi.id && (t.etat === 'en cours' || (t.fin ?? 0) >= moi.debut));
    if (!autres.length) return undefined;
    return autres.map((t) => `- n°${t.numero} (identifiant ${t.id}) : ${t.fiable ? `« ${extrait(t.demande, 160)} »` : '(demande d\'un interlocuteur non fiable, texte non repris)'} — ${t.etat === 'en cours' ? `en cours${t.dernierOutil ? `, dernière action : ${t.dernierOutil}` : ', pas encore d\'action'}` : `${t.etat}, résultat disponible`}`).join('\n');
  }

  /**
   * Les outils proposés au modèle pour un pas de la tâche `id` : les outils `tache_*` seulement quand au moins une AUTRE
   * tâche tourne dans la conversation, et seulement pour une demande de lui (jamais un membre, un invité, une clé
   * d'accès). Revu à chaque pas : une autre demande peut arriver, ou finir, pendant celle-ci. Pur, sauf la lecture du registre.
   */
  outilsPour<T extends { name: string }>(specs: T[], id: string | undefined): T[] {
    const t = id ? this.parId.get(id) : undefined;
    if (t?.fiable && t.etat === 'en cours' && this.autresEnCours(t.sessionId, t.id)) return specs;
    return specs.filter((s) => !s.name.startsWith('tache_'));
  }

  /** Note la dernière action de la tâche du fil d'exécution (pour dire où elle en est). */
  noterAction(outil: string): void { const t = this.courante(); if (t) t.dernierOutil = outil; }

  // ---------- Les plafonds de la conversation entière ----------

  /** Par conversation : les heures des envois vers l'extérieur (une heure) et des écritures (une minute) des tâches ensemble. */
  private readonly compteursActions = new Map<string, { envois: number[]; ecritures: number[] }>();

  /**
   * Une action permise va s'exécuter. Heimdall compte par tour (une tâche) : plus de 3 envois, ou plus de 10 écritures
   * en une minute, mettent le tour en pause sur une validation. Quand plusieurs tâches tournent ensemble, les mêmes
   * plafonds valent pour toutes à la fois (les envois sur une heure) : au-delà, la raison est rendue et l'agent DEMANDE
   * ta validation par Heimdall. Ne compte que ce qui se fait pendant que d'autres tâches de la conversation tournent, et
   * jamais une action que tu viens de valider (`validee`). Une tâche seule n'est jamais arrêtée ici.
   */
  plafond(o: { ecriture: boolean; envoi: boolean; validee: boolean }, maintenant = Date.now()): string | undefined {
    const t = this.courante();
    if (!t || o.validee || (!o.ecriture && !o.envoi) || !this.autresEnCours(t.sessionId, t.id)) return undefined;
    const c = this.compteursActions.get(t.sessionId) ?? { envois: [], ecritures: [] };
    this.compteursActions.set(t.sessionId, c);
    c.ecritures = c.ecritures.filter((x) => maintenant - x < 60_000);
    c.envois = c.envois.filter((x) => maintenant - x < 3600_000);
    if (o.envoi && c.envois.length + 1 > ENVOIS_MAX) return texteTache('tachePlafondEnvois', t.langue, { n: c.envois.length + 1 });
    if (o.ecriture && c.ecritures.length + 1 > ECRITURES_MAX) return texteTache('tachePlafondEcritures', t.langue, { n: c.ecritures.length + 1 });
    if (o.envoi) c.envois.push(maintenant);
    if (o.ecriture) c.ecritures.push(maintenant);
    return undefined;
  }

  /**
   * Tu viens de valider l'action qui dépassait un plafond (en la voyant) : le compte de ce plafond repart de cette
   * action, pour la conversation. Les actions suivantes de la même fenêtre ne te sont donc pas redemandées une à une ;
   * la question revient seulement si le plafond est de nouveau dépassé (10 écritures de plus en une minute, 3 envois
   * de plus en une heure). L'autre compte (écritures ou envois), lui, compte cette action normalement.
   */
  plafondValide(o: { ecriture: boolean; envoi: boolean }, maintenant = Date.now()): void {
    const t = this.courante();
    if (!t) return;
    const c = this.compteursActions.get(t.sessionId) ?? { envois: [], ecritures: [] };
    this.compteursActions.set(t.sessionId, c);
    c.ecritures = c.ecritures.filter((x) => maintenant - x < 60_000);
    c.envois = c.envois.filter((x) => maintenant - x < 3600_000);
    if (o.envoi) c.envois = c.envois.length + 1 > ENVOIS_MAX ? [maintenant] : [...c.envois, maintenant];
    if (o.ecriture) c.ecritures = c.ecritures.length + 1 > ECRITURES_MAX ? [maintenant] : [...c.ecritures, maintenant];
  }

  /** La marque « contenu extérieur lu » de la conversation, vue au moment de l'appel d'outil (posée par l'agent). */
  noterMarque(marquee: boolean): void { const t = this.courante(); if (t) t.marquee = marquee; }

  private trouver(de: Tache, cible: string): Tache | undefined {
    const n = cible.trim().replace(/^[#n°t]+/i, '');
    // (Par numéro : la plus récente qui le porte.)
    return (this.parSession.get(de.sessionId) ?? []).findLast((x) => x.id === cible.trim() || (/^\d+$/.test(n) && x.numero === Number(n)));
  }

  // ---------- Agir sur une autre tâche (lui seul) ----------

  /** Ce qui permet d'agir sur une autre tâche : sa propre demande. Sinon : la raison du refus. */
  private refusAgir(de: Tache | undefined): string | undefined {
    if (!de) return 'Indisponible ici : aucune autre demande ne tourne dans cette conversation.';
    if (!de.fiable) return 'Refusé : seule une demande du propriétaire peut agir sur une autre demande.';
    return undefined;
  }

  /**
   * Arrête la tâche `cible` de la conversation. Rend ce qui a VRAIMENT été fait. Arrêter est le sens sûr : permis même
   * quand la conversation a lu un contenu extérieur, tant que la demande est de lui.
   */
  arreter(cible: string): string {
    const de = this.courante(), refus = this.refusAgir(de);
    if (refus) return refus;
    const t = this.trouver(de!, cible);
    if (!t) return `Rien n'a été arrêté : tâche inconnue dans cette conversation (« ${extrait(cible, 40)} »).`;
    if (t.id === de!.id) return 'Rien n\'a été arrêté : c\'est la demande actuelle.';
    if (t.etat !== 'en cours') return `Rien n'a été arrêté : la demande n°${t.numero} est déjà ${t.etat}${t.texte ? ` (sa réponse : ${this.citer(t, 200)})` : ''}.`;
    const stop = this.arrets.get(t.id);
    if (!stop) return `Rien n'a été arrêté : la demande n°${t.numero} ne peut pas être arrêtée d'ici (seulement par « stop »).`;
    stop();
    return `Arrêtée : la demande n°${t.numero}${t.fiable ? ` (« ${extrait(t.demande, 80)} »)` : ''}${t.dernierOutil ? ` ; sa dernière action lancée était ${t.dernierOutil} (déjà faite, elle n'est pas défaite)` : ', avant toute action'}.`;
  }

  /**
   * Passe la demande actuelle (ses mots exacts, pas un texte du modèle) comme précision à la tâche `cible`, et attend
   * qu'elle l'ait LUE : « Transmise » seulement alors. Si elle finit avant (elle écrivait déjà sa réponse finale), la
   * précision revient ici : « pas lue », pour que cette demande la fasse elle-même. (Conversation marquée : Heimdall te
   * demande de confirmer avant, voir `tachePreciser.grave`.)
   */
  async preciser(cible: string, signal?: AbortSignal): Promise<string> {
    const de = this.courante(), refus = this.refusAgir(de);
    if (refus) return refus;
    const t = this.trouver(de!, cible);
    if (!t) return `Rien n'a été transmis : tâche inconnue dans cette conversation (« ${extrait(cible, 40)} »).`;
    if (t.id === de!.id) return 'Rien n\'a été transmis : c\'est la demande actuelle.';
    if (!t.fiable) return 'Rien n\'a été transmis : cette demande ne vient pas du propriétaire.';
    const pasLue = () => `Pas lue : la demande n°${t.numero} était finie avant de lire ta précision${t.texte ? ` (sa réponse : ${this.citer(t, 200)})` : ''}. Fais la correction toi-même, ici, et dis-le.`;
    if (t.etat !== 'en cours') return pasLue();
    // Elle attend celle-ci (tache_attendre) : elle ne lirait qu'après sa fin. Rien n'est transmis (pas d'attente en rond).
    if (this.atteint(t.id, de!.id)) return `Pas transmise : la demande n°${t.numero} attend le résultat de celle-ci. Fais la correction toi-même, ici, et dis-le.`;
    let lue: (oui: boolean) => void = () => {};
    const issue = new Promise<boolean>((ok) => { lue = ok; });
    const p: Tache['precisions'][number] = { texte: de!.texteDemande, lue, de: de!.numero };
    t.precisions.push(p);
    de!.attend.add(t.id);
    // Borne : la tâche visée peut attendre ta validation ou une autre tâche longue ; cette demande n'attend pas plus
    // que `delaiPrecisionMs` (et ne garde rien pendant ce temps). Passé ce délai, la précision RESTE posée pour elle.
    let borne: ReturnType<typeof setTimeout> | undefined;
    const delai = new Promise<'delai'>((ok) => { borne = setTimeout(() => ok('delai'), this.delaiPrecisionMs); borne.unref?.(); });
    try {
      const r = await avecArret(Promise.race([issue, delai]), signal);
      if (r === 'delai') {
        // (Si elle finit sans l'avoir lue, sa réponse te le dira : voir `fermer`.)
        p.plusAttendue = true;
        return `Pas encore lue : la demande n°${t.numero} n'a pas encore fait de nouveau pas (elle attend peut-être une validation ou une autre demande). Ta précision reste posée pour elle : elle la lira à son prochain pas ; si elle finit avant, sa réponse le dira. Ne dis pas que c'est corrigé, et ne refais pas le travail ici : dis seulement qu'elle est transmise et sera lue.`;
      }
      return r ? `Transmise et lue : la demande n°${t.numero} suit ta précision.` : pasLue();
    } finally { if (borne) clearTimeout(borne); de!.attend.delete(t.id); }
  }

  /** Le temps qu'une précision attend d'être lue avant que la demande qui l'envoie réponde « pas encore lue » (60 s ; réglable, essais). */
  delaiPrecisionMs = 60_000;

  /** La réponse d'une tâche, citée à une autre : enveloppée « non fiable » quand elle a lu un contenu extérieur. */
  private citer(t: Tache, n: number): string {
    const texte = extrait(t.texte ?? '', n);
    return t.tainted || t.marquee ? `\n${wrapUntrusted(`tâche ${t.id}`, texte)}\n` : texte;
  }

  /** Les précisions en attente pour la tâche `id` (vidées à la lecture ; l'envoyeur apprend qu'elles sont lues). */
  precisions(id: string | undefined): string[] {
    const t = id ? this.parId.get(id) : undefined;
    return t ? t.precisions.splice(0).map((p) => { p.lue(true); return p.texte; }) : [];
  }

  // ---------- Attendre le résultat d'une autre tâche ----------

  /** La tâche `de` attend le résultat de `cible` (identifiant ou numéro, dans SA conversation). */
  async attendre(cible: string, signal?: AbortSignal, dire?: (texte: string) => void): Promise<ToolResult | string> {
    const de = this.courante();
    if (!de) return 'Attente indisponible ici : aucune autre demande ne tourne dans cette conversation.';
    const t = this.trouver(de, cible);
    if (!t) return `Tâche inconnue dans cette conversation : « ${extrait(cible, 40)} ».`;
    if (t.id === de.id) return 'Refusé : une tâche ne peut pas s\'attendre elle-même.';
    if (t.etat === 'en cours') {
      // Vérifié et posé dans le même instant (rien ne peut se glisser entre les deux).
      if (this.atteint(t.id, de.id)) return `Refusé : attente en rond — la demande n°${t.numero} attend déjà celle-ci (directement ou par une autre). Je ne l'attends pas : continue sans son résultat, ou dis ce qui manque.`;
      de.attend.add(t.id);
      dire?.(texteTache('tacheAttendsResultat', de.langue, { n: t.numero }));
      try { await avecArret(t.fini, signal); } finally { de.attend.delete(t.id); }
      const note = texteTache('tacheAttenduResultat', de.langue, { n: t.numero });
      if (!de.notices.includes(note)) de.notices.push(note);
    }
    const tete = `Demande n°${t.numero} : ${t.etat}${t.raison && t.raison !== 'done' ? ` (${t.raison})` : ''}.`;
    const texte = t.texte ?? '';
    // Le résultat d'une tâche qui a lu un contenu extérieur reste non fiable chez celle qui le reçoit.
    return t.tainted ? { output: `${tete}\n${wrapUntrusted(`tâche ${t.id}`, texte)}`, tainted: true } : `${tete}\nRésultat :\n${texte}`;
  }

  /** Qui la tâche `id` attend en ce moment : les tâches dont elle veut le résultat, et celles qui tiennent ce qu'elle veut. */
  private attenduesPar(id: string): string[] {
    const out = new Set(this.parId.get(id)?.attend ?? []);
    for (const f of this.file) {
      if (f.tache !== id) continue;
      for (const h of this.tenus) if (h.tache !== id && f.res.some((r) => gene(r, h))) out.add(h.tache);
      for (const g of this.file) { if (g === f) break; if (g.tache !== id && f.res.some((r) => g.res.some((x) => gene(r, x)))) out.add(g.tache); }
    }
    return [...out];
  }

  /** `de` attend-elle (directement ou par d'autres) la tâche `vers` ? */
  private atteint(de: string, vers: string): boolean {
    const vu = new Set<string>(), pile = [de];
    while (pile.length) {
      const x = pile.pop()!;
      if (x === vers) return true;
      if (vu.has(x)) continue;
      vu.add(x);
      pile.push(...this.attenduesPar(x));
    }
    return false;
  }

  // ---------- Verrous par ressource ----------

  private nomDe(r: Ressource, langue: string | undefined): string {
    const cle: CleTexte = r.sorte === 'navigateur' ? 'tacheNavigateur' : r.sorte === 'commande' ? 'tacheCommande' : r.sorte === 'outil' ? 'tacheOutil' : 'tacheCible';
    return texteTache(cle, langue, { outil: r.outil });
  }

  /**
   * Prend les ressources d'une action qui va s'exécuter, pour la tâche du fil d'exécution ; rend la fonction qui les
   * libère (les ressources « tâche » restent jusqu'à la fin de la tâche). Attend son tour (premier arrivé, premier
   * servi) et le dit ; lève AttenteEnRond quand attendre fermerait une boucle.
   */
  async prendre(res: Ressource[], signal?: AbortSignal, dire?: (texte: string) => void): Promise<() => void> {
    const mc = missionCourante(), t = this.courante();
    const tache = t?.id ?? mc?.id ?? 'hors-tache', session = t?.sessionId ?? mc?.sessionId ?? '';
    const voulues: Pris[] = res.filter((r) => !(r.mode === 'tache' && this.tenus.some((h) => h.tache === tache && h.cle === r.cle))).map((r) => ({ ...r, tache, session }));
    if (!voulues.length) return () => {};
    const jeton = ++this.jeton;
    const liberer = () => { this.tenus = this.tenus.filter((h) => !(h.jeton === jeton && h.mode === 'appel')); this.servir(); };
    if (this.libre(voulues, this.file.length)) { this.accorder(jeton, voulues); return liberer; }
    let ok = () => {};
    const accorde = new Promise<void>((r) => { ok = r; });
    const f: EnFile = { jeton, tache, res: voulues, ok };
    this.file.push(f);
    const langue = t?.langue;
    const quoi = [...new Set(voulues.map((r) => this.nomDe(r, langue)))].join(', ');
    const bloqueurs = this.attenduesPar(tache).filter((b) => b !== tache && this.atteint(b, tache));
    if (bloqueurs.length) {
      this.file = this.file.filter((x) => x !== f);
      const b = this.parId.get(bloqueurs[0]);
      throw new AttenteEnRond(`Refusé pour ne pas attendre en rond : ${quoi} est tenu par la demande n°${b?.numero ?? '?'}, qui attend elle-même celle-ci. Termine sans cette action ou dis ce qui manque.`);
    }
    const qui = [...new Set(this.tenus.filter((h) => h.tache !== tache && voulues.some((r) => gene(r, h))).map((h) => h.tache))].map((id) => this.parId.get(id)).filter((x): x is Tache => Boolean(x));
    dire?.(qui.length ? texteTache('tacheRessourceOccupee', langue, { quoi, n: qui.map((x) => x.numero).join(', ') }) : texteTache('tacheRessourceAutre', langue, { quoi }));
    if (t) { const note = texteTache('tacheAttenduRessource', langue, { quoi }); if (!t.notices.includes(note)) t.notices.push(note); }
    try { await avecArret(accorde, signal); }
    catch (e) { if (this.file.includes(f)) { this.file = this.file.filter((x) => x !== f); this.servir(); } else liberer(); throw e; }
    return liberer;
  }

  /** Les ressources sont libres : personne ne les tient (sauf la tâche elle-même, pour les siennes), et personne plus haut dans la file ne les veut. */
  private libre(res: Pris[], avant: number): boolean {
    if (this.tenus.some((h) => res.some((r) => gene(r, h) && !(h.tache === r.tache && h.mode === 'tache')))) return false;
    return !this.file.slice(0, avant).some((g) => res.some((r) => g.res.some((x) => gene(r, x))));
  }

  private accorder(jeton: number, res: Pris[]): void {
    for (const r of res) this.tenus.push({ ...r, jeton });
  }

  private servir(): void {
    for (let i = 0; i < this.file.length; i++) {
      const f = this.file[i];
      if (!this.libre(f.res, i)) continue;
      this.file.splice(i, 1); i--;
      this.accorder(f.jeton, f.res);
      f.ok();
    }
  }

  /** Fin d'une tâche : tout ce qu'elle tenait est rendu (le navigateur compris). */
  private rendreTout(tache: string): void {
    const avant = this.tenus.length;
    this.tenus = this.tenus.filter((h) => h.tache !== tache || h.mode === 'appel');
    if (this.tenus.length !== avant) this.servir();
  }

  // ---------- L'ordre d'arrivée des messages ----------

  // (Les numéros viennent d'un seul compteur pour toutes les conversations : jamais deux fois le même, même après que
  // l'entrée d'une conversation a été retirée ; un billet déjà rangé, rangé une seconde fois, ne touche donc jamais celui
  // d'un message arrivé depuis.)
  private readonly billets = new Map<string, { enAttente: Set<number>; attentes: Array<() => void> }>();
  private billetSuivant = 1;
  private conversation(s: string) { let b = this.billets.get(s); if (!b) { b = { enAttente: new Set(), attentes: [] }; this.billets.set(s, b); } return b; }
  /** Le nombre de conversations qui ont encore un message en attente d'être rangé (essais). */
  get billetsOuverts(): number { return this.billets.size; }

  /** Un billet pour un message qui arrive (pris dès son arrivée, dans l'ordre) : son texte est rangé dans cet ordre. */
  billet(sessionId: string): number { const b = this.conversation(sessionId), n = this.billetSuivant++; b.enAttente.add(n); return n; }

  /** Attend que les messages arrivés avant celui-ci soient rangés (au plus quelques secondes : jamais bloqué pour de bon). */
  async attendreRang(sessionId: string, n: number | undefined): Promise<void> {
    if (n === undefined) return;
    const b = this.billets.get(sessionId); if (!b) return;
    const pret = () => ![...b.enAttente].some((x) => x < n);
    const limite = Date.now() + RANG_MAX_MS;
    while (!pret() && Date.now() < limite) await new Promise<void>((ok) => { const t = setTimeout(ok, 200); b.attentes.push(() => { clearTimeout(t); ok(); }); });
  }

  /** Le message `n` est rangé (ou ne le sera pas) : les suivants passent. */
  ranger(sessionId: string, n: number | undefined): void {
    if (n === undefined) return;
    const b = this.billets.get(sessionId); if (!b || !b.enAttente.delete(n)) return;
    for (const f of b.attentes.splice(0)) f();
    // Plus rien en attente dans cette conversation : son entrée ne sert plus (pas de croissance sans fin).
    if (!b.enAttente.size) this.billets.delete(sessionId);
  }

  // ---------- Un à la fois pour ce qui ne se partage pas ----------

  private readonly chaines = new Map<string, Promise<unknown>>();
  /** Lance `fn` après le précédent de même clé (le fil d'une conversation : deux tâches ne l'écrasent pas l'une l'autre). */
  unParUn<T>(cle: string, fn: () => Promise<T>): Promise<T> {
    const p = (this.chaines.get(cle) ?? Promise.resolve()).catch(() => undefined).then(fn);
    const q = p.catch(() => undefined);
    this.chaines.set(cle, q);
    void q.then(() => { if (this.chaines.get(cle) === q) this.chaines.delete(cle); });
    return p;
  }
}

function avecArret<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(new Error('Interrompu.'));
  return new Promise<T>((ok, ko) => {
    const stop = () => ko(new Error('Interrompu.'));
    signal.addEventListener('abort', stop, { once: true });
    p.then((v) => { signal.removeEventListener('abort', stop); ok(v); }, (e) => { signal.removeEventListener('abort', stop); ko(e); });
  });
}

/** Le registre du processus (partagé par l'agent, ses sous-agents et la passerelle). */
export const taches = new Taches();

// ---------- Ce que touche un appel d'outil ----------

/** Les paramètres qui nomment un fichier (toujours lus comme un chemin) et ceux qui nomment un appareil ou une appli. */
const CLE_CHEMIN = /(^|_)(path|file|fichier|chemin|dest|destination|src|source|target|dir|directory|dossier|folder|filename)s?$/i;
const CLE_OBJET = /(^|_)(entity|entity_id|device|device_id|appareil|machine|host|hote|camera|vm|vmid|ct|ctid|node|container|conteneur|appli|app)s?$/i;

function cibleNormalisee(v: string, workspace: string, chemin: boolean): string {
  const t = v.trim();
  if (chemin) {
    const p = resolve(workspace, t).replace(/[\\/]+$/, '');
    return process.platform === 'win32' ? p.toLowerCase() : p;
  }
  return t.toLowerCase();
}

/**
 * Ce que touche un appel d'outil, pour les verrous. Pur. Une lecture (ou une simple consultation du web) ne prend rien ;
 * le navigateur est gardé par la tâche jusqu'à sa fin ; une commande sur la machine passe seule face aux fichiers et
 * aux commandes de sa conversation ; une autre action prend sa cible (fichier, appareil, appli), et sans cible connue,
 * l'outil lui-même. (Les clés ne sortent jamais : le texte dit ne nomme que l'outil.)
 */
export function ressourcesDe(nom: string, risque: Risk, input: Record<string, unknown>, workspace: string): Ressource[] {
  if (nom.startsWith('tache_')) return [];
  if (nom.startsWith('browser_')) return [{ cle: 'navigateur', mode: 'tache', sorte: 'navigateur', outil: nom }];
  if (risque === 'read' || risque === 'network') return [];
  if (risque === 'exec') return [{ cle: 'commande', mode: 'appel', sorte: 'commande', outil: nom }];
  const cibles = new Map<string, Sorte>();
  for (const [k, v] of Object.entries(input ?? {})) {
    const chemin = CLE_CHEMIN.test(k);
    if (!chemin && !CLE_OBJET.test(k)) continue;
    // (Un chemin et un appareil de même nom restent deux cibles distinctes.)
    for (const x of Array.isArray(v) ? v : [v]) if (typeof x === 'string' && x.trim()) cibles.set(`${chemin ? 'fichier' : 'objet'}:${cibleNormalisee(x, workspace, chemin)}`, chemin ? 'fichier' : 'objet');
  }
  if (!cibles.size) return [{ cle: `outil:${nom}`, mode: 'appel', sorte: 'outil', outil: nom }];
  return [...cibles].sort(([a], [b]) => a.localeCompare(b)).map(([c, sorte]) => ({ cle: `cible:${c}`, mode: 'appel' as const, sorte, outil: nom }));
}

/**
 * Le résumé d'une action pour la validation demandée au-delà d'un plafond : le même que celui d'une validation
 * ordinaire (le résumé de l'outil, sinon son nom et ses paramètres), fait sur l'entrée DÉJÀ masquée (`vu`), puis passé
 * par le masqueur de texte. Jamais la vraie entrée.
 */
export function resumeAction(tool: Pick<Tool, 'name' | 'summarize'>, vu: Record<string, unknown>, masquer: (t: string) => string): string {
  try { return masquer(tool.summarize?.(vu) ?? `${tool.name} ${JSON.stringify(vu).slice(0, 200)}`); } catch { return tool.name; }
}

// ---------- Les outils ----------

export const tacheAttendre: Tool = {
  name: 'tache_attendre',
  description: 'Attend la fin d\'une AUTRE demande de cette conversation (listée dans « Autres demandes de cette conversation ») et renvoie son résultat. Seulement si la demande actuelle a besoin de ce résultat ; sinon ne l\'appelle pas.',
  risk: 'read',
  schema: obj({ tache: str('identifiant de la tâche (m…) ou son numéro') }, ['tache']),
  async run(i, ctx) { return taches.attendre(String(i.tache ?? ''), ctx.signal, ctx.etape); },
};

export const tacheArreter: Tool = {
  name: 'tache_arreter',
  description: 'Arrête une AUTRE demande EN COURS de cette conversation (listée dans « Autres demandes de cette conversation »), quand la demande actuelle l\'annule. Renvoie ce qui a vraiment été fait : ne dis « annulé » que si elle le confirme.',
  // Arrêter est le sens sûr : rien ne part, rien ne s'écrit (une lecture pour Heimdall, même après un contenu extérieur lu).
  risk: 'read',
  schema: obj({ tache: str('identifiant de la tâche (m…) ou son numéro') }, ['tache']),
  summarize: (i) => `arrêter la demande ${String(i.tache ?? '')}`,
  async run(i) { return marquee(taches.arreter(String(i.tache ?? ''))); },
};

export const tachePreciser: Tool = {
  name: 'tache_preciser',
  description: 'Transmet la demande actuelle, telle quelle, comme précision à une AUTRE demande EN COURS de cette conversation, quand elle la corrige ou la complète (« plutôt demain »…). Attend qu\'elle l\'ait lue ; si elle était déjà finie, la précision revient : fais alors la correction toi-même. Ne refais pas le travail ici sinon.',
  risk: 'write',
  schema: obj({ tache: str('identifiant de la tâche (m…) ou son numéro') }, ['tache']),
  summarize: (i) => `passer ta demande comme précision à la demande ${String(i.tache ?? '')}`,
  // Conversation qui a lu un contenu extérieur : Heimdall te demande de confirmer (toujours, jamais « pour toujours »).
  grave: () => (taches.courante()?.marquee ? 'cette conversation a lu un contenu extérieur : je te demande de confirmer avant de passer ta demande à une autre' : undefined),
  async run(i, ctx) { return marquee(await taches.preciser(String(i.tache ?? ''), ctx.signal)); },
};

/** Une réponse qui cite le texte d'une tâche marquée (enveloppe « non fiable ») reste non fiable chez celle qui la reçoit. */
function marquee(sortie: string): ToolResult | string { return /<untrusted[\s>]/i.test(sortie) ? { output: sortie, tainted: true } : sortie; }
