// Hygie sous Windows : les disques (place et débit), le réseau par carte et les processus, lus par les outils de Windows
// déjà présents (PowerShell et les compteurs du système), sans rien installer. Une seule lecture à la fois, gardée
// quelques secondes, avec un délai maximal : la page qui se relit toutes les 5 secondes ne lance jamais deux lectures en
// même temps. Ce qui n'a pas été lu reste « non lu » (jamais un zéro à la place).
import type { IfKind, ProcLarge } from './collect.ts';

/**
 * Le script lancé par PowerShell. Il écrit une ligne par élément, champs séparés par une tabulation :
 * D (disque : lettre, système de fichiers, taille, place libre), N (carte réseau : nom, octets reçus et envoyés depuis
 * le démarrage, vitesse en bits/s, erreurs), I (disque physique : nom, octets lus et écrits depuis le démarrage, temps
 * occupé et horloge du compteur, en centaines de nanosecondes), P (processus : numéro, nom, temps noyau et utilisateur
 * en centaines de nanosecondes, mémoire résidente, mémoire virtuelle, fils, priorité, heure de départ en ms, ligne de
 * commande). Les tabulations et retours à la ligne d'un nom ou d'une commande deviennent des espaces.
 */
export const SCRIPT_WINDOWS = [
  "$ErrorActionPreference='SilentlyContinue'",
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  '$o=New-Object Text.StringBuilder',
  "function L($t){[void]$o.Append(($t -join \"`t\")+\"`n\")}",
  "function S($x){if($x){\"$x\" -replace '[\\t\\r\\n]',' '}else{''}}",
  "foreach($x in Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3'){L @('D',(S $x.DeviceID),(S $x.FileSystem),$x.Size,$x.FreeSpace)}",
  'foreach($x in Get-CimInstance Win32_PerfRawData_Tcpip_NetworkInterface){L @(\'N\',(S $x.Name),$x.BytesReceivedPersec,$x.BytesSentPersec,$x.CurrentBandwidth,($x.PacketsReceivedErrors+$x.PacketsOutboundErrors))}',
  "foreach($x in Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk){if($x.Name -ne '_Total'){L @('I',(S $x.Name),$x.DiskReadBytesPersec,$x.DiskWriteBytesPersec,$x.PercentDiskTime,$x.Timestamp_Sys100NS)}}",
  "$e=[datetime]'1970-01-01'",
  'foreach($x in Get-CimInstance Win32_Process -Property ProcessId,Name,CommandLine,KernelModeTime,UserModeTime,WorkingSetSize,VirtualSize,ThreadCount,Priority,CreationDate){$t=if($x.CreationDate){[int64]($x.CreationDate.ToUniversalTime()-$e).TotalMilliseconds}else{0};L @(\'P\',$x.ProcessId,(S $x.Name),$x.KernelModeTime,$x.UserModeTime,$x.WorkingSetSize,$x.VirtualSize,$x.ThreadCount,$x.Priority,$t,(S $x.CommandLine))}',
  "L @('FIN')",
  '[Console]::Out.Write($o.ToString())',
].join('\n');
/** Les arguments de PowerShell : le script passé encodé (aucun guillemet à échapper, rien d'interprété par une console). */
export const ARGS_WINDOWS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT_WINDOWS, 'utf16le').toString('base64')];

