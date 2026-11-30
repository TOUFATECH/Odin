// Qui voit quoi, widget par widget (maquette validée « Accueil », lot 24c) : le filet de sûreté du serveur.
// Rien ne change à l'écran. Deux usages :
//   - l'écran de la maison (/api/maison/etat, maison-api.ts) ne garde, de ses pages, que les widgets que le public de
//     leur sorte permet à qui regarde (lot 23 : droitDeVoir) ;
//   - la route /api/widgets/donnees rend la donnée des widgets de la fenêtre, par « la donnée d'un widget »
//     (donneeWidget), dans l'un des cinq états : au propriétaire (sa session), et à un membre connecté.
//   - la même route, avec « ?plan=maison », rend le plan de la maison 3D à la page qui le visite (lot 55,
//     maison3d/visite.ts) : au propriétaire, et à un membre qui a le droit sur Hestia, sans les appareils.
//   - « Aménager » (lot 56) : POST sur la même route, « ?plan=maison », écrit le plan entier, et « ?plan=maison&liste=
//     appareils » rend les appareils qu'on peut y relier : au propriétaire SEUL, par sa session (maison3d/amenager.ts).
// Un membre (validé le 26/11, sa question 15, réponse b) : la garde des membres (sso/garde.ts) laisse passer cette
// seule route de /api/widgets/. Il reçoit la donnée d'un widget s'il a le droit sur chaque appli lue ; un widget qui lit
// une appli de la vie privée lui reste fermé, sauf si le propriétaire le lui a ouvert, à lui, pour cette appli
// (widgets/ouvertures.ts). La lecture est faite en son nom : une appli qui montre moins à un membre (Sphinx : son seul
// appareil) lui montre moins ici aussi. Sa page ne demande plus la vue d'une appli pour dessiner un widget.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defaultLayout, fenetreRangee, sansAccueilDuProprietaire, type FPage, type Layout, type Widget } from '../valhalla/modules/gladsheim.ts';
import { valhallaOf } from '../valhalla/odin.ts';
import { auNomDe } from '../valhalla/sso/acces.ts';
import { aDroit } from '../valhalla/sso/etat.ts';
import { membreDe } from '../valhalla/sso/garde.ts';
import { applisLues, donneeWidget, droitDeVoir, sorteDe, type EtatWidget, type Lecteur, type SourceWidget } from '../valhalla/widgets/index.ts';
import { ouverturesDe } from '../valhalla/widgets/ouvertures.ts';
import { sourceOdin } from '../valhalla/widgets/source.ts';
import { BORNES, ecrirePlan, lirePlan } from '../valhalla/maison3d/plan.ts';
import { appareilsProposes, enregistrerPour } from '../valhalla/maison3d/amenager.ts';
import { visitePour, type SourceVisite } from '../valhalla/maison3d/visite.ts';

type Valhalla = NonNullable<ReturnType<typeof valhallaOf>>;
const json = (res: ServerResponse, code: number, b: unknown) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(b)); };

/**
 * Qui regarde l'écran de la maison. Ta session, ou une clé « complet » : les droits du propriétaire (son choix « Oui,
 * comme aujourd'hui »), sauf les quatre sortes de l'accueil, que droitDeVoir ne rend jamais sur cet écran. Une clé
 * « maison » : une tablette. Ce que le propriétaire a ouvert à une tablette (vie privée, sa réponse b à la question 15)
 * n'a pas encore de lieu où être gardé : rien n'est ouvert, les widgets « vie privée » lui restent fermés.
 */
export function lecteurMaison(full: boolean): Lecteur {
  return full ? { qui: 'proprietaire', ecran: 'maison' } : { qui: 'maison', ecran: 'maison', ouverts: new Set<string>() };
}

/**
 * Un widget peut-il être servi à ce lecteur ? D'abord le public de sa sorte (droitDeVoir : rien n'est lu). À un autre
 * que le propriétaire, jamais un widget dont une appli lue est désactivée (ou absente) : elle ne serait pas lue pour
 * lui, ni son bouton lancé. Pour une sorte qui lance une action (famille « maison » : le bouton), aussi l'action
 * elle-même : grave ou « propriétaire seul », jamais à une tablette ni à un membre. Un droit qu'on n'a pas pu
 * vérifier : non.
 */
