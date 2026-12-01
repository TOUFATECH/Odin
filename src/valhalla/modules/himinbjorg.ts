// Cyclope — les caméras : flux RTSP/HTTP lus avec ffmpeg, photo à la demande, détection de
// mouvement maison (comparaison d'images réduites), enregistrement de clips, rétention, zones de nuit
// (alerte seulement aux heures choisies). Chaque mouvement est un événement (Midgard, Talos).

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ModCtx, Module, Section } from '../types.ts';
import { analyser, lireZone, retenu, zonesDe, MAX_ZONES, type Zone } from '../himinbjorg/zones.ts';
import { ajouterEvenement, brancherCyclope, filtrer, journalIllisible, jourLocal, lireEvenements, marquerVus, menageEvenements, parHeure, poserClip } from '../himinbjorg/evenements.ts';
import { lireEtat, verdict, type EtatHorloge } from '../himinbjorg/horloge.ts';
import { Redactor } from '../../heimdall/redact.ts';

export interface Cam { name: string; url: string; motion: boolean; record: boolean; hours?: string; sensitivity: number;
  /** zones et masques dessinés sur l'image (src/valhalla/himinbjorg/zones.ts) */
  zones?: Zone[] }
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
  return cred && !/\/\/[^/]*@/.test(c.url) ? c.url.replace('//', `//${cred.split(':').map(encodeURIComponent).join(':')}@`) : c.url;
}
const slug = (n: string) => n.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'camera';
/** Raison lisible d'un échec de ffmpeg, sans jamais laisser passer l'adresse avec ses identifiants. */
export function why(err: string): string {
  const l = err.split('\n').map((x) => x.trim()).filter(Boolean).pop() ?? '';
  const m = /401|Unauthorized/i.test(err) ? 'identifiants refusés par la caméra' : /Connection refused|No route to host|timed out|Network is unreachable/i.test(err) ? 'caméra injoignable' : /404|Not Found/i.test(err) ? 'flux introuvable à cette adresse' : l.replace(/\b\w+:\/\/\S+/g, '(adresse)').slice(0, 120);
  return m ? ` (${m})` : '';
}
const input = (u: string) => (u.startsWith('rtsp') ? ['-rtsp_transport', 'tcp', '-i', u] : ['-i', u]);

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
  const grab = (fast: boolean) => ctx.run('sh', ['-c', 'ffmpeg -nostdin -loglevel error "$@" -frames:v 1 -vf scale=64:36,format=gray -f rawvideo - | base64 -w0', 'ffmpeg', ...(fast ? FAST : []), ...input(withCreds(c))], { timeoutMs: 15_000 });
  let r = await grab(true);
  // Certaines caméras ne donnent pas assez d'informations en lecture rapide : on réessaie normalement.
  if (r.code !== 0 || r.out.trim().length < 100) r = await grab(false);
  if (r.code !== 0 || !r.out.trim()) throw new Error(`${c.name} : flux illisible${why(r.err)}`);
  return Buffer.from(r.out.trim(), 'base64');
}
async function snapshot(ctx: ModCtx, c: Cam, file?: string): Promise<string> {
  const dir = join(ctx.dir, 'photos'); mkdirSync(dir, { recursive: true });
  const f = file ?? join(dir, `${slug(c.name)}-${ctx.now().toISOString().replace(/[:.]/g, '-')}.jpg`);
  const shot = (fast: boolean) => ctx.run('ffmpeg', ['-nostdin', '-loglevel', 'error', ...(fast ? FAST : []), ...input(withCreds(c)), '-frames:v', '1', '-q:v', '3', '-y', f], { timeoutMs: 20_000 });
  let r = await shot(true);
  if (r.code !== 0 || !existsSync(f)) r = await shot(false);
  if (r.code !== 0) throw new Error(`${c.name} : photo impossible${why(r.err)}`);
  return f;
}
async function clip(ctx: ModCtx, c: Cam, sec: number): Promise<string> {
  const dir = join(ctx.dir, 'clips', slug(c.name)); mkdirSync(dir, { recursive: true });
  const f = join(dir, `${ctx.now().toISOString().replace(/[:.]/g, '-')}.mp4`);
  const r = await ctx.run('ffmpeg', ['-nostdin', '-loglevel', 'error', ...input(withCreds(c)), '-t', String(Math.min(Math.max(sec, 5), 300)), '-c', 'copy', '-movflags', '+faststart', '-y', f], { timeoutMs: (sec + 30) * 1000 });
  if (r.code !== 0) throw new Error(`${c.name} : enregistrement impossible${why(r.err)}`);
  return f;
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
    { id: 'photo', label: 'Photo', what: 'Prend une photo maintenant', read: true, params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }], words: ['photo', 'montre'], run: async (ctx, i) => { const c = cams(ctx).find((x) => x.name.toLowerCase() === s(i.camera).toLowerCase()); if (!c) throw new Error('caméra inconnue'); const f = await snapshot(ctx, c); return { text: `📸 ${c.name} : photo prise, rangée dans les photos de Cyclope (gardées ${joursGarde(ctx)} jour(s)).`, data: { file: f } }; } },
    { id: 'enregistrer', label: 'Enregistrer', what: 'Clip de N secondes', params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'secondes', label: 'Secondes', kind: 'number', default: 30 }], run: async (ctx, i) => { const c = cams(ctx).find((x) => x.name.toLowerCase() === s(i.camera).toLowerCase()); if (!c) throw new Error('caméra inconnue'); return { text: `🎞 Clip enregistré.`, data: { file: await clip(ctx, c, Number(i.secondes) || 30) } }; } },
    { id: 'retirer', label: 'Retirer une caméra', what: 'La caméra est oubliée (les clips restent)', params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }], run: (ctx, i) => { ctx.saveSettings({ cams: cams(ctx).filter((x) => x.name !== s(i.camera)) }); return { text: 'Caméra retirée.' }; } },
    { id: 'reglages', label: 'Réglages', what: 'Sensibilité et rétention', params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'sensibilite', label: 'Sensibilité (1 forte à 5 faible)', kind: 'number', default: 2 }, { key: 'jours', label: 'Garder les clips (jours, toutes caméras)', kind: 'number', default: 7 }, { key: 'secondes', label: 'Durée d\'un clip de mouvement (secondes)', kind: 'number', default: 20 }], run: (ctx, i) => { ctx.saveSettings({ cams: cams(ctx).map((x) => (x.name === s(i.camera) ? { ...x, sensitivity: Math.min(5, Math.max(1, Number(i.sensibilite) || 2)) } : x)), keepDays: Number(i.jours) || 7, clipSeconds: Math.min(300, Math.max(5, Number(i.secondes) || 20)) }); return { text: 'Réglages enregistrés.' }; } },
    // ------------------------------------------------ Réglages lus et réglés par la page (propriétaire seul)
    { id: 'reglages_lire', label: 'Lire les réglages', what: 'Les réglages de chaque caméra, la garde et la durée des clips', read: true, quiet: true, quick: false, proprietaireSeul: true, run: (ctx) => {
      const c = cams(ctx).map((x) => ({ nom: x.name, flux: masked(x.url), mouvement: x.motion, enregistrer: x.record, heures: x.hours ?? '', sensibilite: x.sensitivity, zones: zonesDe(x) }));
      return { text: `${c.length} caméra(s) · garde ${joursGarde(ctx)} jour(s) · clip de mouvement ${Number(ctx.settings.clipSeconds ?? 20)} s`, data: { cameras: c, jours: joursGarde(ctx), secondes: Number(ctx.settings.clipSeconds ?? 20), objets: OBJETS_PAS_ENCORE } };
    } },
    { id: 'camera_regler', label: 'Régler une caméra', what: 'Détection, heures surveillées, sensibilité, clip à chaque mouvement', quick: false, proprietaireSeul: true,
      params: [{ key: 'camera', label: 'Caméra', kind: 'text', required: true }, { key: 'mouvement', label: 'Détecter les mouvements', kind: 'boolean', default: true }, { key: 'heures', label: 'Heures surveillées (ex. 22-6, vide = toujours)', kind: 'text', default: '' }, { key: 'sensibilite', label: 'Sensibilité (1 forte à 5 faible)', kind: 'number', default: 2 }, { key: 'enregistrer', label: 'Garder un clip à chaque mouvement surveillé', kind: 'boolean', default: true }],
      run: (ctx, i) => {
        const c = camDe(ctx, i.camera), h = s(i.heures).trim(); if (h && !/^\d{1,2}\s*-\s*\d{1,2}$/.test(h)) throw new Error('heures attendues comme « 22-6 » (vide : toujours)');
        const n: Cam = { ...c, motion: i.mouvement !== false, hours: h || undefined, sensitivity: Math.min(5, Math.max(1, Math.round(Number(i.sensibilite)) || 2)), record: i.enregistrer !== false };
        ctx.saveSettings({ cams: cams(ctx).map((x) => (x.name === c.name ? n : x)) });
        return { text: `${c.name} réglée.` };
      } },
    { id: 'garde_regler', label: 'Garde des enregistrements', what: 'Combien de jours garder clips, photos d\'alerte et événements ; durée d\'un clip de mouvement', quick: false, proprietaireSeul: true,
      params: [{ key: 'jours', label: 'Garder (jours, toutes caméras)', kind: 'number', default: 7 }, { key: 'secondes', label: 'Durée d\'un clip de mouvement (secondes)', kind: 'number', default: 20 }],
      run: (ctx, i) => {
        const j = Math.min(365, Math.max(1, Math.round(Number(i.jours)) || 7)), sec = Math.min(300, Math.max(5, Math.round(Number(i.secondes)) || 20));
        ctx.saveSettings({ keepDays: j, clipSeconds: sec });
        return { text: `Gardés ${j} jour(s) · clip de ${sec} s.` };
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
      params: [{ key: 'camera', label: 'Caméra (vide : toutes)', kind: 'text', default: '' }, { key: 'zone', label: 'Zone (vide : toutes)', kind: 'text', default: '' }, { key: 'jour', label: 'Jour (AAAA-MM-JJ, vide : aujourd\'hui)', kind: 'text', default: '' }, { key: 'non_vus', label: 'Non vus seulement', kind: 'boolean', default: false }],
      run: (ctx, i) => {
        const jour = /^\d{4}-\d{2}-\d{2}$/.test(s(i.jour)) ? s(i.jour) : jourLocal(ctx.now());
        if (journalIllisible(lieu(ctx))) return { ok: false, text: JOURNAL_ILLISIBLE };
        const tout = lireEvenements(lieu(ctx)), duJour = filtrer(tout, { camera: s(i.camera), zone: s(i.zone), jour, nonVus: i.non_vus === true });
        const jours = [...new Set(tout.map((e) => jourLocal(new Date(e.at))))].slice(0, 60);
        const nonVusParJour = Object.fromEntries(jours.map((j) => [j, tout.filter((e) => !e.vu && jourLocal(new Date(e.at)) === j).length]));
        return { text: duJour.length ? duJour.slice(0, 50).map((e) => `- ${hhmm(e.at)} · ${e.cam}${e.zones.length ? ` (${e.zones.join(', ')})` : ''} · ${e.part} %${e.vu ? '' : ' · non vu'}`).join('\n') : `Aucun événement le ${jour}.`,
          data: { jour, evenements: duJour.slice(0, 500), parHeure: parHeure(duJour), jours, nonVusParJour, cameras: cams(ctx).map((x) => ({ nom: x.name, zones: zonesDe(x).filter((z) => z.genre === 'zone').map((z) => z.nom) })), objets: OBJETS_PAS_ENCORE } };
      } },
    { id: 'marquer_vu', label: 'Marquer vu', what: 'Marque des événements vus (ou tous ceux d\'un jour et d\'une caméra)', quiet: true, quick: false, proprietaireSeul: true,
      params: [{ key: 'ids', label: 'Événements (identifiants séparés par des virgules ; vide : tous ceux du filtre)', kind: 'text', default: '' }, { key: 'camera', label: 'Caméra (vide : toutes)', kind: 'text', default: '' }, { key: 'zone', label: 'Zone (vide : toutes)', kind: 'text', default: '' }, { key: 'jour', label: 'Jour (AAAA-MM-JJ, vide : tous)', kind: 'text', default: '' }, { key: 'vu', label: 'Vu', kind: 'boolean', default: true }],
      run: (ctx, i) => {
        const ids = s(i.ids).split(',').map((x) => x.trim()).filter((x) => /^[a-z0-9-]{1,40}$/.test(x)).slice(0, 500);
        const jour = /^\d{4}-\d{2}-\d{2}$/.test(s(i.jour)) ? s(i.jour) : '';
        const n = marquerVus(lieu(ctx), ids, i.vu !== false, (e) => filtrer([e], { camera: s(i.camera), zone: s(i.zone), jour }).length > 0);
        return { text: n ? `${n} événement(s) marqué(s) ${i.vu !== false ? 'vu(s)' : 'non vu(s)'}.` : 'Rien à changer.', data: { n } };
      } },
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
  start(ctx) { brancherCyclope(ctx.dir, ctx.home); }, // pose la base CYCLOPE_ODIN (les événements, chiffrés)
  watch: { every: 10, async run(ctx) {
    nettoyerApercus(ctx);
    // Une horloge fausse n'efface rien : le verdict est pris à chaque passage (src/valhalla/himinbjorg/horloge.ts).
    const menageOk = horlogeCoherente(ctx);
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
