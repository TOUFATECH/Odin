// Maison 3D, le petit widget et l'entrée de menu (maquette validée, lot 57 ; sa réponse 25 : la version du 17/11 ; ses
// réponses du 30/11 : le plan est lu par le propriétaire ET les membres, écrit par le propriétaire seul ; ni tablette
// ni clé d'accès).
// - la sorte « maison_3d » : famille « maison », public « membre » (jamais une tablette), jamais l'écran de la maison ;
// - sa donnée suit la règle de la visite (visitePour) : le droit d'abord, rien n'est lu sans lui ; un membre reçoit
//   l'aperçu sans rien des appareils ; ni nom, ni identifiant, ni appareil dans la donnée ;
// - plan vide : « plan_vide_a_dessiner » au propriétaire (« Dessiner ma maison »), « plan_vide » à un membre ;
// - par la vraie route des widgets : propriétaire, membre avec et sans le droit sur Hestia, tablette, clé d'accès, sans
//   session ; l'écran de la maison ne le sert jamais ;
// - la page : un aperçu immobile (aucune animation, aucune boucle), aucun HTML collé ; l'entrée « Maison 3D » du menu,
//   à sa place, qui ouvre la visite.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import type { Widget } from '../src/valhalla/modules/gladsheim.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { admiseALaMaison, copiable, donneeWidget, droitDeVoir, publicDe, sorteDe, type EtatWidget, type Lecteur, type SourceWidget } from '../src/valhalla/widgets/index.ts';
import type { AppareilVu } from '../src/valhalla/widgets/sorte.ts';
import * as P from '../src/valhalla/maison3d/plan.ts';
import { apercuDe } from '../src/valhalla/maison3d/widget.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const lire = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const CLIENT = lire('src/web/pages/widgets-maison-plan.js'), M3D = lire('src/web/pages/maison-3d.js'), UI = lire('src/web/ui.html'), RENDU = lire('src/web/pages/widgets-rendu.js');
const MAINT = 1_800_000_000_000;
const W = (id = 'c5700001'): Widget => ({ id, kind: 'maison_3d', w: 2, c: 6, r: 4 }) as unknown as Widget;
const LUI: Lecteur = { qui: 'proprietaire', ecran: 'accueil' };
const MEMBRE: Lecteur = { qui: 'membre', ecran: 'accueil', peutLire: (a) => a === 'gladsheim' || a === 'odin' };
type Etat = EtatWidget & { raison?: string; donnee?: Record<string, any> };

const PLAN = {
  v: 1, rev: 3, niveaux: 2, style: { mur: '#e6d3b3', huisserie: '#1c1f26', toit: 'vegetal' },
  pieces: [
    { id: 'r1', nom: 'Nom secret un', niveau: 0, x: 0, y: 0, largeur: 6, profondeur: 5, sol: 'parquet', ouverte: false, murs: { s: 'baie' } },
    { id: 'r2', nom: 'Nom secret deux', niveau: 0, x: 6, y: 0, largeur: 4, profondeur: 5, sol: 'carrelage', ouverte: false, murs: {} },
    { id: 'r3', nom: '', niveau: 1, x: 0, y: 0, largeur: 6, profondeur: 5, sol: 'moquette', ouverte: false, murs: {} },
    { id: 'r4', nom: 'Jardin', niveau: 0, x: 0, y: 5, largeur: 10, profondeur: 4, sol: 'pelouse', ouverte: true, murs: {} },
  ],
  objets: [
    { id: 'o1', sorte: 'lumiere', nom: 'Objet secret', niveau: 0, x: 2, y: 2, tourne: false, appareil: 'lum-1' },
    { id: 'o2', sorte: 'ruban', nom: '', niveau: 0, x: 7, y: 1, tourne: false, longueur: 2, appareil: 'lum-2' },
    { id: 'o3', sorte: 'serrure', nom: '', niveau: 0, x: 1, y: 4.8, tourne: false, appareil: 'ser-1' },
    { id: 'o4', sorte: 'canape', nom: '', niveau: 0, x: 1, y: 3, tourne: false },
    { id: 'o5', sorte: 'prise', nom: '', niveau: 1, x: 1, y: 1, tourne: false },
  ],
};
const garde = (p: unknown = PLAN) => { const r = P.validerPlan(p); assert.ok(r.ok, JSON.stringify(r)); return r.plan; };
const APPAREILS: AppareilVu[] = [
  { id: 'lum-1', nom: 'Plafonnier secret', ids: 'lum-1', piece: '', sorte: 'lumière', etat: 'on', unite: '', marche: 'on', arret: 'off', vuA: MAINT - 1000 },
  { id: 'lum-2', nom: 'Ruban secret', ids: 'lum-2', piece: '', sorte: 'lumière', etat: 'off', unite: '', marche: 'on', arret: 'off', vuA: MAINT - 1000 },
  { id: 'ser-1', nom: 'Verrou secret', ids: 'ser-1', piece: '', sorte: 'serrure', etat: 'locked', unite: '', marche: 'unlocked', arret: 'locked', vuA: MAINT - 1000 },
];

