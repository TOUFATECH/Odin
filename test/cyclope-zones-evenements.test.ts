// Cyclope : les zones dessinées, la ligne du temps des événements (chiffrée), les réglages lus et réglés par la page,
// et les droits (propriétaire seul). Tout est essayé sur une caméra SIMULÉE : de fausses images fabriquées ici, jamais
// une vraie caméra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { himinbjorg } from '../src/valhalla/modules/himinbjorg.ts';
import { analyser, lireZone, retenu, pixels, LARGEUR, HAUTEUR } from '../src/valhalla/himinbjorg/zones.ts';
import { ajouterEvenement, filtrer, lireEvenements, marquerVus, menageEvenements, parHeure, FICHIER } from '../src/valhalla/himinbjorg/evenements.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { auNomDe } from '../src/valhalla/sso/acces.ts';
import type { AlertIn, ModCtx, Section } from '../src/valhalla/types.ts';
import { makeOdin } from './helpers.ts';

const W = LARGEUR, H = HAUTEUR;
/** Une image de détection unie, puis la même avec un rectangle plus clair (x0..x1, y0..y1 en pixels). */
const unie = (v = 20) => Buffer.alloc(W * H, v);
function avecTache(x0: number, x1: number, y0: number, y1: number, v = 200): Buffer {
  const b = unie(); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) b[y * W + x] = v; return b;
}
const GAUCHE: Array<[number, number]> = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]];
const DROITE_HAUT: Array<[number, number]> = [[0.5, 0], [1, 0], [1, 0.5], [0.5, 0.5]];

test('zones : une zone se vérifie (nom, 3 points au moins, dans l\'image, une surface)', () => {
  const z = lireZone(' Allée ', 'zone', JSON.stringify([[-1, 0], [0.5, 0], [0.5, 2], [0, 1]]));
  assert.equal(z.nom, 'Allée'); assert.deepEqual(z.points[0], [0, 0], 'un point hors de l\'image est ramené au bord'); assert.deepEqual(z.points[2], [0.5, 1]);
  assert.throws(() => lireZone('', 'zone', GAUCHE), /nom/);
  assert.throws(() => lireZone('a', 'zone', [[0, 0], [1, 1]]), /au moins 3 points/);
  assert.throws(() => lireZone('a', 'zone', [[0, 0], [0.5, 0.5], [1, 1]]), /surface/);
  assert.throws(() => lireZone('a', 'zone', 'pas du json'), /illisibles/);
  assert.equal(lireZone('m', 'autre', GAUCHE).genre, 'zone');
  // La moitié gauche couvre la moitié des pixels de l'image de détection.
  assert.equal(pixels(GAUCHE).reduce((a, b) => a + b, 0), (W * H) / 2);
});

test('zones : un masque ne compte jamais ; avec une zone, seul un mouvement dedans est retenu', () => {
  const a = unie(), droite = avecTache(40, 64, 0, 18), gauche = avecTache(0, 20, 10, 30);
  // Sans zone : toute l'image compte, comme avant.
  assert.equal(retenu(analyser(a, droite, []), 0.04).oui, true);
  // Le même mouvement sous un masque : rien.
  const masque = lireZone('Rue', 'masque', DROITE_HAUT);
  const sous = analyser(a, droite, [masque]);
  assert.ok(sous.part < 0.01, `part hors masque : ${sous.part}`);
  assert.equal(retenu(sous, 0.04).oui, false);
  // Une zone à gauche : un mouvement à droite n'est pas retenu, un mouvement à gauche l'est, avec le nom de la zone.
  const allee = lireZone('Allée', 'zone', GAUCHE);
  assert.equal(retenu(analyser(a, droite, [allee, masque]), 0.04).oui, false);
  const r = retenu(analyser(a, gauche, [allee, masque]), 0.04);
  assert.equal(r.oui, true); assert.deepEqual(r.zones, ['Allée']);
  // Une zone éteinte ne compte plus : on revient à toute l'image.
  assert.deepEqual(retenu(analyser(a, droite, [{ ...allee, actif: false }]), 0.04), { oui: true, zones: [], part: analyser(a, droite, []).part });
});

