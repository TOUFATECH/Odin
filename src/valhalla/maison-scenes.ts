// Créer et modifier une scène depuis l'écran de la maison (lot 47b ; sa réponse du 01/12 : « Oui, construis-le », avec ce
// texte : « Créer et modifier une scène depuis l'écran de la maison, avec ta session seulement, jamais depuis une tablette
// au mur. »).
// - Une étape de scène peut piloter une autre appli (« appli.action = valeur ») : écrire une scène est donc réservé au
//   propriétaire EN PERSONNE. Les actions sont « propriétaire seul » (refusées côté serveur à un membre, à une clé
//   d'accès, à une automatisation) et chacune refuse encore elle-même, AVANT de lire ou d'écrire quoi que ce soit, une
//   tablette de l'écran de la maison (même « complet » : sur ses routes, Odin agit pour elle comme pour lui) et un membre.
// - La donnée rangée reste celle de Midgard : `{ name, steps: [{ appareil, valeur }] }`. Aucune phrase n'y entre : « ce
//   que fait la scène » est écrit par l'interface à partir des vraies étapes.
// - Depuis l'écran, une étape NEUVE ne peut être qu'un appareil de la maison (par son identifiant), jamais une autre
//   appli. Une étape déjà rangée (un appareil écrit par son nom, « appli.action = valeur » créée dans Odin) est désignée
//   par sa place (`garder`) : elle est recopiée telle quelle ; seule la valeur d'une étape d'APPAREIL peut changer.
// - L'écran envoie aussi ce qu'il a vu de la scène (`vu`) : si elle a changé entre-temps (une autre fenêtre, Odin), rien
//   n'est écrit et c'est dit.
// - Une scène qui ouvre la maison (serrure, garage, portail, alarme) garde sa règle : la lancer redemande l'accord à chaque
//   fois (Midgard, sceneRisk). L'écrire ne lance rien et ne contourne rien ; la vérification le dit, étape par étape.
import { tabletteQuiDemande } from './gjoll/session.ts';
import type { Action, ActionResult, ModCtx } from './types.ts';

type Etape = { appareil: string; valeur: string };
type Scene = { name: string; steps: Etape[] };
/** `permise` : ce que l'appareil sait faire (absent : pas de contrôle, pour les essais de la règle seule). */
type Appareil = { id: string; name: string; kind: string; permise?: (valeur: string) => boolean };

/**
 * Ce qu'un appareil sait faire, selon sa sorte : les mêmes ordres que la fenêtre de l'écran (pages/maison-scenes.js,
 * SORTES ; un essai vérifie qu'ils restent les mêmes). Une valeur hors de là (texte libre, message forgé) est refusée.
 */
export const ORDRES_SORTES: Record<string, readonly string[]> = {
  'lumière': ['on', 'off'], prise: ['on', 'off'], ventilateur: ['on', 'off'], volet: ['ouvre', 'ferme'], clim: ['on', 'off'],
  lecteur: ['lecture', 'pause'], aspirateur: ['on', 'off'], serrure: ['verrouille', 'deverrouille'],
};
type Fin = { commande?: unknown; min?: unknown; max?: unknown; liste?: unknown };
/**
 * Les ordres permis à un appareil : ceux de sa sorte, et ceux de ses réglages fins qui se commandent (la même écriture
 * que la fenêtre : « 40 % », « 2700K », « 21 », « effet:… », « mode:… »), un nombre seulement entre ses bornes.
 */
export function ordrePermis(kind: string, fins: Record<string, Fin | undefined> | undefined, valeur: string): boolean {
  if ((ORDRES_SORTES[kind] ?? []).includes(valeur)) return true;
  const f = (code: string) => { const x = fins?.[code]; return x && x.commande === true ? x : undefined; };
  const dans = (x: Fin | undefined, n: number) => Boolean(x) && typeof x!.min === 'number' && typeof x!.max === 'number' && n >= x!.min && n <= x!.max;
  const liste = (x: Fin | undefined, v: string) => Boolean(x) && Array.isArray(x!.liste) && (x!.liste as unknown[]).includes(v);
  let m = /^(\d{1,4}(?:\.\d)?) %$/.exec(valeur);
  if (m) return ['intensite', 'position', 'vitesse'].some((c) => dans(f(c), Number(m![1])));
  if ((m = /^(\d{3,5}(?:\.\d)?)K$/.exec(valeur))) return dans(f('blanc'), Number(m[1]));
  if ((m = /^-?\d{1,3}(?:\.\d)?$/.exec(valeur))) return dans(f('consigne'), Number(valeur));
  if (valeur.startsWith('effet:')) return liste(f('effet'), valeur.slice(6));
  if (valeur.startsWith('mode:')) return liste(f('preset'), valeur.slice(5)) || liste(f('mode'), valeur.slice(5));
  return false;
}

