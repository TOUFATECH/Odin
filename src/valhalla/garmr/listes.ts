// Cerbère : les listes d'adresses à bloquer au pare-feu d'Odin (réponse du propriétaire du 01/12 : « Listes dangereuses
// + pays », « les listes sont téléchargées seulement quand tu le demandes » ; puis « crée-la, une version à moi » :
// les réseaux dangereux sont SA liste, « Ma liste », faite par son Odin, rien de téléchargé : `ma-liste.ts`).
//
// - Ici, une liste FERMÉE de sources publiques, aux adresses écrites ici ; rien d'autre n'est jamais téléchargé.
// - Télécharger = une sortie vers Internet : seulement l'action du propriétaire (jamais au démarrage, par la veille, une
//   automatisation ou une relance). https seul, certificat vérifié, redirection refusée, rien d'Odin envoyé (ni cookie,
//   ni jeton, ni adresse de la maison) ; taille et délai tenus PENDANT la lecture. Le contenu est une donnée : seules
//   des plages de nombres en sont tirées, puis réécrites par Odin.
// - La nouvelle version ne remplace l'ancienne que si elle se lit en entier et garde au moins un réseau ; ce qui est
//   écarté est compté et dit.
// - Télécharger ne bloque rien. Bloquer (garmr.ts, avec l'accord du propriétaire) copie la version téléchargée à part :
//   une liste retéléchargée ne change pas ce qui est déjà bloqué.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ipNum, PLUS_GRAND, trier, type Plage } from './reseaux.ts';

export type FormatListe = 'registres';
export interface SourceListe {
  id: string; nom: string; quoi: string; genre: 'pays';
  /** l'adresse fixe du fichier (https) */ adresse: string;
  /** qui la publie, et sa page */ editeur: string; site: string;
  licence: string; format: FormatListe;
  /** taille et délai au plus */ maxOctets: number; delaiMs: number;
}
/**
 * Les seules sources que Cerbère sait télécharger : le fichier des pays. (Les listes publiques de réseaux dangereux ont
 * été retirées : licence non commerciale pour l'une, pas de preuve écrite pour un produit d'entreprise pour l'autre. À
 * leur place, « Ma liste », la sienne, faite par son Odin.)
 */
export const SOURCES: readonly SourceListe[] = [
  { id: 'pays', genre: 'pays', nom: 'Réseaux par pays', quoi: 'À quel pays chaque réseau est attribué, d\'après les cinq registres d\'Internet (un fichier pour tous les pays).', adresse: 'https://ftp.ripe.net/pub/stats/ripencc/nro-stats/latest/nro-delegated-stats', editeur: 'Les registres régionaux d\'Internet (NRO)', site: 'https://www.nro.net/about/rirs/statistics/', licence: 'Statistiques publiques des registres d\'Internet, publiées pour tous.', format: 'registres', maxOctets: 96 * 1024 * 1024, delaiMs: 180_000 },
];
export const source = (id: string): SourceListe | undefined => SOURCES.find((x) => x.id === id);

/** Au plus, dans une liste et dans tout ce qui est bloqué à la fois. */
export const MAX_RESEAUX = 300_000;

/** Ce que le fichier des pays a donné : les plages de chaque pays (code à deux lettres). */
export interface LecturePays { pays: Record<string, Plage[]>; lus: number; ecartees: Record<string, number> }

const compter = (o: Record<string, number>, r: string, n = 1) => { o[r] = (o[r] ?? 0) + n; };
/** Les réseaux IPv4 de chaque pays, d'après le fichier des registres (« registre|pays|ipv4|début|nombre|date|état »). */
export function lireRegistres(texte: string): LecturePays {
  const par: Record<string, Plage[]> = {}, ecartees: Record<string, number> = {}; let lus = 0;
  for (const l of texte.split('\n')) {
    const c = l.split('|'); if (c[2] !== 'ipv4' || c[1] === '*' || c[3] === '*') continue;
    if (!/^(allocated|assigned)$/.test(c[6] ?? '')) continue;
    lus++;
    const cc = String(c[1] ?? '').toUpperCase(), a = ipNum(c[3] ?? ''), n = Number(c[4]);
    if (!/^[A-Z]{2}$/.test(cc) || cc === 'ZZ' || cc === 'EU' || cc === 'AP') { compter(ecartees, 'pays inconnu'); continue; }
    if (a === undefined || !Number.isInteger(n) || n < 1 || n > PLUS_GRAND || a + n - 1 > 4294967295) { compter(ecartees, 'réseau illisible'); continue; }
    (par[cc] ??= []).push({ a, b: a + n - 1 });
  }
  // Pas réunis ici : chaque réseau se trie seul (largeur, adresses protégées), ils ne se réunissent qu'au pare-feu.
  return { pays: par, lus, ecartees };
}

/**
 * Télécharge une source de la liste fermée. https seul, certificat vérifié, redirection refusée, aucun cookie ni jeton ;
 * la taille et le délai sont tenus pendant la lecture (la lecture s'arrête dès qu'ils sont dépassés).
 */
