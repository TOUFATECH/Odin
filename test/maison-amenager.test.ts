// Maison 3D, aménager (maquette validée, lot 56) : l'écriture du plan, et la page.
// - écrire : le propriétaire SEUL ; le droit est demandé avant toute lecture (un membre, une tablette, la clé d'accès,
//   sans session : rien n'est lu, rien n'est écrit) ;
// - le plan est vérifié en entier ; un objet relié : l'appareil existe et son genre correspond ; un lien déjà gardé
//   n'est pas revérifié (un appareil disparu reste « retiré ») ; un conflit de version n'écrase rien ;
// - par la vraie route (POST /api/widgets/donnees?plan=maison) : propriétaire, membre, tablette, clé d'accès, sans
//   session ; en-tête, type, taille, JSON ; la liste des appareils (propriétaire seul) ;
// - à la borne (200 pièces, 2000 objets), l'écriture reste rapide ;
// - la page : rien d'autre ne s'écrit, le nom d'un objet relié n'est jamais celui de l'appareil.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import * as P from '../src/valhalla/maison3d/plan.ts';
import { appareilsProposes, enregistrerPour, genreAppareil, genreCorrespond, sortesPour, type SourceEcriture } from '../src/valhalla/maison3d/amenager.ts';

const PLAN = {
  v: 1, rev: 0, niveaux: 2, style: { mur: '#f2ede4', huisserie: '#1c1f26', toit: 'plat' },
  pieces: [
    { id: 'r1', nom: 'Pièce un', niveau: 0, x: 0, y: 0, largeur: 6, profondeur: 5, sol: 'parquet', ouverte: false, murs: { s: 'baie' } },
    { id: 'r2', nom: '', niveau: 1, x: 0, y: 0, largeur: 6, profondeur: 5, sol: 'moquette', ouverte: false, murs: {} },
  ],
  objets: [
    { id: 'o1', sorte: 'lumiere', nom: '', niveau: 0, x: 2, y: 2, tourne: false, appareil: 'lum-1' },
    { id: 'o2', sorte: 'prise', nom: '', niveau: 0, x: 1, y: 1, tourne: false, appareil: 'disparu' },
    { id: 'o3', sorte: 'canape', nom: '', niveau: 0, x: 1, y: 3, tourne: false },
  ],
};
const garde = () => { const r = P.validerPlan(PLAN); assert.ok(r.ok); return r.plan; };
const LISTE = [{ id: 'lum-1', nom: 'Plafonnier', sorte: 'lumière' }, { id: 'ser-1', nom: 'Porte', sorte: 'serrure' }, { id: 'cap-1', nom: 'Sonde', sorte: 'binary_sensor' }, { id: 'asp-1', nom: 'Robot', sorte: 'aspirateur' }];
function source(o: Partial<SourceEcriture> = {}): SourceEcriture & { lus: string[]; ecrit: unknown[] } {
  const lus: string[] = [], ecrit: unknown[] = [];
  return {
    lus, ecrit,
    active: o.active ?? (() => { lus.push('active'); return true; }),
    lire: o.lire ?? (() => { lus.push('plan'); return { etat: 'ok', plan: garde() }; }),
    ecrire: o.ecrire ?? ((plan, rev) => { lus.push('ecrire'); ecrit.push(plan); return rev === 0 ? { ok: true, plan: { ...plan, rev: 1 } } : { ok: false, erreur: 'conflit', rev: 0 }; }),
    appareils: 'appareils' in o ? o.appareils : async () => { lus.push('appareils'); return { appareils: LISTE }; },
  };
}
const avec = (f: (p: typeof PLAN) => void) => { const p = JSON.parse(JSON.stringify(PLAN)); f(p); return p; };

test('le droit d\'abord : seul le propriétaire écrit ; pour les autres, rien n\'est lu ni écrit', async () => {
  for (const qui of ['membre', 'tablette_maison', 'tablette_complet', 'cle', 'sans_session', 'Proprietaire', '', undefined, { qui: 'proprietaire' }]) {
    const s = source();
    assert.deepEqual(await enregistrerPour(qui, { plan: PLAN, rev: 0 }, s), { ok: false, erreur: 'refuse' }, String(qui));
    assert.deepEqual(s.lus, [], String(qui));
    assert.equal(await appareilsProposes(qui, s), undefined, String(qui)); assert.deepEqual(s.lus, [], String(qui));
  }
});