/** Au plus tant de caractères pour un nom (la route de l'écran coupe un nom de scène à 80), une valeur (40, comme un ordre). */
export const NOM_MAX = 80, VALEUR_MAX = 40, ETAPES_MAX = 40;
/** Ce qu'un appareil ne sait pas faire : il se lit seulement (on ne le met pas dans une scène depuis l'écran). */
const LECTURE_SEULE = new Set(['capteur', 'détecteur']);
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const nomPropre = (v: unknown) => s(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
const meme = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Le refus de l'écriture d'une scène quand ce n'est pas le propriétaire en personne : une tablette (sa route pose son nom),
 * un membre de la famille. Rend le résultat à renvoyer, ou rien (permis). Rien n'est lu avant.
 */
export async function refusEcritureScene(): Promise<ActionResult | undefined> {
  const t = tabletteQuiDemande();
  if (t) return { ok: false, text: `Refusé depuis ${t.slice(0, 80)} : une scène se crée et se modifie avec ta session d'Odin, jamais depuis une tablette.`, data: { code: 'session' } };
  const { agissant } = await import('./sso/acces.ts');
  if (agissant()) return { ok: false, text: 'Seul le propriétaire crée et modifie les scènes.', data: { code: 'proprietaire' } };
  return undefined;
}

/**
 * L'action « Créer une scène » d'avant (Midgard), gardée telle quelle, avec la même garde : propriétaire seul, et refusée à
 * une tablette et à un membre avant toute écriture.
 */
export function avecGardeScene(a: Action): Action {
  return { ...a, proprietaireSeul: true, run: async (ctx, i) => (await refusEcritureScene()) ?? a.run(ctx, i) };
}

/** Les étapes envoyées : un tableau, ou son texte JSON (une conversation, un formulaire). */
function etapesRecues(v: unknown): unknown[] | undefined {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string' && v.trim()) { try { const j = JSON.parse(v) as unknown; return Array.isArray(j) ? j : undefined; } catch { return undefined; } }
  return v === undefined || v === '' ? [] : undefined;
}

export type Refus = { ok: false; code: string; place?: number };
export type Pret = { ok: true; scene: Scene; ancienne?: Scene; place: number; ouvrent: number[] };

/**
 * Prépare la scène à ranger, sans rien écrire. `scenes` : celles de Midgard ; `appareils` : ceux de la maison ; `vue` : ce
 * que l'écran reçoit pour une scène (scenesVues, pour lui) ; `sensible` : la règle de l'accord de Midgard.
 * `input` : `nom` ; `ancien` (le nom de la scène modifiée ; vide : une scène neuve) ; `vu` (ce que l'écran a vu de ses
 * étapes, en JSON) ; `etapes` : `{ appareil, valeur }` (un appareil de la maison, par son identifiant) ou `{ garder: n }`
 * (la n-ième étape rangée, telle quelle), ou `{ garder: n, valeur }` (la même étape d'appareil, une autre valeur).
 */
export function preparerScene(input: Record<string, unknown>, scenes: readonly Scene[], appareils: readonly Appareil[], vue: (nom: string) => unknown, sensible: (appareil: string, valeur: string) => unknown): Pret | Refus {
  const nom = nomPropre(input.nom), ancien = nomPropre(input.ancien);
  if (!nom) return { ok: false, code: 'nom_vide' };
  if (nom.length > NOM_MAX) return { ok: false, code: 'nom_long' };
  const place = ancien ? scenes.findIndex((x) => x.name === ancien) : scenes.length;
  if (place < 0) return { ok: false, code: 'scene_inconnue' };
  const ancienne = ancien ? scenes[place] : undefined;
  if (ancienne && s(input.vu) !== JSON.stringify(vue(ancienne.name) ?? null)) return { ok: false, code: 'change_entre_temps' };
  if (scenes.some((x, i) => i !== (ancienne ? place : -1) && meme(x.name, nom))) return { ok: false, code: 'nom_pris' };
  const recues = etapesRecues(input.etapes);
  if (!recues) return { ok: false, code: 'etapes_illisibles' };
  if (!recues.length) return { ok: false, code: 'etapes_vides' };
  if (recues.length > ETAPES_MAX) return { ok: false, code: 'trop_d_etapes' };
  const steps: Etape[] = [], gardees = new Set<number>();
  for (const [i, e] of recues.entries()) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return { ok: false, code: 'etape_illisible', place: i };
    const o = e as Record<string, unknown>, aValeur = Object.hasOwn(o, 'valeur');
    const valeur = aValeur ? nomPropre(o.valeur) : '';
    if (aValeur && !valeur) return { ok: false, code: 'valeur_vide', place: i };
    if (valeur.length > VALEUR_MAX) return { ok: false, code: 'valeur_longue', place: i };
    if (Object.hasOwn(o, 'garder')) {
      const n = o.garder;
      if (!ancienne || typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= ancienne.steps.length || gardees.has(n)) return { ok: false, code: 'etape_inconnue', place: i };
      gardees.add(n);
      const st = ancienne.steps[n];
      if (!aValeur) { steps.push({ appareil: st.appareil, valeur: st.valeur }); continue; }
      // Une étape qui pilote une autre appli (ou qui n'est pas un appareil de la maison) : gardée telle quelle seulement.
      // « Autre appli » se lit comme au lancement (Midgard essaie l'appli AVANT l'appareil) : ce que l'écran reçoit pour
      // cette étape (`appli`), même si un appareil porte ce nom-là.
      const vs = vue(ancienne.name), vn = Array.isArray(vs) ? vs[n] as Record<string, unknown> | undefined : undefined;
      const d = appareils.find((x) => x.id === st.appareil) ?? appareils.find((x) => meme(x.name, st.appareil));
      if (!d || (vn && typeof vn === 'object' && 'appli' in vn)) return { ok: false, code: 'etape_autre_appli', place: i };
      if (d.permise && !d.permise(valeur)) return { ok: false, code: 'valeur_inconnue', place: i };
      steps.push({ appareil: st.appareil, valeur }); continue;
    }
    const id = s(o.appareil), d = appareils.find((x) => x.id === id);
    if (!id || !d) return { ok: false, code: 'appareil_inconnu', place: i };
    if (LECTURE_SEULE.has(d.kind)) return { ok: false, code: 'appareil_lecture', place: i };
    if (!aValeur) return { ok: false, code: 'valeur_vide', place: i };
    if (d.permise && !d.permise(valeur)) return { ok: false, code: 'valeur_inconnue', place: i };
    steps.push({ appareil: d.id, valeur });
  }
  const ouvrent = steps.flatMap((st, i) => (sensible(st.appareil, st.valeur) ? [i] : []));
  return { ok: true, scene: { name: nom, steps }, ...(ancienne ? { ancienne } : {}), place, ouvrent };
}

