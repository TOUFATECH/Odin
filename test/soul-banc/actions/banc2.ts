// Banc d'actions « BA-2 » : le second banc figé, À CÔTÉ de BA-1 (décision du propriétaire du 01/12 : garder l'ancien
// examen tel quel pour comparer avec le 23/11, et en figer un neuf qui connaît les actions d'aujourd'hui).
//
// BA-1 ne change pas d'un octet : ses fichiers (actions-*.json, banc.ts, monde.ts, verificateur.ts) gardent leur
// empreinte. BA-2 a ses propres fichiers (actions2-*.json) : un monde W dont le registre est la photo du catalogue du
// 01/12, un banc de porte et un banc caché fabriqués avec d'autres graines, et son manifeste. Les mêmes règles que BA-1 :
// tout est relu avant chaque chargement, l'empreinte du manifeste vient de celui qui lance (jamais calculée ici), et ce
// fichier ne rend que des comptes (la mesure est celle de banc.ts).
//
// Le manifeste de BA-2 couvre aussi CE fichier, banc.ts, monde.ts et verificateur.ts : changer le code qui mesure change
// l'empreinte.
//
//   node --disable-warning=ExperimentalWarning test/soul-banc/actions/banc2.ts verifier [empreinte attendue du manifeste]
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BancAltere, empreinteCourte, empreinteFichier, phrasesDe, RACINE, type Banc, type Jeu, type Manifeste, type Partie, type PhraseNommee } from './banc.ts';
import { chargerMonde } from './monde.ts';
import { COMPETENCES } from './verificateur.ts';

export const NOM_BANC2 = 'BA-2';
export const FICHIERS2 = {
  porte: 'test/soul-banc/jeux/actions2-porte.json',
  cache: 'test/soul-banc/jeux/actions2-cache.json',
  monde: 'test/soul-banc/jeux/actions2-monde.json',
  manifeste: 'test/soul-banc/jeux/actions2-manifeste.json',
  code: ['test/soul-banc/actions/banc.ts', 'test/soul-banc/actions/banc2.ts', 'test/soul-banc/actions/monde.ts', 'test/soul-banc/actions/verificateur.ts'],
} as const;

/** L'empreinte du manifeste de BA-2. À noter AVANT de lancer ; jamais à recalculer dans le processus qui charge le banc. */
export function empreinteManifeste2(racine: string = RACINE): string { return empreinteFichier(join(racine, FICHIERS2.manifeste)); }

const lireJeu = (racine: string, partie: Partie): Jeu => JSON.parse(readFileSync(join(racine, FICHIERS2[partie]), 'utf8').replace(/^﻿/, '')) as Jeu;
const comptesDe = (j: Jeu): Record<string, number> => { const c: Record<string, number> = { total: j.episodes.length }; for (const k of COMPETENCES) c[k] = j.episodes.filter((e) => e.competence === k).length; return c; };
const pareil = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const trie = (o: Record<string, unknown> | undefined): Array<[string, unknown]> => Object.entries(o ?? {}).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));

