// Cyclope, corrections après relecture : une horloge fausse n'efface rien ; plafond des prises d'aperçu ; l'adresse d'un
// flux avec ses identifiants ne sort jamais ; un journal relu après une lecture ratée ; le rattrapage de la base ; deux
// caméras au même nom aux majuscules près. Tout est essayé sur une caméra SIMULÉE (aucune vraie caméra, aucun ffmpeg).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { himinbjorg, oublierHorloges, preview, prisesEnCours, PRISES_MAX } from '../src/valhalla/modules/himinbjorg.ts';
import { verdict, ATTENTE } from '../src/valhalla/himinbjorg/horloge.ts';
import { ajouterEvenement, journalIllisible, lireEvenements, rattraper, FICHIER } from '../src/valhalla/himinbjorg/evenements.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import type { AlertIn, ModCtx } from '../src/valhalla/types.ts';
import { makeOdin } from './helpers.ts';

const JOUR = 86_400_000;
/** Un faux contexte : l'heure se règle, les prises échouent (caméra injoignable), rien n'est lancé pour de vrai. */
function fauxCtx(home: string, dir: string, cams: unknown[], o: { run?: ModCtx['run'] } = {}) {
  const alertes: AlertIn[] = [], settings: Record<string, unknown> = { cams, keepDays: 7 };
  const H = { t: Date.now() };
  const ctx = {
    home, dir, settings, now: () => new Date(H.t),
    saveSettings: (p: Record<string, unknown>) => Object.assign(settings, p),
    has: async () => true,
    run: o.run ?? (async () => ({ code: 1, out: '', err: 'Connection refused rtsp://nom:motdepasse@192.0.2.30/flux' })),
    alert: (a: AlertIn) => alertes.push(a), emit: () => {},
  } as unknown as ModCtx;
  return { ctx, alertes, settings, H };
}
function lieuEssai(nom: string) {
  const o = makeOdin([]);
  const dir = join(o.paths.home, 'valhalla', nom); mkdirSync(dir, { recursive: true });
  return { home: o.paths.home, dir };
}
/** Un clip et une photo d'alerte vieux de `age` ms (par rapport à `ref`). */
function vieux(dir: string, ref: number, age: number): void {
  mkdirSync(join(dir, 'clips', 'cour'), { recursive: true }); mkdirSync(join(dir, 'photos'), { recursive: true });
  const t = (ref - age) / 1000;
  for (const f of [join(dir, 'clips', 'cour', `c${age}.mp4`), join(dir, 'photos', `p${age}.jpg`)]) { writeFileSync(f, 'x'); utimesSync(f, t, t); }
}
const compte = (l: { home: string; dir: string }) => ({ evts: lireEvenements(l).length, clips: existsSync(join(l.dir, 'clips', 'cour')) ? readdirSync(join(l.dir, 'clips', 'cour')).length : 0, photos: existsSync(join(l.dir, 'photos')) ? readdirSync(join(l.dir, 'photos')).length : 0 });
const CAM = { name: 'Cour', url: 'rtsp://192.0.2.30/flux', motion: true, record: false, sensitivity: 2 };

test('horloge : les règles (recul, saut de plus de 2 jours, 24 h de calme, marche normale)', () => {
  const t0 = Date.parse('2026-12-01T10:00:00Z');
  assert.equal(verdict(undefined, t0).menage, true, 'premier passage : ménage normal');
  const e = verdict(undefined, t0).etat;
  assert.equal(verdict(e, t0 + 10_000).menage, true, 'marche normale');
  const saut = verdict(e, t0 + 4 * 365 * JOUR); assert.equal(saut.menage, false); assert.equal(saut.saut, 'avance');
  const recul = verdict(e, t0 - 3600_000); assert.equal(recul.menage, false); assert.equal(recul.saut, 'recul');
  assert.equal(verdict(saut.etat, t0 + 4 * 365 * JOUR + ATTENTE - 1000).menage, false, 'moins de 24 h de calme');
  assert.equal(verdict({ ...saut.etat, dernier: t0 + 4 * 365 * JOUR + ATTENTE - 10_000 }, t0 + 4 * 365 * JOUR + ATTENTE).menage, true, '24 h de calme : le ménage reprend');
});

