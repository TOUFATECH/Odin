// Hygie — santé des machines en direct : processeur, mémoire, disques, réseau, charge, températures,
// processus gourmands. Mesures partagées avec Hydre et Arche (calculées une seule fois ici).

import { readdirSync, readFileSync, statfsSync } from 'node:fs';
import { cpus, loadavg, totalmem, freemem, uptime } from 'node:os';
import type { Kpi, Module, ModCtx } from '../types.ts';
import { cpuPct, DEFAULT_LIMITS, health, ifKind, PAGE, processusDecrit, level, parseDiskstats, parseMem, parseNetDev, parseNvidia, parsePs, parsePsLarge, parseSmart, parseStat, parseWho, PS_LARGE, systemeLu, toSeries, trierProcs, TRIS, VEILLE, type Health, type Limits, type Lvl, type Tri } from '../eir/collect.ts';
import { LECTEUR_WINDOWS } from '../eir/windows.ts';
import { frais, PERIODE_SUIVI, postesSuivis, SUIVI, MAX_SUIVIS, MAX_CARTES_POSTE, MAX_IO_POSTE, type Compteurs, type EtatPoste, type Releve } from '../eir/suivi.ts';
import { choixDePoste, PARAM_POSTE, posteDe, type Poste } from '../postes.ts';
import { findMachine, listMachines, type Machine } from '../../machines/access.ts';
import { metrics } from '../metrics.ts';
import { Redactor } from '../../heimdall/redact.ts';
import { refusAppli } from '../sso/acces.ts';
import { activeDans, lireActivation } from '../activation.ts';

// Une ligne de commande peut porter un mot de passe ou un jeton (« --password=… », une adresse avec identifiants) : masqués
// par les formes du masqueur d'Odin avant de quitter l'appli (page, réponse, Odin).
const masque = new Redactor();
// Les valeurs séparées par une espace (« --token abc », « -p abc », « --db-password abc ») : la ligne est découpée en
// mots (aucune expression qui puisse s'emballer) ; le mot qui suit un nom d'argument sensible est masqué.
const SENSIBLES = ['password', 'passwd', 'pass', 'pwd', 'token', 'secret', 'key', 'apikey', 'api-key', 'api_key', 'auth', 'authorization', 'bearer', 'credential', 'credentials'];
const estSensible = (mot: string): boolean => {
  let m = mot; while (m.startsWith('-')) m = m.slice(1); while (m.endsWith(':')) m = m.slice(0, -1); m = m.toLowerCase();
  if (!m || m.includes('=') || m.length > 60) return false;
  if (SENSIBLES.includes(m)) return true;
  // une forme avec préfixe : « db-password », « client_secret », « x-api-key »
  return SENSIBLES.some((k) => m.endsWith(`-${k}`) || m.endsWith(`_${k}`) || m.endsWith(`.${k}`));
};
export function masquerLigne(cmd: string): string {
  const mots = masque.redact(cmd).split(' ');
  for (let i = 0; i < mots.length - 1; i++) if (mots[i].startsWith('-') || /^[A-Za-z]/.test(mots[i])) { if (estSensible(mots[i]) && mots[i + 1] && !mots[i + 1].startsWith('-') && !estSensible(mots[i + 1])) { mots[i + 1] = '***'; i++; } }
  return mots.join(' ');
}
const sansSecret = <P extends { cmd: string }>(p: P): P => ({ ...p, cmd: masquerLigne(p.cmd) });

const read = (f: string) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
export const human = (b: number) => { const u = ['o', 'Ko', 'Mo', 'Go', 'To']; let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; } return `${b < 10 && i ? b.toFixed(1).replace('.', ',') : Math.round(b)} ${u[i]}`; };

/** /proc/stat → pourcentage d'occupation entre deux lectures. */
export function cpuTimes(stat = read('/proc/stat')): { idle: number; total: number } | undefined {
  const l = stat.split('\n').find((x) => x.startsWith('cpu ')); if (!l) return undefined;
  const v = l.trim().split(/\s+/).slice(1).map(Number); const idle = v[3] + (v[4] ?? 0);
  return { idle, total: v.reduce((a, b) => a + b, 0) };
}
export function memInfo(text = read('/proc/meminfo')): { total: number; available: number } {
  const g = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0) * 1024;
  const total = g('MemTotal') || totalmem();
  return { total, available: g('MemAvailable') || freemem() };
}
export function netTotals(text = read('/proc/net/dev')): { rx: number; tx: number } {
  let rx = 0, tx = 0;
  for (const l of text.split('\n').slice(2)) { const [name, rest] = l.split(':'); if (!rest || /^\s*(lo|veth|docker|br-)/.test(name)) continue; const v = rest.trim().split(/\s+/).map(Number); rx += v[0]; tx += v[8]; }
  return { rx, tx };
}
export function disks(mounts = read('/proc/mounts')): Array<{ mount: string; fs: string; size: number; used: number; pct: number }> {
  const out: Array<{ mount: string; fs: string; size: number; used: number; pct: number }> = [], seen = new Set<string>();
  for (const l of mounts.split('\n')) {
    const [dev, mount, fs, opts = ''] = l.split(' ');
    // Disques en lecture seule (images squashfs, systèmes montés « ro ») : jamais « pleins » au sens utile.
    if (!dev?.startsWith('/dev/') || seen.has(dev) || /^\/(snap|boot\/efi)/.test(mount) || fs === 'squashfs' || /(^|,)ro(,|$)/.test(opts)) continue;
    seen.add(dev);
    try { const s = statfsSync(mount); const size = s.blocks * s.bsize, free = s.bavail * s.bsize; if (size > 0) out.push({ mount, fs, size, used: size - free, pct: Math.round(((size - free) / size) * 100) }); } catch { /* inaccessible */ }
  }
  return out;
}
export function temps(): Array<{ name: string; c: number }> {
  const out: Array<{ name: string; c: number }> = [];
  try { for (const z of readdirSync('/sys/class/thermal')) { if (!z.startsWith('thermal_zone')) continue; const c = Number(read(`/sys/class/thermal/${z}/temp`)) / 1000; if (c > 0 && c < 150) out.push({ name: read(`/sys/class/thermal/${z}/type`).trim() || z, c: Math.round(c) }); } } catch { /* pas de capteurs */ }
  return out;
}
/** Processus les plus gourmands (mémoire résidente ; le CPU vient de ps). */
export function topProcs(psOut: string, n = 8): Array<{ pid: number; cpu: number; mem: number; cmd: string }> {
  return psOut.trim().split('\n').slice(1).map((l) => { const m = /^\s*(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.*)$/.exec(l); return m ? { pid: Number(m[1]), cpu: Number(m[2]), mem: Number(m[3]), cmd: m[4].slice(0, 80) } : undefined; }).filter((x): x is { pid: number; cpu: number; mem: number; cmd: string } => Boolean(x)).sort((a, b) => b.cpu - a.cpu).slice(0, n);
}

let prevCpu = cpuTimes(), prevNet = { ...netTotals(), at: Date.now() };
/** Instantané partagé (utilisé aussi par Hydre, Arche, Forseti). */
export function snapshot(): { cpu: number; mem: { total: number; used: number; pct: number }; net: { rx: number; tx: number }; load: number[]; disks: ReturnType<typeof disks>; temps: ReturnType<typeof temps>; uptime: number; cores: number } {
  const c = cpuTimes(); let cpu = 0;
  if (c && prevCpu && c.total > prevCpu.total) cpu = Math.round((1 - (c.idle - prevCpu.idle) / (c.total - prevCpu.total)) * 100);
  prevCpu = c;
  const n = netTotals(), dt = Math.max(1, (Date.now() - prevNet.at) / 1000);
  const net = { rx: Math.max(0, (n.rx - prevNet.rx) / dt), tx: Math.max(0, (n.tx - prevNet.tx) / dt) };
  prevNet = { ...n, at: Date.now() };
  const m = memInfo();
  return { cpu, mem: { total: m.total, used: m.total - m.available, pct: Math.round(((m.total - m.available) / m.total) * 100) }, net, load: loadavg(), disks: disks(), temps: temps(), uptime: uptime(), cores: cpus().length };
}

const tone = (p: number, warn = 80, bad = 92) => (p >= bad ? 'mauvais' : p >= warn ? 'attention' : 'bon') as Kpi['tone'];
const TONE: Record<Lvl, Kpi['tone']> = { ok: 'bon', suivre: 'neutre', attention: 'attention', grave: 'mauvais' };
const WORD: Record<Lvl, string> = { ok: 'bon', suivre: 'à suivre', attention: 'attention', grave: 'grave' };
const limits = (ctx: ModCtx, k: string): Limits => ({ ...DEFAULT_LIMITS[k], ...((ctx.settings.seuils as Record<string, Partial<Limits>> | undefined)?.[k] ?? {}) });
const rate = (b: number) => `${human(b)}/s`;
const mbps = (b: number) => `${(b * 8 / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mb/s`;
const dur = (s: number) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600); return d ? `${d} j ${h} h` : `${h} h ${Math.floor((s % 3600) / 60)} min`; };
const PERIODS: Record<string, number> = { '1h': 3600_000, '24h': 864e5, '7j': 7 * 864e5, '30j': 30 * 864e5, '1an': 365 * 864e5 };

