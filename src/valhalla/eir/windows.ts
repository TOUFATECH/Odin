// Hygie sous Windows : les disques (place et débit), le réseau par carte, les processus (et leur compte quand Windows le
// donne), la file d'attente du processeur et les zones thermiques, lus par les outils de Windows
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
// Puis (lot du 01/12, sa réponse « Prochain lot ») : Q (la file d'attente du processeur : les programmes prêts qui attendent
// leur tour), T (zone thermique donnée par Windows : nom, température en dixièmes de kelvin, et en kelvins), U (une ligne de
// « qprocess », qui dit le compte de chaque processus quand Windows le donne sans droits d'administrateur ; la ligne brute
// est lue par `comptesWindows`). « qprocess » est lu AVANT de passer la sortie en UTF-8 : ses accents restent justes.
export const SCRIPT_WINDOWS = [
  "$ErrorActionPreference='SilentlyContinue'",
  // « qprocess » est un programme à part : lancé par son chemin complet (jamais un programme du dossier courant), lu au
  // plus 3 secondes, puis arrêté (aucun programme laissé derrière si Windows tarde à répondre).
  "$qp=@();try{$q=Join-Path $env:SystemRoot 'System32\\qprocess.exe';if(!(Test-Path $q)){$q=Join-Path $env:SystemRoot 'Sysnative\\qprocess.exe'};$i=New-Object Diagnostics.ProcessStartInfo $q,'*';$i.UseShellExecute=$false;$i.RedirectStandardOutput=$true;$i.RedirectStandardError=$true;$i.CreateNoWindow=$true;$p=[Diagnostics.Process]::Start($i);$r=$p.StandardOutput.ReadToEndAsync();$null=$p.StandardError.ReadToEndAsync();if($p.WaitForExit(3000)){$qp=@($r.Result -split \"`r?`n\")}else{try{$p.Kill()}catch{}}}catch{}",
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  '$o=New-Object Text.StringBuilder',
  "function L($t){[void]$o.Append(($t -join \"`t\")+\"`n\")}",
  "function S($x){if($x){\"$x\" -replace '[\\t\\r\\n]',' '}else{''}}",
  "foreach($x in Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3'){L @('D',(S $x.DeviceID),(S $x.FileSystem),$x.Size,$x.FreeSpace)}",
  'foreach($x in Get-CimInstance Win32_PerfRawData_Tcpip_NetworkInterface){L @(\'N\',(S $x.Name),$x.BytesReceivedPersec,$x.BytesSentPersec,$x.CurrentBandwidth,($x.PacketsReceivedErrors+$x.PacketsOutboundErrors))}',
  "foreach($x in Get-CimInstance Win32_PerfRawData_PerfDisk_PhysicalDisk){if($x.Name -ne '_Total'){L @('I',(S $x.Name),$x.DiskReadBytesPersec,$x.DiskWriteBytesPersec,$x.PercentDiskTime,$x.Timestamp_Sys100NS)}}",
  "$e=[datetime]'1970-01-01'",
  'foreach($x in Get-CimInstance Win32_Process -Property ProcessId,Name,CommandLine,KernelModeTime,UserModeTime,WorkingSetSize,VirtualSize,ThreadCount,Priority,CreationDate){$t=if($x.CreationDate){[int64]($x.CreationDate.ToUniversalTime()-$e).TotalMilliseconds}else{0};L @(\'P\',$x.ProcessId,(S $x.Name),$x.KernelModeTime,$x.UserModeTime,$x.WorkingSetSize,$x.VirtualSize,$x.ThreadCount,$x.Priority,$t,(S $x.CommandLine))}',
  "$s=Get-CimInstance Win32_PerfRawData_PerfOS_System -Property ProcessorQueueLength;if($s){L @('Q',$s.ProcessorQueueLength)}",
  "foreach($x in Get-CimInstance Win32_PerfRawData_Counters_ThermalZoneInformation){L @('T',(S $x.Name),$x.HighPrecisionTemperature,$x.Temperature)}",
  "foreach($x in $qp){L @('U',(S $x))}",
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
  /** la file d'attente du processeur (programmes prêts qui attendent leur tour), si Windows l'a donnée */
  file?: number;
  /** les zones thermiques données par Windows, en degrés Celsius (une valeur hors de 1 à 125 °C est écartée) */
  temperatures: Array<{ zone: string; c: number }>;
  /** le compte de chaque processus, quand Windows le donne (numéro → compte) */
  comptes: Map<number, string>;
}
const n = (x: string | undefined) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
/** Les champs qui font un chiffre montré (place, débits) : un entier écrit en chiffres seulement, sinon la ligne est écartée (jamais un zéro inventé). */
const ok = (...x: Array<string | undefined>) => x.every((v) => v !== undefined && /^\d{1,20}$/.test(v.trim()));
/** La sortie du script → les valeurs brutes. Une sortie sans la ligne « FIN » (coupée, refusée) ne vaut rien. Pur. */
export function lireSortieWindows(out: string, at: number): BrutWindows | undefined {
  const b: BrutWindows = { at, disques: [], reseau: [], io: [], procs: [], temperatures: [], comptes: new Map() };
  let fin = false; const qp: string[] = [];
  for (const l of out.split(/\r?\n/)) {
    const c = l.split('\t');
    if (c[0] === 'FIN') fin = true;
    else if (c[0] === 'Q' && c.length >= 2 && ok(c[1])) b.file = n(c[1]);
    else if (c[0] === 'T' && c.length >= 4 && b.temperatures.length < 8) {
      // Dixièmes de kelvin (précis) sinon kelvins ; seulement une valeur plausible (jamais un zéro pris pour une mesure).
      const c10 = ok(c[2]) && n(c[2]) > 0 ? n(c[2]) / 10 - 273.15 : ok(c[3]) && n(c[3]) > 0 ? n(c[3]) - 273.15 : NaN;
      if (c10 >= 1 && c10 <= 125) b.temperatures.push({ zone: (c[1] ?? '').slice(0, 60), c: Math.round(c10 * 10) / 10 });
    }
    else if (c[0] === 'U' && qp.length < 4000) qp.push(c.slice(1).join(' ').slice(0, 300));
    else if (c[0] === 'D' && c.length >= 5 && ok(c[3], c[4]) && n(c[3]) > 0 && n(c[4]) <= n(c[3])) b.disques.push({ mount: c[1], fs: c[2], size: n(c[3]), free: n(c[4]) });
    else if (c[0] === 'N' && c.length >= 6 && c[1] && ok(c[2], c[3])) b.reseau.push({ name: c[1].slice(0, 80), rx: n(c[2]), tx: n(c[3]), bits: n(c[4]), errors: n(c[5]) });
    else if (c[0] === 'I' && c.length >= 6 && c[1] && ok(c[2], c[3], c[4], c[5])) b.io.push({ name: c[1].slice(0, 40), read: n(c[2]), write: n(c[3]), occupe: n(c[4]), horloge: n(c[5]) });
    else if (c[0] === 'P' && c.length >= 11 && /^\d+$/.test(c[1])) b.procs.push({ pid: n(c[1]), nom: c[2].slice(0, 120), temps: n(c[3]) + n(c[4]), rss: n(c[5]), virt: n(c[6]), fils: n(c[7]), prio: n(c[8]), debut: n(c[9]), cmd: c.slice(10).join(' ').slice(0, 400) });
  }
  if (!fin) return undefined;
  b.comptes = comptesWindows(qp);
  return b;
}

