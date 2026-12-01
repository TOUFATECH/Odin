// Cyclope — les caméras : flux RTSP/HTTP lus avec ffmpeg, photo à la demande, détection de
// mouvement maison (comparaison d'images réduites), enregistrement de clips, rétention, zones de nuit
// (alerte seulement aux heures choisies). Chaque mouvement est un événement (Midgard, Talos).

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ModCtx, Module, Section } from '../types.ts';
import { analyser, lireZone, retenu, zonesDe, MAX_ZONES, type Zone } from '../himinbjorg/zones.ts';
import { ajouterEvenement, brancherCyclope, filtrer, journalIllisible, jourLocal, lireEvenements, marquerVus, menageEvenements, parHeure, poserClip } from '../himinbjorg/evenements.ts';
import { lireEtat, verdict, type EtatHorloge } from '../himinbjorg/horloge.ts';
import { arreterContinu, arreterSauf, assurerContinu, etatContinu, frise, JOURS_DEFAUT, listeDeLecture, menageContinu, morceaux, PLAFOND_GO_DEFAUT, PROTOCOLES } from '../himinbjorg/continu.ts';
import { chiffrerFichier, cleVideos, signerRef } from '../himinbjorg/coffre-video.ts';
import { enrolerVisage, modeleVision, PAS_ENCORE, plaquesConnues, poserPlaque, retirerPlaque, retirerVisage, SORTES, visagesAllumes, visagesEnroles } from '../himinbjorg/vision.ts';
import { lireDemande, rangement, TAILLE_ORIGINE, TAILLES } from '../himinbjorg/grille.ts';
import { Redactor } from '../../heimdall/redact.ts';

export interface Cam { name: string; url: string; motion: boolean; record: boolean; hours?: string; sensitivity: number;
  /** zones et masques dessinés sur l'image (src/valhalla/himinbjorg/zones.ts) */
  zones?: Zone[];
  /** enregistrement en continu allumé (par lui seul ; indépendant de la détection — sa réponse du 01/12 : « Oui, même détection éteinte ») */
  continu?: boolean }
const s = (v: unknown) => String(v ?? '');
const cams = (ctx: ModCtx): Cam[] => (ctx.settings.cams as Cam[] | undefined) ?? [];
/**
 * Adresse sans identifiants (pour l'affichage) : ce qui est avant « @ » est caché, puis le masqueur d'Odin passe sur le
 * reste (un jeton dans la requête, « ?token=… », « password=… »), avec les identifiants des caméras rangés au coffre.
 */