test('la forme de la demande, Hestia désactivée, un plan refusé : rien n\'est écrit', async () => {
  for (const corps of [null, [], 'x', {}, { plan: PLAN }, { plan: PLAN, rev: -1 }, { plan: PLAN, rev: 1.5 }, { plan: PLAN, rev: '0' }, { plan: null, rev: 0 }]) {
    const s = source(); assert.deepEqual(await enregistrerPour('proprietaire', corps, s), { ok: false, erreur: 'requete' }, JSON.stringify(corps)); assert.deepEqual(s.ecrit, []);
  }
  const eteinte = source({ active: () => false });
  assert.deepEqual(await enregistrerPour('proprietaire', { plan: PLAN, rev: 0 }, eteinte), { ok: false, erreur: 'eteinte' }); assert.deepEqual(eteinte.ecrit, []);
  const cas: Array<[unknown, string, string]> = [
    [avec((p) => { p.pieces[0].largeur = 0.2; }), 'hors_bornes', 'pieces.0.largeur'],
    [avec((p) => { p.pieces[0].nom = '<b>x</b>'; }), 'nom', 'pieces.0.nom'],
    [avec((p) => { p.objets[2].x = 501; }), 'hors_bornes', 'objets.2.x'],
    [avec((p) => { (p.objets[2] as Record<string, unknown>).appareil = 'lum-1'; }), 'appareil', 'objets.2.appareil'],
    [avec((p) => { p.niveaux = 1; }), 'niveau', 'pieces.1.niveau'],
    [{ ...PLAN, pieces: Array.from({ length: 201 }, (_, i) => ({ ...PLAN.pieces[0], id: `p${i}` })) }, 'trop_de_pieces', 'pieces'],
    [{ ...PLAN, objets: Array.from({ length: 2001 }, (_, i) => ({ ...PLAN.objets[2], id: `o${i}` })) }, 'trop_d_objets', 'objets'],
  ];
  for (const [plan, erreur, chemin] of cas) {
    const s = source(); assert.deepEqual(await enregistrerPour('proprietaire', { plan, rev: 0 }, s), { ok: false, erreur, chemin }, erreur); assert.deepEqual(s.ecrit, [], erreur);
  }
});

test('le genre d\'un appareil : en code ou dans le mot du registre ; un objet ne porte que son genre', () => {
  assert.equal(genreAppareil('lumière'), 'light'); assert.equal(genreAppareil('light'), 'light'); assert.equal(genreAppareil('serrure'), 'lock'); assert.equal(genreAppareil('lecteur'), 'media_player');
  assert.equal(genreAppareil('aspirateur'), 'vacuum'); assert.equal(genreAppareil('inconnu'), undefined); assert.equal(genreAppareil(''), undefined); assert.equal(genreAppareil(undefined), undefined);
  assert.deepEqual(sortesPour('lumière'), ['lumiere', 'ruban']); assert.deepEqual(sortesPour('lecteur'), ['tele', 'enceinte']); assert.deepEqual(sortesPour('aspirateur'), []);
  assert.deepEqual(sortesPour('détecteur'), ['capteur']); assert.deepEqual(sortesPour('caméra'), ['camera']); assert.deepEqual(sortesPour('prise'), ['prise']);
  assert.ok(genreCorrespond('serrure', 'serrure')); assert.ok(!genreCorrespond('serrure', 'lumière')); assert.ok(!genreCorrespond('lumiere', 'prise')); assert.ok(!genreCorrespond('canape', 'lumière'));
});

