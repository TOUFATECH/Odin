// Hygie, troisième lot : essais de la relecture. « qprocess » lancé par son chemin complet et arrêté au délai ; une sortie
// hostile d'un poste suivi reste bornée et ne donne aucun débit absurde ; les cartes des conteneurs ne chassent pas les
// vraies ; l'heure de la lecture de Windows est dite quand elle précède « Mesuré à » ; ce que l'écran de la maison reçoit
// de plus sous Windows (la colonne « Personne ») est comparé à une lecture sans les comptes.
// Les sorties sont FABRIQUÉES et injectées dans le vrai chemin : aucune donnée de cette machine-ci.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as C from '../src/valhalla/eir/collect.ts';
import * as W from '../src/valhalla/eir/windows.ts';
import { DEBIT_MAX, debitsEntre, MAX_CARTES_POSTE, MAX_IO_POSTE, type Releve } from '../src/valhalla/eir/suivi.ts';
import { compteursPoste } from '../src/valhalla/modules/eir.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';

const G = 1024 ** 3;
const l = (...c: Array<string | number>) => c.join('\t');
function sortieWindows(k: number, comptes: boolean): string {
  return [
    l('D', 'C:', 'NTFS', 500 * G, 200 * G),
    l('N', 'Carte d\'essai', 1_000_000 + k * 5_000_000, 500_000 + k * 1_000_000, 1_000_000_000, 0),
    l('P', 4242, 'transcodeur.exe', 200_000_000 + k * 100_000_000, 0, 2 * G, 4 * G, 12, 8, 1_000_000, 'C:\\Outils\\transcodeur.exe -i film.mkv'),
    l('P', 900, 'base.exe', 50_000_000, 0, 1 * G, 2 * G, 3, 13, 1_000_000, 'C:\\Base\\base.exe'),
    l('Q', 2),
    ...(comptes ? [' USER                  SESSION             ID    PID  IMAGE', '>compte-essai          console              1   4242  transcodeur.exe', ' autre-compte          console              1    900  base.exe'].map((x) => l('U', x)) : []),
    'FIN',
  ].join('\r\n');
}
function monde(run: (cmd: string) => Promise<{ code: number; out: string; err: string }>) {
  const home = mkdtempSync(join(tmpdir(), 'eir-suite-2-rel-'));
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), { run: async (cmd) => run(cmd), fetch, notify: async () => {}, autonomy: () => 'equilibre' });
  return { v, fin: () => { v.stop(); rmSync(home, { recursive: true, force: true }); } };
}