export const masked = (u: string) => {
  const r = new Redactor(Object.entries(process.env).filter(([k]) => k.startsWith('CAMERA_')).flatMap(([, v]) => String(v ?? '').split(':')));
  return r.redact(u.replace(/\/\/[^@/]+@/, '//•••@')).replace(/([?&;](?:token|jeton|key|cle|clé|pass|password|pwd|secret|auth|sig|signature|code)=)[^&#\s]*/gi, '$1•••');
};
/** Identifiants rangés dans le coffre : CAMERA_<NOM>=utilisateur:motdepasse. */
function withCreds(c: Cam): string {
  const k = `CAMERA_${c.name.toUpperCase().normalize('NFD').replace(/[^A-Z0-9]/g, '_')}`, cred = process.env[k];
  // « ' » est encodé aussi : l'adresse part dans une liste de lecture où elle est entre apostrophes.
  return cred && !/\/\/[^/]*@/.test(c.url) ? c.url.replace('//', `//${cred.split(':').map((x) => encodeURIComponent(x).replace(/'/g, '%27')).join(':')}@`) : c.url;
}
/**
 * L'entrée de l'outil vidéo pour une prise (photo, aperçu, image de la détection, clip) : l'adresse du flux et ses
 * identifiants partent par l'ENTRÉE STANDARD (une liste de lecture), jamais dans la ligne de commande, que les autres
 * programmes de la machine peuvent lire. La liste porte aussi le plafond d'attente du réseau (l'outil s'arrête seul).
 */
export function entreeFlux(c: Cam, fast: boolean): { args: string[]; input: string } {
  return { args: [...(fast ? FAST : []), '-f', 'concat', '-safe', '0', '-protocol_whitelist', PROTOCOLES, '-i', 'pipe:0'], input: listeDeLecture(withCreds(c), fast ? { analyzeduration: 500000, probesize: 100000 } : {}) };
}
const slug = (n: string) => n.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'camera';
/** Raison lisible d'un échec de ffmpeg, sans jamais laisser passer l'adresse avec ses identifiants. */
export function why(err: string): string {
  const l = err.split('\n').map((x) => x.trim()).filter(Boolean).pop() ?? '';
  const m = /401|Unauthorized/i.test(err) ? 'identifiants refusés par la caméra' : /Connection refused|No route to host|timed out|Network is unreachable/i.test(err) ? 'caméra injoignable' : /404|Not Found/i.test(err) ? 'flux introuvable à cette adresse' : l.replace(/\b\w+:\/\/\S+/g, '(adresse)').slice(0, 120);
  return m ? ` (${m})` : '';
}

/** Différence moyenne entre deux images en niveaux de gris (0 à 255). */
export function diff(a: Buffer, b: Buffer): number { const n = Math.min(a.length, b.length); if (!n) return 0; let t = 0; for (let i = 0; i < n; i++) t += Math.abs(a[i] - b[i]); return t / n; }
/** Part des pixels qui ont changé de plus de `px` (0 à 1) : plus robuste au bruit qu'une moyenne. */
export function changed(a: Buffer, b: Buffer, px = 25): number { const n = Math.min(a.length, b.length); if (!n) return 0; let c = 0; for (let i = 0; i < n; i++) if (Math.abs(a[i] - b[i]) > px) c++; return c / n; }
/** « 22-6 » → vrai entre 22 h et 6 h. Vide → toujours. */
export function inHours(spec: string | undefined, d: Date): boolean {
  const m = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(spec ?? ''); if (!m) return true;
  const a = Number(m[1]), b = Number(m[2]), h = d.getHours();
  return a <= b ? h >= a && h < b : h >= a || h < b;
}

/** Lecture rapide : sans ces réglages, ffmpeg analyse le flux 5 secondes avant de rendre la première image. */
const FAST = ['-analyzeduration', '500000', '-probesize', '100000'];
async function frame(ctx: ModCtx, c: Cam): Promise<Buffer> {
  const grab = (fast: boolean) => { const e = entreeFlux(c, fast); return ctx.run('sh', ['-c', 'ffmpeg -nostdin -loglevel error "$@" -frames:v 1 -vf scale=64:36,format=gray -f rawvideo - | base64 -w0', 'ffmpeg', ...e.args], { timeoutMs: 15_000, input: e.input }); };
  let r = await grab(true);
  // Certaines caméras ne donnent pas assez d'informations en lecture rapide : on réessaie normalement.
  if (r.code !== 0 || r.out.trim().length < 100) r = await grab(false);
  if (r.code !== 0 || !r.out.trim()) throw new Error(`${c.name} : flux illisible${why(r.err)}`);
  return Buffer.from(r.out.trim(), 'base64');
}
async function snapshot(ctx: ModCtx, c: Cam, file?: string): Promise<string> {
  const dir = join(ctx.dir, 'photos'); mkdirSync(dir, { recursive: true });
  const f = file ?? join(dir, `${slug(c.name)}-${ctx.now().toISOString().replace(/[:.]/g, '-')}.jpg`);
  const shot = (fast: boolean) => { const e = entreeFlux(c, fast); return ctx.run('ffmpeg', ['-nostdin', '-loglevel', 'error', ...e.args, '-frames:v', '1', '-q:v', '3', '-y', f], { timeoutMs: 20_000, input: e.input }); };
  let r = await shot(true);
  if (r.code !== 0 || !existsSync(f)) r = await shot(false);
  if (r.code !== 0) throw new Error(`${c.name} : photo impossible${why(r.err)}`);
  return f;
}
/**
 * Un clip de mouvement, rangé CHIFFRÉ (sa réponse du 01/12 : « Chiffre-les aussi ») : l'outil vidéo l'écrit le temps de
 * l'enregistrement dans un fichier provisoire (« ….encours.mp4 ») ; dès qu'il a fini, le clip est chiffré
 * (« ….mp4.cys », coffre-video.ts) et le provisoire est effacé, réussite ou échec. Un provisoire resté après un arrêt
 * net est effacé par la veille (rangerClips).
 */
async function clip(ctx: ModCtx, c: Cam, sec: number): Promise<string> {
  const dir = join(ctx.dir, 'clips', slug(c.name)); mkdirSync(dir, { recursive: true });
  const base = ctx.now().toISOString().replace(/[:.]/g, '-'), clair = join(dir, `${base}.encours.mp4`), fin = join(dir, `${base}.mp4.cys`);
  const d = Math.min(Math.max(sec, 5), 300), e = entreeFlux(c, false);
  clipsEnCours.add(clair);
  try {
    const r = await ctx.run('ffmpeg', ['-nostdin', '-loglevel', 'error', ...e.args, '-t', String(d), '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', '-y', clair], { timeoutMs: (d + 30) * 1000, input: e.input });
    if (r.code !== 0) throw new Error(`${c.name} : enregistrement impossible${why(r.err)}`);
    chiffrerFichier(clair, fin, cleVideos(ctx.home, ctx.dir));
    return fin;
  } finally { try { rmSync(clair, { force: true }); } catch { /* tenu par l'outil : effacé par la veille */ } clipsEnCours.delete(clair); }
}
/** Les fichiers provisoires des clips en cours d'enregistrement (jamais pris pour des restes d'un arrêt net). */
const clipsEnCours = new Set<string>();
const RE_CLIP_CLAIR = /^[0-9T-]{10,40}Z\.mp4$/, RE_CLIP_PROVISOIRE = /^[0-9T-]{10,40}Z\.(?:encours\.mp4|mp4\.cys\.chiffrement)$/;
/**
 * Les clips rangés chiffrés, à chaque passage de la veille et au démarrage :
 *  - un clip rangé EN CLAIR avant le 01/12 (« ….mp4 ») est chiffré (« ….mp4.cys », même date : la garde se compte
 *    pareil), puis le clair est effacé ; au plus `max` par passage (la veille ne se fige pas) ;
 *  - un fichier provisoire resté après un arrêt net (« ….encours.mp4 », « ….chiffrement ») est EFFACÉ : un clip coupé
 *    en plein enregistrement ne se relit pas (son index n'est écrit qu'à la fin), il n'y a rien à garder.
 */
export function rangerClips(ctx: ModCtx, max = 20): { chiffres: number; effaces: number } {
  const root = join(ctx.dir, 'clips'), bilan = { chiffres: 0, effaces: 0 };
  let cams: string[]; try { cams = existsSync(root) ? readdirSync(root) : []; } catch { return bilan; }
  for (const cam of cams) {
    let noms: string[]; try { noms = readdirSync(join(root, cam)); } catch { continue; }
    for (const f of noms) {
      const p = join(root, cam, f);
      try {
        if (RE_CLIP_PROVISOIRE.test(f) && !clipsEnCours.has(p)) { rmSync(p, { force: true }); bilan.effaces++; }
        else if (RE_CLIP_CLAIR.test(f) && bilan.chiffres < max) {
          // Déjà chiffré (arrêt net entre le chiffrement et l'effacement) : seul le clair part.
          if (existsSync(`${p}.cys`)) rmSync(p, { force: true }); else chiffrerFichier(p, `${p}.cys`, cleVideos(ctx.home, ctx.dir));
          bilan.chiffres++;
        }
      } catch { /* tenu par un autre programme, ou disque plein : réessayé au passage suivant */ }
    }
  }
  return bilan;
}
function clips(ctx: ModCtx): Array<{ cam: string; file: string; at: string; size: number }> {
  const root = join(ctx.dir, 'clips'); if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((cam) => readdirSync(join(root, cam)).map((f) => { const st = statSync(join(root, cam, f)); return { cam, file: join(root, cam, f), at: st.mtime.toISOString(), size: st.size }; })).sort((a, b) => b.at.localeCompare(a.at));
}
const last = new Map<string, Buffer>();
const busy = new Set<string>();
/** La caméra de ce nom : le nom exact d'abord, sinon sans tenir compte des majuscules. */
const camDe = (ctx: ModCtx, n: unknown) => { const t = s(n).trim(), l = cams(ctx); const c = l.find((x) => x.name === t) ?? l.find((x) => x.name.toLowerCase() === t.toLowerCase()); if (!c) throw new Error('caméra inconnue'); return c; };
/** HH:MM à l'heure de la machine, sans supposer de langue. */
const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** L'état de l'horloge vu par le ménage (en mémoire, rangé dans les réglages au plus toutes les 10 minutes). */
const horloges = new Map<string, EtatHorloge | undefined>();
const lieu = (ctx: ModCtx) => ({ home: ctx.home, dir: ctx.dir });
/** Combien de jours les clips, les photos d'alerte et les événements sont gardés. */
const joursGarde = (ctx: ModCtx) => Math.min(365, Math.max(1, Number(ctx.settings.keepDays ?? 7) || 7));
/**
 * Ce que l'œil d'Odin sait dire d'une image de caméra aujourd'hui. Reconnaître une personne, une voiture ou un animal
 * demande un détecteur d'objets : Théia n'en a pas encore de prêt (src/valhalla/theia/suivi.ts attend le sien). Rien
 * n'est inventé : la page le dit.
 */
export const OBJETS_PAS_ENCORE = 'Reconnaître les personnes, les voitures et les animaux : pas encore. L\'œil d\'Odin n\'a pas encore de détecteur d\'objets prêt ; Cyclope détecte les mouvements, zone par zone.';

export const himinbjorg: Module = {
  id: 'himinbjorg', name: 'Cyclope', family: 'Maison',
  what: 'Tes caméras : voir, photographier, détecter les mouvements et enregistrer.',
  does: ['toutes les caméras réseau (RTSP, HTTP) au même endroit', 'photo à la demande', 'détection de mouvement maison, avec sensibilité et heures de surveillance', 'enregistrement d\'un clip à chaque mouvement, gardé N jours', 'alerte avec photo sur ta messagerie ; chaque mouvement peut lancer une scène Midgard ou une automatisation'],
  from: ['Frigate', 'go2rtc', 'Shinobi', 'motionEye', 'ZoneMinder', 'Viseron'], upstream: ['blakeblackshear/frigate', 'AlexxIT/go2rtc'],
  modes: ['Vigie · mouvements', 'Archives · clips'],
  words: ['camera', 'caméra', 'cameras', 'caméras', 'video surveillance', 'vidéosurveillance', 'mouvement', 'rtsp', 'enregistrement', 'clip', 'photo de la camera'],
  actions: [
    { id: 'cameras', label: 'Caméras', what: 'Liste des caméras', read: true, words: ['liste'], run: (ctx) => ({ text: cams(ctx).map((c) => `- ${c.name} · ${masked(c.url)} · mouvement ${c.motion ? 'oui' : 'non'}${c.hours ? ` (${c.hours} h)` : ''}`).join('\n') || 'Aucune caméra.' }) },
    { id: 'ajouter', undo: (i) => ({ action: 'retirer', input: { camera: i.nom }, label: 'caméra retirée' }), label: 'Ajouter une caméra', what: 'Adresse du flux (identifiants dans le coffre : CAMERA_<NOM>=utilisateur:motdepasse)', params: [{ key: 'nom', label: 'Nom', kind: 'text', required: true }, { key: 'adresse', label: 'Flux (rtsp://… ou http://…)', kind: 'text', required: true, prive: true }, { key: 'mouvement', label: 'Détecter les mouvements', kind: 'boolean', default: true }, { key: 'heures', label: 'Heures de surveillance (ex. 22-6, vide = toujours)', kind: 'text', default: '' }], run: (ctx, i) => {
      const url = s(i.adresse).trim(); if (!/^(rtsp|rtsps|http|https):\/\//.test(url)) throw new Error('adresse rtsp:// ou http:// attendue');
      if (/\/\/[^/]*:[^/]*@/.test(url)) throw new Error('ne mets pas le mot de passe dans l\'adresse : range-le dans le coffre (CAMERA_<NOM>)');
      const nom = s(i.nom).replace(/[\u0000-\u001f\u007f]/g, '').trim(); if (!nom || nom.length > 80) throw new Error('donne un nom à la caméra (80 signes au plus)');
      const heures = s(i.heures).trim(); if (heures && !/^\d{1,2}\s*-\s*\d{1,2}$/.test(heures)) throw new Error('heures attendues comme « 22-6 » (vide : toujours)');
      // La même caméra réajoutée (adresse changée) garde ses zones et sa sensibilité.
      const avant = cams(ctx).find((x) => x.name === nom);
      // Deux caméras qui ne diffèrent que par les majuscules ne se distingueraient plus (aperçu, zones, réglages).
      if (!avant && cams(ctx).some((x) => x.name.toLowerCase() === nom.toLowerCase())) throw new Error('une caméra porte déjà ce nom (aux majuscules près) : choisis-en un autre');
      const c: Cam = { name: nom, url, motion: i.mouvement !== false, record: avant?.record ?? true, hours: heures || undefined, sensitivity: avant?.sensitivity ?? 2, ...(avant?.zones?.length ? { zones: avant.zones } : {}) };
      ctx.saveSettings({ cams: [...cams(ctx).filter((x) => x.name !== c.name), c] }); return { text: `📷 ${c.name} ${avant ? 'mise à jour' : 'ajoutée'}.` };
    } },
    { id: 'photo', label: 'Photo', what: 'Prend une photo maintenant', read: true, params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }], words: ['photo', 'montre'], run: async (ctx, i) => { const c = cams(ctx).find((x) => x.name.toLowerCase() === s(i.camera).toLowerCase()); if (!c) throw new Error('caméra inconnue'); const f = await snapshot(ctx, c); return { text: `📸 ${c.name} : photo prise, rangée dans les photos de Cyclope (gardées ${joursGarde(ctx)} jour(s)).`, data: { file: f, ref: refDe('photo', '', basename(f)) } }; } },
    { id: 'enregistrer', label: 'Enregistrer', what: 'Clip de N secondes', params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'secondes', label: 'Secondes', kind: 'number', default: 30 }], run: async (ctx, i) => { const c = cams(ctx).find((x) => x.name.toLowerCase() === s(i.camera).toLowerCase()); if (!c) throw new Error('caméra inconnue'); return { text: `🎞 Clip enregistré.`, data: { file: await clip(ctx, c, Number(i.secondes) || 30) } }; } },
    { id: 'retirer', label: 'Retirer une caméra', what: 'La caméra est oubliée (les clips restent)', params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }], run: (ctx, i) => {
      // Une caméra retirée disparaît aussi du rangement de « Direct » (réajoutée, elle arrive à la fin).
      const g = ctx.settings.grille;
      ctx.saveSettings({ cams: cams(ctx).filter((x) => x.name !== s(i.camera)), ...(Array.isArray(g) ? { grille: g.filter((p) => !(p && typeof p === 'object' && (p as { nom?: unknown }).nom === s(i.camera))) } : {}) });
      arreterNonVoulus(ctx); return { text: 'Caméra retirée.' };
    } },
    { id: 'reglages', label: 'Réglages', what: 'Sensibilité et rétention', params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'sensibilite', label: 'Sensibilité (1 forte à 5 faible)', kind: 'number', default: 2 }, { key: 'jours', label: 'Garder les clips (jours, toutes caméras)', kind: 'number', default: 7 }, { key: 'secondes', label: 'Durée d\'un clip de mouvement (secondes)', kind: 'number', default: 20 }], run: (ctx, i) => { ctx.saveSettings({ cams: cams(ctx).map((x) => (x.name === s(i.camera) ? { ...x, sensitivity: Math.min(5, Math.max(1, Number(i.sensibilite) || 2)) } : x)), keepDays: Number(i.jours) || 7, clipSeconds: Math.min(300, Math.max(5, Number(i.secondes) || 20)) }); return { text: 'Réglages enregistrés.' }; } },
    // ------------------------------------------------ Réglages lus et réglés par la page (propriétaire seul)
    { id: 'reglages_lire', label: 'Lire les réglages', what: 'Les réglages de chaque caméra, la garde et la durée des clips', read: true, quiet: true, quick: false, proprietaireSeul: true, run: (ctx) => {
      const tournent = new Set(etatContinu(ctx.dir).filter((e) => e.tourne).map((e) => e.cam));
      const c = cams(ctx).map((x) => ({ nom: x.name, flux: masked(x.url), mouvement: x.motion, enregistrer: x.record, heures: x.hours ?? '', sensibilite: x.sensitivity, zones: zonesDe(x), continu: x.continu === true, continuTourne: tournent.has(slug(x.name)) }));
      const octets = morceaux(ctx.dir).reduce((t, m) => t + m.octets, 0);
      return { text: `${c.length} caméra(s) · garde ${joursGarde(ctx)} jour(s) · clip de mouvement ${Number(ctx.settings.clipSeconds ?? 20)} s · continu gardé ${joursContinu(ctx)} jour(s)`, data: { cameras: c, jours: joursGarde(ctx), secondes: Number(ctx.settings.clipSeconds ?? 20), continuJours: joursContinu(ctx), plafondGo: plafondGo(ctx), continuOctets: octets, plafondVu: plafondsVus.get(ctx.dir) ?? null, objets: OBJETS_PAS_ENCORE } };
    } },
    { id: 'camera_regler', label: 'Régler une caméra', what: 'Détection, heures surveillées, sensibilité, clip à chaque mouvement', quick: false, proprietaireSeul: true,
      params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'mouvement', label: 'Détecter les mouvements', kind: 'boolean', default: true }, { key: 'heures', label: 'Heures surveillées (ex. 22-6, vide = toujours)', kind: 'text', default: '' }, { key: 'sensibilite', label: 'Sensibilité (1 forte à 5 faible)', kind: 'number', default: 2 }, { key: 'enregistrer', label: 'Garder un clip à chaque mouvement surveillé', kind: 'boolean', default: true }],
      run: (ctx, i) => {
        const c = camDe(ctx, i.camera), h = s(i.heures).trim(); if (h && !/^\d{1,2}\s*-\s*\d{1,2}$/.test(h)) throw new Error('heures attendues comme « 22-6 » (vide : toujours)');
        const n: Cam = { ...c, motion: i.mouvement !== false, hours: h || undefined, sensitivity: Math.min(5, Math.max(1, Math.round(Number(i.sensibilite)) || 2)), record: i.enregistrer !== false };
        ctx.saveSettings({ cams: cams(ctx).map((x) => (x.name === c.name ? n : x)) });
        arreterNonVoulus(ctx);
        return { text: `${c.name} réglée.` };
      } },
    { id: 'garde_regler', label: 'Garde des enregistrements', what: 'Combien de jours garder clips, photos d\'alerte et événements ; durée d\'un clip de mouvement ; garde et place de l\'enregistrement en continu', quick: false, proprietaireSeul: true,
      params: [{ key: 'jours', label: 'Garder (jours, toutes caméras)', kind: 'number', default: 7 }, { key: 'secondes', label: 'Durée d\'un clip de mouvement (secondes)', kind: 'number', default: 20 },
        { key: 'continu_jours', label: 'Garder l\'enregistrement en continu (jours)', kind: 'number', default: JOURS_DEFAUT }, { key: 'plafond_go', label: 'Place au plus pour le continu (Go)', kind: 'number', default: PLAFOND_GO_DEFAUT }],
      run: (ctx, i) => {
        const j = Math.min(365, Math.max(1, Math.round(Number(i.jours)) || 7)), sec = Math.min(300, Math.max(5, Math.round(Number(i.secondes)) || 20));
        // Garde et place du continu : une valeur hors des bornes est REFUSÉE (pas ramenée à 1 : « -20 » tapé par erreur
        // effacerait sinon presque tout le continu à la minute suivante). Rien n'est enregistré dans ce cas.
        const borne = (v: unknown, min: number, max: number, quoi: string, garde: number) => {
          if (v === undefined || v === '') return garde;
          const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${quoi} : entre ${min} et ${max}`);
          return n;
        };
        const cj = borne(i.continu_jours, 1, 365, 'garde du continu (jours)', joursContinu(ctx)), go = borne(i.plafond_go, 1, 10_000, 'place du continu (Go)', plafondGo(ctx));
        const avant = { cj: joursContinu(ctx), go: plafondGo(ctx) }, pris = morceaux(ctx.dir).reduce((t, m) => t + m.octets, 0);
        ctx.saveSettings({ keepDays: j, clipSeconds: sec, continuJours: cj, continuGo: go });
        // Baisser la garde ou la place efface du continu à la minute suivante : c'est dit.
        const efface = [cj < avant.cj ? `l'enregistrement en continu de plus de ${cj} jour(s) sera effacé` : '', go < avant.go && pris > go * 1024 ** 3 ? `les plus anciens morceaux du continu seront effacés pour revenir sous ${go} Go` : ''].filter(Boolean);
        return { text: `Gardés ${j} jour(s) · clip de ${sec} s · continu gardé ${cj} jour(s), ${go} Go au plus.${efface.length ? ` À la minute suivante, ${efface.join(', et ')}.` : ''}` };
      } },
    { id: 'continu_regler', label: 'Enregistrement en continu', what: 'Allume ou éteint l\'enregistrement en continu d\'une caméra (rangé chiffré, gardé selon la garde du continu ; indépendant de la détection)', quick: false, proprietaireSeul: true,
      params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'allume', label: 'Enregistrer en continu', kind: 'boolean', default: true }],
      run: (ctx, i) => {
        const c = camDe(ctx, i.camera), on = i.allume === true;
        ctx.saveSettings({ cams: cams(ctx).map((x) => (x.name === c.name ? { ...x, continu: on } : x)) });
        arreterNonVoulus(ctx);
        return { text: on ? `${c.name} : enregistrement en continu allumé (il démarre dans les 10 secondes, que la détection soit allumée ou non). Gardé ${joursContinu(ctx)} jour(s), ${plafondGo(ctx)} Go au plus.` : `${c.name} : enregistrement en continu éteint (ce qui est déjà enregistré reste jusqu'à la fin de sa garde).` };
      } },
    { id: 'enregistrements', label: 'Enregistrements d\'une journée', what: 'Ce qui est enregistré en continu sur une caméra, un jour donné, et où sont les trous', read: true, quiet: true, quick: false, proprietaireSeul: true,
      params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'jour', label: 'Jour (AAAA-MM-JJ, vide : aujourd\'hui)', kind: 'text', default: '' }],
      run: (ctx, i) => {
        const c = camDe(ctx, i.camera), jour = /^\d{4}-\d{2}-\d{2}$/.test(s(i.jour)) ? s(i.jour) : jourLocal(ctx.now());
        const [y, mo, d] = jour.split('-').map(Number), a = new Date(y, mo - 1, d).getTime(), z = new Date(y, mo - 1, d + 1).getTime(), now = ctx.now().getTime();
        const ms = morceaux(ctx.dir, slug(c.name), [a, z], now), fr = frise(ms, a, Math.min(z, Math.max(a, now)));
        const tourne = etatContinu(ctx.dir).some((e) => e.cam === slug(c.name) && e.tourne);
        return { text: ms.length ? `${c.name} · ${jour} : ${fr.plages.length} plage(s) enregistrée(s), ${fr.trous.length} trou(s).` : `${c.name} · ${jour} : rien d'enregistré en continu.`,
          data: { camera: c.name, jour, debut: a, fin: z, maintenant: now, continu: c.continu === true, detection: c.motion, tourne, plages: fr.plages, trous: fr.trous,
            morceaux: ms.slice(-2000).map((m) => ({ debut: m.debut, fin: m.fin, octets: m.octets, ...(m.enCours ? { enCours: true } : { ref: refDe('seg', m.cam, m.fichier) }) })) } };
      } },
    // ------------------------------------------------ La grille « Direct » : ordre et taille de chaque caméra (propriétaire seul)
    { id: 'grille_lire', label: 'Rangement des caméras', what: 'L\'ordre et la taille de chaque caméra dans « Direct »', read: true, quiet: true, quick: false, proprietaireSeul: true, run: (ctx) => {
      const r = rangement(ctx.settings.grille, cams(ctx).map((c) => c.name));
      return { text: r.places.length ? r.places.map((p, i) => `${i + 1}. ${p.nom} · ${p.taille}`).join('\n') : 'Aucune caméra.', data: { places: r.places, origine: r.origine, tailles: [...TAILLES], tailleOrigine: TAILLE_ORIGINE } };
    } },
    { id: 'grille_ranger', label: 'Ranger les caméras', what: 'Garde l\'ordre et la taille de chaque caméra dans « Direct »', quiet: true, quick: false, proprietaireSeul: true,
      params: [{ key: 'grille', label: 'Rangement ([{"nom":…,"taille":"petite|moyenne|grande|large"}, …])', kind: 'textarea', required: true }],
      run: (ctx, i) => {
        const noms = cams(ctx).map((c) => c.name), places = lireDemande(i.grille, noms);
        ctx.saveSettings({ grille: places });
        const r = rangement(places, noms);
        return { text: `Rangement des caméras gardé (${r.places.length} caméra(s)).`, data: { places: r.places, origine: false, tailles: [...TAILLES], tailleOrigine: TAILLE_ORIGINE } };
      } },
    { id: 'grille_remettre', label: 'Remettre les caméras comme avant', what: 'L\'ordre de la liste des caméras et la taille d\'origine, dans « Direct »', quiet: true, quick: false, proprietaireSeul: true,
      run: (ctx) => {
        ctx.saveSettings({ grille: undefined });
        const r = rangement(undefined, cams(ctx).map((c) => c.name));
        return { text: 'Caméras remises dans l\'ordre et à la taille d\'origine.', data: { places: r.places, origine: true, tailles: [...TAILLES], tailleOrigine: TAILLE_ORIGINE } };
      } },
    // ------------------------------------------------ Zones (propriétaire seul : elles montrent la maison)
    { id: 'zones', label: 'Zones d\'une caméra', what: 'Les zones et les masques dessinés sur l\'image', read: true, quiet: true, quick: false, proprietaireSeul: true, params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }], run: (ctx, i) => {
      const c = camDe(ctx, i.camera), z = zonesDe(c);
      return { text: z.length ? z.map((x) => `- ${x.nom} · ${x.genre === 'masque' ? 'masque (ne compte jamais)' : 'zone'}${x.actif ? '' : ' · éteinte'} · ${x.points.length} points`).join('\n') : `${c.name} : aucune zone, toute l'image compte.`, data: { camera: c.name, zones: z } };
    } },
    { id: 'zone_poser', label: 'Dessiner une zone', what: 'Pose (ou remplace) une zone ou un masque sur l\'image d\'une caméra', quick: false, proprietaireSeul: true,
      params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'nom', label: 'Nom de la zone', kind: 'text', required: true }, { key: 'genre', label: 'Genre', kind: 'select', options: ['zone', 'masque'], default: 'zone' }, { key: 'points', label: 'Points ([[x,y],…] de 0 à 1)', kind: 'textarea', required: true }, { key: 'actif', label: 'Allumée', kind: 'boolean', default: true }],
      run: (ctx, i) => {
        const c = camDe(ctx, i.camera), z = lireZone(i.nom, i.genre, i.points, i.actif), avant = zonesDe(c);
        const autres = avant.filter((x) => x.nom !== z.nom); if (autres.length >= MAX_ZONES) throw new Error(`${MAX_ZONES} zones au plus par caméra`);
        ctx.saveSettings({ cams: cams(ctx).map((x) => (x.name === c.name ? { ...x, zones: [...autres, z] } : x)) });
        return { text: `${z.genre === 'masque' ? 'Masque' : 'Zone'} « ${z.nom} » ${avant.length === autres.length ? 'posé' : 'remplacé'}${z.genre === 'masque' ? '' : 'e'} sur ${c.name}.`, data: { zones: [...autres, z] } };
      } },
    { id: 'zone_retirer', label: 'Retirer une zone', what: 'La zone est oubliée (les événements passés gardent son nom)', quick: false, proprietaireSeul: true,
      params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'nom', label: 'Nom de la zone', kind: 'text', required: true }],
      run: (ctx, i) => {
        const c = camDe(ctx, i.camera), z = zonesDe(c), n = s(i.nom).trim(); if (!z.some((x) => x.nom === n)) throw new Error('zone inconnue');
        ctx.saveSettings({ cams: cams(ctx).map((x) => (x.name === c.name ? { ...x, zones: z.filter((y) => y.nom !== n) } : x)) });
        return { text: `Zone « ${n} » retirée de ${c.name}.` };
      } },
    // ------------------------------------------------ Ligne du temps (propriétaire seul)
    { id: 'evenements', label: 'Événements', what: 'La ligne du temps des mouvements : par caméra, zone, jour, non vus', read: true, quiet: true, quick: false, proprietaireSeul: true,
      params: [{ key: 'camera', label: 'Caméra (vide : toutes)', kind: 'text', default: '' }, { key: 'zone', label: 'Zone (vide : toutes)', kind: 'text', default: '' }, { key: 'jour', label: 'Jour (AAAA-MM-JJ, vide : aujourd\'hui)', kind: 'text', default: '' }, { key: 'non_vus', label: 'Non vus seulement', kind: 'boolean', default: false },
        { key: 'sorte', label: 'Sorte (vide : tout ce qui bouge ; mouvement, personne, animal, vehicule)', kind: 'text', default: '' }],
      run: (ctx, i) => {
        const jour = /^\d{4}-\d{2}-\d{2}$/.test(s(i.jour)) ? s(i.jour) : jourLocal(ctx.now());
        if (journalIllisible(lieu(ctx))) return { ok: false, text: JOURNAL_ILLISIBLE };
        const sorte = s(i.sorte).trim();
        const tout = lireEvenements(lieu(ctx)), duJour = filtrer(tout, { camera: s(i.camera), zone: s(i.zone), jour, nonVus: i.non_vus === true, sorte });
        const jours = [...new Set(tout.map((e) => jourLocal(new Date(e.at))))].slice(0, 60);
        const nonVusParJour = Object.fromEntries(jours.map((j) => [j, tout.filter((e) => !e.vu && jourLocal(new Date(e.at)) === j).length]));
        return { text: duJour.length ? duJour.slice(0, 50).map((e) => `- ${hhmm(e.at)} · ${e.cam}${e.zones.length ? ` (${e.zones.join(', ')})` : ''} · ${e.part} %${e.vu ? '' : ' · non vu'}`).join('\n') : `Aucun événement le ${jour}.`,
          data: { jour, evenements: duJour.slice(0, 500).map((e) => ({ ...e, ...(e.clip ? { ref: refClip(e.cam, e.clip) } : {}) })), parHeure: parHeure(duJour), jours, nonVusParJour, cameras: cams(ctx).map((x) => ({ nom: x.name, zones: zonesDe(x).filter((z) => z.genre === 'zone').map((z) => z.nom) })), objets: OBJETS_PAS_ENCORE,
            sortes: { modele: Boolean(modeleVision()), choix: [...SORTES], pasEncore: modeleVision() ? '' : PAS_ENCORE.sortes } } };
      } },
    { id: 'marquer_vu', label: 'Marquer vu', what: 'Marque des événements vus (ou tous ceux d\'un jour et d\'une caméra)', quiet: true, quick: false, proprietaireSeul: true,
      params: [{ key: 'ids', label: 'Événements (identifiants séparés par des virgules ; vide : tous ceux du filtre)', kind: 'text', default: '' }, { key: 'camera', label: 'Caméra (vide : toutes)', kind: 'text', default: '' }, { key: 'zone', label: 'Zone (vide : toutes)', kind: 'text', default: '' }, { key: 'jour', label: 'Jour (AAAA-MM-JJ, vide : tous)', kind: 'text', default: '' }, { key: 'vu', label: 'Vu', kind: 'boolean', default: true }],
      run: (ctx, i) => {
        const ids = s(i.ids).split(',').map((x) => x.trim()).filter((x) => /^[a-z0-9-]{1,40}$/.test(x)).slice(0, 500);
        const jour = /^\d{4}-\d{2}-\d{2}$/.test(s(i.jour)) ? s(i.jour) : '';
        const n = marquerVus(lieu(ctx), ids, i.vu !== false, (e) => filtrer([e], { camera: s(i.camera), zone: s(i.zone), jour }).length > 0);
        return { text: n ? `${n} événement(s) marqué(s) ${i.vu !== false ? 'vu(s)' : 'non vu(s)'}.` : 'Rien à changer.', data: { n } };
      } },
    // ------------------------------------------------ Reconnaissance (propriétaire seul) : « pas encore » sans le modèle de vision d'Odin
    { id: 'reconnaissance_lire', label: 'Ce que Cyclope reconnaît', what: 'Où en est la reconnaissance : sortes, visages enrôlés, plaques', read: true, quiet: true, quick: false, proprietaireSeul: true, run: (ctx) => {
      const m = Boolean(modeleVision()), v = visagesEnroles(lieu(ctx)), p = plaquesConnues(lieu(ctx));
      return { text: m ? `Modèle de vision branché · ${v.length} personne(s) enrôlée(s) · ${p.length} plaque(s) connue(s).` : `${PAS_ENCORE.visages}\n${PAS_ENCORE.plaques}`,
        data: { modele: m, visages: v, visagesAllumes: visagesAllumes(lieu(ctx)), plaques: p, plaquesVues: [], cameras: cams(ctx).map((x) => x.name), pasEncore: m ? null : PAS_ENCORE } };
    } },
    { id: 'visage_enroler', label: 'Enrôler une personne', what: 'Une personne que tu nommes, d\'accord, seule face à une caméra : son gabarit est rangé chiffré, sur cette machine', quick: false, proprietaireSeul: true,
      params: [{ key: 'nom', label: 'Nom de la personne', kind: 'text', required: true }, { key: 'camera', label: 'Caméra devant laquelle elle se tient', kind: 'text', required: true }, { key: 'accord', label: 'Cette personne est d\'accord pour être reconnue', kind: 'boolean', default: false }],
      run: async (ctx, i) => {
        const c = camDe(ctx, i.camera);
        // Sans modèle : « pas encore », et rien n'est pris (aucune image) ni rangé.
        // Une image PRISE MAINTENANT (jamais celle de l'aperçu gardée en mémoire, qui peut dater de plusieurs minutes et
        // montrer quelqu'un d'autre) ; le fichier de la prise est effacé aussitôt lu.
        const image = async () => {
          const dir = join(ctx.dir, 'apercus'), f = join(dir, `enrolement-${process.pid}-${Date.now()}.jpg`);
          mkdirSync(dir, { recursive: true });
          try { return readFileSync(await snapshot(ctx, c, f)); } finally { rmSync(f, { force: true }); }
        };
        const v = await enrolerVisage(lieu(ctx), { nom: i.nom, accord: i.accord === true, image, maintenant: ctx.now() });
        return { text: `${v.nom} est enrôlée (accord du ${v.accord}).`, data: { visage: v } };
      } },
    { id: 'visage_retirer', label: 'Retirer une personne', what: 'La personne n\'est plus reconnue : son gabarit est effacé', quick: false, proprietaireSeul: true,
      params: [{ key: 'id', label: 'Personne', kind: 'text', required: true }],
      run: (ctx, i) => ({ text: retirerVisage(lieu(ctx), s(i.id)) ? 'Personne retirée : son gabarit est effacé.' : 'Personne inconnue.' }) },
    { id: 'plaque_poser', label: 'Ajouter une plaque connue', what: 'Une plaque que tu nommes (la tienne, celle d\'un proche), rangée chiffrée', quick: false, proprietaireSeul: true,
      params: [{ key: 'plaque', label: 'Plaque', kind: 'text', required: true }, { key: 'nom', label: 'À qui', kind: 'text', required: true }],
      run: (ctx, i) => { const p = poserPlaque(lieu(ctx), i.plaque, i.nom); return { text: `Plaque ${p.plaque} (${p.nom}) ajoutée aux plaques connues.`, data: { plaque: p } }; } },
    { id: 'plaque_retirer', label: 'Retirer une plaque connue', what: 'La plaque est oubliée', quick: false, proprietaireSeul: true,
      params: [{ key: 'plaque', label: 'Plaque', kind: 'text', required: true }],
      run: (ctx, i) => ({ text: retirerPlaque(lieu(ctx), i.plaque) ? 'Plaque retirée.' : 'Plaque inconnue.' }) },
  ],
  view(ctx) {
    const c = cams(ctx), cl = clips(ctx), day = cl.filter((x) => Date.parse(x.at) > ctx.now().getTime() - 86_400_000);
    // Une caméra montre la maison : la ligne du temps et les zones ne passent JAMAIS par la vue. La vue est aussi lue hors
    // de toute session (l'écran de la maison, une tablette « complet », ses cartes « chiffres » et « section ») : elle ne
    // sait pas qui regarde. Le propriétaire les lit dans la page de Cyclope, par des actions « propriétaire seul ».
    const sections: Section[] = [
      { kind: 'table', title: 'Caméras', columns: ['Caméra', 'Flux', 'Mouvement', 'Heures', 'Sensibilité'], empty: 'Ajoute une caméra à droite.', rows: c.map((x) => ({ cells: [x.name, masked(x.url), x.motion ? 'oui' : 'non', x.hours ?? 'toujours', String(x.sensitivity)], actions: [{ action: 'photo', label: 'Photo', input: { camera: x.name } }, { action: 'enregistrer', label: 'Clip 30 s', input: { camera: x.name, secondes: 30 } }] })) },
      { kind: 'table', title: 'Derniers clips', columns: ['Quand', 'Caméra', 'Taille'], empty: 'Aucun clip.', rows: cl.slice(0, 30).map((x) => ({ cells: [x.at.slice(0, 16).replace('T', ' '), x.cam, `${(x.size / 1048576).toFixed(1).replace('.', ',')} Mo`] })) },
    ];
    return {
      subtitle: `${c.length} caméra(s) · ${day.length} clip(s) en 24 h`,
      tabs: ['Vigie · mouvements', 'Archives · clips'],
      kpis: [{ label: 'Caméras', value: String(c.length) }, { label: 'Mouvements 24 h', value: String(day.length), tone: day.length ? 'attention' : 'bon' }, { label: 'Clips gardés', value: String(cl.length) }],
      sections,
      side: [{ kind: 'form', title: 'Ajouter une caméra', action: 'ajouter', submit: 'Ajouter', params: himinbjorg.actions.find((a) => a.id === 'ajouter')?.params ?? [] }],
    };
  },
  start(ctx) {
    brancherCyclope(ctx.dir, ctx.home); // pose la base CYCLOPE_ODIN (les événements, chiffrés)
    rangerClips(ctx); // les provisoires d'un arrêt net effacés, les clips rangés en clair chiffrés
  },
  // Odin s'arrête (ou Cyclope est désactivé) : chaque enregistreur en continu s'arrête, son dernier morceau est fermé.
  stop() { arreterContinu(); },
  watch: { every: 10, async run(ctx) {
    nettoyerApercus(ctx);
    rangerClips(ctx);
    // Une horloge fausse n'efface rien : le verdict est pris à chaque passage (src/valhalla/himinbjorg/horloge.ts).
    const menageOk = horlogeCoherente(ctx);
    await veilleContinu(ctx, menageOk);
    if (!cams(ctx).some((c) => c.motion) || !(await ctx.has('ffmpeg'))) return;
    for (const c of cams(ctx).filter((x) => x.motion && !busy.has(x.name))) {
      busy.add(c.name);
      try {
        const f = await frame(ctx, c), prev = last.get(c.name); last.set(c.name, f);
        if (!prev) continue;
        const seuil = [0, 0.02, 0.04, 0.07, 0.11, 0.16][c.sensitivity] ?? 0.04;
        // Les masques ne comptent jamais ; avec des zones, seul un mouvement DANS une zone est retenu.
        const r = retenu(analyser(prev, f, zonesDe(c)), seuil);
        if (!r.oui) continue;
        const part = r.part, watched = inHours(c.hours, ctx.now());
        // La ligne du temps : chaque mouvement retenu est rangé (chiffré), surveillé ou pas.
        let evt: string | undefined;
        try { evt = ajouterEvenement(lieu(ctx), { cam: c.name, at: ctx.now().toISOString(), part: Math.round(part * 100), zones: r.zones, surveille: watched }).id; }
        catch { ctx.alert({ level: 'moyenne', title: 'Cyclope : journal des événements illisible', detail: JOURNAL_ILLISIBLE, key: 'cyclope:journal' }); } // l'alerte du mouvement part quand même
        const ou = r.zones.length ? ` (${r.zones.join(', ')})` : '';
        // Aux heures surveillées : une photo part avec l'alerte, puis un clip est gardé.
        const photo = watched ? await snapshot(ctx, c).catch(() => undefined) : undefined;
        ctx.emit('mouvement', { caméra: c.name, part: Math.round(part * 100), surveillé: watched, ...(r.zones.length ? { zones: r.zones } : {}), ...(photo ? { photo } : {}) });
        if (!watched) continue;
        ctx.alert({ level: 'haute', title: `Mouvement : ${c.name}${ou}`, detail: `${Math.round(part * 100)} % ${r.zones.length ? 'de la zone' : 'de l\'image'} a changé`, key: `mvt:${c.name}`, ...(photo ? { photo, data: { photo } } : {}) });
        if (c.record) void clip(ctx, c, Number(ctx.settings.clipSeconds ?? 20)).then((file) => { ctx.emit('clip', { caméra: c.name, fichier: file }); if (evt) try { poserClip(lieu(ctx), evt, basename(file)); } catch { /* journal illisible */ } }).catch(() => undefined);
      } catch (e) { ctx.alert({ level: 'moyenne', title: `Caméra ${c.name} injoignable`, detail: (e as Error).message, key: `cam:${c.name}` }); }
      finally { busy.delete(c.name); }
    }
    // Rétention des clips, des photos d'alerte et des événements — seulement avec une horloge cohérente.
    if (!menageOk) return;
    const keep = joursGarde(ctx) * 86_400_000;
    try { menageEvenements(lieu(ctx), ctx.now().getTime(), keep); } catch { /* journal illisible : rien n'est effacé */ }
    for (const x of clips(ctx)) if (ctx.now().getTime() - Date.parse(x.at) > keep) rmSync(x.file, { force: true });
    const shots = join(ctx.dir, 'photos');
    if (existsSync(shots)) for (const f of readdirSync(shots)) { const p = join(shots, f); if (ctx.now().getTime() - statSync(p).mtimeMs > keep) rmSync(p, { force: true }); }
  } },
};

