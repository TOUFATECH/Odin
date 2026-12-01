// Cyclope, relecture du lot « zones et ligne du temps » : les droits de chacune des huit actions neuves essayés pour de
// vrai (membre, automatisation, tablette « maison » et « complet », clé d'API, conversation marquée), rien n'est lu ni
// écrit quand c'est refusé ; ce que reçoit l'écran de la maison ; les entrées des zones qui pourraient abîmer quelque
// chose. Tout est essayé sur une caméra SIMULÉE (aucune vraie caméra, aucun ffmpeg).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { himinbjorg } from '../src/valhalla/modules/himinbjorg.ts';
import { lireZone, zonesDe, MAX_NOM, MAX_POINTS } from '../src/valhalla/himinbjorg/zones.ts';
import { ajouterEvenement, lireEvenements, FICHIER } from '../src/valhalla/himinbjorg/evenements.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { resetGladsheim } from '../src/valhalla/modules/gladsheim.ts';
import { auNomDe } from '../src/valhalla/sso/acces.ts';
import { valhallaPost } from '../src/web/valhalla-api.ts';
import { maisonRoute } from '../src/web/maison-api.ts';

const NEUVES: Array<[string, Record<string, unknown>]> = [
  ['zones', { camera: 'Cour essai' }],
  ['zone_poser', { camera: 'Cour essai', nom: 'Intruse', points: JSON.stringify([[0, 0], [1, 0], [1, 1]]) }],
  ['zone_retirer', { camera: 'Cour essai', nom: 'Allée' }],
  ['evenements', {}],
  ['marquer_vu', {}],
  ['garde_regler', { jours: 1, secondes: 5 }],
  ['camera_regler', { camera: 'Cour essai', mouvement: false }],
  ['reglages_lire', {}],
];

const R = {} as { v: Valhalla; home: string; srv: ReturnType<typeof createServer>; base: string; maison: Record<string, string>; complet: Record<string, string> };
const SESSION = { 'x-essai-session': '1' };
const etat = async (h: Record<string, string>) => await (await fetch(R.base + '/api/maison/etat', { headers: h })).json() as { fenetre: Array<{ widgets: Array<{ kind: string; app?: string; kpis?: Array<{ label: string; value: string }> }> }> };
const kpisCyclope = async (h: Record<string, string>) => (await etat(h)).fenetre.flatMap((p) => p.widgets).find((w) => w.kind === 'chiffres' && w.app === 'Cyclope')?.kpis ?? [];
/** Une empreinte de tout ce que Cyclope range : ses réglages et son journal d'événements. */
const empreinte = () => JSON.stringify(R.v.ctx('himinbjorg').settings) + (existsSync(join(R.v.ctx('himinbjorg').dir, FICHIER)) ? readFileSync(join(R.v.ctx('himinbjorg').dir, FICHIER), 'utf8') : '');

