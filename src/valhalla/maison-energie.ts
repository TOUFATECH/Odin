// La page « Énergie » de l'écran de la maison (lot 51b ; sa réponse du 01/12 : « Oui, construis-la »). Elle montre
// SEULEMENT ce que mesurent ses prises : sans compteur, Odin ne connaît pas l'énergie de toute la maison, et la page le dit.
// - Les mêmes sources et les mêmes règles que les courbes des widgets (widgets/maison-courbes.ts, lot 51c) : les relevés
//   gardés dans le magasin de mesures (appareils.ts, garderReleve : un point par minute, 31 jours puis des moyennes par
//   heure), lus avec { prive: true } ; une « prise qui mesure » est un capteur qui partage un lien avec une prise (la règle
//   du petit chiffre « Watts ») ; un compteur général n'en est pas une. Le jour est celui du fuseau d'Odin.
// - Rien d'inventé : une valeur non lue est dite non lue ; un jour sans relevé n'a pas de valeur (jamais un zéro) ; moins de
//   7 jours de relevés est dit ; aucune part « par usage », aucun prix, aucune estimation d'argent.
// - Au propriétaire SEUL, comme les relevés aujourd'hui : l'action est « propriétaire seul » (refusée côté serveur à un
//   membre, à une clé d'accès, à une tablette, à une automatisation), et sa fonction refuse encore AVANT toute lecture.
// - Rien n'est écrit ici, rien n'est mesuré ici.
import { releve, type Device } from './modules/appareils.ts';
import type { Action, ModCtx } from './types.ts';
import { calculJour, calculSemaine, courbeCapteur, jourPlus, localDe, mesureDe } from './widgets/maison-courbes.ts';
import type { AppareilVu, EtatWidget, RelevesMaison, SourceWidget } from './widgets/sorte.ts';

/** Au plus tant de prises rendues (une maison ; au-delà, la page dirait « et N autres »). */
export const PRISES_MAX = 60;
/**
 * La puissance la plus haute qu'une prise peut faire passer (une prise de 16 A sous 250 V en fait 4 000 W ; large marge).
 * Au-delà, ou en dessous de zéro, c'est une prise défaillante : sa valeur est dite non lue, jamais ajoutée au total.
 */