/** Combien de jours le continu est gardé (sa réponse du 01/12 : 7 par défaut), et sa place au plus. */
const joursContinu = (ctx: ModCtx) => Math.min(365, Math.max(1, Number(ctx.settings.continuJours ?? JOURS_DEFAUT) || JOURS_DEFAUT));
const plafondGo = (ctx: ModCtx) => Math.min(10_000, Math.max(1, Number(ctx.settings.continuGo ?? PLAFOND_GO_DEFAUT) || PLAFOND_GO_DEFAUT));
/** Une référence de lecture signée (la page la donne au lecteur ; la route la vérifie). */
const refDe = (k: 'seg' | 'clip' | 'photo', cam: string, f: string): string | undefined => { try { return signerRef({ k, cam, f }); } catch { return undefined; } };
const refClip = (cam: string, f: string) => refDe('clip', slug(cam), f);
/**
 * Les caméras où le continu doit tourner : celles où il l'a allumé, détection allumée OU éteinte (sa réponse du 01/12 :
 * « Oui, même détection éteinte » : deux interrupteurs séparés). Retirer la caméra, ou l'arrêt d'Odin, arrête tout.
 */
const voulusContinu = (ctx: ModCtx) => cams(ctx).filter((c) => c.continu === true).map((c) => ({ cam: slug(c.name), nom: c.name, url: withCreds(c) }));
/** Masque ce qui sort de ffmpeg (adresses, identifiants du coffre) avant une alerte. */
const masquerSortie = (t: string) => masked(t.replace(/\b\w+:\/\/\S+/g, '(adresse)'));
const lieuContinu = (ctx: ModCtx) => ({ home: ctx.home, dir: ctx.dir, now: () => ctx.now().getTime(), masquer: masquerSortie, alerte: (title: string, detail: string, key: string) => ctx.alert({ level: 'moyenne', title, detail, key }) });
/** Arrête tout de suite les enregistreurs qui ne sont plus voulus (caméra retirée, continu ou détection éteints). */
const arreterNonVoulus = (ctx: ModCtx) => arreterSauf(ctx.dir, new Set(voulusContinu(ctx).map((x) => x.cam)));
const dernierMenageContinu = new Map<string, number>();
/** Le plafond atteint la dernière fois (pour la page) : quand, combien de morceaux partis. */
const plafondsVus = new Map<string, { at: string; partis: number }>();
async function veilleContinu(ctx: ModCtx, menageOk: boolean): Promise<void> {
  const voulus = voulusContinu(ctx), l = lieuContinu(ctx);
  if (voulus.length && !(await ctx.has('ffmpeg'))) { arreterSauf(ctx.dir, new Set()); ctx.alert({ level: 'moyenne', title: 'Cyclope : enregistrement en continu impossible', detail: 'L\'outil vidéo d\'Odin (ffmpeg) est absent de cette machine.', key: 'cyclope:continu:outil' }); }
  else assurerContinu(l, voulus);
  // Le ménage du continu : au plus une fois par minute.
  const t = Date.now(); if (t - (dernierMenageContinu.get(ctx.dir) ?? 0) < 60_000) return;
  dernierMenageContinu.set(ctx.dir, t);
  try {
    const go = plafondGo(ctx), b = menageContinu(ctx.dir, { maintenant: ctx.now().getTime(), gardeMs: joursContinu(ctx) * 86_400_000, parAge: menageOk, plafondOctets: go * 1024 ** 3 });
    if (b.plafond) {
      plafondsVus.set(ctx.dir, { at: ctx.now().toISOString(), partis: b.plafond });
      ctx.alert({ level: 'moyenne', title: 'Cyclope : la place du continu est pleine', detail: `Le plafond de ${go} Go est atteint : ${b.plafond} morceau(x) d'enregistrement, parmi les plus anciens, ont été effacés pour faire de la place. Monte le plafond ou baisse la garde dans les réglages de Cyclope.`, key: 'cyclope:plafond' });
    }
  } catch { /* disque illisible : réessayé à la minute suivante */ }
}
/** (essais) le ménage du continu repasse au prochain tour. */
export function oublierMenageContinu(): void { dernierMenageContinu.clear(); plafondsVus.clear(); }

