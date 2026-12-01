import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Gateway } from '../src/bifrost/gateway.ts';
import { masquerEntree } from '../src/core/masquer-appel.ts';
import { Redactor } from '../src/heimdall/redact.ts';
import { loadAcquis } from '../src/learn/acquis.ts';
import type { Tool } from '../src/tools/registry.ts';
import type { AgentEvent } from '../src/types.ts';
import { WebChannel, ensureWebToken } from '../src/web/server.ts';
import { call, makeOdin } from './helpers.ts';

// Des valeurs-témoins, fabriquées pour l'essai (aucune n'ouvre quoi que ce soit).
const JETON = `ghp_${'A1b2C3d4E5f6G7h8I9j0'.repeat(2)}`;
const MOT_DE_PASSE = 'Zebre-Orange-42';
const CONNUE = 'valeur-connue-du-coffre-7731';

test('masquerEntree : chaque texte est masqué, un champ au nom de secret aussi, le reste ne change pas', () => {
  const r = new Redactor([CONNUE]);
  const entree = { url: 'https://exemple.test/commande', token: JETON, formulaire: { password: MOT_DE_PASSE, ville: 'Mamoudzou', quantite: 3, cadeau: false }, lignes: [`clé : ${CONNUE}`, 'deux cahiers'], vide: null };
  const m = masquerEntree(entree, (x) => r.redact(x));
  const texte = JSON.stringify(m);
  for (const secret of [JETON, MOT_DE_PASSE, CONNUE]) assert.ok(!texte.includes(secret), 'aucune valeur-témoin ne reste');
  assert.equal(m.url, entree.url);
  assert.equal(m.formulaire.ville, 'Mamoudzou');
  assert.equal(m.formulaire.quantite, 3);
  assert.equal(m.formulaire.cadeau, false);
  assert.equal(m.lignes[1], 'deux cahiers');
  assert.equal(m.vide, null);
  assert.deepEqual(Object.keys(m), Object.keys(entree), 'les noms des champs restent');
  assert.equal(entree.token, JETON, 'l\'entrée d\'origine n\'est pas touchée');
});

test('masquerEntree : un mot ordinaire sous un nom ordinaire reste lisible', () => {
  const r = new Redactor();
  const entree = { tri: 'nom', titre: 'Le mot de passe est trop court', note: 'rappeler demain' };
  assert.deepEqual(masquerEntree(entree, (x) => r.redact(x)), entree);
});

test('une clé passée à un outil : l\'outil la reçoit, mais ni l\'historique gardé, ni le tour suivant, ni les événements ne la montrent', async () => {
  const o = makeOdin([call('fake_formulaire', { token: JETON, champs: { password: MOT_DE_PASSE, ville: 'Mamoudzou' } }), { text: 'Fait.' }]);
  let recu: Record<string, unknown> | undefined;
  const outil: Tool = { name: 'fake_formulaire', description: 'formulaire factice', risk: 'read', schema: { type: 'object', properties: {} }, run: async (input) => { recu = input as Record<string, unknown>; return 'envoyé'; } };
  o.tools.register(outil);
  const evenements: AgentEvent[] = [];
  try {
    await o.agent.run('Remplis le formulaire', { sessionId: 's', onEvent: (e) => { evenements.push(e); } });
    assert.equal(recu?.token, JETON, 'l\'outil travaille avec la vraie valeur');
    assert.equal((recu?.champs as { password: string }).password, MOT_DE_PASSE);
    const garde = JSON.stringify(o.muninn.messagesBetween('s', 0, Date.now() + 1000));
    assert.ok(garde.includes('fake_formulaire') && garde.includes('Mamoudzou'), 'l\'étape est bien gardée');
    const diffuse = JSON.stringify(evenements.filter((e) => e.type === 'tool_start'));
    assert.ok(diffuse.includes('Mamoudzou'), 'l\'événement est bien émis');
    const tourSuivant = JSON.stringify(o.provider.calls.at(-1)!.messages);
    for (const secret of [JETON, MOT_DE_PASSE]) {
      assert.ok(!garde.includes(secret), 'rien dans l\'historique gardé');
      assert.ok(!diffuse.includes(secret), 'rien dans les événements');
      assert.ok(!tourSuivant.includes(secret), 'rien dans ce qui repart vers le modèle');
    }
  } finally { o.cleanup(); }
});

