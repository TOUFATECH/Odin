// Cyclope, enregistrement en continu : rangement chiffré par blocs (relu par morceaux, coupé ou abîmé refusé, réparé
// après un arrêt net), références de lecture signées, découpe du MP4 fragmenté, frise et trous, ménage par ancienneté et
// par la place, enregistreurs (un par caméra, adresse jamais dans la ligne de commande, relancés s'ils tombent, arrêtés
// proprement). Aucune vraie caméra : un faux ffmpeg injecté dans le vrai chemin, et le vrai ffmpeg de la machine sur une
// vidéo fabriquée (pas un flux de caméra).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { BLOC, cleVideos, EcrivainChiffre, lirePlage, lireRef, reparer, signerRef, tailleClaire, DUREE_REF } from '../src/valhalla/himinbjorg/coffre-video.ts';
import { argumentsFfmpeg, arreterContinu, assurerContinu, DecoupeFmp4, etatContinu, frise, menageContinu, morceaux, poserLanceur, RACINE, type ProcessusVideo } from '../src/valhalla/himinbjorg/continu.ts';
import { makeOdin } from './helpers.ts';

const lieuEssai = () => { const o = makeOdin([]); const dir = join(o.paths.home, 'valhalla', 'himinbjorg'); mkdirSync(dir, { recursive: true }); return { home: o.paths.home, dir }; };
const tout = (f: string, cle: Buffer, a = 0, z = Number.MAX_SAFE_INTEGER) => Buffer.concat([...lirePlage(f, cle, a, z)]);
const MARQUE = Buffer.from('MARQUE-EN-CLAIR-'.repeat(8));

test('coffre des vidéos : écrit par morceaux, relu par plages, jamais en clair sur le disque', () => {
  const l = lieuEssai(), cle = cleVideos(l.home, l.dir);
  for (const n of [0, 1, BLOC - 1, BLOC, BLOC + 1, 2 * BLOC, 3 * BLOC + 777]) {
    const clair = Buffer.concat([MARQUE, randomBytes(n)]).subarray(0, n), f = join(l.dir, `v${n}.cys`);
    const w = new EcrivainChiffre(f, cle);
    for (let i = 0; i < clair.length;) { const k = 1 + Math.floor(Math.random() * 40_000); w.ecrire(clair.subarray(i, i + k)); i += k; }
    w.fermer();
    assert.equal(tailleClaire(f), n, `taille ${n}`);
    assert.ok(tout(f, cle).equals(clair), `relu en entier (${n})`);
    if (n > 10) for (const [a, z] of [[0, 0], [n - 1, n - 1], [5, Math.min(n - 1, BLOC + 5)], [Math.floor(n / 2), n - 1]]) assert.ok(tout(f, cle, a, z).equals(clair.subarray(a, z + 1)), `plage ${a}-${z} (${n})`);
    if (n >= MARQUE.length) assert.equal(readFileSync(f).includes(MARQUE.subarray(0, 32)), false, 'rien en clair');
  }
});

test('coffre des vidéos : un fichier abîmé, coupé ou sans dernier bloc ne se relit pas ; réparé après un arrêt net', () => {
  const l = lieuEssai(), cle = cleVideos(l.home, l.dir), clair = randomBytes(2 * BLOC + 500), f = join(l.dir, 'a.cys');
  const w = new EcrivainChiffre(f, cle); w.ecrire(clair); w.fermer();
  const b = readFileSync(f);
  const abime = Buffer.from(b); abime[100] ^= 1; writeFileSync(join(l.dir, 'abime.cys'), abime);
  assert.throws(() => tout(join(l.dir, 'abime.cys'), cle), 'un octet changé');
  writeFileSync(join(l.dir, 'coupe.cys'), b.subarray(0, 20 + (BLOC + 16) * 2));
  assert.throws(() => tout(join(l.dir, 'coupe.cys'), cle), 'le dernier bloc retiré');
  assert.throws(() => tout(f, randomBytes(32)), 'une autre clé');
  // Arrêt net : pas de dernier bloc. Réparé : les blocs pleins sont gardés et se relisent.
  const g = join(l.dir, '1700000000000.encours.cys'), w2 = new EcrivainChiffre(g, cle); w2.ecrire(clair); w2.abandonner();
  assert.throws(() => tout(g, cle), 'sans dernier bloc : refusé');
  const fin = join(l.dir, '1700000000000-60000.cys');
  assert.equal(reparer(g, cle, fin), 2 * BLOC);
  assert.ok(tout(fin, cle).equals(clair.subarray(0, 2 * BLOC)));
});

