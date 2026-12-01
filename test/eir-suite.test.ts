// Hygie, deuxième lot : sous Windows, les disques, le réseau et les processus lus par les outils de Windows (sorties
// injectées dans le VRAI chemin : `health()`, la veille, l'action `tableau`, avec le lanceur de l'essai) ; les postes
// suivis toutes les 5 minutes par SSH (le transport SSH est remplacé par un faux poste, tout le reste est le vrai
// chemin) ; le lien vers les applis d'administration ; aucun raccourci clavier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as C from '../src/valhalla/eir/collect.ts';
import * as W from '../src/valhalla/eir/windows.ts';
import { FRAICHEUR, Suivi, SUIVI, frais, raisonSansSecret, postesSuivis } from '../src/valhalla/eir/suivi.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules } from '../src/valhalla/odin.ts';
import { courbes, eir, posteSuiviPour, suivreLesPostes } from '../src/valhalla/modules/eir.ts';
import { saveMachine } from '../src/machines/access.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { SIMILAIRES } from '../src/valhalla/names.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import type { Poste } from '../src/valhalla/postes.ts';

const G = 1024 ** 3;
/** Une sortie du script de Windows (cartes, disques et processus d'essai). `k` fait avancer les compteurs. */
function sortieWindows(k = 0): string {
  const l = (...c: Array<string | number>) => c.join('\t');
  return [
    l('D', 'C:', 'NTFS', 500 * G, 200 * G), l('D', 'E:', 'NTFS', 1000 * G, 50 * G),
    l('N', 'Carte Ethernet d\'essai', 1_000_000 + k * 5_000_000, 500_000 + k * 1_000_000, 1_000_000_000, 2),
    l('N', 'Carte Wi-Fi d\'essai', 300 + k * 125_000, 100, 0, 0),
    l('N', 'Carte jamais servie', 0, 0, 0, 0),
    l('I', '0 C:', 10_000 + k * 20_000_000, 5_000 + k * 10_000_000, 1_000_000 + k * 25_000_000, 50_000_000 + k * 50_000_000),
    l('P', 0, 'System Idle Process', 0, 0, 8192, 8192, 4, 0, 0, ''),
    l('P', 4242, 'transcodeur.exe', 200_000_000 + k * 100_000_000, 0, 2 * G, 4 * G, 12, 8, 1_000_000, 'C:\\Outils\\transcodeur.exe -i film.mkv'),
    l('P', 900, 'base.exe', 50_000_000, 0, 1 * G, 2 * G, 3, 13, 1_000_000, 'C:\\Base\\base.exe --password Zebre42abc --port 5432'),
    l('P', 77, 'outil.exe', 0, 0, 1000, 2000, 1, 8, 0, ''),
    'FIN',
  ].join('\r\n');
}

test('la sortie du script de Windows : lue champ par champ ; une sortie coupée (sans « FIN ») ne vaut rien', () => {
  const b = W.lireSortieWindows(sortieWindows(), 1000)!;
  assert.deepEqual(b.disques.map((d) => [d.mount, d.size, d.free]), [['C:', 500 * G, 200 * G], ['E:', 1000 * G, 50 * G]]);
  assert.equal(b.reseau.length, 3); assert.equal(b.io[0].name, '0 C:');
  assert.equal(b.procs.find((p) => p.pid === 900)!.cmd, 'C:\\Base\\base.exe --password Zebre42abc --port 5432');
  assert.equal(b.procs.find((p) => p.pid === 4242)!.temps, 200_000_000);
  assert.equal(W.lireSortieWindows(sortieWindows().replace('FIN', ''), 1), undefined, 'coupée : rien');
  assert.equal(W.lireSortieWindows('', 1), undefined);
  assert.equal(W.genreCarteWindows('Carte Wi-Fi d\'essai'), 'wifi'); assert.equal(W.genreCarteWindows('vEthernet (WSL)'), 'conteneurs'); assert.equal(W.genreCarteWindows('Ethernet 2'), 'filaire');
  assert.equal(W.tempsProcesseur(86400 + 3723), '1-01:02:03'); assert.equal(C.secondes(W.tempsProcesseur(4000)), 4000);
  // Le script n'écrit que des lectures (aucune commande qui change la machine) et passe encodé.
  assert.doesNotMatch(W.SCRIPT_WINDOWS, /Stop-|Remove-|Set-|Invoke-|New-Item|Start-Process/);
  assert.equal(Buffer.from(W.ARGS_WINDOWS.at(-1)!, 'base64').toString('utf16le'), W.SCRIPT_WINDOWS);
});

