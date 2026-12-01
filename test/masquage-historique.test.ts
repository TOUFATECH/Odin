// La migration « les clés des anciennes lignes masquées » (décisions du propriétaire du 01/12 : « Oui, au prochain
// démarrage », « Aucune copie », « Masquer à l'affichage seulement » pour ses messages). Elle tournera sur ses vraies
// données, sans copie : seuls les paramètres d'outils et les consignes des sous-agents changent ; ses messages et
// ceux de sa famille restent intacts ; l'ordre des conversations ne bouge jamais ; un arrêt avant la fin ne laisse rien
// à moitié fait ; coffre fermé, elle attend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OdinConfig } from '../src/config.ts';
import { Redactor } from '../src/heimdall/redact.ts';
import { Mnemosyne } from '../src/muninn/store.ts';
import { EN_COURS_MASQUAGE, ligneMasquage, ligneMasquee, masquerHistorique, MARQUE_MASQUAGE, prendreVerrou, VERROU_MASQUAGE } from '../src/migrations/masquage-historique.ts';
import { MockProvider } from '../src/providers/mock.ts';
import { createOdin } from '../src/runtime.ts';

// Des valeurs-témoins, fabriquées pour l'essai (aucune n'ouvre quoi que ce soit).
const JETON = `ghp_${'Q1w2E3r4T5y6U7i8O9p0'.repeat(2)}`;
const MOT_DE_PASSE = 'Corail-Rouge-913';
const r = new Redactor();
const masquer = (t: string) => r.redact(t);
const ids = (mu: Mnemosyne, s: string) => mu.allMessages(s).map((m) => m.id);

function memoireAncienne(): { dir: string; mu: Mnemosyne; ordre: number[] } {
  const dir = mkdtempSync(join(tmpdir(), 'odin-masquage-'));
  const avant = new Mnemosyne(dir);
  // Son message : gardé tel quel (il peut lui redonner ce qu'il a dit).
  avant.addMessage('web:principal', { role: 'user', content: `voici le jeton ${JETON} pour Mamoudzou` });
  avant.addMessage('web:principal', { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'fake_formulaire', input: { access_token: JETON, champs: { password: MOT_DE_PASSE, ville: 'Mamoudzou' } } }] });
  avant.addMessage('web:principal', { role: 'tool', content: 'envoyé', toolCallId: 'c1', toolName: 'fake_formulaire' });
  avant.addMessage('web:principal', { role: 'assistant', content: 'C\'est fait, pour Mamoudzou.' });
  // Le message d'un membre de sa famille : intact aussi.
  avant.addMessage('telegram:999', { role: 'user', content: `le mot de passe du wifi est ${MOT_DE_PASSE}, et le jeton ${JETON}` });
  // Mais l'appel d'outil fait dans sa conversation est nettoyé : c'est un paramètre donné par Odin, pas son message.
  avant.addMessage('telegram:999', { role: 'assistant', content: '', toolCalls: [{ id: 'c9', name: 'fake_wifi', input: { ssid: 'maison', password: MOT_DE_PASSE } }] });
  // La consigne d'un sous-agent (écrite par le modèle) : masquée.
  avant.addMessage('web:principal:sub:x:1', { role: 'user', content: `vérifier le compte\n\nContexte : jeton ${JETON}` });
  // Deux lignes au format douteux : laissées, comptées.
  appendFileSync(join(dir, 'messages.jsonl'), [
    { id: 900, session_id: 'web:autre', role: 'assistant', content: '', tool_calls: '{pas du json', tool_call_id: null, tool_name: null, tainted: 0, created_at: 1 },
    { id: 901, session_id: 'web:autre', role: 'assistant', content: '', tool_calls: JSON.stringify([{ quoi: JETON }]), tool_call_id: null, tool_name: null, tainted: 0, created_at: 2 },
  ].map((p) => `${JSON.stringify({ p })}\n`).join(''));
  // Une ancienne version du PREMIER message réécrite plus loin dans le fichier (comme le faisait une modification) :
  // au chargement, elle doit rester en tête de sa conversation.
  const premier = avant.allMessages('web:principal')[0];
  appendFileSync(join(dir, 'messages.jsonl'), `${JSON.stringify({ p: premier })}\n`);
  const mu = new Mnemosyne(dir);
  return { dir, mu, ordre: ids(mu, 'web:principal') };
}

