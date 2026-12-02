// Les codes de confirmation TAPÉS par Odin (décision du propriétaire du 02/12 : « Oui, corrige ») : un code lu dans un
// courriel, puis passé à un outil sous « otp » ou « code », restait lisible dans ce qui est gardé (messages, trace),
// parce que la sortie qui le montrait venait d'une étape AVANT celle qui l'a tapé. Les valeurs cachées dans les entrées
// d'un tour sont maintenant connues jusqu'à la fin de CE tour : les sorties gardées des étapes d'avant, celles des
// étapes d'après et leurs erreurs en sont nettoyées ; la réponse d'Odin, seulement des codes à usage unique (un mot de
// passe qu'il vient de choisir y reste lisible). Le modèle du tour en cours garde la sortie d'origine d'une étape
// d'avant (il doit pouvoir taper le code) ; rien ne passe au tour suivant ni à une autre tâche.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cachesDuTour, masquerEntree, retenirCaches } from '../src/core/masquer-appel.ts';
import { Mnemosyne } from '../src/muninn/store.ts';
import type { Tool } from '../src/tools/registry.ts';
import type { CompletionRequest, ModelResponse } from '../src/types.ts';
import { call, makeOdin, type TestOdin } from './helpers.ts';

// Des valeurs-témoins, fabriquées pour l'essai (aucune n'ouvre quoi que ce soit).
const CODE = '604717', AUTRE = '318265';

function trouver(dossier: string, nom: string): string | undefined {
  for (const n of readdirSync(dossier)) {
    const p = join(dossier, n);
    if (statSync(p).isDirectory()) { const x = trouver(p, nom); if (x) return x; } else if (n === nom) return p;
  }
  return undefined;
}
const lire = (o: TestOdin, nom: string) => { const f = trouver(o.paths.home, nom); return f ? readFileSync(f, 'utf8') : ''; };

function outils(o: TestOdin, recu: Array<Record<string, unknown>> = []): void {
  const outil = (name: string, risk: Tool['risk'], run: Tool['run']): Tool => ({ name, description: `outil d'essai ${name}`, risk, schema: { type: 'object', properties: {} }, run });
  o.tools.register(
    outil('essai_courriel_lire', 'read', async () => `code reçu : ${CODE}`),
    outil('essai_compte_confirmer', 'external', async (i) => { recu.push(i); return 'compte confirmé'; }),
    outil('essai_statut', 'read', async () => `dernier code utilisé : ${CODE}, ticket 2024`),
    outil('essai_renvoyer', 'write', async () => { throw new Error(`le code ${CODE} a expiré`); }),
  );
}

/** Ce qui est gardé : les messages (mémoire et fichier), la trace du tour (fichier des clés). */
function gardes(o: TestOdin, s = 's'): Record<string, string> {
  return {
    messages: JSON.stringify(o.muninn.messagesBetween(s, 0, Date.now() + 1000)),
    'messages.jsonl': lire(o, 'messages.jsonl'),
    'kv.jsonl': lire(o, 'kv.jsonl'),
    trace: o.muninn.getKv(`trace:${s}`) ?? '',
  };
}

for (const nom of ['otp', 'code']) {
  test(`le code lu dans un courriel puis tapé sous « ${nom} » : plus dans ce qui est gardé ; l'outil reçoit le vrai, le modèle du tour le voit`, async () => {
    const recu: Array<Record<string, unknown>> = [];
    const o = makeOdin([call('essai_courriel_lire', { dossier: 'boîte' }), call('essai_compte_confirmer', { [nom]: CODE }), { text: 'Compte confirmé.' }], { approve: true });
    outils(o, recu);
    try {
      const r = await o.agent.run('inscris-moi et confirme le compte', { sessionId: 's' });
      assert.equal(recu[0]?.[nom], CODE, 'l\'outil reçoit le vrai code');
      // Le modèle du tour a lu le code dans le courriel (il doit pouvoir le taper) : son historique du tour n'est pas touché.
      assert.ok(JSON.stringify(o.provider.calls[1].messages).includes(CODE), 'le modèle voit le courriel tel quel');
      assert.ok(JSON.stringify(o.provider.calls[2].messages).includes(`code reçu : ${CODE}`), 'même après l\'avoir tapé (il peut devoir le retaper dans ce tour)');
      const g = gardes(o);
      assert.match(g.messages, /code reçu : \[SECRET\]/, 'la ligne reste lisible, le code non');
      for (const [ou, t] of Object.entries(g)) assert.ok(!t.includes(CODE), `${CODE} absent de : ${ou}`);
      assert.match(r.text, /Compte confirmé/);
    } finally { o.cleanup(); }
  });
}