test('Windows par le vrai chemin de health() : la place des disques tout de suite, les débits dès la 2e lecture, les processus', () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  try {
    const t = Date.now(), a = W.lireSortieWindows(sortieWindows(0), t)!, b = W.lireSortieWindows(sortieWindows(1), t + 5_000)!;
    const h1 = C.health(t, 'win32', C.VEILLE, a);
    assert.equal(h1.lu.fs, true); assert.deepEqual(h1.fs.map((f) => [f.mount, f.pct]), [['C:', 60], ['E:', 95]]);
    assert.equal(h1.lu.net, false, 'premier passage : pas de débit inventé'); assert.equal(h1.lu.io, false); assert.deepEqual(h1.net, []);
    assert.equal(h1.lu.procs, true); assert.equal(h1.procs.total, 3, 'le processus « inactif » (n° 0) n\'est pas compté'); assert.equal(h1.procs.running, undefined, 'actifs et endormis : non lus sous Windows');
    assert.equal(h1.lu.capteurs, false); assert.equal(h1.lu.load, false);
    const s1 = C.toSeries(h1); assert.equal(s1['eir.fs.c'], 60); assert.equal(s1['eir.fs.e'], 95); assert.ok(!('eir.net.rx' in s1));
    const h2 = C.health(t + 5_000, 'win32', C.VEILLE, b);
    assert.equal(h2.lu.net, true); assert.equal(h2.lu.io, true);
    assert.deepEqual(h2.net.map((n) => [n.name, n.kind, n.rx, n.tx]), [['Carte Ethernet d\'essai', 'filaire', 1_000_000, 200_000], ['Carte Wi-Fi d\'essai', 'wifi', 25_000, 0]], 'une carte jamais servie n\'est pas montrée');
    assert.equal(h2.net[0].speed, 1000);
    assert.deepEqual(h2.io.map((d) => [d.name, d.read, d.write, d.busy]), [['0 C:', 4_000_000, 2_000_000, 50]]);
    const p = h2.procsWin!.find((x) => x.pid === 4242)!;
    assert.equal(p.cpu, Math.round((10 / 5 / h2.cores) * 1000) / 10, 'entre deux lectures : 10 s de processeur en 5 s, par cœur');
    assert.equal(p.user, '', 'le compte n\'est pas lu : vide, jamais inventé'); assert.equal(p.time, '00:00:30');
    // La même lecture redonnée (gardée quelques secondes) : les débits restent ceux calculés, pas des zéros.
    const h3 = C.health(t + 6_000, 'win32', C.PAGE, b);
    assert.equal(h3.lu.net, true); assert.equal(h3.net[0].rx, 1_000_000);
    // Une lecture plus ancienne que la précédente (horloge qui recule) ne sert pas de départ aux débits.
    const vieux = W.lireSortieWindows(sortieWindows(2), t - 60_000)!;
    const h4 = C.health(t + 7_000, 'win32', C.VEILLE, vieux);
    assert.equal(h4.lu.net, false);
    // Sans lecture de Windows (PowerShell absent) : comme avant, rien d'inventé.
    C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
    const h5 = C.health(t, 'win32', C.VEILLE);
    assert.deepEqual([h5.lu.fs, h5.lu.net, h5.lu.procs], [false, false, false]);
  } finally { C.sourceSysteme(C.SYSTEME); }
});

test('le lecteur de Windows : une seule lecture à la fois, gardée 4 s, délai maximal, repos après un échec', async () => {
  const L = new W.LecteurWindows(), appels: Array<{ cmd: string; o?: { timeoutMs?: number } }> = [];
  let lente: (() => void) | undefined;
  const lancer = (cmd: string, _a: string[], o?: { timeoutMs?: number }) => { appels.push({ cmd, o }); return new Promise<{ code: number; out: string; err: string }>((ok) => { lente = () => ok({ code: 0, out: sortieWindows(), err: '' }); }); };
  const t = 1_000_000;
  const trois = [L.lire(lancer, t), L.lire(lancer, t + 1), L.lire(lancer, t + 2)];
  await new Promise((r) => setImmediate(r)); lente!();
  const [a, b, c] = await Promise.all(trois);
  assert.equal(L.lancements, 1, 'trois demandes pendant une lecture : une seule lecture'); assert.ok(a && a === b && b === c);
  assert.equal(appels[0].cmd, 'powershell'); assert.equal(appels[0].o?.timeoutMs, 12_000, 'délai maximal');
  assert.equal(await L.lire(lancer, t + 3_000), a, 'gardée 4 s'); assert.equal(L.lancements, 1);
  const recule = L.lire(lancer, t - 10_000); assert.equal(L.lancements, 2, 'heure qui recule : la lecture gardée n\'est plus fraîche'); lente!(); await recule;
  // Échec : rien pendant 30 s.
  const M = new W.LecteurWindows(); let n = 0;
  const panne = async () => { n++; return { code: 1, out: '', err: 'introuvable' }; };
  assert.equal(await M.lire(panne, t), undefined); assert.equal(await M.lire(panne, t + 5_000), undefined); assert.equal(n, 1, 'repos de 30 s');
  await M.lire(panne, t + 31_000); assert.equal(n, 2);
  const jette = async () => { throw new Error('x'); };
  assert.equal(await new W.LecteurWindows().lire(jette, t), undefined);
});

