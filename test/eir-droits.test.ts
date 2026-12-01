// Hygie, les droits de l'écran de la machine (relecture du lot) : les actions « tableau » et « courbes » et la vue, par
// le vrai serveur. Sans session et avec la clé d'accès : refusées. Une tablette (« maison » ou « complet ») n'a pas de
// chemin vers ces actions. Un membre sans le droit sur Hygie : refusé, sans une valeur. Un membre AVEC le droit lit ce
// qu'il lisait déjà (la vue), mais « Arrêter un processus » ne part jamais de lui (grave : refusé, rien n'est lancé).
// Aucune commande système ne part : `ps` et `kill` sont remplacés (rien ne s'arrête sur la machine d'essai).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const tt = new Banc(), orig = { ...console };
let v: VraiOdin, avecDroit = '', sansDroit = '', cleMaison = '', cleComplet = '';
const MDP = 'une-boussole-sur-la-colline-verte';
const lances: string[] = [];
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' }); assert.equal(r.status, 303);
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: MDP }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['eir', 'var', 'gladsheim', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  // Aucune commande système : ce que lancerait Hygie est noté, jamais lancé.
  const eir = va.module('eir')!;
  for (const a of eir.actions) if (a.id === 'arreter_processus') a.run = async (_c, i) => { lances.push(`kill ${String(i.pid)}`); return { text: 'bouchon' }; };
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-a', nom: 'Membre A', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-b', nom: 'Membre B', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'eir']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  for (const appli of ['odin', 'gladsheim']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-b' })).ok, true);
  lierProprietaire(persona()!);
  avecDroit = await entrer('membre-a'); sansDroit = await entrer('membre-b');
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
});
after(async () => { await tt.end(); Object.assign(console, orig); });

const CORPS = [{ module: 'eir', action: 'tableau', input: { tri: 'memoire' } }, { module: 'eir', action: 'courbes', input: { periode: '1h' } }];
const sansDonnee = (b: Record<string, unknown>) => !('data' in b) || b.data === undefined || b.data === null;

test('Hygie : le propriétaire lit le tableau et les courbes', async () => {
  for (const c of CORPS) { const r = await v.json('/api/valhalla/act', c); assert.equal(r.status, 200); assert.equal(r.body.ok, true, String(r.body.text)); assert.ok(r.body.data, c.action); }
});

test('Hygie : sans session et avec la clé d\'accès, ni tableau ni courbes', async () => {
  for (const c of CORPS) {
    const sans = await v.json('/api/valhalla/act', c, { cookie: '' });
    assert.ok(sans.status === 401 || sans.status === 403, `${c.action} sans session : ${sans.status}`); assert.ok(sansDonnee(sans.body));
    const cle = await v.json('/api/valhalla/act', c, { cookie: '', authorization: `Bearer ${v.token}` });
    assert.equal(cle.status, 403, `${c.action} par la clé d'accès`); assert.ok(sansDonnee(cle.body));
  }
});

test('Hygie : une tablette (« maison » ou « complet ») n\'atteint pas ces actions', async () => {
  for (const cle of [cleMaison, cleComplet]) for (const c of CORPS) {
    const t = await v.json('/api/valhalla/act', c, { cookie: '', 'x-odin-maison': cle });
    assert.notEqual(t.status, 200, `${c.action} par une tablette`); assert.ok(sansDonnee(t.body));
  }
});