test('le code tapé, répété ENSUITE : dans la sortie d\'une étape suivante, dans un message d\'erreur, dans la réponse finale', async () => {
  const o = makeOdin([
    call('essai_compte_confirmer', { otp: CODE }),
    call('essai_statut', {}),
    call('essai_renvoyer', {}),
    { text: `Compte confirmé avec le code ${CODE}.` },
  ], { approve: true });
  outils(o);
  try {
    const r = await o.agent.run('confirme le compte avec le code reçu', { sessionId: 's' });
    assert.equal(r.text.includes(CODE), false, 'la réponse finale ne répète pas le code');
    assert.match(r.text, /Compte confirmé avec le code \[SECRET\]/, 'la réponse reste lisible');
    const g = gardes(o);
    assert.match(g.messages, /dernier code utilisé : \[SECRET\], ticket 2024/, 'la sortie suivante : le code caché, le reste lisible (une année seule n\'est jamais cachée)');
    assert.match(g.messages, /Erreur : le code \[SECRET\] a expiré/, 'l\'erreur suivante');
    for (const [ou, t] of Object.entries(g)) assert.ok(!t.includes(CODE), `${CODE} absent de : ${ou}`);
  } finally { o.cleanup(); }
});

test('contre-exemples : un code de script, un code postal, un code d\'appareil restent lisibles dans les sorties suivantes', async () => {
  const echo: Tool['run'] = async (i) => `fait : ${Object.values(i).map(String).join(' ; ')}`;
  const o = makeOdin([
    call('essai_script', { code: 'print(4821)' }),
    call('essai_adresse_confirmer', { code_postal: '97600', code_appareil: 'AB12-CD34' }),
    call('essai_relire', {}),
    { text: 'Script print(4821) lancé ; 97600 et AB12-CD34 confirmés.' },
  ], { approve: true });
  o.tools.register(
    { name: 'essai_script', description: 'script', risk: 'write', schema: { type: 'object', properties: {} }, run: echo },
    { name: 'essai_adresse_confirmer', description: 'adresse', risk: 'write', schema: { type: 'object', properties: {} }, run: echo },
    { name: 'essai_relire', description: 'relire', risk: 'read', schema: { type: 'object', properties: {} }, run: async () => 'relu : print(4821), 97600, AB12-CD34' },
  );
  try {
    const r = await o.agent.run('lance le script et confirme l\'adresse', { sessionId: 's' });
    const g = gardes(o);
    assert.match(g.messages, /relu : print\(4821\), 97600, AB12-CD34/, 'rien de caché dans la sortie suivante');
    assert.ok(!g.messages.includes('[SECRET]'), 'aucun [SECRET]');
    assert.match(r.text, /print\(4821\).*97600.*AB12-CD34/);
  } finally { o.cleanup(); }
});

test('rien ne passe d\'un tour au suivant : le code tapé au tour 1 n\'est pas cherché au tour 2', async () => {
  const o = makeOdin([call('essai_compte_confirmer', { otp: CODE }), { text: 'Confirmé.' }, call('essai_statut', {}), { text: 'Voilà le statut.' }], { approve: true });
  outils(o);
  try {
    await o.agent.run('confirme le compte', { sessionId: 's' });
    await o.agent.run('donne-moi le statut', { sessionId: 's' });
    const sorties = o.muninn.messagesBetween('s', 0, Date.now() + 1000).filter((m) => m.role === 'tool').map((m) => m.content);
    assert.equal(sorties.at(-1), `dernier code utilisé : ${CODE}, ticket 2024`, 'au tour 2, la sortie n\'est pas touchée par le tour 1');
  } finally { o.cleanup(); }
});