export const PUISSANCE_MAX_PRISE = 10_000;
const arrondi = (v: number, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
const s = (v: unknown) => (typeof v === 'string' ? v : '');

/** Une prise qui mesure, avec ses capteurs : celui de sa puissance (W, kW) et celui de son énergie (kWh, Wh). */
export interface PriseQuiMesure { prise: AppareilVu; puissance?: AppareilVu; energie?: AppareilVu }

/**
 * Les prises qui mesurent, chacune avec ses capteurs (la règle de maison-courbes.ts : un capteur qui partage un lien avec
 * une prise). Un capteur va à la première prise qui partage un de ses liens ; une prise sans capteur n'en est pas une.
 */
export function prisesQuiMesurent(liste: readonly AppareilVu[]): PriseQuiMesure[] {
  const prises = liste.filter((p) => p.id && p.sorte === 'prise' && Array.isArray(p.liens) && p.liens.length);
  const out = new Map<string, PriseQuiMesure>();
  for (const c of liste) {
    if (!c.id || c.sorte !== 'capteur' || !Array.isArray(c.liens) || !c.liens.length) continue;
    const m = mesureDe(c)?.mesure; if (m !== 'puissance' && m !== 'energie') continue;
    const p = prises.find((x) => x.liens!.some((l) => c.liens!.includes(l))); if (!p) continue;
    const g = out.get(p.id!) ?? { prise: p }; if (!g[m]) g[m] = c; out.set(p.id!, g);
  }
  return [...out.values()];
}

/** La puissance lue à l'instant sur un capteur (en W), ou pourquoi elle ne l'est pas. `at` : seulement l'heure d'Odin. */
function puissanceLue(c: AppareilVu, t: number): { w: number; at?: number } | { nonLu: 'hors_ligne' | 'illisible' } {
  if (c.enLigne === false) return { nonLu: 'hors_ligne' };
  const r = releve({ kind: 'capteur', unit: c.unite || undefined } as unknown as Device, c.etat);
  if (!r || r.mesure !== 'puissance' || r.valeur < 0 || r.valeur > PUISSANCE_MAX_PRISE) return { nonLu: 'illisible' };
  // L'heure d'une nouvelle d'une box reliée (« ha: ») est celle de la box : pas dite. Une heure dans l'avenir : pas dite.
  const at = !s(c.id).startsWith('ha:') && Number.isFinite(c.vuA) && c.vuA! <= t ? c.vuA : undefined;
  return { w: arrondi(r.valeur, 1), ...(at !== undefined ? { at } : {}) };
}

/** Ce que la page reçoit (au propriétaire seul). */
export type EtatEnergie = EtatWidget;

/**
 * L'énergie que mesurent ses prises, pour la page « Énergie ». `proprietaire` faux : refusé, rien n'est lu (ni les
 * appareils, ni le magasin). `choisi` : l'identifiant d'une prise dont on veut la courbe (ses dernières 24 heures).
 * Le magasin absent : les valeurs du moment seulement, et la page le dit (`releves: false`).
 */
export async function energiePour(proprietaire: boolean, src: Pick<SourceWidget, 'appareilsMaison' | 'relevesMaison'>, choisi = '', maintenant: () => number = Date.now): Promise<EtatEnergie> {
  if (proprietaire !== true) return { etat: 'refuse', raison: 'proprietaire_seul' };
  if (!src.appareilsMaison) return { etat: 'source_absente', raison: 'pas_encore_lu' };
  const a = await src.appareilsMaison();
  if (!a || !Array.isArray(a.appareils)) return { etat: 'source_absente', raison: 'appli_muette' };
  const groupes = prisesQuiMesurent(a.appareils);
  if (!groupes.length) return { etat: 'vide', raison: 'aucune_prise' };
  const r: RelevesMaison | undefined = src.relevesMaison?.();
  const t = r ? r.instant : maintenant();
  const fuseau = r?.fuseau ?? '';
  const ici = r ? localDe(t, fuseau) : undefined;
  const jours = ici ? Array.from({ length: 7 }, (_, i) => jourPlus(ici.jour, i - 6)) : [];

  // Maintenant : la somme des puissances lues ; `lues` sur `prises` (celles qui donnent leur puissance).
  let total = 0, lues = 0, avecPuissance = 0;
  const appareils = groupes.slice(0, PRISES_MAX).map((g) => {
    const p = g.prise, o: Record<string, unknown> = { id: p.id, nom: s(p.nom) || s(p.id), piece: s(p.piece) };
    if (g.puissance) {
      avecPuissance++;
      const w = puissanceLue(g.puissance, t); o.puissance = w;
      if ('w' in w) { total += w.w; lues++; }
    }
    if (g.energie && r && ici) {
      const e = r.energies(g.energie.id!, jours), inc = r.incomplets(g.energie.id!, jours);
      const auj = e[6];
      if (auj !== undefined) o.jour = { kwh: arrondi(auj), ...(inc[6] ? { incomplet: true } : {}) };
      const connus = e.filter((x): x is number => x !== undefined);
      if (connus.length) o.semaine = { kwh: arrondi(connus.reduce((x, y) => x + y, 0)), jours: connus.length };
    }
    o.mesure = [g.puissance ? 'puissance' : '', g.energie ? 'energie' : ''].filter(Boolean);
    return o;
  });
  // Les prises : d'abord par pièce, puis par nom (dans l'ordre de la langue d'Odin, sans supposer laquelle).
  appareils.sort((x, y) => s(x.piece).localeCompare(s(y.piece)) || s(x.nom).localeCompare(s(y.nom)));

  const donnee: Record<string, unknown> = {
    fuseau, releves: Boolean(r),
    maintenant: { ...(lues ? { w: arrondi(total, 1) } : {}), lues, prises: avecPuissance },
    prises: groupes.length, ...(groupes.length > PRISES_MAX ? { autres: groupes.length - PRISES_MAX } : {}),
    appareils,
  };
  if (r) {
    const j = calculJour(a.appareils, r, t), sm = calculSemaine(a.appareils, r, t);
    donnee.jour = j.etat === 'ok' ? { etat: 'ok', at: t, donnee: j.donnee } : j;
    donnee.semaine = sm.etat === 'ok' ? { etat: 'ok', at: t, donnee: sm.donnee } : sm;
  }
  // La courbe d'une prise choisie : sa puissance (sinon son énergie), sur ses dernières 24 heures ; moins de deux relevés : rien.
  const g = choisi ? groupes.find((x) => x.prise.id === choisi) : undefined;
  if (g && r) {
    const c = g.puissance ?? g.energie!, courbe = courbeCapteur(c, r, t);
    donnee.courbe = { appareil: g.prise.id, unite: g.puissance ? 'W' : 'kWh', ...(courbe ? { donnee: courbe } : {}) };
  }
  return { etat: 'ok', at: t, donnee };
}

/** Le texte dit dans une conversation (la page, elle, dessine la donnée). */
function texteDe(e: EtatEnergie): string {
  const fin = 'Sans compteur, Odin ne connaît pas l\'énergie de toute la maison : seulement ce que mesurent tes prises.';
  if (e.etat === 'refuse') return 'Seul le propriétaire voit ce que mesurent les prises.';
  if (e.etat === 'vide') return `Aucune prise qui mesure sa consommation. ${fin}`;
  if (e.etat !== 'ok') return 'Odin ne lit pas les appareils de la maison en ce moment.';
  const d = e.donnee as { maintenant: { w?: number; lues: number; prises: number }; prises: number; jour?: { etat: string; donnee?: { total?: { kwh: number } } } };
  const m = d.maintenant, kwh = d.jour?.etat === 'ok' ? d.jour.donnee?.total?.kwh : undefined;
  return [
    `Prises qui mesurent : ${d.prises}.`,
    m.prises ? (m.w !== undefined ? `Maintenant : ${m.w} W (${m.lues} sur ${m.prises} lues).` : 'Maintenant : puissance non lue.') : '',
    kwh !== undefined ? `Aujourd'hui : ${kwh} kWh.` : 'Aujourd\'hui : pas encore de relevé.',
    fin,
  ].filter(Boolean).join(' ');
}

/**
 * L'action « Ce que mesurent tes prises » de Midgard, l'appli de la maison (rangée dans ses actions par
 * modules/midgard.ts) : une lecture, au propriétaire seul. La source est celle des widgets (widgets/source.ts,
 * sourceOdin), chargée à l'appel (pas d'import circulaire avec les modules).
 */
export const ACTION_ENERGIE: Action = {
  id: 'energie_prises', label: 'Ce que mesurent tes prises',
  what: 'La puissance lue maintenant, l\'énergie d\'aujourd\'hui et des 7 derniers jours, prise par prise, d\'après les relevés gardés. Sans compteur, pas l\'énergie de toute la maison',
  read: true, quiet: true, quick: false, external: true, proprietaireSeul: true,
  params: [{ key: 'appareil', label: 'Prise (pour sa courbe des dernières 24 heures)', kind: 'text', default: '' }],
  words: ['ce que mesurent mes prises', 'consommation de mes prises', 'énergie de mes prises', 'energie de mes prises'],
  run: async (_ctx: ModCtx, i: Record<string, unknown>) => {
    const [{ valhallaOf }, { sourceOdin }, { agissant }] = await Promise.all([import('./odin.ts'), import('./widgets/source.ts'), import('./sso/acces.ts')]);
    const v = valhallaOf(); if (!v) return { ok: false, text: 'Les applis d\'Odin ne sont pas démarrées.' };
    // « Propriétaire seul » est déjà vérifié avant l'appel (service.ts) ; ici encore, avant toute lecture.
    const e = await energiePour(!agissant(), sourceOdin(v), s(i.appareil).slice(0, 200));
    return { ok: e.etat !== 'refuse', text: texteDe(e), data: e };
  },
};