function monde(run: (cmd: string, args: string[]) => Promise<{ code: number; out: string; err: string }>, o: { now?: () => Date } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'eir-suite-'));
  const appels: string[][] = [];
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), { run: async (cmd, args) => { appels.push([cmd, ...args]); return run(cmd, args); }, fetch, notify: async () => {}, autonomy: () => 'equilibre', ...(o.now ? { now: o.now } : {}) });
  return { v, home, appels, fin: () => { v.stop(); rmSync(home, { recursive: true, force: true }); } };
}

test('l\'action « tableau » sous Windows (vrai chemin, sortie injectée) : disques, processus masqués, « Arrêter » par Windows, liens', async () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  let k = 0;
  const w = monde(async (cmd) => (cmd === 'powershell' ? { code: 0, out: sortieWindows(k++), err: '' } : { code: 0, out: '', err: '' }));
  try {
    await w.v.module('eir')!.watch!.run(w.v.ctx('eir'));
    const r = await w.v.act('eir', 'tableau', { tri: 'memoire' }); assert.notEqual(r.ok, false, r.text);
    const d = r.data as Record<string, any>;
    assert.deepEqual(d.fs.map((f: { mount: string; niveau: string }) => [f.mount, f.niveau]), [['C:', 'suivre'], ['E:', 'grave']]);
    assert.deepEqual(d.processus.liste.map((x: { pid: number }) => x.pid), [4242, 900, 77]); assert.equal(d.processus.arret, true);
    assert.doesNotMatch(JSON.stringify(d), /Zebre42abc/, 'la ligne de commande est masquée'); assert.match(JSON.stringify(d), /--password \*\*\*/);
    assert.equal(d.processus.liste[2].cmd, 'outil.exe', 'sans ligne de commande lisible : le nom du programme');
    assert.equal(d.capteurs, null); assert.equal(d.load, null); assert.equal(d.taches.total, 3);
    assert.match(d.phraseNonLus, /les disques/); assert.match(d.phraseNonLus, /capteurs/); assert.doesNotMatch(d.phraseNonLus, /disques[^.]*ne sont pas encore lus/);
    assert.ok(!w.appels.some((a) => a[0] === 'ps'), 'ps n\'est pas lancé sous Windows');
    assert.deepEqual(d.liens.map((l: { id: string }) => l.id), ['hermod', 'mimisbrunnr']); assert.ok(d.liens.every((l: { nom: string }) => l.nom));
    // Trois relectures en même temps (page ouverte deux fois) : PowerShell une seule fois de plus au plus.
    const avant = w.appels.filter((a) => a[0] === 'powershell').length;
    await Promise.all([w.v.act('eir', 'tableau', {}), w.v.act('eir', 'tableau', {}), w.v.act('eir', 'tableau', {})]);
    assert.ok(w.appels.filter((a) => a[0] === 'powershell').length - avant <= 1);
    // La vue et l'action « processus » : la même liste, masquée.
    const vue = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams());
    assert.doesNotMatch(JSON.stringify(vue), /Zebre42abc/);
    assert.ok(vue.sections.some((s) => s.kind === 'table' && s.title === 'Processus' && s.rows.length === 3));
    const ps = await w.v.act('eir', 'processus', { tri: 'memoire', n: 2 }); assert.match(ps.text, /^4242 · /); assert.doesNotMatch(ps.text, /Zebre42abc/);
    // « Arrêter » : la confirmation dit le programme (lu par Odin), et Windows le ferme sans le forcer.
    const a = eir.actions.find((x) => x.id === 'arreter_processus')!;
    assert.match(a.grave!({ pid: 900 })!, /arrêter le processus 900 : « C:\\Base\\base\.exe --password \*\*\* --port 5432 »$/);
    await a.run(w.v.ctx('eir'), { pid: 4242 });
    const tk = w.appels.find((x) => x[0] === 'taskkill')!; assert.deepEqual(tk, ['taskkill', '/PID', '4242']); assert.ok(!w.appels.some((x) => x.includes('/F')), 'jamais forcé');
  } finally { w.fin(); C.sourceSysteme(C.SYSTEME); }
});