export async function telecharger(f: typeof fetch, s: SourceListe): Promise<string> {
  if (!SOURCES.includes(s) || !s.adresse.startsWith('https://')) throw new Error('source inconnue');
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('la vérification des certificats est coupée sur cette machine : rien n\'est téléchargé');
  const fin = new AbortController(), minuteur = setTimeout(() => fin.abort(), s.delaiMs);
  try {
    const r = await f(s.adresse, { redirect: 'error', signal: fin.signal, credentials: 'omit', headers: { accept: 'text/plain, application/json' } });
    if (!r.ok) throw new Error(`le serveur de la liste a répondu ${r.status}`);
    const lg = Number(r.headers.get('content-length') ?? '');
    if (Number.isFinite(lg) && lg > s.maxOctets) throw new Error(`fichier trop gros (${Math.round(lg / 1024)} Ko, ${Math.round(s.maxOctets / 1024)} Ko au plus)`);
    if (!r.body) throw new Error('réponse vide');
    const lecteur = r.body.getReader(), morceaux: Uint8Array[] = []; let total = 0;
    for (;;) {
      const { done, value } = await lecteur.read(); if (done) break;
      total += value.byteLength;
      if (total > s.maxOctets) { fin.abort(); throw new Error(`fichier trop gros (plus de ${Math.round(s.maxOctets / 1024)} Ko)`); }
      morceaux.push(value);
    }
    return Buffer.concat(morceaux).toString('utf8');
  } catch (e) {
    if (fin.signal.aborted && !/trop gros/.test((e as Error).message)) throw new Error(`pas de réponse complète en ${Math.round(s.delaiMs / 1000)} s`);
    throw e;
  } finally { clearTimeout(minuteur); }
}

// ---------------- Rangement sur le disque (dossier de Cerbère) ----------------
const dossier = (dir: string) => join(dir, 'listes');
const fichier = (dir: string, nom: string) => join(dossier(dir), `${nom.replace(/[^a-z0-9-]/g, '')}.json`);
function ecrire(dir: string, nom: string, o: unknown): void {
  mkdirSync(dossier(dir), { recursive: true });
  const f = fichier(dir, nom), tmp = `${f}.tmp`;
  writeFileSync(tmp, JSON.stringify(o), { mode: 0o600 }); renameSync(tmp, f);
}
function lire<T>(dir: string, nom: string): T | undefined { try { return JSON.parse(readFileSync(fichier(dir, nom), 'utf8')) as T; } catch { return undefined; } }
const enPaires = (l: Plage[]) => l.map((p) => [p.a, p.b]);
const dePaires = (l: unknown): Plage[] => (Array.isArray(l) ? l.filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1])).map((x) => ({ a: x[0] as number, b: x[1] as number })) : []);

/** Ce qu'on sait d'une liste téléchargée (gardé dans les réglages : petit). */
export interface InfoListe { date: string; publiee?: string; reseaux: number; lus: number; ecartees: Record<string, number>; pays?: number }

/** Télécharge, lit et range une source. L'ancienne version reste si la nouvelle échoue ou ne garde rien. */
export async function mettreAJour(f: typeof fetch, dir: string, s: SourceListe, maintenant: Date): Promise<InfoListe> {
  const texte = await telecharger(f, s);
  const l = lireRegistres(texte), pays: Record<string, number[][]> = {}, ecartees = { ...l.ecartees }; let reseaux = 0;
  for (const [cc, pl] of Object.entries(l.pays)) { const t = trier(pl); for (const [r, n] of Object.entries(t.ecartees)) compter(ecartees, r, n); if (t.gardees.length) { pays[cc] = enPaires(t.gardees); reseaux += t.gardees.length; } }
  if (!reseaux) throw new Error('le fichier ne contient aucun réseau utilisable : l\'ancienne version est gardée');
  ecrire(dir, s.id, { source: s.id, date: maintenant.toISOString(), pays });
  return { date: maintenant.toISOString(), reseaux, lus: l.lus, ecartees, pays: Object.keys(pays).length };
}

/** Les plages téléchargées d'un pays (fichier des pays). */
export function plagesTelechargees(dir: string, id: string, pays = ''): Plage[] | undefined {
  if (id !== 'pays') return undefined;
  const o = lire<{ pays?: Record<string, unknown> }>(dir, id); if (!o) return undefined;
  const l = o.pays?.[pays]; return l ? dePaires(l) : undefined;
}
/** Les pays connus du fichier téléchargé, avec leur nombre de réseaux. */
export function paysConnus(dir: string): Array<{ code: string; reseaux: number }> {
  const o = lire<{ pays?: Record<string, unknown[]> }>(dir, 'pays');
  return Object.entries(o?.pays ?? {}).filter(([k, v]) => /^[A-Z]{2}$/.test(k) && Array.isArray(v)).map(([code, v]) => ({ code, reseaux: v.length })).sort((x, y) => x.code.localeCompare(y.code));
}

/** Une liste bloquée : son nom de bloc (« bloc-mienne », « pays-fr »), et la copie de ce qui a été accepté à ce moment. */
export const nomBloc = (id: string, pays = '') => (id === 'pays' ? `pays-${pays.toLowerCase()}` : `bloc-${id}`);
export function garderBloc(dir: string, cle: string, l: Plage[]): void { ecrire(dir, cle, { plages: enPaires(l) }); }
export function lireBloc(dir: string, cle: string): Plage[] { return dePaires(lire<{ plages?: unknown }>(dir, cle)?.plages); }
export function oublierBloc(dir: string, cle: string): void { const f = fichier(dir, cle); if (existsSync(f)) rmSync(f, { force: true }); }

/** Le nom d'un pays dans la langue demandée (sinon son code). */
export function nomPays(code: string, langue = 'fr'): string {
  try { return new Intl.DisplayNames([langue], { type: 'region' }).of(code) ?? code; } catch { return code; }
}
