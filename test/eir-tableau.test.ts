// Hygie, le tableau de la machine : ce qui n'est pas lu n'est jamais un zéro (hors de Linux, et au premier passage),
// les processus avec toutes leurs colonnes et leurs tris, les courbes gardées (avec leurs trous), les secrets des lignes
// de commande masqués. La branche Linux passe par le VRAI chemin (`health()`, l'action `tableau`) sur n'importe quelle
// machine : les fichiers de /proc et /sys sont donnés par l'essai (`sourceSysteme`), `ps` par le lanceur de l'essai.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as C from '../src/valhalla/eir/collect.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules } from '../src/valhalla/odin.ts';
import { courbes, eir, masquerLigne } from '../src/valhalla/modules/eir.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { SIMILAIRES } from '../src/valhalla/names.ts';

const PS = '  PID USER %CPU %MEM VSZ RSS NLWP NI STAT TIME COMMAND\n'
  + ' 4242 awa 182.0 12.1 3000000 1990000 14 0 Rl 1-01:02:03 /usr/bin/transcodeur -i film.mkv\n'
  + '  900 root 2.0 40.5 9000000 8000000 3 -5 Ss 00:10:00 /usr/sbin/base --token Zebre42abc\n'
  + '    7 root 0.0 0.0 0 0 1 - I 00:00:00 [kworker/0:1]\n';
const G = 1024 ** 3;

/** Une machine Linux d'essai : ses fichiers de /proc et /sys, et un compteur du processeur qui avance à chaque lecture. */
function linuxEssai(systeme = 'linux'): C.SourceSysteme & { lectures: number } {
  let n = 0;
  const statLu = () => (n++ % 2 === 0 ? 'cpu  100 0 100 800 0 0 0 0\ncpu0 100 0 100 800 0 0 0 0\n' : 'cpu  160 0 140 860 40 0 0 0\ncpu0 160 0 140 860 40 0 0 0\n');
  const F: Record<string, string> = {
    '/proc/meminfo': 'MemTotal: 16000000 kB\nMemAvailable: 4000000 kB\nBuffers: 100 kB\nCached: 2000000 kB\nSwapTotal: 2000000 kB\nSwapFree: 1500000 kB\n',
    '/proc/loadavg': '0.50 0.40 0.30 1/200 999\n',
    '/proc/net/dev': 'Inter-|\n face |\n    lo: 1 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0\n  eth0: 1000 10 0 0 0 0 0 0 500 5 0 0 0 0 0 0\n',
    '/proc/diskstats': '   8       0 sda 100 0 2000 0 50 0 4000 0 0 300 0\n',
    '/proc/mounts': '/dev/sda1 / ext4 rw,relatime 0 0\n',
    '/proc/mdstat': '', '/proc/net/wireless': '', '/proc/net/tcp': '  sl  local rem st\n 0: A:1 B:2 01 x\n', '/proc/net/tcp6': '',
    '/etc/os-release': 'PRETTY_NAME="Linux d\'essai"\n',
    '/sys/class/hwmon/hwmon0/name': 'coretemp', '/sys/class/hwmon/hwmon0/temp1_input': '68000', '/sys/class/hwmon/hwmon0/temp1_crit': '100000', '/sys/class/hwmon/hwmon0/temp1_label': 'Package id 0',
    '/proc/1/stat': `1 (init) S ${'0 '.repeat(16)}3 0`, '/proc/2/stat': `2 (base) R ${'0 '.repeat(16)}5 0`,
    '/proc/31/cmdline': 'mysqld\0--password\0Zebre42abc\0--port\x005432\0', '/proc/31/status': 'Name:\tmysqld\nUid:\t999\t999\t999\t999\n',
    '/etc/passwd': 'root:x:0:0::/root:/bin/sh\ndb:x:999:999::/:/bin/false\n',
  };
  const D: Record<string, string[]> = { '/sys/class/hwmon': ['hwmon0'], '/sys/class/hwmon/hwmon0': ['name', 'temp1_input', 'temp1_crit', 'temp1_label'], '/proc': ['1', '2', 'net'], '/sys/class/power_supply': [] };
  return {
    get lectures() { return n; },
    systeme,
    lire: (f) => (f === '/proc/stat' ? statLu() : F[f] ?? ''),
    liste: (d) => D[d] ?? [],
    existe: (f) => f in F || f in D,
    place: (m) => (m === '/' ? { size: 100 * G, free: 40 * G } : undefined),
  };
}