export interface BrutWindows {
  /** l'heure de la lecture (ms) */
  at: number;
  disques: Array<{ mount: string; fs: string; size: number; free: number }>;
  reseau: Array<{ name: string; rx: number; tx: number; bits: number; errors: number }>;
  io: Array<{ name: string; read: number; write: number; occupe: number; horloge: number }>;
  procs: Array<{ pid: number; nom: string; temps: number; rss: number; virt: number; fils: number; prio: number; debut: number; cmd: string }>;
}
const n = (x: string | undefined) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
/** Les champs qui font un chiffre montré (place, débits) : un entier écrit en chiffres seulement, sinon la ligne est écartée (jamais un zéro inventé). */
const ok = (...x: Array<string | undefined>) => x.every((v) => v !== undefined && /^\d{1,20}$/.test(v.trim()));
/** La sortie du script → les valeurs brutes. Une sortie sans la ligne « FIN » (coupée, refusée) ne vaut rien. Pur. */
export function lireSortieWindows(out: string, at: number): BrutWindows | undefined {
  const b: BrutWindows = { at, disques: [], reseau: [], io: [], procs: [] };
  let fin = false;
  for (const l of out.split(/\r?\n/)) {
    const c = l.split('\t');
    if (c[0] === 'FIN') fin = true;
    else if (c[0] === 'D' && c.length >= 5 && ok(c[3], c[4]) && n(c[3]) > 0 && n(c[4]) <= n(c[3])) b.disques.push({ mount: c[1], fs: c[2], size: n(c[3]), free: n(c[4]) });
    else if (c[0] === 'N' && c.length >= 6 && c[1] && ok(c[2], c[3])) b.reseau.push({ name: c[1].slice(0, 80), rx: n(c[2]), tx: n(c[3]), bits: n(c[4]), errors: n(c[5]) });
    else if (c[0] === 'I' && c.length >= 6 && c[1] && ok(c[2], c[3], c[4], c[5])) b.io.push({ name: c[1].slice(0, 40), read: n(c[2]), write: n(c[3]), occupe: n(c[4]), horloge: n(c[5]) });
    else if (c[0] === 'P' && c.length >= 11 && /^\d+$/.test(c[1])) b.procs.push({ pid: n(c[1]), nom: c[2].slice(0, 120), temps: n(c[3]) + n(c[4]), rss: n(c[5]), virt: n(c[6]), fils: n(c[7]), prio: n(c[8]), debut: n(c[9]), cmd: c.slice(10).join(' ').slice(0, 400) });
  }
  return fin ? b : undefined;
}

/** Le genre d'une carte réseau d'après son nom sous Windows. Pur. */
export function genreCarteWindows(nom: string): IfKind {
  return /wi-?fi|wireless|wlan|802\.11/i.test(nom) ? 'wifi' : /vpn|tap-|tunnel|zerotier/i.test(nom) ? 'vpn' : /hyper-v|vethernet|docker|wsl|virtualbox|vmware/i.test(nom) ? 'conteneurs' : /ethernet|gigabit|realtek|intel.*i2\d\d/i.test(nom) ? 'filaire' : 'autre';
}
/** Des secondes de processeur → « 1-02:03:04 » ou « 02:03:04 » (comme le temps des processus sous Linux). Pur. */
export function tempsProcesseur(s: number): string {
  const t = Math.max(0, Math.floor(s)), j = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), x = t % 60, d2 = (v: number) => String(v).padStart(2, '0');
  return `${j ? `${j}-` : ''}${d2(h)}:${d2(m)}:${d2(x)}`;
}
/**
 * Les débits et l'occupation entre deux lectures, et les processus. Sans lecture précédente : les débits ne sont pas
 * lus (`undefined`), et le processeur d'un processus est sa moyenne depuis son départ (comme sous Linux). Pur.
 */