test('rien ne passe d\'une tâche à une autre : deux demandes en même temps dans la conversation', async () => {
  // La tâche A tape le code puis attend ; la tâche B lit un statut qui le montre pendant ce temps : la sortie de B n'est pas touchée.
  let aTape = false;
  const plan = (req: CompletionRequest): Partial<ModelResponse> => {
    const demande = req.messages.findLast((m) => m.role === 'user')?.content ?? '';
    const vus = req.messages.slice(req.messages.findLastIndex((m) => m.role === 'user') + 1).filter((m) => m.role === 'tool').length;
    if (demande.includes('confirme')) return vus === 0 ? call('essai_compte_confirmer', { otp: AUTRE }) : vus === 1 ? call('essai_attendre', {}) : { text: 'A fini.' };
    if (demande.includes('statut')) return vus === 0 ? call('essai_statut_autre', {}) : { text: 'B fini.' };
    return { text: '?' };
  };
  const o = makeOdin(plan, { approve: true });
  outils(o);
  let liberer!: () => void;
  const fin = new Promise<void>((r) => { liberer = r; });
  o.tools.register(
    { name: 'essai_attendre', description: 'attendre', risk: 'read', schema: { type: 'object', properties: {} }, run: async () => { aTape = true; await fin; return 'attendu'; } },
    { name: 'essai_statut_autre', description: 'statut', risk: 'read', schema: { type: 'object', properties: {} }, run: async () => { const t0 = Date.now(); while (!aTape && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10)); tapeAvantB = aTape; return `dernier code utilisé : ${AUTRE}`; } },
  );
  let tapeAvantB = false;
  try {
    const a = o.agent.run('confirme le compte', { sessionId: 's' });
    const b = o.agent.run('donne le statut', { sessionId: 's' }).finally(() => liberer());
    await Promise.all([a, b]);
    const sorties = o.muninn.messagesBetween('s', 0, Date.now() + 1000).filter((m) => m.role === 'tool').map((m) => m.content);
    assert.ok(tapeAvantB, 'la tâche A avait tapé le code AU MOMENT où B a lu (retenu dans l\'outil de B)');
    assert.ok(sorties.includes(`dernier code utilisé : ${AUTRE}`), 'la sortie de la tâche B n\'est pas touchée par la tâche A');
  } finally { o.cleanup(); }
});

test('les valeurs d\'un tour sont rangées sous CE tour ; seuls les codes nommés sans ambiguïté sont « à usage unique » (fonctions pures)', () => {
  const t1 = {}, t2 = {};
  const entree = { otp: CODE, mot_de_passe: 'Soleil-2026!', jeton: 'jt-AB12' };
  retenirCaches(t1, entree, masquerEntree(entree, (x) => x));
  assert.deepEqual([...cachesDuTour(t1).toutes].sort(), [CODE, 'Soleil-2026!', 'jt-AB12'].sort());
  assert.deepEqual([...cachesDuTour(t1).uniques], [CODE], 'ni le mot de passe ni le jeton');
  assert.deepEqual([...cachesDuTour(t2).toutes], [], 'un autre tour ne les voit pas');
  // Reconnus seulement par le contexte ou sous « pin » : seulement des chiffres ; un nom sans ambiguïté : tout.
  const t3 = {};
  for (const [outil, e] of [['reservation_confirmer', { code: 'AF12K7' }], ['commande_confirmer', { code: 'CMD-4821' }], ['rappel', { pin: '12:30' }], ['compte_confirmer', { code: '482193' }], ['rappel', { pin: '7391' }], ['formulaire_remplir', { champ: 'Code', valeur: 'ZK-77' }], ['compte_creer', { mdp: 'Pq7!rTz' }]] as const) {
    retenirCaches(t3, e, masquerEntree(e, (x) => x, { outil }));
  }
  assert.deepEqual([...cachesDuTour(t3).toutes].sort(), ['482193', '7391', 'Pq7!rTz'].sort());
});

