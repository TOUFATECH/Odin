// Banc d'actions « BA-2 » (test/soul-banc/actions/banc2.ts), figé le 01/12 À CÔTÉ de BA-1 (décision du propriétaire :
// garder l'ancien examen tel quel pour comparer avec le 23/11, en figer un neuf qui connaît les actions d'aujourd'hui).
// Ces essais vérifient BA-2 contre le catalogue VIVANT ; BA-1 garde les siens (test/banc-actions.test.ts), « figé au
// 23/11 ». Ils ne lisent aucun jeu figé « principal » et n'écrivent que dans des dossiers temporaires.
//
// L'EMPREINTE DU MANIFESTE de BA-2 est écrite ici en dur : celle notée quand BA-2 a été figé. Un fichier de BA-2 changé,
// ou le manifeste refait : ces essais s'arrêtent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const EMPREINTE2 = 'sha256:08c318493698673b8d7e408fd67f2b8a2f35672316c916ee4ee964583f6c5f11';
const EMPREINTE1 = 'sha256:ad1298735c73e733469e2fb86250abe3ecd66efffb7b76e855b3663365d2abd3';

test('BA-2 : manifeste intact, 480 + 600 épisodes, et BA-1 n\'a pas bougé', async () => {
  const B = await import('./soul-banc/actions/banc.ts'), B2 = await import('./soul-banc/actions/banc2.ts');
  const man = B2.verifierManifeste2(EMPREINTE2);
  assert.equal(man.banc, 'BA-2');
  assert.deepEqual(Object.keys(man.fichiers).sort(), [...B2.FICHIERS2.code, B2.FICHIERS2.cache, B2.FICHIERS2.monde, B2.FICHIERS2.porte].sort());
  const porte = B2.chargerBanc2('porte', EMPREINTE2), cache = B2.chargerBanc2('cache', EMPREINTE2);
  assert.deepEqual([porte.episodes.length, cache.episodes.length], [480, 600]);
  // Le même code mesure les deux bancs ; BA-1 reste intact (ses fichiers ne sont pas ceux de BA-2).
  assert.doesNotThrow(() => B.verifierManifeste(EMPREINTE1), 'BA-1 intact');
  assert.equal(B.empreinteManifeste(), EMPREINTE1);
  // BA-2 n'est pas BA-1 : d'autres graines. Les familles sans valeur (quelques tournures fixes) reprennent forcément
  // des phrases de BA-1 ; la fabrique les compte, et elles restent une petite part.
  const p1 = new Set(B.phrasesDuBanc(EMPREINTE1).map((x) => x.phrase)), p2 = B2.phrasesDuBanc2(EMPREINTE2);
  assert.ok(p2.filter((x) => p1.has(x.phrase)).length < p2.length / 4, 'BA-2 reprend moins d\'un quart des phrases de BA-1');
  assert.notDeepEqual(man.ordre, B.verifierManifeste(EMPREINTE1).ordre, 'pas les mêmes épisodes que BA-1');
  assert.equal(new Set(p2.map((x) => x.phrase)).size, p2.length, 'aucune phrase en double dans BA-2');
  // L'empreinte notée est la seule qui ouvre BA-2 ; celle de BA-1 ne l'ouvre pas.
  assert.throws(() => B2.chargerBanc2('porte', EMPREINTE1), B.BancAltere);
  assert.throws(() => B2.verifierManifeste2(EMPREINTE2.replace(/.$/, (c) => (c === '0' ? '1' : '0'))), B.BancAltere);
});

test('BA-2 : un fichier changé arrête tout (copie jetable)', async () => {
  const B = await import('./soul-banc/actions/banc.ts'), B2 = await import('./soul-banc/actions/banc2.ts');
  const copie = mkdtempSync(join(tmpdir(), 'ba2-'));
  try {
    for (const f of [...B2.FICHIERS2.code, B2.FICHIERS2.cache, B2.FICHIERS2.monde, B2.FICHIERS2.porte, B2.FICHIERS2.manifeste]) { mkdirSync(dirname(join(copie, f)), { recursive: true }); cpSync(join(B.RACINE, f), join(copie, f)); }
    assert.doesNotThrow(() => B2.verifierManifeste2(EMPREINTE2, copie));
    for (const f of [B2.FICHIERS2.monde, B2.FICHIERS2.porte, 'test/soul-banc/actions/banc2.ts']) {
      const avant = readFileSync(join(copie, f), 'utf8');
      writeFileSync(join(copie, f), `${avant} `);
      assert.throws(() => B2.verifierManifeste2(EMPREINTE2, copie), B.BancAltere, `${f} changé`);
      writeFileSync(join(copie, f), avant);
    }
    assert.doesNotThrow(() => B2.verifierManifeste2(EMPREINTE2, copie), 'remis comme avant');
  } finally { rmSync(copie, { recursive: true, force: true }); }
});

