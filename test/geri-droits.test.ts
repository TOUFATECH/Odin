// Méduse, par le VRAI serveur : la console de sécurité (alertes, machine et historique d'une adresse, acquitter, bannir,
// enquêtes, détections) est au propriétaire seul. Sans session, clé d'accès, tablette « maison » et « complet », membre
// avec ou sans le droit sur Méduse : refusés, sans une donnée, rien de changé. Une tablette n'y passe pas non plus par
// la route de SES boutons (où Odin la prend pour « toi » et laisse la « complet » confirmer) : Méduse la refuse elle-même.
// Ce qu'une tablette « complet » lit de la maison, et la vue de Méduse, ne changent pas.
// Aucune vraie commande : le lanceur d'Odin est remplacé AVANT toute action, et un filet fait échouer l'essai si une
// commande de pare-feu partait quand même. Rien ne sort sur Internet.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { noterDetection, ouvrirEnquete } from '../src/valhalla/geri/console.ts';
import { save, setRules, shutdown } from '../src/valhalla/ran.ts';
import { REGLES_ODIN, lireRegles } from '../src/valhalla/ran-regles.ts';
import { decode } from '../src/valhalla/ran-dissect.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const PAREFEU = /\b(sudo|nft|iptables|ip6tables|firewall-cmd|netsh)\b/;
const parties: string[] = [];
for (const k of ['execFile', 'spawn', 'exec', 'execFileSync', 'spawnSync', 'execSync'] as const) {
  const o = (cp as unknown as Record<string, (...a: unknown[]) => unknown>)[k];
  (cp as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => {
    const ligne = [a[0], ...(Array.isArray(a[1]) ? a[1] : [])].map(String).join(' ');
    if (PAREFEU.test(ligne)) { parties.push(ligne.slice(0, 120)); throw new Error('commande de pare-feu refusée par l\'essai'); }
    return o(...a);
  };
}
syncBuiltinESMExports();

const tt = new Banc(), orig = { ...console };
let v: VraiOdin, avecDroit = '', sansDroit = '', cleMaison = '', cleComplet = '';
const MDP = 'une-boussole-sur-la-colline-verte';
const imites: string[] = [], sorties: string[] = [];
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
  // Méduse sans sa veille, Cerbère et Ariane sans leur démarrage ni leur veille (ils interrogent la machine, Ariane lirait le
  // réseau) : leurs actions restent les vraies. Ariane lit un paquet écrit à la main, rangé dans son historique (relecture).
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['geri', 'garmr', 'ran', 'var', 'gladsheim', 'apparence'].includes(m.id)).map((m) => (m.id === 'garmr' || m.id === 'ran' ? { ...m, start: undefined, watch: undefined } : m.id === 'geri' ? { ...m, watch: undefined } : m)) });
  const va = valhallaOf()!;
  const deps = (va as unknown as { deps: { run?: unknown; fetch?: unknown } }).deps;
  deps.run = async (c: string, a: string[]) => { imites.push([c, ...a].join(' ')); return c === 'sh' ? { code: a.join(' ').endsWith('command -v nft') ? 0 : 1, out: '', err: '' } : { code: 0, out: '', err: '' }; };
  deps.fetch = async (u: string | URL) => { sorties.push(String(u)); throw new Error('aucune sortie dans cet essai'); };
  (va as unknown as { ctxs: Map<string, unknown> }).ctxs.clear();
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-a', nom: 'Membre A', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-b', nom: 'Membre B', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'geri']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  for (const appli of ['odin', 'gladsheim']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-b' })).ok, true);
  lierProprietaire(persona()!);
  avecDroit = await entrer('membre-a'); sansDroit = await entrer('membre-b');
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
});
after(async () => { await tt.end(); shutdown(); setRules([]); Object.assign(console, orig); });
const B = (...a: number[]) => Buffer.from(a), u16 = (n: number) => B(n >> 8, n & 255);
/** Un paquet d'Internet vers le bureau à distance d'une machine de la maison : la règle d'Odin 9100006 lève une alerte chez Ariane. */
function paquetAriane(home: string) {
  const tcp = Buffer.concat([u16(40000), u16(3389), B(0, 0, 0, 1), B(0, 0, 0, 0), B(0x50, 0x02), u16(64240), u16(0), u16(0)]);
  const ip = Buffer.concat([B(0x45, 0), u16(20 + tcp.length), u16(0x1234), u16(0x4000), B(64, 6), u16(0), B(198, 51, 100, 23), B(10, 0, 0, 20), tcp]);
  const f = Buffer.concat([B(0xaa, 0xbb, 0xcc, 0, 0, 1), B(0x02, 0, 0, 0, 0, 2), u16(0x0800), ip]);
  setRules(lireRegles(REGLES_ODIN.join('\n')).regles);
  save(home, [Object.assign(decode(new Uint8Array(f), 1, Date.now(), f.length), { origin: 'Odin' })]);
}

