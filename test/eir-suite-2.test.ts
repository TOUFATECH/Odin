// Hygie, troisième lot (ses réponses du 01/12) : les postes suivis par SSH donnent aussi leur réseau et le débit de leurs
// disques (deux lectures de plus dans le même passage, rien d'installé) ; sous Windows, la file d'attente du processeur,
// les zones thermiques (seulement quand leur valeur bouge) et le compte de chaque processus quand Windows le donne.
// Les sorties sont FABRIQUÉES et injectées dans le vrai chemin (le transport SSH est remplacé par un faux poste, le
// lanceur de PowerShell par celui de l'essai) : aucune vraie machine distante, aucune donnée de cette machine-ci.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as C from '../src/valhalla/eir/collect.ts';
import * as W from '../src/valhalla/eir/windows.ts';
import { debitsEntre, ECART_MAX_S, MAX_CARTES_POSTE, SUIVI, type Releve } from '../src/valhalla/eir/suivi.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules } from '../src/valhalla/odin.ts';
import { compteursPoste, courbes, posteSuiviPour, suivreLesPostes } from '../src/valhalla/modules/eir.ts';
import { saveMachine } from '../src/machines/access.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { SIMILAIRES } from '../src/valhalla/names.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import type { Poste } from '../src/valhalla/postes.ts';

const G = 1024 ** 3;
const l = (...c: Array<string | number>) => c.join('\t');
/** Dixièmes de kelvin → degrés Celsius au dixième (la même règle que le code). */
const cel = (k10: number) => Math.round((k10 / 10 - 273.15) * 10) / 10;
/** Une sortie de « qprocess * » fabriquée : en-tête dans une autre langue, compte inconnu entre parenthèses, compte avec une espace, session vide. */
const QPROCESS = [
  ' BENUTZERNAME          SITZUNGSNAME        ID    PID  ABBILD',
  ' (unbekannt)           services             0      4  system',
  '>compte-essai          console              1   4242  transcodeur.exe',
  ' prenom nom            console              1    900  base.exe',
  ' service-essai                              2     77  outil.exe',
];
/** Une sortie du script de Windows : `k` fait avancer les compteurs, `temp` est la zone thermique en dixièmes de kelvin. */
function sortieWindows(k = 0, temp = 3331): string {
  return [
    l('D', 'C:', 'NTFS', 500 * G, 200 * G),
    l('N', 'Carte Ethernet d\'essai', 1_000_000 + k * 5_000_000, 500_000 + k * 1_000_000, 1_000_000_000, 0),
    l('I', '0 C:', 10_000 + k * 20_000_000, 5_000 + k * 10_000_000, 1_000_000 + k * 25_000_000, 50_000_000 + k * 50_000_000),
    l('P', 4242, 'transcodeur.exe', 200_000_000 + k * 100_000_000, 0, 2 * G, 4 * G, 12, 8, 1_000_000, 'C:\\Outils\\transcodeur.exe -i film.mkv'),
    l('P', 900, 'base.exe', 50_000_000, 0, 1 * G, 2 * G, 3, 13, 1_000_000, 'C:\\Base\\base.exe --password Zebre42abc'),
    l('P', 77, 'outil.exe', 0, 0, 1000, 2000, 1, 8, 0, ''),
    l('P', 31, 'secret.exe', 0, 0, 1000, 2000, 1, 8, 0, ''),
    l('Q', 3 + k),
    l('T', '\\_TZ.ZONE_ESSAI', temp, Math.round(temp / 10)),
    ...QPROCESS.map((x) => l('U', x)),
    'FIN',
  ].join('\r\n');
}

test('Windows : le compte de chaque processus lu dans « qprocess » (toute langue), un compte inconnu reste vide', () => {
  const m = W.comptesWindows(QPROCESS);
  assert.equal(m.get(4242), 'compte-essai', 'la marque « > » de la session ouverte est retirée');
  assert.equal(m.get(900), 'prenom nom', 'un compte avec une espace reste entier');
  assert.equal(m.get(77), 'service-essai', 'session vide : le numéro du processus est quand même trouvé');
  assert.equal(m.has(4), false, 'un compte entre parenthèses (inconnu) n\'est pas lu');
  assert.equal(W.comptesWindows([]).size, 0); assert.equal(W.comptesWindows(['   ', 'n\'importe quoi']).size, 0);
  // Une ligne très longue ou abîmée ne fait rien planter ni n'invente de compte.
  assert.equal(W.comptesWindows([QPROCESS[0], `${'x'.repeat(5000)} 1 2`]).size, 1);
});