describe('Cyclope (relecture)', () => {
  before(async () => {
    R.home = mkdtempSync(join(tmpdir(), 'cyclope-relecture-'));
    const fetchCoupe = (async () => { throw new Error('réseau coupé par l\'essai'); }) as typeof fetch;
    R.v = new Valhalla(R.home, allModules({ paths: { home: R.home, workspace: R.home }, cfg: DEFAULT_CONFIG } as never), { run: async () => ({ code: 1, out: '', err: '' }), fetch: fetchCoupe, notify: async () => {}, autonomy: () => 'equilibre' });
    setValhalla(R.v); resetGladsheim();
    const c = R.v.ctx('himinbjorg');
    c.saveSettings({ cams: [{ name: 'Cour essai', url: 'rtsp://192.0.2.20/flux', motion: true, record: true, sensitivity: 2, zones: [lireZone('Allée', 'zone', [[0, 0], [0.5, 0], [0.5, 1]])] }] });
    ajouterEvenement({ home: c.home, dir: c.dir }, { cam: 'Cour essai', at: new Date().toISOString(), part: 9, zones: ['Allée'], surveille: true });
    R.maison = { 'x-odin-maison': ((await R.v.act('gladsheim', 'cle_tablette', { nom: 'Tablette essai', droits: 'maison' })).data as { key: string }).key };
    R.complet = { 'x-odin-maison': ((await R.v.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key };
    R.srv = createServer((req, res) => { void maisonRoute(req, res, new URL(req.url!, 'http://x'), { authed: req.headers['x-essai-session'] === '1', name: '', mascot: '<svg></svg>', fail: () => {}, ask: async () => '' }).then((fait) => { if (!fait) { res.writeHead(404); res.end(); } }); });
    await new Promise<void>((ok) => R.srv.listen(0, 'localhost', () => ok()));
    const ici = R.srv.address() as { address: string; port: number };
    R.base = `http://${ici.address.includes(':') ? `[${ici.address}]` : ici.address}:${ici.port}`;
  });
  after(() => { R.srv?.close(); setValhalla(undefined); R.v?.stop(); if (R.home) rmSync(R.home, { recursive: true, force: true }); });

  test('droits : chacune des huit actions neuves est refusée à tout autre que le propriétaire en personne, sans rien lire ni écrire', async () => {
    const membre = { login: 'nour', name: 'Nour', groups: ['famille'] };
    const autres: Array<[string, () => Promise<{ ok?: boolean; text?: string; data?: unknown }>]> = [];
    for (const [id, input] of NEUVES) {
      autres.push(
        [`${id} · membre (qui)`, () => R.v.act('himinbjorg', id, input, { qui: 'member' })],
        [`${id} · membre (connecté)`, () => auNomDe(membre, () => R.v.act('himinbjorg', id, input))],
        [`${id} · automatisation`, () => R.v.act('himinbjorg', id, input, { auto: true })],
        [`${id} · tablette « maison »`, () => R.v.act('himinbjorg', id, input, { by: 'tablette « Tablette essai »' as never })],
        [`${id} · tablette « complet »`, () => R.v.act('himinbjorg', id, input, { by: 'tablette « Tablette complète »' as never })],
        [`${id} · conversation marquée`, () => R.v.act('himinbjorg', id, input, { marque: true })],
        [`${id} · clé d'API`, async () => await valhallaPost('/api/valhalla/act', { module: 'himinbjorg', action: id, input }, { sessionProprio: false }) as { ok?: boolean; text?: string }],
      );
    }
    for (const [quoi, f] of autres) {
      const avant = empreinte();
      const r = await f();
      assert.equal(r.ok, false, `${quoi} : refusé`);
      assert.equal(r.data, undefined, `${quoi} : rien de lu`);
      assert.equal(empreinte(), avant, `${quoi} : rien d'écrit`);
    }
    // Le propriétaire, lui, les a toutes (la preuve que l'essai ci-dessus refuse pour la bonne raison).
    for (const [id, input] of NEUVES) assert.notEqual((await R.v.act('himinbjorg', id, input)).ok, false, `${id} : le propriétaire`);
  });

  test('écran de la maison : une tablette « maison » ou « complet » ne reçoit des chiffres de Cyclope rien de plus qu\'avant ce lot', async () => {
    const c = R.v.ctx('himinbjorg');
    ajouterEvenement({ home: c.home, dir: c.dir }, { cam: 'Cour essai', at: new Date().toISOString(), part: 9, zones: ['Allée'], surveille: true });
    const labels = async (h: Record<string, string>) => (await kpisCyclope(h)).map((k) => k.label);
    // Avant ce lot : Caméras, Mouvements 24 h (compté sur les clips), Clips gardés.
    // La tablette « maison » ne reçoit pas Cyclope du tout (comme avant) ; la tablette « complet » reçoit ses chiffres.
    assert.deepEqual(await kpisCyclope(R.maison), []);
    const k = await kpisCyclope(R.complet);
    assert.deepEqual(k.map((x) => x.label), ['Caméras', 'Mouvements 24 h', 'Clips gardés'], 'tablette « complet » : pas de « Non vus »');
    assert.equal(k.find((x) => x.label === 'Mouvements 24 h')?.value, '0', 'tablette « complet » : rien de la ligne du temps (aucun clip ici)');
    // Ni la session sur l'écran de la maison : la vue n'y est pas rendue « en personne ».
    assert.ok(!(await labels(SESSION)).includes('Non vus'));
  });

  test('écran de la maison : une carte « section » posée sur une page de la maison ne montre ni la ligne du temps ni les zones', async () => {
    const g = R.v.ctx('gladsheim');
    const avant = g.settings.fenetre;
    try {
      g.saveSettings({ fenetre: { pages: [{ id: 'p0000001', name: 'Maison', maison: true, widgets: [
        { id: 'w0000001', kind: 'section', module: 'himinbjorg', section: 'Événements', w: 6, h: 3 },
        { id: 'w0000002', kind: 'section', module: 'himinbjorg', section: 'Caméras', w: 6, h: 3 },
      ] }] } });
      for (const h of [R.complet, SESSION]) {
        const ws = (await etat(h)).fenetre.flatMap((p) => p.widgets) as Array<{ kind: string; section?: { title: string; columns?: string[] } }>;
        const titres = ws.filter((w) => w.kind === 'section').map((w) => w.section?.title);
        assert.ok(!titres.includes('Événements'), `ligne du temps servie à l'écran de la maison : ${JSON.stringify(titres)}`);
        assert.ok(!ws.some((w) => w.section?.columns?.includes('Zones')), 'colonne « Zones » servie à l\'écran de la maison');
      }
    } finally { g.saveSettings({ fenetre: avant }); }
  });

  test('zones : les entrées qui pourraient abîmer quelque chose sont refusées ou bornées', () => {
    const tri: Array<[number, number]> = [[0, 0], [1, 0], [1, 1]];
    for (const v of [NaN, Infinity, -Infinity]) assert.throws(() => lireZone('a', 'zone', [[v, 0], [1, 0], [1, 1]]), /illisibles/, String(v));
    assert.throws(() => lireZone('a', 'zone', JSON.stringify([[0, 0], [1, 0], ['1', 1]])), /illisibles/, 'un nombre écrit en texte');
    assert.throws(() => lireZone('a', 'zone', [[0, 0, 0], [1, 0], [1, 1]]), /illisibles/, 'trois coordonnées');
    assert.throws(() => lireZone('a', 'zone', { 0: [0, 0], length: 3 }), /illisibles/, 'un faux tableau');
    assert.throws(() => lireZone('a', 'zone', new Array(MAX_POINTS + 1).fill([0.5, 0.5])), /au plus/);
    const t0 = Date.now(); assert.throws(() => lireZone('a', 'zone', JSON.stringify(new Array(200_000).fill([0.5, 0.5]))), /au plus/); assert.ok(Date.now() - t0 < 2000, 'un tableau énorme est refusé vite');
    const z = lireZone(`<img src=x onerror=alert(1)>${'x'.repeat(200)}`, 'zone', tri);
    assert.equal(z.nom.length, MAX_NOM, 'nom coupé'); assert.equal(z.nom, `<img src=x onerror=alert(1)>${'x'.repeat(200)}`.slice(0, MAX_NOM), 'gardé tel quel : la page l\'écrit comme du texte');
    assert.equal(lireZone('a\u0000b\nc', 'zone', tri).nom, 'abc', 'caractères de contrôle retirés');
    // Des réglages abîmés à la main ne font rien planter ; au plus 16 zones relues.
    assert.deepEqual(zonesDe({ zones: 'rien' }), []);
    assert.equal(zonesDe({ zones: [...new Array(40)].map((_, i) => ({ nom: `z${i}`, genre: 'zone', points: tri, actif: true })) }).length, 16);
    assert.equal(zonesDe({ zones: [{ nom: 'ok', genre: 'zone', points: tri }, { nom: 'abîmée', points: 'x' }, null] }).length, 1);
  });

  test('zones : pas plus de 16 par caméra par l\'action ; une 17e est refusée, en remplacer une reste permis', async () => {
    const c = R.v.ctx('himinbjorg');
    c.saveSettings({ cams: [{ name: 'Seize', url: 'rtsp://192.0.2.21/flux', motion: true, record: false, sensitivity: 2 }] });
    const tri = JSON.stringify([[0, 0], [1, 0], [1, 1]]);
    for (let i = 0; i < 16; i++) assert.notEqual((await R.v.act('himinbjorg', 'zone_poser', { camera: 'Seize', nom: `z${i}`, points: tri })).ok, false, `z${i}`);
    const r = await R.v.act('himinbjorg', 'zone_poser', { camera: 'Seize', nom: 'z16', points: tri });
    assert.equal(r.ok, false); assert.match(r.text, /16 zones au plus/);
    assert.notEqual((await R.v.act('himinbjorg', 'zone_poser', { camera: 'Seize', nom: 'z3', points: tri, actif: false })).ok, false, 'remplacer');
  });

  test('« Tout marquer vu » ne marque que ce que montre le filtre (caméra, zone, jour)', async () => {
    const c = R.v.ctx('himinbjorg'), l = { home: c.home, dir: c.dir }, at = new Date().toISOString();
    const dans = ajouterEvenement(l, { cam: 'Cour essai', at, part: 9, zones: ['Allée'], surveille: true });
    const hors = ajouterEvenement(l, { cam: 'Cour essai', at, part: 9, zones: [], surveille: true });
    const r = await R.v.act('himinbjorg', 'marquer_vu', { camera: 'Cour essai', zone: 'Allée', jour: '' });
    assert.notEqual(r.ok, false);
    const e = lireEvenements(l);
    assert.equal(e.find((x) => x.id === dans.id)?.vu, true);
    assert.equal(e.find((x) => x.id === hors.id)?.vu, false, 'l\'événement hors de la zone choisie reste non vu');
  });

  test('journal : le fichier des événements ne contient aucun nom de caméra ni de zone, même après « marquer vu »', async () => {
    const c = R.v.ctx('himinbjorg');
    await R.v.act('himinbjorg', 'marquer_vu', {});
    const brut = readFileSync(join(c.dir, FICHIER), 'utf8');
    assert.ok(brut.startsWith('odc1:'));
    assert.ok(!/Cour essai|Allée/.test(brut));
    assert.ok(lireEvenements({ home: c.home, dir: c.dir }).every((e) => e.vu));
  });
});
