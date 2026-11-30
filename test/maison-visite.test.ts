// Maison 3D, visiter (maquette validée, lot 55) : ce que le serveur rend à la page, et la page elle-même sans navigateur.
// - le droit d'abord : une tablette, la clé d'accès, une visite sans session ne font rien lire ;
// - ce qui part est planPour(…) : un membre ne reçoit aucun identifiant d'appareil, ni aucun état d'appareil ;
// - l'état d'un objet relié est l'état VRAI de l'appareil (rien de deviné), au propriétaire seul ;
// - par la vraie route (GET /api/widgets/donnees?plan=maison), avec la session du propriétaire, celle d'un membre (avec
//   et sans le droit sur Hestia), une clé de tablette, la clé d'accès, et sans session ; Hestia désactivée ;
// - la page : la géométrie (toit, coupe, étages), les mots, aucun HTML collé, aucune donnée de la maquette.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import * as P from '../src/valhalla/maison3d/plan.ts';
import { etatAppareil, visitePour, type SourceVisite } from '../src/valhalla/maison3d/visite.ts';
import type { AppareilVu } from '../src/valhalla/widgets/sorte.ts';

const T0 = Date.UTC(2026, 10, 30, 12);
const appareil = (o: Partial<AppareilVu>): AppareilVu => ({ ids: o.id ?? '', piece: '', sorte: 'lumière', etat: 'on', unite: '', marche: '', arret: '', enLigne: true, vuA: T0 - 1000, ...o });
const PLAN = {
  v: 1, rev: 0, niveaux: 2, style: { mur: '#f2ede4', huisserie: '#1c1f26', toit: 'plat' },
  pieces: [
    { id: 'r1', nom: 'Pièce un', niveau: 0, x: 0, y: 0, largeur: 6, profondeur: 5, sol: 'parquet', ouverte: false, murs: { s: 'baie' } },
    { id: 'r2', nom: 'Pièce deux', niveau: 0, x: 6, y: 0, largeur: 4, profondeur: 5, sol: 'carrelage', ouverte: false, murs: { s: 'porte' } },
    { id: 'r3', nom: '', niveau: 1, x: 0, y: 0, largeur: 6, profondeur: 5, sol: 'moquette', ouverte: false, murs: {} },
    { id: 'r4', nom: 'Dehors', niveau: 0, x: 0, y: 5, largeur: 10, profondeur: 4, sol: 'pelouse', ouverte: true, murs: {} },
  ],
  objets: [
    { id: 'o1', sorte: 'lumiere', nom: '', niveau: 0, x: 2, y: 2, tourne: false, appareil: 'lum-1' },
    { id: 'o2', sorte: 'capteur', nom: '', niveau: 0, x: 7, y: 2, tourne: false, appareil: 'cap-1' },
    { id: 'o3', sorte: 'serrure', nom: '', niveau: 0, x: 8, y: 4.9, tourne: false, appareil: 'ser-1' },
    { id: 'o4', sorte: 'prise', nom: '', niveau: 0, x: 1, y: 1, tourne: false, appareil: 'disparu' },
    { id: 'o5', sorte: 'canape', nom: '', niveau: 0, x: 1, y: 3, tourne: false },
    { id: 'o6', sorte: 'lumiere', nom: '', niveau: 1, x: 2, y: 2, tourne: false, appareil: 'muet-1' },
  ],
};
const planValide = () => { const r = P.validerPlan(PLAN); assert.ok(r.ok); return r.plan; };
const LISTE = [
  appareil({ id: 'lum-1', nom: 'Plafonnier', sorte: 'lumière', etat: 'ON', marche: 'ON', arret: 'OFF' }),
  appareil({ id: 'cap-1', nom: 'Sonde', sorte: 'capteur', etat: '21.5', unite: '°C' }),
  appareil({ id: 'ser-1', nom: 'Porte', sorte: 'serrure', etat: 'locked' }),
  appareil({ id: 'muet-1', nom: 'Lampe', sorte: 'lumière', etat: 'on', enLigne: false }),
];
function source(o: Partial<SourceVisite> & { lus?: string[] } = {}): SourceVisite & { lus: string[] } {
  const lus: string[] = o.lus ?? [];
  return {
    lus,
    active: o.active ?? (() => { lus.push('active'); return true; }),
    lire: o.lire ?? (() => { lus.push('plan'); return { etat: 'ok', plan: planValide() }; }),
    appareils: o.appareils ?? (async () => { lus.push('appareils'); return { appareils: LISTE }; }),
    maintenant: () => T0,
  };
}

