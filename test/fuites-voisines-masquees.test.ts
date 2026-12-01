// Les fuites voisines des paramètres d'outils (décision du propriétaire du 01/12 : « Tout corriger maintenant ») :
// le résumé d'une action (décision, mode essai, demande d'accord), la raison d'un refus, la trace et son explication,
// les consignes des sous-agents, ses propres messages gardés et retrouvés par la recherche des conversations.
// Chaque essai échouerait sans la correction ; l'outil, Heimdall et le modèle du tour en cours voient toujours le vrai.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Gateway } from '../src/bifrost/gateway.ts';
import { masquerEntree, nomDeSecret } from '../src/core/masquer-appel.ts';
import { Redactor } from '../src/heimdall/redact.ts';
import { RACINE_APPLI } from '../src/heimdall/noyau.ts';
import type { Tool } from '../src/tools/registry.ts';
import type { AgentEvent } from '../src/types.ts';
import { WebChannel, ensureWebToken } from '../src/web/server.ts';
import { call, makeOdin, type TestOdin } from './helpers.ts';

// Des valeurs-témoins, fabriquées pour l'essai (aucune n'ouvre quoi que ce soit).
const JETON = `ghp_${'Z9y8X7w6V5u4T3s2R1q0'.repeat(2)}`;
const MARQUEUR = 'marqueur-compte-7c41';

const envoi: Tool = {
  name: 'fake_envoi', description: 'envoi factice', risk: 'external', schema: { type: 'object', properties: {} },
  summarize: (i) => `envoyer le jeton ${String(i.token)} vers ${String(i.ville)}`,
  run: async () => 'parti',
};