export async function widgetPermis(w: Widget, l: Lecteur, src: SourceWidget): Promise<boolean> {
  try {
    if (droitDeVoir(w, l, src)) return false;
    const s = sorteDe(w.kind)!;
    if (l.qui !== 'proprietaire' && applisLues(w, s).some((a) => !src.appli(a))) return false;
    if (s.famille !== 'maison') return true;
    return (await donneeWidget(w, l, src)).etat !== 'refuse';
  } catch { return false; }
}

/** Les pages, chacune réduite aux widgets que ce lecteur peut recevoir (même ordre, mêmes pages). */
export async function pagesPermises<P extends FPage>(v: Valhalla, pages: P[], l: Lecteur, src: SourceWidget = sourceOdin(v)): Promise<P[]> {
  const out: P[] = [];
  for (const p of pages) {
    const ws: Widget[] = [];
    for (const w of p.widgets) if (await widgetPermis(w, l, src)) ws.push(w);
    out.push({ ...p, widgets: ws });
  }
  return out;
}

/**
 * Les pages « écran de la maison » de la fenêtre, filtrées pour ta session (ou une clé « complet ») ou une tablette « maison ».
 * La page « Aujourd'hui » peut en être (validé le 24/11) : ses widgets ordinaires y vont comme ceux d'une autre page, les
 * widgets de l'accueil du propriétaire jamais (droitDeVoir). L'écran de la maison la reçoit comme une page ordinaire :
 * sans son code, avec le nom que le propriétaire lui a donné, sinon « Page N » (jamais le nom de son code) ; une
 * tablette « maison » ne reçoit pas non plus son identifiant (ta session le garde : il sert à y déplacer un module).
 */
export async function pagesMaisonPermises<P extends FPage>(v: Valhalla, pages: P[], full: boolean): Promise<P[]> {
  return (await pagesPermises(v, pages, lecteurMaison(full))).map((p, i) => {
    if (!p.code) return p;
    const { code: _code, ...ordinaire } = p;
    return { ...ordinaire, name: p.name || `Page ${i + 1}`, ...(full ? {} : { id: i.toString(16).padStart(8, '0') }) } as P;
  });
}

/**
 * Le bouton de l'écran de la maison qu'une requête veut lancer (/api/maison/fenetre) : seulement s'il est l'un de ceux
 * servis à qui le demande. Sans cela, une tablette « maison » lancerait un bouton qu'on ne lui montre pas (une appli de
 * la vie privée, une appli désactivée) et en lirait la réponse.
 */
export async function boutonMaison<P extends FPage>(v: Valhalla, pages: P[], id: string, full: boolean): Promise<Widget | undefined> {
  const w = pages.filter((p) => p.maison).flatMap((p) => p.widgets).find((x) => x.id === id && x.kind === 'bouton');
  return w && await widgetPermis(w, lecteurMaison(full), sourceOdin(v)) ? w : undefined;
}

/** La fenêtre rangée (ou celle de départ), comme Hestia la rend : avec la page « Aujourd'hui » (lot 26). */
function fenetreDe(v: Valhalla): Layout {
  try { return fenetreRangee(v.ctx('gladsheim')); } catch { return defaultLayout(v.modules().map((m) => m.id)); }
}

/**
 * Qui regarde l'accueil avec cette session de membre : ses droits d'appli (relus à chaque demande), et ce que le
 * propriétaire lui a ouvert, à lui (par l'identifiant de sa fiche Persona). Sans le droit d'entrer dans Odin, ou sans
 * le droit sur Hestia (la fenêtre est la sienne) : rien.
 */
export function lecteurMembre(v: Valhalla, m: NonNullable<ReturnType<typeof membreDe>>): Lecteur | undefined {
  // La fenêtre est celle de Hestia : sans le droit sur Hestia, sa page n'a pas de fenêtre, et rien d'elle ne lui est dit.
  if (!aDroit(m.ctx, m.p, 'odin') || !aDroit(m.ctx, m.p, 'gladsheim')) return undefined;
  return { qui: 'membre', ecran: 'accueil', peutLire: (appli) => aDroit(m.ctx, m.p, appli), ouverts: new Set(ouverturesDe(v.ctx('gladsheim'), m.p.id)) };
}

