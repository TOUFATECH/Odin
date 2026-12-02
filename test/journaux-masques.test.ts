// Les deux journaux qu'Odin tient sur son disque — le journal d'audit de Heimdall (audit.jsonl) et le journal des
// actions (tours-actions.jsonl) — et les codes courts (décisions du propriétaire du 01/12 : « Masquer aussi ces deux
// journaux », « Masquer les codes courts donnés comme clés »). Chaque essai échouerait sans la correction ; l'outil et
// la décision de Heimdall voient toujours la vraie entrée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { cacherValeurs, masquerEntree, nomDeSecret, secretParContexte, valeursCachees } from '../src/core/masquer-appel.ts';
import { allowAll, Heimdall } from '../src/heimdall/policy.ts';
import { Redactor } from '../src/heimdall/redact.ts';
import { habitEvents, recordAnswer, touchTrust, trusted } from '../src/learn/habits.ts';
import type { Tool } from '../src/tools/registry.ts';
import { call, makeOdin } from './helpers.ts';

// Des valeurs-témoins, fabriquées pour l'essai (aucune n'ouvre quoi que ce soit).
const MDP = 'Pq7!rTz', CLE = 'cl4ve-API-temoin-99', CODE = '604717';

function trouver(dossier: string, nom: string): string | undefined {
  for (const n of readdirSync(dossier)) {
    const p = join(dossier, n);
    if (statSync(p).isDirectory()) { const x = trouver(p, nom); if (x) return x; } else if (n === nom) return p;
  }
  return undefined;
}

test('journal d\'audit et journal des actions : les valeurs cachées dans l\'entrée n\'y sont pas écrites ; l\'action reste lisible et l\'outil reçoit le vrai', async () => {
  const recu: Array<Record<string, unknown>> = [];
  const outil: Tool = {
    name: 'fake_confirmation', description: 'confirmation factice', risk: 'write', schema: { type: 'object', properties: {} },
    summarize: (i) => `confirmer ${String(i.mission)} : mdp ${String(i.valeur)}, clé ${String(i.clave_api)}, code ${String(i.code)}`,
    run: async (i) => { recu.push(i); return `code reçu : ${String(i.code)} ; mot de passe ${String(i.valeur)} accepté`; },
  };
  const entree = { action: 'remplir-mdp', mission: 'mt-004', champ: 'mdp', valeur: MDP, clave_api: CLE, code: CODE };
  const o = makeOdin([call('fake_confirmation', entree), { text: 'Fait.' }], { approve: true });
  o.tools.register(outil);
  try {
    await o.agent.run('confirme la mission mt-004', { sessionId: 's' });
    assert.equal(recu.length, 1, 'l\'outil a tourné');
    assert.deepEqual({ valeur: recu[0].valeur, clave_api: recu[0].clave_api, code: recu[0].code }, { valeur: MDP, clave_api: CLE, code: CODE }, 'l\'outil reçoit les vraies valeurs');
    const audit = readFileSync(join(o.paths.logs, 'audit.jsonl'), 'utf8');
    assert.match(audit, /confirmer mt-004/, 'l\'audit dit l\'action');
    const fichierActions = trouver(o.paths.home, 'tours-actions.jsonl');
    assert.ok(fichierActions, 'le journal des actions est écrit');
    const actions = readFileSync(fichierActions!, 'utf8');
    assert.match(actions, /confirmer mt-004/, 'le journal des actions dit l\'action');
    // La sortie de l'outil qui répète le code et le mot de passe : ni dans l'historique, ni vers le modèle.
    const garde = JSON.stringify(o.muninn.messagesBetween('s', 0, Date.now() + 1000).filter((m) => m.role === 'tool'));
    assert.match(garde, /code reçu/);
    const auModele = JSON.stringify(o.provider.calls.at(-1)!.messages.filter((m) => m.role === 'tool'));
    for (const [ou, t] of [['audit', audit], ['actions', actions], ['historique', garde], ['modèle', auModele]] as const) {
      for (const v of [MDP, CLE, CODE]) assert.ok(!t.includes(v), `${v} absent de : ${ou}`);
    }
  } finally { o.cleanup(); }
});