test('références de lecture : signées, deux heures, aucun chemin, rien de deviné', () => {
  const r = signerRef({ k: 'seg', cam: 'cour', f: '1764590400000-60000.cys' });
  assert.deepEqual({ ...lireRef(r), exp: 0 }, { k: 'seg', cam: 'cour', f: '1764590400000-60000.cys', exp: 0 });
  assert.equal(lireRef(r, Date.now() + DUREE_REF + 1000), undefined, 'expirée');
  const [corps, sig] = r.split('.');
  const faux = Buffer.from(JSON.stringify({ k: 'seg', cam: '..', f: '../../cle-videos.odc', exp: Date.now() + 1e6 })).toString('base64url');
  assert.equal(lireRef(`${faux}.${sig}`), undefined, 'corps changé : signature fausse');
  assert.equal(lireRef(`${corps}.${sig.slice(0, -2)}AA`), undefined);
  assert.equal(lireRef('cour/1764590400000-60000.cys'), undefined, 'un nom deviné ne marche pas');
  for (const x of [{ k: 'seg', cam: '..', f: '1764590400000-60000.cys' }, { k: 'seg', cam: 'cour', f: '../a.cys' }, { k: 'clip', cam: 'cour', f: 'x.mp4' }, { k: 'photo', cam: 'cour', f: 'cour-2026-12-01T10-00-00-000Z.jpg' }, { k: 'autre', cam: 'cour', f: 'a' }]) {
    assert.throws(() => signerRef(x as never), `refusé : ${JSON.stringify(x)}`);
  }
  assert.ok(lireRef(signerRef({ k: 'clip', cam: 'cour', f: '2026-12-01T10-00-00-000Z.mp4' })));
  assert.ok(lireRef(signerRef({ k: 'photo', cam: '', f: 'cour-2026-12-01T10-00-00-000Z.jpg' })));
});

/** Une boîte MP4 fabriquée. */
const boite = (type: string, corps = randomBytes(20)) => { const h = Buffer.alloc(8); h.writeUInt32BE(8 + corps.length); h.write(type, 4, 'latin1'); return Buffer.concat([h, corps]); };
const INIT = Buffer.concat([boite('ftyp'), boite('moov', randomBytes(300))]);
const fragment = (n = 2000) => Buffer.concat([boite('moof', randomBytes(60)), boite('mdat', Buffer.concat([MARQUE, randomBytes(n)]))]);

test('MP4 fragmenté : l\'en-tête est gardé, chaque fragment rendu entier, quel que soit le découpage du flux', () => {
  const frs = [fragment(), fragment(50), fragment(70_000)], rendus: Buffer[] = [];
  const d = new DecoupeFmp4((f) => rendus.push(f)), flux = Buffer.concat([INIT, ...frs]);
  for (let i = 0; i < flux.length;) { const k = 1 + Math.floor(Math.random() * 3000); d.pousser(flux.subarray(i, i + k)); i += k; }
  assert.ok(d.init?.equals(INIT));
  assert.equal(rendus.length, 3); rendus.forEach((r, i) => assert.ok(r.equals(frs[i])));
  assert.throws(() => new DecoupeFmp4(() => {}).pousser(Buffer.from('\0\0\0\x04abcd', 'latin1')), 'une boîte impossible');
});

