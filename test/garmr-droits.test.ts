// Cerbère, par le VRAI serveur : les listes (voir, télécharger, bloquer, ne plus bloquer), « Ma liste » (la lire avec ce
// qu'Odin propose, accepter, ajouter, retirer, vider), le tableau de la page, les réglages et la liste blanche sont au
// propriétaire seul. Sans session, clé d'accès, tablette « maison » et « complet », membre avec ou sans le droit sur
// Cerbère : refusés, sans une donnée, rien de changé, rien téléchargé, rien bloqué. Et (sa réponse du 01/12) bannir,
// débannir, ouvrir et fermer un port, protéger : jamais depuis une tablette, même par un bouton qu'il a posé.
// Ce qu'une tablette « complet » lit de la maison, et la vue de Cerbère, ne changent pas.
// Aucune vraie commande de pare-feu : le lanceur d'Odin est remplacé AVANT toute action, et un filet sur les processus
// fait échouer l'essai si une commande de pare-feu partait quand même. Aucun vrai téléchargement.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { SOURCES } from '../src/valhalla/garmr/listes.ts';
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
const imites: Array<{ c: string; input?: string }> = [], telecharges: string[] = [];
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
  // Cerbère sans son démarrage ni sa veille (ils interrogent le pare-feu de la machine) : ses actions restent les vraies.
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['garmr', 'var', 'gladsheim', 'apparence'].includes(m.id)).map((m) => (m.id === 'garmr' ? { ...m, start: undefined, watch: undefined } : m)) });
  const va = valhallaOf()!;
  const deps = (va as unknown as { deps: { run?: unknown; fetch?: unknown } }).deps;
  deps.run = async (c: string, a: string[], op?: { input?: string }) => { imites.push({ c: [c, ...a].join(' '), input: op?.input }); return c === 'sh' ? { code: a.join(' ').endsWith('command -v nft') ? 0 : 1, out: '', err: '' } : { code: 0, out: '', err: '' }; };
  deps.fetch = async (u: string | URL) => { if (SOURCES.some((x) => x.adresse === String(u))) telecharges.push(String(u)); throw new Error('aucun téléchargement dans cet essai'); };
  (va as unknown as { ctxs: Map<string, unknown> }).ctxs.clear();
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-a', nom: 'Membre A', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-b', nom: 'Membre B', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'garmr']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  for (const appli of ['odin', 'gladsheim']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-b' })).ok, true);
  lierProprietaire(persona()!);
  avecDroit = await entrer('membre-a'); sansDroit = await entrer('membre-b');
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
});
after(async () => { await tt.end(); Object.assign(console, orig); });

const sansDonnee = (b: Record<string, unknown>) => !('data' in b) || b.data === undefined || b.data === null;
const regle = () => JSON.stringify(valhallaOf()!.ctx('garmr').settings);
const vueMaison = async () => JSON.stringify((await v.json('/api/maison/etat', undefined, { cookie: '', 'x-odin-maison': cleComplet })).body).replace(/"id":"[0-9a-z]+"/g, '"id":"?"').replace(/\d+/g, '0');
const vueCerbere = () => JSON.stringify(valhallaOf()!.module('garmr')!.view(valhallaOf()!.ctx('garmr'), new URLSearchParams()));

