// Cyclope — l'enregistrement en continu (sa réponse du 01/12 : garder « 7 jours » par défaut).
// Pour chaque caméra où il l'allume, UN enregistreur : ffmpeg lit le flux et le rend en MP4 fragmenté sur sa sortie ;
// Odin découpe ce flux en morceaux d'une minute (chacun commence par une image clé et se lit seul) et range chaque
// morceau CHIFFRÉ (coffre-video.ts) — le clair ne touche jamais le disque.
//   - L'adresse du flux et ses identifiants ne sont JAMAIS dans la ligne de commande : ffmpeg lit une petite liste de
//     lecture sur son entrée standard (« ffconcat »), qui porte l'adresse ; ses erreurs passent par le masqueur.
//   - Un seul enregistreur par caméra ; relancé s'il tombe (attente qui grandit : 5 s, 10 s, 20 s… 5 min au plus ; une
//     alerte au troisième échec de suite) ; arrêté proprement (dernier morceau fermé et lisible) quand on éteint le
//     continu ou qu'on retire la caméra, ou qu'Odin s'arrête (la détection n'y change rien).
//   - Ménage : par ancienneté (la garde en jours, seulement avec une horloge cohérente : horloge.ts), et par la place :
//     au-delà du plafond, les morceaux les plus anciens partent d'abord, et c'est dit.
// Rangement : <dossier de Cyclope>/continu/<caméra>/<début en ms>-<durée en ms>.cys ; un morceau en cours s'appelle
// <début>.encours.cys (réparé s'il reste après un arrêt net).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { cleVideos, EcrivainChiffre, octetsSurDisque, reparer } from './coffre-video.ts';

export const RACINE = 'continu';
/** Durée d'un morceau (ms). */
export const MORCEAU = 60_000;
/** Un trou plus court que ceci entre deux morceaux n'en est pas un (le temps de couper). */
export const TOLERANCE = 5_000;
/** Garde par défaut (sa réponse du 01/12) et plafond de place par défaut. */
export const JOURS_DEFAUT = 7;
export const PLAFOND_GO_DEFAUT = 20;
const RE_SEG = /^(\d{13})-(\d{1,9})\.cys$/, RE_ENCOURS = /^(\d{13})\.encours\.cys$/, RE_CAM = /^[a-z0-9-]{1,60}$/;
/** Une boîte MP4 de plus de tant d'octets : le flux est jugé faux (l'enregistreur est relancé). */
const BOITE_MAX = 64 * 1024 * 1024;

export interface Morceau { cam: string; fichier: string; debut: number; fin: number; octets: number; enCours?: boolean }

/** Les morceaux d'une caméra (ou de toutes), du plus ancien au plus récent. `entre` : seulement ceux qui touchent [a, z]. */
export function morceaux(dir: string, cam?: string, entre?: [number, number], maintenant = Date.now()): Morceau[] {
  const root = join(dir, RACINE); if (!existsSync(root)) return [];
  const r: Morceau[] = [];
  for (const c of cam ? [cam] : readdirSync(root)) {
    if (!RE_CAM.test(c) || !existsSync(join(root, c))) continue;
    for (const f of readdirSync(join(root, c))) {
      const m = RE_SEG.exec(f), e = m ? undefined : RE_ENCOURS.exec(f);
      if (!m && !e) continue;
      const debut = Number((m ?? e)![1]), fin = m ? debut + Number(m[2]) : Math.max(debut, maintenant);
      if (entre && (fin < entre[0] || debut > entre[1])) continue;
      r.push({ cam: c, fichier: f, debut, fin, octets: octetsSurDisque(join(root, c, f)), ...(e ? { enCours: true } : {}) });
    }
  }
  return r.sort((a, b) => a.debut - b.debut);
}

/** La frise d'une période : ce qui est enregistré, et les trous (plus de TOLERANCE sans rien). */
export function frise(ms: Array<Pick<Morceau, 'debut' | 'fin'>>, a: number, z: number): { plages: Array<[number, number]>; trous: Array<[number, number]> } {
  const plages: Array<[number, number]> = [];
  for (const m of [...ms].sort((x, y) => x.debut - y.debut)) {
    const d = Math.max(a, m.debut), f = Math.min(z, m.fin); if (f <= d) continue;
    const der = plages[plages.length - 1];
    if (der && d - der[1] <= TOLERANCE) der[1] = Math.max(der[1], f); else plages.push([d, f]);
  }
  const trous: Array<[number, number]> = []; let t = a;
  for (const [d, f] of plages) { if (d - t > TOLERANCE) trous.push([t, d]); t = Math.max(t, f); }
  if (z - t > TOLERANCE) trous.push([t, z]);
  return { plages, trous };
}