test('le mot de passe qu\'Odin vient de choisir reste lisible dans sa réponse ; un otp tapé dans le même tour n\'y est pas', async () => {
  const MDP = 'Soleil-2026!';
  const o = makeOdin([
    call('essai_generer', {}),
    call('essai_compte_creer', { identifiant: 'odin.essai@example.org', mot_de_passe: MDP }),
    call('essai_compte_confirmer', { otp: CODE }),
    // (« mot de passe : X » est déjà caché par le masqueur de Heimdall, avant ce lot : la réponse le dit autrement.)
    { text: `Compte créé. Le voici, à noter : ${MDP} (code ${CODE} utilisé).` },
  ], { approve: true });
  outils(o);
  o.tools.register(
    { name: 'essai_generer', description: 'générer', risk: 'read', schema: { type: 'object', properties: {} }, run: async () => `mot de passe généré : ${MDP}` },
    { name: 'essai_compte_creer', description: 'créer', risk: 'external', schema: { type: 'object', properties: {} }, run: async () => 'compte créé' },
  );
  try {
    const r = await o.agent.run('génère-moi un mot de passe et crée le compte avec', { sessionId: 's' });
    assert.ok(r.text.includes(`à noter : ${MDP}`), 'il lit son mot de passe dans la réponse');
    assert.ok(!r.text.includes(CODE), 'le code à usage unique n\'y est pas');
    const final = o.muninn.messagesBetween('s', 0, Date.now() + 1000).filter((m) => m.role === 'assistant').at(-1)!.content;
    assert.ok(final.includes(MDP) && !final.includes(CODE), 'la réponse gardée : pareil');
  } finally { o.cleanup(); }
});

test('faux positifs : une référence de réservation, de commande, une heure sous « pin » restent lisibles dans les sorties suivantes', async () => {
  const echo: Tool['run'] = async () => 'fait';
  const o = makeOdin([
    call('reservation_confirmer', { code: 'AF12K7' }),
    call('commande_confirmer', { code: 'CMD-4821' }),
    call('essai_rappel', { pin: '12:30' }),
    call('essai_relire', {}),
    { text: 'Ta réservation AF12K7 est confirmée ; commande CMD-4821 ; rappel à 12:30.' },
  ], { approve: true });
  o.tools.register(
    { name: 'reservation_confirmer', description: 'réservation', risk: 'write', schema: { type: 'object', properties: {} }, run: echo },
    { name: 'commande_confirmer', description: 'commande', risk: 'write', schema: { type: 'object', properties: {} }, run: echo },
    { name: 'essai_rappel', description: 'rappel', risk: 'write', schema: { type: 'object', properties: {} }, run: echo },
    { name: 'essai_relire', description: 'relire', risk: 'read', schema: { type: 'object', properties: {} }, run: async () => 'Ta réservation AF12K7 est confirmée. Commande CMD-4821 : livrée demain. Rendez-vous 12:30.' },
  );
  try {
    const r = await o.agent.run('confirme la réservation et la commande', { sessionId: 's' });
    const g = gardes(o);
    assert.match(g.messages, /Ta réservation AF12K7 est confirmée\. Commande CMD-4821 : livrée demain\. Rendez-vous 12:30\./);
    assert.match(r.text, /AF12K7.*CMD-4821.*12:30/);
  } finally { o.cleanup(); }
});

test('son message à lui qui contient le code reste intact ; la sortie d\'avant est nettoyée', async () => {
  const o = makeOdin([call('essai_courriel_lire', {}), call('essai_compte_confirmer', { otp: CODE }), { text: 'Confirmé.' }], { approve: true });
  outils(o);
  try {
    await o.agent.run(`le code est ${CODE}, confirme mon compte`, { sessionId: 's' });
    const lignes = o.muninn.messagesBetween('s', 0, Date.now() + 1000);
    assert.equal(lignes.find((m) => m.role === 'user')?.content, `le code est ${CODE}, confirme mon compte`, 'son message n\'est pas touché');
    assert.equal(lignes.find((m) => m.role === 'tool')?.content, 'code reçu : [SECRET]');
  } finally { o.cleanup(); }
});