test('le droit d\'abord : une tablette, la clé d\'accès, sans session, une autre valeur : rien n\'est lu', async () => {
  for (const qui of ['tablette_maison', 'tablette_complet', 'cle', 'sans_session', 'Proprietaire', '', undefined, { qui: 'proprietaire' }]) {
    const s = source();
    assert.deepEqual(await visitePour(qui, s), { etat: 'refuse' }, String(qui));
    assert.deepEqual(s.lus, [], `${String(qui)} : rien de lu`);
  }
});

test('Hestia désactivée : le plan n\'est pas lu ; un plan illisible est dit, jamais touché ; un plan vide est « vide »', async () => {
  const s = source({ active: () => false });
  assert.deepEqual(await visitePour('proprietaire', s), { etat: 'eteinte' }); assert.deepEqual(s.lus, []);
  assert.deepEqual(await visitePour('membre', source({ lire: () => ({ etat: 'illisible' }) })), { etat: 'illisible' });
  assert.deepEqual(await visitePour('proprietaire', source({ lire: () => { throw new Error('disque'); } })), { etat: 'illisible' });
  const v = source({ lire: () => ({ etat: 'vide', plan: P.planVide() }) }), r = await visitePour('proprietaire', v);
  assert.equal(r.etat, 'vide'); assert.ok(!v.lus.includes('appareils'), 'aucun objet relié : les appareils ne sont pas lus');
});

test('un membre : le plan sans aucun identifiant d\'appareil, et aucun état (les appareils ne sont même pas lus)', async () => {
  const s = source(), r = await visitePour('membre', s);
  assert.equal(r.etat, 'ok');
  if (r.etat !== 'ok') return;
  assert.ok(r.plan.objets.every((o) => o.appareil === undefined), 'aucun identifiant d\'appareil');
  assert.equal(r.plan.objets.length, PLAN.objets.length, 'les objets restent à leur place');
  assert.deepEqual(r.appareils, {}); assert.equal(r.appareilsLus, false);
  assert.ok(!s.lus.includes('appareils'));
  assert.ok(!JSON.stringify(r).includes('lum-1') && !JSON.stringify(r).includes('Plafonnier'));
});

test('le propriétaire : l\'état vrai de chaque objet relié, sans rien deviner ; un appareil disparu est « retiré »', async () => {
  const r = await visitePour('proprietaire', source());
  assert.equal(r.etat, 'ok'); if (r.etat !== 'ok') return;
  assert.equal(r.appareilsLus, true);
  assert.deepEqual(r.appareils.o1, { lien: 'relie', nom: 'Plafonnier', vuA: T0 - 1000, marche: true });
  assert.deepEqual(r.appareils.o2, { lien: 'relie', nom: 'Sonde', vuA: T0 - 1000, valeur: 21.5, unite: '°C' });
  assert.deepEqual(r.appareils.o3, { lien: 'relie', nom: 'Porte', vuA: T0 - 1000, verrou: true });
  assert.deepEqual(r.appareils.o4, { lien: 'retire' });
  assert.equal(r.appareils.o6.muet, true); assert.equal(r.appareils.o6.marche, undefined, 'hors ligne : ni allumé ni éteint');
  assert.equal(r.appareils.o5, undefined, 'un meuble n\'a pas d\'état');
  assert.equal(r.plan.objets.find((o) => o.id === 'o1')?.appareil, 'lum-1', 'le propriétaire garde ses identifiants');
  // Un état qu'Odin ne lit pas : rien n'est dit.
  assert.deepEqual(etatAppareil(appareil({ id: 'x', sorte: 'clim', etat: '23' }), T0), { lien: 'relie', vuA: T0 - 1000 });
  assert.deepEqual(etatAppareil(appareil({ id: 'x', sorte: 'serrure', etat: 'jammed' }), T0), { lien: 'relie', vuA: T0 - 1000 });
  assert.deepEqual(etatAppareil(appareil({ id: 'x', sorte: 'capteur', etat: 'bonjour' }), T0), { lien: 'relie', vuA: T0 - 1000 });
  assert.equal(etatAppareil(appareil({ id: 'x', etat: 'on', vuA: T0 - 2 * 86_400_000 }), T0).muet, true, 'muet depuis plus de 24 h');
  // Les appareils ne se lisent pas : le plan reste visitable, sans état, et sans « retiré » inventé.
  for (const appareils of [async () => undefined, async () => { throw new Error('box'); }]) {
    const x = await visitePour('proprietaire', source({ appareils }));
    assert.equal(x.etat, 'ok'); if (x.etat !== 'ok') continue;
    assert.equal(x.appareilsLus, false); assert.deepEqual(x.appareils, {});
  }
});