export interface BilanMenage { anciens: number; plafond: number; octets: number }
/**
 * Le ménage du continu. `parAge` : faux quand l'horloge n'est pas cohérente (rien n'est effacé pour l'âge). Le plafond
 * de place, lui, ne dépend pas de l'heure : au-delà, les plus anciens partent d'abord (jamais un morceau en cours).
 */
export function menageContinu(dir: string, o: { maintenant: number; gardeMs: number; parAge: boolean; plafondOctets: number }): BilanMenage {
  const tous = morceaux(dir, undefined, undefined, o.maintenant), root = join(dir, RACINE);
  let anciens = 0, plafond = 0, octets = tous.reduce((s, m) => s + m.octets, 0);
  const reste: Morceau[] = [];
  for (const m of tous) {
    if (o.parAge && !m.enCours && m.fin < o.maintenant - o.gardeMs) { rmSync(join(root, m.cam, m.fichier), { force: true }); anciens++; octets -= m.octets; }
    else reste.push(m);
  }
  for (const m of reste) {
    if (octets <= o.plafondOctets) break;
    if (m.enCours) continue;
    rmSync(join(root, m.cam, m.fichier), { force: true }); plafond++; octets -= m.octets;
  }
  return { anciens, plafond, octets };
}

// ------------------------------------------------------------------ Découper le MP4 fragmenté
/**
 * Lit le flux MP4 fragmenté boîte par boîte : l'en-tête (ftyp + moov) est gardé, chaque fragment (moof + mdat) est rendu
 * entier. Un morceau = l'en-tête + des fragments : il se lit seul.
 */
export class DecoupeFmp4 {
  private tampon: Buffer = Buffer.alloc(0);
  private fragment: Buffer[] = [];
  init: Buffer | undefined;
  private initParts: Buffer[] = [];
  private surFragment: (f: Buffer) => void;
  constructor(surFragment: (f: Buffer) => void) { this.surFragment = surFragment; }
  pousser(b: Buffer): void {
    this.tampon = this.tampon.length ? Buffer.concat([this.tampon, b]) : b;
    for (;;) {
      if (this.tampon.length < 8) return;
      let taille = this.tampon.readUInt32BE(0); const type = this.tampon.toString('latin1', 4, 8);
      if (taille === 1) { if (this.tampon.length < 16) return; taille = Number(this.tampon.readBigUInt64BE(8)); }
      if (taille < 8 || taille > BOITE_MAX || !/^[a-zA-Z0-9 ]{4}$/.test(type)) throw new Error('flux vidéo illisible');
      if (this.tampon.length < taille) return;
      const boite = this.tampon.subarray(0, taille); this.tampon = this.tampon.subarray(taille);
      if (!this.init) {
        this.initParts.push(Buffer.from(boite));
        if (type === 'moov') { this.init = Buffer.concat(this.initParts); this.initParts = []; }
        continue;
      }
      if (type === 'moof' && this.fragment.length) this.rendre();
      this.fragment.push(Buffer.from(boite));
      if (type === 'mdat') this.rendre();
    }
  }
  private rendre(): void { const f = Buffer.concat(this.fragment); this.fragment = []; if (f.length) this.surFragment(f); }
}

// ------------------------------------------------------------------ Les enregistreurs
/** Ce qu'un enregistreur lancé doit savoir faire (un vrai ffmpeg, ou un faux dans les essais). */
export interface ProcessusVideo { stdin: Writable | null; stdout: Readable | null; stderr: Readable | null; kill(sig?: NodeJS.Signals): boolean; on(e: 'close', f: (code: number | null) => void): unknown; on(e: 'error', f: (err: Error) => void): unknown }
export type Lanceur = (args: string[]) => ProcessusVideo;
const lanceurFfmpeg: Lanceur = (args) => spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }) as unknown as ProcessusVideo;
let lanceur: Lanceur = lanceurFfmpeg;
/** (essais) remplace le lanceur (un faux ffmpeg) ; sans argument, revient au vrai. */
export function poserLanceur(l?: Lanceur): void { lanceur = l ?? lanceurFfmpeg; }