test('le processeur et la mémoire hors de Linux : lus par Node ; le reste non lu, rien de rangé à sa place', async () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  try {
    C.health(Date.now(), 'win32'); await new Promise((r) => setTimeout(r, 250));
    const h = C.health(Date.now(), 'win32');
    assert.equal(h.systeme, 'win32');
    assert.deepEqual({ load: h.lu.load, swap: h.lu.swap, net: h.lu.net, io: h.lu.io, fs: h.lu.fs, capteurs: h.lu.capteurs, procs: h.lu.procs, tcp: h.lu.tcp, detail: h.lu.detailCpu }, { load: false, swap: false, net: false, io: false, fs: false, capteurs: false, procs: false, tcp: false, detail: false });
    assert.equal(h.lu.mem, true); assert.ok(h.mem.available > 0 && h.mem.used < h.mem.total, 'la mémoire libre vient de Node, pas d\'un zéro');
    assert.equal(h.cpu.perCore.length, h.lu.cpu ? h.cores : 0);
    const s = C.toSeries(h);
    for (const k of ['eir.load1', 'eir.load5', 'eir.load15', 'eir.swap', 'eir.procs', 'eir.tcp', 'eir.net.rx', 'eir.cpu.iowait']) assert.ok(!(k in s), `${k} n'est pas lu : pas rangé`);
    assert.ok('eir.mem' in s); assert.equal('eir.cpu' in s, h.lu.cpu);
    const m = C.statDeNode([{ times: { user: 10, nice: 0, sys: 5, idle: 85, irq: 0 } }, { times: { user: 30, nice: 0, sys: 10, idle: 60, irq: 0 } }]);
    assert.deepEqual(m.get('cpu'), { user: 40, nice: 0, system: 15, idle: 145, iowait: 0, irq: 0, softirq: 0, steal: 0 }); assert.ok(m.has('cpu1'));
    assert.equal(C.statDeNode([]).size, 0);
  } finally { C.sourceSysteme(C.SYSTEME); }
});

test('Linux, par le vrai chemin de health() : le premier passage n\'a pas de processeur, le second le calcule ; tout le reste est lu', () => {
  const s = linuxEssai(); C.sourceSysteme(s);
  try {
    const t = Date.now(), a = C.health(t, 'linux');
    assert.equal(a.lu.cpu, false, 'premier passage : pas de relevé précédent'); assert.ok(!('eir.cpu' in C.toSeries(a)), 'aucun 0 % rangé');
    assert.ok(!('eir.net.rx' in C.toSeries(a)), 'aucun débit 0 rangé au premier passage');
    const b = C.health(t + 60_000, 'linux');
    assert.equal(b.lu.cpu, true); assert.equal(b.cpu.total, 50); assert.equal(b.cpu.iowait, 20);
    assert.deepEqual(b.load, [0.5, 0.4, 0.3]); assert.equal(b.mem.used, 12_000_000 * 1024);
    assert.deepEqual(b.fs.map((f) => [f.mount, f.pct]), [['/', 60]]);
    assert.deepEqual(b.sensors.map((x) => [x.label, x.value, x.crit]), [['Package id 0', 68, 100]]);
    assert.deepEqual(b.procs, { total: 2, running: 1, sleeping: 1, threads: 8 });
    assert.ok(Object.values(b.lu).every(Boolean), JSON.stringify(b.lu));
    const ser = C.toSeries(b);
    assert.equal(ser['eir.cpu'], 50); assert.equal(ser['eir.load1'], 0.5); assert.equal(ser['eir.fs.racine'], 60); assert.equal(ser['eir.swap'], 25);
  } finally { C.sourceSysteme(C.SYSTEME); }
});

test('la veille garde sa fenêtre d\'une minute : la page a ses propres relevés', () => {
  C.sourceSysteme(linuxEssai());
  try {
    const t = Date.now();
    C.health(t, 'linux'); C.health(t + 60_000, 'linux');
    const veille = C.VEILLE.prev!.at;
    // La page relit 5 s plus tard : elle part du relevé de la veille, sans le changer.
    const p1 = C.health(t + 65_000, 'linux', C.PAGE);
    assert.equal(p1.lu.cpu, true, 'la page a un processeur dès sa première lecture');
    assert.equal(C.VEILLE.prev!.at, veille, 'le relevé de la veille est intact');
    C.health(t + 70_000, 'linux', C.PAGE);
    assert.equal(C.PAGE.prev!.at, t + 70_000); assert.equal(C.VEILLE.prev!.at, veille);
    C.health(t + 120_000, 'linux');
    assert.equal(C.VEILLE.prev!.at, t + 120_000, 'la veille avance de minute en minute');
  } finally { C.sourceSysteme(C.SYSTEME); }
});

