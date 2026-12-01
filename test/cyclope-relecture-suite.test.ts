// Cyclope, relecture de la suite du 01/12 : chaque correction a son essai (rouge avec l'ancien code).
//   - un morceau commencé avec une horloge restée en 1970 se voit, se ménage et se répare (noms sur 13 chiffres) ;
//   - un enregistreur arrêté puis voulu de nouveau tout de suite : jamais deux ffmpeg pour la même caméra, et le morceau
//     encore ouvert de l'ancien n'est pas « réparé » sous lui ;
//   - une horloge qui recule après un échec ne bloque pas la relance ;
//   - un ffmpeg qui ne s'arrête pas est arrêté de force ;
//   - le disque plein est dit en clair, et ce que ffmpeg écrit ensuite ne le cache pas ;
//   - la réparation d'un bloc à moitié écrit ne réemploie jamais un vecteur (nouvel en-tête) ;
//   - la lecture d'un clip ferme le fichier quand le lecteur abandonne la demande.
// Aucune vraie caméra : un faux ffmpeg injecté dans le vrai chemin du code.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createServer, request } from 'node:http';
import fs, { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { BLOC, cleVideos, EcrivainChiffre, lirePlage, reparer, signerRef } from '../src/valhalla/himinbjorg/coffre-video.ts';
import { ARRET_FORCE_MS, arreterContinu, assurerContinu, etatContinu, menageContinu, morceaux, nom13, poserLanceur, raisonDe, RACINE, type ProcessusVideo } from '../src/valhalla/himinbjorg/continu.ts';
import { lectureCyclope } from '../src/valhalla/himinbjorg/lecture.ts';
import { makeOdin } from './helpers.ts';
import type { ModCtx } from '../src/valhalla/types.ts';

const lieuEssai = () => { const o = makeOdin([]); const dir = join(o.paths.home, 'valhalla', 'himinbjorg'); mkdirSync(dir, { recursive: true }); return { home: o.paths.home, dir }; };
const tout = (f: string, cle: Buffer) => Buffer.concat([...lirePlage(f, cle, 0, Number.MAX_SAFE_INTEGER)]);
const boite = (type: string, corps = randomBytes(20)) => { const h = Buffer.alloc(8); h.writeUInt32BE(8 + corps.length); h.write(type, 4, 'latin1'); return Buffer.concat([h, corps]); };
const INIT = Buffer.concat([boite('ftyp'), boite('moov', randomBytes(300))]);
const fragment = () => Buffer.concat([boite('moof', randomBytes(60)), boite('mdat', randomBytes(2000))]);

class FauxFfmpeg extends EventEmitter {
  stdin = new PassThrough(); stdout = new PassThrough(); stderr = new PassThrough(); signaux: string[] = [];
  /** sourd : ne s'arrête que sur SIGKILL */
  sourd = false; ferme = false;
  kill(sig = 'SIGTERM') { this.signaux.push(sig); if (!this.sourd || sig === 'SIGKILL') this.fermer(); return true; }
  fermer(code: number | null = null) { if (this.ferme) return; this.ferme = true; setImmediate(() => this.emit('close', code)); }
}
const attendre = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('attente trop longue'); await new Promise((ok) => setTimeout(ok, 20)); } };
const fauxLanceur = (lances: FauxFfmpeg[], sourd = false) => poserLanceur(() => { const p = new FauxFfmpeg(); p.sourd = sourd; lances.push(p); return p as unknown as ProcessusVideo; });

test('horloge restée en 1970 : le morceau porte un nom sur 13 chiffres, se voit, se ménage et se répare', async () => {
  const l = lieuEssai(), lances: FauxFfmpeg[] = [];
  fauxLanceur(lances);
  const L = { ...l, now: () => 5_000, masquer: (t: string) => t, alerte: () => {} };
  try {
    assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: 'rtsp://192.0.2.40/flux' }]);
    lances[0].stdout.write(INIT); lances[0].stdout.write(fragment());
    await attendre(() => existsSync(join(l.dir, RACINE, 'cour')) && readdirSync(join(l.dir, RACINE, 'cour')).length === 1);
    assert.deepEqual(readdirSync(join(l.dir, RACINE, 'cour')), [`${nom13(5_000)}.encours.cys`]);
    assert.equal(morceaux(l.dir, 'cour', undefined, 5_000).length, 1, 'le morceau en cours se voit');
    lances[0].kill(); await attendre(() => !etatContinu(l.dir)[0].tourne);
    const ms = morceaux(l.dir, 'cour', undefined, 5_000);
    assert.equal(ms.length, 1); assert.equal(ms[0].enCours, undefined, 'fermé, avec son nom final');
    assert.equal(menageContinu(l.dir, { maintenant: 5_000, gardeMs: 1, parAge: false, plafondOctets: 1 }).plafond, 1, 'le plafond le compte (le disque ne se remplit pas en cachette)');
  } finally { arreterContinu(); poserLanceur(); }
  // Un reste d'arrêt net avec une horloge en 1970 : réparé au lancement.
  const d = join(l.dir, RACINE, 'allee'); mkdirSync(d, { recursive: true });
  const w = new EcrivainChiffre(join(d, `${nom13(9_000)}.encours.cys`), cleVideos(l.home, l.dir)); w.ecrire(randomBytes(BLOC + 10)); w.abandonner();
  fauxLanceur(lances);
  try { assurerContinu({ ...L, now: () => 70_000 }, [{ cam: 'allee', nom: 'Allée', url: 'rtsp://192.0.2.41/flux' }]); } finally { arreterContinu(); poserLanceur(); }
  assert.ok(readdirSync(d).some((f) => /^0000000009000-\d+\.cys$/.test(f)), `réparé : ${readdirSync(d).join(', ')}`);
});