/**
 * Les lignes de « qprocess * » → le compte de chaque processus. La première ligne est l'en-tête (ses mots dépendent de la
 * langue de Windows, pas ses colonnes) : la 1re colonne est le compte, elle finit là où commence la 2e (après au moins
 * deux espaces). Le reste de la ligne : la session (parfois vide), le n° de session, le n° du processus, l'image. Un
 * compte entre parenthèses (« inconnu » dans la langue de Windows) n'est pas lu : il reste vide. Pur.
 */
export function comptesWindows(lignes: string[]): Map<number, string> {
  const m = new Map<number, string>();
  const tete = lignes.findIndex((l) => l.trim().length > 0); if (tete < 0) return m;
  const h = lignes[tete], debut = /\S/.exec(h)?.index ?? -1; if (debut < 0) return m;
  // La fin du premier mot de l'en-tête, puis le premier caractère après un blanc d'au moins deux espaces.
  let i = debut; while (i < h.length && h[i] !== ' ') i++;
  let col = -1; for (let j = i; j < h.length - 1; j++) if (h[j] === ' ' && h[j + 1] === ' ') { let k = j; while (k < h.length && h[k] === ' ') k++; if (k < h.length) col = k; break; }
  if (col < 0) return m;
  for (const l of lignes.slice(tete + 1)) {
    if (l.length <= col) continue;
    const compte = l.slice(0, col).replace(/^\s*>?/, '').trim(), mots = l.slice(col).trim().split(/\s+/);
    // Le n° de session et le n° du processus : les deux premiers nombres qui se suivent.
    let pid = -1; for (let k = 0; k < mots.length - 1; k++) if (/^\d{1,9}$/.test(mots[k]) && /^\d{1,9}$/.test(mots[k + 1])) { pid = Number(mots[k + 1]); break; }
    if (pid < 0 || !compte || compte.startsWith('(') || m.size >= 4000) continue;
    m.set(pid, compte.slice(0, 40));
  }
  return m;
}