/** Une source qui ne connaît que Hestia (et compte ses lectures). */
function source(lu: P.LecturePlan | undefined, o: { hestia?: boolean; appareils?: AppareilVu[] | 'panne'; sansPlan?: boolean } = {}) {
  const n = { plan: 0, appareils: 0 };
  const src = {
    appli: (id: string) => (id === 'gladsheim' && o.hestia !== false ? { id, name: 'Hestia', family: 'Maison' } : undefined),
    vue: async () => null, action: () => undefined, meteo: async () => undefined,
    lieu: () => ({ choisi: true, nom: '', fuseau: 'UTC', heure12: false }), maintenant: () => MAINT,
    ...(o.sansPlan ? {} : { planMaison: () => { n.plan++; return lu; } }),
    appareilsMaison: async () => { n.appareils++; if (o.appareils === 'panne') throw new Error('muet'); return { unites: 'metrique' as const, appareils: o.appareils ?? APPAREILS }; },
  } as SourceWidget;
  return { src, n };
}
const etat = async (l: Lecteur, src: SourceWidget) => (await donneeWidget(W(), l, src)) as Etat;

// ------------------------------------------------------------------ la sorte et ses droits

test('la sorte : famille « maison », Hestia, la taille de la maquette, posable ; propriétaire et membres, jamais une tablette ni l\'écran de la maison', () => {
  const s = sorteDe('maison_3d')!;
  assert.ok(s, 'déclarée');
  assert.equal(s.famille, 'maison'); assert.deepEqual(s.applis, ['gladsheim']); assert.equal(s.posable, true);
  assert.deepEqual([[...s.taille.mini], s.taille.r], [[4, 3], 4]);
  assert.equal(publicDe(s), 'membre'); assert.equal(s.jamaisALaMaison, true);
  assert.equal(admiseALaMaison('maison_3d'), false); assert.equal(copiable('maison_3d'), false);
  const app = { appli: (id: string) => (id === 'gladsheim' ? { id, name: 'Hestia', family: 'Maison' } : undefined) };
  assert.equal(droitDeVoir(W(), LUI, app), undefined);
  assert.equal(droitDeVoir(W(), MEMBRE, app), undefined);
  assert.deepEqual(droitDeVoir(W(), { qui: 'membre', ecran: 'accueil', peutLire: () => false }, app), { etat: 'refuse', raison: 'appli_fermee', appli: 'gladsheim' });
  for (const l of [{ qui: 'maison', ecran: 'maison' }, { qui: 'maison', ecran: 'accueil' }, { qui: 'proprietaire', ecran: 'maison' }, { qui: 'membre', ecran: 'maison', peutLire: () => true }, { qui: 'cle', ecran: 'accueil' }] as Lecteur[]) {
    assert.equal(droitDeVoir(W(), l, app)?.etat, 'refuse', JSON.stringify(l));
  }
});