/** Où la visite de la maison 3D lit : le plan dans le dossier de Hestia, les appareils comme les widgets les lisent. */
function sourceVisite(v: Valhalla): SourceVisite {
  return {
    active: () => Boolean(v.module('gladsheim')) && v.estActive('gladsheim'),
    lire: () => { const g = v.ctx('gladsheim'); return lirePlan(g.home, g.dir); },
    appareils: async () => { const a = await sourceOdin(v).appareilsMaison?.(); return a ? { appareils: a.appareils } : undefined; },
  };
}

/** Le corps d'une écriture du plan : au plus le double de la taille d'un plan (BORNES.octets), le reste n'est pas lu. */
export const CORPS_PLAN_MAX = BORNES.octets * 2;
const CODES_ECRITURE: Record<string, number> = { refuse: 403, eteinte: 409, conflit: 409, requete: 400, appareils_illisibles: 503, disque: 500 };

/**
 * Aménager la maison 3D (maquette validée, lot 56) : POST /api/widgets/donnees?plan=maison, { plan, rev }. Le propriétaire
 * SEUL, par sa session (sa réponse du 30/11) : un membre est refusé ici avant toute lecture (et la garde des membres ne
 * laisse passer que GET sur cette route) ; la clé d'accès est refusée par cle-acces.ts (tout POST hors de sa liste), une
 * tablette n'arrive jamais ici (server.ts). L'en-tête x-odin est exigé (contre les requêtes d'un autre site). Le corps
 * est borné ; le plan est vérifié en entier, les liens nouveaux vers des appareils aussi (maison3d/amenager.ts), puis
 * écrit avec le contrôle de version : un conflit est dit, rien n'est écrasé.
 */
async function ecrireMaison(req: IncomingMessage, res: ServerResponse, url: URL, proprio: boolean): Promise<void> {
  if (url.searchParams.get('plan') !== 'maison') return json(res, 404, { ok: false, error: 'introuvable' });
  if (!proprio) return json(res, 403, { ok: false, erreur: 'refuse', error: 'réservé au propriétaire' });
  if (req.headers['x-odin'] !== '1') return json(res, 403, { ok: false, error: 'en-tête x-odin manquant' });
  if (!/^application\/json\s*(;|$)/i.test(String(req.headers['content-type'] ?? ''))) return json(res, 415, { ok: false, erreur: 'requete', error: 'JSON attendu' });
  if (Number(req.headers['content-length'] ?? 0) > CORPS_PLAN_MAX) return json(res, 413, { ok: false, erreur: 'trop_grand', chemin: '' });
  const parts: Buffer[] = []; let n = 0;
  for await (const c of req) { n += (c as Buffer).length; if (n > CORPS_PLAN_MAX) return json(res, 413, { ok: false, erreur: 'trop_grand', chemin: '' }); parts.push(c as Buffer); }
  let corps: unknown; try { corps = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return json(res, 400, { ok: false, erreur: 'requete' }); }
  const v = valhallaOf(); if (!v) return json(res, 503, { ok: false, error: 'Les applis d\'Odin ne sont pas démarrées.' });
  const vu = sourceVisite(v);
  const r = await enregistrerPour('proprietaire', corps, { ...vu, ecrire: (plan, rev) => { const g = v.ctx('gladsheim'); return ecrirePlan(g.home, g.dir, plan, rev); } });
  json(res, r.ok ? 200 : CODES_ECRITURE[r.erreur] ?? 400, r);
}

/**
 * Rend true si la requête était pour /api/widgets/. Sur l'accueil, par une session (ni la clé d'API, ni une clé de
 * tablette : server.ts le décide) : celle du propriétaire, ou celle d'un membre (retrouvée ici dans Persona, par son
 * cookie). Rien ici n'est essayable : pas de clé à deviner. La réponse dit qui regarde (`qui`) : la page ne montre les
 * réglages (« ⋯ ») qu'au propriétaire.
 */
