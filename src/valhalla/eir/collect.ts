// Hygie — la santé de la machine, lue directement dans le système (Linux : /proc et /sys), sans rien installer :
// processeur par cœur (attente disque, vol de temps des VM), mémoire et échange, charge, réseau par carte
// (filaire, Wi-Fi avec signal, VPN, conteneurs), disques (place et débit lecture / écriture), capteurs
// (températures, ventilateurs, seuils critiques), batterie, RAID logiciel, SMART (avec smartctl), carte
// graphique (nvidia-smi), personnes connectées, connexions réseau, processus.
// Sous Windows, Node donne le processeur (temps par cœur) et la mémoire ; les disques, le réseau et les processus sont lus
// par les outils de Windows (windows.ts). Ailleurs, et tout ce qui n'a pas été lu, reste « non lu » (`Health.lu`), jamais
// un zéro à la place d'une mesure absente.
import { existsSync, readdirSync, readFileSync, statfsSync } from 'node:fs';
import { cpus, freemem, hostname, loadavg, release, totalmem, uptime } from 'node:os';
import { calculWindows, LECTEUR_WINDOWS, TEMPERATURES_WINDOWS, type BrutWindows } from './windows.ts';

/**
 * Où Hygie lit le système : les fichiers de /proc et /sys, les dossiers, la place d'un disque. Le vrai système par
 * défaut ; un essai peut donner ses propres fichiers (`sourceSysteme`) et passer ainsi par le vrai chemin de `health()`
 * sur n'importe quelle machine.
 */
export interface SourceSysteme { lire(f: string): string; liste(d: string): string[]; existe(f: string): boolean; place(mount: string): { size: number; free: number } | undefined; systeme: string }
export const SYSTEME: SourceSysteme = {
  lire: (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } },
  liste: (d) => { try { return readdirSync(d); } catch { return []; } },
  existe: (f) => existsSync(f),
  place: (m) => { try { const x = statfsSync(m); return { size: x.blocks * x.bsize, free: x.bavail * x.bsize }; } catch { return undefined; } },
  get systeme() { return process.platform; },
};
let src: SourceSysteme = SYSTEME;
/** Pour un essai : lire ailleurs que dans le vrai système (rendre `SYSTEME` après). */
export function sourceSysteme(s: SourceSysteme): void { src = s; VEILLE.prev = undefined; PAGE.prev = undefined; LECTEUR_WINDOWS.oublier(); TEMPERATURES_WINDOWS.oublier(); }
const read = (f: string) => src.lire(f);
const num = (f: string) => { const v = Number(read(f).trim()); return Number.isFinite(v) ? v : undefined; };

// ---------------- Seuils et niveaux (bon, à suivre, attention, grave) ----------------
export type Lvl = 'ok' | 'suivre' | 'attention' | 'grave';
export interface Limits { suivre: number; attention: number; grave: number }
export const DEFAULT_LIMITS: Record<string, Limits> = {
  cpu: { suivre: 50, attention: 70, grave: 90 }, mem: { suivre: 50, attention: 70, grave: 90 }, swap: { suivre: 50, attention: 70, grave: 90 },
  fs: { suivre: 50, attention: 70, grave: 90 }, load: { suivre: 0.7, attention: 1, grave: 5 }, temp: { suivre: 60, attention: 75, grave: 85 },
  iowait: { suivre: 5, attention: 10, grave: 25 }, gpu: { suivre: 50, attention: 70, grave: 90 },
};
/** Le niveau d'une valeur. Pur. */
export function level(v: number, l: Limits): Lvl { return v >= l.grave ? 'grave' : v >= l.attention ? 'attention' : v >= l.suivre ? 'suivre' : 'ok'; }

// ---------------- Processeur ----------------
export interface CpuTimes { user: number; nice: number; system: number; idle: number; iowait: number; irq: number; softirq: number; steal: number }
/** /proc/stat → temps par processeur (« cpu » = tous). Pur. */
export function parseStat(text: string): Map<string, CpuTimes> {
  const m = new Map<string, CpuTimes>();
  for (const l of text.split('\n')) { const p = l.trim().split(/\s+/); if (!/^cpu\d*$/.test(p[0] ?? '')) continue; const [user, nice, system, idle, iowait = 0, irq = 0, softirq = 0, steal = 0] = p.slice(1).map(Number); m.set(p[0], { user, nice, system, idle, iowait, irq, softirq, steal }); }
  return m;
}
/** Pourcentages entre deux lectures. Pur. */
export function cpuPct(a: CpuTimes, b: CpuTimes): { total: number; user: number; system: number; iowait: number; steal: number } {
  const tot = (x: CpuTimes) => x.user + x.nice + x.system + x.idle + x.iowait + x.irq + x.softirq + x.steal;
  const d = Math.max(1, tot(b) - tot(a)), p = (k: keyof CpuTimes) => Math.max(0, Math.round(((b[k] - a[k]) / d) * 1000) / 10);
  return { total: Math.max(0, Math.min(100, Math.round((1 - (b.idle + b.iowait - a.idle - a.iowait) / d) * 1000) / 10)), user: p('user'), system: p('system'), iowait: p('iowait'), steal: p('steal') };
}