test('Windows : la sortie lue avec la file d\'attente, la zone thermique (valeur plausible seulement) et les comptes', () => {
  const b = W.lireSortieWindows(sortieWindows(), 1)!;
  assert.equal(b.file, 3); assert.deepEqual(b.temperatures, [{ zone: '\\_TZ.ZONE_ESSAI', c: cel(3331) }]);
  assert.equal(b.comptes.get(4242), 'compte-essai');
  // Une zone à 0, à 500 °C ou vide : écartée (jamais un chiffre inventé) ; à défaut des dixièmes, les kelvins.
  const z = W.lireSortieWindows([l('T', 'a', 0, 0), l('T', 'b', 7731, 773), l('T', 'c', '', ''), l('T', 'd', '', 300), l('Q', ''), 'FIN'].join('\n'), 1)!;
  assert.deepEqual(z.temperatures.map((t) => [t.zone, t.c]), [['d', cel(3000)]]); assert.equal(z.file, undefined);
  // Le script reste en lecture seule, constant, et lit « qprocess » avant de passer la sortie en UTF-8.
  assert.doesNotMatch(W.SCRIPT_WINDOWS, /Stop-|Remove-|Set-|Invoke-|New-Item|Start-Process|-IncludeUserName|GetOwner/);
  assert.ok(W.SCRIPT_WINDOWS.indexOf('qprocess') < W.SCRIPT_WINDOWS.indexOf('UTF8'));
});

test('Windows : une température qui ne bouge jamais n\'est pas une mesure ; elle est montrée dès qu\'elle bouge', () => {
  const T = new W.TemperaturesWindows(), t = 1_000_000;
  const lire = (k: number, temp: number) => W.lireSortieWindows(sortieWindows(0, temp), t + k * 60_000)!;
  const a = lire(0, 3331); T.noter(a); T.noter(a);
  assert.equal(T.etat(a, a.at).etat, 'verification');
  for (let k = 1; k <= 9; k++) T.noter(lire(k, 3331));
  assert.equal(T.etat(lire(9, 3331), t + 9 * 60_000).etat, 'verification');
  const f = lire(11, 3331); T.noter(f); assert.equal(T.etat(f, f.at).etat, 'fixe', '10 minutes sans bouger : valeur fixe, non lue');
  // Une lecture « du passé » (horloge qui recule) n'apprend rien.
  T.noter(lire(-5, 3341)); assert.equal(T.etat(f, f.at).etat, 'fixe');
  const g = lire(12, 3341); T.noter(g); assert.deepEqual(T.etat(g, g.at), { sures: [{ zone: '\\_TZ.ZONE_ESSAI', c: cel(3341) }], etat: 'lues' });
  assert.equal(T.etat(W.lireSortieWindows('FIN', 1), 1).etat, 'absente');
});

test('Windows : la garde de la lecture est de 9 s (la page relit toutes les 5 s : une lecture pour deux relectures)', async () => {
  const L = new W.LecteurWindows(); let n = 0;
  const lancer = async () => { n++; return { code: 0, out: sortieWindows(), err: '' }; };
  const t = 1_000_000;
  await L.lire(lancer, t); await L.lire(lancer, t + 5_000); await L.lire(lancer, t + 8_900);
  assert.equal(n, 1); assert.equal(W.GARDE_WINDOWS, 9_000);
  await L.lire(lancer, t + 9_100); assert.equal(n, 2);
});

function monde(run: (cmd: string, args: string[]) => Promise<{ code: number; out: string; err: string }>, o: { now?: () => Date } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'eir-suite-2-'));
  const appels: string[][] = [];
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), { run: async (cmd, args) => { appels.push([cmd, ...args]); return run(cmd, args); }, fetch, notify: async () => {}, autonomy: () => 'equilibre', ...(o.now ? { now: o.now } : {}) });
  return { v, home, appels, fin: () => { v.stop(); rmSync(home, { recursive: true, force: true }); } };
}