/** Un faux poste : la sortie que donnerait la sonde par SSH, ou une panne. */
const SONDE_WEB = `---SYS\nLinux\nsrv-web-01\n6.8.0-45-generic\n---STAT\ncpu  1000 0 500 8000 100 0 0 0 0 0\ncpu  1100 0 550 8300 150 0 0 0 0 0\n---MEM\nMemTotal:        8000000 kB\nMemAvailable:    2000000 kB\nSwapTotal:       2000000 kB\nSwapFree:        1500000 kB\n---CHARGE\n0.52 0.40 0.31 1/312 4242\n---DUREE\n1036800.55 4000000.00\n---COEURS\n4\n---DISQUES\nFilesystem     1024-blocks      Used Available Capacity Mounted on\n/dev/sda1        100000000  61000000  39000000      61% /\n/dev/sdb1       1000000000 950000000  50000000      95% /srv/data\n---PS\n  PID USER     %CPU %MEM   RSS STAT     TIME COMMAND\n 4242 web      12.5  3.0 240000 Sl  01:02:03 /usr/bin/serveur --token Zebre42abc\n  900 db        2.0 20.0 1600000 Ss  00:10:00 /usr/sbin/base\n`;
/** Le passage lancé par « Suivre » (sans être attendu) est fini. */
async function finDuPassage(): Promise<void> { for (let i = 0; i < 100 && SUIVI.occupe; i++) await new Promise((r) => setTimeout(r, 20)); }
function fauxPoste(sortie: (id: string) => Promise<string>): (ctx: ModCtx, id: string) => Poste {
  return (_ctx, id) => ({ id, nom: id, local: false, has: async () => true, lire: async () => '', systeme: async () => 'linux', run: async () => ({ code: 0, out: await sortie(id), err: '' }) });
}

