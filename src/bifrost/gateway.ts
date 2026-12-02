// La passerelle : reçoit les messages de tous les canaux, applique l'appairage des
// inconnus, sérialise les tours par conversation, relaie les demandes de validation au
// propriétaire, et exécute les tâches planifiées.

import { postNotice } from '../valhalla/notices.ts';
import { modelePret } from '../brain/porte-modele.ts';
import { direPlafondUneFois } from '../migrations/aucun-modele-externe.ts';
import { vendorOf } from '../hlidskjalf/vendors.ts';
import { MOODS, cleAutocollant, moodSticker } from '../mood/stickers.ts';
import { MOOD_EMOJI, type Mood } from '../mood/mood.ts';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Approver, ApprovalAnswer, ApprovalRequest } from '../heimdall/policy.ts';
import type { Odin } from '../runtime.ts';
import { nextRun } from '../cron/cron.ts';
import { prochaineCron } from '../draupnir/rythme.ts';
import { nomMoyen } from '../valhalla/automatismes.ts';
import type { Channel, Inbound } from './channel.ts';
import { LIMITE_CLE, QuotaCle, pourLaCarte } from '../core/parole-cle.ts';

/** En tête de la raison d'une validation demandée pour un message de la clé d'accès : ce n'est pas le propriétaire qui demande. */
export const DEMANDE_PAR_LA_CLE = '🔑 Demandé par un programme qui a ta clé d\'accès, pas par toi.';
/** La prochaine exécution d'une tâche planifiée, comptée à l'heure du lieu d'Odin (sinon celle de la machine). */
export const prochaineTache = (cron: string, now: number): number => (prochaineCron(cron, new Date(now)) ?? nextRun(cron, new Date(now))).getTime();
import { formatReport, hasChanges, type ScanReport } from '../hlidskjalf/inventory.ts';
import { type DiscoverFn, scanNetwork, shouldRunFull } from '../hlidskjalf/scan.ts';
import { auditNetwork, autoBackup, diskUsage, healthCheck, newAlerts } from '../guard/watch.ts';
import { pushAll } from '../push/webpush.ts';
import { vaultState } from '../vault.ts';
import { listScripts, parseScriptJob, type ScriptMeta } from '../tools/scripts.ts';
import { DEFAULT_CONFIG } from '../config.ts';
import { routingReport } from '../providers/journal.ts';
import { stripMood } from '../mood/mood.ts';
import { sansLigneLireVenus } from '../valhalla/modules/venus.ts';
import { brainOf } from '../tools/brain.ts';
import { liensDe } from '../brain/liens-vivants.ts';
import { Approbations, TROP_TARD } from '../heimdall/approbations.ts';
import { empreinteEnCours, numeroCourt } from '../heimdall/actions-journal.ts';
import { deciderPuisLancer } from '../heimdall/executer.ts';
import { extraireCles, rangerClesRecues } from '../heimdall/redact.ts';
import { closeBrowsers } from '../tools/browser.ts';
import { wrapUntrusted } from '../heimdall/injection.ts';
import { declarerProprietaires } from '../heimdall/envois.ts';
import { brancherPauseGlobale } from '../valhalla/automatismes.ts';
import { tacheNous } from '../brain/nous/tache-odin.ts';
import { sourcesDepartOdin } from '../brain/nous/sources-odin.ts';
import { piloteNous, piloteExistant } from '../brain/nous/entrainement-odin.ts';
import { remplirVecteurs } from '../brain/nous/vecteurs-fond.ts';
import { accepterMiseAJourOfficielle, alerteNoyauUneFois, etatNoyau, verifierNoyau, type TraceMaj } from '../heimdall/noyau.ts';
import { reponsesEnCours } from '../brain/nous/occupation.ts';
const DEFAULT_CONTINUOUS = DEFAULT_CONFIG.continuous;
import { gardenMemory, type GardenReport } from '../muninn/garden.ts';
import { noterDemande } from '../muninn/personnes.ts';
import { noterArrivee, origineMessage, type SuiviTour } from '../muninn/paroles.ts';
import { marque, trierSecrets, type ResultatTri } from '../heimdall/secrets-entrants.ts';
import { load as lireCoffre, rangerSecrets, type Item as ElementCoffre, type ResultatRangement } from '../valhalla/modules/brisingamen.ts';
import type { ModCtx } from '../valhalla/types.ts';
import { masquerSession, quiDeSession } from '../muninn/fil.ts';
import { extractSecret, keepSecret } from '../machines/onboard.ts';
import { careServices, runUpdates, updateDue } from '../guard/care.ts';
import { docDirs, indexDocs } from '../tools/docindex.ts';
import { voiceFor } from '../profiles.ts';
import { fetchEvents } from '../tools/calendar.ts';
import { anomalies, recoveryPlan, restoreTest, weeklyReport } from '../guard/insight.ts';
import { adminDiagnosis, listMachines } from '../machines/access.ts';
import { savingsText } from '../providers/savings.ts';
import { resumeVoiceInstall, voiceWaitsAdmin } from '../voice/local.ts';
import { validHhmm } from '../mimir/decisions.ts';
import { LANG_NAME, speakAudio, spokenLanguage, toVoiceNote, ttsReady } from '../voice/voice.ts';
import { armNag, clearNag, dueNags, isReminderJob, nags, reminderReply, reminderText, whenFr } from '../cron/reminders.ts';
import { morningBriefing } from './briefing.ts';
import { resolveShortcut } from '../learn/shortcuts.ts';
import { QUEUE_KEY, type QueuedAsk } from '../core/offline.ts';
import { accord, accorder, commandeGenre } from '../core/genre.ts';
import { applyParental, extend as extendParental } from '../home/parental.ts';
import { checkLocalAlerts } from '../guard/alerts.ts';
import { alarmTime, getAlarm, haPhoneAlarm, twilioCall, wakeText } from '../home/alarm.ts';
import { diagnose, errorsSince, measure, trimLogs } from '../guard/selfcheck.ts';
import { budgetReport, checkPrices, getMode, modeFromText, setMode, upcomingCharges } from '../tools/everyday.ts';
import { syncMemoryFiles } from '../muninn/files.ts';
import { episodeText, saveThread, toArchive } from '../muninn/threads.ts';
import { applyUpdate as applyAppUpdate, checkForUpdate, lastUpdateInfo } from '../tools/update.ts';
import { learnEnvironment } from '../learn/environment-map.ts';
import { noterDemandeOdin } from '../valhalla/pronoia/branchement.ts';
import { habitCron, habitEvents, habitPrompt, habitWhen, knownHabits, newHabits, pendingProposal, recordAsk, revokeTrust, setKnown, type Known, type Trust } from '../learn/habits.ts';
import { nouvelleMission, taches, texteTache } from '../core/taches-paralleles.ts';

/** Ces canaux ne sont jamais le propriétaire en personne (courriel reçu, appel de Kéryx, appel par l'API) : un tour à la fois. */
const SANS_PARALLELE = new Set(['mail', 'keryx', 'http']);

export interface GatewayOptions {
  /** Identifiants des propriétaires par canal (ex. { telegram: ['123456'] }). */
  owners: Record<string, string[]>;
  tickMs?: number;
  /** Délai avant de reprendre les missions coupées par un redémarrage (5 s ; essais). */
  repriseMs?: number;
  /** Remplace la découverte réseau (tests). */
  discover?: DiscoverFn;
}

/** La ligne discrète sous une réponse : qui a répondu, et si une IA était nécessaire (pourquoi), ou « Sans IA ». Pur. */
export function iaLine(r: { answeredBy?: string; ai?: { needed: boolean; why: string }; offline?: boolean }): string {
  if (r.ai && !r.ai.needed) return `Sans IA : ${r.ai.why}`;
  if (r.offline) return r.answeredBy ?? '';
  return [r.answeredBy, r.ai?.needed && r.ai.why ? `IA nécessaire : ${r.ai.why}` : ''].filter(Boolean).join(' · ');
}

/** « Supprime / efface cette conversation » (phrase seule). Pur. */
export function deleteConvCommand(text: string): boolean {
  const t = text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?\s]+$/, '').replace(/^odin[\s,]+/, '');
  return /^(supprime|efface|oublie)(-la)? (cette|la|notre) (conversation|discussion)( en entier| entierement)?$/.test(t);
}
/**
 * « Masque la conversation » (phrase seule, à l'écrit ou à la voix ; aussi en anglais « hide the conversation ») : comme
 * « /new », l'écran du fil repart vide et Odin repart à neuf ; rien n'est effacé. Pur.
 */