export const JOURNAL_ILLISIBLE = 'Le journal des événements de Cyclope ne se relit pas avec la clé de cette machine : il n\'est pas écrasé, et les nouveaux mouvements ne s\'y rangent pas tant qu\'il ne se relit pas (l\'alerte de chaque mouvement part quand même).';
/**
 * Le ménage peut-il se faire à ce passage ? L'heure recule, ou avance de plus de deux jours d'un coup : non, une alerte
 * le dit, et le ménage attend 24 heures d'heure cohérente.
 */
export function horlogeCoherente(ctx: ModCtx): boolean {
  if (!horloges.has(ctx.dir)) horloges.set(ctx.dir, lireEtat(ctx.settings.horloge));
  const v = verdict(horloges.get(ctx.dir), ctx.now().getTime());
  horloges.set(ctx.dir, v.etat);
  if (v.ecrire) ctx.saveSettings({ horloge: v.etat });
  if (v.saut) ctx.alert({ level: 'moyenne', title: 'Cyclope : l\'heure de la machine a sauté', detail: `L'heure a ${v.saut === 'recul' ? 'reculé' : 'avancé de plus de deux jours d\'un coup'} (horloge fausse ou long arrêt). Rien n'est effacé : le ménage des clips, des photos d'alerte et des événements reprendra après 24 heures d'heure cohérente.`, key: 'cyclope:horloge' });
  return v.menage;
}
/** (essais) oublie l'état de l'horloge gardé en mémoire. */
export function oublierHorloges(): void { horloges.clear(); }