test('les liens : l\'appareil existe et son genre correspond ; un lien gardé n\'est pas revérifié ; liste illisible : refus', async () => {
  // Rien de nouveau (« disparu » est déjà gardé tel quel) : les appareils ne sont même pas lus, le plan est écrit.
  let s = source(); assert.deepEqual(await enregistrerPour('proprietaire', { plan: PLAN, rev: 0 }, s), { ok: true, rev: 1 }); assert.ok(!s.lus.includes('appareils'));
  // Un lien nouveau, inconnu d'Odin.
  s = source(); assert.deepEqual(await enregistrerPour('proprietaire', { plan: avec((p) => { p.objets[0].appareil = 'personne'; }), rev: 0 }, s), { ok: false, erreur: 'appareil_inconnu', chemin: 'objets.0.appareil' }); assert.deepEqual(s.ecrit, []);
  // Une serrure posée sur une lumière : refusée.
  s = source(); assert.deepEqual(await enregistrerPour('proprietaire', { plan: avec((p) => { p.objets[0].sorte = 'serrure'; }), rev: 0 }, s), { ok: false, erreur: 'genre', chemin: 'objets.0.appareil' }); assert.deepEqual(s.ecrit, []);
  // Un objet neuf relié à la serrure ; un capteur sur un détecteur.
  s = source(); const ok = await enregistrerPour('proprietaire', { plan: avec((p) => { p.objets.push({ id: 'o9', sorte: 'serrure', nom: '', niveau: 0, x: 3, y: 4.9, tourne: false, appareil: 'ser-1' }, { id: 'o10', sorte: 'capteur', nom: '', niveau: 1, x: 3, y: 3, tourne: false, appareil: 'cap-1' }); }), rev: 0 }, s);
  assert.deepEqual(ok, { ok: true, rev: 1 }); assert.ok(s.lus.includes('appareils'));
  // Le lien disparu, mais posé sur un autre objet (ou la sorte changée) : nouveau, donc vérifié et refusé.
  s = source(); assert.equal((await enregistrerPour('proprietaire', { plan: avec((p) => { p.objets[1].id = 'o2b'; }), rev: 0 }, s) as { erreur: string }).erreur, 'appareil_inconnu');
  // La liste des appareils ne se lit pas : un lien nouveau est refusé ; sans lien nouveau, le plan s'écrit.
  for (const appareils of [async () => undefined, async () => { throw new Error('muet'); }, undefined]) {
    s = source({ appareils: appareils as SourceEcriture['appareils'] });
    assert.deepEqual(await enregistrerPour('proprietaire', { plan: avec((p) => { p.objets[0].appareil = 'ser-1'; p.objets[0].sorte = 'serrure'; }), rev: 0 }, s), { ok: false, erreur: 'appareils_illisibles' }); assert.deepEqual(s.ecrit, []);
    s = source({ appareils: appareils as SourceEcriture['appareils'] }); assert.equal((await enregistrerPour('proprietaire', { plan: PLAN, rev: 0 }, s)).ok, true);
  }
  // Un plan gardé illisible : tous les liens sont vérifiés.
  s = source({ lire: () => ({ etat: 'illisible' }) }); assert.equal((await enregistrerPour('proprietaire', { plan: PLAN, rev: 0 }, s) as { erreur: string }).erreur, 'appareil_inconnu');
  // Un conflit de version ; le disque.
  s = source(); assert.deepEqual(await enregistrerPour('proprietaire', { plan: PLAN, rev: 4 }, s), { ok: false, erreur: 'conflit', rev: 0 });
  s = source({ ecrire: () => ({ ok: false, erreur: 'disque' }) }); assert.deepEqual(await enregistrerPour('proprietaire', { plan: PLAN, rev: 0 }, s), { ok: false, erreur: 'disque' });
  s = source({ ecrire: () => { throw new Error('x'); } }); assert.deepEqual(await enregistrerPour('proprietaire', { plan: PLAN, rev: 0 }, s), { ok: false, erreur: 'disque' });
});

test('les appareils proposés : au propriétaire seul ; ceux qu\'un objet peut porter, triés, nom court ; illisibles dits', async () => {
  const a = await appareilsProposes('proprietaire', { appareils: async () => ({ appareils: [...LISTE, { id: 'lum-1', nom: 'Double', sorte: 'lumière' }, { id: '', nom: 'Sans id', sorte: 'lumière' }, { nom: 'x', sorte: 'lumière' }, { id: 'long', nom: 'n'.repeat(300), sorte: 'prise' }] }) });
  assert.ok(a?.lus);
  assert.deepEqual(a!.appareils.map((x) => x.id), ['long', 'lum-1', 'ser-1', 'cap-1']);
  assert.deepEqual(a!.appareils.find((x) => x.id === 'lum-1')?.sortes, ['lumiere', 'ruban']); assert.equal(a!.appareils[0].nom.length, 80);
  assert.deepEqual(await appareilsProposes('proprietaire', { appareils: async () => undefined }), { lus: false, appareils: [] });
  assert.deepEqual(await appareilsProposes('proprietaire', {}), { lus: false, appareils: [] });
});