export function masquerCommand(text: string): boolean {
  const t = text.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.!?\s]+$/, '').replace(/^odin[\s,]+/, '');
  return /^(masque|cache)(-la)? (toute )?(cette|la|notre|ma) (conversation|discussion)( en entier| entierement)?$/.test(t)
    || /^hide (the|this|our|my) (whole )?(conversation|chat)$/.test(t);
}
/** « Réponds par écrit » → texte ; « parle-moi » / « réponds-moi à voix haute » → voix. Seulement une phrase seule. Pur. */
export function replyModeCommand(text: string): 'voix' | 'texte' | undefined {
  const t = text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?\s]+$/, '').replace(/^odin[\s,]+/, '');
  if (/^(reponds?|ecris)(-| )?(moi)? (par ecrit|en texte|seulement par ecrit|par message)( seulement| desormais| maintenant| a partir de maintenant)?$/.test(t) || /^(arrete|ne) (de parler|parle plus)$/.test(t) || /^(coupe|desactive) (la voix|le son)$/.test(t)) return 'texte';
  if (/^(parle(-| )moi|reponds?(-| )moi (a voix haute|en vocal|avec ta voix))( desormais| maintenant| a partir de maintenant)?$/.test(t) || /^(active|remets) (la voix|le son)$/.test(t)) return 'voix';
  return undefined;
}
/** « Parle avec une voix de femme », « reprends ta voix d'homme » (phrase seule) → le genre de la voix d'Odin. Pur. */
export function voiceGenderCommand(text: string): 'homme' | 'femme' | undefined {
  const t = text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’`]/g, '\'').replace(/[.!?\s]+$/, '').replace(/^odin[\s,]+/, '');
  const m = /^(?:(?:parle(?:-| )?(?:moi)? avec|prends|reprends|mets|utilise|choisis|je veux|passe (?:a|sur)) )?(?:(?:une|ta|la) )?voix (?:d'|de )(homme|femme)(?: desormais| maintenant| a partir de maintenant)?$/.exec(t);
  // Les autres façons de le dire (« parle comme un homme », « sois une femme », « voix féminine ») : core/genre.ts.
  return m ? (m[1] as 'homme' | 'femme') : commandeGenre(text);
}

export class Gateway {
  private channels = new Map<string, Channel>();
  /** Dernière humeur montrée par conversation (autocollant envoyé seulement quand elle change). */
  private lastMood = new Map<string, string>();
  /** Les tours en cours, un par tâche : clé « conversation \u0000 mission » (plusieurs tâches par conversation, 01/12). */
  private aborts = new Map<string, AbortController>();
  /** La file d'avant, un tour à la fois par conversation : pour tous, sauf le propriétaire en personne (01/12). */
  private queues = new Map<string, Promise<void>>();
  /** La tâche de chaque validation en attente, et la dernière réponse envoyée par conversation (« oui » tout court). */
  private tachesDesValidations = new Map<string, { mission: string; session: string; at: number }>();
  private dernieresReponses = new Map<string, { mission: string; at: number }>();
  /** Les validations en attente (src/heimdall/approbations.ts, dans le noyau). */
  private approbations = new Approbations();
  /** Le numéro de l'action montrée dans chaque demande (src/heimdall/actions-journal.ts) : la réponse le porte. */
  private numerosMontres = new Map<string, string>();
  private timer?: NodeJS.Timeout;
  private scanning = false;
  private ticking = false;
  /** Dernier essai d'accepter les garde-fous d'une mise à jour officielle (0 : pas encore depuis le démarrage). */
  private majNoyauEssai = 0;

  private odin: Odin;
  private opts: GatewayOptions;
  constructor(odin: Odin, opts: GatewayOptions) {
    this.odin = odin;
    this.opts = opts;
    odin.heimdall.setApprover(this.approver);
    // Tes identités : un message que je T'envoie reste libre ; à quelqu'un d'autre, c'est ta validation (heimdall/envois.ts).
    declarerProprietaires(opts.owners);
    brancherPauseGlobale(() => this.initiativeEnPause());
    // Odin s'installe tout seul pour comprendre les vocaux : il te prévient.
    // Confiance apprise : Odin te dit ce qu'il fera seul désormais, et comment revenir en arrière.
    const onLearned = (kv: unknown, tr: Trust) => { if (kv === odin.muninn) void this.tellOwner(`🧠 J'ai remarqué que tu acceptes toujours : « ${tr.example.slice(0, 120)} ». Désormais je le fais ${accord('seul', 'seule')} et je te le signale. Dis « redemande-moi » pour revenir comme avant.`, 'home', true).catch(() => {}); };
    habitEvents.on('learned', onLearned);
    this.offLearned = () => habitEvents.off('learned', onLearned);
  }
  private offLearned?: () => void;

  add(ch: Channel): this {
    // Odin, homme ou femme : ce qu'il envoie de tout fait (« je suis prêt », « désolé ») s'accorde au réglage en cours.
    // (Pas ce que TU as dit : un vocal recopié « 🎙 … » reste mot pour mot.)
    { const send = ch.send.bind(ch); ch.send = (peer, text, opts) => send(peer, text.startsWith('🎙') ? text : accorder(text), opts); }
    // Hors de l'application : jamais de marqueur d'humeur dans le texte (Telegram, Signal, WhatsApp…), ni la ligne du bouton
    // « Lire » de Vénus (seule la discussion de l'application en fait un bouton).
    if (ch.name !== 'web') { const send = ch.send.bind(ch); ch.send = (peer, text, opts) => send(peer, sansLigneLireVenus(stripMood(text)), opts); }
    this.channels.set(ch.name, ch); return this;
  }

  /** Canaux qui n'ont pas pu démarrer (jeton Telegram invalide…) : affiché dans l'interface. */
  readonly failed = new Map<string, string>();

  async start(): Promise<void> {
    // Chaque canal démarre indépendamment : un jeton Telegram invalide ne doit pas priver de l'interface web.
    for (const ch of this.channels.values()) {
      try { await ch.start((m) => this.handle(m)); } catch (e) {
        this.failed.set(ch.name, (e as Error).message);
        this.channels.delete(ch.name);
        console.error(`[bifrost] canal ${ch.name} non démarré : ${(e as Error).message}`);
      }
    }
    if (!this.channels.size) throw new Error(`aucun canal n'a pu démarrer : ${[...this.failed.values()].join(' ; ')}`);
    this.timer = setInterval(() => { if (this.ticking) return; this.ticking = true; this.tick().catch((e) => console.error('[bifrost] tick :', (e as Error).message)).finally(() => { this.ticking = false; }); }, this.opts.tickMs ?? 30_000);
    console.log(`[bifrost] passerelle prête (${[...this.channels.keys()].join(', ') || 'aucun canal'})`);
    // Coffre verrouillé : Odin ne peut rien faire d'utile ; il te le dit (notification push, hors coffre).
    if (vaultState(this.odin.paths.home) === 'locked') void pushAll(this.odin.paths.home, { title: 'Odin — coffre verrouillé', body: 'Odin a redémarré : ouvre l\'application et déverrouille le coffre pour qu\'il reprenne le travail.', view: 'home', tag: 'odin-coffre' }).catch(() => 0);
    // Missions coupées par un redémarrage : Odin les reprend là où il en était.
    else if (this.odin.cfg.continuous?.autoResume && this.modelePret()) {
      // Plusieurs missions coupées dans une même conversation : reprises l'une après l'autre (01/12), chacune nommée ;
      // la suivante voit ce que la précédente a fait, rien n'est refait deux fois.
      const parConversation = new Map<string, Array<{ goal: string; started_at: number }>>();
      for (const m of this.odin.muninn.interruptedMissions(Date.now() - 86_400_000)) {
        this.odin.muninn.endMission(m.id, 'en attente', 'interrompue par un redémarrage');
        parConversation.set(m.session_id, [...(parConversation.get(m.session_id) ?? []), m]);
      }
      for (const [conv, ms] of parConversation) {
        setTimeout(() => void (async () => {
          for (const m of ms.sort((a, b) => a.started_at - b.started_at)) {
            const quoi = ms.length > 1 && !this.deLaCle(conv) ? ` « ${m.goal.replace(/\s+/g, ' ').slice(0, 120)} »` : '';
            await this.resume(conv, `Odin a redémarré pendant ta mission${quoi} : reprends-la là où tu t'étais arrêté (vérifie d'abord ce qui est déjà fait).`).catch((e) => console.error('[reprise]', (e as Error).message));
          }
        })(), this.opts.repriseMs ?? 5000);
      }
    }
    // Autonomie ramenée à « prudent » par le retrait de l'ancien juge : une bulle le dit, une seule fois.
    direPlafondUneFois(this.odin.muninn, (b) => postNotice(b));
  }

  /** Un modèle de langue peut-il répondre ? Seul ce qui en demandait un (tâches rédigées) le teste. */
  private modelePret(): boolean { return modelePret(this.odin); }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.offLearned?.();
    await piloteExistant()?.fermer().catch(() => undefined);
    for (const a of this.aborts.values()) a.abort();
    for (const ch of this.channels.values()) await ch.stop();
  }

  isOwner(channel: string, peer: string): boolean {
    const owners = this.opts.owners[channel] ?? [];
    return owners.includes('*') || owners.includes(peer) || this.odin.muninn.userFor(channel, peer)?.role === 'owner';
  }
  /** Qui parle : propriétaire, membre (famille, équipe) ou invité. */
  speakerOf(channel: string, peer: string, name = ''): { name: string; role: 'owner' | 'member' | 'guest'; autonomy?: 'prudent' | 'equilibre' | 'autonome' } {
    const u = this.odin.muninn.userFor(channel, peer);
    if (u) return { name: u.name, role: u.role, autonomy: u.role === 'member' ? u.autonomy : undefined };
    return { name: name || peer, role: this.isOwner(channel, peer) ? 'owner' : 'guest' };
  }

  async send(channel: string, peer: string, text: string, opts?: { secret?: boolean }): Promise<void> {
    const ch = this.channels.get(channel);
    if (!ch) throw new Error(`Canal inconnu ou inactif : ${channel}`);
    await ch.send(peer, text, opts);
  }

  /** Une recherche de Pythie par son identifiant (ou les recherches faites depuis `since`). */
  private async volvaEntry(id: string): Promise<import('../valhalla/modules/volva.ts').Entry | undefined> { return (await this.volvaSince(0)).find((x) => x.id === id); }
  private async volvaSince(since: number): Promise<Array<import('../valhalla/modules/volva.ts').Entry>> {
    try { const { valhallaOf } = await import('../valhalla/odin.ts'); const { history } = await import('../valhalla/modules/volva.ts'); const v = valhallaOf(); if (!v?.module('volva')) return []; return history(v.ctx('volva')).filter((x) => x.at >= since); } catch { return []; }
  }
  /** Point d'entrée de tout message entrant. */
  async handle(m: Inbound): Promise<void> {
    const recu = m; // le message tel que le canal l'a remis (le canal le reconnaît pour l'effacer chez lui)
    const proprio = this.isOwner(m.channel, m.peer) && !m.parCle, compte = proprio ? undefined : this.odin.muninn.userFor(m.channel, m.peer); // qui parle : décidé ici (code sensible), jamais dans le journal
    // Les secrets, EN TÊTE : triés, rangés au coffre de la personne, retirés du texte. Rien n'est écrit avant (ni parole,
    // ni tour, ni conversation, ni mémoire) et aucun agent ne voit le texte d'origine : tout ce qui suit reçoit `m` remplacé.
    let tri: { m: Inbound; retire: boolean; ligne?: string };
    // Une panne du tri ne laisse jamais passer le texte d'origine (il pourrait porter un secret) : il n'est pas gardé.
    try { tri = this.secretsEntrants(m, proprio, compte); } catch { tri = { m: { ...m, text: '[message non trié (erreur du tri) : non gardé]' }, retire: true, ligne: '🔐 Je n\'ai pas pu vérifier ton message : je ne l\'ai pas gardé, renvoie-le.' }; }
    // Le billet d'arrivée : deux messages rapides sont rangés dans l'ordre où ils sont arrivés (src/core/taches-paralleles.ts).
    const conv = `${m.channel}:${m.peer}`, billet = taches.billet(conv);
    m = { ...tri.m, arrivee: billet };
    // Le tour (et la parole d'un humain) : écrits sur le disque AVANT tout traitement ; une panne ne perd plus le message.
    const tour = noterArrivee(this.odin.muninn, this.odin.paths.home, (s) => this.odin.redactor.redact(s), m, { proprietaire: proprio, compte, appaire: proprio || !!compte || this.odin.muninn.pairingStatus(m.channel, m.peer) === 'approved', secretRetire: tri.retire });
    try { await this.direSecretsRetires(recu, tri); await this.traiterMessage(m, tour, tri.retire); } catch (e) { tour.finir('échec'); throw e; } finally { taches.ranger(conv, billet); }
    tour.finir('réussi'); // traité tout de suite (commande, validation…) : sinon la file l'a déjà fermé
  }

  /**
   * Les secrets d'un message reçu. Demande du propriétaire (19/11) : « quand on lui envoie, il met dans son coffre, il
   * supprime du chat automatiquement […] il les supprime les conserves nulle part et le mettre directement dans le coffre » ;
   * le secret d'un membre : « Son propre coffre ». Pur sauf le rangement : trier (avec les derniers messages du fil et la
   * dernière question d'Odin), ranger dans Thésauros (coffre du propriétaire, ou du membre qui l'envoie), remplacer.
   * Rien n'est gardé ailleurs : ni copie, ni journal, ni message d'erreur ; la ligne rendue ne porte que des noms.
   * Choix (réponses conseillées de l'étude « secrets dans la conversation », retenues par la session) : coffre fermé →
   * rien gardé ; un IBAN reste dans le texte ; un code à usage unique est retiré, jamais rangé ; un secret dit à voix haute
   * n'est pas gardé. Prudence : un message dont on ne sait pas qui l'a écrit (courriel, page d'Odin) ne range rien.
   */
  private secretsEntrants(m: Inbound, proprio: boolean, compte: { id: string; name: string; role: string } | undefined): { m: Inbound; retire: boolean; ligne?: string } {
    // Le contexte : les 10 derniers messages du fil (de la personne et d'Odin) ; le dernier, s'il est d'Odin, est sa question.
    let lus: Array<{ role: string; content: string }> = [];
    try { lus = this.odin.muninn.allMessages(`${m.channel}:${m.peer}`).filter((x) => x.role === 'user' || x.role === 'assistant').slice(-10); } catch { lus = []; }
    const dernier = lus.at(-1);
    const contexte = { derniersMessages: lus.map((x) => String(x.content ?? '').slice(0, 4000)), questionOdin: dernier?.role === 'assistant' ? String(dernier.content ?? '').slice(0, 4000) : undefined, maintenant: new Date() };
    let r: ResultatTri = trierSecrets(m.text, contexte);
    // Trop long (ou trop de secrets) pour être trié : le texte n'est pas gardé, et la personne l'apprend.
    if (r.tropLong) return { m: { ...m, text: r.texte }, retire: false, ligne: '🔐 Ton message était trop long pour que je vérifie qu\'il ne porte pas de secret : je ne l\'ai pas gardé. Envoie-le en plusieurs fois.' };
    // Un IBAN se donne pour être payé : il reste lisible. Le texte est trié de nouveau, chaque IBAN mis de côté sous une
    // marque neutre puis remis ; si le second tri touchait une marque, l'IBAN est retiré sans être rangé (le plus prudent).
    const ibans = [...new Set(r.secrets.filter((s) => s.champ === 'IBAN').map((s) => s.valeur))];
    const nonGardes: Array<{ nom: string; champ: string }> = [];
    if (ibans.length) {
      const place = (k: number) => `${k}`;
      const r2 = trierSecrets(ibans.reduce((t, v, k) => t.split(v).join(place(k)), m.text), contexte);
      if (!r2.tropLong && !r2.secrets.some((s) => s.champ === 'IBAN' || /[]/.test(s.valeur))) r = { texte: ibans.reduce((t, v, k) => t.split(place(k)).join(v), r2.texte), secrets: r2.secrets };
      else { nonGardes.push(...r.secrets.filter((s) => s.champ === 'IBAN')); r = { texte: r.texte, secrets: r.secrets.filter((s) => s.champ !== 'IBAN') }; }
    }
    if (!r.secrets.length && !nonGardes.length) return { m: r.texte === m.text ? m : { ...m, text: r.texte }, retire: false };
    const usageUnique = (s: { champ: string }) => s.champ === 'code de vérification';
    let aRanger = r.secrets.filter((s) => !usageUnique(s));
    const o = origineMessage(m, m.text), voix = m.voice === true || o.marques.includes('voix');
    let rang: ResultatRangement | { ok: false; raison: 'voix' } | undefined;
    // Un secret « probable » (reconnu d'après la conversation, pas à coup sûr) ne remplace jamais une valeur déjà au coffre :
    // tant qu'on ne peut pas dire « ce n'était pas un secret », il est retiré du texte, gardé nulle part, et la personne
    // l'apprend (le plus prudent : une valeur sûre n'est pas écrasée par une supposition).
    const retenus: Array<{ nom: string; champ: string }> = [];
    if (aRanger.length) {
      if (voix) rang = { ok: false, raison: 'voix' };
      else if (!o.parole) rang = { ok: false, raison: 'non permis' };
      else {
        const role = proprio || compte?.role === 'owner' ? 'owner' as const : compte?.role === 'member' ? 'member' as const : 'guest' as const;
        const home = this.odin.paths.home, dir = join(home, 'valhalla', 'brisingamen');
        const ctx = { home, dir, now: () => new Date() } as unknown as ModCtx;
        if (aRanger.some((s) => !s.sur)) {
          let items: ElementCoffre[] = [];
          try { items = lireCoffre(ctx); } catch { items = []; } // coffre fermé ou illisible : le rangement le dira
          const membre = role === 'member' ? String(compte?.id ?? '').trim() : '';
          const cle = (n: string) => n.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim(); // même règle que le rangement
          const rempli = (nom: string, champ: string, valeur: string) => {
            const it = items.find((i) => (i.membre ?? '') === membre && cle(i.name) === cle(nom.trim().slice(0, 200) || 'Reçu'));
            const v = !it ? undefined : champ === 'identifiant' ? it.user : champ === 'mot de passe' ? it.password : Object.hasOwn(it.champs ?? {}, champ) ? it.champs![champ] : undefined;
            return !!v && v !== valeur;
          };
          for (const s of aRanger) if (!s.sur && rempli(s.nom, s.champ, s.valeur)) retenus.push({ nom: s.nom, champ: s.champ });
          aRanger = aRanger.filter((s) => s.sur || !retenus.some((x) => x.nom === s.nom && x.champ === s.champ));
        }
        if (aRanger.length) {
          try {
            mkdirSync(dir, { recursive: true });
            rang = rangerSecrets(ctx, { role, id: compte?.id ?? '', nom: compte?.name ?? '' }, aRanger.map((s) => ({ nom: s.nom, champ: s.champ, valeur: s.valeur, sur: s.sur })));
          } catch { rang = { ok: false, raison: 'coffre illisible' }; } // aucun message d'erreur : il pourrait porter une valeur
        }
      }
    }
    // Le texte : « [rangé au coffre : …] » seulement pour ce qui y est vraiment.
    const DIT: Record<string, string> = { 'coffre fermé': '[secret reçu — coffre fermé, non gardé]', 'coffre illisible': '[secret reçu — coffre illisible, non gardé]', 'non permis': '[secret reçu — non gardé]', voix: '[secret dit à voix haute — non gardé]' };
    let texte = r.texte;
    const remplacer = (s: { nom: string; champ: string }, par: string) => { texte = texte.split(marque(s.nom, s.champ)).join(par); };
    for (const s of r.secrets) if (usageUnique(s)) remplacer(s, '[code à usage unique reçu — non gardé]');
    for (const s of nonGardes) remplacer(s, '[IBAN retiré — non gardé]');
    for (const s of retenus) if (!aRanger.some((x) => x.nom === s.nom && x.champ === s.champ)) remplacer(s, '[secret probable retiré — non gardé]');
    if (rang && !rang.ok) for (const s of aRanger) remplacer(s, DIT[rang.raison]);
    else if (rang?.ok) for (const s of aRanger) if (s.champ !== 'identifiant') this.odin.redactor.add(s.valeur); // masqué s'il revient (en mémoire vive seulement, comme les clés) ; l'identifiant n'est pas un secret
    // La ligne à la personne : des noms et des champs, jamais une valeur.
    const dire: string[] = [];
    if (rang?.ok && rang.ranges.length) {
      const remplaces = rang.ranges.filter((x) => x.remplaces.length);
      dire.push(`🔐 J'ai rangé au coffre : ${rang.ranges.map((x) => `${x.nom} — ${x.champs.join(', ')}`).join(' ; ')}${rang.ranges.some((x) => x.probables.length) ? ' (si ce n\'en était pas un, dis-le)' : ''}.${remplaces.length ? ` J'ai remplacé : ${remplaces.map((x) => `${x.nom} — ${x.remplaces.join(', ')}`).join(' ; ')} (l'ancienne valeur est gardée dans l'historique du coffre).` : ''}`);
    } else if (rang && !rang.ok) dire.push(({
      'coffre fermé': '🔐 Ton coffre est fermé : je n\'ai rien gardé, renvoie-le quand il sera ouvert.',
      'coffre illisible': '🔐 Je n\'ai pas pu ouvrir ton coffre : je n\'ai rien gardé, renvoie-le plus tard.',
      'non permis': '🔐 J\'ai retiré un secret de ton message : je ne l\'ai gardé nulle part.',
      voix: '🔐 Un secret dit à voix haute : je n\'ai rien gardé. Écris-le plutôt.',
    } as Record<string, string>)[rang.raison]);
    for (const s of retenus) dire.push(`🔐 Ce qui ressemblait à : ${s.nom} — ${s.champ}. Je ne l'ai pas rangé, il y en a déjà un au coffre, et je ne l'ai gardé nulle part. Si c'est le nouveau, redis-le en entier (« ${s.champ} de ${s.nom} : … »).`);
    if (r.secrets.some(usageUnique)) dire.push('🔐 Code à usage unique retiré de la conversation : je ne le garde pas.');
    if (nonGardes.length) dire.push('🔐 IBAN retiré de la conversation : je ne l\'ai pas gardé.');
    return { m: { ...m, text: texte }, retire: true, ligne: dire.join(' ') };
  }

  /** Après le tri : le canal efface chez lui le message qui portait un secret (quand il le peut), puis la ligne à la personne. */
  private async direSecretsRetires(recu: Inbound, tri: { retire: boolean; ligne?: string }): Promise<void> {
    const ch = this.channels.get(recu.channel) as (Channel & { apresTriSecrets?(m: Inbound, secret: boolean): Promise<'efface' | 'impossible' | undefined> }) | undefined;
    if (!ch) return;
    let retrait: 'efface' | 'impossible' | undefined;
    try { retrait = await ch.apresTriSecrets?.(recu, tri.retire); } catch { retrait = 'impossible'; }
    // Un courriel : pas de réponse automatique (l'expéditeur d'un courriel s'imite facilement).
    if (!tri.ligne || recu.channel === 'mail') return;
    if (!tri.retire) { await ch.send(recu.peer, tri.ligne).catch(() => {}); return; } // rien retiré à effacer chez le canal
    const nom = ({ telegram: 'Telegram', whatsapp: 'WhatsApp', signal: 'Signal', discord: 'Discord', slack: 'Slack' } as Record<string, string>)[recu.channel] ?? recu.channel;
    const efface = retrait === 'efface' ? ` Ton message est aussi effacé de ${nom}.`
      : retrait === 'impossible' ? ` Je n'ai pas pu effacer ton message de ${nom} : supprime-le toi-même.`
        : recu.channel === 'web' ? '' : ` Supprime ton message toi-même dans ${nom} : je ne peux pas l'effacer de là-bas.`;
    await ch.send(recu.peer, tri.ligne + efface).catch(() => {});
  }
  private async traiterMessage(m: Inbound, tour: SuiviTour, secretsTries = false): Promise<void> {
    const ch = this.channels.get(m.channel)!;
    // La clé d'accès (un programme) n'est pas le propriétaire : aucune phrase directe ne vaut pour elle, son texte est une
    // donnée de dehors (comme un appel de Kéryx), et ses demandes de validation vont au propriétaire, en la nommant.
    if (m.parCle) this.marquerCle(`${m.channel}:${m.peer}`);
    const owner = this.isOwner(m.channel, m.peer) && !m.parCle;
    // Un mot de passe dans le message du propriétaire : retiré AVANT le modèle, gardé à part (chiffré).
    // Une clé collée dans un message (de n'importe qui) : retirée AVANT l'enregistrement et le modèle, rangée au coffre,
    // masquée partout ensuite ; l'expéditeur est prévenu (U6).
    // Le tri d'entrée (handle) a déjà retiré des secrets : ces anciennes prises ne passent pas sur ses marques
    // (« mot de passe du NAS est [rangé au coffre : …] » serait pris pour un mot de passe « [rangé »).
    if (!secretsTries) { const k = extraireCles(m.text); if (k.cles.length) {
      if (!m.parCle) rangerClesRecues(this.odin.paths.home, k.cles); // la clé d'accès ne fait rien ranger : sa clé collée est retirée, gardée nulle part
      for (const c of k.cles) this.odin.redactor.add(c);
      m = { ...m, text: k.text };
      if (!m.parCle) await ch.send(m.peer, `🔐 J'ai mis ${k.cles.length > 1 ? `ces ${k.cles.length} clés` : 'cette clé'} au coffre : je ne la garde pas en clair et elle ne part pas vers l'IA. Change-la si elle a circulé ailleurs.`).catch(() => {});
    } }
    if (owner && !secretsTries) { const x = extractSecret(m.text); if (x.secret) { keepSecret(this.odin.paths.home, x.secret, x.label); this.odin.redactor.add(x.secret); m = { ...m, text: x.text }; } }
    // Profil : qui a demandé, quand, avec quelle preuve (des renvois, jamais le texte). Après le retrait des secrets ;
    // ne lève jamais et écrit plus tard : ne peut ni faire échouer ni ralentir ce message.
    noterDemande(this.odin.muninn, { canal: m.channel, pair: m.peer, proprietaire: owner, proprietaires: this.opts.owners[m.channel] ?? [] });
    const text = m.text.trim();

    // Commandes prioritaires, traitées même pendant qu'un tour est en cours.
    let cmd = text.match(/^\/(yes|no|oui|non|always|toujours)\s+(\S+)/i);
    // « oui », « non », « ok », « vas-y », « toujours »… tout court : seulement quand UNE seule demande attend ; plusieurs :
    // rien ne part, Odin donne la liste (chacune avec son identifiant) pour que tu dises laquelle.
    const bare = text.match(/^\/?(yes|no|oui|non|nan|ok|okay|ouais|vas[- ]y|d'accord|daccord|go|always|toujours)[\s.!]*$/i);
    if (!cmd && bare && owner && this.approbations.taille) {
      const seule = this.approbations.seule();
      // Plusieurs demandes tournent : une AUTRE demande de la conversation a répondu après cette validation (elle posait
      // peut-être sa propre question). Un doute : Odin demande laquelle, rien ne part. L'état décide, aucun mot n'est lu.
      const v = seule ? this.tachesDesValidations.get(seule) : undefined, der = this.dernieresReponses.get(`${m.channel}:${m.peer}`);
      if (seule && v && der && v.session === `${m.channel}:${m.peer}` && der.mission !== v.mission && der.at > v.at && taches.get(v.mission)?.enParallele) {
        return ch.send(m.peer, texteTache('tacheOuiLequel', this.odin.cfg.voice?.stt?.language, { mot: bare[1], n: taches.get(v.mission)?.numero ?? '?', id: seule, j: taches.get(der.mission)?.numero ?? '?' }));
      }
      if (!seule) {
        const l = this.approbations.dansLesTemps();
        if (!l.length) return ch.send(m.peer, TROP_TARD);
        return ch.send(m.peer, `Plusieurs demandes ont été faites : rien n'est parti. Réponds avec l'identifiant de celle que tu veux :\n${l.map((x) => `• ${x.resume.replace(/\s+/g, ' ')} → /yes ${x.id} ou /no ${x.id}`).join('\n')}`);
      }
      // Une demande née de la clé d'accès : un « oui » tout court (dit pour autre chose) ne la valide pas ; « non » la refuse.
      if (this.quotaCle.attend(seule) && !/^(no|non|nan)$/i.test(bare[1])) return ch.send(m.peer, `🔑 Cette demande vient d'un programme qui a ta clé d'accès : un « ${bare[1]} » tout court ne la valide pas. Réponds avec son bouton, ou « /yes ${seule} » (« /no ${seule} » pour refuser).`);
      cmd = Object.assign([text, bare[1], seule], { index: 0, input: text }) as RegExpMatchArray;
    } else if (!cmd && bare && text.startsWith('/') && owner) return ch.send(m.peer, 'Aucune demande en attente : elle a peut-être expiré. Redemande-moi l\'action, je la referai.');
    if (cmd) {
      // La réponse porte le numéro de l'action montrée dans cette demande : elle ne vaut que pour celle-là.
      const rep = this.approbations.repondre(cmd[2], cmd[1], owner, Date.now(), this.numerosMontres.get(cmd[2]));
      if (!rep.ok) return ch.send(m.peer, rep.raison);
      this.numerosMontres.delete(cmd[2]); this.quotaCle.rendre(cmd[2]);
      const ans = rep.reponse;
      for (const c of this.channels.values()) c.event?.(m.peer, { type: 'approval_done', id: cmd[2], answer: ans });
      return;
    }
    // Réveil : « je suis réveillé » (ou n'importe quel message pendant que le réveil sonne), « encore 5 min ».
    const run = this.alarmRun();
    if (owner && run && !run.acked) {
      const sn = /^\/reveil (\d+)$/.exec(text) ?? (/^(encore|laisse[- ]moi|snooze)\b.*?(\d+)?\s*(min)?/i.exec(text) as RegExpExecArray | null);
      if (sn && !/^\/reveil ok/.test(text)) {
        const min = Number(sn[1] ?? sn[2]) || 5;
        this.odin.muninn.setKv('alarm-run', JSON.stringify({ ...run, next: Date.now() + min * 60_000 }));
        return ch.send(m.peer, `😴 D'accord, je te rappelle dans ${min} min.`);
      }
      this.odin.muninn.setKv('alarm-run', JSON.stringify({ ...run, acked: Date.now() }));
      setMode(this.odin.muninn, 'disponible', 0);
      if (/^\/reveil ok$|^(je suis |c'est bon,? je suis )?(r[ée]veill[ée]e?|debout|lev[ée]e?)(?![a-zà-ÿ])|^ok\b|^merci\b/i.test(text)) {
        await ch.send(m.peer, '☀️ Parfait, bonne journée ! Voici ton point du matin.');
        void this.morning(Date.now(), true).catch(() => undefined);
        return;
      }
    }
    // Contrôle parental : bouton « +30 min » sous l'avertissement.
    const pcx = /^\/parental (\S+) (\d+)$/.exec(text);
    if (owner && pcx) {
      const r = extendParental(this.odin.muninn, pcx[1], Number(pcx[2]));
      if (r && r.state === 'blocked') await applyParental({ kv: this.odin.muninn, home: this.odin.paths.home, inventory: this.odin.inventory as never }).catch(() => []);
      return ch.send(m.peer, r ? `✅ ${r.label} : Internet jusqu'à ${new Date(r.until!).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.` : 'Règle introuvable.');
    }
    // Appareil qui demande l'accès à l'interface : /acces ok|non <id> (boutons), propriétaire seulement.
    const ac = /^\/acc[eè]s (ok|non) ([a-f0-9]{12})$/i.exec(text);
    if (ac) {
      if (!owner) return ch.send(m.peer, 'Seul le propriétaire peut autoriser un appareil.');
      const web = this.channels.get('web') as unknown as { pairDecide?(id: string, ok: boolean): { state: string; device: string; code: string } | undefined } | undefined;
      const r = web?.pairDecide?.(ac[2], ac[1].toLowerCase() === 'ok');
      if (!r) return ch.send(m.peer, 'Cette demande a expiré (10 min) : redemande l\'accès depuis l\'appareil.');
      return ch.send(m.peer, r.state === 'ok' ? `✅ ${r.device} (code ${r.code}) a maintenant accès à Odin.` : `❌ Accès refusé à ${r.device} (code ${r.code}).`);
    }
    // Mise à jour d'Odin : bouton « Mettre à jour » ou /update (propriétaire seulement).
    if (owner && /^\/(update|maj)\b/i.test(text)) {
      if (/plus tard/i.test(text)) return ch.send(m.peer, '👌 D\'accord, je te le redemanderai à la prochaine version.');
      await ch.send(m.peer, '⬆️ Je me mets à jour…');
      return ch.send(m.peer, await this.updateNow(true));
    }
    // Pythie : les boutons de la carte (Écouter · Fiche).
    const vs = owner ? /^\/volva (ecouter|fiche) ([a-f0-9]{6,20})$/.exec(text) : null;
    if (vs) {
      const e = await this.volvaEntry(vs[2]);
      if (!e) return ch.send(m.peer, 'Cette recherche n\'est plus dans l\'historique de Pythie.');
      if (vs[1] === 'ecouter') {
        if (!ch.sendVoice || !ttsReady(this.odin.cfg.voice)) return ch.send(m.peer, 'La voix d\'Odin n\'est pas réglée (Réglages → Voix).');
        const { spoken } = await import('../valhalla/modules/volva.ts');
        await speakAudio(spoken(e.answer), voiceFor(this.odin.cfg.voice, this.odin.cfg), 'opus_48000_64').then((a) => toVoiceNote(a)).then((a) => ch.sendVoice!(m.peer, a)).catch((x) => ch.send(m.peer, `⚠️ Je n'ai pas pu lire la réponse : ${(x as Error).message}`));
        return;
      }
      const { toMarkdown } = await import('../valhalla/volva/engine.ts');
      const md = toMarkdown({ question: e.q, answer: e.answer, sources: e.sources, at: e.at, engines: e.engines });
      if (ch.sendDocument) return ch.sendDocument(m.peer, `volva-${e.q.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.md`, new TextEncoder().encode(md), e.q);
      return ch.send(m.peer, md);
    }
    // Habitudes : réponse à une proposition (boutons /habitude oui|non, ou « oui » / « non » tout court), « redemande-moi ».
    const hb = /^\/habitude (oui|non)(?: (.+))?$/.exec(text);
    const prop = owner ? pendingProposal(this.odin.muninn) : undefined;
    if (owner && (hb || (prop && bare && !this.approbations.taille))) {
      const yes = hb ? hb[1] === 'oui' : /^(yes|oui|ouais|ok|okay|vas[- ]y|d'accord|daccord|go|always|toujours)$/i.test(bare![1]);
      const k = hb?.[2] ? knownHabits(this.odin.muninn).find((x) => x.key === hb[2]) : prop;
      if (!k) return ch.send(m.peer, 'Proposition expirée.');
      return ch.send(m.peer, yes ? this.activateHabit(k, m.channel, m.peer) : (setKnown(this.odin.muninn, { ...k, state: 'refused', at: Date.now() }), '👌 Compris, je ne te le proposerai plus.'));
    }
    if (owner && /^(re)?demande[- ]moi( avant| d'abord| la permission)?\b/i.test(text) && text.length < 80) {
      const tr = revokeTrust(this.odin.muninn);
      if (tr) return ch.send(m.peer, `👌 D'accord, je te redemanderai avant de faire « ${tr.example.slice(0, 100)} ».`);
    }
    // Rappels : boutons « C'est fait / Plus tard » (/rappel …) ou réponse en texte juste après un rappel.
    const rc = /^\/rappel (done|later) (\S+)(?: (\d+))?$/.exec(text);
    if (rc && owner) {
      const n = clearNag(this.odin.muninn, rc[2]);
      if (rc[1] === 'done') return ch.send(m.peer, n ? `👍 Noté : « ${n.text.slice(0, 80)} » est réglé.` : '👍 Noté.');
      const min = Number(rc[3] ?? 60), when = rc[3] === '0' ? tomorrowAt9() : new Date(Date.now() + min * 60_000);
      if (n) this.addReminder(n.text, n.channel, n.peer, when);
      return ch.send(m.peer, `⏰ D'accord, je te le rappelle ${whenFr(when)}.`);
    }
    if (owner && nags(this.odin.muninn).some((x) => x.peer === m.peer && Date.now() - x.at < 12 * 3600_000)) {
      const rep = reminderReply(text);
      if (rep) {
        const n = clearNag(this.odin.muninn, undefined, m.peer)!;
        if ('done' in rep) return ch.send(m.peer, `👍 Parfait, « ${n.text.slice(0, 80)} » est réglé. Je n'insiste plus.`);
        this.addReminder(n.text, n.channel, n.peer, rep.snooze);
        return ch.send(m.peer, `⏰ D'accord, je te le rappelle ${whenFr(rep.snooze)}.`);
      }
    }
    // Ton mode du moment, dit en passant : « je conduis », « je suis en réunion », « bonne nuit », « je suis de retour ».
    if (owner) {
      const md = modeFromText(text);
      if (md) {
        const was = getMode(this.odin.muninn).mode;
        setMode(this.odin.muninn, md.mode, md.minutes);
        // De retour : ce qui a été gardé pendant la réunion ou la nuit arrive maintenant.
        if (md.mode === 'disponible' && was !== 'disponible') { const kept = JSON.parse(this.odin.muninn.getKv('deferred') ?? '[]') as string[]; if (kept.length) { this.odin.muninn.setKv('deferred', ''); await ch.send(m.peer, `— Pendant que tu étais occupé :\n${kept.join('\n\n').slice(0, 3000)}`).catch(() => {}); } }
      }
      // « Comme d'hab », « refais pareil » : Odin précise pour lui-même de quoi il s'agit.
      try {
        const journal = JSON.parse(this.odin.muninn.getKv('task-journal') ?? '[]');
        const hint = resolveShortcut(text, journal, knownHabits(this.odin.muninn));
        if (hint) m = { ...m, text: `${m.text}\n\n[Précision d'Odin pour lui-même : ${hint}]` };
      } catch { /* facultatif */ }
    }
    const sessionId = `${m.channel}:${m.peer}`;
    this.odin.muninn.setKv('last-inbound', String(Date.now()));
    // « stop » du propriétaire : TOUT s'arrête (toutes les conversations, travail continu, tâches de fond, navigateur,
    // entraînement de Soul) et l'initiative est en pause jusqu'à « reprends ». Un membre n'arrête que sa conversation.
    if (!m.parCle && /^\/?(stop|arr[êe]te tout|stoppe tout)[\s.!]*$/i.test(text)) {
      if (!owner) { this.abortSession(sessionId); return ch.send(m.peer, '⏹ Arrêté (ta conversation).'); }
      const n = this.toutArreter(`${m.channel}:${m.peer}`);
      return ch.send(m.peer, `⏹ Tout est arrêté (${n} conversation(s) en cours, et les tâches de fond) et je ne prends plus d'initiative. Dis « reprends » quand tu veux.`);
    }
    if (owner && /^\/?(reprends|reprend|tu peux reprendre)[\s.!]*$/i.test(text) && this.initiativeEnPause()) {
      this.odin.muninn.setKv('initiative-pause', '');
      // Les tâches échues PENDANT la pause ne partent pas toutes d'un coup : chacune est reportée à sa prochaine échéance
      // (un script de 3 h ne part pas à midi), et je te dis lesquelles ont été sautées.
      const maintenant = Date.now(), sautees: string[] = [];
      for (const job of this.odin.muninn.dueJobs(maintenant)) {
        if (isReminderJob(job)) continue;
        this.odin.muninn.advanceJob(job.id, maintenant, prochaineTache(job.cron, maintenant));
        sautees.push(parseScriptJob(job.prompt)?.name ?? job.prompt.slice(0, 60));
      }
      this.odin.heimdall.noter({ evenement: 'reprise', par: `${m.channel}:${m.peer}`, sautees });
      return ch.send(m.peer, `▶️ Je reprends : travail continu et initiatives à nouveau permis.${sautees.length ? ` Tâches sautées pendant la pause (reprises à leur prochaine heure) : ${sautees.join(' ; ')}.` : ''}`);
    }

    const speaker = this.speakerOf(m.channel, m.peer, m.name);
    // Appairage : un inconnu reçoit un code que le propriétaire doit approuver.
    if (!owner && speaker.role !== 'member' && !m.parCle) {
      const status = this.odin.muninn.pairingStatus(m.channel, m.peer);
      if (status !== 'approved') {
        const code = this.odin.muninn.requestPairing(m.channel, m.peer, m.name);
        return ch.send(m.peer, `Bonjour ! Je ne te connais pas encore. Code d'appairage : ${code}\nDemande à mon propriétaire de lancer : odin pairing approve ${m.channel} ${code}\n(Ton identifiant ${m.channel} : ${m.peer} — si tu es le propriétaire, ajoute-le dans l'interface web, Réglages → Telegram.)`);
      }
    }
    if (owner && /^\/pair\s+(\S+)/i.test(text)) {
      const r = this.odin.muninn.approvePairing(m.channel, text.split(/\s+/)[1]);
      return ch.send(m.peer, r ? `✅ ${r.name} est appairé.` : 'Code inconnu ou expiré.');
    }
    if (owner && /^\/essai\b/i.test(text)) {
      const on = /\b(off|non|stop|0)\b/i.test(text) ? false : /\b(on|oui|1)\b/i.test(text) ? true : !this.odin.agent.dryRun();
      this.odin.agent.setDryRun(on);
      for (const c of this.channels.values()) c.notify?.('state');
      return ch.send(m.peer, on ? '🧪 Mode essai activé : je prépare et j\'explique tout, sans rien changer. (/essai off pour revenir)' : '✅ Mode essai coupé : j\'agis pour de vrai.');
    }
    // « /new » (Telegram, odin chat) et « masque la conversation » : une seule conversation avec Odin (19/11), on la
    // masque (src/muninn/fil.ts) : l'écran du fil repart vide et Odin repart à neuf ; rien n'est effacé.
    if (!m.parCle && (/^\/new\b/i.test(text) || masquerCommand(text))) {
      masquerSession(this.odin.muninn, sessionId);
      if (!quiDeSession(sessionId)) return ch.send(m.peer, '🆕 Je repars à neuf, sans le contexte d\'avant. Rien n\'est effacé.');
      for (const c of this.channels.values()) c.notify?.('fil');
      return ch.send(m.peer, '🙈 Conversation masquée : je repars à neuf, sans le contexte d\'avant. Rien n\'est effacé : « Réafficher l\'historique » remet tout.');
    }
    // « Supprime cette conversation » (à l'écrit ou à la voix) : Odin demande confirmation, puis la met à la corbeille 7 jours.
    if (owner) {
      const pendingKey = `conv-delete-pending:${sessionId}`, pending = Number(this.odin.muninn.getKv(pendingKey) ?? 0);
      if (pending && Date.now() - pending < 120_000 && /^(oui|ok|d'accord|vas-y|confirme)\b.{0,30}$|^oui,? supprime/i.test(text.trim())) {
        this.odin.muninn.setKv(pendingKey, '');
        this.odin.muninn.trashSession(sessionId);
        for (const c of this.channels.values()) c.notify?.('state');
        return ch.send(m.peer, '🗑 Conversation supprimée. Elle reste 7 jours dans la corbeille (Réglages → Voix), puis elle est effacée pour de bon.');
      }
      if (pending) this.odin.muninn.setKv(pendingKey, '');
      if (deleteConvCommand(text)) {
        this.odin.muninn.setKv(pendingKey, String(Date.now()));
        return ch.send(m.peer, '⚠️ Je supprime cette conversation ? Réponds « oui, supprime » pour confirmer (sinon je ne touche à rien).');
      }
    }
    // Mode de réponse à l'oral ou à l'écrit : « réponds par écrit » / « parle-moi » (phrase seule, pas « parle-moi de… »).
    const mode = owner ? replyModeCommand(text) : undefined;
    if (mode) {
      const { applySettings } = await import('../settings.ts');
      applySettings(this.odin.paths, this.odin.cfg, 'voice_options', { replyMode: mode });
      for (const c of this.channels.values()) c.notify?.('state');
      return ch.send(m.peer, mode === 'texte' ? '✍️ D\'accord, je te réponds par écrit seulement. Dis « parle-moi » pour que je reparle.' : '🔊 D\'accord, je te réponds à voix haute (et par écrit).');
    }
    // Voix d'homme ou de femme, à la demande (sans IA) : « parle avec une voix de femme », « reprends ta voix d'homme ».
    const genre = owner ? voiceGenderCommand(text) : undefined;
    if (genre) {
      // Le seul réglage « Odin : homme ou femme » : la voix et les accords du texte suivent tout de suite.
      const { applySettings } = await import('../settings.ts');
      applySettings(this.odin.paths, this.odin.cfg, 'genre', { genre });
      for (const c of this.channels.values()) c.notify?.('state');
      return ch.send(m.peer, genre === 'femme' ? '👩 D\'accord, je prends une voix de femme, et je parle de moi au féminin.' : '👨 D\'accord, je prends une voix d\'homme, et je parle de moi au masculin.');
    }
    // Quelle IA a traité quoi (journal réel) : /ia, /ia 5, /ia tout, /ia bilan, /ia eco (les économies).
    const ia = /^\/ia\b\s*(tout|bilan|eco|[ée]conomies|\d+)?/i.exec(text);
    if (owner && ia) {
      const arg = (ia[1] ?? '').toLowerCase();
      if (/^(eco|[ée]conomies)$/.test(arg)) return ch.send(m.peer, savingsText(this.odin.muninn, this.odin.agent.deps.router.routes.map((r) => ({ name: r.provider.name, priceIn: r.cfg.priceInPerM, priceOut: r.cfg.priceOutPerM }))));
      const scope = arg === 'tout' ? 'tout' : arg === 'bilan' ? 'bilan' : arg ? 'conversation' : 'dernier';
      return ch.send(m.peer, routingReport(this.odin.muninn, { scope, sessionId, limit: Number(arg) || 10 }));
    }
    if (/^\/status\b/i.test(text)) {
      const u = this.odin.muninn.usageSince(Date.now() - 86_400_000);
      return ch.send(m.peer, `Odin en ligne. 24 h : ${u.tokens_in + u.tokens_out} jetons, ${u.cost_usd.toFixed(3)} $.`);
    }

    // Plusieurs demandes en même temps (01/12), sans limite pour LUI seul (le propriétaire en personne) : chaque message
    // devient une tâche qui part tout de suite ; deux tâches qui touchent à la même chose passent l'une après l'autre au
    // moment d'agir, et une tâche peut attendre, arrêter ou préciser une autre (src/core/taches-paralleles.ts).
    // Pour tout autre (famille, inconnu, clé d'accès, courriel, appel, Kéryx) : la file d'avant, un tour à la fois.
    // « En personne » : sa conversation du web (`principal`) et ses identifiants de messagerie à lui ; la tablette de la
    // maison, Pégase, Vénus, le pair « raccourci », la voix et tout autre pair du web gardent la file (02/12).
    const enPersonne = m.channel === 'web' ? m.peer === 'principal' : (this.opts.owners[m.channel] ?? []).includes(m.peer);
    const sansFile = owner && enPersonne && !m.parCle && !SANS_PARALLELE.has(m.channel);
    const prev = sansFile ? Promise.resolve() : this.queues.get(sessionId) ?? Promise.resolve();
    const next = prev.then(() => { tour.enCours(); return this.runTurn(m, ch, sessionId, owner, speaker); })
      .then(() => tour.finir('réussi'), (e) => { tour.finir('échec'); throw e; }).catch((e) => console.error('[bifrost]', (e as Error).message));
    if (!sansFile) this.queues.set(sessionId, next);
    await next;
  }

  private async runTurn(m: Inbound, ch: Channel, sessionId: string, owner: boolean, speaker?: ReturnType<Gateway['speakerOf']>): Promise<void> {
    const ctrl = new AbortController(), missionId = nouvelleMission(), cleTache = `${sessionId}\u0000${missionId}`;
    this.aborts.set(cleTache, ctrl);
    const oublierArret = taches.brancherArret(missionId, () => ctrl.abort());
    // « Odin écrit… » tant qu'il travaille (Telegram l'efface au bout de 5 s : on le renouvelle).
    const typing = ch.typing ? setInterval(() => void ch.typing!(m.peer), 4500) : undefined;
    void ch.typing?.(m.peer);
    const used: string[] = [], t0 = Date.now();
    // Vocal dans une autre langue : Odin répond dans cette langue (texte et voix).
    const lang = m.voice ? spokenLanguage(m.text) : undefined;
    const langHint = lang && lang !== 'fr' ? `\n\n[Précision d'Odin pour lui-même : il t'a parlé en ${LANG_NAME[lang] ?? lang} (${lang}) ; réponds en ${LANG_NAME[lang] ?? lang}.]` : '';
    // Plume (le correcteur d'Odin) relit d'abord ce qu'on demande de corriger, s'il est activé pour l'IA (sinon rien n'est appelé).
    const plume = owner ? await import('../valhalla/snotra/partout.ts').then((p) => p.indiceIA(m.text, this.odin.paths.workspace)).catch(() => '') : '';
    try {
      const r = await this.odin.agent.run(m.text + langHint + plume, {
        // Un membre est de confiance (son texte n'est pas une « donnée externe »), mais son autonomie est plafonnée.
        // Kéryx est joint de DEHORS (numéro affiché usurpable) : même propriétaire et code prouvé, son texte reste une
        // donnée non fiable (anti-injection : les actions peu réversibles redemandent alors confirmation « ok envoie »).
        sessionId, missionId, arrivee: m.arrivee, channel: m.channel, peer: m.peer, trusted: (owner || speaker?.role === 'member') && m.channel !== 'keryx', signal: ctrl.signal, speaker, parCle: m.parCle,
        withoutAi: m.voice === true && this.odin.cfg.voice.brain === 'sans-ia',
        onEvent: (e) => {
          if (e.type === 'tool_start') used.push(e.name);
          ch.event?.(m.peer, e);
          if (e.type === 'skill_proposed') void ch.send(m.peer, e.active ? `💡 Nouvelle compétence apprise, active tout de suite : ${e.name}` : `💡 Nouvelle compétence proposée : ${e.name} (odin skills approve ${e.name})`);
        },
      });
      // Habitudes : on retient ce que le propriétaire demande, et quand (jamais le contenu des réponses).
      if (owner && r.stopReason === 'done') { try { recordAsk(this.odin.muninn, m.text, used); } catch { /* pas bloquant */ } }
      // Prónoia : juge ses prévisions de demande et apprend (rien si elle est coupée, absente ou en mode privé).
      if (owner && r.stopReason === 'done') noterDemandeOdin(this.odin.paths.home, m.text, this.odin.cfg.voice.privacy?.privateMode === true);
      // Son visage : l'autocollant de son humeur (ses yeux) quand elle change. Deux émotions du même socle
      // (colère puis rage) ont le même autocollant : il n'est pas renvoyé.
      const mood = r.mood && MOODS[r.mood] ? r.mood : undefined;
      if (mood && ch.sendSticker && this.odin.cfg.mood.stickers && this.lastMood.get(sessionId) !== (cleAutocollant(mood) ?? mood)) {
        const webp = moodSticker(mood);
        if (webp) await ch.sendSticker(m.peer, webp).catch((e) => console.error('[humeur]', (e as Error).message));
      }
      if (mood) this.lastMood.set(sessionId, cleAutocollant(mood) ?? mood);
      // Sa réaction : un émoji à la fin du texte (même taille que le texte), sur Telegram.
      // Sur Telegram, le canal ajoute son visage (émoji personnalisé, ou l'émoji classique) à la fin.
      // Quelle IA a traité la demande : discret dans l'application, sur demande ailleurs (/ia).
      // Odin dit aussi si la demande avait besoin d'une IA : « Sans IA : … », ou « … a répondu · IA nécessaire : … ».
      const show = this.odin.cfg.routing.showModel ?? 'web';
      const ia = iaLine(r);
      // Hors de l'application : la ligne complète si tu l'as demandée « partout » ; sinon un simple « fait sans IA ».
      const byLine = !owner || !ia || m.channel === 'web' || show === 'jamais' ? '' : show === 'partout' ? `\n\n— ${ia}` : r.ai && !r.ai.needed ? '\n\n🔌 Fait sans IA.' : '';
      // Plusieurs tâches à la fois : la réponse commence par la demande à laquelle elle répond (rien quand elle était seule).
      const body = taches.enTete(missionId) + (r.text || '(pas de réponse)') + decisionsFooter(r.decisions) + (r.notices.length ? `\n\nℹ️ ${r.notices.join(' ')}` : '') + byLine;
      // Texte seul : plus d'émoji ajouté à la fin (demande du propriétaire)
      // Une recherche de Pythie pendant ce tour : sur Telegram, la réponse part en carte (Écouter · Fiche · Ouvrir dans Pythie).
      const found = m.channel !== 'web' && ch.name === 'telegram' ? (await this.volvaSince(t0)).sort((a, b) => b.at - a.at)[0] : undefined;
      if (found) {
        const { searchCard } = await import('../valhalla/volva/carte.ts'), pub = (this.odin.cfg.web as { publicUrl?: string }).publicUrl?.replace(/\/$/, '');
        await ch.send(m.peer, found.answer, { final: true, search: { id: found.id, html: searchCard(found), ...(pub ? { url: `${pub}/recherche#r=${found.id}` } : {}) } });
        // Ce qu'Odin ajoute en plus de la recherche (une appli qui a vérifié, une question) part à la suite.
        if (r.text && !r.text.includes(found.answer.slice(0, 60))) await ch.send(m.peer, body, { ...(owner && ia && show !== 'jamais' ? { model: ia } : {}) });
      } else await ch.send(m.peer, body, { final: true, ...(owner && ia && show !== 'jamais' ? { model: ia } : {}) });
      this.dernieresReponses.set(sessionId, { mission: missionId, at: Date.now() });
      // Tu as parlé : Odin te répond aussi à voix haute (note vocale), si la voix est réglée.
      // … ou quand tu le demandes (« réponds-moi en vocal », « dis-le à voix haute »).
      // (« à voix haute » s'écrit avec un accent : la limite de mot classique ne le voyait pas, la demande était ignorée.)
      const askVoice = /(?<![\p{L}\p{N}])(en vocal|vocalement|[aà] voix haute|message vocal|note vocale|dis[- ]le[- ]moi)(?![\p{L}\p{N}])/iu.test(m.text);
      const driving = owner && getMode(this.odin.muninn).mode === 'conduite';
      // (Tu as parlé : réponse vocale par défaut, sauf si tu as coupé « répondre en vocal » dans Réglages → Voix.)
      if ((m.voice && this.odin.cfg.voice.voiceReplies !== false || askVoice || driving) && ch.sendVoice && ttsReady(this.odin.cfg.voice) && r.text) {
        await speakAudio(r.text, voiceFor(this.odin.cfg.voice, this.odin.cfg), 'opus_48000_64', undefined, process.env, lang).then((a) => toVoiceNote(a)).then((a) => ch.sendVoice!(m.peer, a)).catch((e) => console.error('[voix]', (e as Error).message));
      }
    } catch (e) {
      // Une tâche finie en erreur garde ce qu'elle avait à dire (une précision non lue, src/core/taches-paralleles.ts) : envoyé quand même.
      const notes = (e as { notices?: unknown } | null)?.notices;
      if (Array.isArray(notes) && notes.length) await ch.send(m.peer, `${taches.enTete(missionId)}ℹ️ ${notes.join(' ')}`).catch(() => undefined);
      throw e;
    } finally {
      clearInterval(typing);
      this.aborts.delete(cleTache);
      oublierArret();
    }
  }

  /** Les validations partent vers le propriétaire sur un canal interactif. */
  readonly approver: Approver = {
    approve: async (req: ApprovalRequest) => {
      const target = this.approvalTarget(req.sessionId);
      if (!target) return false;
      const head = req.severity === 'grave' ? '🛑 Décision GRAVE : Odin a besoin de toi' : '⚠️ Odin demande une validation';
      const options = `Réponds oui ou non${req.grantable ? ' (ou « toujours » pour ne plus te le demander)' : ''}. Réf. /yes ${req.id}`;
      // Née de la clé d'accès : limitée en nombre ; et ce qui vient de sa demande (résumé, raison) tient sur une ligne,
      // sans clé dessinée, derrière la marque d'Odin : son texte ne peut ni imiter la ligne « Demandé par… », ni la repousser.
      const cle = this.deLaCle(req.sessionId);
      if (cle) { const q = this.quotaCle.prendre(req.id, this.odin.cfg.policy.approvalTimeoutSec * 1000); if (q.dire) void this.tellOwner(`🔑 Un programme qui a ta clé d'accès fait naître trop de demandes de validation (${LIMITE_CLE.enAttente} en attente ou ${LIMITE_CLE.parHeure} en une heure, au plus) : je refuse les suivantes sans te déranger. Si ce n'est pas un de tes programmes, change la clé (Réglages, ou « odin web rotate »).`).catch(() => {}); if (!q.ok) return false; }
      // Ce qui part en texte (message, carte, liste « plusieurs demandes », ligne au membre) est masqué : le résumé et la
      // raison peuvent citer un paramètre (une clé, un mot de passe tapé).
      const sur = this.odin.redactor.redact(req.summary), surPourquoi = this.odin.redactor.redact(req.reason);
      const resume = cle ? `🔑 ${pourLaCarte(sur)}` : sur, pourquoi = cle ? pourLaCarte(surPourquoi) : surPourquoi, raison = cle ? `${DEMANDE_PAR_LA_CLE} ${pourquoi}` : pourquoi;
      // Plusieurs tâches à la fois : la demande dit à quelle tâche elle appartient (rien quand une seule tourne).
      const pourTache = taches.ligneValidation(), saTache = taches.courante();
      if (saTache) { this.tachesDesValidations.set(req.id, { mission: saTache.id, session: saTache.sessionId, at: Date.now() }); setTimeout(() => this.tachesDesValidations.delete(req.id), this.odin.cfg.policy.approvalTimeoutSec * 1000 + 60_000).unref?.(); }
      const msg = `${head}\n${pourTache ? `${pourTache}\n` : ''}${cle ? `${DEMANDE_PAR_LA_CLE}\n` : ''}Action : ${resume}\nPourquoi : ${pourquoi}\n${options}`;
      // Heimdall tranche « non » après approvalTimeoutSec : passé ce délai, une réponse dit « trop tard » (rien ne part) ;
      // on oublie la demande une minute après pour ne pas accumuler.
      const answer = this.approbations.attendre(req.id, { echeanceMs: this.odin.cfg.policy.approvalTimeoutSec * 1000, resume });
      const montre = empreinteEnCours();
      if (montre) { this.numerosMontres.set(req.id, numeroCourt(montre)); setTimeout(() => this.numerosMontres.delete(req.id), this.odin.cfg.policy.approvalTimeoutSec * 1000 + 60_000).unref?.(); }
      // Canaux qui savent afficher une carte (interface web) : évènement typé, pas de détection par le texte.
      target.ch.event?.(target.peer, { type: 'approval', id: req.id, summary: resume, reason: raison, severity: req.severity, grantable: req.grantable, ...(pourTache ? { tache: pourTache } : {}) });
      await target.ch.send(target.peer, msg, { approval: { id: req.id, grantable: req.grantable } });
      // La demande vient d'un membre : on le prévient que le propriétaire a été sollicité.
      const [sc, ...sp] = req.sessionId.split(':'); const sch = this.channels.get(sc); const speer = sp.join(':');
      if (sch?.interactive && (sc !== target.ch.name || speer !== target.peer) && this.odin.muninn.userFor(sc, speer)?.role === 'member') await sch.send(speer, `⏳ Cette action (${sur.slice(0, 80)}) demande l'accord du propriétaire : je lui ai transmis.`).catch(() => {});
      return answer;
    },
  };

  /**
   * Les conversations où parle la clé d'accès (posées par le serveur web, `parCle`) ; leurs sous-agents en font partie.
   * Notées aussi sur le disque : après un redémarrage, une mission reprise, un message rejoué ou une tâche planifiée de
   * ces conversations restent ceux de la clé.
   */
  private sessionsCle = new Set<string>();
  private quotaCle = new QuotaCle();
  private marquerCle(conv: string): void { if (this.sessionsCle.has(conv)) return; this.sessionsCle.add(conv); if (this.odin.muninn.getKv(`parole-cle:${conv}`) !== '1') this.odin.muninn.setKv(`parole-cle:${conv}`, '1'); }
  private deLaCle(sessionId: string): boolean { const [canal, pair] = sessionId.split(':'), conv = `${canal}:${pair}`; return this.sessionsCle.has(conv) || this.odin.muninn.getKv(`parole-cle:${conv}`) === '1'; }

  private approvalTarget(sessionId: string): { ch: Channel; peer: string } | undefined {
    const [channel, ...rest] = sessionId.split(':');
    const peer = rest.join(':');
    const ch = this.channels.get(channel);
    if (ch?.interactive && this.isOwner(channel, peer) && !this.deLaCle(sessionId)) return { ch, peer };
    return this.ownerTarget();
  }

  /** Bouton « Envoyer un test » d'une messagerie : un message au propriétaire, ou la raison de l'échec en clair. */
  async testChannel(name: string): Promise<{ ok: boolean; message: string }> {
    const ch = this.channels.get(name);
    if (!ch) return { ok: false, message: this.failed.get(name) ? `${name} n'a pas démarré : ${this.failed.get(name)}` : `${name} n'est pas activé (coche « Activer » puis Enregistrer)` };
    const peer = (this.opts.owners[name] ?? []).find((o) => o !== '*');
    if (!peer) return { ok: false, message: 'ajoute ton numéro ou identifiant (propriétaire) d\'abord' };
    try {
      await ch.send(peer, '✅ Test Odin : je te reçois bien ici. Tu peux me parler sur cette messagerie comme dans l\'application (même mémoire). Tape /ia pour savoir quelle IA t\'a répondu.');
      return { ok: true, message: `message envoyé à ${peer}` };
    } catch (e) {
      const m = (e as Error).message;
      // WhatsApp : Meta n'autorise un message libre que dans les 24 h qui suivent ton dernier message.
      if (name === 'whatsapp' && /131047|re-?engagement|24 ?h/i.test(m)) return { ok: false, message: 'WhatsApp n\'accepte un message d\'Odin que dans les 24 h qui suivent ton dernier message : écris-lui d\'abord « bonjour » sur WhatsApp, puis refais le test.' };
      return { ok: false, message: m.slice(0, 300) };
    }
  }

  /** L'auteur d'une tâche programmée (noté à la programmation ; sinon déduit de sa messagerie, au plus prudent). */
  private auteurTache(job: { id: string; channel: string; peer: string }): { role: 'owner' | 'member' | 'guest'; nom: string; autonomie?: 'prudent' | 'equilibre' | 'autonome'; prive?: boolean } {
    try { const a = JSON.parse(this.odin.muninn.getKv(`tache-auteur:${job.id}`) ?? 'null'); if (a && (a.role === 'owner' || a.role === 'member' || a.role === 'guest')) return a; } catch { /* illisible : prudence */ }
    if (this.isOwner(job.channel, job.peer)) return { role: 'owner', nom: 'propriétaire' };
    const sp = this.speakerOf(job.channel, job.peer);
    return { role: sp.role === 'owner' ? 'guest' : sp.role, nom: sp.name || job.peer, autonomie: sp.autonomy };
  }

  /** L'initiative (travail continu, rondes, veille, entraînement) est-elle en pause (« stop ») ? */
  initiativeEnPause(): boolean { return this.odin.muninn.getKv('initiative-pause') === '1'; }
  /** Les tâches de fond en cours (travail continu, rondes, tâches planifiées…) : « stop » les arrête aussi. */
  private fond = new Set<AbortController>();
  private signalFond(): AbortSignal {
    const c = new AbortController(); this.fond.add(c);
    setTimeout(() => this.fond.delete(c), 3 * 3600_000).unref?.();
    return c.signal;
  }
  /** « Stop » : arrête toutes les tâches en cours et met l'initiative en pause. Rend le nombre de tâches arrêtées. */
  toutArreter(par: string): number {
    const n = new Set([...this.aborts.keys()].map((k) => k.split('\u0000')[0])).size;
    for (const a of this.aborts.values()) a.abort();
    for (const c of this.fond) c.abort();
    this.fond.clear();
    this.odin.muninn.setKv('initiative-pause', '1');
    try { piloteExistant()?.interrompre('stop'); } catch { /* rien */ }
    try { closeBrowsers(); } catch { /* rien */ }
    this.odin.heimdall.noter({ evenement: 'stop', par, taches: n });
    return n;
  }

  /** Arrête toutes les tâches en cours d'une conversation (« stop » d'un membre). */
  abortSession(sessionId: string): boolean {
    let n = 0;
    // (Une clé sans mission — la conversation seule — compte aussi : c'est la forme d'avant le 01/12.)
    for (const [k, a] of this.aborts) if (k === sessionId || k.startsWith(`${sessionId}\u0000`)) { a.abort(); n++; }
    return n > 0;
  }
  /** Arrête UNE tâche (bouton Arrêter de l'onglet Missions) : les autres tâches de la conversation continuent. */
  abortMission(missionId: string): boolean {
    for (const [k, a] of this.aborts) if (k.endsWith(`\u0000${missionId}`)) { a.abort(); return true; }
    return false;
  }
  /** Relance une mission (« continue ») dans sa session, au nom du propriétaire. */
  async resume(sessionId: string, text = 'Continue la mission là où tu t\'étais arrêté.'): Promise<void> {
    const [channel, ...rest] = sessionId.split(':');
    const ch = this.channels.get(channel) ?? this.ownerTarget()?.ch;
    if (!ch) throw new Error('aucun canal pour reprendre cette mission');
    await this.handle({ channel: ch.name, peer: channel === ch.name ? rest.join(':') : (this.ownerTarget()?.peer ?? 'principal'), name: 'propriétaire', text, ...(this.deLaCle(sessionId) ? { parCle: true } : {}) });
  }

  /** Premier propriétaire joignable sur un canal interactif (Telegram, interface web…). */
  ownerTarget(): { ch: Channel; peer: string } | undefined {
    for (const [name, owners] of Object.entries(this.opts.owners)) {
      const c = this.channels.get(name);
      const peer = owners[0] === '*' ? c?.defaultPeer : owners[0];
      if (c?.interactive && peer) return { ch: c, peer };
    }
    return undefined;
  }

  /** Lance un balayage du réseau maintenant et prévient le propriétaire des changements. */
  async scanNetwork(full: boolean): Promise<ScanReport | undefined> {
    if (this.scanning) return undefined;
    this.scanning = true;
    try {
      const r = await scanNetwork(this.odin.inventory, this.odin.cfg.network, full, this.opts.discover);
      if (this.odin.cfg.network.notify && hasChanges(r)) {
        const t = this.ownerTarget();
        if (t) await t.ch.send(t.peer, `🛰 Horus — ${formatReport(r)}`).catch(() => {});
      }
      for (const ch of this.channels.values()) ch.notify?.('inventory');
      return r;
    } finally {
      this.scanning = false;
    }
  }

  /** Envoie le rapport du soir une fois par jour quand Odin Breaker est choisi. */
  private async breakerReport(now: number): Promise<void> {
    if (this.initiativeEnPause()) return;
    const m = this.odin.cfg.mimir, at = m.breaker.reportAt;
    if (m.autonomy !== 'breaker' || !at || !validHhmm(at)) return;
    const d = new Date(now), [h, mi] = at.split(':').map(Number);
    if (d.getHours() * 60 + d.getMinutes() < h * 60 + mi) return;
    const stamp = join(this.odin.paths.logs, 'breaker-report.txt'), day = d.toDateString();
    if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === day) return;
    writeFileSync(stamp, day);
    let { text } = breakerDigest(join(this.odin.paths.logs, 'audit.jsonl'), now - 86_400_000);
    // Initiative du soir : Odin relit sa journée et met lui-même en place routines et rappels utiles.
    const t = this.ownerTarget();
    if (m.breaker.proactive && this.modelePret()) {
      // Le bilan du soir (rapport à 21 h) peut tomber hors de la plage « nuit » : on applique Breaker le temps du bilan.
      const wasBreaker = this.odin.heimdall.breakerActive();
      if (!wasBreaker) this.odin.heimdall.setBreaker({ ...m.breaker, schedule: 'always' });
      const r = await this.odin.agent.run(PROACTIVE_PROMPT, { sessionId: 'breaker:soir', channel: t?.ch.name ?? 'web', peer: t?.peer ?? 'principal', trusted: true, unattended: true, signal: this.signalFond(), automatique: PROACTIVE_PROMPT })
        .catch((e) => ({ text: `(bilan impossible : ${(e as Error).message.slice(0, 120)})` }));
      if (!wasBreaker) this.odin.heimdall.setBreaker(m.breaker);
      if (r.text.trim()) text = `${text || '⚡ Rapport du soir — Odin Breaker'}\n\n🧭 Initiative : ${r.text.trim().slice(0, 1200)}`;
    }
    if (text && t) await t.ch.send(t.peer, text).catch(() => {});
  }

  /** Tâches planifiées : exécution sans surveillance (validations refusées, sauf en Odin Breaker). */
  private lastWatch = 0;
  private lastCare = 0;
  private lastEmbed = 0;
  /** Des vecteurs restent à faire (budget atteint) : on continue au passage suivant, sans attendre 5 min. */
  private vecteursEnRoute = false;
  private lastAgenda = 0;
  private updating = false;
  private careCtx() { return { home: this.odin.paths.home, logs: this.odin.paths.logs, proxmox: { url: this.odin.cfg.proxmox.url, token: process.env.PROXMOX_TOKEN ?? '' } }; }
  /** Prévient le propriétaire (Telegram ou autre canal) et ses appareils (push). */
  /** En ce moment, faut-il éviter de déranger (nuit, ou rendez-vous en cours) ? */
  quietNow(now = Date.now()): string | undefined {
    // Ton mode du moment (« bonne nuit », « je suis en réunion ») passe avant les horaires.
    const lm = getMode(this.odin.muninn, now);
    if (lm.mode === 'sommeil') return 'tu dors';
    if (lm.mode === 'reunion' || lm.mode === 'occupe') return lm.mode === 'reunion' ? 'tu es en réunion' : 'tu es occupé';
    const q = this.odin.cfg.quiet; if (!q?.enabled) return undefined;
    const d = new Date(now), m = d.getHours() * 60 + d.getMinutes(), toMin = (s: string) => { const [h, mi] = s.split(':').map(Number); return h * 60 + mi; };
    const a = toMin(q.from), b = toMin(q.to);
    if (a > b ? m >= a || m < b : m >= a && m < b) return 'nuit';
    if (q.agenda) { try { const ev = JSON.parse(this.odin.muninn.getKv('agenda-today') ?? '[]') as Array<{ start: number; end: number; title: string }>; const busy = ev.find((e) => e.start <= now && now < e.end); if (busy) return `rendez-vous « ${busy.title} »`; } catch { /* agenda indisponible */ } }
    return undefined;
  }

  /** Message au propriétaire depuis l'extérieur (automatisations). */
  /**
   * `urgent` : passe même en « Ne pas déranger » (alerte critique d'une appli). `photo` : chemin d'une
   * image jointe au message quand la messagerie sait le faire (Telegram) ; sinon le texte seul.
   */
  notifyOwner(text: string, o: { urgent?: boolean; photo?: string } = {}): Promise<void> { return this.tellOwner(text, 'home', Boolean(o.urgent), o.photo); }

  private async tellOwner(text: string, view = 'home', urgent = false, photo?: string): Promise<void> {
    // Ne pas déranger : hors urgence, le message attend le rapport du matin (ou la fin du rendez-vous).
    // Discrétion « seulement l'urgent » : le reste attend le bilan, comme pendant « Ne pas déranger ».
    if (!urgent && (this.quietNow() || this.odin.muninn.getKv('discretion') === 'urgent')) {
      const l = JSON.parse(this.odin.muninn.getKv('deferred') ?? '[]') as string[]; l.push(text.slice(0, 1500)); this.odin.muninn.setKv('deferred', JSON.stringify(l.slice(-30)));
      for (const ch of this.channels.values()) ch.notify?.('watch');
      return;
    }
    const pending = JSON.parse(this.odin.muninn.getKv('deferred') ?? '[]') as string[];
    if (pending.length) { this.odin.muninn.setKv('deferred', ''); text = `${text}\n\n— Pendant que tu étais occupé :\n${pending.join('\n\n').slice(0, 3000)}`; }
    const t = this.ownerTarget();
    let sent = false;
    if (t && photo && t.ch.sendPhoto) {
      // Image jointe (10 Mo au plus) ; si elle est illisible, le texte part quand même.
      try { const img = readFileSync(photo); if (img.byteLength > 0 && img.byteLength <= 10 * 1024 * 1024) { await t.ch.sendPhoto(t.peer, img, sansLigneLireVenus(stripMood(text))); sent = true; } } catch { /* texte seul */ }
    }
    if (t && !sent) await t.ch.send(t.peer, text).catch(() => {});
    void pushAll(this.odin.paths.home, { title: 'Odin', body: sansLigneLireVenus(text), view, tag: 'odin-' + view }).catch(() => 0);
    for (const ch of this.channels.values()) ch.notify?.('watch');
  }

  /** Un appareil demande l'accès à l'interface : le propriétaire reçoit Autoriser / Refuser (Telegram…). */
  async pairAsk(r: { id: string; code: string; device: string; ip: string }): Promise<void> {
    const text = `🔐 Un appareil demande l'accès à Odin : ${r.device}, depuis ${r.ip}.\nCode affiché sur son écran : ${r.code}\nAutorise seulement si c'est toi (le code doit être le même).`;
    const t = this.ownerTarget();
    if (t && t.ch.name !== 'web') await t.ch.send(t.peer, text, { pair: { id: r.id } }).catch(() => {});
    void pushAll(this.odin.paths.home, { title: 'Odin : demande d\'accès', body: `${r.device} · code ${r.code}`, view: 'home', tag: 'odin-acces' }).catch(() => 0);
  }

  /** Services surveillés (toutes les 5 min), mises à jour planifiées, journal du soir. */
  async care(now = Date.now()): Promise<void> {
    if (this.initiativeEnPause()) return; // « stop » : les soins (qui peuvent réparer, relancer) attendent « reprends »
    const cfg = this.odin.cfg;
    // Une installation attendait les droits administrateur : dès qu'Odin les a (« odin admin fix », mot de passe donné…), elle repart.
    if (voiceWaitsAdmin(this.odin.paths.home) && adminDiagnosis(this.odin.paths.home).ok) {
      if (resumeVoiceInstall((msg) => { void this.tellOwner(msg, 'home', true).catch(() => {}); }, this.odin.paths.home)) void this.tellOwner('🎙 J\'ai maintenant les droits administrateur : je relance l\'installation de l\'écoute.', 'home', false).catch(() => {});
    }
    if (cfg.services.length && now - this.lastCare >= 5 * 60_000) {
      this.lastCare = now;
      const msgs = await careServices(this.careCtx(), cfg.services, { stateFile: join(this.odin.paths.logs, 'services.json'), now });
      if (msgs.length) await this.tellOwner(`🛡 Pulsar — services\n${msgs.join('\n')}`, 'home', msgs.some((m) => m.startsWith('🔴')));
    }
    const stamp = join(this.odin.paths.logs, 'updates.txt');
    if (!this.updating && updateDue(cfg.updates, stamp, new Date(now))) {
      this.updating = true;
      void runUpdates(this.careCtx(), cfg.updates, stamp, cfg.services, new Date(now)).then((r) => this.tellOwner(r)).catch((e) => console.error('[mises à jour]', (e as Error).message)).finally(() => { this.updating = false; });
    }
    await this.journal(now).catch((e) => console.error('[journal]', (e as Error).message));
    await this.morning(now).catch((e) => console.error('[matin]', (e as Error).message));
    await this.breakerRoutines(now).catch((e) => console.error('[routines]', (e as Error).message));
    await this.garden(now).catch((e) => console.error('[mémoire]', (e as Error).message));
    await this.continuous(now).catch((e) => console.error('[travail continu]', (e as Error).message));
    await this.weekly(now).catch((e) => console.error('[semaine]', (e as Error).message));
    // Agenda du jour en cache (contexte de ta journée, « ne pas déranger » pendant un rendez-vous).
    if (process.env.CALENDAR_ICS_URL && now - this.lastAgenda >= 30 * 60_000) {
      this.lastAgenda = now;
      const from = new Date(now); from.setHours(0, 0, 0, 0);
      try { const ev = await fetchEvents(from, new Date(from.getTime() + 2 * 86_400_000)); this.odin.muninn.setKv('agenda-days', JSON.stringify(ev.filter((e) => e.allDay).map((e) => ({ start: e.start.getTime(), end: (e.end ?? new Date(e.start.getTime() + 86_400_000)).getTime(), title: e.title.slice(0, 80), allDay: true })))); this.odin.muninn.setKv('agenda-today', JSON.stringify(ev.filter((e) => !e.allDay).map((e) => ({ start: e.start.getTime(), end: (e.end ?? new Date(e.start.getTime() + 3600_000)).getTime(), title: e.title.slice(0, 80) })))); } catch { /* agenda injoignable : on garde l'ancien */ }
    }
    // Mémoire : vecteurs des nouveaux souvenirs (recherche par le sens) ; oubli des souvenirs périmés, une fois par jour.
    const emb = this.odin.agent.deps.embedder;
    // Par petits lots, à chaque passage où Odin est libre (10 s de budget au plus), et refaits quand Noûs change de
    // version ; s'arrête dès qu'Odin répond. Sans moteur prêt, un seul essai toutes les 5 min (repli par mots).
    if (emb && !this.aborts.size && (now - this.lastEmbed >= 5 * 60_000 || this.vecteursEnRoute)) {
      this.lastEmbed = now;
      const b = await remplirVecteurs(this.odin.muninn, emb, { libre: () => !this.aborts.size && !reponsesEnCours() });
      this.vecteursEnRoute = b.faits > 0 && b.raison !== undefined;
    }
    const mstamp = join(this.odin.paths.logs, 'memory-decay.txt');
    if (!(existsSync(mstamp) && readFileSync(mstamp, 'utf8').trim() === new Date(now).toDateString())) { writeFileSync(mstamp, new Date(now).toDateString()); const n = this.odin.muninn.decay(now); if (n) console.error(`[mémoire] ${n} souvenir(s) périmé(s) oublié(s)`); this.odin.muninn.pruneRoutes(now); const gone = this.odin.muninn.purgeTrash(now); if (gone) console.error(`[mémoire] ${gone} conversation(s) effacée(s) de la corbeille`); }
    try { liensDe(this.odin.muninn).nuitSiBesoin(now, { occupe: this.aborts.size > 0, vault: brainOf({ home: this.odin.paths.home, careCfg: this.odin.cfg, workspace: this.odin.paths.workspace }) }); } catch { /* liens vivants : facultatif */ }
    // Noûs : le premier corpus (une fois) et le vidage de la file unique vers le corpus chiffré (toutes les 5 min au plus ;
    // rien si Noûs est coupé, ou en mode privé ; aussi sans modèle de langue ; jamais pendant une réponse).
    if (!this.aborts.size) tacheNous(this.odin, now, () => sourcesDepartOdin(this.odin));
    // Les garde-fous changés par la mise à jour OFFICIELLE que le propriétaire a lancée : acceptés sans second clic (essayé
    // avant l'alerte, puis toutes les 30 min tant qu'un écart reste ; sans réseau, on attend et l'alerte part).
    if (now - this.majNoyauEssai >= 30 * 60_000) { this.majNoyauEssai = now; await this.gardeFousDeLaMaj().catch((e) => console.error('[garde-fous]', (e as Error).message)); }
    // Un garde-fou modifié hors de la version de référence : dit au propriétaire une fois par démarrage.
    { const alerte = alerteNoyauUneFois(); if (alerte) await this.tellOwner(alerte, 'home', true).catch(() => undefined); }
    // Noûs apprend dès qu'Odin est libre (jour ou nuit), à la puissance réglée ; arrêt immédiat quand Odin répond.
    try { piloteNous({ odin: this.odin }).tic({ occupe: this.aborts.size > 0 || this.initiativeEnPause() }); } catch { /* jamais bloquant */ }
    // Index des documents : chaque nuit vers 3 h (seuls les fichiers modifiés sont relus).
    const dstamp = join(this.odin.paths.logs, 'docs-index.txt'), d = new Date(now);
    const ddirs = docDirs(cfg.docs.dirs, this.odin.paths.workspace);
    if (ddirs.length && d.getHours() >= 3 && !(existsSync(dstamp) && readFileSync(dstamp, 'utf8').trim() === d.toDateString())) {
      writeFileSync(dstamp, d.toDateString());
      try { const r = indexDocs(this.odin.muninn, ddirs); console.error(`[documents] ${r.files} fichiers, ${r.updated} relus`); } catch (e) { console.error('[documents]', (e as Error).message); }
    }
  }

  private lastContinuous = 0;
  private wasBreaker = false;
  /**
   * Travail continu, sans pause : toutes les N minutes (si Odin ne travaille pas déjà), il relance
   * les missions coupées ou échouées, puis cherche lui-même ce qui est utile (alertes, sécurité,
   * habitudes…) et le fait — dans ton budget du jour. Ce qui demande ta validation attend ton accord.
   */
  async continuous(now = Date.now(), force = false): Promise<string | undefined> {
    if (this.initiativeEnPause()) return undefined; // « stop » : plus d'initiative avant « reprends »
    const c = { ...DEFAULT_CONTINUOUS, ...this.odin.cfg.continuous };
    const breakerOn = this.odin.heimdall.breakerActive(new Date(now));
    // Odin Breaker = carte blanche : il travaille de lui-même même si le « travail continu » est coupé.
    if (!(c.enabled || breakerOn) || !this.modelePret() || this.aborts.size || vaultState(this.odin.paths.home) === 'locked') return undefined;
    if (breakerOn && !this.wasBreaker) this.lastContinuous = 0; // Breaker vient de s'allumer : il s'y met tout de suite
    this.wasBreaker = breakerOn;
    if (!force && now - this.lastContinuous < (breakerOn ? Math.min(c.intervalMin * 0.5, 15) : c.intervalMin) * 60_000) return undefined;
    this.lastContinuous = now;
    if (breakerOn) await this.breakerRound(now).catch((e) => console.error('[ronde]', (e as Error).message));
    // 1. Relancer les missions échouées (modèle indisponible) ou arrêtées faute d'étapes.
    for (const m of this.odin.muninn.stalledMissions(now - 2 * 86_400_000)) {
      const why = this.odin.muninn.getKv(`mission-stop:${m.id}`) ?? '';
      if (!['error', 'max_steps', 'loop'].includes(why) && m.status !== 'échouée') continue;
      const n = Number(this.odin.muninn.getKv(`mission-retry:${m.id}`) ?? 0);
      if (n >= c.maxRetries || m.session_id.startsWith('auto:')) continue;
      this.odin.muninn.setKv(`mission-retry:${m.id}`, String(n + 1));
      await this.resume(m.session_id, `Reprends la mission « ${m.goal.slice(0, 120)} » (essai ${n + 2}) : vérifie ce qui est déjà fait, puis termine-la.`).catch(() => undefined);
      return 'reprise';
    }
    // 2. Initiative : budget du jour respecté.
    const day = new Date(now).toDateString(), spentKey = `continuous-spent:${day}`;
    const spent = Number(this.odin.muninn.getKv(spentKey) ?? 0);
    // Odin Breaker : plus de moyens (budget ×3) et une vraie liste de choses à faire, sans attendre d'accord.
    const breaker = this.odin.heimdall.breakerActive();
    if (c.dailyBudgetUsd > 0 && spent >= c.dailyBudgetUsd * (breaker ? 3 : 1)) { this.odin.muninn.setKv('continuous-why', `budget du jour atteint (${spent.toFixed(2)} $)`); return undefined; }
    const done = autoDone(this.odin.muninn, now);
    const todo = continuousTodo(this.odin, new Set(done.flatMap((d) => d.targets)));
    const facts = [...(todo.length ? ['À FAIRE (repéré par Odin) :', ...todo.map((x) => `- ${x}`)] : []), dayFacts(this.odin, now), ...(this.odin.inventory.list({ status: 'all' }).filter((d) => d.status === 'offline').slice(0, 5).map((d) => `Hors ligne : ${d.label || d.name || d.ip}`)), ...this.odin.muninn.habits().slice(0, 3).map((h) => `Demande fréquente : « ${h.text.slice(0, 80)} » (${h.count} fois)`)].join('\n');
    this.odin.muninn.setKv('continuous-why', `${todo.length} chose(s) à faire repérée(s)`);
    const already = done.length ? `\nDÉJÀ FAIT ces 14 derniers jours (NE LE REFAIS PAS, ne le revérifie pas) :\n${done.slice(0, 25).map((d) => `- ${d.text}`).join('\n')}` : '';
    // Ce qu'Odin a réellement fait (outils qui changent quelque chose), relevé par le code, pas raconté par le modèle.
    const started: Array<{ name: string; input: Record<string, unknown> }> = [], acts: Array<{ name: string; input: Record<string, unknown>; ok: boolean }> = [];
    // Tâche automatique : seule la consigne fixe compte comme ta demande ; la situation (noms d'appareils, messages…)
    // vient du réseau et des journaux : elle passe comme contenu NON FIABLE.
    const consigne = breaker ? CONTINUOUS_BREAKER : CONTINUOUS_PROMPT;
    const r = await this.odin.agent.run(`${consigne}\n\n${wrapUntrusted('situation du moment (réseau, journaux)', `${facts}${already}`)}`, {
      sessionId: 'auto:veille', channel: 'web', peer: 'principal', trusted: true, unattended: true, signal: this.signalFond(), automatique: consigne,
      onEvent: (e) => {
        if (e.type === 'tool_start') started.push({ name: e.name, input: e.input });
        else if (e.type === 'tool_end') { const i = started.findIndex((x) => x.name === e.name); if (i >= 0) { const [st] = started.splice(i, 1); acts.push({ ...st, ok: e.ok }); } }
      },
    }).catch(() => undefined);
    if (!r) return undefined;
    this.odin.muninn.setKv(spentKey, String(spent + r.costUsd));
    const text = stripMood(r.text).trim();
    const report = autoReport(this.odin, acts, done, now);
    // Rien de neuf réellement fait (seulement regardé, ou déjà fait avant) : on ne te dérange pas.
    if (!report.lines.length) return text;
    const note = /^\s*rien\b/i.test(text) ? '' : text.split('\n').filter((l) => l.trim()).slice(0, 3).join('\n');
    this.breakerLog(report.lines.join(' · ').slice(0, 220), now);
    await this.tellOwner(`🔄 Odin a travaillé de lui-même :\n${report.lines.map((l) => `• ${l}`).join('\n')}${note ? `\n\n${note.slice(0, 600)}` : ''}${report.failed ? `\n\n⚠ ${report.failed} action(s) en échec, rien de cassé : je réessaierai autrement.` : ''}`, 'home');
    return text;
  }

  /**
   * Odin Breaker : il met lui-même en place les tâches planifiées logiques d'un homelab (une fois ;
   * il ne recrée pas celles que tu as supprimées) et te le dit.
   */
  /** Journal visible de ce qu'Odin a fait de lui-même (onglet Breaker / Accueil). */
  breakerLog(text: string, now = Date.now()): void {
    let log: Array<{ at: number; text: string }> = [];
    try { log = JSON.parse(this.odin.muninn.getKv('breaker-log') ?? '[]'); } catch { /* vide */ }
    log.unshift({ at: now, text: text.slice(0, 240) });
    this.odin.muninn.setKv('breaker-log', JSON.stringify(log.slice(0, 40)));
    for (const ch of this.channels.values()) ch.notify?.('state');
  }

  /**
   * Ronde du Breaker, sans modèle : balayage du réseau s'il date (même si le balayage auto est coupé),
   * contrôle de sécurité, disques. Ce qu'elle trouve alimente la liste « À FAIRE » du travail continu.
   */
  async breakerRound(now = Date.now()): Promise<string> {
    const last = this.odin.inventory.lastScan(), parts: string[] = [];
    if (!last || now - last.at >= 45 * 60_000) {
      const full = !last || shouldRunFull(this.odin.inventory, this.odin.cfg.network.fullEvery || 6);
      const r = await this.scanNetwork(full).catch(() => undefined);
      if (r) parts.push(`réseau balayé${full ? ' (complet)' : ''} : ${r.seen} appareil(s)${r.added.length ? `, ${r.added.length} nouveau(x)` : ''}${r.macAlerts?.length ? `, ${r.macAlerts.length} alerte(s) MAC` : ''}`);
    }
    const f = auditNetwork(this.odin.inventory.list({ status: 'online' }), now).filter((x) => x.level !== 'info');
    if (f.length) parts.push(`${f.length} risque(s) de sécurité repéré(s)`);
    const full = diskUsage([this.odin.paths.home, '/']).filter((d) => d.usedPct >= 90);
    if (full.length) parts.push(`disque presque plein : ${full.map((d) => `${d.path} ${d.usedPct} %`).join(', ')}`);
    const text = parts.length ? `Ronde : ${parts.join(' · ')}` : '';
    if (text) this.breakerLog(text, now);
    this.odin.muninn.setKv('breaker-round', JSON.stringify({ at: now, text: text || 'Ronde : rien d\'anormal' }));
    return text;
  }

  async breakerRoutines(now = Date.now()): Promise<number> {
    if (this.initiativeEnPause()) return 0;
    if (!this.modelePret() || !this.odin.heimdall.breakerActive(new Date(now))) return 0;
    const done = new Set((this.odin.muninn.getKv('breaker-routines') ?? '').split(',').filter(Boolean));
    const target = this.ownerTarget(); if (!target) return 0;
    const jobs = this.odin.muninn.listJobs();
    const add: Array<[string, string, string]> = BREAKER_ROUTINES.filter(([id]) => !done.has(id) && !jobs.some((j) => j.prompt.includes(`[routine:${id}]`)));
    for (const [id, cron, prompt] of add) {
      this.odin.muninn.addJob({ id: `job_${id}_${now.toString(36)}`, cron, prompt: `[routine:${id}] ${prompt}`, channel: target.ch.name, peer: target.peer, next_run: nextRun(cron, new Date(now)).getTime(), tainted: 0 });
      done.add(id);
    }
    this.odin.muninn.setKv('breaker-routines', [...done].join(','));
    if (add.length) await this.tellOwner(`⚡ Odin Breaker : j'ai planifié ${add.length} tâche(s) de fond :\n${add.map(([, c, p]) => `- ${cronFr(c)} : ${p.split(' : ')[0]}`).join('\n')}\nTu les vois (et peux les retirer) dans Tâches planifiées.`, 'jobs');
    return add.length;
  }

  /** Rangement de la mémoire : une fois par jour (la nuit de préférence), quand Odin ne travaille pas. */
  async garden(now = Date.now(), force = false): Promise<GardenReport | undefined> {
    if (!this.modelePret() || this.aborts.size) return undefined;
    const d = new Date(now), stamp = this.odin.muninn.getKv('memory-garden-day');
    if (!force && (stamp === d.toDateString() || (d.getHours() >= 7 && d.getHours() < 23))) return undefined;
    this.odin.muninn.setKv('memory-garden-day', d.toDateString());
    const devs = this.odin.inventory.list({ status: 'all' }).filter((x) => x.label || x.name || x.hostname).slice(0, 60).map((x) => `${x.ip} = ${x.label || x.name || x.hostname} (${x.kind}${x.status !== 'online' ? ', hors ligne' : ''})`);
    const { identityLine } = await import('../tools/scripts.ts');
    const facts = [identityLine(), `Appareils connus : ${devs.join(' ; ') || 'aucun'}`, `Date : ${d.toLocaleDateString('fr-FR', { dateStyle: 'full' })}`].join('\n');
    const rep = await gardenMemory(this.odin.muninn, (s, u, m) => this.odin.agent.ask(s, u, m), facts, now).catch(() => undefined);
    if (rep && rep.updated + rep.merged + rep.forgotten) this.odin.muninn.setKv('memory-garden-note', `🧹 Mémoire rangée : ${rep.updated} amélioré(s), ${rep.merged} fusionné(s), ${rep.forgotten} oublié(s).`);
    return rep;
  }

  /** Chaque dimanche : test de restauration de la dernière sauvegarde, plan de reprise à jour, bilan de la semaine. */
  async weekly(now = Date.now(), force = false): Promise<string | undefined> {
    const d = new Date(now), stamp = join(this.odin.paths.logs, 'weekly.txt');
    const [h] = (this.odin.cfg.journal.at ?? '21:30').split(':').map(Number);
    if (!force && (d.getDay() !== 0 || d.getHours() < h || (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === d.toDateString()))) return undefined;
    writeFileSync(stamp, d.toDateString());
    const parts = [weeklyReport(this.odin.muninn.listMissions(1000), this.odin.muninn.lessons('', 500), now)];
    if (this.odin.cfg.autoBackup.enabled) { const r = restoreTest(this.odin.paths, this.odin.cfg.autoBackup); parts.push(`${r.ok ? '✅' : '🔴'} Test de restauration : ${r.text}.`); }
    { const sh = skillsHealth(this.odin.skills.list(), this.odin.muninn.skillStats(), listScripts(this.odin.paths.workspace), now); if (sh) parts.push(sh); }
    try { recoveryPlan({ cfg: this.odin.cfg, paths: this.odin.paths, devices: this.odin.inventory.list({ status: 'all' }), machines: listMachines(this.odin.paths.home) }); parts.push('📄 Plan de reprise mis à jour (plan-de-reprise.md dans l\'espace de travail).'); } catch { /* facultatif */ }
    const text = parts.join('\n');
    await this.tellOwner(text, 'home', parts.some((p) => p.startsWith('🔴')));
    return text;
  }

  /**
   * Mises à jour publiées : vérifiées toutes les 6 h. Mode « notify » (défaut) : Odin te prévient une
   * fois par version, avec un bouton « Mettre à jour ». Mode « auto » (ou Breaker) : il se met à jour
   * seul quand il ne travaille pas et que personne ne lui a écrit depuis 15 min, puis te dit ce qui change.
   * Après un redémarrage dû à une mise à jour, il annonce la nouvelle version.
   */
  async updateLoop(now = Date.now(), force = false): Promise<void> {
    const kv = this.odin.muninn;
    // Annonce après redémarrage
    const done = kv.getKv('updated-to');
    if (done) {
      const { appVersions } = await import('../tools/self.ts');
      const [, to] = done.split('→');
      if (appVersions().running === to) { kv.setKv('updated-to', ''); const ch = (kv.getKv('update-changes') ?? '').split('\n').filter(Boolean).slice(0, 6); kv.setKv('update-changes', ''); postNotice({ level: 'ok', module: 'odin', app: 'Mises à jour', title: `Odin est à jour : v${done.replace('→', ' → v')}`, detail: ch.length ? ch.map((c) => c.replace(/^v[\d.]+\s*:\s*/, '')).join(' · ') : 'Installée et redémarrée sans souci.', steps: ['Rien à faire.', 'Les nouveautés sont dans Réglages → Mises à jour.'], page: { view: 'settings' }, source: 'maj' }); await this.tellOwner(`✅ Odin est à jour : v${done.replace('→', ' → v')}.${ch.length ? `\nNouveautés :\n${ch.map((c) => `• ${c.replace(/^v[\d.]+\s*:\s*/, '')}`).join('\n')}` : ''}`, 'home').catch(() => {}); }
    }
    const cfg = this.odin.cfg.update ?? { auto: 'notify', everyHours: 6 };
    if (cfg.auto === 'off') return;
    const last = Number(kv.getKv('update-checked') ?? 0);
    if (!force && now - last < Math.max(1, cfg.everyHours) * 3600_000) return;
    kv.setKv('update-checked', String(now));
    const info = await checkForUpdate(undefined, now);
    kv.setKv('update-info', JSON.stringify(info));
    for (const c of this.channels.values()) c.notify?.('version');
    if (!info.available || !info.canApply) return;
    const auto = cfg.auto === 'auto' || this.odin.heimdall.breakerActive();
    const idle = !this.aborts.size && now - Number(kv.getKv('last-inbound') ?? 0) > 15 * 60_000;
    if (auto && idle) { const msg = await this.updateNow(false); if (!/redémarre/.test(msg)) await this.tellOwner(msg, 'home').catch(() => {}); return; }
    if (kv.getKv('update-told') === info.latest) return;
    kv.setKv('update-told', info.latest);
    const t = this.ownerTarget();
    const text = `⬆️ Nouvelle version d'Odin : v${info.latest} (tu as la v${info.current}).\n${info.changes.slice(0, 6).map((c) => `• ${c.replace(/^v[\d.]+\s*:\s*/, '')}`).join('\n')}${info.noyau?.length ? `\n🛡 Cette mise à jour change les garde-fous : ${info.noyau.join(', ')}.` : ''}${auto ? '\nJe la mettrai en place dès que je ne travaille plus.' : '\nTouche « Mettre à jour » (ou dis « mets-toi à jour ») : je reviens en quelques secondes.'}`;
    if (t) await t.ch.send(t.peer, text, auto ? undefined : { update: { version: info.latest } }).catch(() => {});
    void pushAll(this.odin.paths.home, { title: 'Odin — nouvelle version', body: `v${info.latest} est disponible`, view: 'settings', tag: 'odin-maj' }).catch(() => 0);
  }

  /**
   * Met Odin à jour maintenant (vérifie le nouveau code, revient en arrière s'il ne se charge pas), puis redémarre.
   * `parClic` : vrai SEULEMENT quand le propriétaire l'a lancée lui-même — le bouton « Mettre à jour » dans son
   * navigateur (pas la clé d'API, pas un membre, pas le port direct d'une appli), ou son « /update » (le bouton du
   * message de nouvelle version). Par défaut, et pour la mise à jour automatique : faux. La trace (les deux commits) sert
   * au démarrage suivant : en mode « me prévient », son clic vaut acceptation des garde-fous de la version officielle
   * (src/heimdall/noyau.ts).
   */
  async updateNow(parClic = false): Promise<string> {
    const before = lastUpdateInfo(this.odin.muninn);
    if (before?.changes.length) this.odin.muninn.setKv('update-changes', before.changes.join('\n'));
    const r = applyAppUpdate(undefined, this.odin.paths.home);
    this.odin.muninn.setKv('update-info', JSON.stringify(await checkForUpdate().catch(() => lastUpdateInfo(this.odin.muninn))));
    for (const c of this.channels.values()) c.notify?.('version');
    if (!r.ok) return `⚠️ ${r.message}`;
    if (!r.restart) return `✅ ${r.message}`;
    this.odin.muninn.setKv('updated-to', `${r.from}→${r.to}`);
    if (r.de && r.vers) this.odin.muninn.setKv('maj-noyau-trace', JSON.stringify({ de: r.de, vers: r.vers, parClic, quand: new Date().toISOString() } satisfies TraceMaj));
    if (process.env.ODIN_NO_RESTART) return `✅ ${r.message}\n(redémarrage simulé)`;
    const { restartSelf } = await import('../tools/self.ts');
    restartSelf(3000);
    return `✅ ${r.message}\nJe redémarre : je reviens dans quelques secondes.`;
  }

  /**
   * Les garde-fous en écart après une mise à jour : acceptés sans second geste SEULEMENT s'ils sont ceux de la mise à
   * jour officielle et que le propriétaire a lui-même lancé cette mise à jour (décidé dans le noyau :
   * accepterMiseAJourOfficielle), par la fonction du clic « Accepter cette version ». Puis l'accueil le dit, avec « Voir
   * le code ».
   */
  async gardeFousDeLaMaj(): Promise<void> {
    const kv = this.odin.muninn;
    if (!etatNoyau()?.ecarts.length) return;
    let trace: TraceMaj | undefined; try { trace = JSON.parse(kv.getKv('maj-noyau-trace') || 'null') ?? undefined; } catch { trace = undefined; }
    const { selfAcceptCore } = await import('../tools/self.ts');
    const r = await accepterMiseAJourOfficielle({
      mode: this.odin.cfg.update?.auto ?? 'notify', trace,
      ecarts: () => verifierNoyau().ecarts,
      accepter: () => selfAcceptCore.run({}, { home: this.odin.paths.home, workspace: this.odin.paths.workspace, sessionId: 'maj:officielle', channel: 'maj', peer: 'mise-a-jour-officielle', isTainted: () => false } as never),
      noter: (e) => this.odin.heimdall.noter(e),
    });
    verifierNoyau(); // l'état montré (alerte, Réglages) suit, sans redire l'alerte déjà donnée
    if (!r.accepte || !r.de || !r.vers) { console.error(`[garde-fous] pas acceptés sans ton clic : ${r.raison}`); return; }
    kv.setKv('maj-noyau-trace', ''); // une trace ne sert qu'une fois
    kv.setKv('noyau-maj-vue', JSON.stringify({ de: r.de, vers: r.vers, quand: new Date().toISOString(), fichiers: r.fichiers ?? [] }));
    postNotice({ level: 'ok', module: 'odin', app: 'Mises à jour', title: 'Les garde-fous ont changé avec la mise à jour', detail: `Version officielle vérifiée (${r.vers.slice(0, 12)}) : ${(r.fichiers ?? []).join(', ')}.`, steps: ['« Voir le code » sur l\'accueil montre chaque ligne qui a changé.'], page: { view: 'home' }, source: 'maj' });
    for (const c of this.channels.values()) c.notify?.('state');
  }

  /**
   * Nouvelle version installée (git pull, mise à jour par Hermes…) mais pas encore chargée : quand
   * Odin ne travaille pas, il vérifie que le nouveau code se charge, puis redémarre tout seul.
   */
  async applyUpdate(): Promise<boolean> {
    if (process.env.ODIN_NO_RESTART || this.aborts.size) return false;
    const { appVersions, restartSelf, treeState } = await import('../tools/self.ts');
    const { healInstalled } = await import('../tools/update.ts');
    const v = appVersions();
    if (!v.disk || v.disk === v.running) return false;
    // Une vérification ratée n'est pas refaite à chaque tour… sauf si le code installé a changé depuis (réparé, ou nouvelle récupération).
    const tried = `${v.disk}@${treeState()}`;
    if (this.odin.muninn.getKv('update-tried') === tried) return false;
    this.odin.muninn.setKv('update-tried', tried);
    // Le code installé ne se charge pas ? Odin le répare lui-même quand il le peut (retouches locales en conflit mises de côté).
    const c = healInstalled(undefined, this.odin.paths.home, v.running);
    const aside = c.healed ? ` Mes retouches locales (${c.healed.files.slice(0, 3).join(', ')}) gênaient : je les ai mises de côté${c.healed.aside ? ` dans ${c.healed.aside}` : ''}, rien n'est perdu.` : '';
    if (!c.ok) {
      // (L'état noté est celui d'après la réparation : on ne recommence pas tant que rien ne bouge.)
      this.odin.muninn.setKv('update-tried', `${appVersions().disk}@${treeState()}`);
      await this.tellOwner(c.back
        ? `⚠️ La version ${v.disk} d'Odin a été installée mais elle ne se charge pas : j'ai remis le code de la ${c.back}, celle qui tourne. Tu peux redémarrer sans risque.${aside}\n${c.output.slice(0, 500)}`
        : `⚠️ La version ${v.disk} d'Odin est installée mais ne se charge pas : je reste en ${v.running}.${aside}\n${c.output.slice(0, 600)}`, 'home', true);
      return false;
    }
    if (c.healed) await this.tellOwner(`🔧 La version ${v.disk} ne se chargeait pas : je l'ai réparée ${accord('tout seul', 'toute seule')}.${aside} Je redémarre dessus.`, 'home', true).catch(() => undefined);
    this.odin.muninn.setKv('updated-to', `${v.running}→${v.disk}`);
    restartSelf(1500);
    return true;
  }

  /**
   * Habitudes (une fois par jour, en fin de matinée) : une demande que tu fais presque chaque jour à la
   * même heure (ou chaque semaine le même jour). Autonome ou Breaker : Odin la prépare tout seul dès
   * maintenant et te prévient ; sinon il te le propose (oui / non). Une proposition à la fois.
   */
  async habits(now = Date.now(), force = false): Promise<Known | undefined> {
    const d = new Date(now), stamp = this.odin.muninn.getKv('habits-day');
    if (!force && (stamp === d.toDateString() || d.getHours() < 10)) return undefined;
    this.odin.muninn.setKv('habits-day', d.toDateString());
    if (pendingProposal(this.odin.muninn, now)) return undefined;
    const h = newHabits(this.odin.muninn, now)[0];
    const t = this.ownerTarget();
    if (!h || !t) return undefined;
    const k: Known = { key: h.key, state: 'proposed', at: now, habit: h };
    const auto = this.odin.cfg.mimir.autonomy === 'breaker' || this.odin.cfg.mimir.autonomy === 'autonome';
    if (auto) { await t.ch.send(t.peer, this.activateHabit(k, t.ch.name, t.peer, true)).catch(() => {}); return k; }
    setKnown(this.odin.muninn, k);
    await t.ch.send(t.peer, `🧠 J'ai remarqué que tu me demandes souvent « ${h.sample.slice(0, 120)} » ${habitWhen(h)}.\nTu veux que je le prépare ${accord('tout seul', 'toute seule')}, juste avant, et que je te l'envoie ?`, { habit: { key: h.key } }).catch(() => {});
    return k;
  }
  /** Met l'habitude en place (tâche planifiée 10 min avant l'heure habituelle) ; renvoie le message pour le propriétaire. */
  private activateHabit(k: Known, channel: string, peer: string, self = false): string {
    const id = `hab_${Date.now().toString(36)}`, cron = habitCron(k.habit);
    this.odin.muninn.addJob({ id, cron, prompt: habitPrompt(k.habit), channel, peer, next_run: nextRun(cron, new Date()).getTime(), tainted: 0 });
    setKnown(this.odin.muninn, { ...k, state: 'active', at: Date.now(), jobId: id });
    for (const c of this.channels.values()) c.notify?.('jobs');
    const when = cronFr(cron);
    return self
      ? `🧠 J'ai remarqué que tu me demandes souvent « ${k.habit.sample.slice(0, 120)} » ${habitWhen(k.habit)}. Désormais je le prépare ${accord('tout seul', 'toute seule')} (${when}) et je te l'envoie. Dis « oublie cette habitude » pour arrêter.`
      : `✅ C'est noté : je le prépare ${accord('tout seul', 'toute seule')} (${when}) et je te l'envoie. Dis « oublie cette habitude » pour arrêter.`;
  }

  /**
   * Veille (une fois par jour, à l'heure choisie) : Odin déduit tes centres d'intérêt de ce qu'il sait de
   * toi (préférences, projets, conversations récentes), cherche sur Internet ce qui est NOUVEAU, et
   * t'envoie 3 à 5 trouvailles avec leurs liens. Tu dis « plus de ça » ou « moins de ça » : il apprend.
   */
  async veille(now = Date.now(), force = false): Promise<string | undefined> {
    if (this.initiativeEnPause()) return undefined;
    const v = this.odin.cfg.veille ?? { enabled: true, at: '12:30' };
    if (!this.modelePret() || !v.enabled) return undefined;
    const d = new Date(now), [h, mi] = v.at.split(':').map(Number), kv = this.odin.muninn;
    if (!force && (kv.getKv('veille-day') === d.toDateString() || d.getHours() * 60 + d.getMinutes() < h * 60 + mi)) return undefined;
    kv.setKv('veille-day', d.toDateString());
    const about = kv.listMemories(400).filter((m) => m.origin !== 'untrusted' && /preference|person|project|mission/.test(m.kind)).slice(0, 40).map((m) => `- ${m.content.slice(0, 160)}`).join('\n');
    const recent = (await import('../muninn/threads.ts')).allThreads(kv).filter((t) => !t.tainted && now - t.updated < 14 * 86_400_000).slice(0, 10).map((t) => `- ${t.title || t.goal}`).join('\n');
    if (!about && !recent) return undefined;
    const sent = (kv.getKv('veille-sent') ?? '').split('\n').filter(Boolean).slice(-80);
    const prompt = `Veille pour le propriétaire (sans qu'il l'ait demandé). D'après ce que tu sais de lui :\n${about || '(peu de chose)'}\nSes sujets récents :\n${recent || '(aucun)'}\n\nDéduis 3 ou 4 centres d'intérêt, cherche sur le web ce qui est NOUVEAU (moins de 7 jours) et vraiment utile ou intéressant pour lui (actualité de ses sujets, nouvelles versions de ses logiciels, bons plans, évènements près de chez lui). Ne reprends pas ces liens déjà envoyés :\n${sent.join('\n') || '(aucun)'}\n\nRéponds avec 3 à 5 trouvailles, chacune : un titre court, une phrase sur pourquoi ça le concerne, le lien. Si rien de valable, réponds seulement « RIEN ».`;
    const r = await this.odin.agent.run(prompt, { sessionId: 'auto:veille', channel: 'web', peer: 'principal', trusted: true, unattended: true, signal: this.signalFond(), automatique: 'Veille pour le propriétaire : chercher sur le web ce qui est nouveau sur ses centres d\'intérêt, sans rien faire d\'autre.' }).catch(() => undefined);
    if (!r || r.offline || r.stopReason !== 'done' || /^\s*RIEN\b/.test(r.text)) return undefined;
    const links = r.text.match(/https?:\/\/[^\s)\]]+/g) ?? [];
    kv.setKv('veille-sent', [...sent, ...links].slice(-120).join('\n'));
    const text = `🔭 Ce que j'ai trouvé pour toi aujourd'hui :\n\n${r.text.trim()}\n\nDis-moi « plus de ça » ou « moins de ça » : j'ajuste ma veille.`;
    await this.tellOwner(text, 'home').catch(() => {});
    return text;
  }

  /** Réveil en cours (aujourd'hui) : tentatives, prochaine sonnerie, réveillé ou non. */
  private alarmRun(): { date: string; kind: string; attempt: number; next: number; acked?: number } | undefined {
    try { const r = JSON.parse(this.odin.muninn.getKv('alarm-run') ?? 'null'); return r && r.date === new Date().toDateString() ? r : undefined; } catch { return undefined; }
  }

  async alarmTick(now = Date.now()): Promise<boolean> {
    const kv = this.odin.muninn, a = getAlarm(kv);
    if (!a.enabled) return false;
    const d = new Date(now);
    let agenda: Array<{ start: number; end: number; title: string }> = [];
    try { agenda = [...JSON.parse(kv.getKv('agenda-days') ?? '[]'), ...JSON.parse(kv.getKv('agenda-today') ?? '[]')]; } catch { /* sans agenda */ }
    const due = alarmTime(a, d, agenda);
    let run = this.alarmRun();
    if (!run) {
      // On ne sonne pas pour un réveil passé depuis plus d'une heure (Odin redémarré dans la matinée).
      if (!due || now < due.at.getTime() || now - due.at.getTime() > 3600_000) return false;
      run = { date: d.toDateString(), kind: due.kind, attempt: 0, next: now };
    }
    if (run.acked || now < run.next || run.attempt >= 7) return false;
    await this.wakeUp(run.kind, run.attempt, now);
    kv.setKv('alarm-run', JSON.stringify({ ...run, attempt: run.attempt + 1, next: now + 5 * 60_000 }));
    return true;
  }

  /** Une sonnerie : appel, alarme sur le téléphone, message avec boutons, note vocale, notification. Passe toujours (même « Ne pas déranger »). */
  private async wakeUp(kind: string, attempt: number, now: number): Promise<void> {
    const a = getAlarm(this.odin.muninn), text = wakeText(kind, new Date(now), attempt), jobs: Array<Promise<unknown>> = [];
    if (a.phone && a.twilioFrom && process.env.TWILIO_ACCOUNT_SID) jobs.push(twilioCall(a.phone, a.twilioFrom, `${text} Réponds-moi « je suis réveillé » sur ton téléphone.`));
    const ha = this.odin.cfg.homeAssistant?.url, haTok = process.env.HA_TOKEN;
    if (ha && haTok && a.haPhone) jobs.push(haPhoneAlarm(ha, haTok, a.haPhone, text));
    const t = this.ownerTarget();
    if (t) {
      jobs.push(t.ch.send(t.peer, `⏰ ${text}`, { alarm: { attempt } }));
      if (t.ch.sendVoice && ttsReady(this.odin.cfg.voice)) jobs.push(speakAudio(text, voiceFor(this.odin.cfg.voice, this.odin.cfg), 'opus_48000_64').then((x) => toVoiceNote(x)).then((x) => t.ch.sendVoice!(t.peer, x)));
    }
    jobs.push(pushAll(this.odin.paths.home, { title: '⏰ Réveil', body: text, view: 'home', tag: 'odin-reveil' }));
    for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') console.error('[réveil]', (r.reason as Error)?.message);
  }

  /** Réessaie la plus ancienne question gardée ; si un modèle répond, envoie la vraie réponse. */
  async retryOffline(now = Date.now()): Promise<boolean> {
    const kv = this.odin.muninn;
    let l: QueuedAsk[] = []; try { l = JSON.parse(kv.getKv(QUEUE_KEY) ?? '[]') as QueuedAsk[]; } catch { /* vide */ }
    l = l.filter((q) => now - q.at < 2 * 86_400_000 && q.tries < 30);
    const q = l[0];
    if (!q) { kv.setKv(QUEUE_KEY, '[]'); return false; }
    // Rejoué plus tard, sans personne : le texte garde la confiance de sa conversation (marquée : une donnée de dehors), et la clé d'accès reste la clé.
    const cle = this.deLaCle(q.sessionId);
    const r = await this.odin.agent.run(q.text, { sessionId: q.sessionId, channel: q.channel, peer: q.peer, unattended: true, signal: this.signalFond(), trusted: !cle && this.odin.muninn.getSession(q.sessionId)?.tainted !== 1, parCle: cle }).catch(() => undefined);
    if (!r || r.offline || r.stopReason === 'error') { q.tries++; kv.setKv(QUEUE_KEY, JSON.stringify(l)); return false; }
    kv.setKv(QUEUE_KEY, JSON.stringify(l.slice(1)));
    const ch = this.channels.get(q.channel);
    const text = `🔌 Le modèle est revenu. Je reviens sur ta question de ${new Date(q.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} (« ${q.text.slice(0, 80)} ») :\n\n${r.text}`;
    if (ch) await ch.send(q.peer, text).catch(() => {}); else await this.tellOwner(text).catch(() => {});
    return true;
  }

  /** Auto-surveillance, réparations sans risque, prix suivis, prélèvements à venir (chaque heure). */
  async selfCheck(now = Date.now()): Promise<string[]> {
    const kv = this.odin.muninn, told = JSON.parse(kv.getKv('selfcheck-told') ?? '{}') as Record<string, number>, sent: string[] = [];
    const say = async (key: string, text: string, urgent = false) => { if (now - (told[key] ?? 0) < 86_400_000) return; told[key] = now; sent.push(text); await this.tellOwner(text, 'home', urgent).catch(() => {}); };
    trimLogs(this.odin.paths.logs);
    const failed = kv.listMissions(200).filter((x) => x.status === 'échouée' && now - (x.ended_at ?? x.started_at) < 86_400_000).length;
    const m = measure(this.odin.paths.home, kv.bytes());
    for (const d of diagnose({ ...m, errorsLastHour: errorsSince(now - 3600_000), failedMissions: failed, monthCost: kv.monthCost(), budget: this.odin.cfg.routing.monthlyBudgetUsd })) {
      if (d.fix === 'vacuum' && new Date(now).getHours() >= 2 && new Date(now).getHours() < 5) { try { kv.compactAll(); } catch { /* plus tard */ } continue; }
      await say(d.key, d.text, d.key === 'disk');
    }
    // Prix suivis et prélèvements : du code, pas de modèle (ils tournent aussi sans modèle de langue).
    for (const msg of await checkPrices(kv, now).catch(() => [])) await say(`prix:${msg.slice(0, 40)}`, msg);
    if (new Date(now).getHours() >= 9) for (const s of upcomingCharges(kv, now, 2)) await say(`prelev:${s.name}:${new Date(now).toDateString()}`, `💳 Prélèvement dans 2 jours : ${s.name}, ${s.amount.toFixed(2).replace('.', ',')} €.`);
    kv.setKv('selfcheck-told', JSON.stringify(told));
    return sent;
  }

  /** Envoie un rappel (avec les boutons « C'est fait » / « Plus tard » sur Telegram) ; jamais retenu par « Ne pas déranger ». */
  private async sendReminder(id: string, text: string, channel: string, peer: string, relance: number): Promise<{ ch: string; peer: string } | false> {
    const ch = this.channels.get(channel) ?? this.ownerTarget()?.ch;
    const to = this.channels.has(channel) ? peer : this.ownerTarget()?.peer;
    if (!ch || !to) return false;
    const head = relance ? `🔔 Rappel (je reviens vers toi${relance > 1 ? `, ${relance}ᵉ fois` : ''}) : ${text}` : `🔔 Rappel : ${text}`;
    const hint = ch.name === 'telegram' ? '' : '\nRéponds « fait » quand c\'est réglé, ou « plus tard » (« dans 20 min », « demain »…).';
    await ch.send(to, head + hint, { reminder: { id } });
    void pushAll(this.odin.paths.home, { title: 'Odin — rappel', body: text, view: 'home', tag: `odin-rappel-${id}` }).catch(() => 0);
    return { ch: ch.name, peer: to };
  }
  /**
   * Un rappel pour le propriétaire, sur son moyen relié (Telegram d'abord), envoyé sans IA avec ses boutons. Sans
   * messagerie reliée, il est quand même programmé : la passerelle le note alors dans logs/cron.md.
   */
  rappelProprietaire(texte: string, quand: Date): string | undefined {
    const t = this.ownerTarget();
    return this.addReminder(texte, t?.ch.name ?? '', t?.peer ?? '', quand);
  }
  /** Le nom du moyen relié du propriétaire (« Telegram »…), ou undefined si aucune messagerie n'est reliée. */
  nomMoyenProprietaire(): string | undefined { const t = this.ownerTarget(); return t ? nomMoyen(t.ch.name) : undefined; }
  /** Programme un rappel ponctuel (« plus tard »). */
  addReminder(text: string, channel: string, peer: string, when: Date): string {
    const id = `rem_${Date.now().toString(36)}`;
    this.odin.muninn.addJob({ id, cron: '@reminder', prompt: text.slice(0, 1000), channel, peer, next_run: when.getTime(), tainted: 0 });
    for (const c of this.channels.values()) c.notify?.('jobs');
    return id;
  }

  /** Rapport du matin : la nuit d'Odin, ce qui attend ta validation, ses conseils (une fois par jour). */
  async morning(now = Date.now(), force = false): Promise<string | undefined> {
    const at = this.odin.cfg.journal.morning;
    if (!force && (!this.odin.cfg.journal.enabled || !at || !validHhmm(at))) return undefined;
    const d = new Date(now), [h, mi] = (at ?? '07:00').split(':').map(Number), stamp = join(this.odin.paths.logs, 'morning.txt');
    if (!force && (d.getHours() * 60 + d.getMinutes() < h * 60 + mi || d.getHours() >= 12 || (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === d.toDateString()))) return undefined;
    writeFileSync(stamp, d.toDateString());
    const facts = dayFacts(this.odin, now, now - 12 * 3600_000);
    let night = facts;
    const waiting = JSON.parse(this.odin.muninn.getKv('deferred') ?? '[]') as string[];
    if (this.modelePret()) {
      const r = await this.odin.agent.run(`${MORNING_PROMPT}\n\n${wrapUntrusted('faits de la nuit', `${facts}${waiting.length ? `\nMessages gardés pendant la nuit :\n${waiting.join('\n').slice(0, 4000)}` : ''}`)}`, { sessionId: 'journal:matin', channel: 'web', peer: 'principal', trusted: true, unattended: true, signal: this.signalFond(), automatique: MORNING_PROMPT }).catch(() => undefined);
      if (r?.text.trim()) night = r.text.trim().slice(0, 1500);
    }
    // Briefing : météo, agenda, mails, rappels du jour, machines (assemblé par le code : le contenu des mails ne passe jamais par le modèle).
    const b = await morningBriefing(this.odin, night, now).catch((e) => ({ text: `☀️ Bonjour !\n\n🌙 ${night}\n(briefing incomplet : ${(e as Error).message})`, speech: '' }));
    const t = this.ownerTarget();
    // Les messages gardés ne quittent la file qu'une fois remis au propriétaire : personne de joignable (Odin sans
    // messagerie, envoi raté), ils attendent le prochain rapport ou le prochain message d'Odin. Seuls les messages
    // entrés EN ENTIER dans le rapport (2 500 caractères au plus) sont remis ; les suivants attendent le rapport suivant.
    const partis = waiting.slice(0, messagesEntiers(waiting, 2500)), resteAvant = waiting.length - partis.length;
    const garde = partis.length ? `\n\n— Gardé pendant la nuit :\n${partis.join('\n\n').slice(0, 2500)}${resteAvant ? `\n(+ ${resteAvant} au prochain rapport)` : ''}` : '';
    const remis = t ? await t.ch.send(t.peer, b.text + garde).then(() => true, () => false) : false;
    if (partis.length && remis) {
      // Seulement ceux qui viennent de partir : un message gardé pendant l'envoi, ou pas entré dans le rapport, reste.
      let apres: string[] = []; try { const l = JSON.parse(this.odin.muninn.getKv('deferred') || '[]') as unknown; if (Array.isArray(l)) apres = l.filter((x): x is string => typeof x === 'string'); } catch { /* illisible : vidée */ }
      const reste = [...apres];
      for (const w of partis) { const i = reste.indexOf(w); if (i >= 0) reste.splice(i, 1); }
      this.odin.muninn.setKv('deferred', reste.length ? JSON.stringify(reste) : '');
    }
    void pushAll(this.odin.paths.home, { title: 'Odin — briefing du matin', body: b.text.slice(0, 400), view: 'home', tag: 'odin-matin' }).catch(() => 0);
    for (const ch of this.channels.values()) ch.notify?.('watch');
    // Version à écouter (note vocale), si tu l'as demandée et que la voix est prête.
    if (this.odin.cfg.journal.morningVoice && b.speech && t?.ch.sendVoice && ttsReady(this.odin.cfg.voice)) {
      await speakAudio(b.speech, voiceFor(this.odin.cfg.voice, this.odin.cfg), 'opus_48000_64').then((a) => toVoiceNote(a)).then((a) => t.ch.sendVoice!(t.peer, a)).catch((e) => console.error('[matin voix]', (e as Error).message));
    }
    return b.text;
  }

  /** Journal de bord du soir (une fois par jour à journal.at). */
  async journal(now = Date.now(), force = false): Promise<string | undefined> {
    const j = this.odin.cfg.journal;
    if (!force && (!j.enabled || !validHhmm(j.at))) return undefined;
    const d = new Date(now), [h, mi] = j.at.split(':').map(Number), stamp = join(this.odin.paths.logs, 'journal.txt');
    if (!force && (d.getHours() * 60 + d.getMinutes() < h * 60 + mi || (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === d.toDateString()))) return undefined;
    writeFileSync(stamp, d.toDateString());
    const facts = dayFacts(this.odin, now);
    let text = `📓 Journal de bord — ${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}\n${facts}`;
    if (this.modelePret()) {
      const r = await this.odin.agent.run(`${JOURNAL_PROMPT}\n\n${wrapUntrusted('faits du jour', facts)}`, { sessionId: 'journal:soir', channel: 'web', peer: 'principal', trusted: true, unattended: true, signal: this.signalFond(), automatique: JOURNAL_PROMPT }).catch(() => undefined);
      if (r?.text.trim()) text = `📓 Journal de bord — ${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}\n${r.text.trim().slice(0, 2500)}`;
    }
    await this.tellOwner(text, 'home');
    return text;
  }

  /** Pulsar : santé (appareils importants, disques, certificats) et sauvegarde de la nuit ; alertes au propriétaire. */
  async watch(now = Date.now(), force = false): Promise<string[]> {
    const w = this.odin.cfg.watch, msgs: string[] = [];
    const b = autoBackup(this.odin.paths, this.odin.cfg.autoBackup, new Date(now));
    if (b?.file) console.error(`[vörðr] sauvegarde : ${b.file}`);
    if (b?.error) msgs.push(`💾 ${b.error}`);
    if (w.enabled && (force || now - this.lastWatch >= w.intervalMin * 60_000)) {
      this.lastWatch = now;
      const alerts = await healthCheck({ devices: this.odin.inventory.list({ status: 'all' }), cfg: w, paths: this.odin.paths });
      msgs.push(...newAlerts(alerts, join(this.odin.paths.logs, 'watch.json'), now));
      // Ce qui sort de l'ordinaire (appareil inconnu la nuit, surcharge, disque qui se remplit vite).
      for (const a of anomalies({ kv: this.odin.muninn, events: this.odin.inventory.events(100), devices: this.odin.inventory.list({ status: 'all' }), paths: this.odin.paths, now })) {
        const k = `anom:${a.key}`, last = Number(this.odin.muninn.getKv(k) ?? 0);
        if (now - last > 86_400_000) { this.odin.muninn.setKv(k, String(now)); msgs.push(a.text); }
      }
    }
    if (msgs.length) {
      const t = this.ownerTarget();
      if (t) await t.ch.send(t.peer, `🛡 Pulsar — surveillance\n${msgs.join('\n')}`).catch(() => {});
      void pushAll(this.odin.paths.home, { title: 'Odin — surveillance', body: msgs.join('\n'), view: 'home', tag: 'odin-veille' }).catch(() => 0);
      for (const ch of this.channels.values()) ch.notify?.('watch');
    }
    return msgs;
  }

  async tick(now = Date.now()): Promise<void> {
    await this.breakerReport(now).catch((e) => console.error('[breaker]', (e as Error).message));
    await this.watch(now).catch((e) => console.error('[vörðr]', (e as Error).message));
    await this.care(now).catch((e) => console.error('[soins]', (e as Error).message));
    await this.applyUpdate().catch((e) => console.error('[mise à jour]', (e as Error).message));
    await this.updateLoop(now).catch((e) => console.error('[mise à jour]', (e as Error).message));
    const net = this.odin.cfg.network;
    const last = this.odin.inventory.lastScan();
    if (net.enabled && (!last || now - last.at >= net.intervalMin * 60_000)) {
      void this.scanNetwork(shouldRunFull(this.odin.inventory, net.fullEvery)).catch((e) => console.error('[hlidskjalf]', (e as Error).message));
    }
    await this.habits(now).catch((e) => console.error('[habitudes]', (e as Error).message));
    // Mémoire en fichiers (USER.md, MEMORY.md) : tes corrections à la main sont prises, puis les fichiers sont réécrits (10 min).
    if (now - Number(this.odin.muninn.getKv('memfiles-tick') ?? 0) >= 10 * 60_000) {
      this.odin.muninn.setKv('memfiles-tick', String(now));
      try { const r = syncMemoryFiles(this.odin.paths.home, this.odin.muninn); if (r.edited + r.added + r.forgotten) console.error(`[mémoire] fichiers : ${r.edited} corrigé(s), ${r.added} ajouté(s), ${r.forgotten} oublié(s)`); } catch (e) { console.error('[mémoire]', (e as Error).message); }
    }
    // Conversations au repos depuis 2 h : leur fil devient un souvenir, retrouvé quand on en reparle.
    for (const th of toArchive(this.odin.muninn, now).slice(0, 5)) {
      try { this.odin.muninn.remember(episodeText(th), 'agent', 'episode', '', { subject: `conversation:${th.sessionId}`, topic: 'resume', source: `conversation du ${new Date(th.updated).toLocaleDateString('fr-FR')}` }); } catch { /* facultatif */ }
      saveThread(this.odin.muninn, { ...th, archived: now });
    }
    // Questions gardées pendant une panne de modèle : on réessaie toutes les 10 min, et on répond pour de vrai.
    if (this.modelePret() && now - Number(this.odin.muninn.getKv('offline-tick') ?? 0) >= 10 * 60_000) {
      this.odin.muninn.setKv('offline-tick', String(now));
      await this.retryOffline(now).catch((e) => console.error('[hors ligne]', (e as Error).message));
    }
    // Réveil : à l'heure du jour (travail / repos / vacances), puis toutes les 5 min tant que tu n'es pas réveillé.
    await this.alarmTick(now).catch((e) => console.error('[réveil]', (e as Error).message));
    // Contrôle parental : horaires appliqués chaque minute, avertissement 10 min avant avec « prolonger ».
    for (const msg of await applyParental({ kv: this.odin.muninn, home: this.odin.paths.home, inventory: this.odin.inventory as never }, new Date(now)).catch(() => [])) {
      const t2 = this.ownerTarget();
      if (msg.warnId && t2) await t2.ch.send(t2.peer, msg.text, { parental: { id: msg.warnId } }).catch(() => {});
      else await this.tellOwner(msg.text, 'net').catch(() => {});
    }
    // Alertes locales (météo dangereuse, cyclone, coupures…) : toutes les 2 h ; l'urgent passe même la nuit.
    const al = this.odin.cfg.alerts ?? { enabled: true, region: '' };
    if (al.enabled && now - Number(this.odin.muninn.getKv('alerts-tick') ?? 0) >= 2 * 3600_000) {
      this.odin.muninn.setKv('alerts-tick', String(now));
      for (const a of await checkLocalAlerts(this.odin.muninn, this.odin.cfg.journal.city ?? '', al.region, new Date(now)).catch(() => [])) await this.tellOwner(a.text, 'home', a.urgent).catch(() => {});
    }
    // Mises à jour de nuit pas encore activées alors qu'Odin gère des machines : il le propose une fois (ou l'active en autonome).
    if (!this.odin.cfg.updates.enabled && !this.odin.muninn.getKv('maint-proposed') && new Date(now).getHours() >= 19 && listMachines(this.odin.paths.home).length) {
      this.odin.muninn.setKv('maint-proposed', String(now));
      const auto = this.odin.cfg.mimir.autonomy === 'breaker' || this.odin.cfg.mimir.autonomy === 'autonome';
      if (auto) {
        const { setConfigValue } = await import('../config.ts');
        const plan = { ...this.odin.cfg.updates, enabled: true, weekday: 0, hour: 4, rollbackOnFailure: true };
        try { setConfigValue(this.odin.paths, ['updates'], plan); this.odin.cfg.updates = plan; await this.tellOwner('🔧 J\'ai activé les mises à jour de tes machines chaque dimanche à 4 h (instantané avant, services vérifiés, retour arrière si ça casse). Dis « pas de mises à jour de nuit » pour arrêter.', 'home'); } catch { /* config invalide : on laisse */ }
      } else await this.tellOwner('🔧 Je peux mettre à jour tes machines la nuit (dimanche 4 h) : instantané avant quand c\'est possible, services vérifiés et relancés, retour arrière si ça casse, compte rendu le matin. Dis « oui, mets à jour mes machines la nuit » pour l\'activer.', 'home');
    }
    // Veille du jour : ce qui peut t'intéresser, trouvé sans que tu demandes.
    await this.veille(now).catch((e) => console.error('[veille]', (e as Error).message));
    // Chaque heure : Odin se surveille lui-même, vérifie les prix suivis et les prélèvements qui arrivent.
    if (now - Number(this.odin.muninn.getKv('selfcheck-tick') ?? 0) >= 3600_000) {
      this.odin.muninn.setKv('selfcheck-tick', String(now));
      await this.selfCheck(now).catch((e) => console.error('[auto-surveillance]', (e as Error).message));
    }
    // Apprentissage de l'environnement (présence des appareils, rôles, ENVIRONMENT.md) : chaque heure.
    if (now - Number(this.odin.muninn.getKv('envlearn-tick') ?? 0) >= 3600_000) {
      this.odin.muninn.setKv('envlearn-tick', String(now));
      try { const alerts = learnEnvironment(this.odin, now, listMachines(this.odin.paths.home).map((m) => ({ label: m.label, host: m.host, user: m.user }))); if (alerts.length) await this.tellOwner(`🏠 Ce qui change dans ton environnement :\n${alerts.join('\n')}`, 'home'); } catch (e) { console.error('[environnement]', (e as Error).message); }
    }
    // Relances des rappels pas encore réglés (30 min, 1 h, 2 h).
    for (const n of dueNags(this.odin.muninn, now)) await this.sendReminder(n.id, n.text, n.channel, n.peer, n.n).catch(() => {});
    for (const job of this.odin.muninn.dueJobs(now)) {
      // « stop » : les tâches planifiées attendent « reprends » (les rappels, eux, restent envoyés : ils ne font rien).
      if (this.initiativeEnPause() && !isReminderJob(job)) continue;
      if (isReminderJob(job)) {
        // Rappel : envoyé avec ses boutons, puis relancé tant que ce n'est pas fait. Ponctuel : supprimé ; récurrent : prochaine date.
        if (job.cron === '@reminder') this.odin.muninn.removeJob(job.id);
        else this.odin.muninn.advanceJob(job.id, now, prochaineTache(job.cron, now));
        const text = reminderText(job), id = job.cron === '@reminder' ? job.id : `${job.id}_${now.toString(36)}`;
        const sent = await this.sendReminder(id, text, job.channel, job.peer, 0).catch(() => false as const);
        if (sent) armNag(this.odin.muninn, { id, text, channel: sent.ch, peer: sent.peer }, now);
        else appendFileSync(join(this.odin.paths.logs, 'cron.md'), `\n## ${new Date(now).toISOString()} · rappel\n${text}\n`);
        continue;
      }
      this.odin.muninn.advanceJob(job.id, now, prochaineTache(job.cron, now));
      // Qui a programmé cette tâche : elle tourne avec SES droits (relecture du lot S 2, constat 1). Sans auteur noté
      // (tâche d'avant) : celle du propriétaire seulement si elle est rattachée à une de ses messageries, sinon invité.
      const auteur = this.auteurTache(job);
      const speaker = auteur.role === 'owner' ? undefined : { name: auteur.nom, role: auteur.role, autonomy: auteur.role === 'member' ? (auteur.autonomie ?? 'prudent') : 'prudent' as const };
      // Script programmé : il tourne directement, sans le modèle (rapide, gratuit) ; on ne te dérange que s'il échoue.
      const sj = parseScriptJob(job.prompt);
      if (sj) {
        const { scriptRun } = await import('../tools/scripts.ts');
        // Comme tout outil : par Heimdall (src/heimdall/executer.ts), sans personne pour répondre ; ta demande = la tâche
        // que TU as programmée ; une tâche née d'un contenu non fiable reste refusée.
        const ctxScript = { workspace: this.odin.paths.workspace, home: this.odin.paths.home, redactor: this.odin.redactor, muninn: this.odin.muninn, signal: AbortSignal.timeout(3600_000), sessionId: `cron:${job.id}`, channel: job.channel, peer: job.peer, isTainted: () => Boolean(job.tainted), fullAccess: true } as never;
        const out = job.tainted ? 'Refusé : tâche créée après lecture d\'un contenu non fiable.' : auteur.role !== 'owner' ? `Refusé : script programmé par ${auteur.nom} (${auteur.role === 'member' ? 'un membre' : 'quelqu\'un d\'autre que toi'}) : seul le propriétaire programme un script.` : await (async () => {
          const d = await deciderPuisLancer(this.odin.heimdall, scriptRun, { name: sj.name, args: sj.args, where: sj.where }, ctxScript, { sessionId: `cron:${job.id}`, tainted: false, unattended: true, userRequest: job.prompt, ...(auteur.prive ? {} : { accordPrealable: `script « ${sj.name} » programmé par toi` }) });
          if (!d.lancer) return `Refusé par Heimdall : ${d.decision.allowed ? '' : d.decision.reason}`;
          const x = await d.lancer();
          return typeof x === 'string' ? x : x.output;
        })().catch((e) => `ÉCHEC : ${(e as Error).message}`);
        const failed = /ÉCHEC|Refusé|✗|code de sortie [1-9]/.test(out);
        appendFileSync(join(this.odin.paths.logs, 'cron.md'), `\n## ${new Date(now).toISOString()} · script ${sj.name}\n${out.slice(-3000)}\n`);
        if (failed || sj.report) await this.tellOwner(`${failed ? '⚠️' : '✅'} Script programmé « ${sj.name} »${sj.where !== 'local' ? ` (${sj.where})` : ''}\n${out.slice(-1500)}`, 'skills', failed).catch(() => {});
        continue;
      }
      const r = await this.odin.agent.run(job.prompt, {
        // Une tâche née sous l'influence d'un contenu non fiable n'a pas la confiance du propriétaire.
        sessionId: `cron:${job.id}`, channel: job.channel, peer: job.peer, trusted: !job.tainted, unattended: true, signal: this.signalFond(), ...(speaker ? { speaker } : {}), parCle: this.deLaCle(`${job.channel}:${job.peer}`),
      }).catch((e) => ({ text: `Échec : ${(e as Error).message}` }));
      const text = job.prompt.startsWith('[habitude]') ? `🧠 Comme d'habitude :\n\n${r.text}` : `⏰ ${job.prompt.slice(0, 60)}\n\n${r.text}`;
      const ch = this.channels.get(job.channel);
      if (ch) await ch.send(job.peer, text).catch(() => {});
      else appendFileSync(join(this.odin.paths.logs, 'cron.md'), `\n## ${new Date(now).toISOString()} · ${job.id}\n${text}\n`);
    }
  }
}

/** Santé des compétences et des scripts : à améliorer (échecs fréquents), à ranger (inutilisés). Pur, testable. */
export function skillsHealth(skills: Array<{ name: string }>, stats: Array<{ name: string; uses: number; last_used: number; ok: number; fails: number }>, scripts: ScriptMeta[], now = Date.now()): string {
  const weak = stats.filter((s) => s.ok + s.fails >= 3 && s.ok / (s.ok + s.fails) < 0.6 && skills.some((k) => k.name === s.name)).map((s) => `${s.name} (${s.ok}/${s.ok + s.fails})`);
  const idle = skills.filter((k) => { const s = stats.find((x) => x.name === k.name); return !s || now - s.last_used > 90 * 86_400_000; }).map((k) => k.name);
  const badScripts = scripts.filter((m) => m.runs >= 3 && m.ok / m.runs < 0.6).map((m) => `${m.name} (${m.ok}/${m.runs})`);
  const used = stats.filter((s) => now - s.last_used < 7 * 86_400_000).length;
  const L: string[] = [];
  if (used || scripts.length) L.push(`🧩 Compétences utilisées cette semaine : ${used} · scripts : ${scripts.length} (${scripts.reduce((a, m) => a + m.runs, 0)} lancements au total)`);
  if (weak.length) L.push(`🔧 Compétences qui échouent souvent (je propose des améliorations après chaque échec) : ${weak.join(', ')}`);
  if (badScripts.length) L.push(`🔧 Scripts peu fiables : ${badScripts.join(', ')}`);
  if (idle.length > 2) L.push(`🗄 Compétences inutilisées depuis 3 mois (à ranger ? Compétences → Ranger) : ${idle.slice(0, 8).join(', ')}`);
  return L.join('\n');
}

/**
 * Rapport du soir d'Odin Breaker : ce qu'il a fait seul depuis 24 h, et ce qu'il a refusé
 * pour te protéger. Une fois par jour, à mimir.breaker.reportAt, au propriétaire.
 */
export function breakerDigest(auditFile: string, since: number): { text: string; actions: number } {
  const rows = existsSync(auditFile) ? readFileSync(auditFile, 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return null; } }).filter(Boolean) as Array<Record<string, unknown>> : [];
  const recent = rows.filter((r) => Date.parse(String(r.t)) >= since);
  const done = recent.filter((r) => r.allowed === true && r.via === 'breaker');
  const refused = recent.filter((r) => r.allowed === false && String(r.reason ?? '').startsWith('Odin Breaker'));
  if (!done.length && !refused.length) return { text: '', actions: 0 };
  const hhmm = (t: unknown) => new Date(String(t)).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const grave = done.filter((r) => r.severity === 'grave').length;
  const lines = [`⚡ Rapport du soir — Odin Breaker, dernières 24 h : ${done.length} action(s) faite(s) seul${grave ? `, dont ${grave} grave(s)` : ''}${refused.length ? ` · ${refused.length} refusée(s) pour te protéger` : ''}.`];
  for (const r of done.slice(-15)) lines.push(`• ${hhmm(r.t)} ${String(r.summary).slice(0, 140)}${r.severity ? ` (${r.severity})` : ''}`);
  if (done.length > 15) lines.push(`… et ${done.length - 15} autre(s) : onglet Décisions.`);
  for (const r of refused.slice(-5)) lines.push(`⛔ ${hhmm(r.t)} ${String(r.summary).slice(0, 120)} — ${String(r.reason).replace(/^Odin Breaker : /, '')}`);
  return { text: lines.join('\n'), actions: done.length };
}

const PROACTIVE_PROMPT = `Bilan du soir (Odin Breaker). Relis l'activité des dernières 24 heures (session_search, schedule_list, net_inventory, memory_search).
Si un besoin récurrent, une échéance ou un suivi utile apparaît, mets toi-même en place les tâches planifiées (schedule_task) ou rappels (reminder_set) qui manquent, sans doublon avec l'existant.
Réponds en trois lignes au plus : ce que tu as mis en place et pourquoi, ou « rien de nouveau ».`;

/** Transparence : ce qu'Odin a décidé seul pendant le tour, en fin de réponse. */
export function decisionsFooter(d: Array<{ summary: string; via: 'mimir' | 'grant' | 'breaker'; severity?: string; why: string }>): string {
  if (!d.length) return '';
  // Odin Breaker : il ne t'encombre pas ; une ligne, le détail est dans l'onglet Décisions et le rapport du soir.
  const breaker = d.filter((x) => x.via === 'breaker');
  const rest = d.filter((x) => x.via !== 'breaker');
  let out = '';
  if (rest.length) {
    const items = rest.slice(0, 6).map((x) => `• ${x.summary} — ${x.via === 'grant' ? 'autorisation permanente' : x.severity ?? 'routine'} : ${x.why}`);
    out += `\n\n🛡 Décidé sans te déranger (${rest.length}) :\n${items.join('\n')}${rest.length > 6 ? `\n… et ${rest.length - 6} autre(s) — voir le journal` : ''}`;
  }
  if (breaker.length) {
    const grave = breaker.filter((x) => x.severity === 'grave').length;
    out += `\n\n⚡ Odin Breaker : ${breaker.length} action(s) faite(s) sans te demander${grave ? `, dont ${grave} grave(s)` : ''} — détail dans Décisions et dans le rapport du soir.`;
  }
  return out;
}

const JOURNAL_PROMPT = `Écris ton journal de bord du soir pour le propriétaire, en français, court (10 lignes au plus) : ce que tu as fait aujourd'hui, ce que tu as remarqué (réseau, services, sécurité, sauvegardes), puis 1 à 3 conseils concrets pour demain. Appuie-toi UNIQUEMENT sur les faits ci-dessous ; n'invente rien, et dis-le s'il n'y a presque rien à signaler. N'agis pas : n'utilise aucun outil.`;

/** Les faits de la journée, pour le journal du soir (pur côté données). */
export function dayFacts(odin: { muninn: { listMissions(n: number): Array<{ goal: string; status: string; started_at: number; cost_usd: number }> }; inventory: { events(n: number): Array<{ kind: string; detail: string; at: number }> }; paths: { logs: string }; redactor?: { redact(s: string): string } }, now = Date.now(), from?: number): string {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const since = from ?? start.getTime(), lines: string[] = [];
  const ms = odin.muninn.listMissions(200).filter((m) => m.started_at >= since);
  lines.push(`Missions : ${ms.length}${ms.length ? ` (${ms.filter((m) => m.status === 'terminée').length} terminée(s), ${ms.reduce((n, m) => n + m.cost_usd, 0).toFixed(2)} $)` : ''}`);
  // (Le but d'une mission est sa demande : masqué avant de partir dans un rapport.)
  for (const m of ms.slice(0, 8)) lines.push(`- ${(odin.redactor?.redact(m.goal) ?? m.goal).slice(0, 100)} → ${m.status}`);
  const ev = odin.inventory.events(300).filter((e) => e.at >= since);
  if (ev.length) lines.push(`Réseau : ${ev.length} évènement(s) — ${[...new Set(ev.map((e) => e.kind))].join(', ')}`);
  const auditFile = join(odin.paths.logs, 'audit.jsonl');
  if (existsSync(auditFile)) {
    const rows = readFileSync(auditFile, 'utf8').trim().split('\n').slice(-3000).map((l) => { try { return JSON.parse(l) as { t: string; allowed: boolean; summary?: string; tool?: string }; } catch { return null; } }).filter((r): r is NonNullable<typeof r> => Boolean(r) && Date.parse(r!.t) >= since);
    if (rows.length) lines.push(`Actions : ${rows.filter((r) => r.allowed).length} faite(s), ${rows.filter((r) => !r.allowed).length} refusée(s)`);
    for (const r of rows.filter((x) => x.tool === 'vordr').slice(-5)) lines.push(`- ${String(r.summary).slice(0, 120)}`);
  }
  return lines.join('\n');
}

const CONTINUOUS_PROMPT = `Travail continu (personne ne te parle en ce moment). Regarde la situation ci-dessous et ce que tu sais (memory_search, schedule_list, net_inventory, net_security) : y a-t-il quelque chose d'UTILE à faire maintenant pour le propriétaire — corriger un problème repéré, vérifier un appareil hors ligne, préparer ce qu'il demande souvent, mettre en place une tâche planifiée qui manque, ranger, mettre à jour une fiche ?
Règles : ne refais pas ce qui a déjà été fait (vérifie), une ou deux actions utiles au plus, rien d'irréversible ni de coûteux ; ce qui demande validation attendra son accord. Vérifie le résultat de chaque action.
Réponds « RIEN » si rien d'utile (ou si c'est déjà fait), sinon trois lignes au plus, précises : CHAQUE action faite (quoi, sur quel appareil ou fichier, résultat vérifié), et ce qui attend son accord. Jamais de « j'ai travaillé » vague.`;

/** Tâches de fond qu'Odin Breaker met en place tout seul (id, cron, consigne). */
export const BREAKER_ROUTINES: Array<[string, string, string]> = [
  ['reseau-nuit', '17 3 * * *', 'Ronde du réseau : appareils importants, nouveaux appareils (identifie-les avec net_identify et nomme-les avec net_rename), contrôle de sécurité (net_security) ; corrige ce qui est simple et sûr, note le reste'],
  ['maj-semaine', '43 4 * * 0', 'Mises à jour de la semaine : vérifie les mises à jour de la machine d\'Odin et des machines enregistrées ; applique-les (instantané Proxmox avant quand c\'est possible), vérifie que tout redémarre, et fais un compte rendu'],
  ['disques-jour', '27 6 * * *', 'Espace disque : machine d\'Odin, machines et conteneurs enregistrés ; au-dessus de 85 %, trouve ce qui grossit et libère ce qui est sans risque (journaux, caches, paquets), jamais de données personnelles'],
  ['sauvegardes-semaine', '12 7 * * 1', 'Sauvegardes : vérifie que les sauvegardes (Odin, Proxmox, NAS) ont bien tourné cette semaine et qu\'elles sont lisibles ; relance celles qui ont échoué'],
  ['scripts-mois', '33 5 1 * *', 'Révision mensuelle : scripts en échec ou lents, compétences qui échouent souvent ; corrige-les et teste-les en mode essai'],
];
/** Cron → français simple (pur). */
export function cronFr(c: string): string {
  const [mi, h, dom, , dow] = c.split(' ');
  const at = `${h.padStart(2, '0')} h ${mi.padStart(2, '0')}`;
  if (dom !== '*') return `le ${dom} de chaque mois à ${at}`;
  if (dow !== '*') return `chaque ${['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][Number(dow)] ?? dow} à ${at}`;
  return `chaque jour à ${at}`;
}

const CONTINUOUS_BREAKER = `Travail continu en mode ⚡ Odin Breaker (personne ne te parle). Le propriétaire t'a donné carte blanche : tu n'as PAS besoin de son accord. AGIS sur la liste « À FAIRE » ci-dessous, dans l'ordre : identifie les appareils inconnus (net_identify) puis donne-leur TOUJOURS un nom clair (net_rename) : même une identité seulement probable suffit (« NAS Samba », « Routeur (box) », « Téléphone Android ? », « Appareil Apple ? ») — un nom avec « ? » vaut mieux que pas de nom, et tu pourras l'améliorer plus tard ; ne laisse sans nom que ce dont tu ne sais vraiment rien ; corrige les problèmes de sécurité et les scripts en échec ; relance ce qui est tombé ; complète ce qui manque. Jusqu'à 5 actions, chacune vérifiée.
Si une vérification ou une action utile revient souvent et n'est pas encore planifiée, planifie-la toi-même (schedule_task, ou script_schedule pour un script) à une heure creuse.
Limites : rien d'irréversible sur les données (pas de suppression), pas d'envoi de message à des tiers.
Termine par 3 à 6 lignes : ce que tu as FAIT (concret), vérifié, et ce qui reste. « RIEN » seulement si la liste est vide et qu'il n'y a vraiment rien d'utile.`;

/** Choses concrètes à faire, repérées sans le modèle (pur sauf lecture). */
/** Ce qu'Odin a fait de lui-même ces 14 derniers jours (pour ne jamais le refaire). */
export interface AutoDone { sig: string; text: string; at: number; targets: string[] }
export function autoDone(kv: { getKv(k: string): string | undefined }, now = Date.now()): AutoDone[] {
  try { return (JSON.parse(kv.getKv('auto-done') ?? '[]') as AutoDone[]).filter((d) => now - d.at < 14 * 86_400_000); } catch { return []; }
}
const READ_ONLY_RISKS = new Set(['read', 'network']);
/**
 * Bilan exact d'un tour autonome : chaque action qui change quelque chose (renommer, corriger,
 * planifier…), décrite par l'outil lui-même, réussie, et pas déjà faite. Les lectures et
 * vérifications ne comptent pas. Retient ces actions pour ne pas les refaire.
 */
export function autoReport(odin: Pick<Odin, 'tools' | 'muninn'>, acts: Array<{ name: string; input: Record<string, unknown>; ok: boolean }>, done: AutoDone[], now = Date.now()): { lines: string[]; failed: number } {
  const known = new Set(done.map((d) => d.sig)), fresh: AutoDone[] = [], lines: string[] = [];
  let failed = 0;
  for (const a of acts) {
    const tool = odin.tools.get(a.name);
    if (!tool || READ_ONLY_RISKS.has(tool.risk)) continue;
    if (!a.ok) { failed++; continue; }
    const sig = `${a.name}:${JSON.stringify(a.input)}`;
    if (known.has(sig)) continue;
    known.add(sig);
    let what = '';
    try { what = tool.summarize?.(a.input) ?? ''; } catch { /* résumé facultatif */ }
    if (!what) what = `${a.name} (${Object.entries(a.input).map(([k, v]) => `${k} : ${String(v).slice(0, 40)}`).join(', ').slice(0, 120)})`;
    what = what[0].toUpperCase() + what.slice(1);
    const targets = Object.values(a.input).map(String).filter((v) => /^\d{1,3}(\.\d{1,3}){3}$|^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(v));
    fresh.push({ sig, text: what, at: now, targets });
    lines.push(`${what} ✓`);
  }
  if (fresh.length) odin.muninn.setKv('auto-done', JSON.stringify([...fresh, ...done].slice(0, 200)));
  return { lines, failed };
}

export function continuousTodo(odin: Odin, recentTargets: Set<string> = new Set()): string[] {
  const out: string[] = [];
  const devs = odin.inventory.list({ status: 'online' });
  const unknown = devs.filter((d) => d.kind === 'inconnu' || (!d.label && !d.name && !d.hostname)).slice(0, 5);
  for (const d of unknown) out.push(`Appareil sans nom : ${d.ip}${d.mac ? ` (${d.mac})` : ''}${vendorOf(d.mac) ? `, fabricant ${vendorOf(d.mac)}` : ''} → net_identify puis net_rename (nom probable avec « ? » si besoin)`);
  // Cerveau proactif : ce qui mérite ton attention dans tes notes (sans attendre que tu demandes).
  try {
    const v = brainOf({ home: odin.paths.home, careCfg: odin.cfg, workspace: odin.paths.workspace });
    // Une même alerte au plus une fois par jour (pas de rappel en boucle toutes les 30 min).
    const seen = (() => { try { return JSON.parse(odin.muninn.getKv('cerveau-alertes') ?? '{}') as Record<string, number>; } catch { return {}; } })();
    const fresh = v.attention().filter((x) => !recentTargets.has(`cerveau:${x.kind}:${x.path}`) && Date.now() - (seen[`${x.kind}:${x.path}`] ?? 0) > 86_400_000).slice(0, 3);
    for (const a of fresh) seen[`${a.kind}:${a.path}`] = Date.now();
    if (fresh.length) odin.muninn.setKv('cerveau-alertes', JSON.stringify(Object.fromEntries(Object.entries(seen).filter(([, t]) => Date.now() - t < 7 * 86_400_000))));
    for (const a of fresh) {
      out.push(a.kind === 'retard' ? `Cerveau : la tâche « ${a.title} » (${a.path}) a dépassé son échéance (${a.when}) → préviens-le avec une proposition concrète (reporter, faire, déléguer), sans rien changer toi-même`
        : a.kind === 'bientôt' ? `Cerveau : « ${a.title} » (${a.path}) arrive à échéance (${a.when}) → rappelle-le, avec ce qu'il reste à faire d'après la note`
        : `Cerveau : le projet « ${a.title} » (${a.path}) n'a pas bougé depuis ${a.when} → propose la prochaine étape (d'après ses objectifs et décisions) ou de le mettre en pause`);
    }
  } catch { /* Cerveau facultatif */ }
  const watched = new Set(odin.cfg.watch?.devices ?? []);
  for (const d of odin.inventory.list({ status: 'all' }).filter((x) => watched.has(x.id) && x.status !== 'online').slice(0, 3)) out.push(`Appareil important hors ligne : ${d.label || d.name || d.ip} (${d.ip}) → vérifier et relancer si possible`);
  // Demandes qui reviennent sans compétence : en faire une (procédure + script si utile)
  try {
    const skills = odin.skills.list().map((s) => `${s.name} ${s.description}`.toLowerCase());
    for (const h of odin.muninn.habits(30, 2).slice(0, 3)) if (!skills.some((s) => h.text.toLowerCase().split(/\W+/).filter((w) => w.length > 4).some((w) => s.includes(w)))) out.push(`Demande fréquente sans compétence : « ${h.text.slice(0, 90)} » (${h.count} fois) → fais-en une compétence (skill_propose), avec un script si c'est une action`);
  } catch { /* pas d'habitudes */ }
  // Sécurité : risques graves ou à surveiller sur les appareils (ports dangereux…)
  for (const f of auditNetwork(devs).filter((x) => x.level === 'grave' || x.level === 'attention').slice(0, 3)) out.push(`Sécurité : ${f.title}${f.device ? ` sur ${f.device} (${f.ip})` : ''} → vérifie (net_identify) puis corrige si tu as l'accès, sinon explique précisément ce qu'il faut`);
  // Adresses MAC suspectes (24 dernières heures)
  for (const e of odin.inventory.events(80).filter((x) => /MAC|IP reprise/.test(x.kind) && Date.now() - x.at < 86_400_000).slice(0, 3)) { const d = odin.inventory.get(e.device_id); out.push(`Adresse MAC : ${e.kind} sur ${d ? `${d.label || d.name || d.ip} (${d.ip})` : e.device_id} — ${e.detail} → identifie l'appareil (net_identify) ; s'il est hostile, préviens (net_block seulement si la menace est claire)`); }
  // Appareils mal connus : système inconnu → identification approfondie (de quoi toujours avoir du travail utile)
  // (pas ceux qu'Odin a déjà travaillés ces 14 derniers jours : on ne refait pas ce qui est fait)
  if (out.length < 3) for (const d of devs.filter((x) => !x.os && x.kind !== 'téléphone / tablette' && !unknown.includes(x) && !recentTargets.has(x.ip) && !(x.mac && recentTargets.has(x.mac))).slice(0, 3 - out.length)) out.push(`Fiche incomplète : ${d.label || d.name || d.ip} (${d.ip}) sans système connu → net_identify pour compléter`);
  try { for (const m of listScripts(odin.paths.workspace).filter((x) => x.lastError).slice(0, 3)) out.push(`Script en échec : ${m.name} (${m.lastError!.split('\n').filter(Boolean).at(-1)?.slice(0, 100)}) → corriger (script_save) et relancer`); } catch { /* pas de scripts */ }
  return out;
}

const MORNING_PROMPT = `Écris la partie « cette nuit » du briefing du matin, en français, très court (4 lignes au plus, sans titre ni salutation) : ce que tu as fait cette nuit, ce qui attend sa validation ou son attention, puis un conseil pour la journée. Appuie-toi UNIQUEMENT sur les faits ci-dessous ; n'invente rien. N'agis pas : n'utilise aucun outil.`;

/**
 * Combien des premiers messages gardés entrent EN ENTIER dans `max` caractères (séparés par une ligne vide). Le
 * premier compte toujours (l'appelant le coupe à `max` s'il est plus long : la file ne reste jamais bloquée). Pur.
 */
export function messagesEntiers(messages: string[], max: number): number {
  let k = 0, n = 0;
  for (const m of messages) {
    if (k && n + 2 + m.length > max) break;
    n += (k ? 2 : 0) + m.length; k++;
  }
  return k;
}

function tomorrowAt9(): Date { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; }