test('réécriture ratée : retentée une fois à la fin du tour, puis une ligne au journal technique sans la valeur ; rien d\'autre ne casse', async () => {
  const o = makeOdin([call('essai_courriel_lire', {}), call('essai_compte_confirmer', { otp: CODE }), { text: 'Confirmé.' }], { approve: true });
  outils(o);
  let essais = 0;
  o.muninn.remplacerMessages = () => { essais++; throw new Error('réécriture : fichier tenu (essai)'); };
  const journal: string[] = [], avant = console.error;
  console.error = (...a: unknown[]) => { journal.push(a.map(String).join(' ')); };
  try {
    const r = await o.agent.run('inscris-moi et confirme le compte', { sessionId: 's' });
    assert.equal(r.text, 'Confirmé.');
    assert.equal(essais, 2, 'une tentative au pas, une de plus à la fin du tour');
    const ligne = journal.find((l) => l.includes('[masquage du tour]'));
    assert.ok(ligne && ligne.includes('fichier tenu') && !ligne.includes(CODE), 'une ligne au journal technique, sans la valeur');
    assert.ok(!(o.muninn.getKv('trace:s') ?? '').includes(CODE), 'la trace du tour est quand même nettoyée');
    assert.ok(lire(o, 'messages.jsonl').includes(CODE), 'limite dite : la ligne reste telle quelle sur le disque');
  } finally { console.error = avant; o.cleanup(); }
});

test('deux processus sur la même mémoire : si un autre a écrit dans le fichier entre-temps, pas de réécriture (sa ligne n\'est pas effacée)', async () => {
  const o = makeOdin([call('essai_courriel_lire', {}), call('essai_confirmer_autre', { otp: CODE }), { text: 'Confirmé.' }], { approve: true });
  outils(o);
  o.tools.register({ name: 'essai_confirmer_autre', description: 'confirmer', risk: 'external', schema: { type: 'object', properties: {} }, run: async () => {
    // Un « odin chat » ouvert à côté sur le même dossier écrit une ligne pendant ce tour.
    new Mnemosyne(o.muninn.dir!).addMessage('autre', { role: 'user', content: 'message de l\'autre processus' });
    return 'compte confirmé';
  } });
  const avant = console.error, journal: string[] = [];
  console.error = (...a: unknown[]) => { journal.push(a.map(String).join(' ')); };
  try {
    await o.agent.run('inscris-moi et confirme le compte', { sessionId: 's' });
    const fichier = lire(o, 'messages.jsonl');
    assert.ok(fichier.includes('message de l\'autre processus'), 'la ligne de l\'autre processus est toujours là');
    assert.ok(journal.some((l) => l.includes('[masquage du tour]') && l.includes('autre processus')), 'et c\'est dit au journal technique');
  } finally { console.error = avant; o.cleanup(); }
});

test('mode privé : rien n\'est écrit sur le disque ; la ligne en mémoire vive garde la sortie telle quelle jusqu\'à l\'arrêt (limite dite)', async () => {
  const o = makeOdin([call('essai_courriel_lire', {}), call('essai_compte_confirmer', { otp: CODE }), { text: 'Confirmé.' }], { approve: true, config: (c) => ({ ...c, voice: { ...c.voice, privacy: { ...c.voice.privacy, privateMode: true } } }) });
  outils(o);
  assert.equal(o.muninn.privateMode, true);
  try {
    await o.agent.run('inscris-moi et confirme le compte', { sessionId: 's' });
    assert.ok(!lire(o, 'messages.jsonl').includes(CODE), 'rien sur le disque');
    assert.ok(!lire(o, 'kv.jsonl').includes(CODE), 'ni dans la trace gardée');
    const sortie = o.muninn.allMessages('s').find((m) => m.role === 'tool')?.content;
    assert.equal(sortie, `code reçu : ${CODE}`, 'la ligne volatile n\'est pas réécrite');
  } finally { o.cleanup(); }
});