// ---------------- Mémoire ----------------
export function parseMem(text: string): { total: number; available: number; used: number; buffers: number; cached: number; swapTotal: number; swapUsed: number } {
  const g = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0) * 1024;
  const total = g('MemTotal') || totalmem(), available = g('MemAvailable');
  return { total, available, used: total - available, buffers: g('Buffers'), cached: g('Cached'), swapTotal: g('SwapTotal'), swapUsed: g('SwapTotal') - g('SwapFree') };
}

// ---------------- Réseau ----------------
export type IfKind = 'filaire' | 'wifi' | 'vpn' | 'conteneurs' | 'autre';
export function ifKind(name: string): IfKind { return /^(wl|wlan|wifi)/.test(name) ? 'wifi' : /^(wg|tun|tap|tailscale|zt)/.test(name) ? 'vpn' : /^(docker|veth|br-|virbr|cni|flannel|lxc)/.test(name) ? 'conteneurs' : /^(eth|en|eno|ens|enp|em|bond)/.test(name) ? 'filaire' : 'autre'; }
export function parseNetDev(text: string): Map<string, { rx: number; tx: number; rxErr: number; txErr: number; drop: number }> {
  const m = new Map<string, { rx: number; tx: number; rxErr: number; txErr: number; drop: number }>();
  for (const l of text.split('\n').slice(2)) { const [name, rest] = l.split(':'); if (!rest) continue; const n = name.trim(); if (n === 'lo') continue; const v = rest.trim().split(/\s+/).map(Number); m.set(n, { rx: v[0], tx: v[8], rxErr: v[2], txErr: v[10], drop: v[3] + v[11] }); }
  return m;
}
/** /proc/net/wireless → qualité du signal en dBm. Pur. */
export function parseWireless(text: string): Map<string, { quality: number; dbm: number }> {
  const m = new Map<string, { quality: number; dbm: number }>();
  for (const l of text.split('\n').slice(2)) { const x = /^\s*(\S+):\s+\S+\s+([\d.]+)\.?\s+(-?[\d.]+)\.?/.exec(l); if (x) m.set(x[1], { quality: Number(x[2]), dbm: Number(x[3]) }); }
  return m;
}
export const signalWord = (dbm: number) => (dbm >= -50 ? 'excellent' : dbm >= -60 ? 'bon' : dbm >= -70 ? 'moyen' : 'faible');

// ---------------- Disques ----------------
export function parseDiskstats(text: string): Map<string, { read: number; write: number; busyMs: number }> {
  const m = new Map<string, { read: number; write: number; busyMs: number }>();
  for (const l of text.split('\n')) { const p = l.trim().split(/\s+/); const name = p[2]; if (!name || !/^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+|md\d+|dm-\d+)$/.test(name)) continue; m.set(name, { read: Number(p[5]) * 512, write: Number(p[9]) * 512, busyMs: Number(p[12]) }); }
  return m;
}
export function filesystems(mounts = read('/proc/mounts')): Array<{ mount: string; dev: string; fs: string; size: number; used: number; free: number; pct: number }> {
  const out: Array<{ mount: string; dev: string; fs: string; size: number; used: number; free: number; pct: number }> = [], seen = new Set<string>();
  for (const l of mounts.split('\n')) {
    const [dev, mount, fs, opts = ''] = l.split(' ');
    if (!dev?.startsWith('/dev/') || seen.has(dev) || /^\/(snap|boot\/efi)/.test(mount) || fs === 'squashfs' || /(^|,)ro(,|$)/.test(opts)) continue;
    seen.add(dev);
    { const s = src.place(mount); if (!s) continue; const size = s.size, free = s.free; if (size > 0) out.push({ mount, dev, fs, size, used: size - free, free, pct: Math.round(((size - free) / size) * 1000) / 10 }); }
  }
  return out;
}
/** /proc/mdstat → grappes RAID logicielles et leur état. Pur. */
export function parseMdstat(text: string): Array<{ name: string; level: string; disks: number; ok: number; state: 'complet' | 'dégradé' | 'reconstruction'; progress?: number }> {
  const out: Array<{ name: string; level: string; disks: number; ok: number; state: 'complet' | 'dégradé' | 'reconstruction'; progress?: number }> = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const h = /^(md\d+)\s*:\s*active\s+(?:\([^)]*\)\s*)?(raid\d+|linear)/.exec(lines[i]); if (!h) continue;
    const st = /\[(\d+)\/(\d+)\]\s*\[([U_]+)\]/.exec(lines[i + 1] ?? ''); const pr = /(recovery|resync|reshape)\s*=\s*([\d.]+)%/.exec(lines[i + 2] ?? '');
    const disks = st ? Number(st[1]) : 0, ok = st ? Number(st[2]) : 0;
    out.push({ name: h[1], level: h[2], disks, ok, state: pr ? 'reconstruction' : ok < disks ? 'dégradé' : 'complet', ...(pr ? { progress: Number(pr[2]) } : {}) });
  }
  return out;
}

