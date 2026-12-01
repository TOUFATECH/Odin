// Méduse, par le VRAI serveur (corrections du 02/12, ses réponses du 01/12) : « Mettre à jour les listes » et « Analyser »
// (Odin sort sur Internet : le site voit l'adresse de la maison) et « Débannir » sont au propriétaire seul. Refusés, sans
// rien lire, écrire ni télécharger, à : sans session, clé d'accès, session + clé, tablette « maison » et « complet » (route
// de session ET route des boutons), membre avec et sans le droit sur Méduse ; et, sur le même Odin, à une automatisation,
// un réflexe, Odin de lui-même, une conversation marquée, une autre appli sans action de départ validée.
// Le propriétaire : « Débannir » lui pose la question de Cerbère, puis Cerbère défait (pare-feu imité) ; « Mettre à jour
// les listes » part (téléchargement imité) ; « Analyser » répond. Ce qu'une tablette « complet » lit de la maison, et la vue
// de Méduse, ne changent pas.
// Aucune vraie commande : un filet fait échouer l'essai si une commande de pare-feu partait. Rien ne sort sur Internet.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { noterDetection } from '../src/valhalla/geri/console.ts';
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
  // Méduse sans sa veille, Cerbère sans son démarrage ni sa veille : leurs actions restent les vraies.
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['geri', 'garmr', 'var', 'gladsheim', 'apparence'].includes(m.id)).map((m) => (m.id === 'garmr' ? { ...m, start: undefined, watch: undefined } : m.id === 'geri' ? { ...m, watch: undefined } : m)) });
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
after(async () => { await tt.end(); Object.assign(console, orig); });