// Les mesures lentes (programmes extérieurs) : toutes les 10 minutes seulement.
/** Le nom de l'appli Tirésias (santé détaillée des disques) si elle est installée. */
const tiresias = (ctx: ModCtx) => ctx.modules().find((m) => m.id === 'durinn')?.name;
let last: Health | undefined, extra: { at: number; smart: Array<{ dev: string } & NonNullable<ReturnType<typeof parseSmart>>>; gpu: ReturnType<typeof parseNvidia>; who: ReturnType<typeof parseWho> } = { at: 0, smart: [], gpu: [], who: [] };
async function slow(ctx: ModCtx): Promise<void> {
  if (Date.now() - extra.at < 600_000) return;
  extra.at = Date.now();
  const gpu = await ctx.run('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw', '--format=csv,noheader,nounits'], { timeoutMs: 8000 }).catch(() => ({ code: 1, out: '', err: '' }));
  const who = await ctx.run('who', [], { timeoutMs: 4000 }).catch(() => ({ code: 1, out: '', err: '' }));
  const smart: typeof extra.smart = [];
  const scan = await ctx.run('smartctl', ['--scan'], { timeoutMs: 8000, sudo: true }).catch(() => ({ code: 1, out: '', err: '' }));
  for (const dev of scan.out.split('\n').map((l) => l.split(' ')[0]).filter((d) => /^\/dev\/[\w/]+$/.test(d)).slice(0, 12)) {
    const r = await ctx.run('smartctl', ['-H', '-A', '-i', '-j', dev], { timeoutMs: 15000, sudo: true }).catch(() => ({ code: 1, out: '', err: '' }));
    const x = parseSmart(r.out); if (x) smart.push({ dev, ...x });
  }
  extra = { at: extra.at, smart, gpu: gpu.code === 0 ? parseNvidia(gpu.out) : [], who: who.code === 0 ? parseWho(who.out) : [] };
}
// La veille garde ses relevés (fenêtre d'une minute) ; ce qui est lu pour la page ou une réponse a les siens (PAGE).
// Sous Windows, les disques, le réseau et les processus viennent des outils de Windows (une lecture à la fois, gardée
// 4 secondes, 12 secondes au plus) : la page qui se relit toutes les 5 secondes n'en lance jamais deux à la fois.
let lastPage: Health | undefined;
const lectureWindows = (ctx: ModCtx) => (systemeLu() === 'win32' ? LECTEUR_WINDOWS.lire(ctx.run) : Promise.resolve(undefined));
async function current(ctx: ModCtx, age = 20_000): Promise<Health> {
  const t = Date.now(); if (last && t >= last.at && t - last.at < age) return last; if (lastPage && t >= lastPage.at && t - lastPage.at < age) return lastPage;
  const w = await lectureWindows(ctx);
  return (lastPage = health(Date.now(), undefined, PAGE, w));
}
/** Ce qui n'est pas lu sur ce système, en une phrase (« sous Windows » ou « sur ce système »). */
const surCeSysteme = (h: Health) => (h.systeme === 'win32' ? 'sous Windows' : 'sur ce système');
const enListe = (l: string[]) => l.join(', ').replace(/, ([^,]*)$/, ' et $1');
/** Ce qui n'a pas été lu cette fois (hors de Linux), en mots. */
// Sous Windows, la « charge » de Linux n'existe pas : à sa place, la file d'attente du processeur, nommée pour ce qu'elle est.
const pasLus = (h: Health): string[] => [...(h.lu.fs ? [] : ['les disques']), ...(h.lu.net ? [] : ['le réseau']), ...(h.lu.capteurs ? [] : ['les capteurs']), ...(h.lu.load || h.fileProcesseur !== undefined ? [] : ['la charge']), ...(h.lu.procs ? [] : ['les processus'])];
/** Pourquoi les températures de Windows ne sont pas montrées (rien quand elles le sont). */
const raisonCapteurs = (h: Health): string | undefined => (h.systeme !== 'win32' || h.lu.capteurs || !h.capteursWindows ? undefined
  : h.capteursWindows === 'verification' ? 'la température donnée par Windows est montrée dès qu\'elle a bougé une fois (une valeur qui ne bouge jamais n\'est pas une mesure)'
    : h.capteursWindows === 'fixe' ? 'Windows ne donne pas cette mesure sur cette machine (sa valeur n\'a pas bougé en 10 minutes : ce n\'est pas une vraie température)'
      : 'Windows ne donne pas cette mesure sur cette machine (sans outil du fabricant ni droits d\'administrateur)');
