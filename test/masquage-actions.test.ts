// Le nettoyage, une fois, des anciennes lignes du journal des actions (décision du propriétaire du 02/12 : « Nettoyer
// le journal des actions seulement »). Seul le résumé change ; le numéro, le tour, l'outil, l'état et l'heure restent à
// l'octet près (« la même action refaite » reste reconnue) ; le journal d'audit n'est jamais touché ; un arrêt avant
// la fin ne laisse rien à moitié fait ; coffre fermé, il attend ; aucune copie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OdinConfig } from '../src/config.ts';
import { empreinteAction, FICHIER_ACTIONS, JournalActions } from '../src/heimdall/actions-journal.ts';
import { Redactor } from '../src/heimdall/redact.ts';
import { EN_COURS_MASQUAGE_ACTIONS, ligneMasquageActions, MARQUE_MASQUAGE_ACTIONS, masquerJournalActions, resumeMasque, VERROU_MASQUAGE_ACTIONS } from '../src/migrations/masquage-actions.ts';
import { MockProvider } from '../src/providers/mock.ts';
import { createOdin } from '../src/runtime.ts';

// Des valeurs-témoins, fabriquées pour l'essai (aucune n'ouvre quoi que ce soit).
const JETON = `ghp_${'Z9y8X7w6V5u4T3s2R1q0'.repeat(2)}`;
const r = new Redactor();
const masquer = (t: string) => r.redact(t);

/** Une mémoire minimale (la migration n'utilise que le dossier et les marques). */
function memoire(dir: string | null) {
  const kv = new Map<string, string>();
  return { dir, getKv: (k: string) => kv.get(k), setKv: (k: string, v: string) => { kv.set(k, v); }, kv };
}

const CLE = randomBytes(32), TOUR = 'web:principal#essai';
const N1 = empreinteAction('fs_write', { path: 'notes.txt', content: JETON }, TOUR, CLE);
const N2 = empreinteAction('fake_formulaire', { access_token: JETON, pin: '4821', ville: 'Mamoudzou' }, TOUR, CLE);
const N3 = empreinteAction('send_message', { to: 'Ali', text: 'bonjour' }, TOUR, CLE);

/** Un ancien journal : des résumés écrits avant le masquage, une ligne sans résumé, une ligne coupée par une panne. */
function ancienJournal(): { dir: string; fichier: string; lignes: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'odin-masquage-actions-'));
  const fichier = join(dir, FICHIER_ACTIONS);
  const lignes = [
    JSON.stringify({ n: N1, tour: TOUR, outil: 'fs_write', etat: 'lancée', t: 1_764_000_000_001, resume: `écrire notes.txt : le jeton ${JETON}` }),
    JSON.stringify({ n: N1, tour: TOUR, outil: 'fs_write', etat: 'faite', t: 1_764_000_000_002 }),
    // Un outil sans résumé à lui : « outil {paramètres} », JSON entier → relu et masqué par les noms aussi (« pin »).
    JSON.stringify({ n: N2, tour: TOUR, outil: 'fake_formulaire', etat: 'lancée', t: 1_764_000_000_003, resume: `fake_formulaire ${JSON.stringify({ access_token: JETON, pin: '4821', ville: 'Mamoudzou' })}` }),
    // Rien à masquer : laissée à l'octet près.
    JSON.stringify({ n: N3, tour: TOUR, outil: 'send_message', etat: 'lancée', t: 1_764_000_000_004, resume: 'envoyer « bonjour » à Ali' }),
    // Une ligne coupée par une panne : laissée, comptée.
    `{"n":"${N3}","tour":"${TOUR}","outil":"send_mes`,
  ];
  writeFileSync(fichier, `${lignes.join('\n')}\n`);
  return { dir, fichier, lignes };
}