test('Windows par le vrai chemin (veille, tableau, vue) : file d\'attente nommée pour ce qu\'elle est, comptes masqués, températures', async () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  let k = 0, temp = 3331;
  const sortie = (x: number) => sortieWindows(x, temp).replace('prenom nom    ', 'pwd=Zebre9xyz ');
  const w = monde(async (cmd) => (cmd === 'powershell' ? { code: 0, out: sortie(k++), err: '' } : { code: 0, out: '', err: '' }));
  try {
    await w.v.module('eir')!.watch!.run(w.v.ctx('eir'));
    let d = (await w.v.act('eir', 'tableau', { tri: 'memoire' })).data as Record<string, any>;
    // (une clé « file » dans la réponse d'une action la remplace par { file: true } à la sortie du serveur : la page serait vide)
    assert.ok(!('file' in d)); assert.equal(d.load, null, 'la charge de Linux : jamais inventée'); assert.ok(d.fileAttente && d.fileAttente.v >= 3);
    assert.match(d.phraseNonLus, /file d'attente du processeur/); assert.match(d.phraseNonLus, /La charge de Linux n'existe pas sous Windows/);
    assert.equal(d.capteurs, null); assert.match(d.raisonCapteurs, /dès qu'elle a bougé/);
    const parPid = new Map(d.processus.liste.map((p: { pid: number; user: string }) => [p.pid, p.user]));
    assert.equal(parPid.get(4242), 'compte-essai'); assert.equal(parPid.get(31), '', 'pas donné par Windows : vide (la page montre « — »)');
    assert.doesNotMatch(JSON.stringify(d), /Zebre42abc|Zebre9xyz/, 'lignes de commande et comptes passent par le masquage');
    assert.match(d.phraseNonLus, /sinon « — »/);
    // La zone thermique bouge : elle est montrée, rangée, et dans la vue.
    temp = 3345; await new Promise((r) => setTimeout(r, 5)); W.LECTEUR_WINDOWS.dernier = undefined;
    await w.v.module('eir')!.watch!.run(w.v.ctx('eir'));
    W.LECTEUR_WINDOWS.dernier = undefined;
    d = (await w.v.act('eir', 'tableau', {})).data as Record<string, any>;
    assert.deepEqual(d.capteurs?.map((x: { label: string; value: number }) => [x.label, x.value]), [['Zone thermique 1', cel(3345)]]);
    assert.equal(d.raisonCapteurs, undefined); assert.match(d.phraseNonLus, /les températures/);
    const vue = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams());
    assert.ok(vue.kpis?.some((x) => x.label === 'File d\'attente du processeur'), JSON.stringify(vue.kpis));
    assert.ok(!vue.kpis?.some((x) => /Charge/.test(x.label)), 'la file d\'attente ne se fait pas passer pour la charge');
    const capt = vue.sections.find((s) => s.title === 'Capteurs') as { items: Array<{ title: string }> };
    assert.deepEqual(capt.items.map((x) => x.title), ['Zone thermique 1']);
    const etat = await w.v.act('eir', 'etat', {}); assert.match(etat.text, /file d'attente du processeur \d/);
    assert.doesNotMatch(JSON.stringify(etat), /Zebre42abc/);
  } finally { W.LECTEUR_WINDOWS.oublier(); w.fin(); C.sourceSysteme(C.SYSTEME); }
});

test('Windows : sans zone thermique donnée, la raison est dite ; les séries rangent la file d\'attente et jamais une température fixe', () => {
  C.sourceSysteme({ ...C.SYSTEME, systeme: 'win32' });
  try {
    const t = Date.now(), sans = W.lireSortieWindows(sortieWindows().replace(/^T\t.*$/m, ''), t)!;
    const h = C.health(t, 'win32', C.VEILLE, sans);
    assert.equal(h.capteursWindows, 'absente'); assert.equal(h.lu.capteurs, false); assert.equal(h.fileProcesseur, 3);
    const s = C.toSeries(h); assert.equal(s['eir.fileattente'], 3); assert.ok(!('eir.load1' in s)); assert.ok(!Object.keys(s).some((x) => x.startsWith('eir.temp.')));
    const fixe = W.lireSortieWindows(sortieWindows(1), t + 60_000)!, h2 = C.health(t + 60_000, 'win32', C.VEILLE, fixe);
    assert.equal(h2.capteursWindows, 'verification'); assert.ok(!Object.keys(C.toSeries(h2)).some((x) => x.startsWith('eir.temp.')));
  } finally { C.sourceSysteme(C.SYSTEME); }
});