test('Hygie : un membre sans le droit est refusé sans une valeur ; avec le droit, « Arrêter » ne part jamais de lui', async () => {
  for (const c of CORPS) { const r = await v.json('/api/valhalla/act', c, { cookie: sansDroit }); assert.equal(r.status, 403, c.action); assert.ok(sansDonnee(r.body)); }
  const vue = await v.json('/api/valhalla/view?id=eir', undefined, { cookie: sansDroit }); assert.equal(vue.status, 403); assert.ok(!('view' in vue.body));
  const lu = await v.json('/api/valhalla/act', CORPS[0], { cookie: avecDroit }); assert.equal(lu.status, 200); assert.equal(lu.body.ok, true);
  for (const confirm of [false, true]) {
    const r = await v.json('/api/valhalla/act', { module: 'eir', action: 'arreter_processus', input: { pid: 4242 }, confirm }, { cookie: avecDroit });
    assert.equal(r.status, 403, `Arrêter par un membre (confirm ${confirm})`);
  }
  for (const confirm of [false, true]) {
    const r = await v.json('/api/valhalla/act', { module: 'eir', action: 'arreter_processus', input: { pid: 4242 }, confirm }, { cookie: '', 'x-odin-maison': cleMaison });
    assert.notEqual(r.status, 200);
  }
  assert.deepEqual(lances, [], 'aucun processus arrêté');
  // Le propriétaire : la confirmation d'abord, puis seulement avec elle.
  const p1 = await v.json('/api/valhalla/act', { module: 'eir', action: 'arreter_processus', input: { pid: 4242 } });
  assert.match(String(p1.body.confirm), /4242/); assert.deepEqual(lances, []);
  const p2 = await v.json('/api/valhalla/act', { module: 'eir', action: 'arreter_processus', input: { pid: 4242 }, confirm: true });
  assert.equal(p2.body.ok, true); assert.deepEqual(lances, ['kill 4242']);
  // Une automatisation : jamais (action grave).
  const auto = await valhallaOf()!.act('eir', 'arreter_processus', { pid: 4242 }, { auto: true, by: 'automatisation' });
  assert.equal(auto.ok, false); assert.deepEqual(lances, ['kill 4242']);
});

// Relecture du 2e lot : « Suivre un poste » (Odin relit un poste toutes les 5 minutes par SSH) est au propriétaire seul.
// Par le vrai serveur : sans session, clé d'accès, tablette « maison » et « complet », membre (avec ou sans le droit sur
// Hygie) : refusé, rien n'est rangé, aucun poste n'est lu. Le transport SSH est remplacé (aucune connexion ne part).
test('Hygie : « Suivre un poste » est au propriétaire seul, refusé côté serveur sans rien ranger ni lire', async () => {
  const { saveMachine } = await import('../src/machines/access.ts');
  const { posteSuiviPour } = await import('../src/valhalla/modules/eir.ts');
  const { SUIVI } = await import('../src/valhalla/eir/suivi.ts');
  const va = valhallaOf()!, ctx = () => va.ctx('eir');
  let lus = 0;
  posteSuiviPour(() => ({ id: 'x', nom: 'x', local: false, has: async () => true, lire: async () => '', systeme: async () => 'linux', run: async () => { lus++; return { code: 1, out: '', err: '' }; } }));
  try {
    saveMachine(ctx().home, { label: 'poste-essai', host: '203.0.113.30', user: 'root', via: 'ssh' });
    const corps = { module: 'eir', action: 'suivre_poste', input: { machine: 'poste-essai' } };
    const autres: Array<[string, Record<string, string>]> = [['sans session', { cookie: '' }], ['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }], ['tablette maison', { cookie: '', 'x-odin-maison': cleMaison }], ['tablette complet', { cookie: '', 'x-odin-maison': cleComplet }], ['membre avec le droit', { cookie: avecDroit }], ['membre sans le droit', { cookie: sansDroit }]];
    for (const [qui, h] of autres) {
      const r = await v.json('/api/valhalla/act', corps, h);
      assert.ok(r.status !== 200 || r.body.ok === false, `${qui} : ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
      assert.deepEqual(ctx().settings.suivis ?? [], [], `${qui} : rien n'est rangé`);
    }
    for (let i = 0; i < 50 && SUIVI.occupe; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(lus, 0, 'aucun poste n\'a été lu');
    // Le propriétaire, lui, peut.
    const p = await v.json('/api/valhalla/act', corps); assert.equal(p.body.ok, true, String(p.body.text)); assert.equal((ctx().settings.suivis as string[]).length, 1);
    for (let i = 0; i < 100 && SUIVI.occupe; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal((await v.json('/api/valhalla/act', { ...corps, input: { machine: 'poste-essai', suivre: false } })).body.ok, true);
  } finally { posteSuiviPour(); SUIVI.etats.clear(); }
});