test('les postes suivis : le propriétaire seul allume le suivi ; mesures, courbes et alertes par poste ; un poste muet est dit « pas joignable » sans secret', async () => {
  let t = new Date('2026-12-01T10:00:20').getTime();
  const w = monde(async () => ({ code: 1, out: '', err: '' }), { now: () => new Date(t) });
  const web = saveMachine(w.home, { label: 'serveur-web', host: '203.0.113.10', user: 'root', password: 'Secret-Poste-9', via: 'ssh' });
  const muet = saveMachine(w.home, { host: '203.0.113.11', user: 'admin', password: 'Secret-Poste-8', via: 'ssh' });
  const nas = saveMachine(w.home, { label: 'nas', host: '203.0.113.12', user: 'admin', via: 'smb' });
  posteSuiviPour(fauxPoste(async (id) => { if (id === muet.id) throw new Error(`ssh: connect to host 203.0.113.11 port 22: Connection timed out (admin@203.0.113.11)`); return SONDE_WEB; }));
  SUIVI.etats.clear(); SUIVI.bientot();
  try {
    // Refusé côté serveur à tout autre que le propriétaire : un membre, une automatisation, une conversation marquée.
    for (const o of [{ qui: 'member' as const }, { auto: true }, { marque: true }]) {
      const r = await w.v.act('eir', 'suivre_poste', { machine: 'serveur-web' }, o); assert.equal(r.ok, false); assert.match(r.text, /seul le propriétaire/);
    }
    assert.deepEqual(postesSuivis(w.v.ctx('eir').settings), [], 'rien n\'a été rangé');
    assert.equal((await w.v.act('eir', 'suivre_poste', { machine: 'nas' })).ok, false, 'un poste joint par son partage de fichiers : refusé');
    assert.equal((await w.v.act('eir', 'suivre_poste', { machine: 'inconnu' })).ok, false);
    assert.match((await w.v.act('eir', 'suivre_poste', { machine: 'serveur-web' })).text, /serveur-web est suivi/);
    const r2 = await w.v.act('eir', 'suivre_poste', { machine: '203.0.113.11' }); assert.match(r2.text, /^Poste n° 2 est suivi/, 'un poste nommé par son adresse : jamais son adresse');
    assert.deepEqual(postesSuivis(w.v.ctx('eir').settings), [web.id, muet.id]);
    void nas;
    // Un passage (lancé ici à la main, comme la veille le fait toutes les minutes ; il ne relit qu'une fois toutes les 5 minutes).
    await finDuPassage(); SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir'));
    const d = (await w.v.act('eir', 'tableau', { suivi: web.id })).data as Record<string, any>;
    assert.equal(d.poste.etat, 'ok'); assert.equal(d.poste.frais, true); assert.equal(d.poste.nom, 'serveur-web');
    assert.equal(d.cpu.total, 30); assert.equal(d.cpu.niveau, 'ok'); assert.equal(d.mem.pct, 75); assert.equal(d.load.l1, 0.52);
    assert.deepEqual(d.fs.map((f: { mount: string; niveau: string }) => [f.mount, f.niveau]), [['/', 'suivre'], ['/srv/data', 'grave']]);
    assert.equal(d.processus.tri, 'memoire', 'tri automatique : la mémoire du poste passe 70 %'); assert.deepEqual(d.processus.liste.map((p: { pid: number }) => p.pid), [900, 4242]); assert.equal(d.processus.arret, false, 'pas de bouton « Arrêter » pour un autre poste');
    assert.equal(d.net, null); assert.equal(d.capteurs, null);
    const tout = JSON.stringify(d); assert.doesNotMatch(tout, /Zebre42abc|203\.0\.113|Secret-Poste|srv-web-01/, 'ni secret, ni adresse, ni nom d\'hôte lu');
    // Le poste muet : « pas joignable », aucun chiffre, raison sans adresse ni compte.
    const m = (await w.v.act('eir', 'tableau', { suivi: muet.id })).data as Record<string, any>;
    assert.equal(m.poste.etat, 'injoignable'); assert.equal(m.cpu, null); assert.equal(m.fs, null); assert.ok(m.poste.injoignableDepuis > 0);
    assert.match(m.poste.raison, /ne répond pas/); assert.doesNotMatch(JSON.stringify(m), /203\.0\.113|admin|Secret/);
    // Les alertes par poste.
    const al = w.v.alerts({ module: 'eir' });
    assert.ok(al.some((a) => /^serveur-web : disque \/srv\/data plein à 95 %/.test(a.title)), JSON.stringify(al.map((a) => a.title)));
    assert.ok(al.some((a) => a.title === 'Poste n° 2 ne répond plus'));
    assert.doesNotMatch(JSON.stringify(al), /203\.0\.113|admin@|Secret-Poste/, 'aucun secret dans les alertes');
    // La page : le bloc « Postes suivis » de la machine d'Odin.
    const loc = (await w.v.act('eir', 'tableau', {})).data as { suivi: { postes: Array<{ id: string; etat: string; nom: string }>; proposables: unknown[] } };
    assert.deepEqual(loc.suivi.postes.map((p) => [p.nom, p.etat]), [['serveur-web', 'ok'], ['Poste n° 2', 'injoignable']]);
    assert.deepEqual(loc.suivi.proposables, [], 'le NAS (partage de fichiers) n\'est pas proposé');
    assert.doesNotMatch(JSON.stringify(loc.suivi), /203\.0\.113/);
    // Courbes par poste : un deuxième passage 5 minutes plus tard.
    t += 5 * 60_000; await finDuPassage(); SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir')); w.v.metrics.flush();
    const c = await w.v.act('eir', 'courbes', { periode: '1h', suivi: web.id }); assert.notEqual(c.ok, false, c.text);
    // (l'action prend l'heure du moment ; l'essai a son horloge : la même fonction, à l'heure de l'essai)
    const cp = courbes('1h', t + 60_000, `eir.poste.${web.id}.`), proc = cp.courbes.find((x) => x.titre === 'Processeur')!;
    assert.equal(proc.series[0].points.filter((x) => x !== null).length, 2); assert.ok(cp.courbes.some((x) => x.titre === 'Disques (place)'));
    assert.deepEqual(cp.courbes.find((x) => x.titre === 'Disques (place)')!.series.map((x) => x.nom), ['/', '/srv/data']);
    assert.ok(!courbes('1h', t + 60_000).courbes.some((x) => x.series.some((y) => y.points.some((v) => v === 30))), 'les courbes de la machine d\'Odin ne mêlent pas celles du poste');
    assert.equal((await w.v.act('eir', 'courbes', { periode: '1h', suivi: 'm_inconnu' })).ok, false);
    // Arrêter le suivi.
    assert.match((await w.v.act('eir', 'suivre_poste', { machine: 'serveur-web', suivre: false })).text, /n'est plus suivi/);
    assert.equal((await w.v.act('eir', 'tableau', { suivi: web.id })).ok, false, 'un poste non suivi : la page le lit à la demande, comme avant');
    assert.ok(!SUIVI.etats.has(web.id));
  } finally { posteSuiviPour(); SUIVI.etats.clear(); w.fin(); }
});

test('le suivi : un poste lent ne bloque ni les autres ni la veille ; un seul passage à la fois ; l\'horloge fausse ne trompe pas', async () => {
  const S = new Suivi(), lus: string[] = [];
  const ctx = { settings: { suivis: ['m_rapide', 'm_lent'] } };
  const lire = (id: string) => { lus.push(id); return id === 'm_lent' ? new Promise<never>(() => {}) : Promise.resolve({ nom: 'rapide', releve: { systeme: 'Linux', noyau: '', allumeDepuis: 1, coeurs: 2, cpu: 5, charge: [0.1, 0.1, 0.1], disques: [] } }); };
  let t = 1_000_000;
  const debut = Date.now();
  const p1 = S.passage(ctx, () => t, lire, () => {}, 150), p2 = S.passage(ctx, () => t, lire, () => {}, 150);
  assert.equal(S.etats.get('m_rapide')?.etat, 'attente');
  await Promise.all([p1, p2]);
  assert.ok(Date.now() - debut < 2_000, 'le poste lent est coupé par son délai');
  assert.deepEqual(lus.sort(), ['m_lent', 'm_rapide'], 'deux appels en même temps : un seul passage');
  assert.equal(S.etats.get('m_rapide')!.etat, 'ok'); assert.equal(S.etats.get('m_lent')!.etat, 'injoignable'); assert.match(S.etats.get('m_lent')!.raison!, /ne répond pas/);
  // Le passage suivant n'est dû que 5 minutes plus tard ; une heure qui recule le rend dû (rien ne reste bloqué).
  assert.equal(S.du(t + 60_000), false); assert.equal(S.du(t + 5 * 60_000), true); assert.equal(S.du(t - 3_600_000), true);
  // Fraîcheur : une heure de relevé « dans le futur » (horloge qui a reculé) ou trop vieille n'est pas montrée comme neuve.
  const e = S.etats.get('m_rapide')!;
  assert.equal(frais(e, t + 1), true); assert.equal(frais(e, t - 60_000), false); assert.equal(frais(e, t + FRAICHEUR + 1), false);
  // Un poste retiré du suivi pendant la lecture : rien n'en reste.
  ctx.settings.suivis = []; t += 10 * 60_000; await S.passage(ctx, () => t, lire, () => {}, 150); assert.equal(S.etats.size, 0);
  for (const [m, r] of [['ssh: connect to host 203.0.113.9 port 22: Connection refused', /SSH est fermé/], ['réponse vide', /n'a pas répondu/], ['serveur-web refuse ce compte (utilisateur ou mot de passe)', /refuse le compte/], ['délai dépassé', /ne répond pas/]] as const) {
    assert.match(raisonSansSecret(m), r); assert.doesNotMatch(raisonSansSecret(m), /203|serveur-web/);
  }
});

test('la veille de la machine d\'Odin n\'attend pas un poste suivi lent', async () => {
  const w = monde(async () => ({ code: 1, out: '', err: '' }));
  const lent = saveMachine(w.home, { label: 'lent', host: '203.0.113.20', user: 'root', via: 'ssh' });
  let fini = false;
  posteSuiviPour(fauxPoste(() => new Promise((ok) => setTimeout(() => { fini = true; ok(SONDE_WEB); }, 1_500))));
  SUIVI.etats.clear();
  try {
    w.v.ctx('eir').saveSettings({ suivis: [lent.id] }); SUIVI.bientot();
    const d = Date.now(); await w.v.module('eir')!.watch!.run(w.v.ctx('eir'));
    assert.ok(Date.now() - d < 1_000, 'la veille a fini sans attendre le poste'); assert.equal(fini, false);
    await new Promise((r) => setTimeout(r, 1_700)); assert.equal(SUIVI.etats.get(lent.id)?.etat, 'ok', 'le poste est lu ensuite');
  } finally { posteSuiviPour(); SUIVI.etats.clear(); w.fin(); }
});

// ---- Relecture du lot : un essai par correction ----
test('relecture : une sortie abîmée de Windows ne donne jamais un chiffre (virgule, champ vide, place libre plus grande que le disque)', () => {
  const l = (...c: Array<string | number>) => c.join('\t');
  const b = W.lireSortieWindows([l('D', 'C:', 'NTFS', '12,5', 100), l('D', 'D:', 'NTFS', 500 * G, ''), l('D', 'E:', 'NTFS', 100, 200), l('D', 'F:', 'NTFS', 500 * G, 100 * G),
    l('N', 'Connexion réseau sans fil', '1,5', 10, 0, 0), l('N', 'Carte câblée', 10, '', 0, 0), l('N', 'Connexion réseau filaire é', 10, 20, 0, 0),
    l('I', '0 C:', 1, 2, '', 4), 'FIN'].join('\n'), 1)!;
  assert.deepEqual(b.disques.map((d) => d.mount), ['F:'], 'seul le disque bien écrit');
  assert.deepEqual(b.reseau.map((d) => d.name), ['Connexion réseau filaire é'], 'les noms avec accents restent entiers');
  assert.deepEqual(b.io, []);
  assert.equal(W.genreCarteWindows('Adaptateur Tunnel d\'essai'), 'vpn', 'un tunnel est reconnu par le mot « tunnel », sans nom de logiciel');
});

test('relecture : l\'action « etat » sous Windows ne rend pas les lignes de commande en clair', async () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  let k = 0;
  const w = monde(async (cmd) => (cmd === 'powershell' ? { code: 0, out: sortieWindows(k++), err: '' } : { code: 0, out: '', err: '' }));
  try {
    await w.v.module('eir')!.watch!.run(w.v.ctx('eir'));
    // Premier passage : le réseau de Windows se mesure entre deux lectures ; la vue (écran de la maison) ne dit pas « non lu ».
    const vue = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams());
    assert.equal(vue.kpis?.find((x) => x.label === 'Réseau')?.value, 'mesure en cours');
    const r = await w.v.act('eir', 'etat', {}); assert.notEqual(r.ok, false, r.text);
    const tout = JSON.stringify(r);
    assert.doesNotMatch(tout, /Zebre42abc/, 'aucun mot de passe d\'une ligne de commande'); assert.ok(!('procsWin' in (r.data as object)));
    assert.match(tout, /"mount":"C:"/, 'le reste du relevé est là');
  } finally { w.fin(); C.sourceSysteme(C.SYSTEME); }
});

test('relecture : « Arrêter » sous Windows refuse un processus absent de la lecture d\'Odin et le cœur de Windows', async () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  const w = monde(async () => ({ code: 0, out: '', err: '' }));
  const l = (...c: Array<string | number>) => c.join('\t');
  try {
    W.LECTEUR_WINDOWS.dernier = W.lireSortieWindows([l('P', 4, 'System', 0, 0, 1, 1, 1, 8, 0, ''), l('P', 640, 'csrss.exe', 0, 0, 1, 1, 1, 13, 0, ''), l('P', 4242, 'transcodeur.exe', 0, 0, 1, 1, 1, 8, 0, 'C:\\Outils\\transcodeur.exe'), 'FIN'].join('\n'), Date.now());
    const a = eir.actions.find((x) => x.id === 'arreter_processus')!, ctx = w.v.ctx('eir');
    await assert.rejects(async () => a.run(ctx, { pid: 5555 }), /dernière lecture/);
    await assert.rejects(async () => a.run(ctx, { pid: 640 }), /cœur de Windows/);
    await assert.rejects(async () => a.run(ctx, { pid: 4 }), /cœur de Windows/);
    assert.ok(!w.appels.some((x) => x[0] === 'taskkill'), 'rien n\'est lancé');
    await a.run(ctx, { pid: 4242 }); assert.deepEqual(w.appels.find((x) => x[0] === 'taskkill'), ['taskkill', '/PID', '4242']);
  } finally { W.LECTEUR_WINDOWS.oublier(); w.fin(); C.sourceSysteme(C.SYSTEME); }
});