test('événements : rangés chiffrés, filtrés, marqués vus, effacés après la garde', () => {
  const o = makeOdin([]);
  const dir = join(o.paths.home, 'valhalla', 'himinbjorg'); mkdirSync(dir, { recursive: true });
  const l = { home: o.paths.home, dir };
  const t0 = new Date(2026, 10, 30, 22, 15).toISOString(), t1 = new Date(2026, 11, 1, 7, 5).toISOString();
  const a = ajouterEvenement(l, { cam: 'Portail essai', at: t0, part: 12, zones: ['Allée'], surveille: true });
  ajouterEvenement(l, { cam: 'Jardin essai', at: t1, part: 5, zones: [], surveille: false });
  const brut = readFileSync(join(dir, FICHIER), 'utf8');
  assert.ok(brut.startsWith('odc1:'), 'chiffré avec la clé de la machine');
  assert.ok(!brut.includes('Portail') && !brut.includes('Allée'), 'aucun nom en clair sur le disque');
  const tout = lireEvenements(l);
  assert.deepEqual(tout.map((e) => e.cam), ['Jardin essai', 'Portail essai'], 'du plus récent au plus ancien');
  assert.equal(filtrer(tout, { zone: 'Allée' }).length, 1);
  assert.equal(filtrer(tout, { camera: 'jardin essai' }).length, 1, 'la caméra sans tenir compte des majuscules');
  assert.equal(filtrer(tout, { jour: '2026-12-01' })[0].cam, 'Jardin essai');
  assert.equal(parHeure(tout)[22], 1); assert.equal(parHeure(tout)[7], 1);
  assert.equal(marquerVus(l, [a.id]), 1);
  assert.equal(filtrer(lireEvenements(l), { nonVus: true }).length, 1);
  assert.equal(marquerVus(l, [], true), 1, 'sans identifiant : tous ceux du filtre');
  assert.equal(marquerVus(l, [], true), 0, 'rien à changer deux fois');
  // Garde de 1 jour, vue le 1/12 à 23 h : l'événement du 30/11 à 22 h 15 part, celui du matin reste.
  assert.equal(menageEvenements(l, new Date(2026, 11, 1, 23, 0).getTime(), 86_400_000), 1);
  assert.deepEqual(lireEvenements(l).map((e) => e.cam), ['Jardin essai']);
});

/** Un faux contexte de Cyclope : `sh` rend les images de détection données une à une ; `ffmpeg` écrit une fausse photo. */
function fauxCtx(home: string, dir: string, cam: Record<string, unknown>, images: Buffer[]) {
  const alertes: AlertIn[] = [], emis: Array<[string, unknown]> = [];
  const settings: Record<string, unknown> = { cams: [cam] };
  const ctx = {
    home, dir, settings, now: () => new Date(),
    saveSettings: (p: Record<string, unknown>) => Object.assign(settings, p),
    has: async () => true,
    run: async (cmd: string, args: string[]) => {
      if (cmd === 'sh') { const b = images.shift(); return b ? { code: 0, out: b.toString('base64'), err: '' } : { code: 1, out: '', err: 'fin' }; }
      const { writeFileSync } = await import('node:fs'); writeFileSync(args[args.length - 1], Buffer.from('jpeg-essai')); return { code: 0, out: '', err: '' };
    },
    alert: (a: AlertIn) => alertes.push(a), emit: (t: string, d: unknown) => emis.push([t, d]),
  } as unknown as ModCtx;
  return { ctx, alertes, emis, settings };
}

test('veille : un mouvement sous un masque ne donne rien ; dans la zone, un événement avec sa zone et une alerte', async () => {
  const o = makeOdin([]);
  const dir = join(o.paths.home, 'valhalla', 'himinbjorg'); mkdirSync(dir, { recursive: true });
  const cam = { name: 'Allée simulée', url: 'rtsp://192.0.2.10/flux', motion: true, record: false, sensitivity: 2, zones: [lireZone('Allée', 'zone', GAUCHE), lireZone('Rue', 'masque', DROITE_HAUT)] };
  const { ctx, alertes } = fauxCtx(o.paths.home, dir, cam, [unie(), avecTache(40, 64, 0, 18), avecTache(0, 20, 10, 30)]);
  await himinbjorg.watch!.run(ctx); // première image : rien à comparer
  await himinbjorg.watch!.run(ctx); // mouvement sous le masque
  assert.equal(lireEvenements({ home: o.paths.home, dir }).length, 0);
  assert.equal(alertes.length, 0);
  await himinbjorg.watch!.run(ctx); // mouvement dans l'allée
  const e = lireEvenements({ home: o.paths.home, dir });
  assert.equal(e.length, 1); assert.deepEqual(e[0].zones, ['Allée']); assert.equal(e[0].surveille, true); assert.equal(e[0].vu, false);
  assert.equal(alertes.length, 1); assert.match(alertes[0].title, /Allée simulée \(Allée\)/);
});