test('le droit d\'abord : pour une tablette, l\'écran de la maison, un membre sans Hestia, rien n\'est lu (ni le plan, ni les appareils)', async () => {
  for (const l of [{ qui: 'maison', ecran: 'maison' }, { qui: 'proprietaire', ecran: 'maison' }, { qui: 'membre', ecran: 'accueil', peutLire: () => false }, { qui: 'x', ecran: 'accueil' }] as Lecteur[]) {
    const { src, n } = source({ etat: 'ok', plan: garde() });
    assert.equal((await etat(l, src)).etat, 'refuse', JSON.stringify(l));
    assert.deepEqual(n, { plan: 0, appareils: 0 }, JSON.stringify(l));
  }
  // Hestia désactivée : rien n'est lu.
  const { src, n } = source({ etat: 'ok', plan: garde() }, { hestia: false });
  assert.deepEqual(await etat(LUI, src), { etat: 'source_absente', raison: 'appli_absente' }); assert.deepEqual(n, { plan: 0, appareils: 0 });
  // Une source qui ne sait pas lire le plan : « pas encore lu », jamais une maison inventée.
  assert.deepEqual(await etat(LUI, source(undefined, { sansPlan: true }).src), { etat: 'source_absente', raison: 'pas_encore_lu' });
});

test('plan vide : au propriétaire « plan_vide_a_dessiner » (Dessiner ma maison), à un membre « plan_vide » ; illisible : dit, sans rien toucher', async () => {
  assert.deepEqual(await etat(LUI, source({ etat: 'vide', plan: P.planVide() }).src), { etat: 'vide', raison: 'plan_vide_a_dessiner' });
  assert.deepEqual(await etat(MEMBRE, source({ etat: 'vide', plan: P.planVide() }).src), { etat: 'vide', raison: 'plan_vide' });
  for (const l of [LUI, MEMBRE]) assert.deepEqual(await etat(l, source({ etat: 'illisible' }).src), { etat: 'vide', raison: 'plan_illisible' });
});

test('le propriétaire : l\'aperçu (pièces, étages, sols, murs), les lumières VRAIMENT allumées ; ni nom, ni identifiant, ni appareil', async () => {
  const { src, n } = source({ etat: 'ok', plan: garde() });
  const e = await etat(LUI, src);
  assert.equal(e.etat, 'ok'); assert.equal((e as { at: number }).at, MAINT); assert.deepEqual(n, { plan: 1, appareils: 1 }, 'le plan lu une seule fois');
  assert.deepEqual(e.donnee, {
    niveaux: 2, mur: '#e6d3b3', toit: 'vegetal', appareils: 4,
    pieces: [
      { x: 0, y: 0, l: 6, p: 5, n: 0, sol: 'parquet', allumee: true },
      { x: 6, y: 0, l: 4, p: 5, n: 0, sol: 'carrelage' },
      { x: 0, y: 0, l: 6, p: 5, n: 1, sol: 'moquette' },
      { x: 0, y: 5, l: 10, p: 4, n: 0, sol: 'pelouse', ouverte: true },
    ],
    lumieres: { allumees: 1, toutesConnues: true },
  });
  const brut = JSON.stringify(e);
  for (const mot of ['secret', 'Jardin', 'lum-1', 'lum-2', 'ser-1', 'r1', 'o1', 'appareil"', 'nom', 'murs', 'baie']) assert.ok(!brut.includes(mot), `rien de « ${mot} » dans la donnée`);
  // Un appareil muet : son état n'est pas connu, donc rien n'est dit comme « éteint » ; aucune pièce n'est éclairée au hasard.
  const muets = APPAREILS.map((a) => ({ ...a, vuA: MAINT - 3 * 86_400_000 }));
  const m = await etat(LUI, source({ etat: 'ok', plan: garde() }, { appareils: muets }).src);
  assert.deepEqual(m.donnee!.lumieres, { allumees: 0, toutesConnues: false }); assert.ok(!(m.donnee!.pieces as Array<{ allumee?: true }>).some((p) => p.allumee));
  // Les appareils qui ne répondent pas : l'aperçu reste, sans rien dire des lumières.
  const p = await etat(LUI, source({ etat: 'ok', plan: garde() }, { appareils: 'panne' }).src);
  assert.equal(p.etat, 'ok'); assert.equal('lumieres' in p.donnee!, false); assert.ok(!(p.donnee!.pieces as Array<{ allumee?: true }>).some((x) => x.allumee));
  // Toutes éteintes et connues : « toutesConnues », 0 allumée.
  const eteintes = APPAREILS.map((a) => ({ ...a, etat: a.sorte === 'serrure' ? a.etat : 'off' }));
  assert.deepEqual((await etat(LUI, source({ etat: 'ok', plan: garde() }, { appareils: eteintes }).src)).donnee!.lumieres, { allumees: 0, toutesConnues: true });
});