test('frise : ce qui est enregistré, et les trous', () => {
  const a = 0, z = 3600_000;
  const f = frise([{ debut: 0, fin: 60_000 }, { debut: 61_000, fin: 120_000 }, { debut: 600_000, fin: 660_000 }], a, z);
  assert.deepEqual(f.plages, [[0, 120_000], [600_000, 660_000]], 'une seconde entre deux morceaux n\'est pas un trou');
  assert.deepEqual(f.trous, [[120_000, 600_000], [660_000, 3600_000]]);
  assert.deepEqual(frise([], a, z).trous, [[0, 3600_000]], 'rien d\'enregistré : un seul trou');
});

test('ménage : par ancienneté seulement avec une horloge cohérente ; au plafond, les plus anciens partent d\'abord (jamais celui en cours)', () => {
  const l = lieuEssai(), d = join(l.dir, RACINE, 'cour'); mkdirSync(d, { recursive: true });
  const J = 86_400_000, now = Date.parse('2026-12-01T12:00:00Z');
  const poser = (debut: number, octets: number, nom = `${debut}-60000.cys`) => writeFileSync(join(d, nom), Buffer.alloc(octets));
  poser(now - 9 * J, 1000); poser(now - 8 * J, 1000); poser(now - 2 * J, 1000); poser(now - J, 1000); poser(now - 60_000, 1000, `${now - 60_000}.encours.cys`);
  assert.deepEqual(menageContinu(l.dir, { maintenant: now, gardeMs: 7 * J, parAge: false, plafondOctets: 1e12 }), { anciens: 0, plafond: 0, octets: 5000 }, 'horloge douteuse : rien pour l\'âge');
  assert.equal(menageContinu(l.dir, { maintenant: now, gardeMs: 7 * J, parAge: true, plafondOctets: 1e12 }).anciens, 2);
  const b = menageContinu(l.dir, { maintenant: now, gardeMs: 7 * J, parAge: false, plafondOctets: 1500 });
  assert.equal(b.plafond, 2, 'plafond : les deux plus anciens finis partent');
  assert.deepEqual(readdirSync(d), [`${now - 60_000}.encours.cys`], 'le morceau en cours reste');
});

/** Un faux ffmpeg : il garde ce qu'on lui donne et rend ce que l'essai pousse. */
class FauxFfmpeg extends EventEmitter {
  stdin = new PassThrough(); stdout = new PassThrough(); stderr = new PassThrough(); recu = ''; tue = false; args: string[];
  constructor(args: string[]) { super(); this.args = args; this.stdin.on('data', (b) => { this.recu += String(b); }); }
  kill() { this.tue = true; setImmediate(() => this.emit('close', null)); return true; }
  tomber(err = '') { if (err) this.stderr.write(err); setImmediate(() => this.emit('close', 1)); }
}
const attendre = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('attente trop longue'); await new Promise((ok) => setTimeout(ok, 20)); } };

