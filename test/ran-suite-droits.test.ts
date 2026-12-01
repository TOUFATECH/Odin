// Ariane, relecture de la suite du lot (01/12) : par le VRAI serveur, « Pause », « Ne plus suivre », « Alerte de débit »,
// « Mettre à jour les règles », « Bannir cette adresse » et « Fichiers (web en clair) » sont au propriétaire seul. Sans
// session, clé d'accès, tablette « maison » et « complet », membre avec ou sans le droit sur Ariane : refusés, sans une
// donnée, rien de changé, rien téléchargé, rien banni. Ce qu'une tablette « complet » lit de la maison ne change pas.
// Aucune vraie commande de pare-feu : le lanceur d'Odin est remplacé AVANT toute action, et un filet sur les processus
// fait échouer l'essai si une commande de pare-feu partait quand même. Aucun vrai téléchargement (faux téléchargement).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { decode } from '../src/valhalla/ran-dissect.ts';
import { journal, save } from '../src/valhalla/ran.ts';
import { JEU_PUBLIC } from '../src/valhalla/ran-public.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

// Le filet : une commande de pare-feu (ou sudo) qui partirait vraiment est refusée ET notée (l'essai échoue).
const PAREFEU = /\b(sudo|nft|iptables|ip6tables|firewall-cmd|netsh)\b/; // (Cerbère ne bannit que par nft ou iptables)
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
const imites: string[][] = [], telecharges: string[] = [];
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' }); assert.equal(r.status, 303);
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: MDP }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}
const B = (...a: number[]) => Buffer.from(a), u16 = (n: number) => B(n >> 8, n & 255);
const eth = (body: Buffer) => Buffer.concat([B(0xaa, 0xbb, 0xcc, 0, 0, 1), B(0x02, 0, 0, 0, 0, 2), u16(0x0800), body]);
const ipv4 = (src: string, dst: string, proto: number, body: Buffer) => Buffer.concat([B(0x45, 0), u16(20 + body.length), u16(0x1234), u16(0x4000), B(64, proto), u16(0), B(...src.split('.').map(Number)), B(...dst.split('.').map(Number)), body]);
const tcp = (sp: number, dp: number, flags: number) => Buffer.concat([u16(sp), u16(dp), B(0, 0, 0, 1), B(0, 0, 0, 0), B(0x50, flags), u16(64240), u16(0), u16(0)]);
const PIRATE = '203.0.113.7';

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  // Cerbère sans son démarrage ni sa veille (ils interrogent le pare-feu de la machine) : son action « bannir » reste la vraie.
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['ran', 'garmr', 'var', 'gladsheim', 'apparence'].includes(m.id)).map((m) => (m.id === 'garmr' ? { ...m, start: undefined, watch: undefined } : m)) });
  const va = valhallaOf()!;
  // Le lanceur et le téléchargement d'Odin remplacés AVANT toute action : nft imité (noté), rien d'autre ne part.
  const deps = (va as unknown as { deps: { run?: unknown; fetch?: unknown } }).deps;
  deps.run = async (c: string, a: string[]) => { imites.push([c, ...a]); return c === 'sh' && a.join(' ').includes('command -v nft') ? { code: 0, out: '/usr/sbin/nft', err: '' } : c === 'sh' ? { code: 1, out: '', err: '' } : { code: 0, out: '', err: '' }; };
  // (Les autres applis de cet Odin, la météo de l'accueil par exemple, passent aussi par là : refusées, seules celles du jeu public sont comptées.)
  deps.fetch = async (u: string | URL) => { if (String(u).startsWith(JEU_PUBLIC.adresse)) telecharges.push(String(u)); throw new Error('aucun téléchargement dans cet essai'); };
  (va as unknown as { ctxs: Map<string, unknown> }).ctxs.clear();
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-a', nom: 'Membre A', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-b', nom: 'Membre B', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'ran']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  for (const appli of ['odin', 'gladsheim']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-b' })).ok, true);
  lierProprietaire(persona()!);
  avecDroit = await entrer('membre-a'); sansDroit = await entrer('membre-b');
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
});
after(async () => { await tt.end(); Object.assign(console, orig); });

const sansDonnee = (b: Record<string, unknown>) => !('data' in b) || b.data === undefined || b.data === null;
const regle = () => JSON.stringify(valhallaOf()!.ctx('ran').settings);
const bannis = () => (valhallaOf()!.ctx('garmr').settings.bans as unknown[] | undefined) ?? [];
// Ce que lit une tablette « complet » de la maison, sans les chiffres qui bougent seuls (heures, compteurs, numéros tirés au hasard).
const vueMaison = async () => JSON.stringify((await v.json('/api/maison/etat', undefined, { cookie: '', 'x-odin-maison': cleComplet })).body).replace(/"id":"[0-9a-z]+"/g, '"id":"?"').replace(/\d+/g, '0');

