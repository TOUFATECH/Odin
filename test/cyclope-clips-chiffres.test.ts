// Cyclope, corrections après la relecture du 01/12 : les clips de mouvement rangés CHIFFRÉS (sa réponse : « Chiffre-les
// aussi »), les clips déjà rangés en clair qui restent lisibles puis sont chiffrés, aucun octet du clair sur le disque ;
// l'adresse du flux et ses identifiants jamais dans la ligne de commande de l'outil vidéo (photo, aperçu, image de la
// détection, clip) ; la sonde de la lecture qui ne lit rien ; une demande d'une autre origine refusée ; réenrôler un nom
// déjà enrôlé le remplace. Aucune vraie caméra : l'outil vidéo est remplacé par l'essai (il écrit un clip fabriqué).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { entreeFlux, himinbjorg, oublierHorloges, preview, rangerClips } from '../src/valhalla/modules/himinbjorg.ts';
import { ajouterEvenement, lireEvenements, poserClip } from '../src/valhalla/himinbjorg/evenements.ts';
import { cleVideos, lirePlage, tailleClaire } from '../src/valhalla/himinbjorg/coffre-video.ts';
import { lectureCyclope } from '../src/valhalla/himinbjorg/lecture.ts';
import { brancherModeleVision, visagesEnroles } from '../src/valhalla/himinbjorg/vision.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import type { ModCtx } from '../src/valhalla/types.ts';

const CAM = 'Cour essai', SLUG = 'cour-essai', USER = 'utilisateur-cam', MDP = 'MotSecret-4242', HOTE = '192.0.2.50', CHEMIN = 'flux-tres-prive';
const ENV = 'CAMERA_COUR_ESSAI';
interface Appel { cmd: string; args: string[]; input?: string }
const R = {} as { v: Valhalla; home: string; appels: Appel[]; clair: Buffer; images: Buffer[]; bloque?: Promise<void>; srv: ReturnType<typeof createServer>; base: string; ctxLu: number; envAvant?: string };
const ctx = () => R.v.ctx('himinbjorg') as ModCtx;
const act = async (id: string, i: Record<string, unknown> = {}) => { const r = await R.v.act('himinbjorg', id, i); return r; };
/** Tous les fichiers sous un dossier. */
const fichiers = (d: string): string[] => existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? fichiers(join(d, e.name)) : [join(d, e.name)])) : [];
/** Un morceau du clair n'est nulle part sur le disque de Cyclope. */
const clairSurDisque = (clair: Buffer) => { const ech = clair.subarray(1000, 1064); return fichiers(ctx().dir).filter((f) => readFileSync(f).includes(ech)); };
const dechiffrer = (f: string) => Buffer.concat([...lirePlage(f, cleVideos(ctx().home, ctx().dir), 0, tailleClaire(f) - 1)]);
const lire = (ref: string, h: Record<string, string> = {}) => new Promise<{ status: number; corps: Buffer; entetes: Record<string, unknown> }>((ok, ko) => {
  const q = request(`${R.base}/api/cyclope/lecture?${ref.startsWith('sonde') ? ref : `ref=${encodeURIComponent(ref)}`}`, { headers: h }, (r) => { const b: Buffer[] = []; r.on('data', (x: Buffer) => b.push(x)); r.on('end', () => ok({ status: r.statusCode ?? 0, corps: Buffer.concat(b), entetes: r.headers })); });
  q.on('error', ko); q.end();
});
const attendre = async (f: () => boolean, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('trop long'); await new Promise((ok) => setTimeout(ok, 20)); } };