test('les processus : toutes les colonnes, et les tris (auto, processeur, mémoire, nom, temps)', () => {
  const l = C.parsePsLarge(PS);
  assert.equal(l.length, 3);
  assert.deepEqual(l[0], { pid: 4242, user: 'awa', cpu: 182, mem: 12.1, virt: 3000000 * 1024, rss: 1990000 * 1024, threads: 14, nice: 0, state: 'Rl', time: '1-01:02:03', cmd: '/usr/bin/transcodeur -i film.mkv' });
  assert.equal(l[2].nice, undefined, 'un « - » reste non lu');
  assert.equal(C.secondes('1-01:02:03'), 86400 + 3723); assert.equal(C.secondes('03:04'), 184);
  assert.deepEqual(C.trierProcs(l, 'processeur', 10, 10).procs.map((x) => x.pid), [4242, 900, 7]);
  assert.deepEqual(C.trierProcs(l, 'memoire', 10, 10).procs.map((x) => x.pid), [900, 4242, 7]);
  assert.deepEqual(C.trierProcs(l, 'nom', 10, 10).procs.map((x) => x.pid), [7, 4242, 900]);
  assert.deepEqual(C.trierProcs(l, 'temps', 10, 10).procs.map((x) => x.pid), [4242, 900, 7]);
  assert.equal(C.trierProcs(l, 'auto', 20, 85).tri, 'memoire', 'mémoire au-delà de 70 % et plus haute que le processeur');
  assert.equal(C.trierProcs(l, 'auto', 90, 85).tri, 'processeur');
  assert.equal(C.trierProcs(l, 'auto', undefined, undefined).tri, 'processeur');
});

function monde(psOut: string) {
  const home = mkdtempSync(join(tmpdir(), 'eir-tab-'));
  const appels: string[][] = [];
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), { run: async (cmd, args) => { appels.push([cmd, ...args]); return { code: cmd === 'ps' ? 0 : 1, out: cmd === 'ps' ? psOut : '', err: '' }; }, fetch, notify: async () => {}, autonomy: () => 'equilibre' });
  return { v, appels, fin: () => { v.stop(); rmSync(home, { recursive: true, force: true }); } };
}

test('l\'action « tableau » sous Linux (vrai chemin) : chaque valeur avec son niveau, les processus triés et masqués', async () => {
  C.sourceSysteme(linuxEssai());
  const w = monde(PS);
  try {
    // Deux passages de la veille : le processeur se mesure entre deux lectures.
    await w.v.module('eir')!.watch!.run(w.v.ctx('eir')); await w.v.module('eir')!.watch!.run(w.v.ctx('eir'));
    const r = await w.v.act('eir', 'tableau', { tri: 'memoire' }); assert.notEqual(r.ok, false, r.text);
    const d = r.data as Record<string, any>;
    assert.equal(d.systeme, 'linux');
    assert.equal(d.cpu.total, 50); assert.equal(d.cpu.niveau, 'suivre'); assert.equal(d.cpu.iowait, 20); assert.equal(d.cpu.niveauAttente, 'attention');
    assert.equal(d.mem.pct, 75); assert.equal(d.mem.niveau, 'attention'); assert.equal(d.swap.pct, 25);
    assert.deepEqual([d.load.l1, d.load.l5, d.load.l15], [0.5, 0.4, 0.3]);
    assert.deepEqual(d.fs.map((f: { mount: string; niveau: string }) => [f.mount, f.niveau]), [['/', 'suivre']]);
    assert.equal(d.capteurs[0].niveau, 'suivre'); assert.equal(d.taches.total, 2); assert.equal(d.tcp.etablies, 1);
    assert.equal(d.processus.tri, 'memoire'); assert.deepEqual(d.processus.liste.map((x: { pid: number }) => x.pid), [900, 4242, 7]);
    assert.ok(w.appels.some((a) => a[0] === 'ps' && a.includes(C.PS_LARGE)), 'ps avec toutes les colonnes');
    assert.doesNotMatch(JSON.stringify(d), /Zebre42abc/, 'le jeton de la ligne de commande est masqué');
    assert.deepEqual(d.seuils.cpu, { suivre: 50, attention: 70, grave: 90 });
    // Un tri inconnu : le tri automatique, sans erreur.
    assert.equal(((await w.v.act('eir', 'tableau', { tri: '../x' })).data as { processus: { demande: string } }).processus.demande, 'auto');
  } finally { w.fin(); C.sourceSysteme(C.SYSTEME); }
});