export async function widgetsRoute(req: IncomingMessage, res: ServerResponse, url: URL, d: { proprietaire: () => boolean }): Promise<boolean> {
  if (!url.pathname.startsWith('/api/widgets/')) return false;
  const proprio = d.proprietaire(), m = proprio ? undefined : membreDe(String(req.headers.cookie ?? ''));
  if (!proprio && !m) { json(res, 401, { ok: false, error: 'connexion requise' }); return true; }
  if (url.pathname !== '/api/widgets/donnees') { json(res, 404, { ok: false, error: 'introuvable' }); return true; }
  if (req.method === 'POST' && url.searchParams.has('plan')) { await ecrireMaison(req, res, url, proprio); return true; }
  if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'méthode refusée' }); return true; }
  const v = valhallaOf(); if (!v) { json(res, 503, { ok: false, error: 'Les applis d\'Odin ne sont pas démarrées.' }); return true; }
  const l: Lecteur | undefined = m ? lecteurMembre(v, m) : { qui: 'proprietaire', ecran: 'accueil' };
  if (!l) { json(res, 403, { ok: false, error: 'réservé' }); return true; }
  // La maison 3D (maquette validée, lot 55) : son plan, pour la page qui le visite. Le droit est demandé avant toute
  // lecture (droitSurPlan : le propriétaire et les membres ; sa réponse du 30/11), et ce qui part est planPour(…), jamais
  // le plan brut ; l'état des appareils reliés, au propriétaire seul. Un membre doit avoir le droit sur Hestia (lecteurMembre).
  if (url.searchParams.has('plan')) {
    if (url.searchParams.get('plan') !== 'maison') { json(res, 404, { ok: false, error: 'introuvable' }); return true; }
    // Aménager (lot 56) : les appareils qu'on peut relier à un objet, au propriétaire seul (rien n'est lu pour un autre).
    if (url.searchParams.has('liste')) {
      if (url.searchParams.get('liste') !== 'appareils') { json(res, 404, { ok: false, error: 'introuvable' }); return true; }
      if (l.qui !== 'proprietaire' || m) { json(res, 403, { ok: false, error: 'réservé au propriétaire' }); return true; }
      // Hestia désactivée : rien n'est lu, comme pour le plan (relecture du lot 56).
      const sv = sourceVisite(v); let active = false; try { active = sv.active(); } catch { active = false; }
      if (!active) { json(res, 409, { ok: false, erreur: 'eteinte' }); return true; }
      const a = await appareilsProposes(l.qui, sv);
      json(res, a ? 200 : 403, a ? { ok: true, ...a } : { ok: false, error: 'réservé au propriétaire' }); return true;
    }
    const vu = await visitePour(l.qui, sourceVisite(v));
    json(res, vu.etat === 'refuse' ? 403 : 200, { ok: vu.etat !== 'refuse', qui: l.qui, ...vu });
    return true;
  }
  const page = (url.searchParams.get('page') ?? '').slice(0, 40), src = sourceOdin(v);
  // Un membre ne reçoit pas les widgets de l'accueil du propriétaire (lot 26) : ils ne sont pas dans sa fenêtre, rien
  // n'en est dit ici non plus (ni leur identifiant, ni leur page).
  const pages = (m ? sansAccueilDuProprietaire(fenetreDe(v)) : fenetreDe(v)).pages.filter((p) => !page || p.id === page);
  const lireTout = async () => {
    const widgets: Array<{ id: string; kind: string; page: string } & EtatWidget> = [];
    for (const p of pages) for (const w of p.widgets) widgets.push({ id: w.id, kind: w.kind, page: p.id, ...await donneeWidget(w, l, src) });
    return widgets;
  };
  // Pour un membre, tout est lu EN SON NOM : une appli qui montre moins à un membre lui montre moins ici aussi.
  const widgets = m ? await auNomDe({ login: m.p.login, name: m.p.name, groups: m.p.groups }, lireTout) : await lireTout();
  json(res, 200, { ok: true, ecran: 'accueil', qui: l.qui, widgets, at: Date.now() });
  return true;
}