test('à la borne (200 pièces, 2000 objets), vérifier et écrire reste rapide', async () => {
  const t = new T(), home = t.tmp('m3a-'), dir = t.tmp('m3a-d-');
  try {
    const pieces = [], objets = [];
    for (let i = 0; i < 200; i++) pieces.push({ id: `p${i}`, nom: `Pièce ${i}`, niveau: i % 2, x: (i % 20) * 6, y: Math.floor(i / 20) * 5, largeur: 6, profondeur: 5, sol: 'parquet', ouverte: false, murs: { s: 'baie' } });
    for (let k = 0; k < 2000; k++) objets.push({ id: `o${k}`, sorte: k % 3 ? 'lumiere' : 'canape', nom: '', niveau: k % 2, x: (k % 100) * 1.1, y: Math.floor(k / 100) * 2, tourne: false, ...(k % 3 ? { appareil: `a${k}` } : {}) });
    const liste = Array.from({ length: 2000 }, (_, i) => ({ id: `a${i}`, nom: `A${i}`, sorte: 'lumière' }));
    const src: SourceEcriture = { active: () => true, lire: () => P.lirePlan(home, dir), ecrire: (p, r) => P.ecrirePlan(home, dir, p, r), appareils: async () => ({ appareils: liste }) };
    const plan = { v: 1, niveaux: 2, style: {}, pieces, objets };
    let a = performance.now(); const r1 = await enregistrerPour('proprietaire', { plan, rev: 0 }, src); const premier = performance.now() - a;
    assert.deepEqual(r1, { ok: true, rev: 1 });
    a = performance.now(); const r2 = await enregistrerPour('proprietaire', { plan, rev: 1 }, src); const second = performance.now() - a;
    assert.deepEqual(r2, { ok: true, rev: 2 });
    console.log(`borne : première écriture ${premier.toFixed(1)} ms (tous les liens vérifiés), suivante ${second.toFixed(1)} ms`);
    assert.ok(premier < 1500 && second < 1500, `${premier} ${second}`);
  } finally { await t.end(); }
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
let v: VraiOdin, membre = '', cle = '';
const ROUTE = '/api/widgets/donnees?plan=maison';
const gardePlan = () => { const g = valhallaOf()!.ctx('gladsheim'), l = P.lirePlan(g.home, g.dir); assert.notEqual(l.etat, 'illisible'); return (l as { plan: P.PlanMaison }).plan; };
before(async () => {
  for (const k of ['log', 'error', 'warn'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['var', 'gladsheim', 'midgard', 'appareils'].includes(m.id)) });
  const va = valhallaOf()!;
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-a', nom: 'Membre A', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'midgard']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  lierProprietaire(persona()!);
  membre = await entrer(v, 'membre-a', MDP);
  cle = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette', droits: 'complet' })).data as { key: string }).key;
  va.ctx('appareils').saveSettings({ devices: {
    l1: { id: 'l1', name: 'Lampe essai', kind: 'light', room: '', network: 'MQTT', state: 'OFF', stateTopic: 'a/b', commandTopic: 'a/c' },
    s1: { id: 's1', name: 'Verrou essai', kind: 'serrure', room: '', network: 'MQTT', state: 'locked', stateTopic: 'a/d', commandTopic: 'a/e' },
  } });
  const g = va.ctx('gladsheim'), e = P.ecrirePlan(g.home, g.dir, PLAN, 0); assert.ok(e.ok, JSON.stringify(e));
});
after(async () => { await tt.end(); Object.assign(console, orig); });

test('la route : le propriétaire écrit (version suivante) ; un conflit n\'écrase rien', async () => {
  const p0 = gardePlan();
  const neuf = avec((p) => { p.pieces[0].nom = 'Renommée'; p.objets.push({ id: 'o9', sorte: 'serrure', nom: '', niveau: 0, x: 3, y: 4.9, tourne: false, appareil: 's1' }); });
  const r = await v.json(ROUTE, { plan: neuf, rev: p0.rev });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body, { ok: true, rev: p0.rev + 1 });
  const p1 = gardePlan(); assert.equal(p1.pieces[0].nom, 'Renommée'); assert.equal(p1.objets.find((o) => o.id === 'o9')?.appareil, 's1');
  // Une page restée sur l'ancienne version : conflit, rien n'est écrasé.
  const c = await v.json(ROUTE, { plan: PLAN, rev: p0.rev });
  assert.equal(c.status, 409); assert.deepEqual(c.body, { ok: false, erreur: 'conflit', rev: p1.rev }); assert.equal(gardePlan().pieces[0].nom, 'Renommée');
  // Un lien de mauvais genre (une serrure sur la lampe), un appareil inconnu : refusés, rien n'est écrit.
  for (const [app, erreur] of [['l1', 'genre'], ['personne', 'appareil_inconnu']] as const) {
    const m = await v.json(ROUTE, { plan: avec((p) => { p.objets.push({ id: 'o9', sorte: 'serrure', nom: '', niveau: 0, x: 3, y: 4.9, tourne: false, appareil: app }); }), rev: p1.rev });
    assert.equal(m.status, 400, erreur); assert.deepEqual(m.body, { ok: false, erreur, chemin: 'objets.3.appareil' }); assert.equal(gardePlan().rev, p1.rev);
  }
  // La liste des appareils (propriétaire) : la lampe (lumière, ruban) et le verrou.
  const l = await v.json(`${ROUTE}&liste=appareils`);
  assert.equal(l.status, 200); assert.equal(l.body.lus, true);
  assert.deepEqual((l.body.appareils as Array<{ id: string; sortes: string[] }>).map((a) => [a.id, a.sortes]), [['l1', ['lumiere', 'ruban']], ['s1', ['serrure']]]);
  assert.equal((await v.json(`${ROUTE}&liste=autre`)).status, 404);
});

