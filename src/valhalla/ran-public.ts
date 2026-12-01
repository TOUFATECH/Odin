// Ariane : le jeu de règles PUBLIC et gratuit, téléchargé seulement quand le propriétaire touche « Mettre à jour les
// règles » (action réservée à lui). Rien ne part tout seul : ni au démarrage, ni par la veille, ni par une automatisation.
// - L'adresse est écrite ici, en https, et nulle part ailleurs : ni la page ni un texte venu d'ailleurs ne la choisissent.
//   Une redirection est refusée (elle mènerait ailleurs). Rien n'est envoyé qui désigne Odin ou le propriétaire : une
//   simple demande de fichier, sans en-tête ajouté, sans témoin.
// - La taille est plafonnée PENDANT le téléchargement (lecture coupée au-delà), avec un délai maximal.
// - Le contenu est une DONNÉE : il est lu par le lecteur de règles borné (ran-regles.ts), jamais exécuté. Ce qui est écarté
//   (règle non comprise, mot non appliqué, au-delà de la borne) est compté et dit.
// - L'ancien jeu reste en place si le téléchargement échoue ou si le nouveau ne donne aucune règle utilisable.
// - La source, la date et la licence sont notées et montrées. Les fichiers sont gardés tels quels (avec leur en-tête de
//   licence), dans le dossier d'Ariane.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lireRegles, type Bornes } from './ran-regles.ts';

/** Le jeu public : son nom, l'adresse de ses fichiers, les fichiers pris (ceux qu'Odin sait le mieux appliquer), sa licence. */
export const JEU_PUBLIC = {
  nom: 'Emerging Threats Open',
  adresse: 'https://rules.emergingthreats.net/open/suricata-7.0.3/rules/',
  // Adresses connues pour attaquer, balayages, serveurs de commande de logiciels malveillants : des règles par adresse et
  // par contenu simple, que le lecteur d'Odin applique ; les familles qui reposent sur l'analyse web fine seraient écartées.
  fichiers: ['compromised.rules', 'ciarmy.rules', 'botcc.rules', 'emerging-scan.rules'],
  licence: 'licence de type BSD (règles 2000000 à 2799999, © leurs auteurs, gardée dans chaque fichier) ; GPLv2 pour les plus anciennes ; gratuit',
} as const;
/** Bornes du jeu public : plus larges que pour un fichier ajouté à la main (2 Mo, 5 000). */
export const BORNES_PUBLIC: Bornes = { regles: 20_000, taille: 8 * 1024 * 1024 };
export const FICHIER_MAX = 4 * 1024 * 1024, DELAI_MS = 60_000;
export const fichierPublic = (dir: string) => join(dir, 'public.rules');
const fichierEtat = (dir: string) => join(dir, 'public.json');

export interface EtatPublic { source: string; fichiers: string[]; licence: string; date: string; regles: number; ecartees: number; enTrop: number; octets: number; raisons: Array<{ ligne: number; raison: string }> }
export function etatPublic(dir: string): EtatPublic | undefined {
  try { return existsSync(fichierEtat(dir)) ? JSON.parse(readFileSync(fichierEtat(dir), 'utf8')) as EtatPublic : undefined; } catch { return undefined; }
}

/** Lit une réponse en s'arrêtant au-delà de `max` octets (jamais tout en mémoire d'abord). */
async function lireBorne(r: Response, max: number, signal: AbortSignal): Promise<Buffer> {
  const annonce = Number(r.headers.get('content-length') ?? '');
  if (Number.isFinite(annonce) && annonce > max) throw new Error(`fichier annoncé trop lourd (${Math.round(annonce / 1024)} ko ; ${max / 1024 / 1024} Mo au plus)`);
  if (!r.body) return Buffer.alloc(0);
  const parts: Buffer[] = []; let n = 0;
  const lecteur = r.body.getReader();
  try {
    for (;;) {
      if (signal.aborted) throw new Error('délai dépassé');
      const { done, value } = await lecteur.read(); if (done) break;
      n += value.byteLength;
      if (n > max) throw new Error(`fichier trop lourd (plus de ${max / 1024 / 1024} Mo) : téléchargement coupé`);
      parts.push(Buffer.from(value));
    }
  } finally { try { await lecteur.cancel(); } catch { /* déjà fini */ } }
  return Buffer.concat(parts);
}

/**
 * Télécharge le jeu public (à la demande du propriétaire seulement), le lit, et ne le met en place que s'il donne des
 * règles. Rend l'état noté. `f` : la fonction de téléchargement d'Odin (les essais y mettent un faux serveur local).
 */
export async function telechargerJeu(dir: string, f: typeof fetch, maintenant = new Date(), delaiMs = DELAI_MS): Promise<EtatPublic> {
  const ctl = new AbortController(), minuteur = setTimeout(() => ctl.abort(), delaiMs);
  const textes: string[] = []; let octets = 0;
  try {
    for (const nom of JEU_PUBLIC.fichiers) {
      const url = `${JEU_PUBLIC.adresse}${nom}`;
      const r = await f(url, { signal: ctl.signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' })
        .catch((e: Error) => { throw new Error(ctl.signal.aborted ? `délai dépassé (${delaiMs / 1000} s)` : `${nom} : ${e.message}`); });
      if (!r.ok) throw new Error(`${nom} : le serveur répond ${r.status}`);
      // Un serveur qui envoie au compte-gouttes : la lecture est coupée au bout du délai, et c'est dit en clair.
      const b = await lireBorne(r, Math.min(FICHIER_MAX, BORNES_PUBLIC.taille - octets), ctl.signal)
        .catch((e: Error) => { throw new Error(ctl.signal.aborted ? `délai dépassé (${delaiMs / 1000} s) : téléchargement coupé` : e.message); });
      octets += b.length; textes.push(b.toString('utf8'));
    }
  } finally { clearTimeout(minuteur); }
  const tout = textes.join('\n');
  const l = lireRegles(tout, BORNES_PUBLIC);
  if (!l.regles.length) throw new Error(`aucune règle utilisable dans le jeu téléchargé (${l.ecartees} écartée(s)) : l'ancien jeu reste en place`);
  const etat: EtatPublic = { source: JEU_PUBLIC.nom, fichiers: [...JEU_PUBLIC.fichiers], licence: JEU_PUBLIC.licence, date: maintenant.toISOString(), regles: l.regles.length, ecartees: l.ecartees, enTrop: l.enTrop, octets, raisons: l.raisons.slice(0, 20) };
  // Remplacé d'un coup (fichier temporaire puis renommé) : jamais un jeu à moitié écrit.
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${fichierPublic(dir)}.tmp`, tout, { mode: 0o600 }); renameSync(`${fichierPublic(dir)}.tmp`, fichierPublic(dir));
  writeFileSync(`${fichierEtat(dir)}.tmp`, JSON.stringify(etat), { mode: 0o600 }); renameSync(`${fichierEtat(dir)}.tmp`, fichierEtat(dir));
  return etat;
}