// ---------------- Postes suivis : le réseau et le débit des disques ----------------
const rel = (compteurs?: Releve['compteurs']): Releve => ({ systeme: 'Linux', noyau: '', allumeDepuis: 1, coeurs: 2, charge: [], disques: [], ...(compteurs ? { compteurs } : {}) });
const cpt = (duree: number, rx: number, lu: number) => ({ duree, net: [{ name: 'eth0', rx, tx: rx / 2, erreurs: 1 }, { name: 'docker0', rx, tx: rx, erreurs: 0 }], io: [{ name: 'sda', read: lu, write: lu / 2, busyMs: lu / 1e6 }] });

test('postes suivis : un débit se calcule entre deux passages, jamais au premier, ni après un redémarrage, ni sur des relevés trop éloignés', () => {
  assert.deepEqual(debitsEntre(undefined, rel()), {}, 'un poste qui ne donne pas ses compteurs (Mac) : non lus');
  assert.deepEqual(debitsEntre(undefined, rel(cpt(1000, 0, 0))), { sansDebit: 'premier' }, 'premier passage : aucun zéro inventé');
  assert.deepEqual(debitsEntre(rel(), rel(cpt(1000, 0, 0))), { sansDebit: 'premier' });
  const d = debitsEntre(rel(cpt(1000, 1_000_000, 1e9)), rel(cpt(1300, 31_000_000, 1.3e9)));
  assert.deepEqual(d.reseau?.map((n) => [n.name, n.kind, n.rx, n.tx, n.errors]), [['eth0', 'filaire', 100_000, 50_000, 1], ['docker0', 'conteneurs', 100_000, 100_000, 0]]);
  assert.deepEqual(d.debits, [{ name: 'sda', read: 1e6, write: 5e5, busy: 0 }]);
  assert.equal(d.sansDebit, undefined);
  // Le temps est celui du poste (sa durée d'allumage) : l'horloge d'Odin n'y entre pas.
  assert.deepEqual(debitsEntre(rel(cpt(1000, 5e9, 5e9)), rel(cpt(200, 10, 10))), { sansDebit: 'redemarre' }, 'durée d\'allumage qui recule : redémarré');
  assert.deepEqual(debitsEntre(rel(cpt(1000, 5e9, 5e9)), rel(cpt(1300, 10, 10))), { sansDebit: 'redemarre' }, 'tous les compteurs repartis de zéro : redémarré');
  assert.deepEqual(debitsEntre(rel(cpt(1000, 0, 0)), rel(cpt(1000 + ECART_MAX_S + 1, 10, 10))), { sansDebit: 'ecart' }, 'deux relevés trop éloignés');
  assert.deepEqual(debitsEntre(rel(cpt(1000, 0, 0)), rel(cpt(1000.5, 10, 10))), { sansDebit: 'premier' }, 'deux relevés à moins d\'une seconde : mesure en cours');
  // Une seule carte remise à zéro : elle n'a pas de ligne cette fois, les autres oui.
  const a = cpt(1000, 1000, 1000), b = cpt(1300, 4000, 4000); b.net[0].rx = 5;
  assert.deepEqual(debitsEntre(rel(a), rel(b)).reseau?.map((n) => n.name), ['docker0']);
});