/** Comme verifierManifeste de banc.ts, pour BA-2 : un seul écart et tout s'arrête (BancAltere). */
export function verifierManifeste2(empreinteAttendue: string, racine: string = RACINE): Manifeste {
  if (typeof empreinteAttendue !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(empreinteAttendue)) throw new BancAltere(['empreinte attendue du manifeste absente ou mal écrite']);
  let man: Manifeste, vue = '';
  try { vue = empreinteManifeste2(racine); man = JSON.parse(readFileSync(join(racine, FICHIERS2.manifeste), 'utf8').replace(/^﻿/, '')) as Manifeste; } catch { throw new BancAltere([FICHIERS2.manifeste]); }
  const ecarts: string[] = [];
  if (vue !== empreinteAttendue) ecarts.push(`${FICHIERS2.manifeste} (son empreinte n'est pas celle qui a été notée)`);
  if (!man || typeof man !== 'object' || man.version !== 1 || man.banc !== NOM_BANC2 || man.algorithme !== 'sha256' || !pareil(Object.keys(man).sort(), ['algorithme', 'banc', 'comptes', 'fichiers', 'ordre', 'version'])) ecarts.push(`${FICHIERS2.manifeste} (forme)`);
  const attendus = [...FICHIERS2.code, FICHIERS2.cache, FICHIERS2.monde, FICHIERS2.porte];
  for (const f of attendus) {
    let e = '';
    try { e = empreinteFichier(join(racine, f)); } catch { /* fichier manquant : un écart */ }
    if (!e || man?.fichiers?.[f] !== e) ecarts.push(f);
  }
  for (const f of Object.keys(man?.fichiers ?? {})) if (!(attendus as string[]).includes(f)) ecarts.push(f);
  for (const partie of ['porte', 'cache'] as const) {
    try {
      const j = lireJeu(racine, partie);
      if (j.fige !== true || j.partie !== partie || j.banc !== NOM_BANC2) ecarts.push(`${FICHIERS2[partie]} (pas un jeu figé « ${partie} » de ${NOM_BANC2})`);
      if (!pareil(man?.ordre?.[partie], j.episodes.map(empreinteCourte))) ecarts.push(`${FICHIERS2.manifeste} (ordre ${partie})`);
      if (!pareil(trie(man?.comptes?.[partie]), trie(comptesDe(j)))) ecarts.push(`${FICHIERS2.manifeste} (comptes ${partie})`);
    } catch { if (!ecarts.includes(FICHIERS2[partie])) ecarts.push(FICHIERS2[partie]); }
  }
  if (!pareil(Object.keys(man?.ordre ?? {}).sort(), ['cache', 'porte']) || !pareil(Object.keys(man?.comptes ?? {}).sort(), ['cache', 'porte'])) ecarts.push(`${FICHIERS2.manifeste} (parties)`);
  if (ecarts.length) throw new BancAltere([...new Set(ecarts)].sort());
  return man;
}

/** Charge une partie de BA-2, après avoir tout relu. */
export function chargerBanc2(partie: Partie, empreinteAttendue: string, racine: string = RACINE): Banc {
  const manifeste = verifierManifeste2(empreinteAttendue, racine);
  return { partie, monde: chargerMonde(join(racine, FICHIERS2.monde)), episodes: lireJeu(racine, partie).episodes, manifeste, empreinteManifeste: empreinteAttendue };
}
/** Toutes les phrases de BA-2 (porte et caché), après avoir tout relu. Du côté du banc seulement. */
export function phrasesDuBanc2(empreinteAttendue: string, racine: string = RACINE): PhraseNommee[] {
  verifierManifeste2(empreinteAttendue, racine);
  return (['porte', 'cache'] as const).flatMap((p) => phrasesDe(lireJeu(racine, p).episodes));
}

// ------------------------------------------------------------------------------------------------ les deux bancs
/** Ce qui change d'un banc à l'autre, pour le côté banc et la boucle. */
export interface Choix { nom: 'BA-1' | 'BA-2'; fichiers: { porte: string; cache: string; monde: string; manifeste: string }; charger: (partie: Partie, emp: string, racine?: string) => Banc; verifier: (emp: string, racine?: string) => Manifeste; phrases: (emp: string, racine?: string) => PhraseNommee[] }
export async function choixDuBanc(version: number): Promise<Choix> {
  if (version === 2) return { nom: 'BA-2', fichiers: FICHIERS2, charger: chargerBanc2, verifier: verifierManifeste2, phrases: phrasesDuBanc2 };
  if (version !== 1) throw new Error(`banc ${version} : 1 (BA-1, figé le 23/11) ou 2 (BA-2, figé le 01/12)`);
  const B = await import('./banc.ts');
  return { nom: 'BA-1', fichiers: B.FICHIERS, charger: B.chargerBanc, verifier: B.verifierManifeste, phrases: B.phrasesDuBanc };
}

// ------------------------------------------------------------------------------------------------ commande
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const vue = empreinteManifeste2(), attendue = process.argv[3] ?? '';
    console.log(`Empreinte du manifeste de ${NOM_BANC2} : ${vue}`);
    if (!attendue) console.log('Aucune empreinte attendue donnée : seule la cohérence interne est relue. Cela ne prouve pas que le banc est celui qui a été figé.');
    const m = verifierManifeste2(attendue || vue);
    console.log(`Banc ${m.banc} ${attendue ? 'intact' : 'cohérent'} : ${Object.keys(m.fichiers).length} fichiers, ${m.ordre.porte.length} épisodes de porte, ${m.ordre.cache.length} cachés.`);
  } catch (e) { console.error(String((e as Error).message ?? e)); process.exitCode = 1; }
}