/**
 * Un flux réseau qui se tait (caméra figée, adresse qui accepte la connexion sans rien répondre) : l'outil vidéo s'arrête
 * TOUT SEUL au bout de 10 secondes sans données. Ce plafond est dans l'outil lui-même (option « timeout » de la liste de
 * lecture) : il vaut aussi quand Odin a été arrêté net (sous Windows, un outil lancé par Odin survit à Odin).
 */
export const ATTENTE_RESEAU_US = 10_000_000;
/** Les protocoles que l'outil vidéo a le droit d'ouvrir (la liste de lecture vient de son entrée standard). */
export const PROTOCOLES = 'pipe,file,rtsp,rtsps,rtp,srtp,udp,tcp,tls,http,https,crypto,httpproxy';
/**
 * La liste de lecture que ffmpeg lit sur son entrée : elle seule porte l'adresse (jamais la ligne de commande).
 * `options` : réglages d'ouverture du flux en plus (noms en minuscules, valeurs en chiffres).
 */
export function listeDeLecture(url: string, options: Record<string, string | number> = {}): string {
  if (/[\u0000-\u001f\u007f']/.test(url)) throw new Error('adresse du flux invalide');
  const reseau = /^(rtsps?|https?):\/\//i.test(url);
  const o: Record<string, string | number> = { ...(url.startsWith('rtsp') ? { rtsp_transport: 'tcp' } : {}), ...(reseau ? { timeout: ATTENTE_RESEAU_US } : {}), ...options };
  for (const [k, v] of Object.entries(o)) if (!/^[a-z_]{1,40}$/.test(k) || !/^[a-z0-9_]{1,20}$/.test(String(v))) throw new Error('réglage du flux invalide');
  return `ffconcat version 1.0\nfile '${url}'\n${Object.entries(o).map(([k, v]) => `option ${k} ${v}\n`).join('')}`;
}
/** Les arguments de ffmpeg : AUCUNE adresse ici. `avant` : réglages d'entrée en plus (essais : « -re »). */
export function argumentsFfmpeg(avant: string[] = []): string[] {
  return ['-hide_banner', '-nostdin', '-loglevel', 'error', ...avant, '-f', 'concat', '-safe', '0', '-protocol_whitelist', PROTOCOLES,
    '-i', 'pipe:0', '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '64k',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', 'pipe:1'];
}

export interface Voulu { cam: string; nom: string; url: string }
interface Etat {
  cam: string; nom: string; p?: ProcessusVideo; ecrivain?: EcrivainChiffre; debut?: number; nomEncours?: string;
  echecs: number; prochain: number; erreur: string; arret?: boolean;
  /** la raison dite en clair (disque plein…) : elle passe avant ce que ffmpeg écrit ensuite */
  cause?: string;
}
interface Lieu { home: string; dir: string; now: () => number; alerte: (titre: string, detail: string, cle: string) => void; masquer: (t: string) => string; morceauMs?: number; avant?: string[] }
const etats = new Map<string, Map<string, Etat>>();
const de = (dir: string) => { let m = etats.get(dir); if (!m) etats.set(dir, (m = new Map())); return m; };
/**
 * Les enregistreurs arrêtés dont ffmpeg n'a pas encore fini (par dossier, puis caméra) : tant qu'il en reste un, aucun
 * nouveau n'est lancé pour cette caméra (un seul à la fois, même après un double appui) et son morceau encore ouvert
 * n'est pas pris pour un reste d'arrêt net.
 */
const enArret = new Map<string, Map<string, Set<Etat>>>();
const arretsDe = (dir: string, cam: string) => enArret.get(dir)?.get(cam);
/** Au-delà, un ffmpeg qui ne s'arrête pas sur la demande polie est arrêté de force. */
export const ARRET_FORCE_MS = 5_000;
/**
 * Le début d'un morceau, toujours écrit sur 13 chiffres : une horloge restée en 1970 (machine sans pile, avant sa mise à
 * l'heure) donnerait sinon des noms que ni la frise, ni le ménage, ni la réparation ne reconnaîtraient (disque rempli).
 */
export const nom13 = (t: number): string => String(Math.max(0, Math.min(9_999_999_999_999, Math.floor(t)))).padStart(13, '0');
/** Une erreur dite en clair (le disque plein surtout). */
export function raisonDe(x: unknown): string {
  const code = (x as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOSPC') return 'le disque est plein : plus rien ne peut être enregistré (fais de la place, ou baisse le plafond du continu)';
  if (code === 'EACCES' || code === 'EPERM') return 'Odin n\'a pas le droit d\'écrire dans le dossier de Cyclope';
  return (x as Error | undefined)?.message ?? String(x);
}

function fermerMorceau(l: Lieu, e: Etat): void {
  const w = e.ecrivain; if (!w || e.debut === undefined || !e.nomEncours) return;
  e.ecrivain = undefined;
  const dossier = join(l.dir, RACINE, e.cam), duree = Math.max(0, Math.min(999_999_999, l.now() - e.debut));
  try { w.fermer(); renameSync(join(dossier, e.nomEncours), join(dossier, `${nom13(e.debut)}-${duree}.cys`)); }
  catch { w.abandonner(); }
}
function ouvrirMorceau(l: Lieu, e: Etat, init: Buffer): void {
  const dossier = join(l.dir, RACINE, e.cam); mkdirSync(dossier, { recursive: true });
  let t = Math.max(0, Math.floor(l.now())); while (existsSync(join(dossier, `${nom13(t)}.encours.cys`))) t++;
  e.debut = t; e.nomEncours = `${nom13(t)}.encours.cys`;
  e.ecrivain = new EcrivainChiffre(join(dossier, e.nomEncours), cleVideos(l.home, l.dir));
  e.ecrivain.ecrire(init);
}

function lancer(l: Lieu, e: Etat, url: string): void {
  let p: ProcessusVideo;
  try { p = lanceur(argumentsFfmpeg(l.avant)); } catch (x) { tombe(l, e, (x as Error).message); return; }
  e.p = p; e.erreur = '';
  const morceauMs = l.morceauMs ?? MORCEAU;
  const d = new DecoupeFmp4((frag) => {
    try {
      if (e.ecrivain && e.debut !== undefined && l.now() - e.debut >= morceauMs) fermerMorceau(l, e);
      if (!e.ecrivain && d.init) ouvrirMorceau(l, e, d.init);
      e.ecrivain?.ecrire(frag);
      if (e.echecs) { e.echecs = 0; }
    } catch (x) { e.cause = raisonDe(x); try { p.kill(); } catch { /* déjà parti */ } }
  });
  p.stdout?.on('data', (b: Buffer) => { try { d.pousser(b); } catch (x) { e.erreur = (x as Error).message; try { p.kill(); } catch { /* déjà parti */ } } });
  p.stderr?.on('data', (b: Buffer) => { e.erreur = (e.erreur + String(b)).slice(-2000); });
  p.on('error', (x) => { e.erreur = x.message; });
  // « close » et non « exit » : la sortie de ffmpeg peut encore arriver après sa fin ; « close » vient quand tout est lu
  // (sinon un dernier morceau s'ouvrirait après la fermeture et resterait « en cours »).
  p.on('close', () => {
    fermerMorceau(l, e);
    if (e.p === p) e.p = undefined;
    if (e.arret) { const s = arretsDe(l.dir, e.cam); s?.delete(e); if (s && !s.size) enArret.get(l.dir)?.delete(e.cam); return; }
    const cause = e.cause; e.cause = undefined;
    tombe(l, e, cause ?? e.erreur);
  });
  // L'adresse part par l'entrée standard, puis l'entrée est fermée.
  try { p.stdin?.on('error', () => undefined); p.stdin?.end(listeDeLecture(url)); } catch { /* le processus est déjà tombé */ }
}
function tombe(l: Lieu, e: Etat, raison: string): void {
  e.echecs++;
  e.prochain = l.now() + Math.min(300_000, 5_000 * 2 ** Math.min(6, e.echecs - 1));
  if (e.echecs === 3) l.alerte(`Cyclope : enregistrement continu de ${e.nom} coupé`, `L'enregistreur est tombé trois fois de suite${raison ? ` (${l.masquer(raison.split('\n').map((x) => x.trim()).filter(Boolean).pop() ?? '').slice(0, 160)})` : ''}. Il est relancé tout seul.`, `cyclope:continu:${e.cam}`);
}

/**
 * Met les enregistreurs d'accord avec ce qui est voulu : lance ceux qui manquent (sauf pendant leur attente après un
 * échec), arrête ceux qui ne sont plus voulus. Répare les morceaux restés « en cours » après un arrêt net.
 */
export function assurerContinu(l: Lieu, voulus: Voulu[]): void {
  const m = de(l.dir), ids = new Set(voulus.map((v) => v.cam));
  for (const [cam, e] of m) if (!ids.has(cam)) { arreterEtat(l.dir, e); m.delete(cam); }
  for (const v of voulus) {
    // L'enregistreur précédent de cette caméra n'a pas encore fini de s'arrêter : on attend le prochain passage.
    if (arretsDe(l.dir, v.cam)?.size) continue;
    let e = m.get(v.cam);
    if (!e) { reparerRestes(l, v.cam); e = { cam: v.cam, nom: v.nom, echecs: 0, prochain: 0, erreur: '' }; m.set(v.cam, e); }
    e.nom = v.nom;
    // Une horloge qui a reculé ne bloque pas la relance pendant des années : l'attente ne dépasse jamais 5 minutes.
    if (!e.p && (l.now() >= e.prochain || e.prochain - l.now() > 300_000)) lancer(l, e, v.url);
  }
}
function reparerRestes(l: Lieu, cam: string): void {
  const dossier = join(l.dir, RACINE, cam); if (!existsSync(dossier)) return;
  let noms: string[]; try { noms = readdirSync(dossier); } catch { return; } // illisible : l'écriture le dira
  for (const f of noms) {
    const m = RE_ENCOURS.exec(f); if (!m) continue;
    const p = join(dossier, f), debut = Number(m[1]);
    let duree = 0; try { duree = Math.max(0, Math.min(999_999_999, statSync(p).mtimeMs - debut)); } catch { /* parti */ }
    try { if (reparer(p, cleVideos(l.home, l.dir), join(dossier, `${nom13(debut)}-${Math.round(duree)}.cys`)) < 0) rmSync(p, { force: true }); } catch { /* laissé tel quel : réessayé au prochain lancement */ }
  }
}
function arreterEtat(dir: string, e: Etat): void {
  e.arret = true;
  const p = e.p; if (!p) return;
  let s = enArret.get(dir)?.get(e.cam);
  if (!s) { let parCam = enArret.get(dir); if (!parCam) enArret.set(dir, (parCam = new Map())); parCam.set(e.cam, (s = new Set())); }
  s.add(e);
  try { p.kill('SIGTERM'); } catch { /* déjà parti */ }
  // Un ffmpeg qui reste bloqué (flux qui ne répond plus) est arrêté de force : aucun processus ne reste derrière.
  const t = setTimeout(() => { if (e.p === p) { try { p.kill('SIGKILL'); } catch { /* déjà parti */ } } }, ARRET_FORCE_MS);
  t.unref?.();
}
/** Arrête les enregistreurs d'un dossier (ou de tous) : le morceau en cours est fermé quand ffmpeg s'arrête. */
export function arreterContinu(dir?: string): void {
  for (const [d, m] of etats) { if (dir && d !== dir) continue; for (const e of m.values()) arreterEtat(d, e); m.clear(); }
}
/** Arrête tout de suite les enregistreurs d'un dossier qui ne sont pas dans `gardes` (sans rien lancer). */
export function arreterSauf(dir: string, gardes: Set<string>): void {
  const m = de(dir); for (const [cam, e] of m) if (!gardes.has(cam)) { arreterEtat(dir, e); m.delete(cam); }
}
/** Ce qui tourne (pour la page et les essais). */
export function etatContinu(dir: string): Array<{ cam: string; tourne: boolean; echecs: number; prochain: number }> {
  return [...de(dir).values()].map((e) => ({ cam: e.cam, tourne: Boolean(e.p), echecs: e.echecs, prochain: e.prochain }));
}