// ------------------------------------------------------------------ par la vraie route
const MDP = 'un-sentier-de-sable-sous-les-pins-31';
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(v: VraiOdin, ident: string, mdp: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' }); assert.equal(r.status, 303);
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const html = await r.text(), demande = /name="demande" value="([^"]+)"/.exec(html)![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: mdp }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}
const tt = new T(), orig = { log: console.log, error: console.error, warn: console.warn };
let v: VraiOdin, membre = '', sansHestia = '', cle = '';
const ROUTE = '/api/widgets/donnees?plan=maison';
before(async () => {
  for (const k of ['log', 'error', 'warn'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['var', 'gladsheim', 'midgard', 'appareils'].includes(m.id)) });
  const va = valhallaOf()!;
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-a', nom: 'Membre A', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-b', nom: 'Membre B', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  assert.equal((await va.act('var', 'donner_acces', { appli: 'odin', qui: '@membre-b' })).ok, true);
  lierProprietaire(persona()!);
  membre = await entrer(v, 'membre-a', MDP); sansHestia = await entrer(v, 'membre-b', MDP);
  cle = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette', droits: 'complet' })).data as { key: string }).key;
  const g = va.ctx('gladsheim'), e = P.ecrirePlan(g.home, g.dir, PLAN, 0); assert.ok(e.ok, JSON.stringify(e));
});
after(async () => { await tt.end(); Object.assign(console, orig); });

test('la route : le propriétaire reçoit son plan ; un membre de Hestia le plan sans appareil ; les autres rien', async () => {
  const lui = await v.json(ROUTE);
  assert.equal(lui.status, 200, JSON.stringify(lui.body)); assert.equal(lui.body.qui, 'proprietaire'); assert.equal(lui.body.etat, 'ok');
  assert.equal((lui.body.plan as P.PlanMaison).objets.find((o) => o.id === 'o1')?.appareil, 'lum-1');
  assert.deepEqual((lui.body.appareils as Record<string, { lien: string }>).o4, { lien: 'retire' }, 'aucun de ces appareils n\'existe dans cet Odin : retirés');
  const m = await v.json(ROUTE, undefined, { cookie: membre });
  assert.equal(m.status, 200, JSON.stringify(m.body)); assert.equal(m.body.qui, 'membre');
  assert.ok(!/lum-1|cap-1|ser-1|disparu|"appareil"/.test(JSON.stringify(m.body)), 'aucun identifiant d\'appareil pour un membre');
  assert.deepEqual(m.body.appareils, {});
  // Un membre sans le droit sur Hestia : refusé avant toute lecture (la fenêtre et le plan sont à Hestia).
  const b = await v.json(ROUTE, undefined, { cookie: sansHestia });
  assert.equal(b.status, 403); assert.ok(!JSON.stringify(b.body).includes('Pièce un'));
  // Ni sans session, ni avec une clé de tablette, ni avec la clé d'accès.
  for (const h of [{ cookie: '' }, { cookie: '', 'x-odin-maison': cle }, { cookie: '', authorization: `Bearer ${v.token}` }] as Array<Record<string, string>>) {
    const r = await v.json(ROUTE, undefined, h);
    assert.equal(r.status, 401, JSON.stringify(h)); assert.ok(!JSON.stringify(r.body).includes('Pièce un'));
  }
  // Une autre valeur : introuvable ; une écriture sans version : refusée (l'écriture est au lot 56, maison-amenager.test.ts).
  assert.equal((await v.json('/api/widgets/donnees?plan=autre')).status, 404);
  assert.equal((await v.json(ROUTE, { plan: PLAN })).status, 400);
});