/** Le refus dit en clair (la page, elle, a ses mots ; une conversation reçoit celui-ci). */
const TEXTES: Record<string, string> = {
  nom_vide: 'Donne un nom à la scène.', nom_long: `Un nom de ${NOM_MAX} caractères au plus.`, nom_pris: 'Une autre scène porte déjà ce nom.',
  scene_inconnue: 'Cette scène n\'existe plus.', change_entre_temps: 'Cette scène a changé entre-temps : rouvre-la pour voir ses étapes d\'aujourd\'hui. Rien n\'est écrit.',
  etapes_illisibles: 'Étapes illisibles.', etapes_vides: 'Ajoute au moins une étape.', trop_d_etapes: `${ETAPES_MAX} étapes au plus.`,
  etape_illisible: 'Étape illisible.', valeur_vide: 'Choisis ce que fait l\'appareil.', valeur_longue: `Une valeur de ${VALEUR_MAX} caractères au plus.`,
  etape_inconnue: 'Étape inconnue.', etape_autre_appli: 'Cette étape pilote une autre appli : elle se garde telle quelle, ou se retire.',
  appareil_inconnu: 'Appareil inconnu dans la maison.', appareil_lecture: 'Cet appareil se lit seulement : il ne fait rien dans une scène.',
  valeur_inconnue: 'Cet appareil ne sait pas faire cela.',
};
const refusDe = (r: Refus): ActionResult => ({ ok: false, text: `${TEXTES[r.code] ?? 'Refusé.'}${r.place !== undefined ? ` (étape ${r.place + 1})` : ''}`, data: { code: r.code, ...(r.place !== undefined ? { place: r.place } : {}) } });