test('la route : un membre n\'écrit JAMAIS, même avec l\'en-tête ; ni tablette, ni clé d\'accès, ni sans session', async () => {
  const avant = JSON.stringify(gardePlan()), corps = { plan: { pieces: [], objets: [] }, rev: gardePlan().rev };
  const essais: Array<[Record<string, string>, number]> = [
    [{ cookie: membre }, 403], // la garde des membres ne laisse passer que GET sur cette route
    [{ cookie: '' }, 401], [{ cookie: '', 'x-odin-maison': cle }, 401], [{ cookie: '', authorization: `Bearer ${v.token}` }, 403],
    [{ cookie: membre, authorization: `Bearer ${v.token}` }, 403],
  ];
  for (const [h, statut] of essais) {
    for (const q of [ROUTE, `${ROUTE}&liste=appareils`, '/api/widgets/donnees?plan=maison&plan=maison']) {
      const r = await v.json(q, corps, h); assert.equal(r.status, statut, `${JSON.stringify(h)} ${q}`);
    }
    assert.equal(JSON.stringify(gardePlan()), avant, JSON.stringify(h));
  }
  // La liste des appareils : refusée au membre, sans rien dire d'eux.
  const l = await v.json(`${ROUTE}&liste=appareils`, undefined, { cookie: membre });
  assert.equal(l.status, 403); assert.ok(!/l1|s1|Lampe|Verrou/.test(JSON.stringify(l.body)));
  // Sa page lit le plan ; il ne reçoit toujours aucun identifiant d'appareil.
  const m = await v.json(ROUTE, undefined, { cookie: membre }); assert.equal(m.status, 200); assert.ok(!/"s1"|"l1"|"appareil"/.test(JSON.stringify(m.body)));
});

test('la route : en-tête, type, taille, JSON, plan inconnu ; rien n\'est écrit', async () => {
  const avant = JSON.stringify(gardePlan()), rev = gardePlan().rev, url = `${v.url}${ROUTE}`;
  const envoi = (h: Record<string, string>, body: string) => fetch(url, { method: 'POST', headers: { cookie: v.session, ...h }, body });
  assert.equal((await envoi({ 'content-type': 'application/json' }, JSON.stringify({ plan: PLAN, rev }))).status, 403, 'sans x-odin');
  assert.equal((await envoi({ 'content-type': 'text/plain', 'x-odin': '1' }, JSON.stringify({ plan: PLAN, rev }))).status, 415);
  assert.equal((await envoi({ 'content-type': 'application/json', 'x-odin': '1' }, '{"plan":')).status, 400);
  const gros = await envoi({ 'content-type': 'application/json', 'x-odin': '1' }, JSON.stringify({ plan: PLAN, rev, bourrage: 'x'.repeat(P.BORNES.octets * 2 + 10) }));
  assert.equal(gros.status, 413);
  const r = await v.json('/api/widgets/donnees?plan=autre', { plan: PLAN, rev }); assert.equal(r.status, 404);
  const sansRev = await v.json(ROUTE, { plan: PLAN }); assert.equal(sansRev.status, 400); assert.equal(sansRev.body.erreur, 'requete');
  assert.equal(JSON.stringify(gardePlan()), avant);
  // Hestia désactivée : rien n'est écrit.
  const va = valhallaOf()!; await va.activer('gladsheim', false);
  try { const e = await v.json(ROUTE, { plan: PLAN, rev }); assert.equal(e.status, 409); assert.equal(e.body.erreur, 'eteinte'); } finally { await va.activer('gladsheim', true); }
  assert.equal(JSON.stringify(gardePlan()), avant);
});