test('la même action refaite dans la même demande est toujours reconnue (le numéro reste fait sur la vraie entrée)', async () => {
  const outil: Tool = { name: 'fake_ecrire', description: 'écriture factice', risk: 'write', schema: { type: 'object', properties: {} }, summarize: (i) => `écrire avec ${String(i.password)}`, run: async () => 'écrit' };
  const o = makeOdin([call('fake_ecrire', { password: 'Secret-Un-11' }), call('fake_ecrire', { password: 'Secret-Un-11' }), { text: 'Fait.' }], { approve: false });
  o.tools.register(outil);
  try {
    await o.agent.run('écris', { sessionId: 's', unattended: true });
    const sorties = o.muninn.messagesBetween('s', 0, Date.now() + 1000).filter((m) => m.role === 'tool').map((m) => m.content);
    assert.match(sorties.at(-1) ?? '', /déjà fait cette action/, 'la seconde est reconnue comme la même');
    const audit = readFileSync(join(o.paths.logs, 'audit.jsonl'), 'utf8');
    assert.ok(!audit.includes('Secret-Un-11'));
  } finally { o.cleanup(); }
});

test('codes courts reçus comme clés : masqués entiers (4 à 7 caractères), jamais un mot fait de lettres ni une année seule', () => {
  const r = new Redactor();
  for (const v of [CODE, 'Ab!x', '4821', 'k9-z']) r.add(v);
  for (const v of ['soleil', '2024', 'abc']) r.add(v);
  assert.equal(r.redact(`code reçu : ${CODE}.`), 'code reçu : [SECRET].');
  assert.equal(r.redact('le PIN 4821, mot de passe Ab!x, clé k9-z'), 'le PIN [SECRET], mot de passe [SECRET], clé [SECRET]');
  // Seulement entier : pas au milieu d'un nombre plus long ni d'un mot.
  assert.equal(r.redact(`commande 1${CODE}8 et réf X${CODE}`), `commande 1${CODE}8 et réf X${CODE}`);
  assert.equal(r.redact('le soleil de 2024'), 'le soleil de 2024');
});

test('noms de secret : « clé d\'API » dans les langues de la liste, et les mots « code » de confirmation', () => {
  for (const n of ['clave_api', 'claveApi', 'chave_api', 'chave_de_api', 'API-Schlüssel', 'api_schluessel', 'api_sleutel', 'klucz_api', 'ключ_api', 'api_anahtari', 'kunci_api', 'API密钥', 'مفتاح API']) assert.ok(nomDeSecret(n), n);
  for (const n of ['clave', 'chave', 'api', 'api_url', 'clave_producto']) assert.ok(!nomDeSecret(n), `${n} n'en est pas un`);
  assert.ok(secretParContexte('codigo', 'confirmar_verificacion', '604717'));
  assert.ok(secretParContexte('验证码'));
  assert.ok(secretParContexte('msimbo_wa_uthibitisho'));
  assert.ok(!secretParContexte('codigo_postal', 'verificacion', '97600'));
  assert.equal(masquerEntree({ clave_api: CLE }, (t) => t).clave_api, '[SECRET]');
});

test('formulaire au champ voisin secret : seule la valeur est cachée, pas la mission ni les autres paramètres', () => {
  const entree = { action: 'remplir-mdp', mission: 'mt-004', champ: 'mdp', valeur: MDP, url: 'https://exemple.test/connexion', etape: 7 };
  const vu = masquerEntree(entree, (t) => new Redactor().redact(t), { outil: 'banc' });
  assert.deepEqual(vu, { ...entree, valeur: '[SECRET]' });
});