test('un membre : le même aperçu, sans rien des appareils (ni lumière allumée, ni compte des lumières) ; les appareils ne sont pas lus', async () => {
  const { src, n } = source({ etat: 'ok', plan: garde() });
  const e = await etat(MEMBRE, src);
  assert.equal(e.etat, 'ok'); assert.equal(n.appareils, 0, 'les appareils ne sont pas lus pour un membre');
  assert.equal('lumieres' in e.donnee!, false);
  assert.ok(!(e.donnee!.pieces as Array<{ allumee?: true }>).some((p) => p.allumee));
  assert.equal(e.donnee!.appareils, 4, 'le nombre d\'objets appareils posés (la visite les lui montre aussi)');
  assert.ok(!/secret|lum-|ser-/.test(JSON.stringify(e)));
});

test('l\'aperçu est fait de planPour : pur, et sans rien de plus que le plan de cette personne', () => {
  const plan = P.planPour(garde(), 'membre')!;
  const a = apercuDe(plan, {}, false);
  assert.deepEqual(Object.keys(a).sort(), ['appareils', 'mur', 'niveaux', 'pieces', 'toit']);
  for (const p of a.pieces) for (const k of Object.keys(p)) assert.ok(['x', 'y', 'l', 'p', 'n', 'sol', 'ouverte', 'allumee'].includes(k), k);
});

// ------------------------------------------------------------------ la page (sans document)

const pageVm = () => { const win: Record<string, any> = {}; vm.runInNewContext(CLIENT, { window: win }); return win; };

