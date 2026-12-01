// Cyclope, relecture du 01/12 (P11) : plus aucun outil vidéo orphelin. Une caméra qui accepte la connexion et ne répond
// plus rien (flux figé) bloquait l'outil vidéo POUR TOUJOURS ; sous Windows, un outil lancé par Odin survit à Odin : les
// prises de la veille (image de la détection, photo) restaient derrière un Odin arrêté net. Le plafond d'attente du
// réseau est maintenant DANS l'outil (liste de lecture, « option timeout ») : il s'arrête seul, même Odin mort.
// Le VRAI ffmpeg de cette machine contre un faux serveur de caméra local muet (aucune vraie caméra). Ce qui est essayé :
// un Odin (processus à part) lance ses prises, il est tué net ; ses outils vidéo partent tout seuls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ffmpeg = spawnSync('ffmpeg', ['-hide_banner', '-version'], { windowsHide: true }).status === 0;
/** Les processus de la machine : pid, parent, nom. */
function processus(): Array<{ pid: number; ppid: number; nom: string }> {
  const r = process.platform === 'win32'
    ? spawnSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.Name)" }'], { encoding: 'utf8', windowsHide: true })
    : spawnSync('ps', ['-eo', 'pid=,ppid=,comm='], { encoding: 'utf8' });
  return String(r.stdout).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((x) => x.length >= 3).map(([p, pp, ...n]) => ({ pid: Number(p), ppid: Number(pp), nom: n.join(' ') }));
}
/** Les descendants d'un processus (enfants, petits-enfants…). */
function descendants(racine: number): Array<{ pid: number; nom: string }> {
  const tous = processus(), r: Array<{ pid: number; nom: string }> = [], file = [racine];
  while (file.length) { const p = file.shift()!; for (const x of tous) if (x.ppid === p && !r.some((y) => y.pid === x.pid)) { r.push(x); file.push(x.pid); } }
  return r;
}
const vivants = (pids: number[]) => { const l = new Set(processus().map((x) => x.pid)); return pids.filter((p) => l.has(p)); };
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('Odin tué net pendant ses prises vers une caméra muette : ses outils vidéo s\'arrêtent tout seuls', { skip: ffmpeg ? false : 'ffmpeg absent (cet essai ne prouve rien sans lui)' }, async () => {
  // Une « caméra » qui accepte la connexion et ne dit jamais rien (le cas qui bloquait l'outil pour toujours).
  const muets: Array<import('node:net').Socket> = [];
  const camera = createServer((s) => { muets.push(s); s.on('error', () => undefined); s.on('data', () => undefined); });
  await new Promise<void>((ok) => camera.listen(0, '127.0.0.1', () => ok()));
  const port = (camera.address() as { port: number }).port;
  const home = mkdtempSync(join(tmpdir(), 'cyclope-orphelins-')), script = join(home, 'odin-essai.ts');
  const R = pathToFileURL(join(import.meta.dirname, '..')).href;
  // Un Odin à part (applis : Cyclope seul) : une photo, un aperçu et un passage de la veille (image de la détection).
  writeFileSync(script, [
    `const { Valhalla } = await import('${R}/src/valhalla/service.ts');`,
    `const { himinbjorg, preview } = await import('${R}/src/valhalla/modules/himinbjorg.ts');`,
    `const v = new Valhalla(${JSON.stringify(home)}, [himinbjorg], { fetch: (async () => { throw new Error('coupé'); }), notify: async () => {}, autonomy: () => 'equilibre' });`,
    `const c = v.ctx('himinbjorg');`,
    `c.saveSettings({ cams: [{ name: 'Muette', url: 'rtsp://127.0.0.1:${port}/flux', motion: true, record: true, sensitivity: 2 }] });`,
    `void v.act('himinbjorg', 'photo', { camera: 'Muette' }); void preview(c, 'Muette').catch(() => {}); void himinbjorg.watch.run(c).catch(() => {});`,
    `setInterval(() => {}, 1000);`,
  ].join('\n'));
  const odin = spawn(process.execPath, [script], { stdio: 'ignore', windowsHide: true, env: { ...process.env, ODIN_HOME: home, ODIN_CLE_DIR: home, ODIN_ESSAI: '1' } });
  try {
    // Les prises sont lancées et attendent la caméra muette.
    let outils: Array<{ pid: number; nom: string }> = [];
    for (let i = 0; i < 100 && outils.filter((x) => /ffmpeg/i.test(x.nom)).length < 3; i++) { await dormir(100); outils = descendants(odin.pid!); }
    const ff = outils.filter((x) => /ffmpeg/i.test(x.nom));
    assert.ok(ff.length >= 3, `trois prises en cours (photo, aperçu, détection) : ${JSON.stringify(outils)}`);
    await dormir(1500);
    assert.equal(vivants(ff.map((x) => x.pid)).length, ff.length, 'elles attendent bien la caméra muette');
    // Odin est tué net (sous Windows, ses enfants ne sont PAS arrêtés avec lui).
    odin.kill('SIGKILL'); await new Promise((ok) => odin.once('exit', ok));
    const t = Date.now(); let restent = vivants(outils.map((x) => x.pid));
    while (restent.length && Date.now() - t < 25_000) { await dormir(250); restent = vivants(outils.map((x) => x.pid)); }
    assert.deepEqual(restent, [], `les outils vidéo se sont arrêtés seuls (au bout de ${Date.now() - t} ms)`);
  } finally {
    // Ménage de l'essai : rien ne doit rester, même s'il échoue.
    try { odin.kill('SIGKILL'); } catch { /* déjà parti */ }
    for (const x of descendants(odin.pid!)) try { process.kill(x.pid, 'SIGKILL'); } catch { /* parti */ }
    for (const s of muets) s.destroy(); camera.close();
    rmSync(home, { recursive: true, force: true });
  }
});