test('arrêté puis voulu de nouveau tout de suite : jamais deux enregistreurs pour une caméra, et le morceau ouvert de l\'ancien n\'est pas « réparé » sous lui', async () => {
  const l = lieuEssai(), lances: FauxFfmpeg[] = [], H = { t: Date.parse('2026-12-01T10:00:00Z') };
  fauxLanceur(lances, true); // il met du temps à s'arrêter
  const L = { ...l, now: () => H.t, masquer: (t: string) => t, alerte: () => {} }, V = [{ cam: 'cour', nom: 'Cour', url: 'rtsp://192.0.2.40/flux' }];
  try {
    assurerContinu(L, V);
    lances[0].stdout.write(INIT); lances[0].stdout.write(fragment());
    await attendre(() => morceaux(l.dir, 'cour', undefined, H.t).some((m) => m.enCours));
    assurerContinu(L, []); // éteint…
    assurerContinu(L, V); // …et rallumé aussitôt (double appui, réglage changé vite)
    assurerContinu(L, V);
    assert.equal(lances.length, 1, 'pas de second ffmpeg tant que le premier n\'a pas fini');
    assert.ok(morceaux(l.dir, 'cour', undefined, H.t).some((m) => m.enCours), 'le morceau de l\'ancien reste à lui (pas réparé sous lui)');
    lances[0].stdout.write(fragment()); // sa sortie arrive encore
    lances[0].fermer(0);
    await attendre(() => !morceaux(l.dir, 'cour', undefined, H.t).some((m) => m.enCours));
    const ms = morceaux(l.dir, 'cour', undefined, H.t);
    assert.equal(ms.length, 1);
    assert.ok(tout(join(l.dir, RACINE, 'cour', ms[0].fichier), cleVideos(l.home, l.dir)).subarray(0, INIT.length).equals(INIT), 'le morceau de l\'ancien est fermé et lisible');
    assurerContinu(L, V);
    assert.equal(lances.length, 2, 'l\'ancien fini : le nouveau part');
  } finally { arreterContinu(); poserLanceur(); }
});

test('une horloge qui recule après un échec ne bloque pas la relance ; un ffmpeg qui ne s\'arrête pas est arrêté de force', async () => {
  const l = lieuEssai(), lances: FauxFfmpeg[] = [], H = { t: Date.parse('2026-12-01T10:00:00Z') };
  fauxLanceur(lances);
  const L = { ...l, now: () => H.t, masquer: (t: string) => t, alerte: () => {} }, V = [{ cam: 'cour', nom: 'Cour', url: 'rtsp://192.0.2.40/flux' }];
  try {
    assurerContinu(L, V); lances[0].fermer(1);
    await attendre(() => !etatContinu(l.dir)[0].tourne);
    H.t -= 4 * 365 * 86_400_000; // l'horloge recule de 4 ans
    assurerContinu(L, V);
    assert.equal(lances.length, 2, 'relancé (l\'attente ne dépasse jamais 5 minutes)');
  } finally { arreterContinu(); poserLanceur(); }
  await new Promise((ok) => setImmediate(ok)); // l'enregistreur arrêté ci-dessus a fini
  // Un ffmpeg sourd à la demande polie.
  mock.timers.enable({ apis: ['setTimeout'] });
  const sourds: FauxFfmpeg[] = [];
  fauxLanceur(sourds, true);
  try {
    assurerContinu(L, V);
    arreterContinu(l.dir);
    assert.deepEqual(sourds[0].signaux, ['SIGTERM']);
    mock.timers.tick(ARRET_FORCE_MS + 10);
    assert.deepEqual(sourds[0].signaux, ['SIGTERM', 'SIGKILL'], 'arrêté de force : aucun processus ne reste');
  } finally { mock.timers.reset(); arreterContinu(); poserLanceur(); }
});