test('Cerbère : par le vrai serveur, listes, tableau, réglages et liste blanche sont au propriétaire seul', async () => {
  const va = valhallaOf()!;
  va.ctx('garmr').saveSettings({ allow: ['198.51.100.1'], maListe: [{ v: '203.0.113.50', de: ['toi'], ajoute: 1 }], history: { '203.0.113.60': 3 }, bans: [{ ip: '203.0.113.70', until: Date.now() + 3_600_000, reason: 'essai', count: 1, source: 'toi' }], openPorts: [{ port: 8443, proto: 'tcp', why: 'essai', by: 'toi', via: 'aucun pare-feu actif', at: 1 }] });
  const vueAvant = await vueMaison(), cerbereAvant = vueCerbere();
  const corps = [
    { action: 'listes', input: {} }, { action: 'tableau', input: {} }, { action: 'telecharger_liste', input: { liste: 'pays' } },
    { action: 'bloquer_liste', input: { liste: 'mienne' } }, { action: 'bloquer_liste', input: { liste: 'pays', pays: 'FR' } }, { action: 'debloquer_liste', input: { liste: 'mienne' } },
    // « Ma liste » (sa réponse du 01/12 : « Odin + mes ajouts ») : la lire, accepter, ajouter, retirer, vider.
    { action: 'ma_liste', input: {} }, { action: 'ma_liste_accepter', input: { adresses: '203.0.113.60' } }, { action: 'ma_liste_ajouter', input: { entree: '192.0.2.0/24' } },
    { action: 'ma_liste_retirer', input: { entree: '203.0.113.50' } }, { action: 'ma_liste_vider', input: {} },
    { action: 'regler', input: { maxretry: 2 } }, { action: 'regler', input: { prison: 'ssh', active: false } }, { action: 'ne_plus_proteger', input: { ip: '198.51.100.1' } },
    // Relecture : rendre Cerbère moins sévère, et un réseau entier en liste blanche (au propriétaire seul, jamais une tablette).
    { action: 'regler', input: { maxretry: 100, findtime: 1, minutes: 1 } }, { action: 'proteger', input: { ip: '203.0.0.0/8' } },
  ];
  const autres: Array<[string, Record<string, string>]> = [['sans session', { cookie: '' }], ['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }], ['tablette maison', { cookie: '', 'x-odin-maison': cleMaison }], ['tablette complet', { cookie: '', 'x-odin-maison': cleComplet }], ['membre avec le droit', { cookie: avecDroit }], ['membre sans le droit', { cookie: sansDroit }]];
  for (const c of corps) for (const confirm of [false, true]) for (const [qui, h] of autres) {
    const avant = regle(), r = await v.json('/api/valhalla/act', { module: 'garmr', ...c, confirm }, h);
    assert.ok(r.status !== 200 || r.body.ok === false, `${c.action} · ${qui} (confirm ${confirm}) : ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
    assert.ok(sansDonnee(r.body), `${c.action} · ${qui} : aucune donnée`);
    assert.ok(!('confirm' in r.body), `${c.action} · ${qui} : la question ne lui est pas montrée`);
    assert.equal(regle(), avant, `${c.action} · ${qui} : rien de changé`);
  }
  // La tablette passe aussi par SA route (un bouton de l'écran de la maison, réglé par le propriétaire) : là, Odin la
  // prend pour « toi » ; c'est Cerbère qui la refuse (la tablette « complet » a même le droit de confirmer).
  va.ctx('gladsheim').saveSettings({ tiles: corps.map((c, n) => ({ id: `essai-${n}`, label: `Essai ${n}`, module: 'garmr', action: c.action, input: c.input, icon: '⛔' })) });
  for (const [n, c] of corps.entries()) for (const cle of [cleMaison, cleComplet]) {
    const avant = regle(), r = await v.json('/api/maison/bouton', { id: `essai-${n}`, confirm: true }, { cookie: '', 'x-odin-maison': cle });
    assert.ok(r.status !== 200 || r.body.ok === false, `bouton ${c.action} (${cle === cleComplet ? 'complet' : 'maison'}) : ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
    assert.ok(sansDonnee(r.body)); assert.equal(regle(), avant, `bouton ${c.action} : rien de changé`);
  }
  va.ctx('gladsheim').saveSettings({ tiles: undefined });
  assert.equal((valhallaOf()!.ctx('garmr').settings.maListe as unknown[]).length, 1, 'ma liste : rien de changé');
  assert.deepEqual(telecharges, [], 'rien téléchargé');
  assert.ok(!imites.some((x) => x.c.startsWith('nft')), 'aucune commande de pare-feu, même imitée');
  assert.equal(await vueMaison(), vueAvant, 'la tablette « complet » ne lit rien de plus');
  assert.equal(vueCerbere(), cerbereAvant);
  assert.doesNotMatch(cerbereAvant, /listes bloqu|bloquees|pays|198\.51\.100\.1|prison|garmr4net/i, 'la vue (lue sans session) ne dit rien des listes ni de la liste blanche');
  // Le propriétaire : Odin propose (le récidiviste), il accepte, il ajoute un réseau à la main, puis la question (elle dit
  // sa liste, le nombre d'adresses et de réseaux, d'où elle vient), puis le pare-feu (imité). Rien n'est téléchargé.
  const m = await v.json('/api/valhalla/act', { module: 'garmr', action: 'ma_liste', input: {} });
  const props = (m.body.data as { propositions: Array<{ ip: string; vues: Array<{ app: string; n: number }> }> }).propositions;
  assert.deepEqual(props.map((x) => [x.ip, x.vues[0].app, x.vues[0].n]), [['203.0.113.60', 'cerbere', 3]], 'Odin propose ce qu\'il a vu');
  assert.equal((valhallaOf()!.ctx('garmr').settings.maListe as unknown[]).length, 1, 'proposer n\'ajoute rien');
  assert.equal((await v.json('/api/valhalla/act', { module: 'garmr', action: 'ma_liste_accepter', input: { adresses: '203.0.113.60' } })).body.ok, true);
  assert.equal((await v.json('/api/valhalla/act', { module: 'garmr', action: 'ma_liste_ajouter', input: { entree: '198.18.0.0/16' } })).body.ok, true);
  const q = await v.json('/api/valhalla/act', { module: 'garmr', action: 'bloquer_liste', input: { liste: 'mienne' } });
  assert.match(String(q.body.confirm), /ta liste « Ma liste » : 2 adresses et 1 réseau, faite de ce que ton Odin a vu et de tes ajouts \(rien de téléchargé\)/);
  assert.ok(!imites.some((x) => x.c === 'nft -f -'), 'rien avant son accord');
  const b = await v.json('/api/valhalla/act', { module: 'garmr', action: 'bloquer_liste', input: { liste: 'mienne' }, confirm: true });
  assert.equal(b.body.ok, true, String(b.body.text));
  assert.equal(imites.filter((x) => x.c === 'nft -f -').length, 1);
  assert.match(imites.find((x) => x.c === 'nft -f -')!.input ?? '', /\{ 198\.18\.0\.0-198\.18\.255\.255, 203\.0\.113\.50, 203\.0\.113\.60 \}/);
  assert.deepEqual(telecharges, [], 'toujours rien téléchargé');
  const l = await v.json('/api/valhalla/act', { module: 'garmr', action: 'listes', input: {} });
  assert.equal((l.body.data as { bloquees: unknown[] }).bloquees.length, 1);
  const tb = await v.json('/api/valhalla/act', { module: 'garmr', action: 'tableau', input: {} });
  assert.deepEqual((tb.body.data as { allow: string[] }).allow, ['198.51.100.1']);
  assert.equal(await vueMaison(), vueAvant, 'toujours rien de plus pour la tablette');
  assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie');
});

// Sa réponse du 01/12 (« Refuse-les aux tablettes ») : bannir, débannir, ouvrir et fermer un port, protéger une adresse,
// avec la session du propriétaire seulement. Par le VRAI serveur, route de session ET route des boutons de tablette (où Odin
// prend la tablette « complet » pour « toi » et la laisse confirmer) : refusé avant toute lecture, écriture ou commande,
// avec une phrase claire. Le propriétaire, lui, garde tout.
test('Cerbère : par le vrai serveur, bannir, débannir, ouvrir et fermer un port, protéger : jamais depuis une tablette', async () => {
  const va = valhallaOf()!;
  va.ctx('garmr').saveSettings({ bans: [{ ip: '203.0.113.70', until: Date.now() + 3_600_000, reason: 'essai', count: 1, source: 'toi' }], openPorts: [{ port: 8443, proto: 'tcp', why: 'essai', by: 'toi', via: 'aucun pare-feu actif', at: 1 }], allow: ['198.51.100.1'] });
  const gestes = [
    { action: 'bannir', input: { ip: '203.0.113.80', raison: 'essai', minutes: 60 } }, { action: 'debannir', input: { ip: '203.0.113.70' } },
    { action: 'ouvrir_port', input: { port: 8080, proto: 'tcp', pour: 'essai', box: false } }, { action: 'fermer_port', input: { port: 8443, proto: 'tcp' } },
    { action: 'proteger', input: { ip: '203.0.113.90' } },
  ];
  const n0 = imites.length;
  // La route de session : une tablette n'y passe pas.
  for (const g of gestes) for (const cle of [cleMaison, cleComplet]) for (const confirm of [false, true]) {
    const avant = regle(), r = await v.json('/api/valhalla/act', { module: 'garmr', ...g, confirm }, { cookie: '', 'x-odin-maison': cle });
    assert.ok(r.status !== 200 || r.body.ok === false, `${g.action} (session, tablette) : ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
    assert.equal(regle(), avant, `${g.action} : rien de changé`);
  }
  // La route des boutons de tablette (un bouton qu'il aurait posé, d'après sa décision du 26/11, remplacée le 01/12).
  va.ctx('gladsheim').saveSettings({ tiles: gestes.map((g, n) => ({ id: `geste-${n}`, label: `Geste ${n}`, module: 'garmr', action: g.action, input: g.input, icon: '⛔' })) });
  for (const [n, g] of gestes.entries()) for (const [qui, cle] of [['maison', cleMaison], ['complet', cleComplet]] as const) for (const confirm of [false, true]) {
    const avant = regle(), r = await v.json('/api/maison/bouton', { id: `geste-${n}`, confirm }, { cookie: '', 'x-odin-maison': cle });
    const dit = `bouton ${g.action} (${qui}, confirm ${confirm}) : ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`;
    assert.ok(r.status !== 200 || r.body.ok === false, dit);
    assert.ok(sansDonnee(r.body), dit); assert.equal(regle(), avant, `${dit} : rien de changé`);
    // Une phrase claire, jamais une erreur muette : la question (geste grave, avant de confirmer), « action grave » (tablette
    // « maison »), ou le refus de Cerbère : « avec la session du propriétaire seulement ».
    if (qui === 'complet' && (confirm || !r.body.confirm)) assert.match(String(r.body.text), /avec la session du propriétaire seulement/, dit);
    else assert.ok(String(r.body.text ?? r.body.confirm ?? '').length > 10, dit);
  }
  va.ctx('gladsheim').saveSettings({ tiles: undefined });
  assert.deepEqual(imites.slice(n0).filter((x) => x.c !== 'sh -c command -v nft' && !x.c.startsWith('sh ')), [], 'aucune commande lancée, même imitée');
  // Le propriétaire, lui, garde tout (avec son accord pour ce qui est grave).
  const ban = await v.json('/api/valhalla/act', { module: 'garmr', action: 'bannir', input: { ip: '203.0.113.80', raison: 'essai' } });
  assert.equal(ban.body.ok, true, String(ban.body.text));
  const deb = await v.json('/api/valhalla/act', { module: 'garmr', action: 'debannir', input: { ip: '203.0.113.80' }, confirm: true });
  assert.equal(deb.body.ok, true, String(deb.body.text));
  assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie');
});