test('l\'action « tableau » sous Windows : ce qui n\'est pas lu est null, ps n\'est pas lancé, la page générique le dit', async () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  const w = monde(PS);
  try {
    await w.v.module('eir')!.watch!.run(w.v.ctx('eir'));
    const d = (await w.v.act('eir', 'tableau', {})).data as Record<string, any>;
    for (const k of ['load', 'swap', 'net', 'io', 'fs', 'capteurs', 'taches', 'tcp']) assert.equal(d[k], null, `${k} non lu`);
    assert.equal(d.processus.liste, null); assert.ok(!w.appels.some((a) => a[0] === 'ps'), 'ps n\'est pas lancé là où il ne se lit pas');
    assert.match(d.nonLu, /sous Windows/);
    assert.ok(d.mem && d.mem.pct > 0 && d.mem.pct < 100 && typeof d.mem.niveau === 'string');
    const vue = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams());
    assert.match(vue.kpis!.find((k) => k.label.startsWith('Charge'))!.value, /^non lu/);
    assert.ok(vue.sections.some((s) => s.kind === 'text' && /pas encore lus/.test(s.text)));
    const etat = await w.v.act('eir', 'etat'); assert.match(etat.text, /charge non lue/); assert.doesNotMatch(etat.text, /Mémoire 0 /);
  } finally { w.fin(); C.sourceSysteme(C.SYSTEME); }
});

test('les courbes : l\'heure de chaque instant, null pour un instant sans relevé (aucun trait à travers un trou)', async () => {
  let t = new Date('2026-11-30T10:00:20').getTime();
  const home = mkdtempSync(join(tmpdir(), 'eir-courbes-'));
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), { run: async () => ({ code: 1, out: '', err: '' }), fetch, notify: async () => {}, now: () => new Date(t) });
  try {
    const debut = t;
    for (let i = 0; i < 5; i++) { v.metrics.put({ 'eir.cpu': 10 + i, ...(i >= 2 ? { 'eir.cpu.iowait': 1 } : {}), 'eir.mem': 50, 'eir.fs.racine': 40 + i }); t += 60_000; }
    t += 10 * 60_000; // Odin éteint dix minutes
    for (let i = 0; i < 2; i++) { v.metrics.put({ 'eir.cpu': 30 }); t += 60_000; }
    v.metrics.flush();
    const r = courbes('1h', t), c = r.courbes;
    assert.equal(r.a, t); assert.equal(r.de, t - 3600_000);
    const proc = c.find((x) => x.titre === 'Processeur')!;
    // Une case par minute sur l'heure, chacune avec son heure.
    assert.ok(proc.t.length >= 60 && proc.t.length <= 61); assert.ok(proc.t.every((x, i) => i === 0 || x - proc.t[i - 1] === 60_000));
    const cpu = proc.series.find((s) => s.nom === 'Processeur')!.points, case_ = (x: number) => proc.t.indexOf(Math.floor(x / 60_000) * 60_000);
    assert.deepEqual([0, 1, 2, 3, 4].map((i) => cpu[case_(debut + i * 60_000)]), [10, 11, 12, 13, 14]);
    assert.equal(cpu[case_(debut + 5 * 60_000)], null, 'le trou (Odin éteint) vaut null');
    assert.equal(cpu[case_(debut + 15 * 60_000)], 30);
    assert.equal(cpu.filter((x) => x !== null).length, 7, 'aucune valeur inventée');
    const iow = proc.series.find((s) => s.nom === 'Attente disque')!.points;
    assert.equal(iow[case_(debut)], null, "l'attente disque n'était pas rangée à la première minute");
    const mem = c.find((x) => x.titre === 'Mémoire')!;
    assert.equal(mem.series.length, 1, "l'échange jamais rangé : pas de courbe à zéro");
    assert.ok(!c.some((x) => x.titre === 'Charge' || x.titre === 'Réseau'), "ce qui n'est pas rangé n'est pas dessiné");
    assert.equal(courbes('1h', t + 5 * 3600_000).courbes.length, 0, 'plus rien sur la dernière heure');
    assert.equal(((await v.act('eir', 'courbes', { periode: 'toujours' })).data as { periode: string }).periode, '24h', 'période inconnue : 24 h');
  } finally { v.stop(); rmSync(home, { recursive: true, force: true }); }
});