test('la route (relecture) : paramètres doublés, casse, encodage ; ce que la route servait avant ne change pas', async () => {
  // Une valeur seulement : « maison », telle quelle. Le premier « plan » compte (comme partout dans URLSearchParams).
  for (const q of ['plan=MAISON', 'plan=maison%00', 'plan=maison%20', 'plan=', 'plan', 'plan=autre&plan=maison', 'plan=%6Daison%2F..']) {
    const r = await v.json(`/api/widgets/donnees?${q}`);
    assert.equal(r.status, 404, q); assert.ok(!JSON.stringify(r.body).includes('Pièce un'), q);
  }
  const d = await v.json('/api/widgets/donnees?plan=maison&plan=autre&page=accueil');
  assert.equal(d.status, 200); assert.equal(d.body.etat, 'ok');
  // Un membre, même doublé ou mêlé à « page » : jamais un identifiant ni un état d'appareil.
  const m = await v.json('/api/widgets/donnees?page=accueil&plan=maison&plan=maison', undefined, { cookie: membre });
  assert.equal(m.status, 200); assert.ok(!/lum-1|cap-1|ser-1|disparu|"appareil"|"lien"/.test(JSON.stringify(m.body)));
  // Sans « plan » (ou « PLAN ») : la route rend les widgets, comme avant le lot 55, et rien du plan.
  for (const q of ['', '?PLAN=maison', '?page=accueil']) {
    const w = await v.json(`/api/widgets/donnees${q}`);
    assert.equal(w.status, 200, q); assert.ok(Array.isArray(w.body.widgets), q); assert.equal(w.body.plan, undefined, q);
  }
  // Un membre sans Hestia : refusé, quel que soit le paramètre.
  assert.equal((await v.json('/api/widgets/donnees?plan=maison&plan=maison', undefined, { cookie: sansHestia })).status, 403);
});

test('la route : Hestia désactivée, le plan n\'est pas lu', async () => {
  const va = valhallaOf()!;
  await va.activer('gladsheim', false);
  try {
    const r = await v.json(ROUTE);
    assert.equal(r.status, 200); assert.equal(r.body.etat, 'eteinte'); assert.equal(r.body.plan, undefined);
  } finally { await va.activer('gladsheim', true); }
});

// ------------------------------------------------------------------ la page, sans navigateur
const SRC = readFileSync(new URL('../src/web/pages/maison-3d.js', import.meta.url), 'utf8');
function charger() { const w: Record<string, unknown> = {}; vm.runInNewContext(SRC, { window: w, Intl, Math, Number, String, Object, Array, Float32Array, Set, Map, JSON }); return w as { OdinMaison3D: any; OdinPages: Record<string, unknown> }; }

