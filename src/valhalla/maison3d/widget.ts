// Le petit widget « Maison 3D » (maquette validée, lot 57 ; sa réponse 25 : la version du 17/11 ; ses réponses du
// 30/11 : le plan est lu par le propriétaire ET les membres, écrit par le propriétaire seul ; ni tablette ni clé d'accès).
//
// - Ce qu'il montre : un aperçu immobile de SA maison (les pièces, étage par étage, la couleur des murs, le sol de
//   chaque pièce, et pour le propriétaire seul les pièces où une lumière reliée est vraiment allumée), combien de
//   pièces et d'objets appareils sont posés ; un appui ouvre la visite (la page le fait). Plan vide : il le dit ; au
//   propriétaire, « Dessiner ma maison ».
// - Ce qu'il lit : exactement ce que lit la visite (visite.ts, visitePour), donc la même règle : le droit d'abord
//   (droitSurPlan : rien n'est lu sans lui), puis planPour(…) pour cette personne, puis l'état des appareils reliés
//   au propriétaire seul. La donnée du widget n'en garde qu'une partie : ni nom de pièce ou d'objet, ni identifiant,
//   ni appareil, ni mur réglé — des nombres et des codes.
// - Qui le reçoit : le propriétaire et un membre qui a le droit sur Hestia (la règle commune des widgets, index.ts,
//   droitDeVoir, et celle de la route : lecteurMembre) ; jamais une tablette (public « membre »), jamais l'écran de la
//   maison (jamaisALaMaison), jamais la clé d'accès (la route des widgets la refuse) ; la lecture le redit.
// - Aucune phrase dans la donnée ; rien n'est écrit ; aucune commande.

import type { AppareilVu, EtatWidget, Lecteur, SorteWidget, SourceWidget } from '../widgets/sorte.ts';
import { etiquette } from '../widgets/maison.ts';
import { OBJETS_APPAREIL, type PlanMaison } from './plan.ts';
import { visitePour, type EtatObjet } from './visite.ts';

/** Une pièce telle que l'aperçu la dessine : sa place (m), son étage, son sol ; `ouverte` : sans murs ; `allumee` : une lumière reliée y est allumée. */
export interface PieceApercu { x: number; y: number; l: number; p: number; n: number; sol: string; ouverte?: true; allumee?: true }
/** La donnée du widget. */
export interface Apercu {
  niveaux: number;
  /** La couleur des murs et le toit choisis par lui (le style du plan). */
  mur: string;
  toit: string;
  pieces: PieceApercu[];
  /** Combien d'objets « appareil » sont posés (reliés ou non). */
  appareils: number;
  /**
   * Au propriétaire seul, quand les appareils ont été lus et qu'au moins une lumière posée est reliée : combien sont
   * vraiment allumées, et si l'état de chacune est connu. Absent : on ne sait rien dire.
   */
  lumieres?: { allumees: number; toutesConnues: boolean };
}

const LUMIERES: readonly string[] = ['lumiere', 'ruban'];

/** La pièce où est posé un objet (la même règle que la visite : la dernière pièce de son étage qui le contient). */
function pieceDe(plan: PlanMaison, o: PlanMaison['objets'][number]): number {
  const x = o.x + 0.1, y = o.y + 0.1;
  for (let i = plan.pieces.length - 1; i >= 0; i--) {
    const r = plan.pieces[i];
    if (r.niveau === o.niveau && x >= r.x && x <= r.x + r.largeur && y >= r.y && y <= r.y + r.profondeur) return i;
  }
  return -1;
}

/**
 * L'aperçu, fait du plan déjà réduit pour cette personne (planPour) et de l'état des appareils qu'elle a le droit de
 * voir (au propriétaire seul : `appareilsLus`). Pur.
 */