test('Ariane (suite) : par le vrai serveur, les nouvelles actions et Pause, Ne plus suivre, Alerte de débit sont au propriétaire seul', async () => {
  const va = valhallaOf()!, ctx = va.ctx('ran');
  const vueAvant = await vueMaison();
  // Une alerte des règles d'Odin (Internet → bureau à distance d'une machine de la maison), lue par Odin.
  save(ctx.home, [Object.assign(decode(new Uint8Array(eth(ipv4(PIRATE, '10.0.0.20', 6, tcp(40000, 3389, 0x02)))), 1, Date.now(), 54), { origin: 'Odin' })]);
  const alerte = (journal(ctx.home, 'alertes', { since: 0 }) as Array<{ id: number; src: string }>).find((h) => h.src === PIRATE)!;
  assert.ok(alerte, 'alerte levée');
  const corps = [
    { action: 'pause', input: {} }, { action: 'retirer', input: { ip: '' } }, { action: 'seuil', input: { mo_s: '5' } },
    { action: 'maj_regles', input: {} }, { action: 'fichiers', input: { minutes: 60 } }, { action: 'bannir', input: { alerte: alerte.id } },
  ];
  const autres: Array<[string, Record<string, string>]> = [['sans session', { cookie: '' }], ['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }], ['tablette maison', { cookie: '', 'x-odin-maison': cleMaison }], ['tablette complet', { cookie: '', 'x-odin-maison': cleComplet }], ['membre avec le droit', { cookie: avecDroit }], ['membre sans le droit', { cookie: sansDroit }]];
  for (const c of corps) for (const confirm of [false, true]) for (const [qui, h] of autres) {
    const avant = regle(), r = await v.json('/api/valhalla/act', { module: 'ran', ...c, confirm }, h);
    assert.ok(r.status !== 200 || r.body.ok === false, `${c.action} · ${qui} (confirm ${confirm}) : ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
    assert.ok(sansDonnee(r.body), `${c.action} · ${qui} : aucune donnée`);
    assert.ok(!('confirm' in r.body) || !String(r.body.confirm).includes(PIRATE), `${c.action} · ${qui} : la confirmation (et l'adresse) ne lui est pas montrée`);
    assert.equal(regle(), avant, `${c.action} · ${qui} : rien de changé`);
  }
  assert.deepEqual(telecharges, [], 'rien téléchargé'); assert.deepEqual(bannis(), [], 'rien banni');
  assert.ok(!imites.some((x) => x.join(' ').includes('element')), 'aucune commande de bannissement, même imitée');
  assert.equal(await vueMaison(), vueAvant, 'la tablette « complet » ne lit rien de plus');
  // Le propriétaire, lui : la confirmation d'abord (elle dit l'adresse), puis Cerbère bannit (pare-feu imité).
  const p1 = await v.json('/api/valhalla/act', { module: 'ran', action: 'bannir', input: { alerte: alerte.id } });
  assert.match(String(p1.body.confirm), new RegExp(`bannir ${PIRATE.replace(/\./g, '\\.')} au pare-feu pendant 1 h`)); assert.deepEqual(bannis(), []);
  const p2 = await v.json('/api/valhalla/act', { module: 'ran', action: 'bannir', input: { alerte: alerte.id }, confirm: true });
  assert.equal(p2.body.ok, true, String(p2.body.text));
  assert.ok(imites.some((x) => x.join(' ').includes(`${PIRATE} timeout 3600s`)), JSON.stringify(imites.slice(-3)));
  const m = await v.json('/api/valhalla/act', { module: 'ran', action: 'maj_regles', input: {} });
  assert.equal(m.body.ok, false); assert.match(String(m.body.text), /restent en service/);
  assert.deepEqual(telecharges, [`${JEU_PUBLIC.adresse}${JEU_PUBLIC.fichiers[0]}`], 'un seul essai, à l\'adresse fixe, quand il touche ; pas de relance après l\'échec');
  for (const c of corps.slice(0, 3)) { const r = await v.json('/api/valhalla/act', { module: 'ran', ...c }); assert.equal(r.body.ok, true, `${c.action} : ${String(r.body.text)}`); }
  assert.equal(va.ctx('ran').settings.seuil, 5);
  await v.json('/api/valhalla/act', { module: 'ran', action: 'reprendre', input: {} });
  assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie');
});