test('le disque plein est dit en clair, et ce que ffmpeg écrit ensuite ne le cache pas', async () => {
  const e = Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
  assert.match(raisonDe(e), /disque est plein/);
  const l = lieuEssai(), lances: FauxFfmpeg[] = [], alertes: string[] = [], H = { t: Date.parse('2026-12-01T10:00:00Z') };
  fauxLanceur(lances, true); // il ne meurt que quand l'essai le dit
  // Le dossier de la caméra ne peut pas être créé (un fichier à sa place) : l'écriture échoue à chaque lancement.
  mkdirSync(join(l.dir, RACINE), { recursive: true }); writeFileSync(join(l.dir, RACINE, 'cour'), 'bloque');
  const L = { ...l, now: () => H.t, masquer: (t: string) => t, alerte: (_t: string, d: string) => { alertes.push(d); } }, V = [{ cam: 'cour', nom: 'Cour', url: 'rtsp://192.0.2.40/flux' }];
  try {
    for (let i = 0; i < 3; i++) {
      assurerContinu(L, V); const p = lances[i];
      p.stdout.write(INIT); p.stdout.write(fragment());
      await attendre(() => p.signaux.length > 0); // Odin le tue après l'échec d'écriture
      p.stderr.write('Error writing trailer: Broken pipe\n'); // ce que ffmpeg écrit en mourant
      await new Promise((ok) => setImmediate(ok));
      p.fermer(1);
      await attendre(() => !etatContinu(l.dir)[0].tourne);
      H.t += 400_000;
    }
    assert.equal(alertes.length, 1);
    assert.ok(!alertes[0].includes('Broken pipe'), `la vraie raison, pas le dernier mot de ffmpeg : ${alertes[0]}`);
  } finally { arreterContinu(); poserLanceur(); }
});

test('réparer un bloc à moitié écrit : un nouvel en-tête (aucun vecteur réemployé), les blocs pleins gardés', () => {
  const l = lieuEssai(), cle = cleVideos(l.home, l.dir), clair = randomBytes(3 * BLOC + 500);
  const g = join(l.dir, '1764590400000.encours.cys'), w = new EcrivainChiffre(g, cle); w.ecrire(clair); w.abandonner();
  appendFileSync(g, randomBytes(1000)); // coupure de courant au milieu de l'écriture du bloc suivant
  const entete = readFileSync(g).subarray(0, 20), fin = join(l.dir, '1764590400000-60000.cys');
  assert.equal(reparer(g, cle, fin), 3 * BLOC);
  assert.ok(!readFileSync(fin).subarray(0, 20).equals(entete), 'nouvel en-tête : nouveaux vecteurs');
  assert.ok(tout(fin, cle).equals(clair.subarray(0, 3 * BLOC)));
  assert.equal(existsSync(g), false); assert.equal(existsSync(`${fin}.reparation`), false);
  // Sans bloc à moitié écrit : réparé sur place (le vecteur suivant n'a jamais servi).
  const g2 = join(l.dir, '1764590500000.encours.cys'), w2 = new EcrivainChiffre(g2, cle); w2.ecrire(clair); w2.abandonner();
  const e2 = readFileSync(g2).subarray(0, 20), fin2 = join(l.dir, '1764590500000-60000.cys');
  assert.equal(reparer(g2, cle, fin2), 3 * BLOC);
  assert.ok(readFileSync(fin2).subarray(0, 20).equals(e2));
  assert.ok(tout(fin2, cle).equals(clair.subarray(0, 3 * BLOC)));
});

test('lire un clip : le fichier est fermé quand le lecteur abandonne la demande', async () => {
  const l = lieuEssai(), d = join(l.dir, 'clips', 'cour'); mkdirSync(d, { recursive: true });
  writeFileSync(join(d, '2026-12-01T10-00-00-000Z.mp4'), randomBytes(32 * 1024 * 1024));
  const ref = signerRef({ k: 'clip', cam: 'cour', f: '2026-12-01T10-00-00-000Z.mp4' });
  const ouverts: fs.ReadStream[] = [], vrai = fs.createReadStream;
  fs.createReadStream = ((...a: Parameters<typeof vrai>) => { const s = vrai(...a); ouverts.push(s); return s; }) as typeof vrai; syncBuiltinESMExports();
  const ctx = { dir: l.dir, home: l.home } as ModCtx;
  const srv = createServer((req, res) => { void lectureCyclope(req, res, new URL(req.url!, 'http://x'), { proprietaire: true, ctx: () => ctx }); });
  try {
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
    const port = (srv.address() as { port: number }).port;
    await new Promise<void>((ok) => {
      const q = request({ host: '127.0.0.1', port, path: `/api/cyclope/lecture?ref=${encodeURIComponent(ref)}` }, (r) => { r.once('data', () => { q.destroy(); ok(); }); });
      q.on('error', () => ok()); q.end();
    });
    await attendre(() => ouverts.length === 1 && ouverts[0].destroyed, 3000);
    assert.ok(ouverts[0].destroyed, 'le fichier du clip est fermé');
  } finally { fs.createReadStream = vrai; syncBuiltinESMExports(); srv.close(); }
});