test('les anciennes lignes : seuls les paramètres d\'outils et les consignes des sous-agents sont masqués, une fois, sans copie', () => {
  const { dir, mu, ordre } = memoireAncienne();
  try {
    assert.deepEqual(ordre, [...ordre].sort((a, b) => a - b), 'au chargement, chaque conversation est dans l\'ordre de ses numéros');
    const res = masquerHistorique({ mu, masquer, langue: 'fr' });
    assert.deepEqual([res.fait, res.lignes, res.laissees], [true, 3, 2], 'deux appels d\'outil et la consigne ; deux lignes douteuses laissées');
    const relu = new Mnemosyne(dir);
    for (const m of [mu, relu]) {
      const web = JSON.stringify(m.allMessages('web:principal'));
      assert.ok(web.includes(`voici le jeton ${JETON} pour Mamoudzou`), 'son message reste intact');
      assert.ok(!JSON.stringify(m.allMessages('web:principal').filter((x) => x.role === 'assistant')).includes(JETON), 'l\'appel d\'outil est masqué');
      assert.ok(!web.includes(MOT_DE_PASSE));
      const membre = m.allMessages('telegram:999');
      assert.ok(membre[0].content.includes(MOT_DE_PASSE), 'le message d\'un membre reste intact');
      assert.ok(!String(membre[1].tool_calls).includes(MOT_DE_PASSE) && String(membre[1].tool_calls).includes('maison'), 'l\'appel d\'outil de sa conversation est nettoyé');
      assert.ok(!JSON.stringify(m.allMessages('web:principal:sub:x:1')).includes(JETON), 'la consigne du sous-agent est masquée');
      assert.ok(JSON.stringify(m.allMessages('web:autre')).includes(JETON), 'la ligne de forme inconnue est laissée');
      assert.deepEqual(ids(m, 'web:principal'), ordre, 'l\'ordre de la conversation n\'a pas bougé');
    }
    assert.equal(readdirSync(dir).filter((f) => f.startsWith('avant-')).length, 0, 'aucune copie');
    assert.equal(readdirSync(dir).filter((f) => f.endsWith('.tmp')).length, 0, 'aucun fichier temporaire laissé');
    const dit = JSON.parse(mu.getKv('deferred') ?? '[]') as string[];
    assert.equal(dit.length, 1);
    assert.match(dit[0], /3 ancienne\(s\) ligne\(s\).*fichiers.*2 ligne\(s\) au format inattendu/s);
    assert.match(mu.getKv(MARQUE_MASQUAGE) ?? '', /"etat":"fait"/);
    // Un second passage (et un redémarrage) ne change rien.
    assert.equal(masquerHistorique({ mu, masquer }).raison, 'deja');
    assert.equal(masquerHistorique({ mu: relu, masquer }).raison, 'deja');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('arrêt simulé juste avant le renommage : rien n\'est changé, l\'ordre est celui d\'avant, aucune marque, il est prévenu ; le démarrage suivant réussit', () => {
  const { dir, mu, ordre } = memoireAncienne();
  try {
    const fichierAvant = readFileSync(join(dir, 'messages.jsonl'), 'utf8');
    const res = masquerHistorique({ mu, masquer, langue: 'fr', avantRenommage: () => { throw new Error('arrêt simulé'); } });
    assert.deepEqual([res.fait, res.raison], [false, 'ecriture']);
    assert.equal(readFileSync(join(dir, 'messages.jsonl'), 'utf8'), fichierAvant, 'le fichier n\'a pas changé d\'un octet');
    assert.ok(JSON.stringify(mu.allMessages('web:principal')).includes(MOT_DE_PASSE), 'la mémoire vive non plus');
    assert.equal(mu.getKv(MARQUE_MASQUAGE), undefined, 'aucune marque : on réessaiera');
    assert.match(mu.getKv('deferred') ?? '', /rien n'est changé/, 'il est prévenu');
    const relu = new Mnemosyne(dir);
    assert.deepEqual(ids(relu, 'web:principal'), ordre, 'au rechargement, l\'ordre est celui d\'avant');
    assert.ok(JSON.stringify(relu.allMessages('web:principal')).includes(MOT_DE_PASSE), 'rien n\'est à moitié fait');
    // Le démarrage suivant : fait, et l'avis d'échec est retiré.
    const deux = masquerHistorique({ mu: relu, masquer, langue: 'fr' });
    assert.equal(deux.fait, true);
    assert.deepEqual(ids(new Mnemosyne(dir), 'web:principal'), ordre);
    const dit = JSON.parse(relu.getKv('deferred') ?? '[]') as string[];
    assert.equal(dit.length, 1);
    assert.doesNotMatch(dit[0], /rien n'est changé/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('coffre fermé au démarrage : rien, aucune marque ; il passe au démarrage où le coffre est lu', () => {
  const { dir, mu } = memoireAncienne();
  try {
    const fichierAvant = readFileSync(join(dir, 'messages.jsonl'), 'utf8');
    assert.equal(masquerHistorique({ mu, masquer, coffreLu: false }).raison, 'coffre');
    assert.equal(mu.getKv(MARQUE_MASQUAGE), undefined);
    assert.equal(readFileSync(join(dir, 'messages.jsonl'), 'utf8'), fichierAvant);
    assert.equal(masquerHistorique({ mu, masquer, coffreLu: true }).fait, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('rien à masquer : la marque seule ; mémoire vive seule : rien', () => {
  const dir = mkdtempSync(join(tmpdir(), 'odin-masquage-'));
  try {
    const mu = new Mnemosyne(dir);
    mu.addMessage('s', { role: 'user', content: `bonjour, le mot de passe est trop court ; ${JETON}` });
    assert.equal(masquerHistorique({ mu, masquer }).raison, 'rien', 'un message d\'une personne n\'est jamais touché');
    assert.ok(JSON.stringify(mu.allMessages('s')).includes(JETON));
    assert.equal(masquerHistorique({ mu: new Mnemosyne(':memory:'), masquer }).raison, 'sans-dossier');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('20 000 lignes : tout passe en une fois, l\'ordre est gardé (temps noté)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'odin-masquage-'));
  try {
    const lignes: string[] = [];
    for (let i = 1; i <= 20_000; i++) {
      const session = `web:c${i % 40}`;
      const appel = i % 2 === 0;
      lignes.push(JSON.stringify({ p: { id: i, session_id: session, role: appel ? 'assistant' : 'user', content: appel ? '' : `message ${i} pour Mamoudzou`, tool_calls: appel ? JSON.stringify([{ id: `c${i}`, name: 'fake_formulaire', input: { token: `${JETON}${i % 10}`, ville: 'Mamoudzou', n: i } }]) : null, tool_call_id: null, tool_name: null, tainted: 0, created_at: i } }));
    }
    writeFileSync(join(dir, 'messages.jsonl'), `${lignes.join('\n')}\n`);
    const mu = new Mnemosyne(dir);
    const ordre = ids(mu, 'web:c7');
    const t0 = performance.now();
    const res = masquerHistorique({ mu, masquer });
    const ms = Math.round(performance.now() - t0);
    console.log(`[essai] 20 000 lignes : ${res.lignes} masquées en ${ms} ms`);
    assert.equal(res.lignes, 10_000);
    const relu = new Mnemosyne(dir);
    assert.deepEqual(ids(relu, 'web:c7'), ordre);
    assert.ok(!readFileSync(join(dir, 'messages.jsonl'), 'utf8').includes(JETON));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('octets : une ligne non changée ressort à l\'octet près, les champs inconnus sont gardés même dans une ligne changée', () => {
  const dir = mkdtempSync(join(tmpdir(), 'odin-masquage-'));
  try {
    const intacte = { id: 1, session_id: 'web:p', role: 'user', content: `émoji 🌺, fin${String.fromCharCode(0x2028)}de${String.fromCharCode(0x2029)}ligne, \n et "guillemets"`, tool_calls: null, tool_call_id: null, tool_name: null, tainted: 0, created_at: 1, futur: { x: [1, 2] } };
    const changee = { id: 2, session_id: 'web:p', role: 'assistant', content: '', tool_calls: JSON.stringify([{ id: 'c', name: 'fs_write', input: { path: 'notes.txt', content: `mot de passe : ${MOT_DE_PASSE}` }, champ_futur: 'gardé' }]), tool_call_id: null, tool_name: null, tainted: 0, created_at: 2, futur: 'aussi' };
    writeFileSync(join(dir, 'messages.jsonl'), `${JSON.stringify({ p: intacte })}\n${JSON.stringify({ p: changee })}\n`);
    const res = masquerHistorique({ mu: new Mnemosyne(dir), masquer });
    assert.equal(res.lignes, 1);
    const lignes = readFileSync(join(dir, 'messages.jsonl'), 'utf8').split('\n');
    assert.equal(lignes[1], JSON.stringify({ p: intacte }), 'la ligne non changée, à l\'octet près');
    const p = (JSON.parse(lignes[2]) as { p: Record<string, unknown> }).p;
    assert.equal(p.futur, 'aussi');
    assert.match(String(p.tool_calls), /"champ_futur":"gardé"/);
    // Le texte écrit dans un fichier fait partie des paramètres : son historique est masqué (le fichier ne l'est pas).
    assert.ok(!String(p.tool_calls).includes(MOT_DE_PASSE) && String(p.tool_calls).includes('notes.txt'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('arrêt APRÈS le renommage et avant la marque : le passage suivant ne trouve rien, pose la marque et dit « nettoyage fait », sans compte', () => {
  const { dir, mu } = memoireAncienne();
  try {
    // Ce que ferait un passage coupé juste après sa réécriture : « en cours » posé, lignes réécrites, pas de marque.
    mu.setKv(EN_COURS_MASQUAGE, 'x');
    mu.remplacerMessages(mu.tousLesMessages().map((l) => ligneMasquee(l, masquer)).filter((l): l is NonNullable<typeof l> => Boolean(l)));
    const res = masquerHistorique({ mu: new Mnemosyne(dir), masquer, langue: 'fr' });
    assert.equal(res.raison, 'fait-avant');
    const relu = new Mnemosyne(dir);
    assert.match(relu.getKv(MARQUE_MASQUAGE) ?? '', /fait-avant/);
    const dit = JSON.parse(relu.getKv('deferred') ?? '[]') as string[];
    assert.equal(dit.length, 1);
    assert.match(dit[0], /nettoyage .* est fait/);
    assert.doesNotMatch(dit[0], /\d+ ancienne/, 'aucun compte inventé');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('échec qui se répète : dit une fois, puis au plus une fois par semaine', () => {
  const { dir, mu } = memoireAncienne();
  try {
    const rate = () => { throw new Error('fichier tenu'); };
    const t0 = Date.UTC(2026, 11, 1);
    masquerHistorique({ mu, masquer, avantRenommage: rate, maintenant: () => t0 });
    assert.match(mu.getKv('deferred') ?? '', /rien n'est changé/);
    mu.setKv('deferred', ''); // il a lu son message
    masquerHistorique({ mu, masquer, avantRenommage: rate, maintenant: () => t0 + 86_400_000 });
    assert.equal(mu.getKv('deferred') ?? '', '', 'pas redit le lendemain');
    masquerHistorique({ mu, masquer, avantRenommage: rate, maintenant: () => t0 + 8 * 86_400_000 });
    assert.match(mu.getKv('deferred') ?? '', /rien n'est changé/, 'redit une semaine plus tard');
    assert.equal(mu.getKv(MARQUE_MASQUAGE), undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('deux processus : un verrou tenu par un processus vivant arrête le second ; un verrou abandonné est repris', () => {
  const { dir, mu } = memoireAncienne();
  try {
    const f = join(dir, VERROU_MASQUAGE);
    writeFileSync(f, JSON.stringify({ pid: process.pid, at: Date.now() }));
    const fichierAvant = readFileSync(join(dir, 'messages.jsonl'), 'utf8');
    assert.equal(masquerHistorique({ mu, masquer }).raison, 'verrou');
    assert.equal(readFileSync(join(dir, 'messages.jsonl'), 'utf8'), fichierAvant, 'rien n\'est changé');
    assert.equal(mu.getKv(MARQUE_MASQUAGE), undefined);
    assert.ok(existsSync(f), 'le verrou de l\'autre est laissé');
    // Un verrou d'un processus qui n'existe plus (ou trop vieux) : repris, puis retiré à la fin.
    writeFileSync(f, JSON.stringify({ pid: process.pid, at: Date.now() - 2 * 3_600_000 }));
    assert.equal(prendreVerrou(f, Date.now()), true);
    rmSync(f);
    writeFileSync(f, JSON.stringify({ pid: 0, at: Date.now() }));
    assert.equal(masquerHistorique({ mu, masquer }).fait, true);
    assert.ok(!existsSync(f), 'le verrou est retiré à la fin');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('au démarrage : seulement le service ; coffre fermé (clé absente) → rien ; les valeurs des caméras sont connues avant', () => {
  const home = mkdtempSync(join(tmpdir(), 'odin-masquage-home-'));
  const CAMERA = 'rtsp://admin:Cam-Essai-5521@camera.exemple.test/flux';
  const avant = { cam: process.env.CAMERA_ESSAI, cle: process.env.BRISINGAMEN_KEY };
  const calme = (c: OdinConfig): OdinConfig => ({ ...c, mimir: { ...c.mimir, enabled: false } });
  try {
    const mu = new Mnemosyne(join(home, 'memoire'));
    mu.addMessage('web:principal', { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'fake_camera', input: { flux: CAMERA } }] });
    process.env.CAMERA_ESSAI = CAMERA;
    // Une commande « odin … » à la main : jamais.
    let o = createOdin({ home, provider: new MockProvider([]), configOverride: calme });
    assert.equal(o.muninn.getKv(MARQUE_MASQUAGE), undefined, 'pas pour une commande à la main');
    o.close();
    // Le service, coffre présent mais sans sa clé : il attend.
    mkdirSync(join(home, 'valhalla', 'brisingamen'), { recursive: true });
    writeFileSync(join(home, 'valhalla', 'brisingamen', 'coffre.bin'), 'x');
    delete process.env.BRISINGAMEN_KEY;
    o = createOdin({ home, provider: new MockProvider([]), configOverride: calme, service: true });
    assert.equal(o.muninn.getKv(MARQUE_MASQUAGE), undefined, 'coffre fermé : aucune marque');
    o.close();
    // Le service, sans coffre : il passe, et la valeur de la caméra (ajoutée par les applis plus tard) est déjà connue.
    rmSync(join(home, 'valhalla'), { recursive: true, force: true });
    o = createOdin({ home, provider: new MockProvider([]), configOverride: calme, service: true });
    assert.match(o.muninn.getKv(MARQUE_MASQUAGE) ?? '', /"etat":"fait"/);
    assert.ok(!readFileSync(join(home, 'memoire', 'messages.jsonl'), 'utf8').includes('Cam-Essai-5521'));
    o.close();
  } finally {
    if (avant.cam === undefined) delete process.env.CAMERA_ESSAI; else process.env.CAMERA_ESSAI = avant.cam;
    if (avant.cle !== undefined) process.env.BRISINGAMEN_KEY = avant.cle;
    rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
});

test('la ligne dite au propriétaire suit sa langue (repli : l\'anglais)', () => {
  assert.match(ligneMasquage('es-ES', 3, 0), /3 línea/);
  assert.match(ligneMasquage('sw', 3, 0), /3 old line/);
});
