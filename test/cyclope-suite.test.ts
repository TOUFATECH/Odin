// Cyclope, suite du 01/12 (ses réponses : continu gardé « 7 jours », lire un clip dans la page, « Tout ce qui bouge »,
// visages enrôlés et plaques avec « Écrans d'abord ») : droits de chaque action neuve, la vue (lue sans session par
// l'écran de la maison) n'en reçoit rien, la lecture d'un clip réservée au propriétaire en personne, la reconnaissance
// qui dit « pas encore » sans rien prendre ni ranger, et son point de branchement essayé avec un FAUX modèle.
// Aucune vraie caméra, aucun vrai modèle de vision.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { himinbjorg, preview } from '../src/valhalla/modules/himinbjorg.ts';
import { ajouterEvenement, poserClip } from '../src/valhalla/himinbjorg/evenements.ts';
import { cleVideos, EcrivainChiffre } from '../src/valhalla/himinbjorg/coffre-video.ts';
import { RACINE } from '../src/valhalla/himinbjorg/continu.ts';
import { lectureCyclope, plage, proprietaireEnPersonne } from '../src/valhalla/himinbjorg/lecture.ts';
import { brancherModeleVision, FICHIER_PLAQUES, FICHIER_VISAGES, PAS_ENCORE } from '../src/valhalla/himinbjorg/vision.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { resetGladsheim } from '../src/valhalla/modules/gladsheim.ts';
import { auNomDe } from '../src/valhalla/sso/acces.ts';
import { valhallaPost } from '../src/web/valhalla-api.ts';
import { maisonRoute } from '../src/web/maison-api.ts';
import type { ModCtx } from '../src/valhalla/types.ts';

const CAM = 'Cour essai', SLUG = 'cour-essai';
const NEUVES: Array<[string, Record<string, unknown>]> = [
  ['continu_regler', { camera: CAM, allume: true }],
  ['enregistrements', { camera: CAM }],
  ['reconnaissance_lire', {}],
  ['visage_enroler', { nom: 'Nour', camera: CAM, accord: true }],
  ['visage_retirer', { id: 'abc' }],
  ['plaque_poser', { plaque: 'AB-123-CD', nom: 'Voisin' }],
  ['plaque_retirer', { plaque: 'AB123CD' }],
  ['garde_regler', { jours: 3, secondes: 10, continu_jours: 2, plafond_go: 5 }],
];
const R = {} as { v: Valhalla; home: string; srv: ReturnType<typeof createServer>; base: string; complet: Record<string, string>; prises: number; clair: Buffer; srvL: ReturnType<typeof createServer>; baseL: string; ctxLu: number };
const empreinte = () => { const c = R.v.ctx('himinbjorg'); return JSON.stringify(c.settings) + [FICHIER_VISAGES, FICHIER_PLAQUES].map((f) => (existsSync(join(c.dir, f)) ? readFileSync(join(c.dir, f), 'utf8') : '-')).join('|'); };
const ecouter = async (srv: ReturnType<typeof createServer>) => { await new Promise<void>((ok) => srv.listen(0, 'localhost', () => ok())); const a = srv.address() as { address: string; port: number }; return `http://${a.address.includes(':') ? `[${a.address}]` : a.address}:${a.port}`; };