/** Ce qu'il faut à `preparerScene`, lu dans Midgard (chargé à l'appel : pas d'import circulaire avec les modules). */
async function lire(ctx: ModCtx) {
  const m = await import('./modules/midgard.ts');
  const appareils = (await m.homeDevices(ctx).catch(() => [])).map((d) => {
    const fins = m.reglagesDe(d)?.reglages as Record<string, Fin | undefined> | undefined;
    return { id: d.id, name: d.name, kind: d.kind, permise: (v: string) => ordrePermis(d.kind, fins, v) };
  });
  const scenes = m.homeScenes(ctx).map((x) => ({ name: s(x?.name), steps: Array.isArray(x?.steps) ? x.steps.map((st) => ({ appareil: s(st?.appareil), valeur: s(st?.valeur) })) : [] }));
  const vues = m.scenesVues(ctx, true);
  return { scenes, appareils, vue: (nom: string) => vues.find((x) => x.nom === nom)?.etapes, sensible: m.sensitive };
}

export type Lanceur = { sorte: 'bouton' | 'automatisation' | 'reflexe'; nom: string };
const LANCEURS_MAX = 20;
/**
 * Ce qui lance une scène PAR SON NOM (la même règle que le lancement : sans casse) : un bouton de l'écran, un bouton d'une
 * page de l'écran, une automatisation de Talos, le réflexe de la caméra (une scène dont le nom contient « intrusion »).
 * Renommer ou supprimer la scène les laisse sans elle : la fenêtre le dit, en les nommant, avant d'enregistrer.
 */
export async function quiLance(nom: string): Promise<Lanceur[]> {
  const k = nom.toLowerCase(), out: Lanceur[] = [];
  const vise = (o: Record<string, unknown> | undefined) => o?.module === 'midgard' && o.action === 'scene';
  const nomVise = (input: unknown) => { let x = input; if (typeof x === 'string') { try { x = JSON.parse(x) as unknown; } catch { return false; } } return Boolean(x) && typeof x === 'object' && s((x as Record<string, unknown>).scene).trim().toLowerCase() === k; };
  try {
    const v = (await import('./odin.ts')).valhallaOf();
    if (v) {
      const g = v.ctx('gladsheim'), { tilesOf } = await import('./modules/gladsheim.ts');
      for (const t of tilesOf(g)) if (vise(t as unknown as Record<string, unknown>) && nomVise(t.input)) out.push({ sorte: 'bouton', nom: s(t.label) });
      const pages = (g.settings.fenetre as { pages?: unknown } | undefined)?.pages;
      for (const p of Array.isArray(pages) ? pages : []) for (const w of Array.isArray(p?.widgets) ? p.widgets as Array<Record<string, unknown>> : []) if (w?.kind === 'bouton' && vise(w) && nomVise(w.input)) out.push({ sorte: 'bouton', nom: s(w.label) || s(p?.name) });
    }
  } catch { /* l'écran de la maison absent : aucun bouton */ }
  try {
    for (const w of (await import('../tools/draupnir.ts')).draupnirOf()?.list() ?? []) if ((w.nodes ?? []).some((n) => n?.type === 'module.action' && vise(n.params) && nomVise(n.params?.['entrée']))) out.push({ sorte: 'automatisation', nom: s(w.name) });
  } catch { /* Talos arrêté : aucune automatisation lue */ }
  if (/intrusion/i.test(nom)) out.push({ sorte: 'reflexe', nom: 'caméra' });
  return out.slice(0, LANCEURS_MAX).map((x) => ({ sorte: x.sorte, nom: x.nom.slice(0, 80) }));
}

