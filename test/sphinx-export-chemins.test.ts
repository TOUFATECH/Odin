// Sphinx · relecture du lot « parité » : l'export du journal (ce que chaque appareil de la maison a demandé) passe par
// le VRAI serveur d'Odin (interface web, applis) et n'arrive qu'au propriétaire en personne, depuis sa session. Refusé,
// sans rien du journal dans la réponse, à : un membre de la famille qui a le droit sur Sphinx (avec ou sans « confirm »),
// une tablette « maison » et une tablette « complet » (bouton de leur page), la clé d'API, un appel sans session, l'outil
// de l'IA (un membre, une conversation marquée), Talos (automatisation), un autre assistant (MCP) et un lien entre applis.
// Aucun fichier à télécharger par une adresse (`retrait`). La garde du journal (réglages) : au propriétaire seul aussi.
// Aucune question ne sort : le DNS d'essai écoute sur 127.0.0.1 (port libre), la racine est simulée en mémoire.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { allModules, moduleDep, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { serverHandle } from '../src/valhalla/mcp.ts';
import { valhallaTool } from '../src/tools/valhalla.ts';
import { AMONT_RACINE, AMONT_SECOURS, dnsServer } from '../src/valhalla/modules/vidarr.ts';
import { TYPE, parse, query, respond, rdata } from '../src/valhalla/vidarr/wire.ts';
import { REFUS } from './reseau-r1-commun.ts';
import { arreter as arreterSonde, demarrer as demarrerSonde } from '../src/net/etat-internet.ts';

const MDP = 'un-sentier-de-sable-sous-les-pins-31';
const IDS = ['var', 'gladsheim', 'vidarr'];
/** Ce qui ne doit jamais arriver à un autre que le propriétaire : un nom demandé par un appareil, l'en-tête du fichier. */
const FUITE = /secret-de-la-maison|heure,adresse,machine|sphinx-journal-/;

const tt = new T(), orig = { log: console.log, error: console.error, warn: console.warn };
let v: VraiOdin, membre = '', cleMaison = '', cleComplet = '';

before(async () => {
  for (const k of ['log', 'error', 'warn'] as const) console[k] = () => {};
  // Rien ne sort : la sonde « Internet » du serveur est remplacée avant son départ ; la recherche de lieu vise la boucle locale.
  demarrerSonde({ sondes: { passerelle: async () => null, parNom: async () => false, parIp: async () => false }, intervalleMs: 3_600_000, minAttenteMs: 3_600_000, maxAttenteMs: 3_600_000 });
  AMONT_RACINE.essai = { roots: [{ host: '192.0.2.250', port: 53 }], ask: async (q) => { const m = parse(q); return respond(m, { an: [{ name: m.qd[0].name, type: TYPE.A, ttl: 300, data: rdata.a('198.51.100.9') }], aa: true, ra: false }); } };
  AMONT_SECOURS.essai = async () => { throw new Error('essai : aucun secours'); };
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => IDS.includes(m.id)) });
  const va = valhallaOf()!;
  va.ctx('gladsheim').saveSettings({ meteoGeo: 'http://127.0.0.1:9', meteoApi: 'http://127.0.0.1:9' });
  va.ctx('vidarr').saveSettings({ listen: ['127.0.0.1'] });
  assert.equal((await va.act('vidarr', 'demarrer', { port: 0 })).ok, true);
  assert.notEqual(dnsServer()!.port, 53);
  await dnsServer()!.handle(query('secret-de-la-maison.example', TYPE.A, { id: 7 }), '10.0.0.21');
  // Un membre de la famille qui a le droit sur Odin et sur Sphinx (le cas le plus large).
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-a', nom: 'Membre A', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'vidarr']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-a' })).ok, true);
  lierProprietaire(persona()!);
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' });
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: 'membre-a', motdepasse: MDP }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' });
  membre = r.headers.getSetCookie().find((c) => c.startsWith('odin_session='))?.split(';')[0] ?? '';
  // Deux tablettes avec, sur leur page, un bouton « Exporter le journal » et un bouton « garder 1 jour ».
  const f = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify({ pages: [{ id: 'a1b2c3d4', name: 'Maison', maison: true, widgets: [
    { id: 'b0000011', kind: 'bouton', w: 1, module: 'vidarr', action: 'exporter_journal', label: 'Exporter', input: {} },
    { id: 'b0000012', kind: 'bouton', w: 1, module: 'vidarr', action: 'reglages', label: 'Garde', input: { journal_disque: 'non' } },
  ] }] }) });
  assert.equal(f.ok, true, f.text);
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette entrée', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette salon', droits: 'complet' })).data as { key: string }).key;
  assert.ok(membre && cleMaison && cleComplet);
});
after(async () => { arreterSonde(); dnsServer()?.stop(); AMONT_RACINE.essai = undefined; AMONT_SECOURS.essai = undefined; await tt.end(); Object.assign(console, orig); });