/** La phrase « ce qu'Odin lit sur ce système » (hors de Linux). */
const phraseNonLus = (h: Health) => {
  const pas = pasLus(h), win = h.systeme === 'win32', rc = raisonCapteurs(h);
  return `Odin lit ${enListe(['le processeur', 'la mémoire', ...(h.lu.fs ? ['les disques'] : []), ...(h.lu.net ? ['le réseau'] : []), ...(h.lu.procs ? ['les processus'] : []), ...(h.fileProcesseur !== undefined ? ['la file d\'attente du processeur'] : []), ...(h.lu.capteurs ? ['les températures'] : [])])} de cette machine.`
    + (pas.length ? ` ${enListe(pas).replace(/^./, (c) => c.toUpperCase())} ${pas.length > 1 || /^les /.test(pas[0]) ? 'ne sont pas encore lus' : `n'est pas encore ${/^la /.test(pas[0]) ? 'lue' : 'lu'}`} ${surCeSysteme(h)} : rien n'est montré à ${pas.length > 1 || /^les /.test(pas[0]) ? 'leur' : 'sa'} place.` : '')
    + (h.lu.fs && !h.lu.net ? ' Le débit du réseau et des disques se mesure entre deux lectures.' : '')
    + (win && h.fileProcesseur !== undefined ? ' La charge de Linux n\'existe pas sous Windows : à sa place, Odin montre la file d\'attente du processeur (les programmes prêts qui attendent leur tour).' : '')
    + (rc ? ` Températures : ${rc}.` : '')
    + (win && h.lu.procs && (h.procsWin ?? []).some((p) => !p.user) ? ' Le compte d\'un processus est montré quand Windows le donne sans droits d\'administrateur ; sinon « — ».' : '');
};
/** Les processus de la machine d'Odin sous Windows (lus par les outils de Windows), lignes de commande masquées. */
const procsWindows = (h: Health) => (h.procsWin ?? []).map((p) => ({ ...sansSecret(p), user: p.user ? masquerLigne(p.user) : '' }));
/** Les processus du cœur de Windows : arrêtés, la machine plante ou se ferme. « Arrêter » les refuse. */
const COEUR_WINDOWS = new Set(['system', 'registry', 'smss.exe', 'csrss.exe', 'wininit.exe', 'winlogon.exe', 'services.exe', 'lsass.exe', 'lsaiso.exe', 'svchost.exe', 'dwm.exe', 'fontdrvhost.exe', 'memory compression', 'secure system']);
/** Le relevé rendu tel quel (action « etat ») : sans les processus de Windows, dont les lignes de commande ne sont pas encore masquées. */
const sansLignes = (h: Health): Omit<Health, 'procsWin'> => { const { procsWin: _p, ...reste } = h; return reste; };
/** Sous Windows : ce qu'est un processus, d'après la dernière lecture d'Odin lui-même (jamais d'après la page). */
const decritWindows = (pid: number) => { const p = systemeLu() === 'win32' ? LECTEUR_WINDOWS.dernier?.procs.find((x) => x.pid === pid) : undefined; return p ? { cmd: p.cmd || p.nom, user: '' } : undefined; };
/** Les applis qui ont les écrans d'administration (services, journaux, comptes, terminal) : un lien depuis Hygie. */
// Seulement les applis présentes, actives, et auxquelles la personne qui regarde a droit (un membre sans le droit n'a pas de lien).
const liensAdmin = (ctx: ModCtx) => { const act = lireActivation(ctx.home); return ['hermod', 'mimisbrunnr'].map((id) => ctx.modules().find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => Boolean(m) && activeDans(act, m!.id) && !refusAppli(m!.id)).map((m) => ({ id: m.id, nom: m.name })); };
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

/**
 * Le tableau de la page (l'écran d'un coup d'œil) : tout ce qui est lu sur la machine d'Odin, chaque valeur avec son
 * niveau ; ce qui n'est pas lu est `null` (la page le dit), jamais un zéro. Les processus triés comme demandé.
 */
async function tableau(ctx: ModCtx, tri: Tri): Promise<Record<string, unknown>> {
  const h = await current(ctx, 3_000), lv = (v: number, k: string) => level(v, limits(ctx, k)), lu = h.lu, mp = pct(h.mem.used, h.mem.total);
  let liste: ReturnType<typeof parsePsLarge> | null = null, triPris: Exclude<Tri, 'auto'> = 'processeur';
  if (lu.procs && h.procsWin) { const t = trierProcs(procsWindows(h), tri, lu.cpu ? h.cpu.total : undefined, lu.mem ? mp : undefined); triPris = t.tri; liste = t.procs.slice(0, 60); }
  else if (lu.procs) {
    const r = await ctx.run('ps', ['-eo', PS_LARGE], { timeoutMs: 15_000 }).catch(() => ({ code: 1, out: '', err: '' }));
    const l = r.code === 0 ? parsePsLarge(r.out) : [];
    if (l.length) { const t = trierProcs(l, tri, lu.cpu ? h.cpu.total : undefined, lu.mem ? mp : undefined); triPris = t.tri; liste = t.procs.slice(0, 60).map(sansSecret); }
  }
  const seuils = Object.fromEntries(Object.keys(DEFAULT_LIMITS).map((k) => [k, limits(ctx, k)]));
  return {
    at: h.at, systeme: h.systeme, nonLu: surCeSysteme(h), ...(h.systeme !== 'linux' ? { phraseNonLus: phraseNonLus(h) } : {}), host: h.host, os: h.os, uptime: h.uptime, cores: h.cores, lu,
    cpu: lu.cpu ? { total: h.cpu.total, niveau: lv(h.cpu.total, 'cpu'), parCoeur: h.cpu.perCore.map((v) => ({ v, niveau: lv(v, 'cpu') })), ...(lu.detailCpu ? { user: h.cpu.user, system: h.cpu.system, iowait: h.cpu.iowait, steal: h.cpu.steal, niveauAttente: lv(h.cpu.iowait, 'iowait') } : {}) } : null,
    mem: lu.mem ? { total: h.mem.total, used: h.mem.used, free: h.mem.available, pct: mp, niveau: lv(Math.round(mp), 'mem'), ...(h.systeme === 'linux' ? { buffers: h.mem.buffers, cached: h.mem.cached } : {}) } : null,
    swap: lu.swap ? { total: h.mem.swapTotal, used: h.mem.swapUsed, free: h.mem.swapTotal - h.mem.swapUsed, pct: pct(h.mem.swapUsed, h.mem.swapTotal), niveau: lv(pct(h.mem.swapUsed, h.mem.swapTotal), 'swap') } : null,
    load: lu.load && h.load.length >= 3 ? { l1: h.load[0], l5: h.load[1], l15: h.load[2], niveau: lv(h.load[0] / Math.max(1, h.cores), 'load') } : null,
    // Windows : la file d'attente du processeur (pas la charge de Linux : un autre chiffre, sans les seuils de la charge).
    fileAttente: h.fileProcesseur !== undefined ? { v: h.fileProcesseur } : null,
    // Windows : la lecture des disques, du réseau et des processus est gardée 9 s ; la page dit son heure quand elle précède `at`.
    ...(h.windowsA !== undefined ? { windowsA: h.windowsA } : {}),
    net: lu.net ? h.net.filter((n) => n.kind !== 'conteneurs').map((n) => ({ ...n })) : null,
    io: lu.io ? h.io.map((d) => ({ ...d })) : null,
    fs: lu.fs ? h.fs.map((f) => ({ mount: f.mount, dev: f.dev, fs: f.fs, size: f.size, used: f.used, free: f.free, pct: f.pct, niveau: lv(f.pct, 'fs') })) : null,
    ...(raisonCapteurs(h) ? { raisonCapteurs: raisonCapteurs(h) } : {}),
    capteurs: lu.capteurs ? h.sensors.map((x) => ({ label: x.label, kind: x.kind, value: x.value, ...(x.crit ? { crit: x.crit } : {}), ...(x.kind === 'temp' ? { niveau: lv(x.value, 'temp') } : {}) })) : null,
    batteries: h.batteries, raid: h.raid,
    smart: extra.smart, gpu: extra.gpu.map((g) => ({ ...g, niveau: lv(g.util, 'gpu') })), who: extra.who,
    taches: lu.procs ? h.procs : null, tcp: lu.tcp ? h.tcp : null,
    // « Arrêter » : sous Linux (signal TERM) et sous Windows (Windows demande au programme de se fermer, sans le forcer).
    processus: { tri: triPris, demande: tri, liste, arret: h.systeme === 'linux' || h.systeme === 'win32' },
    seuils, tiresias: tiresias(ctx) ?? null, liens: liensAdmin(ctx), suivi: suiviPourPage(ctx),
  };
}

// ---------------- Les postes suivis en continu (toutes les 5 minutes, par SSH) ----------------
/** Le nom d'un poste à montrer : son nom dans le coffre, jamais son adresse (un poste nommé par son adresse devient « Poste n° … »). */
function nomPublic(home: string, m: Machine | undefined, id: string): string {
  if (!m) return 'Poste retiré du coffre';
  if (m.label.trim().toLowerCase() !== m.host.trim().toLowerCase()) return m.label;
  const k = listMachines(home).findIndex((x) => x.id === m.id);
  return `Poste n° ${k >= 0 ? k + 1 : id.slice(-4)}`;
}
/** Pour un essai : lire les postes autrement que par le vrai SSH (tout le reste du chemin est le vrai). */
let posteDuSuivi: (ctx: ModCtx, id: string) => Poste = posteDe;
export function posteSuiviPour(f?: (ctx: ModCtx, id: string) => Poste): void { posteDuSuivi = f ?? posteDe; }
/**
 * Ce que le poste écrit pour le suivi : la sonde, ses compteurs du réseau et des disques (deux lectures de fichiers de
 * Linux, rien d'installé, rien d'écrit ; un Mac n'en a pas : non lus), puis ses 30 processus les plus gourmands (si
 * « ps » sait les trier). Une commande constante : rien de venu d'ailleurs n'y entre.
 */
const sondeSuivi = () => `${SONDE_POSTE}; echo ---NET; cat /proc/net/dev 2>/dev/null; echo ---IO; cat /proc/diskstats 2>/dev/null; echo ---PS; ps -eo pid,user,pcpu,pmem,rss,stat,time,args --sort -pcpu 2>/dev/null | head -n 31`;
/** Une rubrique « ---NOM » de la réponse du poste (jusqu'à la rubrique suivante). Pur. */
function rubrique(out: string, nom: string): string {
  const l = out.split('\n'), i = l.findIndex((x) => x.trim() === `---${nom}`); if (i < 0) return '';
  const j = l.findIndex((x, k) => k > i && /^---[A-Z]+$/.test(x.trim()));
  return l.slice(i + 1, j < 0 ? undefined : j).join('\n');
}
/** Les compteurs bruts d'un poste Linux (durée d'allumage, réseau par carte, disques), bornés ; rien si sa durée d'allumage n'est pas lue. Pur. */
export function compteursPoste(out: string): Compteurs | undefined {
  const duree = Number(rubrique(out, 'DUREE').trim().split(/\s+/)[0]);
  if (!Number.isFinite(duree) || duree <= 0) return undefined;
  const ok = (...x: number[]) => x.every((v) => Number.isFinite(v) && v >= 0);
  // Les cartes des conteneurs (jamais montrées) passent après les autres : un poste plein de conteneurs garde ses vraies cartes.
  const cartes = [...parseNetDev(rubrique(out, 'NET'))].filter(([, v]) => ok(v.rx, v.tx)), conteneur = ([n]: [string, unknown]) => ifKind(n) === 'conteneurs';
  const net = [...cartes.filter((c) => !conteneur(c)), ...cartes.filter(conteneur)].slice(0, MAX_CARTES_POSTE).map(([name, v]) => ({ name: name.slice(0, 40), rx: v.rx, tx: v.tx, erreurs: (Number.isFinite(v.rxErr) ? v.rxErr : 0) + (Number.isFinite(v.txErr) ? v.txErr : 0) }));
  const io = [...parseDiskstats(rubrique(out, 'IO'))].filter(([, v]) => ok(v.read, v.write, v.busyMs)).slice(0, MAX_IO_POSTE).map(([name, v]) => ({ name: name.slice(0, 40), read: v.read, write: v.write, busyMs: v.busyMs }));
  if (!net.length && !io.length) return undefined;
  return { duree, net, io };
}
/** Un poste suivi, lu une fois. */
async function lirePosteSuivi(ctx: ModCtx, id: string): Promise<{ nom: string; releve: Releve }> {
  const m = findMachine(ctx.home, id);
  if (!m || m.id !== id) throw new Error('poste inconnu');
  const p = posteDuSuivi(ctx, id), r = await p.run('sh', ['-c', sondeSuivi()], { timeoutMs: 30_000 });
  if (!/---SYS/.test(r.out)) throw new Error(r.code === 0 ? 'réponse vide' : 'pas de réponse');
  const k = r.out.search(/^---PS\s*$/m), e = lireSonde('', k >= 0 ? r.out.slice(0, k) : r.out), procs = k >= 0 ? parsePs(r.out.slice(k).split('\n').slice(1).join('\n')).slice(0, 30).map(sansSecret) : [], cpt = compteursPoste(k >= 0 ? r.out.slice(0, k) : r.out);
  return { nom: nomPublic(ctx.home, m, id), releve: { systeme: e.systeme, noyau: e.noyau, allumeDepuis: e.allumeDepuis, coeurs: e.coeurs, ...(e.cpu !== undefined ? { cpu: e.cpu, attente: e.attente } : {}), charge: e.charge, ...(e.mem ? { mem: e.mem } : {}), disques: e.disques.slice(0, MAX_DISQUES_POSTE).map((d) => ({ ...d, mount: d.mount.slice(0, 120) })), ...(procs.length ? { procs } : {}), ...(cpt ? { compteurs: cpt } : {}) } };
}
/** Un poste qui monte des centaines de dossiers (partages réseau…) ne crée pas des centaines de séries et d'alertes à chaque passage. */
const MAX_DISQUES_POSTE = 24;
const cleSerie = (x: string) => x.replace(/[^\w.-]/g, '_').replace(/^_+/, '') || 'racine';
const prefixePoste = (id: string) => `eir.poste.${cleSerie(id)}.`;
/** Après la lecture d'un poste : ses mesures rangées (courbes), ses alertes (disque plein, mémoire saturée, poste muet). */
function apresPoste(ctx: ModCtx, e: EtatPoste, avant: EtatPoste['etat']): void {
  // Jamais lu (le nom vient de la lecture) : le nom du coffre, sans adresse.
  if (e.nom === e.id) { const m = findMachine(ctx.home, e.id); e.nom = nomPublic(ctx.home, m && m.id === e.id ? m : undefined, e.id); }
  if (e.etat === 'injoignable') {
    // Un poste retiré du coffre n'est plus lu (rien n'est tenté) : pas d'alerte « ne répond plus » pour lui.
    if (avant !== 'injoignable' && findMachine(ctx.home, e.id)?.id === e.id) ctx.alert({ level: 'moyenne', title: `${e.nom} ne répond plus`, detail: `Hygie suit ce poste toutes les 5 minutes par SSH : ${e.raison ?? 'pas de réponse'}.`, key: `poste:${e.id}:muet`, steps: ['Vérifie qu\'il est allumé et sur le même réseau.', 'Hygie le relit tout seul au prochain passage.'] });
    return;
  }
  const r = e.releve; if (!r) return;
  const pre = prefixePoste(e.id), mp = r.mem && r.mem.total > 0 ? Math.round((r.mem.utilisee / r.mem.total) * 1000) / 10 : undefined;
  const s: Record<string, number> = { ...(r.cpu !== undefined ? { [`${pre}cpu`]: r.cpu } : {}), ...(r.attente !== undefined ? { [`${pre}cpu.iowait`]: r.attente } : {}), ...(mp !== undefined ? { [`${pre}mem`]: mp } : {}), ...(r.charge.length >= 3 ? { [`${pre}load1`]: r.charge[0], [`${pre}load5`]: r.charge[1], [`${pre}load15`]: r.charge[2] } : {}) };
  for (const d of r.disques) s[`${pre}fs.${d.mount === '/' ? 'racine' : cleSerie(d.mount.slice(1).replace(/\//g, '.'))}`] = d.pct;
  // Le réseau (par carte, et le total sans les conteneurs ni les VPN, comme pour la machine d'Odin) et le débit des disques.
  if (r.reseau) {
    const cartes = r.reseau.filter((n) => n.kind !== 'conteneurs');
    for (const n of cartes) { s[`${pre}net.${cleSerie(n.name)}.rx`] = Math.round(n.rx); s[`${pre}net.${cleSerie(n.name)}.tx`] = Math.round(n.tx); }
    s[`${pre}net.rx`] = Math.round(cartes.filter((n) => n.kind !== 'vpn').reduce((a, n) => a + n.rx, 0)); s[`${pre}net.tx`] = Math.round(cartes.filter((n) => n.kind !== 'vpn').reduce((a, n) => a + n.tx, 0));
  }
  for (const d of r.debits ?? []) { s[`${pre}io.${cleSerie(d.name)}.lecture`] = Math.round(d.read); s[`${pre}io.${cleSerie(d.name)}.ecriture`] = Math.round(d.write); }
  metrics()?.put(s);
  const fsL = limits(ctx, 'fs'), memL = limits(ctx, 'mem');
  for (const d of r.disques) if (d.pct >= fsL.grave) ctx.alert({ level: d.pct >= 97 ? 'critique' : 'haute', title: `${e.nom} : disque ${d.mount} plein à ${Math.round(d.pct)} %`, detail: `Reste ${human(d.libre)}.`, key: `poste:${e.id}:disk:${d.mount}`, lien: 'eir-alerte-saturation', steps: ['Regarde ce qui prend de la place sur ce poste (gros fichiers, journaux, sauvegardes).', 'Vide les corbeilles et les vieux journaux.', 'Ou ajoute un disque.'] });
  if (mp !== undefined && mp >= Math.max(95, memL.grave)) ctx.alert({ level: 'haute', title: `${e.nom} : mémoire saturée (${Math.round(mp)} %)`, key: `poste:${e.id}:mem`, lien: 'eir-alerte-saturation', steps: ['Regarde les processus de ce poste qui consomment le plus de mémoire (choisis-le dans « Sur quel poste ? »).', 'Redémarre le programme fautif.'] });
}
/** Lance un passage du suivi s'il est dû, sans l'attendre (la veille de la machine d'Odin n'attend jamais un poste). */
export function suivreLesPostes(ctx: ModCtx): Promise<void> {
  if (!postesSuivis(ctx.settings).length && !SUIVI.etats.size) return Promise.resolve();
  return SUIVI.passage(ctx, () => Date.now(), (id) => lirePosteSuivi(ctx, id), (e, avant) => apresPoste(ctx, e, avant)).catch(() => {});
}
/** L'état d'un poste suivi pour la page : « ok » (mesures fraîches), « ancien », « injoignable » ou « attente ». */
function etatPage(ctx: ModCtx, id: string, t: number) {
  const e = SUIVI.etats.get(id), m = findMachine(ctx.home, id), f = frais(e, t);
  return { e, f, r: f ? e!.releve : undefined, nom: e?.nom && e.nom !== id ? e.nom : nomPublic(ctx.home, m && m.id === id ? m : undefined, id), etat: f ? 'ok' : e?.etat === 'injoignable' ? 'injoignable' : e?.etat === 'ok' ? 'ancien' : 'attente' };
}
const memPct = (r: Releve | undefined) => (r?.mem && r.mem.total > 0 ? Math.round((r.mem.utilisee / r.mem.total) * 1000) / 10 : undefined);
/** Le bloc « Postes suivis » de la page : chaque poste suivi, son état, et les postes qu'on peut suivre (noms seulement). */
function suiviPourPage(ctx: ModCtx): Record<string, unknown> {
  const ids = postesSuivis(ctx.settings), t = Date.now(), lv = (v: number, k: string) => level(v, limits(ctx, k));
  const postes = ids.map((id) => {
    const { e, r, nom, etat } = etatPage(ctx, id, t), mp = memPct(r), plein = r?.disques.length ? r.disques.reduce((a, d) => (d.pct > a.pct ? d : a)) : undefined;
    return { id, nom, etat, ...(e?.mesureA !== undefined ? { mesureA: e.mesureA } : {}), ...(e?.etat === 'injoignable' ? { injoignableDepuis: e.injoignableDepuis, raison: e.raison } : {}),
      ...(r ? { cpu: r.cpu !== undefined ? { v: r.cpu, niveau: lv(r.cpu, 'cpu') } : null, mem: mp !== undefined ? { v: mp, niveau: lv(mp, 'mem') } : null, disque: plein ? { mount: plein.mount, v: plein.pct, niveau: lv(plein.pct, 'fs') } : null, charge: r.charge.length ? r.charge[0] : null } : {}) };
  });
  const proposables = listMachines(ctx.home).filter((m) => m.via !== 'smb' && !ids.includes(m.id)).map((m) => ({ id: m.id, nom: nomPublic(ctx.home, m, m.id) }));
  return { postes, proposables, periodeMin: PERIODE_SUIVI / 60_000, max: MAX_SUIVIS };
}
/** Le tableau d'un poste suivi : ses dernières mesures, seulement si elles sont fraîches ; sinon son état (« pas joignable depuis … »). */
function tableauPoste(ctx: ModCtx, id: string, tri: Tri): Record<string, unknown> | undefined {
  if (!postesSuivis(ctx.settings).includes(id)) return undefined;
  const t = Date.now(), { e, f, r, nom, etat } = etatPage(ctx, id, t), lv = (v: number, k: string) => level(v, limits(ctx, k)), mp = memPct(r);
  const procs = r?.procs ? trierProcs(r.procs, tri, r.cpu, mp) : undefined;
  const seuils = Object.fromEntries(Object.keys(DEFAULT_LIMITS).map((k) => [k, limits(ctx, k)]));
  return {
    // `sansDebit` : pourquoi le réseau et le débit des disques n'ont pas de chiffre cette fois (premier passage, poste
    // redémarré, relevés trop éloignés) ; absent avec `net` à null : le poste ne les donne pas (un Mac).
    poste: { id, nom, etat, frais: f, periodeMin: PERIODE_SUIVI / 60_000, ...(e?.mesureA !== undefined ? { mesureA: e.mesureA } : {}), ...(e?.etat === 'injoignable' ? { injoignableDepuis: e.injoignableDepuis, raison: e.raison } : {}), ...(r?.sansDebit ? { sansDebit: r.sansDebit } : {}) },
    at: f ? e!.mesureA : t, systeme: 'distant', nonLu: 'sur ce poste', host: nom, os: r ? `${r.systeme}${r.noyau ? ` ${r.noyau}` : ''}` : '', uptime: r?.allumeDepuis ?? 0, cores: r?.coeurs ?? 0,
    lu: { cpu: r?.cpu !== undefined, detailCpu: false, mem: mp !== undefined, swap: false, load: Boolean(r && r.charge.length >= 3), net: Boolean(r?.reseau), io: Boolean(r?.debits), fs: Boolean(r?.disques.length), capteurs: false, procs: Boolean(procs), tcp: false },
    cpu: r?.cpu !== undefined ? { total: r.cpu, niveau: lv(r.cpu, 'cpu'), parCoeur: [], ...(r.attente !== undefined ? { iowait: r.attente, niveauAttente: lv(r.attente, 'iowait') } : {}) } : null,
    mem: r?.mem && mp !== undefined ? { total: r.mem.total, used: r.mem.utilisee, free: r.mem.total - r.mem.utilisee, pct: mp, niveau: lv(Math.round(mp), 'mem') } : null,
    swap: null, load: r && r.charge.length >= 3 ? { l1: r.charge[0], l5: r.charge[1], l15: r.charge[2], niveau: lv(r.charge[0] / Math.max(1, r.coeurs), 'load') } : null,
    // Les mêmes cartes « Réseau » et « Débit des disques » qu'à la machine d'Odin (noms de cartes et de disques : écrits par le poste, montrés comme du texte).
    net: r?.reseau ? r.reseau.filter((n) => n.kind !== 'conteneurs').map((n) => ({ ...n })) : null, io: r?.debits ? r.debits.map((d) => ({ ...d })) : null,
    fs: r?.disques.length ? r.disques.map((d) => ({ mount: d.mount, dev: d.mount, fs: '', size: d.taille, used: d.taille - d.libre, free: d.libre, pct: d.pct, niveau: lv(d.pct, 'fs') })) : null,
    capteurs: null, batteries: [], raid: [], smart: [], gpu: [], who: [], taches: null, tcp: null,
    // Pas de bouton « Arrêter » pour un autre poste : ce bouton agit sur la machine d'Odin.
    processus: { tri: procs?.tri ?? 'processeur', demande: tri, liste: procs ? procs.procs : null, arret: false },
    seuils, tiresias: null, liens: liensAdmin(ctx),
  };
}
/** Les courbes d'une période, sur une grille d'heures régulière : null pour un instant sans relevé. */
const COURBES: Array<{ titre: string; unite: string; series: Array<{ nom: string; serie: string; facteur?: number }> }> = [
  { titre: 'Processeur', unite: '%', series: [{ nom: 'Processeur', serie: 'eir.cpu' }, { nom: 'Attente disque', serie: 'eir.cpu.iowait' }] },
  { titre: 'Mémoire', unite: '%', series: [{ nom: 'Mémoire', serie: 'eir.mem' }, { nom: 'Échange', serie: 'eir.swap' }] },
  { titre: 'Charge', unite: '', series: [{ nom: '1 min', serie: 'eir.load1' }, { nom: '5 min', serie: 'eir.load5' }, { nom: '15 min', serie: 'eir.load15' }] },
  { titre: 'Réseau', unite: 'Mb/s', series: [{ nom: 'Reçu', serie: 'eir.net.rx', facteur: 8 / 1e6 }, { nom: 'Envoyé', serie: 'eir.net.tx', facteur: 8 / 1e6 }] },
  // Windows seulement (ailleurs la série n'existe pas, la courbe n'est pas dessinée).
  { titre: 'File d\'attente du processeur', unite: '', series: [{ nom: 'Programmes en attente', serie: 'eir.fileattente' }] },
];
export function courbes(periode: string, maintenant = Date.now(), pre = 'eir.'): { periode: string; de: number; a: number; courbes: Array<{ titre: string; unite: string; t: number[]; series: Array<{ nom: string; points: Array<number | null> }> }> } {
  const m = metrics(), span = PERIODS[periode] ?? PERIODS['24h'], de = maintenant - span, out: ReturnType<typeof courbes>['courbes'] = [];
  if (!m) return { periode, de, a: maintenant, courbes: out };
  // La même grille que le magasin de mesures (des paquets de `pas`) : chaque instant de la période a sa case, avec
  // l'heure de son début ; une case sans relevé (Odin éteint) vaut null, et la page n'y trace rien.
  const N = 90, pas = Math.max(60_000, Math.ceil(span / N / 60_000) * 60_000), grille: number[] = [];
  for (let t = Math.floor(de / pas) * pas; t <= maintenant; t += pas) grille.push(t);
  const faire = (titre: string, unite: string, defs: Array<{ nom: string; serie: string; facteur?: number }>) => {
    const lues = defs.map((d) => ({ d, s: new Map(m.series(d.serie, de, maintenant, N).map((x) => [x.t, x.avg])) })).filter((x) => x.s.size);
    // Au moins deux instants lus, sinon pas de courbe.
    if (!lues.length || !lues.some((x) => x.s.size >= 2)) return;
    out.push({ titre, unite, t: grille, series: lues.map((x) => ({ nom: x.d.nom, points: grille.map((k) => (x.s.has(k) ? Math.round(x.s.get(k)! * (x.d.facteur ?? 1) * 100) / 100 : null)) })) });
  };
  // Un poste suivi a ses séries sous « eir.poste.<identifiant>. » : les mêmes courbes, avec ce préfixe.
  for (const c of COURBES) faire(c.titre, c.unite, c.series.map((x) => ({ ...x, serie: pre + x.serie.slice(4) })));
  // Un disque : « racine » est « / », une lettre seule est un disque de Windows (« C: »).
  const fs = m.names(`${pre}fs.`), nomFs = (n: string) => { const k = n.slice(pre.length + 3); return k === 'racine' ? '/' : /^[a-z]$/.test(k) ? `${k.toUpperCase()}:` : `/${k.replace(/\./g, '/')}`; };
  if (fs.length) faire('Disques (place)', '%', fs.slice(0, 6).map((n) => ({ nom: nomFs(n), serie: n })));
  const temp = m.names(`${pre}temp.`); if (temp.length) faire('Températures', '°C', temp.slice(0, 6).map((n) => ({ nom: n.slice(pre.length + 5), serie: n })));
  return { periode, de, a: maintenant, courbes: out };
}

// ---------------- Un autre poste (Linux ou Mac), lu par SSH ----------------
export interface EtatDistant { poste: string; systeme: string; hote: string; noyau: string; allumeDepuis: number; coeurs: number; cpu?: number; attente?: number; charge: number[]; mem?: { total: number; utilisee: number; echange: number }; disques: Array<{ mount: string; pct: number; libre: number; taille: number }> }
/** Ce que le poste écrit quand on lui demande son état : une suite de rubriques « ---NOM ». */
const SONDE_POSTE = 'echo ---SYS; uname -s; uname -n; uname -r; echo ---STAT; head -1 /proc/stat 2>/dev/null; sleep 1; head -1 /proc/stat 2>/dev/null; echo ---MEM; cat /proc/meminfo 2>/dev/null; echo ---CHARGE; cat /proc/loadavg 2>/dev/null || uptime; echo ---DUREE; cat /proc/uptime 2>/dev/null; echo ---COEURS; nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null; echo ---DISQUES; df -P -k 2>/dev/null';
/** La réponse d'un poste à la sonde → son état. Pur. */
export function lireSonde(poste: string, out: string): EtatDistant {
  const r: Record<string, string[]> = {}; let cur = '';
  for (const l of out.split('\n')) { const m = /^---([A-Z]+)$/.exec(l.trim()); if (m) { cur = m[1]; r[cur] = []; } else if (cur) r[cur].push(l); }
  const sys = r.SYS ?? [], stat = (r.STAT ?? []).filter((l) => l.startsWith('cpu')), a = parseStat(stat[0] ?? '').get('cpu'), b = parseStat(stat[1] ?? '').get('cpu'), pc = a && b ? cpuPct(a, b) : undefined;
  const memTxt = (r.MEM ?? []).join('\n'), mem = /MemTotal/.test(memTxt) ? parseMem(memTxt) : undefined;
  const chargeTxt = (r.CHARGE ?? []).join(' '), charge = (/load averages?:\s*([\d.,]+)[ ,]+([\d.,]+)[ ,]+([\d.,]+)/.exec(chargeTxt)?.slice(1, 4) ?? chargeTxt.trim().split(/\s+/).slice(0, 3)).map((x) => Number(String(x).replace(',', '.'))).filter((x) => Number.isFinite(x));
  const virtuel = /^(tmpfs|devtmpfs|overlay|shm|none|udev|map|devfs|efivarfs)\b|^\/dev\/loop/;
  const disques = (r.DISQUES ?? []).slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c.length >= 6 && !virtuel.test(c[0]) && Number(c[1]) > 0 && !/^\/(snap|proc|sys|dev|run|boot\/efi|System\/Volumes\/(VM|Preboot|Update|xarts|iSCPreboot|Hardware))(\/|$)/.test(c.slice(5).join(' ')))
    .map((c) => ({ mount: c.slice(5).join(' '), taille: Number(c[1]) * 1024, libre: Number(c[3]) * 1024, utilise: Number(c[2]) * 1024, pct: Math.round((Number(c[2]) / Math.max(1, Number(c[2]) + Number(c[3]))) * 100) }));
  // Un même disque monté à deux endroits (mêmes taille, occupation et place libre) ne compte qu'une fois.
  const vus = new Set<string>(), uniques = disques.filter((d) => { const k = `${d.taille}|${d.utilise}|${d.libre}`; if (vus.has(k)) return false; vus.add(k); return true; }).map(({ utilise: _u, ...d }) => d);
  return { poste, systeme: /Darwin/i.test(sys[0] ?? '') ? 'macOS' : (sys[0] ?? '').trim() || 'inconnu', hote: (sys[1] ?? '').trim(), noyau: (sys[2] ?? '').trim(), allumeDepuis: Math.round(Number((r.DUREE ?? [])[0]?.trim().split(/\s+/)[0]) || 0), coeurs: Number((r.COEURS ?? [])[0]) || 0, ...(pc ? { cpu: pc.total, attente: pc.iowait } : {}), charge, ...(mem ? { mem: { total: mem.total, utilisee: mem.used, echange: mem.swapUsed } } : {}), disques: uniques };
}
async function etatDistant(p: Poste): Promise<EtatDistant> {
  const r = await p.run('sh', ['-c', SONDE_POSTE], { timeoutMs: 30_000 });
  if (r.code !== 0 && !/---SYS/.test(r.out)) throw new Error(`${p.nom} n'a pas répondu à la demande d'état${r.err.trim() ? ` : ${r.err.trim().split('\n').at(-1)!.slice(0, 160)}` : ''}`);
  return lireSonde(p.nom, r.out);
}
function texteDistant(e: EtatDistant, lv: (v: number, k: string) => string): string {
  const mp = e.mem ? Math.round((e.mem.utilisee / e.mem.total) * 100) : undefined;
  return [`${e.poste}${e.hote && e.hote !== e.poste ? ` (${e.hote})` : ''} · ${e.systeme}${e.noyau ? ` ${e.noyau}` : ''}${e.allumeDepuis ? ` · allumé depuis ${dur(e.allumeDepuis)}` : ''}`,
    `${e.cpu !== undefined ? `Processeur ${e.cpu} % (${lv(e.cpu, 'cpu')}) · ` : ''}${e.coeurs ? `${e.coeurs} cœurs · ` : ''}charge ${e.charge.map((x) => x.toFixed(1)).join(' / ') || '?'}${(e.attente ?? 0) > 5 ? ` · attente disque ${e.attente} %` : ''}`,
    ...(e.mem && mp !== undefined ? [`Mémoire ${human(e.mem.utilisee)} / ${human(e.mem.total)} (${mp} %, ${lv(mp, 'mem')})${e.mem.echange ? ` · échange ${human(e.mem.echange)}` : ''}`] : []),
    ...e.disques.map((d) => `Disque ${d.mount} : ${d.pct} % (${lv(d.pct, 'fs')}) · ${human(d.libre)} libres`)].join('\n');
}

export const eir: Module = {
  id: 'eir', name: 'Hygie', family: 'Machines',
  what: 'La santé de la machine en direct et dans le temps : processeur, mémoire, disques, réseau, capteurs, SMART, RAID, carte graphique, processus. Lisible d\'un coup d\'œil.',
  does: ['processeur par cœur, attente disque, vol de temps (VM), charge 1 / 5 / 15 min', 'mémoire, cache, échange (swap)', 'réseau par carte : filaire, Wi-Fi (signal), VPN, débit et erreurs', 'disques : place, débit lecture / écriture, occupation', 'capteurs : températures (avec seuil critique), ventilateurs, batterie', 'RAID logiciel (complet, dégradé, reconstruction)', 'santé SMART des disques (secteurs réalloués, usure des SSD)', 'carte graphique NVIDIA (charge, mémoire, température, watts)', 'processus : tri automatique, par processeur, mémoire, nom ou temps, filtre, arrêt d\'un processus avec ton accord', 'personnes connectées, connexions réseau', 'chaque mesure gardée : courbes 1 h, 24 h, 7 j, 30 j, 1 an, dessinées sur la page', 'seuils réglables : vert, bleu, orange, rouge', 'export pour Prometheus et Grafana', 'alertes : disque plein, mémoire saturée, surchauffe, RAID dégradé, disque qui lâche'],
  from: ['Glances'], upstream: ['nicolargo/glances'],
  words: ['etat de la machine', 'état de la machine', 'etat du serveur', 'état du serveur', 'serveur', 'sante', 'santé', 'processeur', 'cpu', 'memoire', 'mémoire', 'ram', 'disque plein', 'espace disque', 'temperature', 'température', 'charge', 'lent', 'rame', 'processus', 'ressources', 'smart', 'raid', 'ventilateur', 'carte graphique', 'gpu', 'glances'],
  actions: [
    { id: 'etat', label: 'État de la machine', what: 'Mesures du moment, avec leur niveau (de cette machine, ou d\'un autre poste Linux ou Mac)', read: true, params: [PARAM_POSTE], words: ['etat', 'état', 'comment va', 'sante', 'santé'], run: async (ctx, i) => {
      const poste = posteDe(ctx, i.poste); if (!poste.local) { const e = await etatDistant(poste), lvd = (v: number, k: string) => WORD[level(v, limits(ctx, k))]; return { text: texteDistant(e, lvd), data: e }; }
      const h = await current(ctx), mp = Math.round((h.mem.used / h.mem.total) * 100), lv = (v: number, k: string) => WORD[level(v, limits(ctx, k))], lu = h.lu, nl = surCeSysteme(h);
      const temps = h.sensors.filter((x) => x.kind === 'temp').sort((a, b) => b.value - a.value).slice(0, 4);
      return { text: [`${h.host} · ${h.os} · allumée depuis ${dur(h.uptime)}`, `${lu.cpu ? `Processeur ${h.cpu.total} % (${lv(h.cpu.total, 'cpu')})` : 'Processeur : mesure en cours (il se mesure entre deux lectures)'} · ${h.cores} cœurs · ${lu.load ? `charge ${h.load.map((x) => x.toFixed(1)).join(' / ')}` : h.fileProcesseur !== undefined ? `file d'attente du processeur ${h.fileProcesseur}` : `charge non lue ${nl}`}${lu.detailCpu && h.cpu.iowait > 5 ? ` · attente disque ${h.cpu.iowait} %` : ''}`, lu.mem ? `Mémoire ${human(h.mem.used)} / ${human(h.mem.total)} (${mp} %, ${lv(mp, 'mem')})${h.mem.swapTotal ? ` · échange ${human(h.mem.swapUsed)}` : ''}` : `Mémoire non lue ${nl}`, ...(h.systeme !== 'linux' ? [`${enListe(pasLus(h)).replace(/^./, (c) => c.toUpperCase())} : pas encore lus ${nl}.`] : []), ...h.fs.map((f) => `Disque ${f.mount} : ${f.pct} % (${lv(f.pct, 'fs')}) · ${human(f.free)} libres`), ...(temps.length ? [`Températures : ${temps.map((x) => `${x.label} ${x.value} °C`).join(', ')}`] : []), ...h.raid.map((r) => `RAID ${r.name} (${r.level}) : ${r.state}${r.progress ? ` ${r.progress} %` : ''}`), ...extra.smart.filter((x) => x.passed === false || (x.reallocated ?? 0) > 0).map((x) => `⚠ SMART ${x.dev} : ${x.passed === false ? 'défaillant' : `${x.reallocated} secteurs réalloués`}`)].join('\n'), data: sansLignes(h) };
    } },
    { id: 'processus', label: 'Processus', what: 'Les processus qui consomment le plus (processeur ou mémoire)', read: true, words: ['processus', 'qui consomme', 'gourmand'], external: true, params: [{ key: 'tri', label: 'Trier par', kind: 'select', options: ['processeur', 'memoire'], default: 'processeur' }, { key: 'n', label: 'Combien', kind: 'number', default: 15 }, PARAM_POSTE], run: async (ctx, i) => {
      const poste = posteDe(ctx, i.poste), combien = Math.min(100, Number(i.n) || 15);
      // La machine d'Odin sous Windows : les processus lus par les outils de Windows.
      if (poste.local && systemeLu() === 'win32') {
        const h = await current(ctx, 3_000), l = trierProcs(procsWindows(h), i.tri === 'memoire' ? 'memoire' : 'processeur', undefined, undefined).procs.slice(0, combien);
        return { text: l.map((p) => `${p.pid} · ${p.cpu} % proc. · ${human(p.rss)} · ${p.cmd}`).join('\n') || 'liste indisponible.', data: l };
      }
      const r = await poste.run('ps', ['-eo', 'pid,user,pcpu,pmem,rss,stat,time,args', '--sort', i.tri === 'memoire' ? '-rss' : '-pcpu']);
      const l = parsePs(r.out).slice(0, combien).map(sansSecret);
      return { text: (poste.local ? '' : `Sur ${poste.nom} :\n`) + l.map((p) => `${p.pid} · ${p.user} · ${p.cpu} % proc. · ${human(p.rss)} · ${p.cmd}`).join('\n') || `${poste.local ? '' : `Sur ${poste.nom} : `}liste indisponible.`, data: l };
    } },
    { id: 'arreter_processus', label: 'Arrêter un processus', what: 'Demande poliment à un programme de s\'arrêter (signal TERM sous Linux ; sous Windows, la fermeture demandée sans la forcer)', quick: false, grave: (i) => { const d = processusDecrit(Number(i.pid)) ?? decritWindows(Number(i.pid)); return `arrêter le processus ${String(i.pid)}${d ? ` : « ${masquerLigne(d.cmd).slice(0, 160)} »${d.user ? `, lancé par ${d.user}` : ''}` : ''}`; }, params: [{ key: 'pid', label: 'Numéro du processus (PID)', kind: 'number', required: true }], run: async (ctx, i) => {
      const pid = Number(i.pid); if (!Number.isInteger(pid) || pid < 2) throw new Error('numéro invalide'); if (pid === process.pid) throw new Error('c\'est Odin lui-même');
      // Sous Windows : seulement un processus de la dernière lecture d'Odin (la confirmation l'a nommé d'après elle), jamais
      // un processus du cœur de Windows ; Windows demande au programme de se fermer (sans /F : jamais forcé).
      if (systemeLu() === 'win32') {
        const lu = LECTEUR_WINDOWS.dernier?.procs.find((x) => x.pid === pid);
        if (!lu) throw new Error('ce processus n\'est pas dans la dernière lecture d\'Odin (il est peut-être déjà arrêté) : relis la liste');
        if (pid === 4 || COEUR_WINDOWS.has(lu.nom.toLowerCase())) throw new Error(`« ${lu.nom.slice(0, 60)} » fait partie du cœur de Windows : Odin ne l'arrête pas`);
      }
      const r = systemeLu() === 'win32' ? await ctx.run('taskkill', ['/PID', String(pid)], { timeoutMs: 15_000 }) : await ctx.run('kill', ['-TERM', String(pid)], { sudo: true });
      if (r.code !== 0) throw new Error(r.err.trim().slice(0, 300) || 'refusé');
      return { text: `⏹ Processus ${pid} prié de s'arrêter.` };
    } },
    { id: 'mesures', label: 'Courbe d\'une mesure', what: 'Les valeurs d\'une mesure sur une période (1h, 24h, 7j, 30j, 1an)', read: true, words: ['courbe de mesure', 'courbe', 'mesure'], params: [{ key: 'serie', label: 'Mesure (ex. eir.cpu)', kind: 'text', default: 'eir.cpu' }, { key: 'periode', label: 'Période', kind: 'select', options: Object.keys(PERIODS), default: '24h' }], run: (_ctx, i) => {
      const m = metrics(); if (!m) throw new Error('mesures indisponibles'); const name = String(i.serie || 'eir.cpu'), span = PERIODS[String(i.periode)] ?? 864e5;
      const s = m.series(name, Date.now() - span, Date.now(), 60); if (!s.length) return { text: `Pas encore de valeurs pour ${name}. Mesures connues : ${m.names('eir.').slice(0, 20).join(', ')}…` };
      const avg = s.reduce((a, x) => a + x.avg, 0) / s.length;
      return { text: `${name} sur ${i.periode ?? '24h'} : moyenne ${avg.toFixed(1)}, minimum ${Math.min(...s.map((x) => x.min)).toFixed(1)}, maximum ${Math.max(...s.map((x) => x.max)).toFixed(1)} (${s.length} points).`, data: s };
    } },
    { id: 'seuils', label: 'Régler les seuils', what: 'À partir de quand une mesure passe en bleu, orange, rouge', params: [{ key: 'mesure', label: 'Mesure', kind: 'select', options: Object.keys(DEFAULT_LIMITS), default: 'cpu' }, { key: 'suivre', label: 'Bleu (à suivre) à partir de', kind: 'number', required: true }, { key: 'attention', label: 'Orange (attention) à partir de', kind: 'number', required: true }, { key: 'grave', label: 'Rouge (grave) à partir de', kind: 'number', required: true }], run: (ctx, i) => {
      const k = String(i.mesure); if (!DEFAULT_LIMITS[k]) throw new Error('mesure inconnue');
      const l = { suivre: Number(i.suivre), attention: Number(i.attention), grave: Number(i.grave) }; if (!(l.suivre < l.attention && l.attention < l.grave)) throw new Error('il faut bleu < orange < rouge');
      ctx.saveSettings({ seuils: { ...((ctx.settings.seuils as object) ?? {}), [k]: l } });
      return { text: `Seuils de ${k} : bleu ${l.suivre}, orange ${l.attention}, rouge ${l.grave}.` };
    } },
    { id: 'tableau', label: 'Tableau de la machine', what: 'Toutes les mesures du moment, chacune avec son niveau, et les processus triés (processeur, mémoire, nom, temps, ou tri automatique) ; ou les dernières mesures d\'un poste suivi', read: true, external: true, quick: false, quiet: true, words: ['tableau de la machine', 'toute la machine', 'toutes les mesures de la machine'], params: [{ key: 'tri', label: 'Trier les processus par', kind: 'select', options: [...TRIS], default: 'auto' }, { key: 'suivi', label: 'Poste suivi (son identifiant ; vide : cette machine)', kind: 'text' }], run: async (ctx, i) => {
      const tri = (TRIS as readonly string[]).includes(String(i.tri)) ? String(i.tri) as Tri : 'auto';
      // Un poste suivi : ses dernières mesures, gardées par le suivi (aucune connexion à chaque relecture de la page).
      if (i.suivi) { const d = tableauPoste(ctx, String(i.suivi), tri); if (!d) return { ok: false, text: 'Ce poste n\'est pas suivi : la page le lit à la demande.' }; const p = d.poste as { nom: string; etat: string }; return { text: `${p.nom} : ${p.etat === 'ok' ? 'mesures du dernier passage' : p.etat === 'injoignable' ? 'pas joignable' : 'pas de mesure récente'}.`, data: d }; }
      const d = await tableau(ctx, tri), h = await current(ctx);
      return { text: `${h.host} : ${h.lu.cpu ? `processeur ${h.cpu.total} %` : 'processeur en cours de mesure'}, ${h.lu.mem ? `mémoire ${Math.round((h.mem.used / h.mem.total) * 100)} %` : `mémoire non lue ${surCeSysteme(h)}`}.`, data: d };
    } },
    { id: 'courbes', label: 'Courbes de la machine', what: 'Processeur, mémoire, charge, réseau, place des disques et températures sur une période (1h, 24h, 7j, 30j, 1an), de cette machine ou d\'un poste suivi', read: true, quick: false, quiet: true, words: ['courbes de la machine', 'courbe de la machine', 'historique des mesures de la machine'], params: [{ key: 'periode', label: 'Période', kind: 'select', options: Object.keys(PERIODS), default: '24h' }, { key: 'suivi', label: 'Poste suivi (son identifiant ; vide : cette machine)', kind: 'text' }], run: (ctx, i) => {
      const p = Object.hasOwn(PERIODS, String(i.periode)) ? String(i.periode) : '24h', id = String(i.suivi ?? '');
      if (id && !postesSuivis(ctx.settings).includes(id)) return { ok: false, text: 'Ce poste n\'est pas suivi : il n\'a pas de courbes.' };
      const c = courbes(p, Date.now(), id ? prefixePoste(id) : 'eir.');
      return { text: c.courbes.length ? `Courbes sur ${p} : ${c.courbes.map((x) => x.titre).join(', ')}.` : `Pas encore assez de mesures gardées sur ${p}.`, data: c };
    } },
    { id: 'suivre_poste', label: 'Suivre un poste', what: 'Odin relit ce poste toutes les 5 minutes par SSH, sans rien y installer (courbes et alertes) ; ou arrête de le suivre', quick: false, proprietaireSeul: true, words: ['suivre le poste', 'surveiller le poste'], params: [{ key: 'machine', label: 'Poste (son nom dans le coffre des machines)', kind: 'text', required: true }, { key: 'suivre', label: 'Le suivre (sinon : arrêter le suivi)', kind: 'boolean', default: true }], run: (ctx, i) => {
      const m = findMachine(ctx.home, String(i.machine ?? '').slice(0, 120));
      if (!m) throw new Error('ce poste n\'est pas dans le coffre des machines : ajoute-le d\'abord (« Sur quel poste ? » puis « Ajouter un poste »)');
      if (m.via === 'smb') throw new Error('ce poste est joint par son partage de fichiers (Windows) : Hygie suit les postes Linux et Mac, par SSH');
      const ids = postesSuivis(ctx.settings), oui = i.suivre !== false && i.suivre !== 'false', nom = nomPublic(ctx.home, m, m.id);
      if (oui) {
        if (ids.includes(m.id)) return { text: `${nom} est déjà suivi.` };
        if (ids.length >= MAX_SUIVIS) throw new Error(`${MAX_SUIVIS} postes suivis au plus`);
        ctx.saveSettings({ suivis: [...ids, m.id] }); SUIVI.bientot(); void suivreLesPostes(ctx);
        return { text: `${nom} est suivi : Odin le relit toutes les 5 minutes par SSH, sans rien y installer. Première lecture en cours.` };
      }
      if (!ids.includes(m.id)) return { text: `${nom} n'était pas suivi.` };
      ctx.saveSettings({ suivis: ids.filter((x) => x !== m.id) }); SUIVI.etats.delete(m.id);
      return { text: `${nom} n'est plus suivi. Ses courbes gardées restent jusqu'à leur ménage habituel.` };
    } },
    { id: 'exporter', label: 'Exporter pour Prometheus', what: 'Les dernières valeurs au format Prometheus (pour Grafana ou un autre outil)', read: true, words: ['prometheus', 'exporter les mesures'], run: () => ({ text: metrics()?.prometheus() || 'Pas encore de mesures.' }) },
  ],
  async view(ctx, q) {
    const lv = (v: number, k: string) => level(v, limits(ctx, k)), P = choixDePoste(ctx, q);
    // Un autre poste (Linux ou Mac) choisi dans « Sur quel poste ? » : son état, lu par SSH, sans rien y installer.
    if (P.actuel) {
      // Un poste suivi : la page montre ses mesures du dernier passage (aucune connexion à l'ouverture de la page).
      if (postesSuivis(ctx.settings).includes(P.actuel)) { const { nom, etat } = etatPage(ctx, P.actuel, Date.now()); return { postes: P, subtitle: `${nom} · poste suivi, relu toutes les ${PERIODE_SUIVI / 60_000} minutes par SSH`, kpis: [], sections: [{ kind: 'text', title: nom, text: etat === 'ok' ? 'Mesures du dernier passage : dans le tableau.' : etat === 'injoignable' ? 'Pas joignable au dernier passage.' : 'Pas de mesure récente.' }] }; }
      const poste = posteDe(ctx, P.actuel);
      try {
        const e = await etatDistant(poste), mpd = e.mem ? Math.round((e.mem.utilisee / e.mem.total) * 100) : undefined;
        let psd: ReturnType<typeof parsePs> = [];
        try { psd = parsePs((await poste.run('ps', ['-eo', 'pid,user,pcpu,pmem,rss,stat,time,args', '--sort', '-pcpu'], { timeoutMs: 20_000 })).out).slice(0, 12); } catch { /* « ps » ne connaît pas ces options sur ce système */ }
        return {
          postes: P,
          subtitle: `${e.poste}${e.hote && e.hote !== e.poste ? ` (${e.hote})` : ''} · ${e.systeme}${e.noyau ? ` ${e.noyau}` : ''}${e.coeurs ? ` · ${e.coeurs} cœurs` : ''}${e.allumeDepuis ? ` · allumé depuis ${dur(e.allumeDepuis)}` : ''} · lu par SSH, rien n'est installé dessus`,
          kpis: [...(e.cpu !== undefined ? [{ label: 'Processeur', value: `${e.cpu} %`, pct: e.cpu, tone: TONE[lv(e.cpu, 'cpu')] }] : []), ...(e.mem && mpd !== undefined ? [{ label: 'Mémoire', value: `${human(e.mem.utilisee)} / ${human(e.mem.total)}`, pct: mpd, tone: TONE[lv(mpd, 'mem')] }] : []), { label: 'Charge (1/5/15 min)', value: e.charge.map((x) => x.toFixed(1).replace('.', ',')).join(' · ') || '?' }],
          sections: [psd.length ? { kind: 'table', title: `Processus de ${e.poste}`, columns: ['PID', 'Personne', 'Processeur', 'Mémoire', 'Commande'], rows: psd.map((p) => ({ cells: [String(p.pid), p.user, `${p.cpu} %`, human(p.rss), p.cmd] })) } : { kind: 'text', title: `Processus de ${e.poste}`, text: 'Ce poste ne donne pas la liste de ses processus de cette façon.' }],
          side: [{ kind: 'bars', title: 'Disques (place)', items: e.disques.map((d) => ({ label: d.mount, value: d.pct, display: `${d.pct} % · ${human(d.libre)} libres` })) }],
        };
      } catch (err) { return { postes: P, subtitle: `${poste.nom} ne répond pas`, sections: [{ kind: 'text', title: `${poste.nom} ne répond pas`, tone: 'mauvais', text: `${(err as Error).message}. Vérifie qu'il est allumé et sur le même réseau, puis rouvre la page.` }] }; }
    }
    const h = await current(ctx), mp = Math.round((h.mem.used / h.mem.total) * 100), lu = h.lu, nl = surCeSysteme(h);
    const ps = lu.procs && h.procsWin ? trierProcs(procsWindows(h), 'processeur', undefined, undefined).procs.slice(0, 12) : lu.procs ? parsePs((await ctx.run('ps', ['-eo', 'pid,user,pcpu,pmem,rss,stat,time,args', '--sort', '-pcpu']).catch(() => ({ code: 1, out: '', err: '' }))).out).slice(0, 12).map(sansSecret) : [];
    const net = h.net.filter((n) => n.kind !== 'conteneurs');
    const nonLu = (label: string): Kpi => ({ label, value: `non lu ${nl}` });
    return {
      postes: P,
      subtitle: `${h.host} · ${h.os} · ${h.cores} cœurs · allumée depuis ${dur(h.uptime)}${extra.who.length ? ` · ${extra.who.length} personne(s) connectée(s)` : ''}`,
      kpis: [
        lu.cpu ? { label: 'Processeur', value: `${h.cpu.total} %`, pct: h.cpu.total, tone: TONE[lv(h.cpu.total, 'cpu')] } : { label: 'Processeur', value: 'mesure en cours' },
        lu.mem ? { label: 'Mémoire', value: `${human(h.mem.used)} / ${human(h.mem.total)}`, pct: mp, tone: TONE[lv(mp, 'mem')] } : nonLu('Mémoire'),
        lu.load ? { label: 'Charge (1/5/15 min)', value: h.load.map((x) => x.toFixed(1).replace('.', ',')).join(' · '), pct: Math.min(100, Math.round((h.load[0] / h.cores) * 100)), tone: TONE[lv(h.load[0] / h.cores, 'load')] } : h.fileProcesseur !== undefined ? { label: 'File d\'attente du processeur', value: String(h.fileProcesseur) } : nonLu('Charge (1/5/15 min)'),
        lu.net ? { label: 'Réseau', value: `↓ ${mbps(net.filter((n) => n.kind !== 'vpn').reduce((a, n) => a + n.rx, 0))} · ↑ ${mbps(net.filter((n) => n.kind !== 'vpn').reduce((a, n) => a + n.tx, 0))}` } : h.systeme === 'win32' && lu.fs ? { label: 'Réseau', value: 'mesure en cours' } : nonLu('Réseau'),
      ],
      sections: [
        ...(h.systeme !== 'linux' ? [{ kind: 'text' as const, title: `Ce qu'Odin lit ${nl}`, text: phraseNonLus(h) }] : []),
        { kind: 'table', title: 'Processus', empty: lu.procs ? 'Liste indisponible.' : `Liste des processus non lue ${nl}.`, columns: ['PID', 'Personne', 'Processeur', 'Mémoire', 'Commande'], rows: ps.map((p) => ({ cells: [String(p.pid), p.user || '—', `${p.cpu} %`, human(p.rss), p.cmd], tone: TONE[lv(p.cpu / h.cores, 'cpu')] === 'bon' ? undefined : 'attention' as const, actions: [{ action: 'arreter_processus', label: 'Arrêter', input: { pid: p.pid } }] })) },
        { kind: 'table', title: 'Réseau', columns: ['Carte', 'Type', 'Reçu', 'Envoyé', 'Vitesse', 'Signal', 'Erreurs'], empty: 'Aucune carte réseau.', rows: net.map((n) => ({ cells: [n.name, n.kind, mbps(n.rx), mbps(n.tx), n.speed ? `${n.speed} Mb/s` : '—', n.signal ? `${n.signal.dbm} dBm (${n.signal.word})` : '—', String(n.errors)] })) },
        { kind: 'table', title: 'Disques (débit)', columns: ['Disque', 'Lecture', 'Écriture', 'Occupé'], empty: 'Aucun disque lisible.', rows: h.io.map((d) => ({ cells: [d.name, rate(d.read), rate(d.write), `${d.busy} %`], tone: d.busy > 80 ? 'attention' as const : undefined , ...(tiresias(ctx) ? { actions: [{ module: 'durinn', action: 'ouvrir', label: `Santé (${tiresias(ctx)})`, input: { disque: d.name } }] } : {})})) },
        ...(h.raid.length ? [{ kind: 'table' as const, title: 'RAID', columns: ['Grappe', 'Type', 'Disques', 'État'], rows: h.raid.map((r) => ({ cells: [r.name, r.level, `${r.ok}/${r.disks}`, `${r.state}${r.progress ? ` (${r.progress} %)` : ''}`], tone: r.state === 'dégradé' ? 'mauvais' as const : r.state === 'reconstruction' ? 'attention' as const : 'bon' as const })) }] : []),
        ...(extra.smart.length ? [{ kind: 'table' as const, title: 'Santé des disques (SMART)', columns: ['Disque', 'Modèle', 'Santé', 'Température', 'Heures', 'Secteurs réalloués', 'Usure SSD'], rows: extra.smart.map((x) => ({ cells: [x.dev, x.model ?? '—', x.passed === false ? 'défaillant' : 'bon', x.temp ? `${x.temp} °C` : '—', x.hours ? String(x.hours) : '—', String(x.reallocated ?? 0), x.wear !== undefined ? `${x.wear} %` : '—'], tone: x.passed === false || (x.reallocated ?? 0) > 0 ? 'mauvais' as const : 'bon' as const, ...(tiresias(ctx) ? { actions: [{ module: 'durinn', action: 'ouvrir', label: `Détail (${tiresias(ctx)})`, input: { disque: x.dev } }] } : {}) })) }] : []),
        ...(extra.gpu.length ? [{ kind: 'table' as const, title: 'Carte graphique', columns: ['Carte', 'Charge', 'Mémoire', 'Température', 'Puissance'], rows: extra.gpu.map((g) => ({ cells: [g.name, `${g.util} %`, `${human(g.memUsed)} / ${human(g.memTotal)}`, `${g.temp} °C`, g.watts ? `${g.watts} W` : '—'], tone: TONE[lv(g.util, 'gpu')] })) }] : []),
        ...(extra.who.length ? [{ kind: 'list' as const, title: 'Personnes connectées', items: extra.who.map((w) => ({ title: w.user, detail: `${w.tty}${w.from ? ` depuis ${w.from}` : ''}`, meta: w.since })) }] : []),
        // (avant : à droite, dans « side » ; la page de Hygie les dessine dans sa colonne de gauche)
        { kind: 'bars', title: lu.fs ? 'Disques (place)' : `Disques (place) : non lus ${nl}`, items: h.fs.map((d) => ({ label: d.mount, value: Math.round(d.pct), display: `${d.pct} % · ${human(d.free)} libres` })) },
        { kind: 'list', title: 'Capteurs', items: h.sensors.map((x) => ({ title: x.label, meta: x.kind === 'temp' ? `${x.value} °C${x.crit ? ` (critique ${x.crit})` : ''}` : `${x.value} tr/min`, tone: x.kind === 'temp' ? TONE[lv(x.value, 'temp')] : undefined })), empty: lu.capteurs ? 'Pas de capteur lisible.' : raisonCapteurs(h) ? `Capteurs : ${raisonCapteurs(h)}.` : `Capteurs non lus ${nl}.` },
        ...(h.batteries.length ? [{ kind: 'list' as const, title: 'Batterie', items: h.batteries.map((b) => ({ title: b.name, meta: `${b.pct} % · ${b.status}`, tone: b.pct < 15 ? 'mauvais' as const : undefined })) }] : []),
        { kind: 'list', title: 'Système', empty: `Non lu ${nl}.`, items: [...(lu.procs ? [{ title: 'Processus', meta: `${h.procs.total} (${h.procs.running} actifs, ${h.procs.threads} fils)` }] : []), ...(lu.tcp ? [{ title: 'Connexions TCP', meta: `${h.tcp.etablies} ouvertes · ${h.tcp.ecoute} à l'écoute` }] : []), ...(lu.detailCpu ? [{ title: 'Attente disque', meta: `${h.cpu.iowait} %`, tone: TONE[lv(h.cpu.iowait, 'iowait')] }] : []), ...(lu.detailCpu && h.cpu.steal ? [{ title: 'Temps volé (VM)', meta: `${h.cpu.steal} %` }] : [])] },
      ],
    };
  },
  watch: { every: 60, async run(ctx) {
    // Les postes suivis : relus toutes les 5 minutes, sans que la veille de cette machine les attende.
    void suivreLesPostes(ctx);
    const w = await lectureWindows(ctx);
    const h = (last = health(Date.now(), undefined, VEILLE, w));
    metrics()?.put(toSeries(h));
    void slow(ctx).catch(() => {});
    const fsL = limits(ctx, 'fs'), memL = limits(ctx, 'mem'), tL = limits(ctx, 'temp'), mp = (h.mem.used / h.mem.total) * 100;
    for (const d of h.fs) if (d.pct >= fsL.grave) ctx.alert({ level: d.pct >= 97 ? 'critique' : 'haute', title: `Disque ${d.mount} plein à ${Math.round(d.pct)} %`, detail: `Reste ${human(d.free)}.`, key: `disk:${d.mount}`, lien: 'eir-alerte-saturation', steps: ['Regarde ce qui prend de la place (gros fichiers, journaux, sauvegardes, images Docker).', 'Vide les corbeilles et les vieux journaux ; nettoie Docker (Arche).', 'Ou ajoute un disque.'] });
    if (h.lu.mem && mp >= Math.max(95, memL.grave)) ctx.alert({ level: 'haute', title: `Mémoire saturée (${Math.round(mp)} %)`, key: 'mem', lien: 'eir-alerte-saturation', steps: ['Regarde les processus qui consomment le plus de mémoire.', 'Redémarre le programme fautif ou arrête-le (avec ton accord).'] });
    for (const x of h.sensors) if (x.kind === 'temp' && (x.value >= Math.max(90, tL.grave) || (x.crit && x.value >= x.crit - 5))) ctx.alert({ level: 'haute', title: `Surchauffe : ${x.label} à ${x.value} °C`, key: `temp:${x.label}`, steps: ['Vérifie que la machine respire (poussière, ventilateurs, pièce chaude).', 'Allège la charge (transcodages, compilations).'] });
    for (const r of h.raid) if (r.state === 'dégradé') ctx.alert({ level: 'critique', title: `RAID ${r.name} dégradé (${r.ok}/${r.disks} disques)`, detail: 'Un disque de la grappe est absent ou en panne : un deuxième incident ferait perdre les données.', key: `raid:${r.name}`, steps: ['Fais une sauvegarde tout de suite (Phénix).', 'Repère le disque en panne (SMART) et remplace-le.', 'Ajoute le nouveau disque à la grappe : la reconstruction se suit ici.'] });
    // Avec Tirésias, c'est lui qui prévient pour la santé des disques (avec l'historique) : pas d'alerte en double.
    if (!tiresias(ctx)) for (const x of extra.smart) if (x.passed === false || (x.pending ?? 0) > 0) ctx.alert({ level: 'critique', title: `Disque ${x.dev} en train de lâcher (SMART)`, detail: `${x.model ?? ''} : ${x.passed === false ? 'test de santé échoué' : `${x.pending} secteurs illisibles`}.`, key: `smart:${x.dev}`, steps: ['Sauvegarde ce disque maintenant.', 'Remplace-le dès que possible.'] });
    // Seulement ce qui a été lu (pas de processeur au premier passage, pas de disque hors de Linux).
    ctx.emit('mesure', { ...(h.lu.cpu ? { cpu: h.cpu.total } : {}), ...(h.lu.mem ? { mem: Math.round(mp) } : {}), ...(h.fs.length ? { disque: Math.max(...h.fs.map((d) => Math.round(d.pct))) } : {}) });
  } },
};