/** « Vérifier une scène » : la même préparation, sans rien écrire ; dit quelles étapes ouvrent la maison. */
export const ACTION_SCENE_VERIFIER: Action = {
  id: 'verifier_scene', label: 'Vérifier une scène', what: 'Ce que ferait une scène avant de l\'enregistrer : ses étapes valables, et celles qui ouvrent la maison (rien n\'est écrit)',
  read: true, quiet: true, quick: false, proprietaireSeul: true,
  params: [{ key: 'nom', label: 'Nom', kind: 'text' }, { key: 'ancien', label: 'Nom de la scène modifiée', kind: 'text', default: '' }, { key: 'etapes', label: 'Étapes (JSON)', kind: 'textarea' }],
  run: async (ctx, i) => {
    const refus = await refusEcritureScene(); if (refus) return refus;
    const l = await lire(ctx), r = preparerScene(i, l.scenes, l.appareils, l.vue, l.sensible);
    // Une scène déjà là : ce qui la lance par son nom (dit avant de la renommer ou de la supprimer).
    const ancien = nomPropre(i.ancien), lanceePar = ancien && l.scenes.some((x) => x.name === ancien) ? { lanceePar: await quiLance(ancien) } : {};
    if (!r.ok) return { ok: true, text: TEXTES[r.code] ?? 'Refusé.', data: { valide: false, code: r.code, ...(r.place !== undefined ? { place: r.place } : {}), ...lanceePar } };
    return { ok: true, text: r.ouvrent.length ? 'Cette scène ouvre la maison : elle te demandera ton accord à chaque lancement.' : 'Scène valable.', data: { valide: true, ouvre: r.ouvrent.length > 0, ouvrent: r.ouvrent, ...lanceePar } };
  },
};

/** « Enregistrer une scène » : créer (sans `ancien`) ou modifier (avec `ancien`). */
export const ACTION_SCENE_ENREGISTRER: Action = {
  id: 'enregistrer_scene', label: 'Enregistrer une scène', what: 'Crée ou modifie une scène depuis l\'écran de la maison : son nom, ses étapes et leur ordre (ta session seulement)',
  quiet: false, quick: false, proprietaireSeul: true,
  params: [{ key: 'nom', label: 'Nom', kind: 'text', required: true }, { key: 'ancien', label: 'Nom de la scène modifiée (vide : une scène neuve)', kind: 'text', default: '' }, { key: 'vu', label: 'Étapes vues', kind: 'text', default: '' }, { key: 'etapes', label: 'Étapes (JSON)', kind: 'textarea', required: true }],
  run: async (ctx, i) => {
    const refus = await refusEcritureScene(); if (refus) return refus;
    const l = await lire(ctx), r = preparerScene(i, l.scenes, l.appareils, l.vue, l.sensible);
    if (!r.ok) return refusDe(r);
    const scenes = [...l.scenes]; if (r.ancienne) scenes[r.place] = r.scene; else scenes.push(r.scene);
    ctx.saveSettings({ scenes });
    const ouvre = r.ouvrent.length ? ' Elle ouvre la maison : elle te demandera ton accord à chaque lancement.' : '';
    return { ok: true, text: `${r.ancienne ? 'Scène modifiée' : 'Scène créée'} : « ${r.scene.name} », ${r.scene.steps.length} étape(s).${ouvre}`, data: { nom: r.scene.name, ouvre: r.ouvrent.length > 0 } };
  },
};

/** « Supprimer une scène » : par son nom, après la confirmation de l'écran (qui dit son nom). */
export const ACTION_SCENE_SUPPRIMER: Action = {
  id: 'supprimer_scene', label: 'Supprimer une scène', what: 'Retire une scène par son nom (ta session seulement)',
  quiet: false, quick: false, proprietaireSeul: true,
  params: [{ key: 'nom', label: 'Nom', kind: 'text', required: true }, { key: 'vu', label: 'Étapes vues', kind: 'text', default: '' }],
  run: async (ctx, i) => {
    const refus = await refusEcritureScene(); if (refus) return refus;
    const l = await lire(ctx), nom = nomPropre(i.nom), place = l.scenes.findIndex((x) => x.name === nom);
    if (place < 0) return refusDe({ ok: false, code: 'scene_inconnue' });
    if (Object.hasOwn(i, 'vu') && s(i.vu) !== JSON.stringify(l.vue(nom) ?? null)) return refusDe({ ok: false, code: 'change_entre_temps' });
    ctx.saveSettings({ scenes: l.scenes.filter((_, k) => k !== place) });
    return { ok: true, text: `Scène supprimée : « ${nom} ».`, data: { nom } };
  },
};

/** Les trois actions de l'écran, à ranger dans celles de Midgard (modules/midgard.ts). */
export const ACTIONS_SCENES_ECRAN: Action[] = [ACTION_SCENE_VERIFIER, ACTION_SCENE_ENREGISTRER, ACTION_SCENE_SUPPRIMER];