const reglagesJournal = () => JSON.stringify([valhallaOf()!.ctx('vidarr').settings.journal, valhallaOf()!.ctx('vidarr').settings.retention]);

test('Sphinx · export du journal par le vrai serveur : le propriétaire, depuis sa session, reçoit le fichier', async () => {
  const r = await v.json('/api/valhalla/act', { module: 'vidarr', action: 'exporter_journal', input: {} });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const d = r.body.data as { nom: string; contenu: string };
  assert.match(d.nom, /^sphinx-journal-\d{4}-\d{2}-\d{2}\.csv$/); assert.match(d.contenu, /secret-de-la-maison\.example/);
  assert.equal(valhallaOf()!.module('vidarr')!.retrait, undefined, 'aucun fichier remis par une adresse de fichier');
});

test('Sphinx · export du journal : refusé à un membre qui a le droit sur Sphinx, à la clé d\'API et sans session ; rien du journal', async () => {
  const avant = reglagesJournal();
  for (const confirm of [false, true]) {
    for (const [qui, h] of [['membre', { cookie: membre }], ['clé d\'API', { authorization: `Bearer ${v.token}`, cookie: '' }], ['sans session', { cookie: '' }]] as const) {
      for (const [action, input] of [['exporter_journal', {}], ['exporter_journal', { jour: '2026-11-20' }], ['reglages', { journal_jours: 1 }], ['reglages', { journal_disque: 'non' }]] as const) {
        const r = await v.json('/api/valhalla/act', { module: 'vidarr', action, input, confirm }, h);
        assert.notEqual(r.body.ok, true, `${qui} · ${action} (confirm ${confirm}) : ${JSON.stringify(r.body)}`);
        assert.doesNotMatch(JSON.stringify(r.body), FUITE, `${qui} · ${action}`);
        assert.equal(r.body.data, undefined);
      }
    }
  }
  assert.equal(reglagesJournal(), avant, 'la garde du journal n\'a pas bougé');
});

test('Sphinx · export du journal : refusé aux tablettes « maison » et « complet » (boutons de leur page)', async () => {
  const avant = reglagesJournal();
  for (const cle of [cleMaison, cleComplet]) for (const id of ['b0000011', 'b0000012']) for (const confirm of [false, true]) {
    const r = await v.json('/api/maison/fenetre', { id, confirm }, { cookie: '', 'x-odin-maison': cle });
    assert.notEqual(r.body.ok, true, `${id} (confirm ${confirm}) : ${JSON.stringify(r.body)}`);
    assert.doesNotMatch(JSON.stringify(r.body), FUITE);
  }
  assert.equal(reglagesJournal(), avant);
});

test('Sphinx · export du journal : refusé à l\'outil de l\'IA (membre, conversation marquée), à Talos, à un autre assistant et à un lien entre applis', async () => {
  const va = valhallaOf()!, passe: string[] = [];
  const outil = (role: 'member' | 'owner', marque: boolean) => valhallaTool.run({ action: 'action', appli: 'vidarr', quoi: 'exporter_journal', entree: {} }, { auteur: { role }, isTainted: () => marque, sessionId: 'telegram:essai' } as never);
  for (const [qui, role, marque] of [['membre (Telegram)', 'member', false], ['conversation marquée', 'owner', true]] as const) {
    const o = await outil(role, marque); const t = typeof o === 'object' && o && 'output' in o ? String((o as { output: unknown }).output) : String(o);
    if (!REFUS.test(t) || FUITE.test(t)) passe.push(`outil de l'IA, ${qui} : ${t.slice(0, 80)}`);
  }
  const d = await moduleDep('vidarr', 'exporter_journal', {}); if (!REFUS.test(d.text) || FUITE.test(JSON.stringify(d))) passe.push(`Talos : ${d.text.slice(0, 80)}`);
  const mcp = await serverHandle(va, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'odin_vidarr', arguments: { action: 'exporter_journal', entree: {} } } } as never, () => '') as { result?: { content: Array<{ text: string }> } };
  const mt = mcp.result?.content[0]?.text ?? ''; if (!REFUS.test(mt) || FUITE.test(mt)) passe.push(`MCP : ${mt.slice(0, 80)}`);
  const l = await va.ctx('gladsheim').call('vidarr', 'exporter_journal', {}, 'lien d\'essai'); if (!REFUS.test(l.text) || FUITE.test(JSON.stringify(l))) passe.push(`lien entre applis : ${l.text.slice(0, 80)}`);
  assert.deepEqual(passe, [], 'tout passe par la garde');
});