test('la page : la déclaration (Hestia, 6 × 4, jamais sur l\'écran de la maison, ses trois états vides), un aperçu immobile, aucun HTML collé', () => {
  const win = pageVm(), d = win.OdinWidgetsFamilles[0];
  assert.equal(d.famille, 'maison');
  const s = d.sortes[0];
  assert.equal(s.sorte, 'maison_3d'); assert.equal(s.appli, 'gladsheim'); assert.equal(s.jamaisALaMaison, true); assert.equal(s.proprio, undefined, 'aussi proposée aux membres qui ont Hestia');
  assert.deepEqual({ ...s.poser }, { c: 6, r: 4, pc: 4, pr: 3 });
  assert.deepEqual([...s.vides], ['plan_vide_a_dessiner', 'plan_vide', 'plan_illisible']);
  // Aucune animation, aucune boucle : le dessin est fait une fois.
  assert.doesNotMatch(CLIENT, /requestAnimationFrame|setInterval|setTimeout|@keyframes|animation:|transition:/);
  assert.doesNotMatch(CLIENT, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
  // Les mots de la maquette.
  for (const m of ['Maison 3D', 'touche pour visiter', 'Visiter en 3D', 'Dessiner ma maison', 'Aucune pièce dessinée.']) assert.ok(CLIENT.includes(m), m);
  // Le registre commun la proposera à qui a Hestia (propriétaire ou membre), pas à qui ne l'a pas.
  const w2: Record<string, any> = {}; vm.runInNewContext(CLIENT, { window: w2 }); vm.runInNewContext(RENDU, { window: w2 });
  const R = w2.OdinWidgetsRendu;
  assert.ok(R.posables({ proprio: false, aDroit: (a: string) => a === 'gladsheim' }).some((x: { sorte: string }) => x.sorte === 'maison_3d'));
  assert.ok(!R.posables({ proprio: true, aDroit: () => false }).some((x: { sorte: string }) => x.sorte === 'maison_3d'));
  assert.deepEqual([...R.rendu('maison_3d').vides], ['plan_vide_a_dessiner', 'plan_vide', 'plan_illisible']);
});

test('la page : les polygones de l\'aperçu (sol, deux murs du fond, deux murs bas devant ; une pièce ouverte : son sol), étage par étage', () => {
  const W3 = pageVm().OdinWidgetMaison3D;
  const d = { niveaux: 2, mur: '#e6d3b3', pieces: [{ x: 0, y: 0, l: 6, p: 5, n: 1, sol: 'moquette' }, { x: 0, y: 0, l: 6, p: 5, n: 0, sol: 'parquet', allumee: true }, { x: 0, y: 5, l: 10, p: 4, n: 0, sol: 'pelouse', ouverte: true }] };
  const r = W3.polygones(d);
  // La pièce du rez-de-chaussée est couverte par celle de l'étage : ses murs montent en entier, et sa lumière (vraie)
  // se voit à ses deux fenêtres de devant ; la pièce ouverte n'a que son sol ; l'étage, coupé bas, après.
  assert.equal(r.faces.length, 5 + 2 + 1 + 5);
  assert.deepEqual([...r.faces.map((f: { sorte: string }) => f.sorte).slice(0, 8)], ['sol-allume', 'mur', 'mur', 'mur', 'mur', 'fenetre-allumee', 'fenetre-allumee', 'sol']);
  assert.equal(r.faces[0].fill, '#ffc46b');
  assert.ok(r.boite.l > 0 && r.boite.h > 0);
  // Une donnée abîmée ne dessine rien de faux.
  assert.equal(W3.polygones({ pieces: [{ x: 'a' }, null, { x: 0, y: 0, l: -1, p: 2, n: 0 }, { x: 0, y: 0, l: 1, p: 1, n: 9 }] }).boite, null);
  assert.equal(W3.polygones({ mur: '<b>', pieces: [{ x: 0, y: 0, l: 1, p: 1, n: 0, sol: 'inconnu' }] }).faces[1].fill.startsWith('#'), true);
  // Le sous-titre et les lumières : seulement ce que le serveur a dit.
  assert.equal(W3.sous({ etat: 'ok', donnee: { pieces: d.pieces, appareils: 1 } }), '3 pièces · 1 appareil · touche pour visiter');
  assert.equal(W3.sous({ etat: 'vide', raison: 'plan_vide' }), '');
  assert.equal(W3.lumieres({}, undefined), '');
  assert.equal(W3.lumieres({ lumieres: { allumees: 2, toutesConnues: false } }, undefined), '2 lumières allumées');
  assert.equal(W3.lumieres({ lumieres: { allumees: 0, toutesConnues: false } }, undefined), '');
  assert.equal(W3.lumieres({ lumieres: { allumees: 0, toutesConnues: true } }, undefined), 'Lumières éteintes');
});

test('le menu : « Maison 3D » juste après « Home Assistant », caché au départ, sans data-view ; il ouvre la visite ; la palette le trouve', () => {
  const i = UI.indexOf('id="sideNav"'), m = UI.slice(UI.lastIndexOf('<nav', i), UI.indexOf('</nav>', i));
  const ha = m.indexOf('id="navMaison"'), m3 = m.indexOf('id="navMaison3d"'), apps = m.indexOf('data-view="apps"');
  assert.ok(ha > 0 && m3 > ha && apps > m3, 'Home Assistant, Maison 3D, Applis');
  const b = /<button class="tab"[^>]*id="navMaison3d"[^>]*>[\s\S]*?<\/button>/.exec(m)![0];
  assert.match(b, / hidden>/); assert.doesNotMatch(b, /data-view=/); assert.match(b, /aria-haspopup="dialog"/); assert.match(b, /<svg class="ic"/);
  assert.match(b, /<span class="lbl">Maison 3D<\/span>/);
  // La barre du bas du téléphone ne change pas (sa réponse du 23/11) : l'entrée est dans « Plus ».
  const bas = UI.slice(UI.indexOf('<nav class="bnav"'), UI.indexOf('</nav>', UI.indexOf('<nav class="bnav"')));
  assert.ok(!bas.includes('Maison 3D'));
  // La page de la maison 3D montre l'entrée seulement si la liste des applis de qui regarde a Hestia, et l'ouvre.
  const win: Record<string, any> = {}; vm.runInNewContext(M3D, { window: win });
  const montrer = win.OdinMaison3D.menu.montrer;
  assert.equal(montrer(['odin', 'gladsheim']), true); assert.equal(montrer([{ id: 'gladsheim' }]), true);
  for (const x of [null, undefined, [], ['midgard'], 'gladsheim', [{ id: 'gladsheim2' }]]) assert.equal(montrer(x), false, JSON.stringify(x));
  assert.match(M3D, /e\.addEventListener\('click', \(\) => \{\s+if \(e\.hidden\) return;[\s\S]{0,200}const d = ouvrir\(e\);/);
  assert.match(UI, /const m3 = \$\('#navMaison3d'\); if \(m3 && !m3\.hidden\) out\.push\(\{ g: 'Aller à', label: m3\.querySelector\('\.lbl'\)\.textContent\.trim\(\), run: \(\) => m3\.click\(\) \}\);/);
  // « Dessiner ma maison » ouvre la visite déjà en « Aménager », sur un plan vide seulement (entrerPlan redemande le droit).
  assert.match(M3D, /if \(o\.amenager === true && !detruit && donnees\?\.etat === 'vide'\) entrerPlan\(\);/);
});

// ------------------------------------------------------------------ par la vraie route

const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, avecDroit = '', sansDroit = '', cleMaison = '', cleComplet = '';
const MDP = 'un-manguier-au-bord-du-chemin-57';
const PAGE = 'b5700001', PAGE_MAISON = 'b5700002', ID = 'd5700001';
const FENETRE = { pages: [
  { id: PAGE, name: 'Maison', widgets: [{ id: ID, kind: 'maison_3d', w: 2, c: 6, r: 4, pc: 4, pr: 3 }] },
  { id: PAGE_MAISON, name: 'Au mur', maison: true, widgets: [{ id: 'd5700002', kind: 'maison_3d', w: 2, c: 6, r: 4 }] },
] };
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string, mdp: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' }); assert.equal(r.status, 303);
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: mdp }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}
type Rendue = { id: string; kind: string; etat: string; raison?: string; donnee?: Record<string, any> };
const donnees = async (h: Record<string, string> = {}) => { const r = await v.json(`/api/widgets/donnees?page=${PAGE}`, undefined, h); return { status: r.status, corps: JSON.stringify(r.body), de: (id: string) => ((r.body.widgets as Rendue[] | undefined) ?? []).find((w) => w.id === id) }; };
const ecrire = (plan: unknown) => { const g = valhallaOf()!.ctx('gladsheim'), l = P.lirePlan(g.home, g.dir), rev = l.etat === 'illisible' ? 0 : l.plan.rev; const e = P.ecrirePlan(g.home, g.dir, plan, rev); assert.ok(e.ok, JSON.stringify(e)); };

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['var', 'gladsheim', 'midgard', 'appareils'].includes(m.id)) });
  const va = valhallaOf()!;
  for (const login of ['membre-a', 'membre-b']) assert.equal((await va.act('var', 'ajouter', { login, nom: login, groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  assert.equal((await va.act('var', 'donner_acces', { appli: 'odin', qui: '@membre-b' })).ok, true);
  lierProprietaire(persona()!);
  avecDroit = await entrer('membre-a', MDP); sansDroit = await entrer('membre-b', MDP);
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
  va.ctx('appareils').saveSettings({ devices: { l1: { id: 'l1', name: 'Lampe essai secrète', kind: 'light', room: '', network: 'MQTT', state: 'ON', stateTopic: 'a/b', commandTopic: 'a/c' } } });
  const r = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify(FENETRE) }); assert.equal(r.ok, true, r.text);
});
after(async () => { await tt.end(); Object.assign(console, orig); });