// ------------------------------------------------------------------ la page
const SRC = readFileSync(new URL('../src/web/pages/maison-3d.js', import.meta.url), 'utf8');
test('la page : une seule écriture (le plan entier, sa route) ; aucune commande ; aucun HTML collé ; les mots de la maquette', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(SRC));
  assert.ok(!/\/api\/valhalla\/act|\/api\/maison\/|\/api\/action/.test(SRC), 'rien ne se commande d\'ici');
  const posts = [...SRC.matchAll(/fetch\(([^,]+),\s*\{[^}]*method:\s*'([A-Z]+)'/g)].map((m) => [m[1].trim(), m[2]]);
  assert.deepEqual(posts, [['\'/api/widgets/donnees?plan=maison\'', 'POST']], 'une seule écriture : le plan, à sa route');
  assert.match(SRC, /'x-odin': '1'/);
  for (const m of ['Aménager la maison', 'Choisis l\\\'étage, dessine les pièces, nomme-les, pose meubles et appareils.','Choisir / déplacer', 'Dessiner une pièce', 'Domotique', 'Meubles', 'Sans murs (extérieur)', 'Murs, fenêtres et portes', 'Mur de devant', 'Mur du fond', 'Baie vitrée', 'Porte-fenêtre', 'Porte d\\\'entrée','Ouvert (sans mur)', 'Automatique', 'Style de la maison', 'Huisseries, dalles et toit', 'Toit végétal', 'Sans toit', 'Supprimer', 'Dessiner ma maison', 'Annuler', 'Refaire', 'Enregistrer', 'Quitter sans enregistrer', 'Faïence', 'Pelouse', 'Anthracite'])
    assert.ok(SRC.includes(m), m);
  // Le nom d'un objet posé est vide (jamais celui de l'appareil) ; rien ne copie le nom d'un appareil dans un objet.
  assert.match(SRC, /const o = \{ id: nouvelId\('o'\), sorte, nom: '',/);
  assert.ok(!/\.nom\s*=\s*a\.nom|nom:\s*a\.nom/.test(SRC));
  // Aimanté sur 10 cm ; une pièce d'au moins 50 cm ; poignée de 44 px ; les bornes du serveur.
  assert.match(SRC, /const snap = \(v\) => Math\.round\(v \* 10\) \/ 10;/);
  assert.match(SRC, /\.m3-poignee\{[^}]*width:44px;height:44px/);
  assert.match(SRC, /pieces: 200, objets: 2000, niveaux: 8, etendue: 500, pieceMin: 0\.5, nom: 40/);
  for (const [k, n] of Object.entries({ pieces: 200, objets: 2000, niveaux: 8, etendue: 500, pieceMin: 0.5, nom: 40 })) assert.equal((P.BORNES as Record<string, number>)[k], n, k);
  // Le bouton « Aménager » n'est montré qu'au propriétaire ; quitter avec des changements demande ; Échap aussi.
  assert.match(SRC, /donnees\?\.qui === 'proprietaire' && donnees\.plan \? el\('button'/);
  assert.match(SRC, /function quitter\(\) \{ if \(modifie\(\)\) \{ E\.question = \{ sorte: 'quitter' \}/);
  assert.match(SRC, /addEventListener\('cancel', \(e\) => \{ if \(vue\?\.retenir\?\.\(\)\) e\.preventDefault\(\); \}\)/);
  // Rien du plan d'exemple de la maquette.
  for (const n of ['PLAN0', 'Salon', 'Chambre', 'Salle de bain', 'Jardin', 'Terrasse']) assert.ok(!SRC.includes(n), n);
});