test('la page et le code de Hygie : aucun nom de logiciel d\'origine hors des champs prévus', () => {
  // Les noms viennent de « Alternative à » (SIMILAIRES) : jamais écrits ici.
  const noms = SIMILAIRES.eir ?? []; assert.ok(noms.length > 0);
  const echappe = (n: string) => n.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'), choix = noms.map(echappe).join('|');
  const interdit = new RegExp('\\b(?:' + choix + ')\\b', 'i');
  for (const f of ['../src/web/pages/eir.js', '../src/valhalla/eir/collect.ts']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), interdit, f);
  const mod = readFileSync(new URL('../src/valhalla/modules/eir.ts', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(from|upstream|words):/.test(l));
  assert.ok(!mod.some((l) => interdit.test(l)), 'eir.ts');
});

test('les secrets d\'une ligne de commande : collés par « = » ou séparés par une espace, masqués partout', async () => {
  for (const [ligne, attendu] of [
    ['app --token abc123', 'app --token ***'], ['app --password abc123 --port 1', 'app --password *** --port 1'], ['app -password abc', 'app -password ***'],
    ['app --passwd x', 'app --passwd ***'], ['app --pass x', 'app --pass ***'], ['app --pwd x', 'app --pwd ***'], ['app --secret x', 'app --secret ***'],
    ['app --key x', 'app --key ***'], ['app --apikey x', 'app --apikey ***'], ['app --api-key x', 'app --api-key ***'], ['app --auth x', 'app --auth ***'],
    ['app --authorization x', 'app --authorization ***'], ['app --bearer x', 'app --bearer ***'],
    ['app --credential x', 'app --credential ***'], ['app --db-password x', 'app --db-password ***'], ['app --client_secret x', 'app --client_secret ***'], ['app --TOKEN x', 'app --TOKEN ***'],
  ] as const) assert.equal(masquerLigne(ligne), attendu, ligne);
  assert.doesNotMatch(masquerLigne('curl -H Authorization: Bearer abc123'), /abc123/, '« Authorization: Bearer … »');
  assert.doesNotMatch(masquerLigne('app --password=Zebre42abc'), /Zebre42abc/, 'la forme « = » (masqueur d\'Odin)');
  assert.doesNotMatch(masquerLigne('rsync rsync://alice:Mot2Passe9@203.0.113.5/x'), /Mot2Passe9/);
  for (const l of ['/usr/bin/transcodeur -i film.mkv -o sortie.mkv', 'node serveur.js --port 8080 --verbose', 'app --token', 'app --token --verbose']) assert.equal(masquerLigne(l), l, `sans secret : intacte (${l})`);
  const ps = '  PID USER %CPU %MEM RSS STAT TIME COMMAND\n 31 db 1.0 2.0 1000 Ss 00:00:01 /usr/sbin/base --password Zebre42abc --port 5432\n 32 web 0.5 1.0 900 S 00:00:02 rsync rsync://alice:Mot2Passe9@203.0.113.5/x\n';
  C.sourceSysteme(linuxEssai());
  const w = monde(ps);
  try {
    const r = await w.v.act('eir', 'processus', {});
    assert.notEqual(r.ok, false, r.text);
    assert.doesNotMatch(r.text + JSON.stringify(r.data), /Zebre42abc|Mot2Passe9/); assert.match(r.text, /--password \*\*\*/);
    const vue = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams());
    assert.doesNotMatch(JSON.stringify(vue), /Zebre42abc|Mot2Passe9/, 'la vue');
  } finally { w.fin(); C.sourceSysteme(C.SYSTEME); }
});

test('« Arrêter » : la confirmation dit ce qu\'on arrête (commande masquée, compte), lu par Odin lui-même', () => {
  C.sourceSysteme(linuxEssai());
  try {
    const a = eir.actions.find((x) => x.id === 'arreter_processus')!;
    const texte = a.grave!({ pid: 31 })!;
    assert.match(texte, /arrêter le processus 31 : « mysqld --password \*\*\* --port 5432 », lancé par db/);
    assert.doesNotMatch(texte, /Zebre42abc/);
    assert.equal(a.grave!({ pid: 77 }), 'arrêter le processus 77', 'processus inconnu : le numéro seul');
    assert.equal(a.grave!({ pid: 'x' }), 'arrêter le processus x');
  } finally { C.sourceSysteme(C.SYSTEME); }
});

test('les réponses qui portent des noms de processus ou de personnes sont marquées « écrites par d\'autres »', () => {
  const ext = (id: string) => eir.actions.find((x) => x.id === id)?.external === true;
  assert.ok(ext('processus') && ext('tableau'));
});