test('la page : façade avec toit, intérieur sans toit et murs coupables, un étage à la fois, rien d\'inventé', () => {
  const { OdinMaison3D: M3, OdinPages } = charger();
  assert.equal(typeof OdinPages.gladsheim, 'function', 'le lien depuis la page de Hestia');
  const plan = planValide();
  const f = M3.construire(plan, { mode: 'facade', etage: null, toit: true, nuit: false }, {});
  const i = M3.construire(plan, { mode: 'interieur', etage: null, toit: true, nuit: false }, {});
  const sansToit = M3.construire(plan, { mode: 'facade', etage: null, toit: false, nuit: false }, {});
  assert.ok(f.opaque.sommets > i.opaque.sommets, 'le toit n\'est pas dessiné à l\'intérieur');
  assert.ok(f.opaque.sommets > sansToit.opaque.sommets, 'le toit peut être caché');
  assert.equal(f.etiquettes.length, 0, 'en façade, pas d\'étiquette'); assert.ok(i.etiquettes.length >= 3);
  assert.ok(i.etiquettes.every((e: { nom: string }) => e.nom), 'une pièce sans nom dit « Pièce »');
  const rdc = M3.construire(plan, { mode: 'interieur', etage: 0, toit: true, nuit: false }, {});
  assert.ok(rdc.touches.every((t: { min: number[] }) => t.min[2] < 2.9), 'l\'étage 0 seul');
  assert.equal(f.niveaux, 2);
  // Les murs portent leur normale (la coupe) ; un meuble, non.
  const d = f.opaque.donnees(); let coupables = 0; for (let k = 0; k < d.length; k += 10) if (d[k + 7] !== 0 || d[k + 8] !== 0) coupables++;
  assert.ok(coupables > 0);
  // La nuit : une pièce n'est éclairée que si une lumière y est VRAIMENT allumée.
  const eteinte = M3.construire(plan, { mode: 'facade', etage: null, toit: true, nuit: true }, {}).opaque.donnees();
  const allumee = M3.construire(plan, { mode: 'facade', etage: null, toit: true, nuit: true }, { o1: { lien: 'relie', marche: true } }).opaque.donnees();
  assert.notDeepEqual([...eteinte.slice(0, 7)], [...allumee.slice(0, 7)], 'le sol de la pièce allumée change');
  // Les ouvertures restent dans le mur, et pas plus de 16 fenêtres sur un très long mur.
  for (const [len, t] of [[1, 'fenetre'], [500, 'fenetre'], [3, 'baie'], [0.6, 'baie'], [1, 'porte'], [6, 'porte'], [2, 'porte_fenetre'], [1, 'passage']] as const) {
    const o = M3.opens(len, t); assert.ok(o.length <= 16);
    for (const x of o) assert.ok(x.a >= -1e-9 && x.b <= len + 1e-9 && x.a < x.b, `${t} ${len}`);
  }
  // Les phrases d'état : seulement ce qui est su.
  assert.equal(M3.texteEtat({ lien: 'relie', marche: true }), 'Allumé');
  assert.equal(M3.texteEtat({ lien: 'relie', verrou: false }), 'Ouverte');
  assert.equal(M3.texteEtat({ lien: 'retire' }), 'Appareil retiré');
  assert.equal(M3.texteEtat({ lien: 'relie', muet: true, marche: true }), 'Sans nouvelles');
  assert.equal(M3.texteEtat({ lien: 'relie' }), '');
  assert.equal(M3.texteEtat(undefined), '');
});

test('la page : aucun HTML collé, aucune bibliothèque, aucune écriture ; les mots et les gestes de la maquette', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(SRC), 'élément par élément');
  assert.ok(!/<script|import\(|https?:\/\//.test(SRC.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), 'aucune bibliothèque, aucune adresse extérieure');
  // Visiter ne commande rien ; la seule écriture est celle d'« Aménager » (lot 56) : le plan entier, à sa route.
  assert.ok(!/method:\s*'(PUT|DELETE|PATCH)'|\/api\/valhalla\/act|\/api\/maison\//.test(SRC), 'rien ne se commande');
  assert.equal([...SRC.matchAll(/method:\s*'POST'/g)].length, 1);
  assert.match(SRC, /\/api\/widgets\/donnees\?plan=maison/);
  for (const m of ['Façade', 'Intérieur', 'Étages', 'Pièces', 'Rez-de-chaussée', 'Zoomer', 'Dézoomer', 'Tourner', 'Nuit', 'Recentrer', 'Toute la maison', 'Glisse pour tourner, molette ou pincement pour zoomer. Touche la maison pour entrer dans une pièce.']) assert.ok(SRC.includes(m), m);
  assert.match(SRC, /prefers-reduced-motion/); assert.match(SRC, /document\.hidden/); assert.match(SRC, /visibilitychange/);
  // Rien du plan d'exemple de la maquette.
  for (const n of ['PLAN0', 'Salon', 'Chambre', 'Salle de bain', 'Jardin', 'Terrasse', '26,5']) assert.ok(!SRC.includes(n), n);
  // Relecture : le moteur de dessin n'est pas réservé à la toute première lecture (une panne d'abord, puis le relevé
  // des 60 s, laissait la 3D sans dessin) ; la phrase « sans 3D » reste après un relevé ; l'ancienne image s'efface
  // quand le plan n'est plus montrable ; le focus revient au bouton même si la page de Hestia a été redessinée.
  assert.ok(!/premier\s*&&\s*!gl/.test(SRC)); assert.match(SRC, /if \(!glEssaye\) \{ glEssaye = true; gl = moteur\(toile\); \}/);
  assert.match(SRC, /etatVide\(gl \? null : \[MOTS\.sansGl\]\)/);
  for (const e of ['refuse', 'illisible', 'vide']) assert.match(SRC, new RegExp(`'${e}'[^\\n]*sansScene\\(\\)`), e);
  assert.match(SRC, /document\.querySelector\('\.m3-lien \.m3-bt'\)/);
});