// ---------------- Capteurs (hwmon), batterie ----------------
export function sensors(root = '/sys/class/hwmon'): Array<{ chip: string; label: string; kind: 'temp' | 'fan'; value: number; crit?: number }> {
  const out: Array<{ chip: string; label: string; kind: 'temp' | 'fan'; value: number; crit?: number }> = [];
  if (!src.existe(root)) return out;
  for (const h of src.liste(root)) {
    const d = `${root}/${h}`, chip = read(`${d}/name`).trim() || h; const files = src.liste(d);
    for (const f of files) {
      const t = /^temp(\d+)_input$/.exec(f), fa = /^fan(\d+)_input$/.exec(f);
      if (t) { const v = num(`${d}/${f}`); if (v === undefined || v <= 0 || v > 200_000) continue; const crit = num(`${d}/temp${t[1]}_crit`); out.push({ chip, label: read(`${d}/temp${t[1]}_label`).trim() || `${chip} ${t[1]}`, kind: 'temp', value: Math.round(v / 100) / 10, ...(crit && crit < 200_000 ? { crit: Math.round(crit / 1000) } : {}) }); }
      if (fa) { const v = num(`${d}/${f}`); if (v !== undefined && v > 0) out.push({ chip, label: read(`${d}/fan${fa[1]}_label`).trim() || `Ventilateur ${fa[1]}`, kind: 'fan', value: v }); }
    }
  }
  // Sans hwmon : les zones thermiques.
  if (!out.some((x) => x.kind === 'temp') && src.existe('/sys/class/thermal')) for (const z of src.liste('/sys/class/thermal')) { if (!z.startsWith('thermal_zone')) continue; const v = num(`/sys/class/thermal/${z}/temp`); if (v && v > 0 && v < 150_000) out.push({ chip: 'thermal', label: read(`/sys/class/thermal/${z}/type`).trim() || z, kind: 'temp', value: Math.round(v / 100) / 10 }); }
  return out;
}
export function batteries(root = '/sys/class/power_supply'): Array<{ name: string; pct: number; status: string }> {
  if (!src.existe(root)) return [];
  return src.liste(root).filter((b) => read(`${root}/${b}/type`).trim() === 'Battery').map((b) => ({ name: b, pct: num(`${root}/${b}/capacity`) ?? 0, status: ({ Charging: 'en charge', Discharging: 'sur batterie', Full: 'pleine', 'Not charging': 'branchée' } as Record<string, string>)[read(`${root}/${b}/status`).trim()] ?? read(`${root}/${b}/status`).trim() }));
}