/**
 * Les températures de Windows : certaines machines donnent pour leur zone thermique une valeur FIXE, qui n'est pas une
 * mesure. Une zone n'est donc montrée qu'après avoir bougé au moins une fois depuis le démarrage d'Odin ; si elle n'a
 * jamais bougé en 10 minutes de lectures, elle est dite « valeur fixe » (non lue). Retenu par zone : la première valeur,
 * l'heure de la première lecture, et si elle a bougé.
 */
export class TemperaturesWindows {
  private vues = new Map<string, { premiere: number; depuis: number; bouge: boolean }>(); private derniere?: BrutWindows;
  /** Une lecture de plus (la même lecture donnée deux fois ne compte qu'une fois ; une lecture « du passé » n'apprend rien). */
  noter(b: BrutWindows): void {
    if (b === this.derniere || (this.derniere && b.at <= this.derniere.at)) return;
    this.derniere = b;
    for (const t of b.temperatures) {
      const v = this.vues.get(t.zone);
      if (!v) { if (this.vues.size < 8) this.vues.set(t.zone, { premiere: t.c, depuis: b.at, bouge: false }); }
      else if (t.c !== v.premiere) v.bouge = true;
    }
  }
  /** Les zones montrées (elles ont bougé), et l'état de celles qui ne le sont pas. */
  etat(b: BrutWindows | undefined, at: number): { sures: Array<{ zone: string; c: number }>; etat: 'lues' | 'verification' | 'fixe' | 'absente' } {
    const zones = b?.temperatures ?? [];
    const sures = zones.filter((t) => this.vues.get(t.zone)?.bouge);
    if (sures.length) return { sures, etat: 'lues' };
    if (!zones.length) return { sures, etat: 'absente' };
    const fixe = zones.every((t) => { const v = this.vues.get(t.zone); return v && at - v.depuis >= 10 * 60_000; });
    return { sures, etat: fixe ? 'fixe' : 'verification' };
  }
  oublier(): void { this.vues.clear(); this.derniere = undefined; }
}
export const TEMPERATURES_WINDOWS = new TemperaturesWindows();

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
    // Le compte : lu quand Windows le donne sans droits d'administrateur ; sinon vide (la page montre « — »).
    return { pid: p.pid, user: b.comptes.get(p.pid) ?? '', cpu, mem: memoire, virt: p.virt, rss: p.rss, threads: p.fils, nice: p.prio, state: '', time: tempsProcesseur(p.temps / 1e7), cmd: (p.cmd || p.nom).slice(0, 160) };
  });
  return { net, io, procs, total: vrais.length, fils: vrais.reduce((s, p) => s + p.fils, 0) };
}

type Lancer = (cmd: string, args: string[], o?: { timeoutMs?: number }) => Promise<{ code: number; out: string; err: string }>;
/**
 * Le lecteur : une seule lecture à la fois (un appel pendant une lecture attend la même), le résultat gardé `garde` ms,
 * un délai maximal de 12 s, et 30 s de repos après un échec (PowerShell absent ou refusé : on ne le relance pas à chaque
 * relecture de la page). La garde est de 9 s : la page relit toutes les 5 s, une lecture de Windows part donc une
 * relecture sur deux (avant : à chaque relecture, avec une garde de 4 s).
 */
export const GARDE_WINDOWS = 9_000;
export class LecteurWindows {
  dernier?: BrutWindows; private enCours?: Promise<BrutWindows | undefined>; private echecA = -Infinity;
  /** pour les essais : combien de fois PowerShell a été lancé */
  lancements = 0;
  async lire(lancer: Lancer, maintenant = Date.now(), garde = GARDE_WINDOWS): Promise<BrutWindows | undefined> {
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
