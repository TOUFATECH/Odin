// Cyclope — lire un clip dans la page (sa réponse du 01/12 : « Oui, montre-la d'abord »).
// GET /api/cyclope/lecture?ref=<référence signée> : rend une vidéo (morceau du continu, déchiffré à la volée ; clip de
// mouvement) ou une photo prise, pour le lecteur de la page. AU PROPRIÉTAIRE SEUL, en personne, dans sa session :
//   - `o.proprietaire` est décidé par le serveur (src/web/server.ts) ; faux = refus 403, sans rien lire ;
//   - la référence est signée par Odin et ne vient que d'une action « propriétaire seul » (deux heures, perdue au
//     redémarrage) : un nom de fichier deviné ne marche pas ; elle ne porte que des noms vérifiés, et le chemin final
//     est revérifié dans le dossier de Cyclope (aucun lien symbolique suivi) ;
//   - plages d'octets (« Range ») pour avancer dans la vidéo ; le clair n'est jamais écrit sur le disque ;
//   - la réponse n'est jamais gardée par le navigateur ni interprétée comme une page.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, lstatSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import type { ModCtx } from '../types.ts';
import { cleVideos, lirePlage, lireRef, tailleClaire, type RefLecture } from './coffre-video.ts';
import { RACINE } from './continu.ts';

export interface OptionsLecture {
  /** la demande vient-elle du propriétaire en personne (sa session, pas un membre, pas une clé, pas une tablette) ? */
  proprietaire: boolean;
  /** le contexte de Cyclope (défaut : celui des applis démarrées) */
  ctx?: () => ModCtx | undefined;
}
/** Toute réponse de cette route le dit : la page sait ainsi que la lecture est branchée (sinon elle l'écrit, sans bouton mort). */
export const ENTETE_BRANCHEE = 'x-cyclope-lecture';
const json = (res: ServerResponse, code: number, corps: unknown) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', [ENTETE_BRANCHEE]: '1' }); res.end(JSON.stringify(corps)); };

/** Le fichier qu'une référence désigne, revérifié dans le dossier de Cyclope ; undefined s'il n'y est pas. */
export function fichierDe(dir: string, r: RefLecture): string | undefined {
  const sous = r.k === 'seg' ? RACINE : r.k === 'clip' ? 'clips' : 'photos';
  const racine = resolve(dir, sous);
  // Un clip de mouvement est rangé chiffré (« ….mp4.cys ») ; un clip rangé avant (« ….mp4 », en clair) se lit tel quel
  // tant que la veille ne l'a pas encore chiffré. Une référence donnée avant le chiffrement trouve le fichier chiffré.
  const noms = r.k === 'clip' && !r.f.endsWith('.cys') ? [`${r.f}.cys`, r.f] : [r.f];
  for (const nom of noms) {
    const f = resolve(racine, ...(r.cam ? [r.cam] : []), nom);
    if (!f.startsWith(racine + sep)) return undefined;
    try {
      const st = lstatSync(f); if (!st.isFile() || st.isSymbolicLink()) continue;
      // Le dossier lui-même n'est pas un lien qui mène ailleurs.
      if (!realpathSync(f).startsWith(realpathSync(racine) + sep)) return undefined;
    } catch { continue; }
    return f;
  }
  return undefined;
}
/**
 * Une demande venue d'une autre origine (une autre page, un autre site, le port d'une autre appli) : refusée. Le lecteur
 * de la page d'Odin envoie « same-origin » (ou rien) ; une adresse tapée à la main envoie « none ».
 */
export function autreOrigine(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site'];
  if (typeof site === 'string' && site && site !== 'same-origin' && site !== 'none') return true;
  const o = req.headers.origin;
  if (typeof o !== 'string' || !o) return false;
  try { return new URL(o).host !== String(req.headers.host ?? ''); } catch { return true; }
}
/** « bytes=a-b » → [début, fin] compris dans [0, taille-1] ; undefined : pas de plage ; null : plage impossible. */
export function plage(h: unknown, taille: number): [number, number] | undefined | null {
  if (typeof h !== 'string' || !h) return undefined;
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(h.trim()); if (!m || (!m[1] && !m[2])) return null;
  let a: number, z: number;
  if (!m[1]) { const n = Number(m[2]); if (!n) return null; a = Math.max(0, taille - n); z = taille - 1; }
  else { a = Number(m[1]); z = m[2] ? Math.min(Number(m[2]), taille - 1) : taille - 1; }
  return a > z || a >= taille ? null : [a, z];
}

