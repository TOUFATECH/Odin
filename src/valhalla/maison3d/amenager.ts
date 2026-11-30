// Aménager la maison en 3D (maquette validée, lot 56 ; sa réponse 25 : la version du 17/11) : ce que le serveur fait
// quand la page envoie le plan dessiné. Ce fichier ne dessine rien.
//
// - Écrire le plan : le propriétaire SEUL (sa réponse du 30/11 ; droitSurPlan, geste « ecrire »), demandé AVANT toute
//   lecture. Un membre, une tablette, la clé d'accès, une visite sans session : rien n'est lu, rien n'est écrit.
// - Le plan est envoyé en entier ; il est vérifié en entier (validerPlan, plan.ts) : un plan trop gros, mal formé, hors
//   des bornes, est refusé sans rien écrire, avec le code et le chemin fautif (jamais une phrase).
// - Un appareil n'est relié qu'à un seul objet (sa réponse du 30/11) : un doublon est refusé à l'écriture, avec le chemin
//   du second objet ; un plan déjà gardé avec un doublon reste lisible.
// - Un objet relié à un appareil : l'appareil doit exister dans Odin (lu là où l'écran de la maison le lit, Midgard) et
//   son genre doit correspondre à celui de l'objet (une serrure se pose sur une serrure, pas sur une lumière). Un lien
//   déjà gardé tel quel (même objet, même sorte, même appareil) n'est pas revérifié : un appareil disparu depuis reste
//   « retiré », l'objet n'est pas perdu pour autant. Un lien nouveau dont les appareils n'ont pas pu être lus : refusé.
// - Un plan changé ailleurs entre-temps (deux écrans) : « conflit », rien n'est écrasé (ecrirePlan, plan.ts).
// - Aucun nom n'est rempli ici : le nom d'un objet relié n'est jamais celui de l'appareil (un membre lit le plan).

import { genreDe } from '../modules/midgard.ts';
import { droitSurPlan, OBJETS_APPAREIL, validerPlan, type CodeRefus, type EcriturePlan, type LecturePlan, type PlanMaison } from './plan.ts';

/** Les objets « appareil » de la maquette et les genres d'appareils (codes neutres) qu'ils peuvent porter. */
export const GENRES_OBJET: Readonly<Record<(typeof OBJETS_APPAREIL)[number], readonly string[]>> = Object.freeze({
  lumiere: ['light'], ruban: ['light'], tele: ['media_player'], enceinte: ['media_player'], camera: ['camera'],
  ventilateur: ['fan'], clim: ['climate'], prise: ['switch'], serrure: ['lock'], capteur: ['sensor', 'binary_sensor'],
});
const CODES = new Set(Object.values(GENRES_OBJET).flat());

/**
 * Le genre d'un appareil d'Odin en code neutre (« light », « lock »…) : le registre le garde parfois en code, parfois
 * dans le mot de sa langue (genreDe de Midgard fait la traduction) ; inconnu : undefined.
 */
export function genreAppareil(sorte: unknown): string | undefined {
  if (typeof sorte !== 'string' || !sorte) return undefined;
  if (CODES.has(sorte)) return sorte;
  return genreDe(sorte);
}
/** Les sortes d'objets qu'un appareil de ce genre peut être (vide : il ne se pose pas). */
export function sortesPour(sorteAppareil: unknown): string[] {
  const g = genreAppareil(sorteAppareil);
  return g ? Object.entries(GENRES_OBJET).filter(([, gs]) => gs.includes(g)).map(([s]) => s) : [];
}
/** L'objet `sorte` peut-il être relié à un appareil de genre `sorteAppareil` ? */
export function genreCorrespond(sorte: unknown, sorteAppareil: unknown): boolean {
  return sortesPour(sorteAppareil).includes(String(sorte));
}

/** Un appareil d'Odin vu d'ici : son identifiant, son nom, son genre tel que le registre le donne. */
export interface AppareilPosable { id?: string; nom?: string; sorte: string }

/** Ce qu'il faut pour écrire ; chaque lecture n'est faite que si le droit est là. */
export interface SourceEcriture {
  /** Hestia est-elle active ? */
  active: () => boolean;
  /** Le plan gardé (pour savoir quels liens sont nouveaux). */
  lire: () => LecturePlan;
  /** Écrit le plan si `rev` est la version gardée (ecrirePlan, plan.ts). */
  ecrire: (plan: PlanMaison, rev: number) => EcriturePlan;
  /** Les appareils de la maison ; undefined : pas lisibles. */
  appareils?: () => Promise<{ appareils: readonly AppareilPosable[] } | undefined>;
}

export type Enregistrement =
  | { ok: true; rev: number }
  /** Pas le droit : rien n'a été lu. */
  | { ok: false; erreur: 'refuse' }
  /** Hestia est désactivée : rien n'est écrit. */
  | { ok: false; erreur: 'eteinte' }
  /** La demande n'a pas la forme attendue ({ plan, rev }). */
  | { ok: false; erreur: 'requete' }
  /** Un lien nouveau, et la liste des appareils n'a pas pu être lue : rien n'est écrit. */
  | { ok: false; erreur: 'appareils_illisibles' }
  /** Le disque a refusé : l'ancien plan est intact. */
  | { ok: false; erreur: 'disque' }
  /** Le plan a changé ailleurs : rien n'est écrasé. `rev` : la version gardée. */
  | { ok: false; erreur: 'conflit'; rev: number }
  /** Le plan est refusé : le code, et où. « appareil_double » : un appareil relié à deux objets (le second est dit). */
  | { ok: false; erreur: CodeRefus | 'appareil_inconnu' | 'genre' | 'appareil_double'; chemin: string };