describe('Cyclope (suite du 01/12)', () => {
  before(async () => {
    R.home = mkdtempSync(join(tmpdir(), 'cyclope-suite-')); R.prises = 0;
    const fetchCoupe = (async () => { throw new Error('réseau coupé par l\'essai'); }) as typeof fetch;
    // Une « prise » d'image fabriquée : le fichier demandé à ffmpeg est écrit par l'essai (aucune caméra).
    const run = async (cmd: string, args: string[]) => { if (cmd === 'ffmpeg') { R.prises++; writeFileSync(args[args.length - 1], 'IMAGE-FABRIQUEE'); return { code: 0, out: '', err: '' }; } if (cmd === 'sh' && /^command -v ffmpeg$/.test(args[1] ?? '')) return { code: 0, out: '', err: '' }; return { code: 1, out: '', err: '' }; };
    R.v = new Valhalla(R.home, allModules({ paths: { home: R.home, workspace: R.home }, cfg: DEFAULT_CONFIG } as never), { run, fetch: fetchCoupe, notify: async () => {}, autonomy: () => 'equilibre' });
    setValhalla(R.v); resetGladsheim();
    const c = R.v.ctx('himinbjorg');
    c.saveSettings({ cams: [{ name: CAM, url: 'rtsp://192.0.2.20/flux', motion: true, record: true, sensitivity: 2 }] });
    // Un morceau du continu (chiffré), un clip de mouvement et un événement qui le porte.
    R.clair = Buffer.concat([Buffer.from('VIDEO-FABRIQUEE-'), randomBytes(200_000)]);
    mkdirSync(join(c.dir, RACINE, SLUG), { recursive: true });
    const debut = Date.now() - 120_000, w = new EcrivainChiffre(join(c.dir, RACINE, SLUG, `${debut}-60000.cys`), cleVideos(c.home, c.dir)); w.ecrire(R.clair); w.fermer();
    mkdirSync(join(c.dir, 'clips', SLUG), { recursive: true }); writeFileSync(join(c.dir, 'clips', SLUG, '2026-12-01T10-00-00-000Z.mp4'), 'CLIP-FABRIQUE');
    const e = ajouterEvenement({ home: c.home, dir: c.dir }, { cam: CAM, at: new Date().toISOString(), part: 9, zones: [], surveille: true });
    poserClip({ home: c.home, dir: c.dir }, e.id, '2026-12-01T10-00-00-000Z.mp4');
    R.complet = { 'x-odin-maison': ((await R.v.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key };
    R.srv = createServer((req, res) => { void maisonRoute(req, res, new URL(req.url!, 'http://x'), { authed: false, name: '', mascot: '<svg></svg>', fail: () => {}, ask: async () => '' }).then((f) => { if (!f) { res.writeHead(404); res.end(); } }); });
    R.base = await ecouter(R.srv);
    // La route de lecture, branchée comme la ligne proposée pour src/web/server.ts (le public est dit par l'en-tête de l'essai).
    R.ctxLu = 0;
    R.srvL = createServer((req, res) => {
      const qui = JSON.parse(String(req.headers['x-essai-qui'] ?? '{}')) as { session: boolean; membre: boolean; cle: boolean; direct?: string };
      void lectureCyclope(req, res, new URL(req.url!, 'http://x'), { proprietaire: proprietaireEnPersonne(qui), ctx: () => { R.ctxLu++; return R.v.ctx('himinbjorg'); } }).then((f) => { if (!f) { res.writeHead(404); res.end(); } });
    });
    R.baseL = await ecouter(R.srvL);
  });
  after(() => { R.srv?.close(); R.srvL?.close(); brancherModeleVision(); setValhalla(undefined); R.v?.stop(); if (R.home) rmSync(R.home, { recursive: true, force: true }); });

  test('droits : chaque action neuve est refusée à tout autre que le propriétaire en personne, sans rien lire ni écrire', async () => {
    const membre = { login: 'nour', name: 'Nour', groups: ['famille'] };
    for (const [id, input] of NEUVES) {
      const autres: Array<[string, () => Promise<{ ok?: boolean; data?: unknown }>]> = [
        ['membre (qui)', () => R.v.act('himinbjorg', id, input, { qui: 'member' })],
        ['membre (connecté)', () => auNomDe(membre, () => R.v.act('himinbjorg', id, input))],
        ['automatisation', () => R.v.act('himinbjorg', id, input, { auto: true })],
        ['tablette « complet »', () => R.v.act('himinbjorg', id, input, { by: 'tablette « Tablette complète »' as never })],
        ['conversation marquée', () => R.v.act('himinbjorg', id, input, { marque: true })],
        ['clé d\'API', async () => await valhallaPost('/api/valhalla/act', { module: 'himinbjorg', action: id, input }, { sessionProprio: false }) as { ok?: boolean }],
      ];
      for (const [qui, f] of autres) {
        const avant = empreinte(), prises = R.prises, r = await f();
        assert.equal(r.ok, false, `${id} · ${qui} : refusé`);
        assert.equal(r.data, undefined, `${id} · ${qui} : rien de lu`);
        assert.equal(empreinte(), avant, `${id} · ${qui} : rien d'écrit`);
        assert.equal(R.prises, prises, `${id} · ${qui} : aucune image prise`);
      }
    }
    for (const id of ['continu_regler', 'enregistrements', 'reconnaissance_lire', 'plaque_poser', 'plaque_retirer', 'garde_regler']) {
      assert.notEqual((await R.v.act('himinbjorg', id, Object.fromEntries(NEUVES)[id])).ok, false, `${id} : le propriétaire`);
    }
  });

  test('garde : 7 jours par défaut pour le continu, réglable, et les anciens réglages gardés quand ils ne sont pas donnés', async () => {
    const c = R.v.ctx('himinbjorg'); delete c.settings.continuJours; delete c.settings.continuGo;
    const d = (await R.v.act('himinbjorg', 'reglages_lire')).data as { continuJours: number; plafondGo: number };
    assert.equal(d.continuJours, 7, 'sa réponse du 01/12 : 7 jours');
    assert.equal(d.plafondGo, 20);
    await R.v.act('himinbjorg', 'garde_regler', { jours: 3, secondes: 10, continu_jours: 2, plafond_go: 5 });
    await R.v.act('himinbjorg', 'garde_regler', { jours: 4, secondes: 10 });
    const e = (await R.v.act('himinbjorg', 'reglages_lire')).data as { continuJours: number; plafondGo: number; jours: number };
    assert.deepEqual([e.jours, e.continuJours, e.plafondGo], [4, 2, 5]);
    // Relecture : une valeur hors des bornes est REFUSÉE (« -3 » ramené à 1 Go aurait effacé presque tout le continu), rien n'est enregistré.
    for (const [cj, go] of [[999, 5], [2, -3], [2, 0], [0, 5], [2, 'beaucoup'], [2, 10_001]] as Array<[unknown, unknown]>) {
      const x = await R.v.act('himinbjorg', 'garde_regler', { jours: 7, secondes: 20, continu_jours: cj, plafond_go: go });
      assert.equal(x.ok, false, `refusé : ${cj} jour(s), ${go} Go`);
      const f = (await R.v.act('himinbjorg', 'reglages_lire')).data as { continuJours: number; plafondGo: number; jours: number };
      assert.deepEqual([f.jours, f.continuJours, f.plafondGo], [4, 2, 5], 'rien n\'a changé');
    }
    // Baisser la garde du continu : la réponse dit ce qui sera effacé.
    assert.match((await R.v.act('himinbjorg', 'garde_regler', { jours: 4, secondes: 10, continu_jours: 1, plafond_go: 5 })).text ?? '', /plus de 1 jour\(s\) sera effacé/);
    await R.v.act('himinbjorg', 'garde_regler', { jours: 4, secondes: 10, continu_jours: 2, plafond_go: 5 });
  });

  test('l\'écran de la maison : une tablette « complet » ne reçoit rien du continu, des lectures ni de la reconnaissance', async () => {
    // Relecture : la vue et l'écran de la tablette, AVANT et APRÈS avoir allumé le continu et posé une plaque, sont identiques.
    const vue = async () => JSON.stringify(await himinbjorg.view(R.v.ctx('himinbjorg'), new URLSearchParams()));
    // (l'écran entier porte aussi l'heure et d'autres applis : on compare ce qui vient de Cyclope)
    const tablette = async () => JSON.stringify(((await (await fetch(R.base + '/api/maison/etat', { headers: R.complet })).json()) as { fenetre: Array<{ widgets: Array<{ app?: string }> }> }).fenetre.flatMap((p) => p.widgets).filter((w) => JSON.stringify(w).includes('Cyclope')).map((w) => ({ ...w, id: '' })));
    const [vAvant, tAvant] = [await vue(), await tablette()];
    await R.v.act('himinbjorg', 'continu_regler', { camera: CAM, allume: true });
    await R.v.act('himinbjorg', 'plaque_poser', { plaque: 'AB-123-CD', nom: 'Voisin' });
    assert.equal(await vue(), vAvant, 'la vue n\'a pas changé');
    assert.equal(await tablette(), tAvant, 'la tablette « complet » ne reçoit rien de plus');
    const v = JSON.stringify(await himinbjorg.view(R.v.ctx('himinbjorg'), new URLSearchParams()));
    for (const x of ['continu', '.cys', 'ref', 'Voisin', 'AB123CD', 'plaque', 'visage']) assert.ok(!v.toLowerCase().includes(x.toLowerCase()), `la vue ne porte pas « ${x} »`);
    const etat = await (await fetch(R.base + '/api/maison/etat', { headers: R.complet })).json() as { fenetre: Array<{ widgets: Array<{ kind: string; app?: string; kpis?: Array<{ label: string }> }> }> };
    const k = etat.fenetre.flatMap((p) => p.widgets).find((w) => w.kind === 'chiffres' && w.app === 'Cyclope')?.kpis ?? [];
    assert.deepEqual(k.map((x) => x.label), ['Caméras', 'Mouvements 24 h', 'Clips gardés'], 'mêmes chiffres qu\'avant ce lot');
    assert.ok(!JSON.stringify(etat).includes('Voisin') && !JSON.stringify(etat).includes('.cys'));
  });

  test('enregistrements : la frise du jour, les trous, et une référence de lecture par morceau fini', async () => {
    const d = (await R.v.act('himinbjorg', 'enregistrements', { camera: CAM })).data as { plages: Array<[number, number]>; trous: Array<[number, number]>; morceaux: Array<{ ref?: string; enCours?: boolean }>; continu: boolean };
    assert.equal(d.continu, true);
    assert.equal(d.morceaux.length, 1); assert.ok(d.morceaux[0].ref);
    assert.equal(d.plages.length, 1); assert.ok(d.trous.length >= 1, 'avant et après le morceau : des trous');
    await assert.rejects(async () => { const r = await R.v.act('himinbjorg', 'enregistrements', { camera: 'Inconnue' }); if (r.ok === false) throw new Error(r.text); }, /inconnue/);
  });

  test('lire un clip : le propriétaire en personne seulement ; plages d\'octets ; aucun autre public ne fait rien lire', async () => {
    const d = (await R.v.act('himinbjorg', 'enregistrements', { camera: CAM })).data as { morceaux: Array<{ ref: string }> };
    const ev = (await R.v.act('himinbjorg', 'evenements', {})).data as { evenements: Array<{ ref?: string }> };
    const seg = d.morceaux[0].ref, clip = ev.evenements.find((e) => e.ref)!.ref!;
    const lui = { 'x-essai-qui': JSON.stringify({ session: true, membre: false, cle: false }) };
    const r = await fetch(`${R.baseL}/api/cyclope/lecture?ref=${encodeURIComponent(seg)}`, { headers: lui });
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'video/mp4'); assert.equal(r.headers.get('accept-ranges'), 'bytes');
    assert.match(r.headers.get('cache-control') ?? '', /no-store/);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(R.clair), 'déchiffré, en entier');
    const p = await fetch(`${R.baseL}/api/cyclope/lecture?ref=${encodeURIComponent(seg)}`, { headers: { ...lui, range: 'bytes=70000-140009' } });
    assert.equal(p.status, 206); assert.equal(p.headers.get('content-range'), `bytes 70000-140009/${R.clair.length}`);
    assert.ok(Buffer.from(await p.arrayBuffer()).equals(R.clair.subarray(70000, 140010)), 'la plage demandée, à cheval sur deux blocs');
    assert.equal((await fetch(`${R.baseL}/api/cyclope/lecture?ref=${encodeURIComponent(seg)}`, { headers: { ...lui, range: 'bytes=999999999-' } })).status, 416);
    const c = await fetch(`${R.baseL}/api/cyclope/lecture?ref=${encodeURIComponent(clip)}`, { headers: lui });
    assert.equal(c.status, 200); assert.equal(await c.text(), 'CLIP-FABRIQUE', 'le clip de mouvement');
    for (const faux of ['', 'abc', `${SLUG}/2026-12-01T10-00-00-000Z.mp4`, `${seg}x`, '../../cle-videos.odc']) {
      assert.equal((await fetch(`${R.baseL}/api/cyclope/lecture?ref=${encodeURIComponent(faux)}`, { headers: lui })).status, 404, `référence fausse : ${faux}`);
    }
    // Les autres publics : refusés AVANT toute lecture (le contexte de Cyclope n'est même pas demandé).
    const publics: Array<[string, Record<string, unknown>]> = [
      ['membre', { session: true, membre: true, cle: false }],
      ['tablette « maison » (aucune session hors de l\'écran de la maison)', { session: false, membre: false, cle: false }],
      ['tablette « complet »', { session: false, membre: false, cle: false }],
      ['clé d\'accès', { session: false, membre: false, cle: true }],
      ['session ET clé d\'accès dans la demande', { session: true, membre: false, cle: true }],
      ['automatisation (jamais par cette route)', { session: false, membre: false, cle: false }],
      ['sans session', { session: false, membre: false, cle: false }],
      ['port direct d\'une autre appli', { session: true, membre: false, cle: false, direct: 'ymir' }],
    ];
    for (const [qui, q] of publics) {
      const avant = R.ctxLu;
      const x = await fetch(`${R.baseL}/api/cyclope/lecture?ref=${encodeURIComponent(seg)}`, { headers: { 'x-essai-qui': JSON.stringify(q), range: 'bytes=0-10' } });
      assert.equal(x.status, 403, `${qui} : refusé`);
      assert.ok(!(await x.text()).includes('VIDEO'), `${qui} : rien de la vidéo`);
      assert.equal(R.ctxLu, avant, `${qui} : rien lu`);
    }
    assert.equal(proprietaireEnPersonne({ session: true, membre: false, cle: false, direct: 'himinbjorg' }), true, 'le port direct de Cyclope lui-même');
    assert.equal((await fetch(`${R.baseL}/api/cyclope/lecture?ref=x`, { method: 'POST', headers: lui })).status, 405);
  });

  test('plages d\'octets : lues sans surprise', () => {
    assert.deepEqual(plage('bytes=0-99', 1000), [0, 99]);
    assert.deepEqual(plage('bytes=900-', 1000), [900, 999]);
    assert.deepEqual(plage('bytes=-100', 1000), [900, 999]);
    assert.deepEqual(plage('bytes=0-5000', 1000), [0, 999]);
    assert.equal(plage(undefined, 1000), undefined);
    for (const x of ['bytes=5-1', 'bytes=1000-', 'bytes=-', 'bytes=0-1,5-9', 'octets=0-1', 'bytes=-0']) assert.equal(plage(x, 1000), null, x);
  });

  test('reconnaissance sans modèle : « pas encore » partout, aucune image prise, rien rangé ; les événements restent « mouvement »', async () => {
    brancherModeleVision();
    const c = R.v.ctx('himinbjorg'), prises = R.prises;
    const r = await R.v.act('himinbjorg', 'visage_enroler', { nom: 'Nour', camera: CAM, accord: true });
    assert.equal(r.ok, false); assert.match(r.text ?? '', /pas encore/);
    assert.equal(R.prises, prises, 'aucune image prise'); assert.equal(existsSync(join(c.dir, FICHIER_VISAGES)), false, 'rien rangé');
    const l = (await R.v.act('himinbjorg', 'reconnaissance_lire')).data as { modele: boolean; visages: unknown[]; visagesAllumes: boolean; plaquesVues: unknown[]; pasEncore: typeof PAS_ENCORE };
    assert.deepEqual([l.modele, l.visages.length, l.visagesAllumes, l.plaquesVues.length], [false, 0, false, 0]);
    assert.equal(l.pasEncore.plaques, PAS_ENCORE.plaques);
    const ev = (await R.v.act('himinbjorg', 'evenements', {})).data as { evenements: Array<{ sorte?: string }>; sortes: { modele: boolean; pasEncore: string } };
    assert.equal(ev.sortes.modele, false); assert.equal(ev.sortes.pasEncore, PAS_ENCORE.sortes);
    assert.ok(ev.evenements.length > 0 && ev.evenements.every((e) => !e.sorte), 'aucune étiquette inventée');
    assert.equal(((await R.v.act('himinbjorg', 'evenements', { sorte: 'personne' })).data as { evenements: unknown[] }).evenements.length, 0, 'tri « personne » : rien');
    assert.ok(((await R.v.act('himinbjorg', 'evenements', { sorte: 'mouvement' })).data as { evenements: unknown[] }).evenements.length > 0, 'tri « mouvement » : tout');
  });

  test('plaques connues : nommées par lui, rangées chiffrées, retirées', async () => {
    const c = R.v.ctx('himinbjorg');
    await R.v.act('himinbjorg', 'plaque_poser', { plaque: 'ab 123 cd', nom: 'Voisin' });
    assert.equal((await R.v.act('himinbjorg', 'plaque_poser', { plaque: '!', nom: 'x' })).ok, false, 'plaque mal écrite');
    assert.equal((await R.v.act('himinbjorg', 'plaque_poser', { plaque: 'XY12', nom: ' ' })).ok, false, 'sans nom');
    const f = readFileSync(join(c.dir, FICHIER_PLAQUES), 'utf8');
    assert.ok(f.startsWith('odc1:') && !f.includes('Voisin') && !f.includes('AB123CD'), 'chiffrée');
    assert.deepEqual(((await R.v.act('himinbjorg', 'reconnaissance_lire')).data as { plaques: unknown[] }).plaques, [{ plaque: 'AB123CD', nom: 'Voisin' }]);
    assert.match((await R.v.act('himinbjorg', 'plaque_retirer', { plaque: 'AB-123-CD' })).text ?? '', /retirée/);
    assert.deepEqual(((await R.v.act('himinbjorg', 'reconnaissance_lire')).data as { plaques: unknown[] }).plaques, []);
  });

  test('point de branchement (un FAUX modèle) : enrôler demande l\'accord, range un gabarit chiffré ; retirer l\'efface', async () => {
    const c = R.v.ctx('himinbjorg');
    brancherModeleVision({ nom: 'faux', sortes: async () => [], gabaritVisage: async (j) => (j.toString() === 'IMAGE-FABRIQUEE' ? [0.25, 0.5, 0.75] : undefined), comparer: () => 1, lirePlaques: async () => [] });
    try {
      assert.equal((await R.v.act('himinbjorg', 'visage_enroler', { nom: 'Nour', camera: CAM, accord: false })).ok, false, 'sans son accord : refusé');
      assert.equal(existsSync(join(c.dir, FICHIER_VISAGES)), false);
      // Relecture : un aperçu vient d'être pris (gardé en mémoire 4 s et plus) ; l'enrôlement prend quand même une image NEUVE.
      await preview(R.v.ctx('himinbjorg'), CAM); const prises = R.prises;
      const r = await R.v.act('himinbjorg', 'visage_enroler', { nom: 'Nour', camera: CAM, accord: true });
      assert.notEqual(r.ok, false, r.text);
      assert.equal(R.prises, prises + 1, 'une image prise pour l\'enrôlement, pas l\'aperçu gardé');
      assert.deepEqual(readdirSync(join(c.dir, 'apercus')).filter((f) => f.startsWith('enrolement-')), [], 'le fichier de la prise est effacé');
      const f = readFileSync(join(c.dir, FICHIER_VISAGES), 'utf8');
      assert.ok(f.startsWith('odc1:') && !f.includes('Nour') && !f.includes('0.25'), 'gabarit rangé chiffré');
      const l = (await R.v.act('himinbjorg', 'reconnaissance_lire')).data as { visages: Array<{ id: string; nom: string; gabarit?: unknown }>; visagesAllumes: boolean };
      assert.equal(l.visages.length, 1); assert.equal(l.visages[0].gabarit, undefined, 'le gabarit ne part jamais vers la page');
      assert.equal(l.visagesAllumes, true, 'allumée seulement avec un modèle ET une personne enrôlée');
      await R.v.act('himinbjorg', 'visage_retirer', { id: l.visages[0].id });
      const m = (await R.v.act('himinbjorg', 'reconnaissance_lire')).data as { visages: unknown[]; visagesAllumes: boolean };
      assert.deepEqual([m.visages.length, m.visagesAllumes], [0, false], 'retirée : gabarit effacé, reconnaissance éteinte');
    } finally { brancherModeleVision(); }
  });

  test('arrêt : éteindre le continu ou retirer la caméra arrête l\'enregistreur tout de suite ; éteindre la détection, NON (sa réponse du 01/12 : « Oui, même détection éteinte »)', async () => {
    const { poserLanceur, etatContinu, arreterContinu } = await import('../src/valhalla/himinbjorg/continu.ts');
    const { EventEmitter } = await import('node:events'); const { PassThrough } = await import('node:stream');
    const tues: string[] = [];
    poserLanceur(() => { const p = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => { tues.push('x'); setImmediate(() => p.emit('close', null)); return true; } }); return p as never; });
    const c = R.v.ctx('himinbjorg') as ModCtx;
    // L'enregistreur arrêté a fini (son « close ») : un nouveau peut être lancé pour la même caméra (jamais deux à la fois).
    const fini = () => new Promise((ok) => setImmediate(ok));
    try {
      c.saveSettings({ cams: [{ name: CAM, url: 'rtsp://192.0.2.20/flux', motion: true, record: true, sensitivity: 2, continu: true }] });
      await himinbjorg.watch!.run(c);
      assert.equal(etatContinu(c.dir).filter((e) => e.tourne).length, 1, 'lancé par la veille');
      // Deux interrupteurs séparés : la détection éteinte n'arrête PLUS le continu (avant le 01/12 : elle l'arrêtait).
      await R.v.act('himinbjorg', 'camera_regler', { camera: CAM, mouvement: false });
      assert.equal(tues.length, 0, 'détection éteinte : le continu continue');
      await himinbjorg.watch!.run(c);
      assert.equal(etatContinu(c.dir).filter((e) => e.tourne).length, 1, 'toujours un seul enregistreur, qui tourne');
      await R.v.act('himinbjorg', 'continu_regler', { camera: CAM, allume: false });
      assert.equal(tues.length, 1, 'continu éteint : arrêté');
      // Continu allumé avec la détection ÉTEINTE : il démarre quand même.
      await R.v.act('himinbjorg', 'continu_regler', { camera: CAM, allume: true }); await fini(); await himinbjorg.watch!.run(c);
      assert.equal(etatContinu(c.dir).filter((e) => e.tourne).length, 1, 'continu allumé, détection éteinte : il enregistre');
      await R.v.act('himinbjorg', 'retirer', { camera: CAM });
      assert.equal(tues.length, 2, 'caméra retirée : arrêtée');
      await fini(); await himinbjorg.watch!.run(c);
      assert.equal(etatContinu(c.dir).filter((e) => e.tourne).length, 0, 'caméra retirée : rien ne redémarre');
      c.saveSettings({ cams: [{ name: CAM, url: 'rtsp://192.0.2.20/flux', motion: false, record: true, sensitivity: 2, continu: true }] }); await fini(); await himinbjorg.watch!.run(c);
      himinbjorg.stop!();
      assert.equal(tues.length, 3, 'Odin s\'arrête : arrêté (détection éteinte ou non)');
    } finally { arreterContinu(); poserLanceur(); }
  });
});