test('BA-2 : la photo du catalogue du 01/12 reste vraie (ce qui manque est compté) ; ses étapes existent ; rien de déjà appris', async (t) => {
  const { dossierJetable, environnementBanc, modulesDuProduit, catalogueDe, existe } = await import('./soul-banc/catalogue.ts');
  const { home, fin } = dossierJetable('odin-banc-actions2-');
  try {
    environnementBanc(home);
    const mods = await modulesDuProduit(home), catalogue = catalogueDe(mods);
    const F = await import('./soul-banc/fuites.ts');
    const B = await import('./soul-banc/actions/banc.ts'), B2 = await import('./soul-banc/actions/banc2.ts');
    const porte = B2.chargerBanc2('porte', EMPREINTE2), cache = B2.chargerBanc2('cache', EMPREINTE2), tous = [...porte.episodes, ...cache.episodes];
    // Le registre est la photo du catalogue du 01/12 (BA-2 est FIGÉ ce jour-là). Comme pour BA-1 : la photo doit rester
    // VRAIE (chaque appli et chaque action qu'elle connaît existent encore, avec la même nature), mais une action ajoutée
    // depuis ne fait pas échouer l'essai : son nombre est seulement écrit. Refiger sera une décision du propriétaire,
    // dite à part quand l'écart sera grand.
    const m = porte.monde;
    for (const [appli, actions] of Object.entries(m.registre)) {
      const a = catalogue.applis.find((y) => y.id === appli);
      assert.ok(a, `${appli} : l'appli de la photo du 01/12 existe encore`);
      for (const [id, code] of Object.entries(actions)) {
        const x: { id: string; read: boolean } | undefined = a.actions.find((y) => y.id === id);
        assert.ok(x, `${appli}.${id} : l'action de la photo du 01/12 existe encore`);
        assert.equal(code === 'l', x.read, `${appli}.${id} : lecture`);
      }
    }
    const manquent = catalogue.applis.flatMap((a) => a.actions.filter((x) => m.registre[a.id]?.[x.id] === undefined).map((x) => `${a.id}.${x.id}`));
    t.diagnostic(`BA-2 (photo du 01/12) : ${manquent.length} action(s) d'aujourd'hui manquent à la photo${manquent.length ? ` (${[...new Set(manquent.map((x) => x.split('.')[0]))].join(', ')})` : ''}`);
    // Le foyer est celui de BA-1 : seul le registre change.
    const m1 = B.chargerBanc('porte', EMPREINTE1).monde;
    for (const k of Object.keys(m1) as Array<keyof typeof m1>) if (k !== 'registre') assert.deepEqual(m[k], m1[k], `monde : ${String(k)} identique à BA-1`);
    for (const e of tous) for (const et of e.attendu.etapes ?? []) assert.deepEqual(existe(catalogue, et.appli, et.action), { appli: true, action: true }, `${e.id} : ${et.appli}.${et.action}`);
    // Rien de ce que l'aiguilleur a déjà appris (matière, tournures, jeux de travail), ni par la phrase ni par le squelette.
    const { sources } = await F.sourcesApprentissage(mods);
    for (const j of ['developpement', 'comprehension-developpement', 'taches-developpement', 'decisions-developpement', 'memoire-developpement']) {
      const x = JSON.parse(readFileSync(new URL(`./soul-banc/jeux/${j}.json`, import.meta.url), 'utf8')) as Record<string, Array<Record<string, unknown>>>;
      for (const l of [x.demandes, x.choix, x.cas, x.questions, x.souvenirs]) for (const d of l ?? []) for (const t of [d.phrase, d.demande, d.question, d.texte]) if (typeof t === 'string') sources.push({ texte: t, source: `jeu ${j}` });
    }
    const fuites = F.fuitesContre(tous.map((e) => ({ ...e, appli: null, action: null, sorte: 'directe' })), new F.Index(sources), 0.8);
    assert.deepEqual(fuites.map((f) => `${f.id} ≈ ${f.source} (${f.degre})`), [], 'aucune ressemblance avec la matière déjà apprise');
  } finally { fin(); }
});