test('relecture : le lien « Administrer la machine » ne propose que les applis actives auxquelles la personne a droit', async () => {
  const { setVerificateur, auNomDe } = await import('../src/valhalla/sso/acces.ts');
  const { ecrireActivation } = await import('../src/valhalla/activation.ts');
  const w = monde(async () => ({ code: 1, out: '', err: '' }));
  try {
    const liens = async () => ((await w.v.act('eir', 'tableau', {})).data as { liens: Array<{ id: string }> }).liens.map((x) => x.id);
    assert.deepEqual(await liens(), ['hermod', 'mimisbrunnr']);
    // Un membre qui a droit à Hygie mais pas à Satellites : pas de lien vers Satellites.
    setVerificateur((id) => (id === 'hermod' ? 'pas le droit' : undefined));
    assert.deepEqual(await auNomDe({ login: 'membre', name: 'Membre', groups: [] }, liens), ['mimisbrunnr']);
    setVerificateur(() => undefined);
    // Chroniques désactivée : pas de lien vers elle.
    ecrireActivation(w.home, { version: 1, defaut: 'active', exceptions: ['mimisbrunnr'] });
    assert.deepEqual(await liens(), ['hermod']);
  } finally { w.fin(); }
});

test('relecture : la vue lue sans session (écran de la maison) ne dit rien des postes suivis ; un poste retiré du coffre ne lève pas d\'alerte', async () => {
  const { removeMachine } = await import('../src/machines/access.ts');
  const w = monde(async () => ({ code: 1, out: '', err: '' }));
  const web = saveMachine(w.home, { label: 'serveur-web', host: '203.0.113.10', user: 'root', password: 'Secret-Poste-9', via: 'ssh' });
  const parti = saveMachine(w.home, { label: 'poste-parti', host: '203.0.113.14', user: 'root', via: 'ssh' });
  posteSuiviPour(fauxPoste(async () => SONDE_WEB)); SUIVI.etats.clear(); SUIVI.bientot();
  // Ce que lit l'écran de la maison : les chiffres et les sections de la vue, sans paramètre.
  const maison = async () => { const vu = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams()); return { titres: vu.sections.map((s) => s.title), texte: JSON.stringify({ k: vu.kpis, s: vu.sections, side: vu.side }) }; };
  try {
    const avant = await maison();
    await w.v.act('eir', 'suivre_poste', { machine: 'serveur-web' }); await w.v.act('eir', 'suivre_poste', { machine: 'poste-parti' });
    await finDuPassage(); SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir'));
    assert.equal(SUIVI.etats.get(web.id)?.etat, 'ok');
    const apres = await maison();
    assert.deepEqual(apres.titres, avant.titres, 'les mêmes sections qu\'avant le suivi');
    assert.doesNotMatch(apres.texte, /serveur-web|poste-parti|203\.0\.113|srv\/data|Zebre42abc|Postes suivis/, 'aucun nom, adresse ni mesure d\'un poste suivi');
    // Retiré du coffre : il n'est plus lu, et aucune alerte « ne répond plus » ne part pour lui.
    removeMachine(w.home, parti.id); SUIVI.etats.delete(parti.id);
    SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir'));
    assert.equal(SUIVI.etats.get(parti.id)?.etat, 'injoignable');
    assert.ok(!w.v.alerts({ module: 'eir' }).some((a) => /ne répond plus/.test(a.title)), JSON.stringify(w.v.alerts({ module: 'eir' }).map((a) => a.title)));
  } finally { posteSuiviPour(); SUIVI.etats.clear(); w.fin(); }
});