test('journal d\'audit : seuls le résumé, la raison, le « pourquoi » et les notes sont masqués — jamais la date ni « via »', async () => {
  const d = mkdtempSync(join(tmpdir(), 'audit-')), f = join(d, 'audit.jsonl');
  try {
    const h = new Heimdall(DEFAULT_CONFIG.policy, allowAll, f);
    const annee = new Date().toISOString().slice(0, 4);
    // Un masquage qui retirerait « human » et l'année (un secret qui vaudrait ces mots) : la ligne garde sa date et « via ».
    const masquerJournal = (t: string) => t.split('human').join('[SECRET]').split(annee).join('[SECRET]');
    const r = await h.gate({ tool: 'shell', risk: 'exec', summary: `lancer human ${annee}`, sessionId: 's', tainted: false, command: 'connecter-x', masquerJournal });
    assert.equal(r.allowed && r.via, 'human');
    const l = JSON.parse(readFileSync(f, 'utf8').trim().split('\n').at(-1)!) as Record<string, unknown>;
    assert.equal(l.via, 'human');
    assert.ok(!Number.isNaN(Date.parse(String(l.t))) && String(l.t).startsWith(annee), 'la date reste lisible');
    assert.equal(l.summary, 'lancer [SECRET] [SECRET]');
    assert.ok(!String(l.why).includes('human'), 'le « pourquoi » est masqué');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('autorisations permanentes et habitudes : l\'exemple gardé (et montré) est masqué ; l\'habitude est toujours reconnue', async () => {
  const TEMOIN = 'Kz8!temoinQ';
  const memoire = new Map<string, string>(), kv = { getKv: (k: string) => memoire.get(k), setKv: (k: string, v: string) => { memoire.set(k, v); } };
  const exemples: string[] = [], appris: string[] = [];
  const surAppris = (_kv: unknown, t: { example: string }) => { appris.push(t.example); };
  habitEvents.on('learned', surAppris);
  let reponse: boolean | 'always' = true, questions = 0;
  const h = new Heimdall(DEFAULT_CONFIG.policy, { approve: async () => { questions++; return reponse; } });
  h.setReviewer(async () => ({ severity: 'important', reason: 'important', flags: [] }), 'equilibre');
  h.setHabitStore({ trusted: (k) => trusted(kv, k), touch: (k) => touchTrust(kv, k), record: (k, outil, ex, oui) => { recordAnswer(kv, k, outil, ex, oui); } });
  const cles: string[] = [];
  h.setGrantStore({ find: () => undefined, add: (k, _t, ex) => { cles.push(k); exemples.push(ex); }, touch: () => {} });
  const g = { tool: 'shell', risk: 'exec' as const, summary: `se connecter avec ${TEMOIN}`, sessionId: 's', tainted: false, command: 'connecter', grantKey: 'shell:connecter', masquerJournal: (t: string) => cacherValeurs(t, [TEMOIN]) };
  try {
    reponse = 'always';
    await h.gate(g);
    reponse = true;
    for (let i = 0; i < 4 && !appris.length; i++) await h.gate(g);
    assert.ok(appris.length, 'l\'habitude est apprise');
    const avant = questions;
    const r = await h.gate(g);
    assert.ok(r.allowed && r.via === 'grant' && questions === avant, 'reconnue à l\'appel suivant (même clé), sans question');
    assert.deepEqual(cles, ['shell:connecter'], 'la clé de reconnaissance reste celle de la vraie entrée');
    const tout = JSON.stringify([exemples, appris, [...memoire.values()]]);
    assert.match(tout, /se connecter avec \[SECRET\]/);
    assert.ok(!tout.includes(TEMOIN), 'ni l\'exemple de l\'autorisation, ni celui de l\'habitude (gardé et montré)');
  } finally { habitEvents.off('learned', surAppris); }
});

test('raison d\'un refus : les valeurs cachées dans l\'entrée de cet appel n\'y sont pas, ni dans l\'historique ni dans la trace', async () => {
  const outil: Tool = { name: 'fake_grave', description: 'action grave factice', risk: 'write', schema: { type: 'object', properties: {} }, grave: (i) => `envoyer le mot de passe ${String(i.password)} à un inconnu`, run: async () => 'parti' };
  const o = makeOdin([call('fake_grave', { password: 'Kz8!temoinR' }), { text: 'Refusé.' }], { approve: false });
  o.tools.register(outil);
  try {
    await o.agent.run('envoie', { sessionId: 's' });
    const garde = JSON.stringify(o.muninn.messagesBetween('s', 0, Date.now() + 1000));
    assert.match(garde, /Action refusée par Heimdall/);
    assert.ok(!garde.includes('Kz8!temoinR'), 'rien dans l\'historique');
    assert.ok(!(o.muninn.getKv('trace:s') ?? '').includes('Kz8!temoinR'), 'rien dans la trace');
  } finally { o.cleanup(); }
});

test('valeurs ordinaires cachées dans l\'entrée : « test » ou « 2024 » ne disparaissent pas de la sortie', () => {
  assert.equal(cacherValeurs('mode test, réservation 2024-11-03, code a1b2', ['test', '2024', 'a1b2']), 'mode test, réservation 2024-11-03, code [SECRET]');
  assert.equal(cacherValeurs('mot motdepassex', ['motdepassex']), 'mot [SECRET]', 'une valeur de 8 caractères ou plus, même faite de lettres');
});

test('valeurs cachées : retrouvées entières ou en morceaux, et retirées seulement entières', () => {
  const r = new Redactor();
  const entree = { password: 'abcd1234', note: 'le mot de passe est Zebre-Orange-42 ok', n: { pin: 482193 } };
  const caches = valeursCachees(entree, masquerEntree(entree, (t) => r.redact(t)));
  assert.deepEqual(new Set(caches), new Set(['abcd1234', 'Zebre-Orange-42', '482193']));
  assert.equal(cacherValeurs('pin 482193, 14821930, abcd1234x, (abcd1234)', caches), 'pin [SECRET], 14821930, abcd1234x, ([SECRET])');
});