export async function lectureCyclope(req: IncomingMessage, res: ServerResponse, url: URL, o: OptionsLecture): Promise<boolean> {
  if (url.pathname !== '/api/cyclope/lecture') return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' }); res.end(); return true; }
  // Rien n'est lu (ni référence, ni fichier, ni clé) avant de savoir que c'est lui.
  if (!o.proprietaire || autreOrigine(req)) { json(res, 403, { ok: false, error: 'réservé au propriétaire, dans sa session' }); return true; }
  // La sonde de la page (« la lecture est-elle branchée ? ») : rien n'est lu.
  if (url.searchParams.has('sonde')) { res.writeHead(204, { [ENTETE_BRANCHEE]: '1', 'cache-control': 'no-store' }); res.end(); return true; }
  const r = lireRef(url.searchParams.get('ref'));
  const ctx = o.ctx ? o.ctx() : (await import('../odin.ts')).valhallaOf()?.ctx('himinbjorg');
  const f = r && ctx ? fichierDe(ctx.dir, r) : undefined;
  if (!r || !ctx || !f) { json(res, 404, { ok: false, error: 'vidéo introuvable (ou lien trop ancien : rouvre la liste)' }); return true; }
  try {
    const chiffre = r.k === 'seg' || f.endsWith('.cys'), cle = chiffre ? cleVideos(ctx.home, ctx.dir) : undefined;
    const taille = chiffre ? tailleClaire(f) : lstatSync(f).size;
    const p = plage(req.headers.range, taille);
    const base = { [ENTETE_BRANCHEE]: '1', 'content-type': r.k === 'photo' ? 'image/jpeg' : 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox', 'content-disposition': 'inline', 'cross-origin-resource-policy': 'same-origin' };
    if (p === null) { res.writeHead(416, { ...base, 'content-range': `bytes */${taille}` }); res.end(); return true; }
    const [a, z] = p ?? [0, taille - 1];
    // Le premier morceau est déchiffré AVANT de répondre : une vidéo abîmée ou coupée est refusée sans un octet envoyé.
    const it = chiffre && taille > 0 && req.method !== 'HEAD' ? lirePlage(f, cle!, a, z) : undefined;
    let premier = it?.next();
    res.writeHead(p ? 206 : 200, { ...base, 'content-length': String(Math.max(0, z - a + 1)), ...(p ? { 'content-range': `bytes ${a}-${z}/${taille}` } : {}) });
    if (req.method === 'HEAD' || taille === 0) { res.end(); return true; }
    // `pipeline` et non `pipe` : quand le lecteur abandonne la demande (il le fait souvent en avançant dans la vidéo), le
    // fichier est fermé tout de suite (avec `pipe`, il resterait ouvert).
    if (!chiffre) { pipeline(createReadStream(f, { start: a, end: z }), res, () => undefined); return true; }
    // Déchiffré bloc par bloc, en suivant le rythme du navigateur (rien n'est gardé en mémoire au-delà d'un bloc d'avance).
    if (!it) { res.end(); return true; }
    const suite = () => {
      try {
        for (;;) {
          const n = premier ?? it.next(); premier = undefined; if (n.done) { res.end(); return; }
          if (!res.write(n.value)) { res.once('drain', suite); return; }
        }
      } catch { res.destroy(); }
    };
    res.on('close', () => { try { it.return(undefined); } catch { /* déjà fini */ } });
    suite();
  } catch { if (!res.headersSent) json(res, 404, { ok: false, error: 'vidéo illisible' }); else res.destroy(); }
  return true;
}
/**
 * Le propriétaire EN PERSONNE (la règle que la ligne de src/web/server.ts applique) : sa session (pas celle d'un membre),
 * sans clé d'accès dans la demande, sur le port de l'interface ou sur le port direct de Cyclope seulement. Une tablette
 * (« maison » ou « complet ») n'a pas de session hors de l'écran de la maison : refusée ; une automatisation ne passe
 * jamais par cette route.
 */
export const proprietaireEnPersonne = (o: { session: boolean; membre: boolean; cle: boolean; direct?: string }): boolean =>
  o.session && !o.membre && !o.cle && (!o.direct || o.direct === 'himinbjorg');
/** Le chemin du dossier des morceaux d'une caméra (essais et module). */
export const dossierContinu = (dir: string, cam: string) => join(dir, RACINE, cam);