export function apercuDe(plan: PlanMaison, etats: Readonly<Record<string, EtatObjet>>, appareilsLus: boolean): Apercu {
  const allumees = new Set<number>();
  let reliees = 0, connues = 0, allumeesN = 0;
  if (appareilsLus) {
    for (const o of plan.objets) {
      if (!LUMIERES.includes(o.sorte)) continue;
      const e = etats[o.id];
      if (!e || e.lien !== 'relie') continue;
      reliees++;
      if (typeof e.marche === 'boolean' && !e.muet) { connues++; if (e.marche) { allumeesN++; const i = pieceDe(plan, o); if (i >= 0) allumees.add(i); } }
    }
  }
  const pieces = plan.pieces.map((r, i): PieceApercu => ({
    x: r.x, y: r.y, l: r.largeur, p: r.profondeur, n: r.niveau, sol: r.sol,
    ...(r.ouverte ? { ouverte: true as const } : {}), ...(allumees.has(i) ? { allumee: true as const } : {}),
  }));
  return {
    niveaux: plan.niveaux, mur: plan.style.mur, toit: plan.style.toit, pieces,
    appareils: plan.objets.filter((o) => (OBJETS_APPAREIL as readonly string[]).includes(o.sorte)).length,
    ...(appareilsLus && reliees > 0 ? { lumieres: { allumees: allumeesN, toutesConnues: connues === reliees } } : {}),
  };
}

/**
 * La donnée du widget pour `l` : la règle de la visite (visitePour), puis l'aperçu. Rien n'est lu pour qui n'est ni le
 * propriétaire ni un membre, ni hors de l'accueil.
 */
export async function lireMaison3d(src: SourceWidget, l: Lecteur): Promise<EtatWidget> {
  // Redit au moment de lire, même si une règle d'au-dessus changeait : l'accueil seul, le propriétaire ou un membre.
  if (!l || l.ecran !== 'accueil' || (l.qui !== 'proprietaire' && l.qui !== 'membre')) return { etat: 'refuse', raison: 'proprietaire_seul' };
  if (!src.planMaison) return { etat: 'source_absente', raison: 'pas_encore_lu' };
  // Le plan n'est lu qu'une fois, et seulement après le droit (visitePour demande d'abord « active », puis « lire »).
  const appareils = src.appareilsMaison?.bind(src);
  let lu: ReturnType<NonNullable<SourceWidget['planMaison']>> | null = null;
  const lire = () => (lu ??= src.planMaison!());
  const vu = await visitePour(l.qui, {
    active: () => lire() !== undefined,
    lire: () => { const r = lire(); if (!r) throw new Error('absente'); return r; },
    ...(appareils ? { appareils: async (): Promise<{ appareils: readonly AppareilVu[] } | undefined> => { const a = await appareils(); return a ? { appareils: a.appareils } : undefined; } } : {}),
    maintenant: () => src.maintenant(),
  });
  if (vu.etat === 'refuse') return { etat: 'refuse', raison: 'proprietaire_seul' };
  if (vu.etat === 'eteinte') return { etat: 'source_absente', raison: 'appli_absente' };
  // Le plan gardé ne se lit pas : il n'est pas touché ; la page le dit, et la visite propose de recommencer (propriétaire).
  if (vu.etat === 'illisible') return { etat: 'vide', raison: 'plan_illisible' };
  // Plan vide : au propriétaire, de quoi le dessiner ; à un membre, seulement qu'il est vide.
  if (vu.etat === 'vide') return { etat: 'vide', raison: l.qui === 'proprietaire' ? 'plan_vide_a_dessiner' : 'plan_vide' };
  return { etat: 'ok', at: vu.at, donnee: apercuDe(vu.plan, vu.appareils, vu.appareilsLus) as unknown as Record<string, unknown> };
}

export const SORTES_MAISON_3D = [
  {
    // « Maison 3D » (la maquette : « house3d », 6 × 4, 4 × 3 au moins). Hestia garde le plan : un membre doit avoir le
    // droit sur elle (droitDeVoir) ; Hestia désactivée : rien n'est lu (donneeWidget).
    id: 'maison_3d', famille: 'maison', applis: ['gladsheim'], taille: { mini: [4, 3], r: 4 }, styles: ['apercu'],
    public: 'membre', jamaisALaMaison: true, posable: true, nettoyer: etiquette,
    lire: async (_w, src, l) => lireMaison3d(src, l),
  },
] as const satisfies readonly SorteWidget[];