test('enregistreur : un par caméra, adresse jamais dans la ligne de commande, morceaux chiffrés et lisibles, relancé, arrêté proprement', async () => {
  const l = lieuEssai(), lances: FauxFfmpeg[] = [], alertes: Array<{ titre: string; detail: string }> = [];
  poserLanceur((args) => { const p = new FauxFfmpeg(args); lances.push(p); return p as unknown as ProcessusVideo; });
  const H = { t: Date.parse('2026-12-01T10:00:00Z') };
  const L = { ...l, now: () => H.t, morceauMs: 60_000, masquer: (t: string) => t.replace(/\b\w+:\/\/\S+/g, '(adresse)'), alerte: (titre: string, detail: string) => alertes.push({ titre, detail }) };
  const URL = 'rtsp://lui:secret@192.0.2.40/flux';
  try {
    assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: URL }]);
    assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: URL }]);
    assert.equal(lances.length, 1, 'un seul enregistreur par caméra');
    const p = lances[0];
    assert.ok(!p.args.join(' ').includes('192.0.2.40') && !p.args.join(' ').includes('secret'), 'rien de l\'adresse dans la ligne de commande');
    assert.deepEqual(p.args, argumentsFfmpeg());
    await attendre(() => p.recu.includes('192.0.2.40'));
    assert.match(p.recu, /^ffconcat version 1\.0\nfile 'rtsp:\/\/lui:secret@192\.0\.2\.40\/flux'\noption rtsp_transport tcp\noption timeout 10000000\n$/, 'l\'adresse part par l\'entrée standard');
    // Deux minutes de flux : deux morceaux.
    p.stdout.write(INIT); p.stdout.write(fragment()); H.t += 30_000; p.stdout.write(fragment());
    H.t += 31_000; p.stdout.write(fragment()); // plus d'une minute : un nouveau morceau commence ici
    await attendre(() => morceaux(l.dir, 'cour', undefined, H.t).length === 2);
    // Il tombe : le morceau en cours est fermé, et il est relancé après son attente.
    p.tomber('[rtsp @ 0x1] method DESCRIBE failed: 401 Unauthorized rtsp://lui:secret@192.0.2.40/flux');
    await attendre(() => !etatContinu(l.dir)[0].tourne);
    const ms = morceaux(l.dir, 'cour', undefined, H.t);
    assert.equal(ms.filter((m) => m.enCours).length, 0, 'aucun morceau resté en cours');
    const cle = cleVideos(l.home, l.dir);
    for (const m of ms) {
      const f = join(l.dir, RACINE, 'cour', m.fichier), c = tout(f, cle);
      assert.ok(c.subarray(0, INIT.length).equals(INIT), 'chaque morceau commence par l\'en-tête : il se lit seul');
      assert.equal(readFileSync(f).includes(MARQUE.subarray(0, 32)), false, 'rien en clair sur le disque');
    }
    assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: URL }]);
    assert.equal(lances.length, 1, 'pas relancé avant son attente');
    H.t += 6_000; assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: URL }]);
    assert.equal(lances.length, 2, 'relancé après 5 s');
    // Trois échecs de suite : une alerte, sans l'adresse ni le mot de passe.
    lances[1].tomber('401 Unauthorized rtsp://lui:secret@192.0.2.40/flux'); await attendre(() => !etatContinu(l.dir)[0].tourne);
    H.t += 11_000; assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: URL }]);
    lances[2].tomber('401 Unauthorized rtsp://lui:secret@192.0.2.40/flux'); await attendre(() => alertes.length === 1);
    assert.match(alertes[0].titre, /Cour/);
    assert.ok(!JSON.stringify(alertes).includes('secret') && !JSON.stringify(alertes).includes('192.0.2.40'), 'alerte sans adresse ni mot de passe');
    // Éteint : arrêté tout de suite, plus relancé.
    H.t += 600_000; assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: URL }]);
    const p4 = lances[3]; p4.stdout.write(INIT); p4.stdout.write(fragment());
    await attendre(() => morceaux(l.dir, 'cour', undefined, H.t).some((m) => m.enCours));
    assurerContinu(L, []);
    assert.ok(p4.tue, 'arrêté quand il n\'est plus voulu');
    await attendre(() => !morceaux(l.dir, 'cour', undefined, H.t).some((m) => m.enCours));
    const dernier = morceaux(l.dir, 'cour', undefined, H.t).pop()!;
    assert.ok(tout(join(l.dir, RACINE, 'cour', dernier.fichier), cle).length > 0, 'le dernier morceau est fermé et lisible');
    H.t += 600_000; assurerContinu(L, []); assert.equal(lances.length, 4, 'plus relancé');
    // L'arrêt d'Odin arrête tout.
    assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: URL }, { cam: 'allee', nom: 'Allée', url: 'rtsp://192.0.2.41/flux' }]);
    assert.equal(lances.length, 6);
    arreterContinu(l.dir);
    assert.ok(lances[4].tue && lances[5].tue);
  } finally { arreterContinu(); poserLanceur(); }
});

const ffmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;
test('enregistreur avec le vrai ffmpeg de la machine (sur une vidéo fabriquée, pas une caméra) : la liste par l\'entrée standard marche, chaque morceau déchiffré est une vidéo lisible', { skip: ffmpeg ? false : 'ffmpeg absent de cette machine' }, async () => {
  const l = lieuEssai(), src = join(l.dir, 'essai-source.mp4');
  const g = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=6:size=160x120:rate=10', '-c:v', 'libx264', '-g', '10', '-pix_fmt', 'yuv420p', '-y', src], { windowsHide: true });
  assert.equal(g.status, 0, String(g.stderr));
  const L = { ...l, now: () => Date.now(), morceauMs: 2000, avant: ['-re'], masquer: (t: string) => t, alerte: () => {} };
  try {
    assurerContinu(L, [{ cam: 'essai', nom: 'Essai', url: src.replace(/\\/g, '/') }]);
    await attendre(() => !etatContinu(l.dir)[0]?.tourne && morceaux(l.dir, 'essai').length > 0, 30_000);
  } finally { arreterContinu(); }
  const ms = morceaux(l.dir, 'essai'), cle = cleVideos(l.home, l.dir);
  assert.ok(ms.length >= 2, `plusieurs morceaux (${ms.length})`);
  assert.equal(ms.filter((m) => m.enCours).length, 0, 'ffmpeg fini : aucun morceau resté « en cours » (la fin de sa sortie est rangée dans le dernier)');
  let total = 0;
  for (const m of ms) {
    const clair = tout(join(l.dir, RACINE, 'essai', m.fichier), cle);
    // ffprobe lit le morceau déchiffré par son entrée standard (rien en clair sur le disque).
    const r = await new Promise<string>((ok) => { const p = spawn('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', '-i', 'pipe:0'], { windowsHide: true }); let o = ''; p.stdout.on('data', (b) => { o += b; }); p.stdin.on('error', () => {}); p.stdin.end(clair); p.on('close', () => ok(o.trim())); });
    assert.ok(Number(r) > 0, `morceau ${m.fichier} : des images (${r})`);
    total += Number(r);
  }
  assert.ok(total >= 50, `presque toute la vidéo (${total} images sur 60)`);
  assert.ok(statSync(src).size > 0 && existsSync(join(l.dir, 'cle-videos.odc')));
});

test('enregistreur : la sortie de ffmpeg qui arrive APRÈS sa fin est rangée dans le dernier morceau, rien ne reste « en cours »', async () => {
  const l = lieuEssai(), lances: FauxFfmpeg[] = [];
  poserLanceur((args) => { const p = new FauxFfmpeg(args); lances.push(p); return p as unknown as ProcessusVideo; });
  const L = { ...l, now: () => Date.parse('2026-12-01T10:00:00Z'), masquer: (t: string) => t, alerte: () => {} };
  try {
    assurerContinu(L, [{ cam: 'cour', nom: 'Cour', url: 'rtsp://192.0.2.40/flux' }]);
    const p = lances[0], dernier = fragment(500);
    p.stdout.write(INIT); p.stdout.write(fragment());
    await attendre(() => morceaux(l.dir, 'cour').some((m) => m.enCours));
    p.emit('exit', 0); // ffmpeg a fini…
    p.stdout.write(dernier); // …mais sa sortie arrive encore
    await new Promise((ok) => setImmediate(ok));
    p.emit('close', 0); // tout est lu
    await attendre(() => !etatContinu(l.dir)[0].tourne);
    const ms = morceaux(l.dir, 'cour');
    assert.equal(ms.filter((m) => m.enCours).length, 0, 'aucun morceau resté « en cours »');
    assert.equal(ms.length, 1);
    const c = tout(join(l.dir, RACINE, 'cour', ms[0].fichier), cleVideos(l.home, l.dir));
    assert.ok(c.subarray(c.length - dernier.length).equals(dernier), 'la fin de la sortie est dans le morceau');
  } finally { arreterContinu(); poserLanceur(); }
});