test('horloge : un saut de +4 ans n\'efface rien, le retour à la bonne heure non plus', async () => {
  oublierHorloges();
  const l = lieuEssai('himinbjorg'), { ctx, alertes, H } = fauxCtx(l.home, l.dir, [CAM]);
  const now = H.t;
  ajouterEvenement(l, { cam: 'Cour', at: new Date(now - JOUR).toISOString(), part: 9, zones: [], surveille: true });
  vieux(l.dir, now, JOUR);
  await himinbjorg.watch!.run(ctx); // passage normal : rien de trop vieux
  assert.deepEqual(compte(l), { evts: 1, clips: 1, photos: 1 });
  H.t = now + 4 * 365 * JOUR; // l'horloge saute
  await himinbjorg.watch!.run(ctx);
  assert.deepEqual(compte(l), { evts: 1, clips: 1, photos: 1 }, 'rien n\'est effacé');
  assert.ok(alertes.some((a) => a.key === 'cyclope:horloge' && /Rien n'est effacé/.test(a.detail ?? '')), 'une alerte le dit');
  H.t = now + 20_000; // retour à la bonne heure (elle recule)
  await himinbjorg.watch!.run(ctx);
  assert.deepEqual(compte(l), { evts: 1, clips: 1, photos: 1 }, 'le retour n\'efface rien non plus');
});

test('horloge : un vrai long arrêt — rien tout de suite, le ménage reprend après 24 h d\'heure cohérente', async () => {
  oublierHorloges();
  const l = lieuEssai('himinbjorg'), { ctx, H } = fauxCtx(l.home, l.dir, [CAM]);
  const now = H.t;
  ajouterEvenement(l, { cam: 'Cour', at: new Date(now - JOUR).toISOString(), part: 9, zones: [], surveille: true });
  vieux(l.dir, now, JOUR);
  await himinbjorg.watch!.run(ctx);
  H.t = now + 10 * JOUR; // Odin arrêté dix jours : tout a plus de 7 jours
  await himinbjorg.watch!.run(ctx);
  assert.deepEqual(compte(l), { evts: 1, clips: 1, photos: 1 }, 'pas tout de suite');
  for (let h = 1; h <= 24; h++) { H.t = now + 10 * JOUR + h * 3600_000 - (h === 24 ? 0 : 1); await himinbjorg.watch!.run(ctx); if (h < 24) assert.equal(compte(l).evts, 1, `pas encore à ${h} h`); }
  H.t = now + 10 * JOUR + ATTENTE + 1000; await himinbjorg.watch!.run(ctx);
  assert.deepEqual(compte(l), { evts: 0, clips: 0, photos: 0 }, 'après 24 h de calme, le ménage se fait');
});

test('horloge : en marche normale le ménage se fait', async () => {
  oublierHorloges();
  const l = lieuEssai('himinbjorg'), { ctx, H } = fauxCtx(l.home, l.dir, [CAM]);
  ajouterEvenement(l, { cam: 'Cour', at: new Date(H.t - 8 * JOUR).toISOString(), part: 9, zones: [], surveille: true });
  ajouterEvenement(l, { cam: 'Cour', at: new Date(H.t - JOUR).toISOString(), part: 9, zones: [], surveille: true });
  vieux(l.dir, H.t, 8 * JOUR);
  await himinbjorg.watch!.run(ctx);
  assert.deepEqual(compte(l), { evts: 1, clips: 0, photos: 0 });
});

test('plafond : une prise à la fois par caméra, deux en tout ; au plafond, la dernière image connue (en mémoire)', async () => {
  const l = lieuEssai('himinbjorg');
  let actifs = 0, max = 0, lances = 0; const attente: Array<() => void> = [];
  const run = (async (_c: string, args: string[]) => {
    lances++; actifs++; max = Math.max(max, actifs);
    await new Promise<void>((ok) => attente.push(ok));
    writeFileSync(args[args.length - 1], Buffer.from(`img-${lances}`)); actifs--; return { code: 0, out: '', err: '' };
  }) as unknown as ModCtx['run'];
  const cams = ['P1', 'P2', 'P3', 'P4', 'P5'].map((n) => ({ ...CAM, name: `${n} plafond`, motion: false }));
  const { ctx } = fauxCtx(l.home, l.dir, cams, { run });
  const ps = cams.map((c) => preview(ctx, c.name));
  ps.push(preview(ctx, 'P1 plafond')); // la même caméra : la même prise
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(prisesEnCours().enCours, PRISES_MAX); assert.equal(prisesEnCours().attente, 3);
  while (attente.length || prisesEnCours().enCours) { attente.shift()?.(); await new Promise((r) => setTimeout(r, 10)); }
  const imgs = await Promise.all(ps);
  assert.equal(max, PRISES_MAX, 'jamais plus de deux prises en même temps');
  assert.equal(lances, 5, 'une prise par caméra, pas une par demande');
  assert.deepEqual(imgs[5], imgs[0]);
  // Le plafond atteint par deux autres caméras : P1 rend sa dernière image tout de suite, sans lancer de prise.
  await new Promise((r) => setTimeout(r, 4100));
  const occupe = [preview(ctx, 'P2 plafond'), preview(ctx, 'P3 plafond')];
  await new Promise((r) => setTimeout(r, 20));
  const avant = lances, vite = await preview(ctx, 'P1 plafond');
  assert.equal(lances, avant); assert.ok(vite.toString().startsWith('img-'));
  while (attente.length || prisesEnCours().enCours) { attente.shift()?.(); await new Promise((r) => setTimeout(r, 10)); }
  await Promise.all(occupe);
  assert.deepEqual(existsSync(join(l.dir, 'apercus')) ? readdirSync(join(l.dir, 'apercus')) : [], [], 'aucune image sur le disque');
});

test('adresse : les identifiants et les jetons d\'un flux ne sortent jamais (réglages, vue, liste, alerte, événement, journal des manips)', async () => {
  oublierHorloges();
  const o = makeOdin([]);
  const v = new Valhalla(o.paths.home, [himinbjorg], { run: async () => ({ code: 1, out: '', err: '[rtsp @ 0x1] method DESCRIBE failed: 401 Unauthorized rtsp://nom:motdepasse@192.0.2.30/flux?token=jetonsecret123' }) });
  const c = v.ctx('himinbjorg');
  c.saveSettings({ cams: [{ name: 'Cour', url: 'rtsp://nom:motdepasse@192.0.2.30/flux?token=jetonsecret123', motion: true, record: false, sensitivity: 2 }] });
  const fuite = (x: unknown) => /motdepasse|jetonsecret123/.test(JSON.stringify(x));
  assert.ok(!fuite((await v.act('himinbjorg', 'reglages_lire')).data), 'reglages_lire');
  assert.ok(!fuite((await v.act('himinbjorg', 'cameras')).text), 'liste');
  assert.ok(!fuite(await himinbjorg.view(c, new URLSearchParams())), 'vue');
  assert.match(String(((await v.act('himinbjorg', 'reglages_lire')).data as { cameras: Array<{ flux: string }> }).cameras[0].flux), /192\.0\.2\.30/);
  // La veille comme si ffmpeg était là (la prise échoue avec un message qui contient l'adresse entière).
  await himinbjorg.watch!.run(Object.assign(Object.create(c) as ModCtx, { has: async () => true }));
  assert.ok(v.alerts({ module: 'himinbjorg' }).some((a) => /injoignable/.test(a.title)), 'l\'alerte de la prise ratée est bien levée');
  assert.ok(!fuite(v.alerts({ module: 'himinbjorg' })), 'alerte de la prise ratée');
  assert.ok(!fuite((await v.act('himinbjorg', 'photo', { camera: 'Cour' })).text), 'message d\'erreur de la photo');
  assert.ok(!fuite(lireEvenements({ home: c.home, dir: c.dir })), 'événements');
  // Le journal des manips : une adresse ajoutée par Odin lui-même (pas par toi) n'y est pas recopiée.
  await v.act('himinbjorg', 'ajouter', { nom: 'Rue', adresse: 'rtsp://192.0.2.31/flux?token=jetonsecret123' }, { by: 'odin' });
  assert.ok(!fuite(v.manips({ module: 'himinbjorg' })), 'journal des manips');
  assert.ok(v.manips({ module: 'himinbjorg' }).length >= 1, 'la manip est bien notée');
  v.stop();
});

test('journal : une lecture ratée ne le condamne pas ; vraiment illisible, il est dit et jamais écrasé', () => {
  const l = lieuEssai('himinbjorg');
  ajouterEvenement(l, { cam: 'Cour', at: new Date().toISOString(), part: 5, zones: [], surveille: false });
  const bon = readFileSync(join(l.dir, FICHIER), 'utf8');
  writeFileSync(join(l.dir, FICHIER), 'odc1:abime');
  assert.equal(journalIllisible(l), true);
  assert.throws(() => ajouterEvenement(l, { cam: 'Cour', at: new Date().toISOString(), part: 5, zones: [], surveille: false }), /pas écrasé/);
  assert.equal(readFileSync(join(l.dir, FICHIER), 'utf8'), 'odc1:abime', 'rien n\'est écrasé');
  writeFileSync(join(l.dir, FICHIER), bon); // il se relit de nouveau (disque revenu, clé retrouvée)
  assert.equal(journalIllisible(l), false);
  ajouterEvenement(l, { cam: 'Cour', at: new Date().toISOString(), part: 6, zones: [], surveille: false });
  assert.equal(lireEvenements(l).length, 2);
});

test('base : les événements rangés avant qu\'elle soit prête y sont envoyés (rattrapage)', () => {
  const l = lieuEssai('himinbjorg');
  ajouterEvenement(l, { cam: 'Cour', at: new Date(Date.now() - 60_000).toISOString(), part: 5, zones: ['Allée'], surveille: true });
  ajouterEvenement(l, { cam: 'Cour', at: new Date().toISOString(), part: 7, zones: [], surveille: false });
  const ecrits: unknown[][] = [];
  assert.equal(rattraper(l, { ecrire: (...ls) => { ecrits.push(...ls); } }), 2);
  assert.equal(ecrits.length, 2);
  assert.ok(ecrits.every((x) => x[0] === 'evt_pose' && String(x[3]).startsWith('odc1:') && !String(x[3]).includes('Cour')), 'chaque ligne part chiffrée');
  assert.deepEqual(new Set(ecrits.map((x) => x[1])), new Set(lireEvenements(l).map((e) => e.id)));
});

test('noms : une seconde caméra au même nom aux majuscules près est refusée ; le nom exact est trouvé d\'abord', async () => {
  const l = lieuEssai('himinbjorg'), { ctx, settings } = fauxCtx(l.home, l.dir, [{ ...CAM, name: 'Portail' }]);
  const run = (id: string, i: Record<string, unknown>) => himinbjorg.actions.find((a) => a.id === id)!.run(ctx, i);
  await assert.rejects(async () => run('ajouter', { nom: 'portail', adresse: 'rtsp://192.0.2.32/flux' }), /aux majuscules près/);
  assert.equal((settings.cams as unknown[]).length, 1);
  await run('ajouter', { nom: 'Portail', adresse: 'rtsp://192.0.2.33/flux' }); // la même : mise à jour
  assert.equal((settings.cams as Array<{ url: string }>)[0].url, 'rtsp://192.0.2.33/flux');
  // Deux caméras d'avant (rangées avant la règle) : le nom exact est trouvé d'abord.
  settings.cams = [{ ...CAM, name: 'Portail' }, { ...CAM, name: 'portail', sensitivity: 4 }];
  await run('camera_regler', { camera: 'portail', sensibilite: 5 });
  assert.deepEqual((settings.cams as Array<{ sensitivity: number }>).map((x) => x.sensitivity), [2, 5]);
});