// ---------------- Connexions, personnes, processus ----------------
export function tcpStates(text: string): { etablies: number; ecoute: number; attente: number } {
  let e = 0, l = 0, w = 0; for (const x of text.split('\n').slice(1)) { const st = x.trim().split(/\s+/)[3]; if (st === '01') e++; else if (st === '0A') l++; else if (st === '06' || st === '08') w++; }
  return { etablies: e, ecoute: l, attente: w };
}
export function parseWho(out: string): Array<{ user: string; tty: string; from?: string; since: string }> {
  return out.trim().split('\n').filter(Boolean).map((l) => { const m = /^(\S+)\s+(\S+)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}|\w+\s+\d+\s+\d{2}:\d{2})(?:\s+\((.*)\))?/.exec(l); return m ? { user: m[1], tty: m[2], since: m[3], ...(m[4] ? { from: m[4] } : {}) } : undefined; }).filter((x): x is { user: string; tty: string; from?: string; since: string } => Boolean(x));
}
/** Résumé des processus (total, actifs, endormis, fils). */
export function procSummary(): { total: number; running?: number; sleeping?: number; threads: number } {
  let total = 0, running = 0, sleeping = 0, threads = 0;
  try { for (const p of src.liste('/proc')) { if (!/^\d+$/.test(p)) continue; const st = read(`/proc/${p}/stat`); const m = /\) (\w) (?:\S+ ){16}(\d+)/.exec(st); if (!m) continue; total++; if (m[1] === 'R') running++; else if (m[1] === 'S' || m[1] === 'D' || m[1] === 'I') sleeping++; threads += Number(m[2]); } } catch { /* */ }
  return { total, running, sleeping, threads };
}
export interface Proc { pid: number; user: string; cpu: number; mem: number; rss: number; state: string; time: string; cmd: string }
/** Sortie de « ps -eo pid,user,pcpu,pmem,rss,stat,time,args ». Pur. */
export function parsePs(out: string): Proc[] {
  return out.trim().split('\n').slice(1).map((l) => { const m = /^\s*(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(l); return m ? { pid: Number(m[1]), user: m[2], cpu: Number(m[3]), mem: Number(m[4]), rss: Number(m[5]) * 1024, state: m[6], time: m[7], cmd: m[8].slice(0, 160) } : undefined; }).filter((x): x is Proc => Boolean(x));
}
export interface ProcLarge extends Proc { virt: number; threads?: number; nice?: number }
/** Les colonnes du tableau des processus de la page (Linux). */
export const PS_LARGE = 'pid,user,pcpu,pmem,vsz,rss,nlwp,ni,stat,time,args';
/** Sortie de « ps -eo » avec PS_LARGE. Pur. */
export function parsePsLarge(out: string): ProcLarge[] {
  return out.trim().split('\n').slice(1).map((l) => {
    const m = /^\s*(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\d+)\s+(\d+|-)\s+(-?\d+|-)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(l);
    return m ? { pid: Number(m[1]), user: m[2], cpu: Number(m[3]), mem: Number(m[4]), virt: Number(m[5]) * 1024, rss: Number(m[6]) * 1024, ...(m[7] !== '-' ? { threads: Number(m[7]) } : {}), ...(m[8] !== '-' ? { nice: Number(m[8]) } : {}), state: m[9], time: m[10], cmd: m[11].slice(0, 160) } : undefined;
  }).filter((x): x is ProcLarge => Boolean(x));
}
/**
 * Le tri des processus. « auto » : par mémoire quand la mémoire passe 70 % et dépasse le processeur, sinon par
 * processeur. Pur.
 */
export type Tri = 'auto' | 'processeur' | 'memoire' | 'nom' | 'temps';
export const TRIS: readonly Tri[] = ['auto', 'processeur', 'memoire', 'nom', 'temps'];
/** « 1-02:03:04 », « 02:03:04 » ou « 03:04 » → secondes. Pur. */
export const secondes = (t: string): number => { const [j, r] = t.includes('-') ? t.split('-') : ['0', t]; return r.split(':').map(Number).reduce((a, x) => a * 60 + (x || 0), 0) + (Number(j) || 0) * 86400; };
export function trierProcs<P extends Proc>(l: P[], tri: Tri, cpu: number | undefined, mem: number | undefined): { tri: Exclude<Tri, 'auto'>; procs: P[] } {
  const t: Exclude<Tri, 'auto'> = tri !== 'auto' ? tri : (mem ?? 0) >= 70 && (mem ?? 0) > (cpu ?? 0) ? 'memoire' : 'processeur';
  const f: Record<typeof t, (a: P, b: P) => number> = { processeur: (a, b) => b.cpu - a.cpu || b.rss - a.rss, memoire: (a, b) => b.rss - a.rss || b.cpu - a.cpu, nom: (a, b) => a.cmd.localeCompare(b.cmd), temps: (a, b) => secondes(b.time) - secondes(a.time) };
  return { tri: t, procs: [...l].sort(f[t]) };
}
/** nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw --format=csv,noheader,nounits. Pur. */
export function parseNvidia(out: string): Array<{ name: string; util: number; memUsed: number; memTotal: number; temp: number; watts?: number }> {
  return out.trim().split('\n').filter(Boolean).map((l) => { const p = l.split(',').map((x) => x.trim()); return { name: p[0], util: Number(p[1]) || 0, memUsed: (Number(p[2]) || 0) * 1024 ** 2, memTotal: (Number(p[3]) || 0) * 1024 ** 2, temp: Number(p[4]) || 0, ...(Number(p[5]) ? { watts: Number(p[5]) } : {}) }; });
}
/** smartctl -H -A -j : santé d'un disque. Pur. */
export function parseSmart(json: string): { model?: string; passed?: boolean; temp?: number; hours?: number; reallocated?: number; pending?: number; wear?: number } | undefined {
  try {
    const j = JSON.parse(json) as { model_name?: string; smart_status?: { passed?: boolean }; temperature?: { current?: number }; power_on_time?: { hours?: number }; ata_smart_attributes?: { table?: Array<{ id: number; raw?: { value?: number } }> }; nvme_smart_health_information_log?: { percentage_used?: number; temperature?: number; power_on_hours?: number } };
    const a = (id: number) => j.ata_smart_attributes?.table?.find((x) => x.id === id)?.raw?.value, n = j.nvme_smart_health_information_log;
    return { model: j.model_name, passed: j.smart_status?.passed, temp: j.temperature?.current ?? n?.temperature, hours: j.power_on_time?.hours ?? n?.power_on_hours, reallocated: a(5), pending: a(197), wear: n?.percentage_used };
  } catch { return undefined; }
}

/**
 * Ce qu'est un processus, lu par Odin lui-même (jamais d'après ce qu'envoie la page) : sa ligne de commande et le compte
 * qui l'a lancé. Linux seulement (/proc) ; sinon rien.
 */
export function processusDecrit(pid: number): { cmd: string; user: string } | undefined {
  if (!Number.isInteger(pid) || pid < 1) return undefined;
  const cmd = read(`/proc/${pid}/cmdline`).split('\0').filter(Boolean).join(' ').slice(0, 400) || read(`/proc/${pid}/comm`).trim();
  if (!cmd) return undefined;
  const uid = /^Uid:\s+(\d+)/m.exec(read(`/proc/${pid}/status`))?.[1];
  const nom = uid === undefined ? undefined : read('/etc/passwd').split('\n').map((l) => l.split(':')).find((c) => c[2] === uid)?.[0];
  return { cmd, user: nom ?? (uid !== undefined ? `n° ${uid}` : 'compte inconnu') };
}

// ---------------- L'instantané complet ----------------
type Precedent = { at: number; stat: Map<string, CpuTimes>; net: ReturnType<typeof parseNetDev>; io: ReturnType<typeof parseDiskstats>;
  /** Windows : la dernière lecture des outils de Windows et ce qui en a été calculé (une même lecture n'est calculée qu'une fois) */
  win?: { brut: BrutWindows; avant?: BrutWindows; calc: ReturnType<typeof calculWindows> } };
/**
 * Les relevés précédents (le processeur et les débits se calculent entre deux lectures). La veille de la minute garde
 * les siens (`VEILLE`) : la page, qui relit toutes les 5 secondes, a les siens (`PAGE`) et ne raccourcit jamais la
 * fenêtre d'une minute de ce qui est rangé. Une suite sans relevé part de celui de la veille (sans le changer).
 */
export interface Suite { prev?: Precedent }
export const VEILLE: Suite = {}, PAGE: Suite = {};
export interface Health {
  at: number; host: string; os: string; uptime: number; cores: number;
  cpu: { total: number; user: number; system: number; iowait: number; steal: number; perCore: number[] };
  mem: ReturnType<typeof parseMem>; load: number[];
  net: Array<{ name: string; kind: IfKind; rx: number; tx: number; speed?: number; signal?: { dbm: number; word: string }; errors: number }>;
  io: Array<{ name: string; read: number; write: number; busy: number }>;
  fs: ReturnType<typeof filesystems>; sensors: ReturnType<typeof sensors>; batteries: ReturnType<typeof batteries>; raid: ReturnType<typeof parseMdstat>;
  tcp: ReturnType<typeof tcpStates>; procs: ReturnType<typeof procSummary>;
  /** le système (`process.platform`) et ce qui a vraiment été lu : une mesure non lue n'est ni montrée ni rangée */
  systeme: string; lu: Lu;
  /** Windows : les processus lus par les outils de Windows (lignes de commande pas encore masquées) */
  procsWin?: ProcLarge[];
  /** Windows : la file d'attente du processeur (programmes prêts qui attendent leur tour). Ce n'est PAS la charge de Linux. */
  fileProcesseur?: number;
  /** Windows : où en sont les températures (« verification » : la valeur n'a pas encore bougé ; « fixe » : elle n'a jamais bougé en 10 minutes ; « absente » : Windows n'en donne pas) */
  capteursWindows?: 'lues' | 'verification' | 'fixe' | 'absente';
  /** Windows : l'heure de la lecture des outils de Windows (disques, réseau, processus), gardée quelques secondes : elle peut précéder `at` */
  windowsA?: number;
}
export interface Lu { cpu: boolean; detailCpu: boolean; mem: boolean; swap: boolean; load: boolean; net: boolean; io: boolean; fs: boolean; capteurs: boolean; procs: boolean; tcp: boolean }
type TempsNode = { user: number; nice: number; sys: number; idle: number; irq: number };
/** Les temps des processeurs donnés par Node (`os.cpus()`, en millisecondes) : « cpu » = tous, puis « cpu0 »… Pur. */
export function statDeNode(list: Array<{ times: TempsNode }>): Map<string, CpuTimes> {
  const m = new Map<string, CpuTimes>(), z = (t: TempsNode): CpuTimes => ({ user: t.user, nice: t.nice, system: t.sys, idle: t.idle, iowait: 0, irq: t.irq, softirq: 0, steal: 0 });
  if (!list.length) return m;
  const tot = list.reduce((a, c) => ({ user: a.user + c.times.user, nice: a.nice + c.times.nice, sys: a.sys + c.times.sys, idle: a.idle + c.times.idle, irq: a.irq + c.times.irq }), { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 });
  m.set('cpu', z(tot)); list.forEach((c, i) => m.set(`cpu${i}`, z(c.times)));
  return m;
}
/** Tout ce qui se lit sans programme extérieur (rapide, appelé chaque minute). Les débits sont calculés depuis l'appel précédent. */
export function health(now = Date.now(), systeme: string = src.systeme, suite: Suite = VEILLE, win?: BrutWindows): Health {
  const prev = suite.prev ?? (suite !== VEILLE && VEILLE.prev && now - VEILLE.prev.at >= 500 ? VEILLE.prev : undefined);
  if (systeme !== 'linux') return healthAilleurs(now, systeme, suite, prev, win);
  const stat = parseStat(read('/proc/stat')), net = parseNetDev(read('/proc/net/dev')), io = parseDiskstats(read('/proc/diskstats')), wl = parseWireless(read('/proc/net/wireless'));
  const dt = prev ? Math.max(0.5, (now - prev.at) / 1000) : 0;
  const all = stat.get('cpu'), pall = prev?.stat.get('cpu');
  const cpu = all && pall ? cpuPct(pall, all) : { total: 0, user: 0, system: 0, iowait: 0, steal: 0 };
  const perCore = [...stat.keys()].filter((k) => k !== 'cpu').map((k) => { const a = prev?.stat.get(k), b = stat.get(k)!; return a ? cpuPct(a, b).total : 0; });
  const memTxt = read('/proc/meminfo'), mem = parseMem(memTxt), procs = procSummary(), fs = filesystems(), capteurs = sensors();
  const out: Health = {
    at: now, host: hostname(), os: `${read('/etc/os-release').match(/^PRETTY_NAME="?([^"\n]+)/m)?.[1] ?? process.platform} · noyau ${release()}`, uptime: uptime(), cores: cpus().length,
    cpu: { ...cpu, perCore }, mem, load: chargeLue(),
    net: [...net].map(([name, v]) => { const p = prev?.net.get(name), sp = num(`/sys/class/net/${name}/speed`), w = wl.get(name); return { name, kind: ifKind(name), rx: p && dt ? Math.max(0, (v.rx - p.rx) / dt) : 0, tx: p && dt ? Math.max(0, (v.tx - p.tx) / dt) : 0, errors: v.rxErr + v.txErr, ...(sp && sp > 0 ? { speed: sp } : {}), ...(w ? { signal: { dbm: w.dbm, word: signalWord(w.dbm) } } : {}) }; }),
    io: [...io].map(([name, v]) => { const p = prev?.io.get(name); return { name, read: p && dt ? Math.max(0, (v.read - p.read) / dt) : 0, write: p && dt ? Math.max(0, (v.write - p.write) / dt) : 0, busy: p && dt ? Math.min(100, Math.round(((v.busyMs - p.busyMs) / (dt * 1000)) * 100)) : 0 }; }),
    fs, sensors: capteurs, batteries: batteries(), raid: parseMdstat(read('/proc/mdstat')),
    tcp: tcpStates(read('/proc/net/tcp') + read('/proc/net/tcp6').split('\n').slice(1).join('\n')), procs,
    systeme, lu: { cpu: Boolean(all && pall), detailCpu: Boolean(all && pall), mem: /MemAvailable/.test(memTxt), swap: mem.swapTotal > 0, load: true, net: Boolean(prev) && net.size > 0, io: Boolean(prev) && io.size > 0, fs: fs.length > 0, capteurs: capteurs.length > 0, procs: procs.total > 0, tcp: src.existe('/proc/net/tcp') },
  };
  suite.prev = { at: now, stat, net, io };
  return out;
}
/** /proc/loadavg (sinon ce que donne Node). */
function chargeLue(): number[] { const l = read('/proc/loadavg').trim().split(/\s+/).slice(0, 3).map(Number); return l.length === 3 && l.every((x) => Number.isFinite(x)) ? l : loadavg(); }
/** Le système lu (pour savoir s'il faut lancer la lecture de Windows). */
export const systemeLu = (): string => src.systeme;
/**
 * Hors de Linux : le processeur (entre deux lectures) et la mémoire, donnés par Node. Sous Windows, avec une lecture des
 * outils de Windows (`win`) : la place des disques, et, dès la deuxième lecture, les débits du réseau et des disques ; les
 * processus (et leur compte quand Windows le donne) ; la file d'attente du processeur ; les zones thermiques qui ont déjà
 * bougé. Tout le reste est « non lu ».
 */
function healthAilleurs(now: number, systeme: string, suite: Suite, prev: Precedent | undefined, win?: BrutWindows): Health {
  const stat = statDeNode(cpus()), all = stat.get('cpu'), pall = prev?.stat.get('cpu');
  const somme = (x: CpuTimes) => x.user + x.nice + x.system + x.idle + x.irq;
  const cpu = all && pall && somme(all) > somme(pall) ? cpuPct(pall, all) : undefined;
  const perCore = cpu ? [...stat.keys()].filter((k) => k !== 'cpu').map((k) => { const a = prev?.stat.get(k); return a ? cpuPct(a, stat.get(k)!).total : 0; }) : [];
  const total = totalmem(), available = freemem();
  // Une même lecture de Windows (gardée quelques secondes) n'est calculée qu'une fois ; une lecture plus ancienne que la
  // précédente (horloge qui recule) ne sert pas de point de départ.
  const pw = prev?.win, avant = pw && win && pw.brut.at < win.at ? pw.brut : undefined;
  const w = win ? (pw && pw.brut === win ? pw : { brut: win, avant, calc: calculWindows(win, avant, { memTotal: total, coeurs: cpus().length }) }) : undefined;
  const fs = (win?.disques ?? []).map((d) => ({ mount: d.mount, dev: d.mount, fs: d.fs, size: d.size, used: d.size - d.free, free: d.free, pct: Math.round(((d.size - d.free) / d.size) * 1000) / 10 }));
  // Les zones thermiques de Windows : montrées seulement quand leur valeur a déjà bougé (une valeur fixe n'est pas une mesure).
  if (win) TEMPERATURES_WINDOWS.noter(win);
  const tw = win ? TEMPERATURES_WINDOWS.etat(win, now) : undefined;
  const capteurs = (tw?.sures ?? []).map((t) => ({ chip: 'windows', label: `Zone thermique ${win!.temperatures.indexOf(t) + 1}`, kind: 'temp' as const, value: t.c }));
  const out: Health = {
    at: now, host: hostname(), os: `${systeme === 'win32' ? 'Windows' : systeme === 'darwin' ? 'macOS' : systeme} · ${release()}`, uptime: uptime(), cores: cpus().length,
    cpu: { ...(cpu ?? { total: 0, user: 0, system: 0, iowait: 0, steal: 0 }), perCore }, mem: { total, available, used: total - available, buffers: 0, cached: 0, swapTotal: 0, swapUsed: 0 }, load: [],
    net: w?.calc.net ?? [], io: w?.calc.io ?? [], fs, sensors: capteurs, batteries: [], raid: [], tcp: { etablies: 0, ecoute: 0, attente: 0 }, procs: w ? { total: w.calc.total, threads: w.calc.fils } : { total: 0, threads: 0 },
    systeme, lu: { cpu: Boolean(cpu), detailCpu: false, mem: total > 0 && available > 0, swap: false, load: false, net: Boolean(w?.calc.net), io: Boolean(w?.calc.io), fs: fs.length > 0, capteurs: capteurs.length > 0, procs: Boolean(w && w.calc.total > 0), tcp: false },
    ...(w && w.calc.total > 0 ? { procsWin: w.calc.procs } : {}), ...(win?.file !== undefined ? { fileProcesseur: win.file } : {}), ...(tw ? { capteursWindows: tw.etat } : {}), ...(win ? { windowsA: win.at } : {}),
  };
  // Sans lecture de Windows cette fois (lecture en échec) : la dernière reste le point de départ des débits.
  suite.prev = { at: now, stat, net: new Map(), io: new Map(), ...(w ?? pw ? { win: w ?? pw } : {}) };
  return out;
}
/** Les séries à ranger chaque minute (noms stables pour les courbes et les déclencheurs). */
export function toSeries(h: Health): Record<string, number> {
  // Seulement ce qui a été lu : le premier passage n'a pas de processeur (il se mesure entre deux lectures), et hors de
  // Linux la charge, l'échange, les processus ou les connexions ne sont pas lus (jamais un zéro rangé à leur place).
  const lu = h.lu;
  const s: Record<string, number> = {
    ...(lu.cpu ? { 'eir.cpu': h.cpu.total } : {}), ...(lu.cpu && lu.detailCpu ? { 'eir.cpu.iowait': h.cpu.iowait, 'eir.cpu.steal': h.cpu.steal } : {}),
    ...(lu.mem ? { 'eir.mem': Math.round((h.mem.used / h.mem.total) * 1000) / 10 } : {}), ...(lu.swap ? { 'eir.swap': Math.round((h.mem.swapUsed / h.mem.swapTotal) * 1000) / 10 } : {}),
    ...(lu.load && h.load.length >= 3 ? { 'eir.load1': h.load[0], 'eir.load5': h.load[1], 'eir.load15': h.load[2] } : {}), ...(lu.procs ? { 'eir.procs': h.procs.total } : {}), ...(lu.tcp ? { 'eir.tcp': h.tcp.etablies } : {}),
    ...(h.fileProcesseur !== undefined ? { 'eir.fileattente': h.fileProcesseur } : {}),
  };
  const key = (x: string) => x.replace(/[^\w.-]/g, '_').replace(/^_+/, '') || 'racine';
  if (lu.net) for (const n of h.net) if (n.kind !== 'conteneurs') { s[`eir.net.${key(n.name)}.rx`] = Math.round(n.rx); s[`eir.net.${key(n.name)}.tx`] = Math.round(n.tx); if (n.signal) s[`eir.wifi.${key(n.name)}`] = n.signal.dbm; }
  if (lu.net) s['eir.net.rx'] = Math.round(h.net.filter((n) => n.kind !== 'conteneurs' && n.kind !== 'vpn').reduce((a, n) => a + n.rx, 0)); if (lu.net) s['eir.net.tx'] = Math.round(h.net.filter((n) => n.kind !== 'conteneurs' && n.kind !== 'vpn').reduce((a, n) => a + n.tx, 0));
  if (lu.io) for (const d of h.io) { s[`eir.io.${key(d.name)}.lecture`] = Math.round(d.read); s[`eir.io.${key(d.name)}.ecriture`] = Math.round(d.write); }
  // Un disque de Windows (« C: ») se range sous sa lettre (« eir.fs.c ») ; sous Linux, « / » est « racine ».
  for (const f of h.fs) s[`eir.fs.${f.mount === '/' ? 'racine' : /^[A-Za-z]:$/.test(f.mount) ? f.mount[0].toLowerCase() : key(f.mount.slice(1).replace(/\//g, '.'))}`] = f.pct;
  for (const x of h.sensors) s[`eir.${x.kind === 'temp' ? 'temp' : 'ventilo'}.${key(`${x.chip}.${x.label}`.toLowerCase())}`] = x.value;
  for (const b of h.batteries) s[`eir.batterie.${key(b.name)}`] = b.pct;
  return s;
}