/**
 * Enregistre le plan envoyé par la page de `qui`. Le droit d'abord (rien n'est lu sans lui), puis la forme, puis le
 * plan en entier, puis les liens nouveaux vers des appareils, puis l'écriture (avec le contrôle de version). Ne lève
 * jamais d'erreur.
 */
export async function enregistrerPour(qui: unknown, corps: unknown, src: SourceEcriture): Promise<Enregistrement> {
  if (!droitSurPlan(qui, 'ecrire')) return { ok: false, erreur: 'refuse' };
  if (typeof corps !== 'object' || corps === null || Array.isArray(corps)) return { ok: false, erreur: 'requete' };
  const { plan: entree, rev } = corps as Record<string, unknown>;
  if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0 || typeof entree !== 'object' || entree === null) return { ok: false, erreur: 'requete' };
  let active = false; try { active = src.active() === true; } catch { active = false; }
  if (!active) return { ok: false, erreur: 'eteinte' };
  const v = validerPlan(entree);
  if (!v.ok) return { ok: false, erreur: v.erreur, chemin: v.chemin };
  // Un appareil ne se relie qu'à un seul objet (sa réponse du 30/11 : « Non, refusé »). Refusé à l'écriture seulement :
  // un plan déjà gardé avec un doublon reste lisible (validerPlan ne le refuse pas) et se corrige en l'aménageant.
  const relies = new Set<string>();
  for (const [i, o] of v.plan.objets.entries()) {
    if (o.appareil === undefined) continue;
    if (relies.has(o.appareil)) return { ok: false, erreur: 'appareil_double', chemin: `objets.${i}.appareil` };
    relies.add(o.appareil);
  }
  // Les liens déjà gardés tels quels (même objet, même sorte, même appareil) ne sont pas revérifiés.
  let garde: LecturePlan | undefined; try { garde = src.lire(); } catch { garde = undefined; }
  const anciens = new Map<string, string>();
  if (garde && garde.etat !== 'illisible') for (const o of garde.plan.objets) if (o.appareil !== undefined) anciens.set(o.id, `${o.sorte}\u0000${o.appareil}`);
  const nouveaux = v.plan.objets.map((o, i) => [o, i] as const).filter(([o]) => o.appareil !== undefined && anciens.get(o.id) !== `${o.sorte}\u0000${o.appareil}`);
  if (nouveaux.length) {
    let liste: readonly AppareilPosable[] | undefined;
    try { const r = await src.appareils?.(); liste = r && Array.isArray(r.appareils) ? r.appareils : undefined; } catch { liste = undefined; }
    if (!liste) return { ok: false, erreur: 'appareils_illisibles' };
    const parId = new Map<string, AppareilPosable>();
    for (const a of liste) if (a && typeof a.id === 'string' && a.id && !parId.has(a.id)) parId.set(a.id, a);
    for (const [o, i] of nouveaux) {
      const a = parId.get(o.appareil!);
      if (!a) return { ok: false, erreur: 'appareil_inconnu', chemin: `objets.${i}.appareil` };
      if (!genreCorrespond(o.sorte, a.sorte)) return { ok: false, erreur: 'genre', chemin: `objets.${i}.appareil` };
    }
  }
  let e: EcriturePlan;
  try { e = src.ecrire(v.plan, rev); } catch { return { ok: false, erreur: 'disque' }; }
  if (e.ok) return { ok: true, rev: e.plan.rev };
  if (e.erreur === 'conflit') return { ok: false, erreur: 'conflit', rev: e.rev };
  if (e.erreur === 'disque') return { ok: false, erreur: 'disque' };
  return { ok: false, erreur: e.erreur, chemin: e.chemin };
}

/** Un appareil que la page d'aménagement peut proposer : son identifiant, son nom, les sortes d'objets qu'il peut être. */
export interface AppareilPropose { id: string; nom: string; sortes: string[] }
/** Au plus tant d'appareils proposés (le registre d'une grande maison reste lisible). */
export const APPAREILS_PROPOSES_MAX = 2000;

/**
 * La liste des appareils qu'on peut relier à un objet, pour la page d'aménagement : au propriétaire SEUL (rien n'est lu
 * pour un autre). Seulement ceux qui ont un identifiant et un genre qu'un objet peut porter ; le nom tel qu'Odin le
 * connaît (court) ; triés par nom. undefined : pas le droit ; { lus: false } : les appareils n'ont pas pu être lus.
 */
export async function appareilsProposes(qui: unknown, src: Pick<SourceEcriture, 'appareils'>): Promise<{ lus: boolean; appareils: AppareilPropose[] } | undefined> {
  if (!droitSurPlan(qui, 'ecrire')) return undefined;
  let liste: readonly AppareilPosable[] | undefined;
  try { const r = await src.appareils?.(); liste = r && Array.isArray(r.appareils) ? r.appareils : undefined; } catch { liste = undefined; }
  if (!liste) return { lus: false, appareils: [] };
  const vus = new Set<string>(), out: AppareilPropose[] = [];
  for (const a of liste) {
    if (!a || typeof a.id !== 'string' || !a.id || a.id.length > 200 || vus.has(a.id)) continue;
    const sortes = sortesPour(a.sorte); if (!sortes.length) continue;
    vus.add(a.id); out.push({ id: a.id, nom: [...String(a.nom ?? '').trim()].slice(0, 80).join('') || a.id.slice(0, 80), sortes });
  }
  out.sort((x, y) => x.nom.localeCompare(y.nom));
  return { lus: true, appareils: out.slice(0, APPAREILS_PROPOSES_MAX) };
}