test('la trace d\'une mission : une ligne ancienne, gardée en clair avant la correction, sort masquée du vrai serveur', async () => {
  const o = makeOdin([]);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const token = ensureWebToken(o.paths);
  const gw = new Gateway(o, { owners: { web: ['*'] } });
  gw.add(new WebChannel(o, { scanNetwork: async () => undefined, reload: async () => {} }, { port, host: '127.0.0.1', token }));
  await gw.start();
  try {
    o.muninn.startMission({ id: 'm-essai', sessionId: 'web:principal', goal: 'commander deux cahiers', origin: 'utilisateur' });
    o.muninn.addMessage('web:principal', { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'fake_formulaire', input: { token: JETON, champs: { password: MOT_DE_PASSE, ville: 'Mamoudzou' } } }] });
    const r = await fetch(`http://127.0.0.1:${port}/api/action`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-odin': '1', 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'mission_trace', id: 'm-essai' }) });
    const corps = await r.text();
    assert.ok(corps.includes('fake_formulaire') && corps.includes('Mamoudzou'), 'l\'étape est montrée');
    assert.ok(!corps.includes(JETON) && !corps.includes(MOT_DE_PASSE), 'aucune valeur-témoin dans la réponse du serveur');
  } finally { await gw.stop(); o.cleanup(); }
});

test("apprentissage direct : une action simple s'apprend, la même avec un secret dans ses paramètres ne s'apprend pas", async () => {
  const sans = makeOdin([call('mode_set', { mode: 'sommeil' }), { text: 'Fait.' }], { approve: true });
  const avec = makeOdin([call('mode_set', { mode: 'sommeil', note: CONNUE }), { text: 'Fait.' }], { approve: true });
  avec.redactor.add(CONNUE);
  try {
    await sans.agent.run('je file au lit', { sessionId: 's' });
    assert.equal(loadAcquis(sans.muninn).length, 1, "le témoin : sans secret, l'action s'apprend");
    await avec.agent.run('je file au lit', { sessionId: 's' });
    assert.equal(loadAcquis(avec.muninn).length, 0, "avec un secret, rien n'est appris");
    assert.ok(!JSON.stringify(avec.muninn.messagesBetween('s', 0, Date.now() + 1000)).includes(CONNUE), "et le secret n'est pas gardé");
  } finally { sans.cleanup(); avec.cleanup(); }
});

test("la trace d'une mission : la demande aussi sort masquée", async () => {
  const o = makeOdin([]);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const token = ensureWebToken(o.paths);
  const gw = new Gateway(o, { owners: { web: ['*'] } });
  gw.add(new WebChannel(o, { scanNetwork: async () => undefined, reload: async () => {} }, { port, host: '127.0.0.1', token }));
  await gw.start();
  try {
    o.muninn.startMission({ id: 'm-essai2', sessionId: 'web:principal', goal: 'remplir le formulaire', origin: 'utilisateur' });
    o.muninn.addMessage('web:principal', { role: 'user', content: `remplis le formulaire avec le jeton ${JETON} pour Mamoudzou` });
    const r = await fetch(`http://127.0.0.1:${port}/api/action`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-odin': '1', 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'mission_trace', id: 'm-essai2' }) });
    const corps = await r.text();
    assert.ok(corps.includes('Mamoudzou'), 'la demande est montrée');
    assert.ok(!corps.includes(JETON), 'sans la valeur-témoin');
  } finally { await gw.stop(); o.cleanup(); }
});