const sansDonnee = (b: Record<string, unknown>) => !('data' in b) || b.data === undefined || b.data === null;
const fichiers = () => { const d = valhallaOf()!.ctx('geri').dir; return ['detections.json', 'enquetes.json'].map((f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8') : '')).join('|'); };
const vueMaison = async () => JSON.stringify((await v.json('/api/maison/etat', undefined, { cookie: '', 'x-odin-maison': cleComplet })).body).replace(/"id":"[0-9a-z]+"/g, '"id":"?"').replace(/\d+/g, '0');
const vueMeduse = async () => JSON.stringify(await valhallaOf()!.module('geri')!.view(valhallaOf()!.ctx('geri'), new URLSearchParams())).replace(/\d+/g, '0');

test('Méduse : par le vrai serveur, la console est au propriétaire seul, et jamais depuis une tablette', async () => {
  const va = valhallaOf()!, dir = va.ctx('geri').dir;
  const vueAvant = await vueMaison(), meduseAvant = await vueMeduse();
  paquetAriane(va.ctx('ran').home);
  const d = noterDetection(dir, { sorte: 'port', niveau: 'haute', prog: 'mineur', ip: '203.0.113.70', port: 4444, detail: 'porte dérobée courante' }, Date.now());
  const e = ouvrirEnquete(dir, { titre: 'Enquête d\'essai' }, Date.now());
  const corps = [
    { action: 'alertes', input: {} }, { action: 'pivot', input: { ip: '203.0.113.70' } }, { action: 'acquitter', input: { detection: d.id } },
    { action: 'bannir', input: { detection: d.id } }, { action: 'enquetes', input: { id: e.id } }, { action: 'enquete_ouvrir', input: { titre: 'x', alerte: `m:${d.id}` } },
    { action: 'enquete_ajouter', input: { id: e.id, alerte: `m:${d.id}` } }, { action: 'enquete_commenter', input: { id: e.id, texte: 'x' } }, { action: 'enquete_statut', input: { id: e.id, statut: 'fermée' } },
    { action: 'detections', input: {} },
  ];
  const autres: Array<[string, Record<string, string>]> = [['sans session', { cookie: '' }], ['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }], ['tablette maison', { cookie: '', 'x-odin-maison': cleMaison }], ['tablette complet', { cookie: '', 'x-odin-maison': cleComplet }], ['membre avec le droit', { cookie: avecDroit }], ['membre sans le droit', { cookie: sansDroit }]];
  for (const c of corps) for (const confirm of [false, true]) for (const [qui, h] of autres) {
    const avant = fichiers(), r = await v.json('/api/valhalla/act', { module: 'geri', ...c, confirm }, h);
    assert.ok(r.status !== 200 || r.body.ok === false, `${c.action} · ${qui} (confirm ${confirm}) : ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
    assert.ok(sansDonnee(r.body), `${c.action} · ${qui} : aucune donnée`);
    assert.ok(!('confirm' in r.body), `${c.action} · ${qui} : la question ne lui est pas montrée`);
    assert.equal(fichiers(), avant, `${c.action} · ${qui} : rien de changé`);
    assert.doesNotMatch(JSON.stringify(r.body), /service sensible|198\.51\.100\.23/, `${c.action} · ${qui} : rien d'Ariane par le détour de Méduse`);
  }
  // Ni directement chez Ariane (ce que Méduse lit pour le propriétaire).
  for (const [action, input] of [['journal', { sorte: 'alertes' }], ['anomalies', {}], ['paquet', { id: 1 }], ['regles', {}]] as const) for (const [qui, h] of autres) {
    const r = await v.json('/api/valhalla/act', { module: 'ran', action, input }, h);
    assert.ok(r.status !== 200 || r.body.ok === false, `ran.${action} · ${qui}`); assert.ok(sansDonnee(r.body), `ran.${action} · ${qui}`);
    assert.doesNotMatch(JSON.stringify(r.body), /service sensible|198\.51\.100\.23/, `ran.${action} · ${qui}`);
  }
  // La route des boutons de tablette (un bouton qu'il aurait posé) : Odin y prend la tablette pour « toi » ; Méduse refuse.
  va.ctx('gladsheim').saveSettings({ tiles: corps.map((c, n) => ({ id: `essai-${n}`, label: `Essai ${n}`, module: 'geri', action: c.action, input: c.input, icon: '🛡' })) });
  for (const [n, c] of corps.entries()) for (const [qui, cle] of [['maison', cleMaison], ['complet', cleComplet]] as const) for (const confirm of [false, true]) {
    const avant = fichiers(), r = await v.json('/api/maison/bouton', { id: `essai-${n}`, confirm }, { cookie: '', 'x-odin-maison': cle });
    const dit = `bouton ${c.action} (${qui}, confirm ${confirm}) : ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`;
    assert.ok(r.status !== 200 || r.body.ok === false, dit);
    assert.ok(sansDonnee(r.body), dit); assert.equal(fichiers(), avant, `${dit} : rien de changé`);
    if (qui === 'complet' && (confirm || !r.body.confirm)) assert.match(String(r.body.text), /avec la session du propriétaire seulement/, dit);
    else assert.ok(String(r.body.text ?? r.body.confirm ?? '').length > 10, dit);
  }
  va.ctx('gladsheim').saveSettings({ tiles: undefined });
  assert.ok(!imites.some((x) => x.startsWith('nft')), 'aucune commande de pare-feu, même imitée');
  assert.equal(await vueMaison(), vueAvant, 'la tablette « complet » ne lit rien de plus');
  assert.equal(await vueMeduse(), meduseAvant, 'la vue de Méduse ne change pas');
  // Le propriétaire, lui : il lit, et « Bannir » lui pose la question (adresse, durée), puis Cerbère bannit (pare-feu imité).
  const a = await v.json('/api/valhalla/act', { module: 'geri', action: 'alertes', input: {} });
  assert.equal(a.body.ok, true, String(a.body.text));
  assert.ok((a.body.data as { lignes: Array<{ ref: string }> }).lignes.some((x) => x.ref === `m:${d.id}`));
  // La vraie Ariane a répondu à Méduse : son alerte, avec le numéro de son paquet, que le propriétaire ouvre chez elle.
  assert.equal((a.body.data as { ariane: string }).ariane, '', 'Ariane a répondu');
  const aa = (a.body.data as { lignes: Array<{ ref: string; source: string; titre: string; paquet?: number }> }).lignes.find((x) => x.source === 'Ariane' && x.ref.startsWith('a:'));
  assert.ok(aa && /service sensible/.test(aa.titre) && aa.paquet, JSON.stringify(a.body.data).slice(0, 300));
  const pq = await v.json('/api/valhalla/act', { module: 'ran', action: 'paquet', input: { id: aa.paquet } });
  assert.equal(pq.body.ok, true, String(pq.body.text)); assert.match(String(pq.body.text), /198\.51\.100\.23/);
  const q = await v.json('/api/valhalla/act', { module: 'geri', action: 'bannir', input: { detection: d.id } });
  assert.match(String(q.body.confirm), /bannir 203\.0\.113\.70 au pare-feu pendant 1 jour/);
  assert.ok(!imites.some((x) => x.startsWith('nft')), 'rien avant son accord');
  const b = await v.json('/api/valhalla/act', { module: 'geri', action: 'bannir', input: { detection: d.id }, confirm: true });
  assert.equal(b.body.ok, true, String(b.body.text));
  assert.ok(imites.some((x) => /^nft add element inet odin garmr4 \{ 203\.0\.113\.70 timeout 86400s \}/.test(x)), String(imites.slice(-3)));
  assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie');
  // Les autres demandes vers dehors (coupées par l'essai) sont la météo de l'écran de la maison, lue par la vue de la tablette.
  assert.deepEqual(sorties.filter((u) => !/^https:\/\/geocoding-api\.[a-z-]+\.com\//.test(u)), [], 'Méduse n\'a rien demandé dehors');
});