test('Windows : « qprocess » est lancé par son chemin complet, lu 3 secondes au plus puis arrêté, avant le passage en UTF-8', () => {
  const s = W.SCRIPT_WINDOWS;
  assert.match(s, /Join-Path \$env:SystemRoot 'System32\\qprocess\.exe'/, 'jamais un « qprocess » du dossier courant');
  assert.match(s, /WaitForExit\(3000\)/); assert.match(s, /\$p\.Kill\(\)/, 'arrêté au délai : aucun programme laissé derrière');
  assert.doesNotMatch(s, /^\$qp=@\(qprocess/m, 'plus de lancement sans délai');
  assert.ok(s.indexOf('qprocess') < s.indexOf('[Console]::OutputEncoding'), 'lu avant le passage en UTF-8 (les accents restent justes)');
  assert.doesNotMatch(s, /Stop-|Remove-|Set-|Invoke-|New-Item|Start-Process|-IncludeUserName|GetOwner/);
});

test('postes suivis : une sortie hostile (10 000 cartes, noms piégés, nombres géants, NaN, ligne énorme) reste bornée, sans débit absurde', () => {
  const nom = (i: number) => (i % 3 === 0 ? `<img src=x onerror=alert(${i})>\u0007${'z'.repeat(80)}` : `veth${i}`);
  const net = (k: number) => Array.from({ length: 10_000 }, (_, i) => `${nom(i)}: ${i % 7 === 0 ? 'NaN' : 1000 + k * 1000} 1 0 0 0 0 0 0 ${i % 11 === 0 ? '9'.repeat(400) : 500 + k} 1 0 0 0 0 0 0`).join('\n');
  const io = Array.from({ length: 200 }, (_, i) => `8 ${i} sd${String.fromCharCode(97 + (i % 26))}${'a'.repeat(Math.floor(i / 26))} 1 0 10 0 1 0 10 0 0 10 0`).join('\n');
  const sortie = (k: number, duree: string) => `---SYS\nLinux\n---DUREE\n${duree} 1\n---NET\nentete\nentete\neth0: ${k ? 1e18 : 1000} 1 0 0 0 0 0 0 ${k ? 2000 : 1000} 1 0 0 0 0 0 0\n${net(k)}\n---IO\n${io}\n${'x'.repeat(200_000)}\n---PS\n`;
  const a = compteursPoste(sortie(0, '1000'))!, b = compteursPoste(sortie(1, '1300'))!;
  assert.ok(a.net.length <= MAX_CARTES_POSTE && a.io.length <= MAX_IO_POSTE, `${a.net.length} cartes, ${a.io.length} disques`);
  assert.ok(a.net.every((c) => c.name.length <= 40 && Number.isFinite(c.rx) && Number.isFinite(c.tx)), 'noms coupés, aucun NaN ni infini gardé');
  assert.ok(a.net.every((c) => !c.name.startsWith('veth')), 'les cartes des conteneurs passent après les vraies cartes');
  assert.equal(a.net[0].name, 'eth0');
  // Un poste plein de conteneurs (leurs cartes d'abord) garde sa vraie carte.
  const docker = `---DUREE\n5 1\n---NET\na\nb\n${Array.from({ length: 40 }, (_, i) => `veth${i}: 1 1 0 0 0 0 0 0 1 1 0 0 0 0 0 0`).join('\n')}\nenp3s0: 5 1 0 0 0 0 0 0 5 1 0 0 0 0 0 0\n`;
  assert.ok(compteursPoste(docker)!.net.some((c) => c.name === 'enp3s0'));
  const rel = (c: Releve['compteurs']): Releve => ({ systeme: 'Linux', noyau: '', allumeDepuis: 1, coeurs: 1, charge: [], disques: [], compteurs: c });
  const d = debitsEntre(rel(a), rel(b));
  for (const x of d.reseau ?? []) assert.ok(x.rx >= 0 && x.rx <= DEBIT_MAX && x.tx >= 0 && x.tx <= DEBIT_MAX, JSON.stringify(x));
  assert.ok(!(d.reseau ?? []).some((x) => x.name === 'eth0'), 'un saut de 10^18 octets en 5 minutes n\'est pas une mesure');
  assert.equal(compteursPoste(sortie(0, 'NaN')), undefined); assert.equal(compteursPoste(sortie(0, '1e999')), undefined);
});

test('Windows : l\'heure de la lecture des outils de Windows est rendue avec le tableau et écrite par la page', async () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  let k = 0; const w = monde(async (cmd) => (cmd === 'powershell' ? { code: 0, out: sortieWindows(k++, true), err: '' } : { code: 0, out: '', err: '' }));
  try {
    const d = (await w.v.act('eir', 'tableau', {})).data as Record<string, unknown>;
    assert.equal(typeof d.windowsA, 'number'); assert.ok((d.windowsA as number) <= (d.at as number));
    // Aucune réponse de Hygie ne porte une clé « file » (le serveur remplacerait toute la réponse).
    for (const [a, i] of [['tableau', {}], ['etat', {}], ['courbes', {}], ['processus', {}]] as const) { const r = (await w.v.act('eir', a, i)).data; assert.ok(!(r && typeof r === 'object' && !Array.isArray(r) && 'file' in r), a); }
  } finally { W.LECTEUR_WINDOWS.oublier(); w.fin(); C.sourceSysteme(C.SYSTEME); }
  const page = readFileSync(new URL('../src/web/pages/eir.js', import.meta.url), 'utf8');
  assert.match(page, /d\.windowsA && d\.at - d\.windowsA >= 1000 \? ` · disques, réseau et processus lus à \$\{heure\(d\.windowsA\)\}`/);
  // Un poste muet (mesures pas fraîches) : on ne prétend pas savoir s'il est un Mac (« Odin les lit sur un poste Linux »).
  assert.match(page, /d\.net \|\| d\.io \|\| p\.sansDebit \|\| !p\.frais \? '' : ', ni son réseau/);
});

test('Windows : ce que l\'écran de la maison reçoit de plus avec ce lot, c\'est la colonne « Personne » des processus, et rien d\'autre', async () => {
  const vue = async (comptes: boolean) => {
    C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
    const w = monde(async (cmd) => (cmd === 'powershell' ? { code: 0, out: sortieWindows(0, comptes), err: '' } : { code: 0, out: '', err: '' }));
    // (la veille relit tout de suite : la vue ne reprend pas un relevé gardé d'un autre essai)
    try { await w.v.module('eir')!.watch!.run(w.v.ctx('eir')); const v = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams()); return v.sections.find((s) => s.title === 'Processus') as { columns: string[]; rows: Array<{ cells: string[] }> }; } finally { W.LECTEUR_WINDOWS.oublier(); w.fin(); C.sourceSysteme(C.SYSTEME); }
  };
  const sans = await vue(false), avec = await vue(true);
  const col = avec.columns.indexOf('Personne'); assert.ok(col >= 0);
  assert.deepEqual(sans.rows.map((r) => r.cells[col]), ['—', '—'], 'sans les comptes (avant ce lot) : « — »');
  assert.deepEqual(avec.rows.map((r) => r.cells[col]).sort(), ['autre-compte', 'compte-essai'], 'avec : le compte de Windows (déjà le cas sous Linux)');
  const autres = (t: typeof sans) => t.rows.map((r) => r.cells.filter((_, i) => i !== col && i !== 2));
  assert.deepEqual(autres(avec), autres(sans), 'le reste de la ligne ne change pas (hors processeur, qui se mesure)');
});