test('relecture : un poste qui monte 40 dossiers ne crée que 24 disques (séries et alertes bornées)', async () => {
  const w = monde(async () => ({ code: 1, out: '', err: '' }));
  const gros = saveMachine(w.home, { label: 'gros', host: '203.0.113.15', user: 'root', via: 'ssh' });
  const df = Array.from({ length: 40 }, (_, i) => `/dev/sd${i} ${1000000 + i} 990000 ${10000 + i} 99% /montage/${i}`).join('\n');
  posteSuiviPour(fauxPoste(async () => SONDE_WEB.replace(/---DISQUES\n[^]*?---PS/, `---DISQUES\nFilesystem 1024-blocks Used Available Capacity Mounted on\n${df}\n---PS`)));
  SUIVI.etats.clear(); SUIVI.bientot();
  try {
    await w.v.act('eir', 'suivre_poste', { machine: 'gros' }); await finDuPassage(); SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir'));
    const d = (await w.v.act('eir', 'tableau', { suivi: gros.id })).data as { fs: unknown[] };
    assert.equal(d.fs.length, 24);
    assert.ok(w.v.alerts({ module: 'eir' }).filter((a) => /disque/.test(a.title)).length <= 24);
  } finally { posteSuiviPour(); SUIVI.etats.clear(); w.fin(); }
});

test('la page de Hygie : aucun raccourci clavier ; aucun nom de logiciel d\'origine dans les fichiers neufs', () => {
  const page = readFileSync(new URL('../src/web/pages/eir.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /keydown|keyup|keypress|accesskey/i, 'aucun écouteur de touche (sa réponse du 01/12)');
  assert.match(page, /OdinApps\?\.app\?\.\(l\.id\)/, 'le lien ouvre l\'appli d\'administration');
  // Relecture : « Arrêter » reste à l'écran quand le tableau défile de côté ; la commande se coupe à trois lignes (vu à 390 et 1280 px).
  assert.match(page, /\.hy-t \.stop\{position:sticky;right:0/); assert.match(page, /el\('td', \{ class: 'stop' \}, stop\)/); assert.match(page, /-webkit-line-clamp:3/);
  const noms = SIMILAIRES.eir ?? []; assert.ok(noms.length > 0);
  const interdit = new RegExp('\\b(?:' + noms.map((n) => n.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('|') + ')\\b', 'i');
  for (const f of ['../src/valhalla/eir/windows.ts', '../src/valhalla/eir/suivi.ts', '../src/web/pages/eir.js']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), interdit, f);
});