/** La sortie d'un faux poste Linux au passage `k` (5 minutes de plus à chaque passage). */
function sondeAvecCompteurs(k: number, cartes = ['eth0', 'wlan0', 'docker0']): string {
  const net = cartes.map((c, i) => `${c.padStart(6)}: ${1_000_000 + k * 300 * 125_000 * (i + 1)} 10 2 0 0 0 0 0 ${500_000 + k * 300 * 25_000} 10 1 0 0 0 0 0`).join('\n');
  return `---SYS\nLinux\nhote-lu-sur-le-poste\n6.8.0\n---STAT\ncpu  1000 0 500 8000 100 0 0 0 0 0\ncpu  1100 0 550 8300 150 0 0 0 0 0\n---MEM\nMemTotal:        8000000 kB\nMemAvailable:    6000000 kB\n---CHARGE\n0.52 0.40 0.31 1/312 4242\n---DUREE\n${1_000_000 + k * 300}.50 4000000.00\n---COEURS\n4\n---DISQUES\nFilesystem     1024-blocks      Used Available Capacity Mounted on\n/dev/sda1        100000000  61000000  39000000      61% /\n---NET\nInter-|   Receive\n face |bytes    packets errs drop fifo compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n    lo: 999 1 0 0 0 0 0 0 999 1 0 0 0 0 0 0\n${net}\n---IO\n   8       0 sda 100 0 ${2048 + k * 300 * 2048} 50 100 0 ${1024 + k * 300 * 1024} 60 0 ${1000 + k * 150_000} 110\n   8       1 sda1 100 0 999 50 100 0 999 60 0 999 110\n---PS\n  PID USER     %CPU %MEM   RSS STAT     TIME COMMAND\n 4242 web      12.5  3.0 240000 Sl  01:02:03 /usr/bin/serveur --token Zebre42abc\n`;
}
function fauxPoste(sortie: (id: string) => Promise<string>): (ctx: ModCtx, id: string) => Poste {
  return (_ctx, id) => ({ id, nom: id, local: false, has: async () => true, lire: async () => '', systeme: async () => 'linux', run: async () => ({ code: 0, out: await sortie(id), err: '' }) });
}
async function finDuPassage(): Promise<void> { for (let i = 0; i < 100 && SUIVI.occupe; i++) await new Promise((r) => setTimeout(r, 20)); }

test('postes suivis par le vrai chemin : les cartes « Réseau » et « Débit des disques » du poste, ses courbes, rien de plus pour l\'écran de la maison', async () => {
  let t = new Date('2026-12-01T10:00:20').getTime(), k = 0;
  const w = monde(async () => ({ code: 1, out: '', err: '' }), { now: () => new Date(t) });
  const web = saveMachine(w.home, { label: 'serveur-web', host: '203.0.113.10', user: 'root', password: 'Secret-Poste-9', via: 'ssh' });
  posteSuiviPour(fauxPoste(async () => sondeAvecCompteurs(k, ['eth0', 'wlan0', '<img src=x onerror=alert(1)>', 'docker0'])));
  SUIVI.etats.clear(); SUIVI.bientot();
  // Ce que lit l'écran de la maison (une tablette « complet ») : la vue, sans paramètre.
  const maison = async () => { const vu = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams()); return { titres: vu.sections.map((s) => s.title), texte: JSON.stringify({ k: vu.kpis?.map((x) => x.label), s: vu.sections.map((s) => s.title), side: vu.side }) }; };
  try {
    const avant = await maison();
    await w.v.act('eir', 'suivre_poste', { machine: 'serveur-web' }); await finDuPassage();
    // Premier passage : pas de débit, dit « mesure en cours » (jamais un zéro).
    let d = (await w.v.act('eir', 'tableau', { suivi: web.id })).data as Record<string, any>;
    assert.equal(d.poste.etat, 'ok'); assert.equal(d.net, null); assert.equal(d.io, null); assert.equal(d.poste.sansDebit, 'premier');
    // Deuxième passage, 5 minutes plus tard (la sonde reste celle d'avant, avec deux lectures de plus).
    t += 5 * 60_000; k = 1; SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir')); w.v.metrics.flush();
    d = (await w.v.act('eir', 'tableau', { suivi: web.id })).data as Record<string, any>;
    assert.equal(d.poste.sansDebit, undefined); assert.equal(d.lu.net, true); assert.equal(d.lu.io, true);
    assert.deepEqual(d.net.map((n: { name: string; kind: string; rx: number; tx: number }) => [n.name, n.kind, n.rx, n.tx]), [['eth0', 'filaire', 125_000, 25_000], ['wlan0', 'wifi', 250_000, 25_000], ['<img src=x onerror=alert(1)>', 'autre', 375_000, 25_000]], 'les conteneurs ne sont pas montrés ; un nom reste un texte');
    assert.deepEqual(d.io, [{ name: 'sda', read: 1024 * 1024, write: 512 * 1024, busy: 50 }], 'les partitions ne sont pas comptées deux fois');
    assert.doesNotMatch(JSON.stringify(d), /compteurs|duree|Zebre42abc|203\.0\.113|Secret-Poste|hote-lu-sur-le-poste/, 'ni compteurs bruts, ni secret, ni adresse');
    // Les séries et la courbe « Réseau » du poste (une courbe a besoin de deux instants : un troisième passage).
    t += 5 * 60_000; k = 2; SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir')); w.v.metrics.flush();
    const cp = courbes('1h', t + 60_000, `eir.poste.${web.id}.`), res = cp.courbes.find((x) => x.titre === 'Réseau');
    assert.ok(res, JSON.stringify(cp.courbes.map((x) => x.titre)));
    const rx = (125_000 + 250_000 + 375_000) * 8 / 1e6, tx = 75_000 * 8 / 1e6;
    assert.deepEqual(res!.series.map((s) => s.points.filter((v) => v !== null)), [[rx, rx], [tx, tx]], 'le total sans les conteneurs');
    // L'écran de la maison ne reçoit rien de plus sur les postes qu'avant ce lot.
    const apres = await maison();
    assert.deepEqual(apres.titres, avant.titres);
    assert.doesNotMatch(apres.texte, /serveur-web|eth0|wlan0|sda|onerror|203\.0\.113|Postes suivis/);
    // Le bloc « Postes suivis » de la page ne montre pas les cartes non plus (seulement l'état du poste).
    const loc = (await w.v.act('eir', 'tableau', {})).data as { suivi: unknown };
    assert.doesNotMatch(JSON.stringify(loc.suivi), /eth0|sda|compteurs/);
    // Le poste redémarre (sa durée d'allumage repart de zéro) : pas de débit ce passage-là.
    t += 5 * 60_000; posteSuiviPour(fauxPoste(async () => sondeAvecCompteurs(0).replace(/---DUREE\n[^\n]*/, '---DUREE\n120.00 400.00')));
    SUIVI.bientot(); await suivreLesPostes(w.v.ctx('eir'));
    d = (await w.v.act('eir', 'tableau', { suivi: web.id })).data as Record<string, any>;
    assert.equal(d.poste.sansDebit, 'redemarre'); assert.equal(d.net, null); assert.equal(d.io, null);
  } finally { posteSuiviPour(); SUIVI.etats.clear(); w.fin(); }
});