test('vrai Odin : plan vide → « Dessiner ma maison » au propriétaire, « vide » au membre qui a Hestia', async () => {
  const lui = await donnees(); assert.equal(lui.status, 200);
  assert.deepEqual([lui.de(ID)!.etat, lui.de(ID)!.raison], ['vide', 'plan_vide_a_dessiner']);
  const m = await donnees({ cookie: avecDroit }); assert.equal(m.status, 200);
  assert.deepEqual([m.de(ID)!.etat, m.de(ID)!.raison], ['vide', 'plan_vide']);
});

test('vrai Odin : le plan dessiné ; le propriétaire voit sa lumière allumée ; le membre l\'aperçu sans rien des appareils ; sans Hestia, rien', async () => {
  ecrire({ ...PLAN, rev: 0, objets: [{ id: 'o1', sorte: 'lumiere', nom: 'Objet secret', niveau: 0, x: 2, y: 2, tourne: false, appareil: 'l1' }, { id: 'o4', sorte: 'canape', nom: '', niveau: 0, x: 1, y: 3, tourne: false }] });
  const lui = await donnees(), w = lui.de(ID)!;
  assert.equal(w.etat, 'ok', JSON.stringify(w));
  assert.equal(w.donnee!.pieces.length, 4); assert.equal(w.donnee!.appareils, 1);
  assert.deepEqual(w.donnee!.lumieres, { allumees: 1, toutesConnues: true }); assert.equal(w.donnee!.pieces[0].allumee, true);
  assert.ok(!/secret|"l1"|Jardin/.test(lui.corps), 'ni nom, ni appareil');
  const m = await donnees({ cookie: avecDroit }), wm = m.de(ID)!;
  assert.equal(wm.etat, 'ok'); assert.equal('lumieres' in wm.donnee!, false); assert.ok(!wm.donnee!.pieces.some((p: { allumee?: true }) => p.allumee));
  assert.ok(!/secret|"l1"|Jardin|allumee/.test(m.corps));
  // Un membre sans le droit sur Hestia : la route ne lui sert rien (la fenêtre est celle de Hestia).
  const s = await donnees({ cookie: sansDroit }); assert.equal(s.status, 403); assert.ok(!/pieces|parquet/.test(s.corps));
  // Hestia désactivée : rien n'est lu.
  const va = valhallaOf()!; await va.activer('gladsheim', false);
  try { const e = await donnees(); assert.ok(!/parquet/.test(e.corps)); assert.notEqual(e.de(ID)?.etat, 'ok'); } finally { await va.activer('gladsheim', true); }
});

test('vrai Odin : une tablette, la clé d\'accès, sans session : rien ; l\'écran de la maison ne sert jamais ce widget, même par une clé « complet »', async () => {
  for (const h of [{ cookie: '', 'x-odin-maison': cleMaison }, { cookie: '', 'x-odin-maison': cleComplet }, { cookie: '', authorization: `Bearer ${v.token}` }, { cookie: '' }] as Array<Record<string, string>>) {
    const r = await donnees(h); assert.equal(r.status, 401, JSON.stringify(h)); assert.ok(!/parquet|pieces/.test(r.corps), JSON.stringify(h));
  }
  for (const h of [{ cookie: '', 'x-odin-maison': cleMaison }, { cookie: '', 'x-odin-maison': cleComplet }, {}] as Array<Record<string, string>>) {
    const r = await v.json('/api/maison/etat', undefined, h);
    const corps = JSON.stringify(r.body);
    assert.ok(!corps.includes('maison_3d') && !corps.includes('d5700002'), `l'écran de la maison ne porte pas le widget (${JSON.stringify(h)})`);
  }
});
