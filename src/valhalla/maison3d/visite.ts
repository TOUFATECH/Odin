// Visiter la maison en 3D (maquette validée, lot 55 ; sa réponse 25 : la version du 17/11) : ce que le serveur rend à la
// page qui dessine le plan. Ce fichier ne dessine rien et n'écrit rien.
//
// - Le droit est demandé AVANT de lire le plan (droitSurPlan, plan.ts) : le propriétaire et les membres le lisent (sa
//   réponse du 30/11 : « Aussi les membres ») ; une tablette, la clé d'accès, une visite sans session : rien n'est lu.
// - Ce qui part est planPour(…) (plan.ts), jamais le plan brut : un membre ne reçoit pas l'identifiant d'un appareil
//   qu'il n'a pas le droit de voir (aujourd'hui, aucun : l'écran de la maison ne lui en donne aucun).
// - Un objet relié à un appareil montre l'état VRAI de cet appareil, lu là où l'écran de la maison le lit (Midgard,
//   par la source des widgets), au moment de la demande, et seulement pour qui a le droit de le voir (le propriétaire).
//   Rien n'est deviné : un état qu'Odin ne sait pas lire n'est pas rendu ; un appareil muet est dit « sans nouvelles » ;
//   un appareil qui n'existe plus est dit « retiré » (seulement si la liste des appareils a bien été lue).
// - Aucune phrase : des codes et des nombres ; les mots sont ceux de la page.

import type { AppareilVu } from '../widgets/sorte.ts';
import { calculSerrures, enMarche, frais, nombre } from '../widgets/maison.ts';
import { droitSurPlan, etatDesLiens, planPour, type LecturePlan, type PlanMaison } from './plan.ts';

/** L'état d'un objet relié, tel que la page le montre. Absent de la réponse : rien à dire (pas relié, ou pas le droit). */
export interface EtatObjet {
  /** « retire » : l'appareil n'existe plus dans Odin ; l'objet reste à sa place. */
  lien: 'relie' | 'retire';
  /** Le nom de l'appareil dans Odin (le propriétaire seul le reçoit). */
  nom?: string;
  /** Hors ligne, muet depuis plus de 24 h, ou n'a encore rien dit. */
  muet?: boolean;
  /** Allumé (vrai) ou éteint (faux) ; absent : on ne sait pas. */
  marche?: boolean;
  /** Une serrure : verrouillée (vrai) ou ouverte (faux) ; absent : on ne sait pas. */
  verrou?: boolean;
  /** Un capteur : la valeur lue, et son unité telle que l'appareil la donne. */
  valeur?: number;
  unite?: string;
  /** L'heure de la dernière nouvelle de l'appareil (ms), quand Odin la connaît. */
  vuA?: number;
}

export type Visite =
  /** Pas le droit : rien n'a été lu. */
  | { etat: 'refuse' }
  /** Hestia est désactivée (Applis) : le plan n'est pas lu. */
  | { etat: 'eteinte' }
  /** Le plan gardé ne se lit pas (abîmé, autre clé) : il n'est pas touché. */
  | { etat: 'illisible' }
  /**
   * « vide » : aucune pièce et aucun objet ; « ok » : un plan. `appareils` : l'état des objets reliés, par identifiant
   * d'objet ; `appareilsLus` : faux quand les appareils n'ont pas pu être lus (Midgard absente ou muette) ou ne sont pas
   * pour cette personne — rien n'en est alors dit.
   */
  | { etat: 'vide' | 'ok'; plan: PlanMaison; appareils: Record<string, EtatObjet>; appareilsLus: boolean; at: number };

/** Ce qu'il faut pour répondre ; chaque lecture n'est faite que si le droit est là. */
export interface SourceVisite {
  /** Hestia est-elle active ? */
  active: () => boolean;
  lire: () => LecturePlan;
  /** Les appareils de la maison (la source des widgets) ; undefined : pas lisibles. */
  appareils?: () => Promise<{ appareils: readonly AppareilVu[] } | undefined>;
  maintenant?: () => number;
}

/** L'état d'un appareil, tel qu'Odin le lit, sans rien deviner. Pur. */
export function etatAppareil(a: AppareilVu, t: number): EtatObjet {
  const e: EtatObjet = { lien: 'relie' };
  if (a.nom) e.nom = a.nom;
  if (typeof a.vuA === 'number' && Number.isFinite(a.vuA)) e.vuA = a.vuA;
  if (!frais(a, t) || !String(a.etat ?? '').trim()) { e.muet = true; return e; }
  if (a.sorte === 'serrure') {
    const r = calculSerrures([a], t);
    if (r.etat === 'ok') { const d = r.donnee as { n?: number; ouvertes?: number }; if (d.n === 1) e.verrou = true; else if (d.ouvertes === 1) e.verrou = false; }
    return e;
  }
  if (a.sorte === 'capteur') {
    const v = nombre(a.etat);
    if (v !== undefined) { e.valeur = v; if (a.unite) e.unite = a.unite.slice(0, 12); }
    return e;
  }
  const m = enMarche(a); if (m !== undefined) e.marche = m;
  return e;
}

/**
 * La visite du plan pour `qui` : le droit d'abord (rien n'est lu sans lui), puis le plan pour cette personne, puis,
 * pour le propriétaire seul, l'état des appareils reliés. Ne lève jamais d'erreur : une lecture des appareils qui
 * échoue laisse le plan visitable, sans état.
 */
export async function visitePour(qui: unknown, src: SourceVisite): Promise<Visite> {
  if (!droitSurPlan(qui, 'lire')) return { etat: 'refuse' };
  let active = false; try { active = src.active() === true; } catch { active = false; }
  if (!active) return { etat: 'eteinte' };
  let l: LecturePlan; try { l = src.lire(); } catch { return { etat: 'illisible' }; }
  if (l.etat === 'illisible') return { etat: 'illisible' };
  const plan = planPour(l.plan, qui);
  if (!plan) return { etat: 'refuse' };
  const t = (() => { try { const n = src.maintenant?.(); return typeof n === 'number' && Number.isFinite(n) ? n : Date.now(); } catch { return Date.now(); } })();
  const etat = plan.pieces.length || plan.objets.length ? 'ok' : 'vide';
  const appareils: Record<string, EtatObjet> = {};
  // Seul le propriétaire reçoit l'état d'un appareil (un membre n'en voit aucun aujourd'hui, comme sur l'écran de la maison).
  if (qui !== 'proprietaire' || !src.appareils || !plan.objets.some((o) => o.appareil !== undefined)) return { etat, plan, appareils, appareilsLus: false, at: t };
  let liste: readonly AppareilVu[] | undefined;
  try { const r = await src.appareils(); liste = r && Array.isArray(r.appareils) ? r.appareils : undefined; } catch { liste = undefined; }
  if (!liste) return { etat, plan, appareils, appareilsLus: false, at: t };
  const parId = new Map<string, AppareilVu>();
  for (const a of liste) if (a && typeof a.id === 'string' && a.id && !parId.has(a.id)) parId.set(a.id, a);
  const liens = etatDesLiens(plan, parId.keys());
  for (const o of plan.objets) {
    const lien = liens.get(o.id);
    if (lien === 'retire') appareils[o.id] = { lien: 'retire' };
    else if (lien === 'relie') appareils[o.id] = etatAppareil(parId.get(o.appareil!)!, t);
  }
  return { etat, plan, appareils, appareilsLus: true, at: t };
}