test('actions : zones posées, remplacées, éteintes, retirées ; réajouter une caméra garde ses zones ; réglages lus', async () => {
  const o = makeOdin([]);
  const dir = join(o.paths.home, 'valhalla', 'himinbjorg'); mkdirSync(dir, { recursive: true });
  const { ctx, settings } = fauxCtx(o.paths.home, dir, { name: 'Cour essai', url: 'rtsp://192.0.2.11/flux', motion: true, record: true, sensitivity: 2 }, []);
  const run = (id: string, i: Record<string, unknown> = {}) => himinbjorg.actions.find((a) => a.id === id)!.run(ctx, i);
  await run('zone_poser', { camera: 'cour essai', nom: 'Entrée', points: JSON.stringify(GAUCHE) });
  await run('zone_poser', { camera: 'Cour essai', nom: 'Entrée', points: GAUCHE, actif: false });
  let z = (await run('zones', { camera: 'Cour essai' })).data as { zones: Array<{ nom: string; actif: boolean }> };
  assert.equal(z.zones.length, 1, 'même nom : remplacée'); assert.equal(z.zones[0].actif, false);
  await run('ajouter', { nom: 'Cour essai', adresse: 'rtsp://192.0.2.12/flux' });
  z = (await run('zones', { camera: 'Cour essai' })).data as typeof z;
  assert.equal(z.zones.length, 1, 'la caméra réajoutée garde sa zone');
  await assert.rejects(async () => run('ajouter', { nom: 'X', adresse: 'rtsp://192.0.2.13/f', heures: 'la nuit' }), /22-6/);
  await run('camera_regler', { camera: 'Cour essai', mouvement: false, heures: '22-6', sensibilite: 9, enregistrer: false });
  await run('garde_regler', { jours: 999, secondes: 2 });
  const r = (await run('reglages_lire')).data as { cameras: Array<Record<string, unknown>>; jours: number; secondes: number; objets: string };
  assert.deepEqual([r.cameras[0].mouvement, r.cameras[0].heures, r.cameras[0].sensibilite, r.cameras[0].enregistrer], [false, '22-6', 5, false]);
  assert.equal(r.jours, 365); assert.equal(r.secondes, 5);
  assert.match(String(r.cameras[0].flux), /192\.0\.2\.12/);
  assert.match(r.objets, /pas encore/, 'la reconnaissance d\'objets n\'est pas inventée');
  await run('zone_retirer', { camera: 'Cour essai', nom: 'Entrée' });
  assert.equal(((settings.cams as Array<{ zones?: unknown[] }>)[0].zones ?? []).length, 0);
  await assert.rejects(async () => run('zone_retirer', { camera: 'Cour essai', nom: 'Entrée' }), /zone inconnue/);
});

test('droits : zones, événements et réglages nouveaux sont au propriétaire seul ; un membre ne voit pas la ligne du temps', async () => {
  const nouvelles = ['zones', 'zone_poser', 'zone_retirer', 'evenements', 'marquer_vu', 'reglages_lire', 'camera_regler', 'garde_regler'];
  for (const id of nouvelles) assert.equal(himinbjorg.actions.find((a) => a.id === id)?.proprietaireSeul, true, id);
  const o = makeOdin([]);
  const va = new Valhalla(o.paths.home, [himinbjorg]);
  for (const id of ['evenements', 'reglages_lire', 'zone_poser']) {
    const r = await va.act('himinbjorg', id, { camera: 'x', nom: 'y', points: '[]' }, { qui: 'member' });
    assert.equal(r.ok, false, id); assert.match(r.text, /seul le propriétaire/);
  }
  const membre = { login: 'nour', name: 'Nour', groups: ['famille'] };
  const vue = await auNomDe(membre, () => himinbjorg.view(va.ctx('himinbjorg'), new URLSearchParams()));
  const titres = (vue.sections as Section[]).map((s) => s.title);
  assert.ok(!titres.includes('Événements'), 'pas de ligne du temps pour un membre');
  // La vue est aussi lue hors de toute session (écran de la maison, tablette « complet ») : jamais la ligne du temps ni
  // les zones, même pour le propriétaire (il les lit dans la page, par les actions ci-dessus).
  const ctx = va.ctx('himinbjorg');
  ctx.saveSettings({ cams: [{ name: 'Cour essai', url: 'rtsp://192.0.2.11/flux', motion: true, record: false, sensitivity: 2, zones: [lireZone('Allée', 'zone', GAUCHE)] }] });
  ajouterEvenement({ home: ctx.home, dir: ctx.dir }, { cam: 'Cour essai', at: new Date().toISOString(), part: 9, zones: ['Allée'], surveille: true });
  const proprio = await himinbjorg.view(ctx, new URLSearchParams());
  assert.ok(!(proprio.sections as Section[]).some((s) => s.title === 'Événements'));
  assert.ok(!JSON.stringify(proprio).includes('Allée'), 'aucune zone dans la vue');
  assert.deepEqual(proprio.kpis?.map((k) => k.label), ['Caméras', 'Mouvements 24 h', 'Clips gardés']);
});