const sansDonnee = (b: Record<string, unknown>) => !('data' in b) || b.data === undefined || b.data === null;
/** Tout ce que ces gestes pourraient écrire : les fichiers de Méduse, ses réglages (dates et erreur des listes), les bannis de Cerbère. */
const etat = () => { const va = valhallaOf()!, d = va.ctx('geri').dir; return [...['detections.json', 'listes.txt'].map((f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8') : '')), JSON.stringify(va.ctx('geri').settings), JSON.stringify(va.ctx('garmr').settings.bans ?? [])].join('|'); };
const vueMaison = async () => JSON.stringify((await v.json('/api/maison/etat', undefined, { cookie: '', 'x-odin-maison': cleComplet })).body).replace(/"id":"[0-9a-z]+"/g, '"id":"?"').replace(/\d+/g, '0');
const vueMeduse = async () => JSON.stringify(await valhallaOf()!.module('geri')!.view(valhallaOf()!.ctx('geri'), new URLSearchParams())).replace(/\d+/g, '0');

test('Méduse : par le vrai serveur, « Mettre à jour les listes », « Analyser » et « Débannir » sont au propriétaire seul', async () => {
  const va = valhallaOf()!, dir = va.ctx('geri').dir;
  const vueAvant = await vueMaison(), meduseAvant = await vueMeduse();
  // Une alerte dont l'adresse est bannie (par le propriétaire, pare-feu imité) : de quoi « Débannir ».
  const d = noterDetection(dir, { sorte: 'liste', niveau: 'critique', prog: 'mineur', ip: '203.0.113.66', port: 443, detail: 'dans les listes d\'adresses malveillantes' }, Date.now());
  assert.equal((await va.act('geri', 'bannir', { detection: d.id })).ok, true);
  const nft0 = imites.filter((x) => x.startsWith('nft')).length;
  const corps = [{ action: 'listes', input: {} }, { action: 'analyser', input: { cible: 'https://exemple.fr/page' } }, { action: 'analyser', input: { cible: '203.0.113.9' } }, { action: 'debannir', input: { detection: d.id } }];
  const autres: Array<[string, Record<string, string>]> = [['sans session', { cookie: '' }], ['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }], ['session + clé', { cookie: v.session, authorization: `Bearer ${v.token}` }],
    ['tablette maison', { cookie: '', 'x-odin-maison': cleMaison }], ['tablette complet', { cookie: '', 'x-odin-maison': cleComplet }], ['membre avec le droit', { cookie: avecDroit }], ['membre sans le droit', { cookie: sansDroit }]];
  for (const c of corps) for (const confirm of [false, true]) for (const [qui, h] of autres) {
    const avant = etat(), r = await v.json('/api/valhalla/act', { module: 'geri', ...c, confirm }, h);
    const dit = `${c.action} · ${qui} (confirm ${confirm}) : ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`;
    assert.ok(r.status !== 200 || r.body.ok === false, dit);
    assert.ok(sansDonnee(r.body), `${dit} : aucune donnée`);
    assert.ok(!('confirm' in r.body), `${dit} : la question ne lui est pas montrée`);
    assert.equal(etat(), avant, `${dit} : rien de changé`);
  }
  // Sur le même Odin, sans le serveur : automatisation, réflexe, Odin de lui-même, conversation marquée, membre (qui), une
  // autre appli sans action de départ validée.
  for (const c of corps) for (const o of [{ auto: true }, { by: 'réflexe' as const }, { by: 'odin' as const }, { marque: true }, { qui: 'member' as const }, { qui: 'guest' as const }, { de: 'apparence' }]) {
    const avant = etat(), r = await va.act('geri', c.action, c.input, o);
    assert.equal(r.ok, false, `${c.action} ${JSON.stringify(o)}`); assert.match(r.text, /seul le propriétaire/, `${c.action} ${JSON.stringify(o)}`);
    assert.equal(r.data, undefined); assert.equal(etat(), avant, `${c.action} ${JSON.stringify(o)} : rien de changé`);
  }
  assert.deepEqual(sorties.filter((u) => !/^https:\/\/geocoding-api\.[a-z-]+\.com\//.test(u)), [], 'rien n\'est sorti (ni listes, ni page)');
  assert.equal(imites.filter((x) => x.startsWith('nft')).length, nft0, 'rien n\'est débanni');
  // La route des boutons de tablette (un bouton qu'il aurait posé) : Odin y prend la tablette pour « toi » ; Méduse refuse.
  va.ctx('gladsheim').saveSettings({ tiles: corps.map((c, n) => ({ id: `essai-${n}`, label: `Essai ${n}`, module: 'geri', action: c.action, input: c.input, icon: '🛡' })) });
  for (const [n, c] of corps.entries()) for (const [qui, cle] of [['maison', cleMaison], ['complet', cleComplet]] as const) for (const confirm of [false, true]) {
    const avant = etat(), r = await v.json('/api/maison/bouton', { id: `essai-${n}`, confirm }, { cookie: '', 'x-odin-maison': cle });
    const dit = `bouton ${c.action} (${qui}, confirm ${confirm}) : ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`;
    assert.ok(r.status !== 200 || r.body.ok === false, dit);
    assert.ok(sansDonnee(r.body), dit); assert.equal(etat(), avant, `${dit} : rien de changé`);
    if (qui === 'complet' && (confirm || !r.body.confirm)) assert.match(String(r.body.text), /avec la session du propriétaire seulement/, dit);
    else assert.ok(String(r.body.text ?? r.body.confirm ?? '').length > 10, dit);
  }
  va.ctx('gladsheim').saveSettings({ tiles: undefined });
  assert.deepEqual(sorties.filter((u) => !/^https:\/\/geocoding-api\.[a-z-]+\.com\//.test(u)), [], 'rien n\'est sorti par la route des boutons');
  assert.equal(imites.filter((x) => x.startsWith('nft')).length, nft0, 'rien n\'est débanni par la route des boutons');
  assert.equal(await vueMaison(), vueAvant, 'la tablette « complet » ne lit rien de plus');
  assert.equal(await vueMeduse(), meduseAvant, 'la vue de Méduse ne change pas');

  // Le propriétaire, par sa session : « Débannir » pose la question de Cerbère, Annuler ne fait rien, Confirmer défait.
  const q = await v.json('/api/valhalla/act', { module: 'geri', action: 'debannir', input: { detection: d.id, ip: '198.51.100.9' } });
  assert.match(String(q.body.confirm), /^Confirmer : débannir 203\.0\.113\.66 : cette adresse peut de nouveau joindre la machine/);
  assert.equal(imites.filter((x) => x.startsWith('nft')).length, nft0, 'rien avant son accord');
  const r = await v.json('/api/valhalla/act', { module: 'geri', action: 'debannir', input: { detection: d.id, ip: '198.51.100.9' }, confirm: true });
  assert.equal(r.body.ok, true, String(r.body.text));
  assert.ok(imites.some((x) => x === 'nft delete element inet odin garmr4 { 203.0.113.66 }'), String(imites.slice(-3)));
  assert.ok(!imites.some((x) => /198\.51\.100\.9/.test(x)), 'jamais l\'adresse envoyée par la page');
  const a = await v.json('/api/valhalla/act', { module: 'geri', action: 'alertes', input: {} });
  const l = (a.body.data as { lignes: Array<{ ref: string; etat?: string; banni?: boolean; debannir?: string | null }> }).lignes.find((x) => x.ref === `m:${d.id}`)!;
  assert.equal(l.etat, 'débannie'); assert.equal(l.banni, false); assert.equal(l.debannir, null);
  // « Mettre à jour les listes » : part tout de suite (téléchargement imité, en échec : la page le dit).
  const li = await v.json('/api/valhalla/act', { module: 'geri', action: 'listes', input: {} });
  assert.equal(li.body.ok, false); assert.match(String(li.body.text), /n'ont pas pu être téléchargées/);
  assert.deepEqual(sorties.filter((u) => !/geocoding-api/.test(u)).sort(), ['https://feodotracker.abuse.ch/downloads/ipblocklist.txt', 'https://iplists.firehol.org/files/firehol_level1.netset']);
  const de = await v.json('/api/valhalla/act', { module: 'geri', action: 'detections', input: {} });
  assert.match(String((de.body.data as { erreurListes: string }).erreurListes), /aucune sortie dans cet essai/);
  // « Analyser » : une adresse qui n'est pas d'Internet (rien n'est demandé dehors).
  const an = await v.json('/api/valhalla/act', { module: 'geri', action: 'analyser', input: { cible: '0.0.0.0' } });
  assert.equal(an.body.ok, true, String(an.body.text)); assert.match(String(an.body.text), /Rien n'est demandé/);
  assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie');
});