/** Les caméras (noms seulement, jamais leurs adresses) pour l'écran de la maison. */
export const cameraNames = (ctx: ModCtx) => cams(ctx).map((c) => c.name);
/**
 * Un aperçu d'une caméra, rendu en mémoire (au plus une prise toutes les 4 s par caméra). Sa réponse du 27/11 :
 * « Oui, efface-la » — l'image n'est pas gardée : le fichier de la prise est effacé dès qu'il est lu, réussite ou
 * échec, et le dossier des aperçus ne part pas dans la sauvegarde (src/backup.ts).
 */
const previews = new Map<string, { at: number; p: Promise<Buffer>; fini: boolean }>();
/** La dernière image réussie de chaque caméra, EN MÉMOIRE seulement (jamais sur le disque) : rendue quand le plafond est atteint. */
const dernieres = new Map<string, Buffer>();
let prise = 0;
/** Au plus tant de prises d'aperçu en même temps, toutes caméras et tous écrans confondus. */
export const PRISES_MAX = 2;
let enCours = 0;
const file: Array<() => void> = [];
const liberer = () => { enCours--; const f = file.shift(); if (f) f(); };
const place = () => new Promise<void>((ok) => { if (enCours < PRISES_MAX) { enCours++; ok(); } else file.push(() => { enCours++; ok(); }); });
export function preview(ctx: ModCtx, name: string): Promise<Buffer> {
  let c: Cam; try { c = camDe(ctx, name); } catch (e) { return Promise.reject(e); }
  const k = slug(c.name), old = previews.get(k);
  // Une seule prise à la fois par caméra : une demande pendant une prise reçoit la même ; une image de moins de 4 s aussi.
  if (old && (!old.fini || Date.now() - old.at < 4000)) return old.p;
  // Le plafond est atteint : la dernière image connue (en mémoire) si elle existe, sinon la demande attend son tour.
  const d = dernieres.get(k); if (enCours >= PRISES_MAX && d) return Promise.resolve(d);
  const p = place().then(async () => {
    const dir = join(ctx.dir, 'apercus');
    // Un fichier par prise : deux prises de la même caméra ne s'écrivent jamais l'une sur l'autre.
    const f = join(dir, `${k}-${process.pid}-${++prise}.jpg`);
    try { mkdirSync(dir, { recursive: true }); return readFileSync(await snapshot(ctx, c, f)); }
    finally { rmSync(f, { force: true }); liberer(); }
  });
  const e = { at: Date.now(), p, fini: false };
  previews.set(k, e);
  p.then((b) => { dernieres.set(k, b); e.fini = true; e.at = Date.now(); }, () => { if (previews.get(k) === e) previews.delete(k); });
  return p;
}
/** (essais) combien de prises d'aperçu tournent, et combien attendent. */
export const prisesEnCours = () => ({ enCours, attente: file.length });
/** Efface ce qui reste dans le dossier des aperçus (une prise coupée par un arrêt, ou l'image gardée avant le 27/11). Une prise en cours (moins d'une minute) n'est pas touchée. */
export function nettoyerApercus(ctx: ModCtx, maintenant = Date.now()): void {
  const dir = join(ctx.dir, 'apercus'); if (!existsSync(dir)) return;
  try {
    for (const x of readdirSync(dir)) {
      const p = join(dir, x);
      try { const st = statSync(p); if (st.isFile() && maintenant - st.mtimeMs > 60_000) rmSync(p, { force: true }); } catch { /* déjà parti */ }
    }
  } catch { /* dossier illisible : réessayé au tour suivant */ }
}