test('le chemin normal : seul le résumé change, les autres champs restent à l\'octet près ; une fois, sans copie', () => {
  const { dir, fichier, lignes } = ancienJournal();
  try {
    const mu = memoire(dir);
    const res = masquerJournalActions({ mu, masquer, langue: 'fr' });
    assert.deepEqual([res.fait, res.lignes, res.laissees], [true, 2, 1], JSON.stringify(res));
    const apres = readFileSync(fichier, 'utf8').split('\n');
    assert.equal(apres.length, lignes.length + 1, 'même nombre de lignes');
    assert.ok(!readFileSync(fichier, 'utf8').includes(JETON), 'plus de jeton en clair');
    for (const i of [1, 3, 4]) assert.equal(apres[i], lignes[i], `ligne ${i + 1} intacte à l'octet près`);
    for (const i of [0, 2]) {
      const a = JSON.parse(lignes[i]) as Record<string, unknown>, b = JSON.parse(apres[i]) as Record<string, unknown>;
      assert.deepEqual(Object.keys(b), Object.keys(a), 'mêmes champs, même ordre');
      for (const k of Object.keys(a)) if (k !== 'resume') assert.equal(JSON.stringify(b[k]), JSON.stringify(a[k]), `${k} inchangé`);
      assert.notEqual(b.resume, a.resume);
    }
    const r2 = (JSON.parse(apres[2]) as { resume: string }).resume;
    assert.match(r2, /Mamoudzou/, 'le voisin reste lisible');
    assert.doesNotMatch(r2, /4821/, 'une valeur ordinaire sous un nom de secret est masquée quand le JSON est entier');
    assert.match((JSON.parse(apres[0]) as { resume: string }).resume, /notes\.txt/, 'l\'action reste lisible');
    assert.equal(readdirSync(dir).filter((f) => f !== FICHIER_ACTIONS).length, 0, 'aucune copie, aucun temporaire, verrou retiré');
    const dit = JSON.parse(mu.getKv('deferred') ?? '[]') as string[];
    assert.equal(dit.length, 1);
    // (Elle ne promet pas plus que ce qui est fait : les clés reconnues, les lignes laissées, la limite d'un résumé coupé.)
    assert.match(dit[0], /clés que j'ai reconnues dans le résumé de 2 ancienne\(s\) ligne\(s\) ; 1 ligne\(s\) au format inattendu.*Un résumé coupé peut encore montrer une valeur.*journal d'audit n'est pas touché/s);
    assert.match(mu.getKv(MARQUE_MASQUAGE_ACTIONS) ?? '', /"etat":"fait"/);
    // Un second passage ne fait rien.
    const avant = readFileSync(fichier, 'utf8');
    assert.equal(masquerJournalActions({ mu, masquer }).raison, 'deja');
    assert.equal(readFileSync(fichier, 'utf8'), avant);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('« la même action refaite dans la même demande » est encore reconnue après le nettoyage (numéro et état intacts)', () => {
  const { dir, fichier } = ancienJournal();
  try {
    const avant = new JournalActions(fichier);
    assert.equal(masquerJournalActions({ mu: memoire(dir), masquer }).fait, true);
    const apres = new JournalActions(fichier);
    // Le numéro est recalculé sur la VRAIE entrée, avec la clé du journal : il retombe sur la ligne nettoyée.
    const n = empreinteAction('fs_write', { path: 'notes.txt', content: JETON }, TOUR, CLE);
    assert.equal(apres.etat(TOUR, n)?.etat, 'faite');
    assert.equal(apres.etat(TOUR, n)?.t, avant.etat(TOUR, n)?.t);
    assert.equal(apres.etat(TOUR, N2)?.etat, 'à confirmer', 'une action coupée reste « à confirmer »');
    assert.deepEqual(apres.aConfirmer(), avant.aConfirmer());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('arrêt simulé juste avant le renommage : rien n\'est changé, aucune marque, il est prévenu ; le démarrage suivant réussit', () => {
  const { dir, fichier } = ancienJournal();
  try {
    const avant = readFileSync(fichier, 'utf8'), mu = memoire(dir);
    const res = masquerJournalActions({ mu, masquer, langue: 'fr', avantRenommage: () => { throw new Error('arrêt simulé'); } });
    assert.deepEqual([res.fait, res.raison], [false, 'ecriture']);
    assert.equal(readFileSync(fichier, 'utf8'), avant, 'le fichier n\'a pas changé d\'un octet');
    assert.equal(mu.getKv(MARQUE_MASQUAGE_ACTIONS), undefined, 'aucune marque : on réessaiera');
    assert.equal(readdirSync(dir).filter((f) => f !== FICHIER_ACTIONS).length, 0, 'aucun temporaire laissé');
    assert.match(mu.getKv('deferred') ?? '', /rien n'est changé/);
    const deux = masquerJournalActions({ mu, masquer, langue: 'fr' });
    assert.equal(deux.fait, true);
    const dit = JSON.parse(mu.getKv('deferred') ?? '[]') as string[];
    assert.equal(dit.length, 1, 'l\'avis d\'échec est remplacé');
    assert.doesNotMatch(dit[0], /rien n'est changé/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('une ligne ajoutée pendant le passage (une commande à la main) : rien n\'est fait, elle n\'est pas perdue', () => {
  const { dir, fichier } = ancienJournal();
  try {
    let ajoutee = false;
    const res = masquerJournalActions({ mu: memoire(dir), masquer: (t) => { if (!ajoutee) { ajoutee = true; appendFileSync(fichier, `${JSON.stringify({ n: 'x', tour: 'y', outil: 'z', etat: 'faite', t: 1 })}\n`); } return masquer(t); } });
    assert.equal(res.raison, 'ecriture');
    assert.match(readFileSync(fichier, 'utf8'), /"n":"x"/, 'la ligne ajoutée est là');
    assert.ok(readFileSync(fichier, 'utf8').includes(JETON), 'rien d\'autre n\'a changé');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('une ligne coupée par une panne au milieu d\'un caractère : laissée à l\'octet près (pas de U+FFFD), comptée', () => {
  const { dir, fichier } = ancienJournal();
  try {
    // Le début d'un émoji (F0 9F) sans sa fin, puis une ligne normale écrite après la panne.
    const coupee = Buffer.concat([Buffer.from(`{"n":"${N3}","tour":"${TOUR}","outil":"x","etat":"lancée","t":5,"resume":"jeton ${JETON} `, 'utf8'), Buffer.from([0xf0, 0x9f])]);
    const apres = Buffer.from(`${JSON.stringify({ n: N3, tour: TOUR, outil: 'x', etat: 'faite', t: 6 })}\n`, 'utf8');
    appendFileSync(fichier, Buffer.concat([coupee, Buffer.from('\n'), apres]));
    const res = masquerJournalActions({ mu: memoire(dir), masquer });
    assert.deepEqual([res.fait, res.lignes, res.laissees], [true, 2, 2], JSON.stringify(res));
    const octets = readFileSync(fichier);
    assert.ok(octets.includes(coupee), 'la ligne coupée est restée à l\'octet près');
    assert.ok(!octets.includes(Buffer.from([0xef, 0xbf, 0xbd])), 'aucun U+FFFD écrit');
    assert.ok(octets.includes(apres), 'la ligne suivante aussi');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('une ligne ajoutée par un autre processus entre la dernière relecture et le renommage n\'est pas perdue', () => {
  const windows = process.platform === 'win32';
  const ligne = `${JSON.stringify({ n: 'autre', tour: 'y', outil: 'z', etat: 'faite', t: 7 })}\n`;
  // 1. Une ligne écrite (ouvert, écrit, fermé, comme `ajouter`) juste après la dernière relecture, avant le renommage.
  {
    const { dir, fichier } = ancienJournal();
    try {
      const res = masquerJournalActions({ mu: memoire(dir), masquer, avantRenommage: () => appendFileSync(fichier, ligne) });
      const t = readFileSync(fichier, 'utf8');
      assert.ok(t.endsWith(ligne), 'la ligne est là, à la fin');
      // Windows : vue à la revue de la taille, rien n'est fait ; ailleurs : recopiée après le renommage.
      if (windows) { assert.equal(res.raison, 'ecriture'); assert.ok(t.includes(JETON)); } else { assert.equal(res.fait, true); assert.ok(!t.includes(JETON)); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  // 2. L'autre processus tient le journal ouvert (en ajout) et écrit APRÈS le renommage, dans l'ancien fichier.
  {
    const { dir, fichier } = ancienJournal();
    const fd = openSync(fichier, 'a');
    try {
      const res = masquerJournalActions({ mu: memoire(dir), masquer, apresRenommage: () => { writeSync(fd, ligne); } });
      if (windows) {
        // Windows refuse de remplacer un fichier ouvert : rien n'est changé ; sa ligne arrive dans le journal intact.
        assert.equal(res.raison, 'ecriture');
        writeSync(fd, ligne);
        assert.ok(readFileSync(fichier, 'utf8').endsWith(ligne) && readFileSync(fichier, 'utf8').includes(JETON));
      } else {
        assert.equal(res.fait, true);
        assert.ok(readFileSync(fichier, 'utf8').endsWith(ligne), 'recopiée à la fin du nouveau fichier');
      }
    } finally { closeSync(fd); rmSync(dir, { recursive: true, force: true }); }
  }
});

test('coffre fermé : rien, aucune marque ; verrou d\'un autre processus vivant : rien ; sans dossier ou sans journal : rien à faire', () => {
  const { dir, fichier } = ancienJournal();
  try {
    const avant = readFileSync(fichier, 'utf8'), mu = memoire(dir);
    assert.equal(masquerJournalActions({ mu, masquer, coffreLu: false }).raison, 'coffre');
    assert.equal(mu.getKv(MARQUE_MASQUAGE_ACTIONS), undefined);
    writeFileSync(join(dir, VERROU_MASQUAGE_ACTIONS), JSON.stringify({ pid: process.pid, at: Date.now() }));
    assert.equal(masquerJournalActions({ mu, masquer }).raison, 'verrou');
    assert.equal(readFileSync(fichier, 'utf8'), avant);
    rmSync(join(dir, VERROU_MASQUAGE_ACTIONS));
    assert.equal(masquerJournalActions({ mu, masquer, coffreLu: true }).fait, true);
    assert.equal(masquerJournalActions({ mu: memoire(null), masquer }).raison, 'sans-dossier');
    const vide = mkdtempSync(join(tmpdir(), 'odin-masquage-actions-'));
    try { assert.equal(masquerJournalActions({ mu: memoire(vide), masquer }).raison, 'rien'); } finally { rmSync(vide, { recursive: true, force: true }); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('arrêt après le renommage et avant la marque : le passage suivant pose la marque et dit « nettoyage fait », sans compte', () => {
  const { dir } = ancienJournal();
  try {
    const mu = memoire(dir);
    masquerJournalActions({ mu, masquer });
    // Ce que laisserait un passage coupé juste après sa réécriture : « en cours » posé, pas de marque.
    mu.kv.delete(MARQUE_MASQUAGE_ACTIONS); mu.kv.set(EN_COURS_MASQUAGE_ACTIONS, 'x'); mu.kv.delete('deferred');
    const res = masquerJournalActions({ mu, masquer, langue: 'fr' });
    assert.equal(res.raison, 'fait-avant');
    const dit = JSON.parse(mu.getKv('deferred') ?? '[]') as string[];
    assert.equal(dit.length, 1);
    assert.match(dit[0], /nettoyage .* est fait/);
    assert.doesNotMatch(dit[0], /\d+ ancienne/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('un résumé : JSON entier relu (noms de secret), sinon le masqueur de texte seul ; rien à cacher → le texte d\'origine', () => {
  assert.equal(resumeMasque('fake {"a": 1}', 'fake', masquer), 'fake {"a": 1}', 'pas remis en forme quand rien n\'est caché');
  assert.doesNotMatch(resumeMasque('fake {"password":"Corail-Rouge-913","ville":"Mamoudzou"}', 'fake', masquer), /Corail/);
  // Un JSON coupé (le cas le plus fréquent) : seul le masqueur de texte passe (dit franchement dans l'en-tête).
  assert.doesNotMatch(resumeMasque(`fake {"token":"${JETON}","vil`, 'fake', masquer), new RegExp(JETON));
  assert.ok(resumeMasque(`fake {"pin":"4821","vil`, 'fake', masquer).includes('4821'), 'limite connue : un JSON coupé garde une valeur ordinaire sous un nom de secret');
  assert.match(ligneMasquageActions('es-ES', 3, 0), /3 línea/);
  assert.match(ligneMasquageActions('sw', 3, 0), /3 old line/);
});

test('au démarrage : seulement le service ; le journal d\'audit n\'est jamais touché, même s\'il garde une clé', () => {
  const home = mkdtempSync(join(tmpdir(), 'odin-masquage-actions-home-'));
  const calme = (c: OdinConfig): OdinConfig => ({ ...c, mimir: { ...c.mimir, enabled: false } });
  const avantCle = process.env.BRISINGAMEN_KEY;
  try {
    let o = createOdin({ home, provider: new MockProvider([]), configOverride: calme });
    const memoireDir = o.muninn.dir!, logs = o.paths.logs;
    o.close();
    const journal = join(memoireDir, FICHIER_ACTIONS), audit = join(logs, 'audit.jsonl');
    writeFileSync(journal, `${JSON.stringify({ n: N1, tour: TOUR, outil: 'fs_write', etat: 'lancée', t: 1, resume: `jeton ${JETON}` })}\n`);
    mkdirSync(logs, { recursive: true });
    appendFileSync(audit, `${JSON.stringify({ at: 1, tool: 'fs_write', summary: `jeton ${JETON}` })}\n`);
    const auditAvant = readFileSync(audit);
    // Une commande « odin … » à la main : jamais.
    o = createOdin({ home, provider: new MockProvider([]), configOverride: calme });
    assert.equal(o.muninn.getKv(MARQUE_MASQUAGE_ACTIONS), undefined, 'pas pour une commande à la main');
    o.close();
    assert.ok(readFileSync(journal, 'utf8').includes(JETON));
    // Le service, coffre présent mais sans sa clé : il attend.
    mkdirSync(join(home, 'valhalla', 'brisingamen'), { recursive: true });
    writeFileSync(join(home, 'valhalla', 'brisingamen', 'coffre.bin'), 'x');
    delete process.env.BRISINGAMEN_KEY;
    o = createOdin({ home, provider: new MockProvider([]), configOverride: calme, service: true });
    assert.equal(o.muninn.getKv(MARQUE_MASQUAGE_ACTIONS), undefined, 'coffre fermé : aucune marque');
    o.close();
    rmSync(join(home, 'valhalla'), { recursive: true, force: true });
    o = createOdin({ home, provider: new MockProvider([]), configOverride: calme, service: true });
    assert.match(o.muninn.getKv(MARQUE_MASQUAGE_ACTIONS) ?? '', /"etat":"fait"/);
    o.close();
    assert.ok(!readFileSync(journal, 'utf8').includes(JETON), 'le journal des actions est nettoyé');
    // (Le démarrage peut y AJOUTER des lignes ; ce qui y était reste à l'octet près.)
    assert.ok(existsSync(audit) && readFileSync(audit).subarray(0, auditAvant.length).equals(auditAvant), 'les lignes du journal d\'audit n\'ont pas bougé d\'un octet (sa clé y reste)');
  } finally {
    if (avantCle !== undefined) process.env.BRISINGAMEN_KEY = avantCle;
    rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
});