describe('Cyclope : clips chiffrés, adresse jamais dans la ligne de commande', () => {
  before(async () => {
    R.home = mkdtempSync(join(tmpdir(), 'cyclope-clips-')); R.appels = []; R.images = [];
    R.envAvant = process.env[ENV]; process.env[ENV] = `${USER}:${MDP}`;
    R.clair = Buffer.concat([Buffer.from('CLIP-CLAIR-'), randomBytes(300_000)]);
    // L'outil vidéo de l'essai : note chaque appel ; une prise écrit le fichier demandé (un clip fabriqué) ; l'image de la
    // détection rend une image réduite fabriquée (en base64, comme le vrai chemin).
    const run = async (cmd: string, args: string[], o?: { input?: string }) => {
      if (cmd === 'sh' && /^command -v ffmpeg$/.test(args[1] ?? '')) return { code: 0, out: '', err: '' };
      R.appels.push({ cmd, args: [...args], input: o?.input });
      if (cmd === 'sh') { const b = R.images.shift(); return b ? { code: 0, out: b.toString('base64'), err: '' } : { code: 1, out: '', err: 'fin' }; }
      // (un vrai outil crée son fichier dès le début de l'enregistrement)
      if (cmd === 'ffmpeg') { if (args.includes('-t') && R.bloque) { writeFileSync(args[args.length - 1], R.clair.subarray(0, 5000)); await R.bloque; } writeFileSync(args[args.length - 1], args.includes('-t') ? R.clair : Buffer.from('IMAGE-FABRIQUEE')); return { code: 0, out: '', err: '' }; }
      return { code: 1, out: '', err: '' };
    };
    R.v = new Valhalla(R.home, [himinbjorg], { run, fetch: (async () => { throw new Error('réseau coupé'); }) as typeof fetch, notify: async () => {}, autonomy: () => 'equilibre' });
    ctx().saveSettings({ cams: [{ name: CAM, url: `rtsp://${HOTE}/${CHEMIN}`, motion: true, record: true, sensitivity: 2 }], clipSeconds: 5 });
    R.ctxLu = 0;
    R.srv = createServer((req, res) => { void lectureCyclope(req, res, new URL(req.url!, 'http://x'), { proprietaire: req.headers['x-essai-proprio'] !== 'non', ctx: () => { R.ctxLu++; return ctx(); } }).then((f) => { if (!f) { res.writeHead(404); res.end(); } }); });
    await new Promise<void>((ok) => R.srv.listen(0, '127.0.0.1', () => ok()));
    R.base = `http://127.0.0.1:${(R.srv.address() as { port: number }).port}`;
  });
  after(() => { R.srv?.close(); brancherModeleVision(); if (R.envAvant === undefined) delete process.env[ENV]; else process.env[ENV] = R.envAvant; R.v?.stop(); if (R.home) rmSync(R.home, { recursive: true, force: true }); });

  test('« Enregistrer » : le clip est rangé chiffré (….mp4.cys), le fichier provisoire est effacé, aucun octet du clair sur le disque', async () => {
    const r = await act('enregistrer', { camera: CAM, secondes: 5 });
    assert.notEqual(r.ok, false, r.text);
    const f = String((r.data as { file: string }).file);
    assert.match(f, /[0-9T-]+Z\.mp4\.cys$/);
    assert.ok(readFileSync(f).subarray(0, 4).equals(Buffer.from('CYS1')), 'rangé dans le coffre des vidéos');
    assert.ok(dechiffrer(f).equals(R.clair), 'se relit à l\'identique');
    assert.deepEqual(readdirSync(join(ctx().dir, 'clips', SLUG)).filter((x) => !x.endsWith('.mp4.cys')), [], 'aucun provisoire, aucun clair');
    assert.deepEqual(clairSurDisque(R.clair), [], 'aucun octet du clair sur le disque (tout le dossier de Cyclope lu)');
  });

  test('un clip de mouvement (pris par la veille) : chiffré, noté dans l\'événement, lu dans la page ; la vue le compte comme avant', async () => {
    const avant = (await himinbjorg.view(ctx(), new URLSearchParams())).kpis?.find((k) => k.label === 'Clips gardés')?.value;
    R.images.push(Buffer.alloc(64 * 36, 0), Buffer.alloc(64 * 36, 255));
    await himinbjorg.watch!.run(ctx()); await himinbjorg.watch!.run(ctx());
    await attendre(() => lireEvenements({ home: ctx().home, dir: ctx().dir }).some((e) => e.clip));
    const e = lireEvenements({ home: ctx().home, dir: ctx().dir }).find((x) => x.clip)!;
    assert.match(e.clip!, /Z\.mp4\.cys$/, 'l\'événement porte le clip chiffré');
    const ev = (await act('evenements', {})).data as { evenements: Array<{ id: string; ref?: string }> };
    const ref = ev.evenements.find((x) => x.id === e.id)!.ref!;
    const l = await lire(ref);
    assert.equal(l.status, 200); assert.equal(l.entetes['content-type'], 'video/mp4');
    assert.ok(l.corps.equals(R.clair), 'déchiffré à la volée pour le lecteur');
    const p = await lire(ref, { range: 'bytes=70000-140009' });
    assert.equal(p.status, 206); assert.ok(p.corps.equals(R.clair.subarray(70000, 140010)), 'plage d\'octets, à cheval sur deux blocs');
    const apres = (await himinbjorg.view(ctx(), new URLSearchParams())).kpis?.find((k) => k.label === 'Clips gardés')?.value;
    assert.equal(Number(apres), Number(avant) + 1, 'la vue compte le clip, comme avant');
    assert.deepEqual(clairSurDisque(R.clair), []);
  });

  test('un clip rangé EN CLAIR avant : lu tel quel, puis chiffré au premier passage de la veille (même date) ; la même référence le lit encore', async () => {
    const d = join(ctx().dir, 'clips', SLUG), nom = '2026-11-30T10-00-00-000Z.mp4', ancien = Buffer.concat([Buffer.from('ANCIEN-CLAIR-'), randomBytes(150_000)]);
    writeFileSync(join(d, nom), ancien);
    const date = new Date(Date.now() - 2 * 86_400_000); utimesSync(join(d, nom), date, date);
    const e = ajouterEvenement({ home: ctx().home, dir: ctx().dir }, { cam: CAM, at: date.toISOString(), part: 12, zones: [], surveille: true });
    poserClip({ home: ctx().home, dir: ctx().dir }, e.id, nom);
    const jour = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const ref = ((await act('evenements', { jour })).data as { evenements: Array<{ id: string; ref?: string }> }).evenements.find((x) => x.id === e.id)!.ref!;
    const l1 = await lire(ref);
    assert.equal(l1.status, 200); assert.ok(l1.corps.equals(ancien), 'lu tel quel avant le passage de la veille');
    assert.ok(clairSurDisque(ancien).length > 0, '(il est bien en clair au départ)');
    R.images.push(Buffer.alloc(64 * 36, 255));
    await himinbjorg.watch!.run(ctx());
    assert.equal(existsSync(join(d, nom)), false, 'le clair est effacé');
    assert.ok(existsSync(join(d, `${nom}.cys`)), 'le clip chiffré est là');
    assert.ok(Math.abs(statSync(join(d, `${nom}.cys`)).mtimeMs - date.getTime()) < 2000, 'même date : la garde se compte pareil');
    assert.deepEqual(clairSurDisque(ancien), [], 'aucun octet de l\'ancien clair sur le disque');
    const l2 = await lire(ref);
    assert.equal(l2.status, 200); assert.ok(l2.corps.equals(ancien), 'la référence donnée avant le chiffrement le lit encore');
  });

  test('la garde : un clip chiffré plus vieux que la garde est effacé par la veille (horloge cohérente)', async () => {
    const d = join(ctx().dir, 'clips', SLUG), vieux = join(d, '2026-10-01T10-00-00-000Z.mp4.cys');
    writeFileSync(vieux, 'x'); const t = new Date(Date.now() - 30 * 86_400_000); utimesSync(vieux, t, t);
    oublierHorloges(); R.images.push(Buffer.alloc(64 * 36, 255));
    await himinbjorg.watch!.run(ctx());
    assert.equal(existsSync(vieux), false, 'effacé après sa garde (7 jours)');
    assert.ok(readdirSync(d).some((x) => x.startsWith('2026-11-30')), 'le clip de deux jours reste');
  });

  test('arrêt net : un provisoire resté est effacé par la veille ; celui d\'un clip EN COURS n\'est pas touché', async () => {
    const d = join(ctx().dir, 'clips', SLUG);
    for (const f of ['2026-11-29T08-00-00-000Z.encours.mp4', '2026-11-29T08-00-01-000Z.mp4.cys.chiffrement']) writeFileSync(join(d, f), R.clair);
    let lacher!: () => void; R.bloque = new Promise<void>((ok) => { lacher = ok; });
    const enCours = act('enregistrer', { camera: CAM, secondes: 5 });
    await attendre(() => readdirSync(d).some((x) => x.endsWith('.encours.mp4') && !x.startsWith('2026-11-29')));
    const b = rangerClips(ctx());
    assert.equal(b.effaces, 2, 'les deux restes de l\'arrêt net');
    assert.ok(readdirSync(d).some((x) => x.endsWith('.encours.mp4')), 'le clip en cours garde son provisoire');
    lacher(); R.bloque = undefined;
    const r = await enCours; assert.notEqual(r.ok, false, r.text);
    assert.deepEqual(readdirSync(d).filter((x) => !x.endsWith('.mp4.cys')), [], 'rien d\'autre que des clips chiffrés');
    assert.deepEqual(clairSurDisque(R.clair), []);
  });

  test('l\'adresse du flux et ses identifiants ne sont JAMAIS dans la ligne de commande (photo, aperçu, détection, clip, enrôlement)', async () => {
    R.appels.length = 0;
    await act('photo', { camera: CAM });
    await preview(ctx(), CAM);
    R.images.push(Buffer.alloc(64 * 36, 7)); await himinbjorg.watch!.run(ctx());
    await act('enregistrer', { camera: CAM, secondes: 5 });
    brancherModeleVision({ nom: 'faux', sortes: async () => [], gabaritVisage: async () => [0.1, 0.2], comparer: () => 0, lirePlaques: async () => [] });
    await act('visage_enroler', { nom: 'Nour', camera: CAM, accord: true });
    brancherModeleVision();
    const genres = new Set(R.appels.map((a) => (a.cmd === 'sh' ? 'detection' : a.args.includes('-t') ? 'clip' : 'prise')));
    assert.deepEqual([...genres].sort(), ['clip', 'detection', 'prise'], 'chaque sorte de prise a été essayée');
    for (const a of R.appels) {
      const ligne = [a.cmd, ...a.args].join(' ');
      for (const secret of [HOTE, CHEMIN, USER, MDP, 'rtsp://']) assert.ok(!ligne.includes(secret), `« ${secret} » absent de la ligne de commande : ${ligne}`);
      assert.ok(a.args.includes('pipe:0'), 'l\'outil lit son entrée standard');
      assert.match(a.input ?? '', new RegExp(`^ffconcat version 1\\.0\\nfile 'rtsp://${USER}:${MDP}@${HOTE.replace(/\./g, '\\.')}/${CHEMIN}'\\n`), 'l\'adresse avec ses identifiants part par l\'entrée standard');
      assert.match(a.input ?? '', /\noption timeout 10000000\n/, 'avec le plafond d\'attente du réseau (dans l\'outil lui-même)');
    }
  });

  test('entrée de l\'outil : une apostrophe dans le mot de passe ne casse pas la liste de lecture', () => {
    process.env[ENV] = `${USER}:it's-secret`;
    try {
      const e = entreeFlux({ name: CAM, url: `rtsp://${HOTE}/${CHEMIN}`, motion: true, record: true, sensitivity: 2 }, false);
      assert.match(e.input, /file 'rtsp:\/\/utilisateur-cam:it%27s-secret@192\.0\.2\.50\/flux-tres-prive'/);
    } finally { process.env[ENV] = `${USER}:${MDP}`; }
  });

  test('la sonde de la page ne lit rien (204 au propriétaire) ; une demande d\'une autre origine est refusée avant toute lecture', async () => {
    const lu = R.ctxLu;
    const s = await lire('sonde=1');
    assert.equal(s.status, 204); assert.equal(s.entetes['x-cyclope-lecture'], '1');
    assert.equal((await lire('sonde=1', { 'x-essai-proprio': 'non' })).status, 403, 'un autre que lui : refusé');
    assert.equal(R.ctxLu, lu, 'rien lu pour la sonde');
    const ref = ((await act('evenements', {})).data as { evenements: Array<{ ref?: string }> }).evenements.find((x) => x.ref)!.ref!;
    for (const h of [{ origin: 'https://autre-site.example' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'http://127.0.0.1:1' }] as Array<Record<string, string>>) {
      const avant = R.ctxLu, x = await lire(ref, h);
      assert.equal(x.status, 403, JSON.stringify(h)); assert.ok(!x.corps.includes(R.clair.subarray(0, 11)));
      assert.equal(R.ctxLu, avant, `${JSON.stringify(h)} : rien lu`);
    }
    assert.equal((await lire(ref, { 'sec-fetch-site': 'same-origin' })).status, 200, 'le lecteur de la page (même origine)');
    assert.equal((await lire(ref, { origin: R.base })).status, 200, 'même origine dite');
  });

  test('réenrôler un nom déjà enrôlé le REMPLACE, même la liste pleine (50) ; un 51e nom est refusé', async () => {
    brancherModeleVision({ nom: 'faux', sortes: async () => [], gabaritVisage: async () => [0.3, 0.4], comparer: () => 0, lirePlaques: async () => [] });
    try {
      const l = { home: ctx().home, dir: ctx().dir };
      for (const x of visagesEnroles(l)) await act('visage_retirer', { id: x.id });
      for (let i = 1; i <= 50; i++) assert.notEqual((await act('visage_enroler', { nom: `Personne ${i}`, camera: CAM, accord: true })).ok, false);
      const avant = visagesEnroles(l).find((x) => x.nom === 'Personne 7')!.id;
      const r = await act('visage_enroler', { nom: 'Personne 7', camera: CAM, accord: true });
      assert.notEqual(r.ok, false, r.text);
      assert.equal(visagesEnroles(l).length, 50);
      assert.notEqual(visagesEnroles(l).find((x) => x.nom === 'Personne 7')!.id, avant, 'remplacée');
      const z = await act('visage_enroler', { nom: 'Personne 51', camera: CAM, accord: true });
      assert.equal(z.ok, false); assert.match(z.text ?? '', /50 personnes au plus/);
    } finally { brancherModeleVision(); }
  });
});