async function serveur(o: TestOdin): Promise<{ action: (corps: Record<string, unknown>) => Promise<string>; fin: () => Promise<void> }> {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const token = ensureWebToken(o.paths);
  const gw = new Gateway(o, { owners: { web: ['*'] } });
  gw.add(new WebChannel(o, { scanNetwork: async () => undefined, reload: async () => {} }, { port, host: '127.0.0.1', token }));
  await gw.start();
  return {
    action: async (corps) => (await fetch(`http://127.0.0.1:${port}/api/action`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-odin': '1', 'content-type': 'application/json' }, body: JSON.stringify(corps) })).text(),
    fin: () => gw.stop(),
  };
}

test('mode essai : le résumé de l\'action (événement « decision » et texte « Action NON exécutée ») est masqué, l\'action reste lisible', async () => {
  const o = makeOdin([call('fake_envoi', { token: JETON, ville: 'Mamoudzou' }), { text: 'Rien n\'est parti.' }]);
  o.tools.register(envoi);
  o.muninn.setKv('dry-run', '1');
  const evenements: AgentEvent[] = [];
  try {
    await o.agent.run('envoie le jeton vers Mamoudzou', { sessionId: 's', onEvent: (e) => { evenements.push(e); } });
    const decision = JSON.stringify(evenements.filter((e) => e.type === 'decision'));
    assert.match(decision, /envoyer le jeton .* vers Mamoudzou/, 'la décision dit l\'action');
    const garde = JSON.stringify(o.muninn.messagesBetween('s', 0, Date.now() + 1000));
    assert.match(garde, /Action NON exécutée : envoyer le jeton .* vers Mamoudzou/, 'le texte du mode essai est gardé');
    const auModele = JSON.stringify(o.provider.calls.at(-1)!.messages.filter((m) => m.role === 'tool'));
    assert.match(auModele, /Action NON exécutée/);
    for (const [ou, t] of [['décision', decision], ['historique', garde], ['modèle', auModele]]) assert.ok(!t.includes(JETON), `rien dans : ${ou}`);
    // La trace gardée (et ouverte à l'explication) : demande et décisions masquées.
    const trace = o.muninn.getKv('trace:s') ?? '';
    assert.ok(trace.includes('Mamoudzou') && !trace.includes(JETON), 'la trace ne garde pas la valeur-témoin');
  } finally { o.cleanup(); }
});

test('refus de Heimdall : sa raison cite la commande, elle est masquée dans l\'événement, l\'historique et ce qui repart au modèle', async () => {
  const cible = join(RACINE_APPLI, 'src', 'heimdall', 'injection.ts');
  const o = makeOdin([call('shell', { command: `echo ${JETON} >> ${cible}` }), { text: 'Je ne l\'ai pas fait.' }], { approve: false });
  const evenements: AgentEvent[] = [];
  try {
    await o.agent.run('écris la ligne', { sessionId: 's', onEvent: (e) => { evenements.push(e); } });
    assert.ok(o.approvals.length === 1 && o.approvals[0].reason.includes(JETON), 'le témoin : la demande de Heimdall cite bien la commande entière');
    const bloque = JSON.stringify(evenements.filter((e) => e.type === 'blocked' || e.type === 'decision'));
    assert.match(bloque, /montrée telle quelle/, 'la raison est diffusée');
    const garde = JSON.stringify(o.muninn.messagesBetween('s', 0, Date.now() + 1000));
    assert.match(garde, /Action refusée par Heimdall/);
    const auModele = JSON.stringify(o.provider.calls.at(-1)!.messages);
    for (const [ou, t] of [['événements', bloque], ['historique', garde], ['modèle', auModele]]) assert.ok(!t.includes(JETON), `rien dans : ${ou}`);
  } finally { o.cleanup(); }
});

test('son message : un mot de passe dit dans un message reste dans ce qui est gardé, et sort masqué à l\'affichage', async () => {
  // (Décision du propriétaire du 01/12 : « Masquer à l'affichage seulement » ; Odin peut lui redonner ce qu'il a dit.)
  const o = makeOdin([{ text: 'Noté.' }, { text: 'D\'accord.' }]);
  const s = await serveur(o);
  try {
    await o.agent.run(`voici le jeton ${JETON} pour Mamoudzou`, { sessionId: 'web:principal' });
    assert.ok(JSON.stringify(o.muninn.allMessages('web:principal')).includes(`voici le jeton ${JETON}`), 'gardé tel quel');
    await o.agent.run('redonne-le-moi', { sessionId: 'web:principal' });
    assert.ok(JSON.stringify(o.provider.calls[1].messages).includes(JETON), 'le tour suivant le revoit');
    // Montré : la recherche des conversations, la page des missions (liste et trace), la liste des conversations.
    const recherche = await s.action({ kind: 'conv_search', q: 'Mamoudzou' });
    assert.ok(recherche.includes('Mamoudzou') && !recherche.includes(JETON), 'recherche masquée');
    const mission = o.muninn.listMissions(5).find((m) => m.goal.includes('Mamoudzou'));
    assert.ok(mission, 'la mission est là');
    const trace = await s.action({ kind: 'mission_trace', id: mission!.id });
    assert.ok(trace.includes('Mamoudzou') && !trace.includes(JETON), 'trace de la mission masquée (but et demande)');
  } finally { await s.fin(); o.cleanup(); }
});

test('sous-agents : leur consigne (but et contexte) sert au sous-agent, mais n\'est pas gardée en clair', async () => {
  const o = makeOdin((req) => {
    if (req.system.includes('sous-agent')) return { text: req.messages[0].content.includes(JETON) ? 'reçu' : 'manquant' };
    const last = req.messages.at(-1)!;
    if (last.role === 'tool') return { text: last.content };
    return call('delegate', { tasks: [{ goal: 'vérifier le compte de Mamoudzou', context: `jeton : ${JETON}` }] });
  });
  try {
    const r = await o.agent.run('vérifie le compte', { sessionId: 'web:principal' });
    assert.match(r.text, /reçu/, 'le sous-agent a bien eu la valeur pour travailler');
    const subs = o.muninn.listSessions().filter((s) => s.id.startsWith('web:principal:sub:'));
    assert.equal(subs.length, 1);
    const garde = JSON.stringify(o.muninn.allMessages(subs[0].id));
    assert.ok(garde.includes('Mamoudzou') && !garde.includes(JETON), 'la consigne gardée est masquée');
  } finally { o.cleanup(); }
});

test('recherche des conversations : une ligne ancienne gardée en clair sort masquée', async () => {
  const o = makeOdin([]);
  const s = await serveur(o);
  try {
    o.muninn.addMessage('web:principal', { role: 'user', content: `envoie le jeton ${JETON} à Mamoudzou` });
    const r = await s.action({ kind: 'conv_search', q: 'Mamoudzou' });
    assert.ok(r.includes('Mamoudzou'), 'la ligne est trouvée');
    assert.ok(!r.includes(JETON), 'sans la valeur-témoin');
  } finally { await s.fin(); o.cleanup(); }
});

// (Seulement la carte de l'interface web et sa liste en attente : le message texte de la demande, envoyé par la
// passerelle à l'interface web et aux messageries, n'est pas encore masqué.)
test('demande d\'accord, la carte de l\'interface web : la clé est masquée, l\'action reste lisible', async () => {
  const o = makeOdin([]);
  const ch = new WebChannel(o, { scanNetwork: async () => undefined, reload: async () => {} }, { port: 0, host: '127.0.0.1', token: 'x' });
  const pousses: unknown[] = [];
  (ch as unknown as { push: (x: unknown) => void }).push = (x) => { pousses.push(x); };
  try {
    ch.event('principal', { type: 'approval', id: 'a1', summary: `envoyer le jeton ${JETON} vers Mamoudzou`, reason: `commande : echo ${JETON}`, grantable: false });
    const vu = JSON.stringify([pousses, ch.validationsEnAttente()]);
    assert.ok(vu.includes('vers Mamoudzou'), 'l\'action est lisible');
    assert.ok(!vu.includes(JETON), 'ni la carte ni la liste en attente ne montrent la valeur-témoin');
  } finally { o.cleanup(); }
});

test('explication d\'un tour : une trace ancienne gardée en clair ne repart pas en clair vers le modèle', async () => {
  const o = makeOdin([{ text: 'Parce que tu l\'as demandé.' }]);
  const s = await serveur(o);
  try {
    o.muninn.setKv('trace:web:principal', JSON.stringify({ at: Date.now(), question: `envoie ${JETON}`, answer: 'fait', tools: [], memories: [], lessons: [], decisions: [{ tool: 'fake_envoi', summary: `envoyer ${JETON} vers Mamoudzou`, via: 'grant', why: '' }] }));
    const r = await s.action({ kind: 'explain', peer: 'principal' });
    assert.ok(o.provider.calls.length > 0, `le modèle a bien été appelé (${r.slice(0, 120)})`);
    const parti = JSON.stringify(o.provider.calls.at(-1)!.messages);
    assert.ok(parti.includes('Mamoudzou') && !parti.includes(JETON), 'la trace part masquée');
  } finally { await s.fin(); o.cleanup(); }
});

test('masquerEntree : des noms de champ que le préfixe « nom: » ne reconnaissait pas', () => {
  const r = new Redactor();
  const m = (x: Record<string, unknown>) => masquerEntree(x, (t) => r.redact(t));
  const secrets = { access_token: 'abcd-1234-efgh', refresh_token: 'rt-5678-ijkl', client_secret: 'cs-9012-mnop', mot_de_passe: 'Lune-bleue', motDePasse: 'Lune-bleue', cle_api: 'porte-verte', pin: '4821', authorization: 'Basic dXNlcjpwYXNz', 'x-api-key': 'k-3344-qrst', 'パスワード': 'sakura-77' };
  const sortie = m(secrets);
  for (const [k, v] of Object.entries(secrets)) assert.notEqual((sortie as Record<string, unknown>)[k], v, `${k} est masqué`);
  // Un nombre rangé sous un nom de secret.
  assert.notEqual(m({ pin: 4821 }).pin, 4821);
  assert.notEqual(m({ code_secret: 99887766 }).code_secret, 99887766);
  // Les faux positifs restent lisibles.
  assert.deepEqual(m({ tri: 'nom' }), { tri: 'nom' });
  assert.deepEqual(m({ key: 'name' }), { key: 'name' });
  // La clé d'une ligne (Urdr) ou d'une envie (Vénus) : un identifiant, pas un secret.
  assert.deepEqual(m({ cle: '{"id":"126"}', 'clé': 'serie-42', clef: 'film-7' }), { cle: '{"id":"126"}', 'clé': 'serie-42', clef: 'film-7' });
  assert.deepEqual(m({ token: 'none' }), { token: 'none' }, '« none » n\'est pas un secret : lisible');
  // (Un numéro de page n'est pas un nom de secret ; sa valeur peut encore être masquée par le motif général « token: ».)
  assert.equal(nomDeSecret('next_page_token'), false);
  assert.deepEqual(m({ quantite: 1500, pin: true }), { quantite: 1500, pin: true });
  assert.equal(nomDeSecret('wifi_password'), true);
  assert.equal(nomDeSecret('keyboard'), false);
});

// Les clés « tapées » (inconnues du masqueur) encore visibles dans la mesure des étapes d'une mission : une ligne par cas.
test('clés tapées, inconnues du masqueur : reconnues par le nom du champ, le champ voisin ou le nom de l\'outil', () => {
  const r = new Redactor();
  const m = (outil: string, x: Record<string, unknown>) => masquerEntree(x, (t) => r.redact(t), { outil });
  assert.equal(m('compte_creer', { identifiant: 'mariam', mot_de_passe: 'Lagon-Bleu-77' }).mot_de_passe, '[SECRET]', 'compte_creer.mot_de_passe');
  assert.equal(m('message_envoyer', { a: 'mariam', jeton: 'jt-55aa-77bb' }).jeton, '[SECRET]', 'message_envoyer.jeton');
  assert.equal(m('paiement_payer', { montant: 12, carte: '4970101234567890' }).carte, '[SECRET]', 'paiement_payer.carte');
  assert.equal(m('paiement_payer', { montant: 12, carte: 4970101234567890 }).carte, '[SECRET]', 'la même, en nombre');
  assert.equal(m('compte_confirmer', { code: '482913' }).code, '[SECRET]', 'compte_confirmer.code');
  assert.equal(m('formulaire_remplir', { champ: 'carte', valeur: '4970 1012 3456 7890' }).valeur, '[SECRET]', 'formulaire : champ = carte');
  assert.equal(m('formulaire_remplir', { champ: 'code', valeur: '482913' }).valeur, '[SECRET]', 'formulaire : champ = code');
  assert.equal(m('formulaire_remplir', { champ: 'Code reçu par SMS', valeur: '482913' }).valeur, '[SECRET]');
  assert.equal(m('formulaire_remplir', { name: 'password', value: 'Lagon-Bleu-77' }).value, '[SECRET]');
  // Ce qui ne PEUT pas être reconnu : une valeur inconnue sous un nom neutre.
  assert.equal(m('formulaire_remplir', { champ: 'cle0', valeur: 'K-7721-Z' }).valeur, 'K-7721-Z', 'champ = cle0 : impossible à reconnaître');
  // Les contre-exemples restent lisibles.
  assert.equal(m('python_run', { code: 'print(1)' }).code, 'print(1)', 'le code d\'un script');
  assert.equal(m('vordr_sonde', { codes: '200-399' }).codes, '200-399', 'des codes HTTP');
  assert.equal(m('formulaire_remplir', { champ: 'code postal', valeur: '97600' }).valeur, '97600', 'un code postal');
  assert.equal(m('compte_confirmer', { code_postal: '97600' }).code_postal, '97600', 'un code postal, même dans un outil de confirmation');
  assert.equal(m('appareil_appairer', { code: 'AB12' }).code, 'AB12', 'un code d\'appareil');
  assert.equal(m('thjalfi_reseau', { carte: 'eth0' }).carte, 'eth0', 'une carte réseau');
  assert.equal(m('formulaire_remplir', { champ: 'carte réseau', valeur: 'eth0' }).valeur, 'eth0');
  assert.equal(m('paiement_payer', { code_pays: 'YT' }).code_pays, 'YT');
  // Resserré après relecture : le nom de l'outil seul ne fait pas d'un programme un code de confirmation, et « type » ne nomme pas un champ.
  assert.equal(m('security_scan', { code: 'SELECT nom FROM clients WHERE id = 3' }).code, 'SELECT nom FROM clients WHERE id = 3', 'un programme sous « code », dans un outil au nom de sûreté');
  assert.equal(m('validate_code', { code: 'function f() { return 1 }' }).code, 'function f() { return 1 }');
  assert.equal(m('bloc_ajouter', { type: 'code', value: 'SELECT 1' }).value, 'SELECT 1', '« type: code » dit la sorte du contenu');
  assert.equal(m('bloc_ajouter', { type: 'card', value: 'Bienvenue' }).value, 'Bienvenue');
  assert.equal(m('reglage_poser', { mfa: 'enabled', otp: 'required' }).mfa, 'enabled', 'un réglage, pas un secret');
});

test('le nom de l\'outil arrive jusqu\'au masquage de l\'historique : une carte payée ne reste pas en clair', async () => {
  const o = makeOdin([call('paiement_payer', { montant: 12, carte: '4970101234567890' }), { text: 'Payé.' }]);
  o.tools.register({ name: 'paiement_payer', description: 'paiement factice', risk: 'read', schema: { type: 'object', properties: {} }, run: async () => 'ok' });
  try {
    await o.agent.run('paie', { sessionId: 's' });
    const garde = JSON.stringify(o.muninn.messagesBetween('s', 0, Date.now() + 1000));
    assert.ok(garde.includes('paiement_payer') && !garde.includes('4970101234567890'));
  } finally { o.cleanup(); }
});

test('un appel n\'est masqué qu\'une fois (gardé, puis repris pour l\'événement)', async () => {
  const o = makeOdin([call('fake_lire', { note: MARQUEUR }), { text: 'Fait.' }]);
  o.tools.register({ name: 'fake_lire', description: 'lecture factice', risk: 'read', schema: { type: 'object', properties: {} }, run: async () => 'lu' });
  let n = 0;
  const orig = o.redactor.redact.bind(o.redactor);
  o.redactor.redact = (t: string) => { if (t === MARQUEUR) n++; return orig(t); };
  try {
    await o.agent.run('lis la note', { sessionId: 's' });
    assert.equal(n, 1, 'la valeur passe une seule fois par le masqueur');
  } finally { o.cleanup(); }
});