test('postes suivis : cartes et disques bornés par poste ; un Mac (sans compteurs) reste « non lu »', () => {
  const beaucoup = sondeAvecCompteurs(0, Array.from({ length: 40 }, (_, i) => `eth${i}`));
  assert.equal(compteursPoste(beaucoup)!.net.length, MAX_CARTES_POSTE);
  const mac = sondeAvecCompteurs(0).replace(/---DUREE\n[^\n]*\n/, '---DUREE\n').replace(/---NET[^]*?---PS/, '---NET\n---IO\n---PS');
  assert.equal(compteursPoste(mac), undefined);
  assert.equal(compteursPoste(sondeAvecCompteurs(0).replace(/---DUREE\n[^\n]*/, '---DUREE\nabc')), undefined, 'durée d\'allumage illisible : rien (jamais un débit sans temps sûr)');
});

test('la page de Hygie : les raisons d\'un débit absent sont écrites, la file d\'attente est nommée, aucun nom de logiciel d\'origine', () => {
  const page = readFileSync(new URL('../src/web/pages/eir.js', import.meta.url), 'utf8');
  assert.match(page, /SANS_DEBIT = \{ premier:/); assert.match(page, /carte\('File d\\'attente'/); assert.match(page, /La charge de Linux n\\'existe pas sous Windows/); assert.match(page, /d\.raisonCapteurs/);
  assert.match(page, /\.hy-t td\.nom\{white-space:normal/, 'un long nom de carte passe à la ligne');
  assert.doesNotMatch(page, /keydown|keyup|keypress|accesskey/i);
  const noms = SIMILAIRES.eir ?? []; assert.ok(noms.length > 0);
  const interdit = new RegExp('\\b(?:' + noms.map((n) => n.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('|') + ')\\b', 'i');
  for (const f of ['../src/valhalla/eir/windows.ts', '../src/valhalla/eir/suivi.ts', '../src/valhalla/eir/collect.ts', '../src/web/pages/eir.js', './eir-suite-2.test.ts']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), interdit, f);
});