export function calculWindows(b: BrutWindows, avant: BrutWindows | undefined, o: { memTotal: number; coeurs: number }): {
  net?: Array<{ name: string; kind: IfKind; rx: number; tx: number; speed?: number; errors: number }>;
  io?: Array<{ name: string; read: number; write: number; busy: number }>;
  procs: ProcLarge[]; total: number; fils: number;
} {
  const dt = avant && b.at > avant.at ? (b.at - avant.at) / 1000 : 0;
  // Une carte qui n'a jamais rien reçu ni envoyé n'apprend rien : elle n'est pas montrée.
  const cartes = b.reseau.filter((c) => c.rx > 0 || c.tx > 0);
  const net = dt ? cartes.map((c) => { const p = avant!.reseau.find((x) => x.name === c.name); return { name: c.name, kind: genreCarteWindows(c.name), rx: p ? Math.max(0, (c.rx - p.rx) / dt) : 0, tx: p ? Math.max(0, (c.tx - p.tx) / dt) : 0, ...(c.bits > 0 ? { speed: Math.round(c.bits / 1e6) } : {}), errors: c.errors }; }) : undefined;
  const io = dt ? b.io.map((d) => { const p = avant!.io.find((x) => x.name === d.name); const dh = p ? d.horloge - p.horloge : 0; return { name: d.name, read: p ? Math.max(0, (d.read - p.read) / dt) : 0, write: p ? Math.max(0, (d.write - p.write) / dt) : 0, busy: p && dh > 0 ? Math.max(0, Math.min(100, Math.round(((d.occupe - p.occupe) / dh) * 100))) : 0 }; }) : undefined;
  const prec = new Map((avant?.procs ?? []).map((p) => [p.pid, p]));
  const coeurs = Math.max(1, o.coeurs), vrais = b.procs.filter((p) => p.pid !== 0);
  const procs: ProcLarge[] = vrais.map((p) => {
    const a = prec.get(p.pid), memoire = o.memTotal > 0 ? Math.round((p.rss / o.memTotal) * 1000) / 10 : 0;
    // Entre deux lectures (le même processus : même numéro et même départ) ; sinon la moyenne depuis son départ.
    const ecoule = a && a.debut === p.debut && dt ? dt : p.debut > 0 && b.at > p.debut ? (b.at - p.debut) / 1000 : 0;
    const fait = a && a.debut === p.debut && dt ? (p.temps - a.temps) / 1e7 : p.temps / 1e7;
    const cpu = ecoule > 0 ? Math.max(0, Math.round((fait / ecoule / coeurs) * 1000) / 10) : 0;
    return { pid: p.pid, user: '', cpu, mem: memoire, virt: p.virt, rss: p.rss, threads: p.fils, nice: p.prio, state: '', time: tempsProcesseur(p.temps / 1e7), cmd: (p.cmd || p.nom).slice(0, 160) };
  });
  return { net, io, procs, total: vrais.length, fils: vrais.reduce((s, p) => s + p.fils, 0) };
}

type Lancer = (cmd: string, args: string[], o?: { timeoutMs?: number }) => Promise<{ code: number; out: string; err: string }>;
/**
 * Le lecteur : une seule lecture à la fois (un appel pendant une lecture attend la même), le résultat gardé `garde` ms,
 * un délai maximal de 12 s, et 30 s de repos après un échec (PowerShell absent ou refusé : on ne le relance pas à chaque
 * relecture de la page).
 */
export class LecteurWindows {
  dernier?: BrutWindows; private enCours?: Promise<BrutWindows | undefined>; private echecA = -Infinity;
  /** pour les essais : combien de fois PowerShell a été lancé */
  lancements = 0;
  async lire(lancer: Lancer, maintenant = Date.now(), garde = 4_000): Promise<BrutWindows | undefined> {
    // Une horloge qui recule rend la lecture gardée « du futur » : elle ne compte plus comme fraîche.
    if (this.dernier && maintenant >= this.dernier.at && maintenant - this.dernier.at < garde) return this.dernier;
    if (this.enCours) return this.enCours;
    if (maintenant >= this.echecA && maintenant - this.echecA < 30_000) return undefined;
    this.lancements++;
    this.enCours = (async () => {
      try {
        const r = await lancer('powershell', ARGS_WINDOWS, { timeoutMs: 12_000 });
        const b = r.code === 0 ? lireSortieWindows(r.out, maintenant) : undefined;
        if (b) this.dernier = b; else this.echecA = maintenant;
        return b;
      } catch { this.echecA = maintenant; return undefined; } finally { this.enCours = undefined; }
    })();
    return this.enCours;
  }
  /** Pour un essai : tout oublier. */
  oublier(): void { this.dernier = undefined; this.enCours = undefined; this.echecA = -Infinity; this.lancements = 0; }
}
export const LECTEUR_WINDOWS = new LecteurWindows();
