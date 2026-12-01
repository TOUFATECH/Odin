// La page « Énergie » de l'écran de la maison (lot 51b ; sa réponse du 01/12 : « Oui, construis-la ») : ce que mesurent
// ses prises, rien d'autre (src/valhalla/maison-energie.ts, src/web/pages/maison-energie.js).
// - Un relevé simulé donne le bon total du jour (au fuseau d'Odin) ; un jour sans relevé n'a pas de valeur, jamais un zéro ;
//   « pas encore 7 jours » ; aucune part « par usage », aucun prix ; une puissance non lue est dite non lue.
// - Sans prise qui mesure : « vide ». Refusé : rien n'est lu.
// - Par le vrai chemin (un vrai Odin d'essai, de faux appareils sur le relais) : l'action est celle que Midgard range
//   (modules/midgard.ts) ; sa session seule la reçoit ; un membre (avec ou sans le droit sur la maison), une clé d'accès,
//   la session avec une clé, une tablette « maison » ou « complet », une requête sans session, une automatisation, une
//   conversation marquée, une autre appli : refusés, le magasin n'est pas lu ; l'écran de la maison ne leur rend rien de
//   plus qu'avant (« avant » : Midgard sans l'action, exactement comme avant le lot).
// Les relevés sont fabriqués (aucune vraie prise ici) et passent par le vrai chemin du code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import type { Point } from '../src/valhalla/metrics.ts';
import { ACTION_ENERGIE, energiePour, PRISES_MAX, prisesQuiMesurent } from '../src/valhalla/maison-energie.ts';
import * as A from '../src/valhalla/modules/appareils.ts';
import { homeDevices, midgard } from '../src/valhalla/modules/midgard.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import type { Metrics } from '../src/valhalla/metrics.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import { jourPlus, lectureReleves, localDe } from '../src/valhalla/widgets/maison-courbes.ts';
import type { SourceWidget } from '../src/valhalla/widgets/sorte.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const MIN = 60_000;
// Un fuseau d'Odin différent de celui de la machine.
const MAINT = Date.UTC(2026, 10, 20, 3, 0);
const FZ = -new Date(MAINT).getTimezoneOffset() === 9 * 60 ? 'America/New_York' : 'Asia/Tokyo';
const ICI = localDe(MAINT, FZ)!;
function aLHeure(jour: string, h: number, m = 0): number {
  let t = Date.parse(`${jour}T00:00:00Z`) + (h * 60 + m) * MIN;
  for (let i = 0; i < 3; i++) { const l = localDe(t, FZ)!; t -= (Date.parse(`${l.jour}T00:00:00Z`) + l.minute * MIN) - (Date.parse(`${jour}T00:00:00Z`) + (h * 60 + m) * MIN); }
  return t;
}
type Ap = { id: string; nom: string; ids: string; piece: string; sorte: string; etat: string; unite: string; marche: string; arret: string; vuA?: number; enLigne?: boolean; liens?: string[] };
const ap = (id: string, sorte: string, etat: string, o: Partial<Ap> = {}): Ap => ({ id, nom: `Appareil ${id}`, ids: id, piece: 'Pièce A', sorte, etat, unite: '', marche: '', arret: '', vuA: MAINT - 2 * MIN, ...o });
/** Deux prises qui mesurent, une prise qui ne mesure pas, un compteur général (pas une prise), une température. */
const JEU = (): Ap[] => [
  ap('pr1', 'prise', 'on', { nom: 'Prise B', liens: ['tasmota:0a'] }), ap('e1', 'capteur', '2.5', { unite: 'kWh', liens: ['tasmota:0a'] }), ap('w1', 'capteur', '120', { unite: 'W', liens: ['tasmota:0a'] }),
  ap('pr2', 'prise', 'on', { nom: 'Prise A', liens: ['tasmota:0b'] }), ap('e2', 'capteur', '900', { unite: 'Wh', liens: ['tasmota:0b'] }), ap('w2', 'capteur', '0.05', { unite: 'kW', liens: ['tasmota:0b'] }),
  ap('pr3', 'prise', 'off', { nom: 'Prise C', liens: ['tasmota:0c'] }),
  ap('g1', 'capteur', '5000', { unite: 'kWh' }), ap('t1', 'capteur', '21.5', { unite: '°C', liens: ['tasmota:0a'] }),
];
const serie = (id: string, m: A.MesureReleve) => A.nomSerie(id, m)!;
function fausse(appareils: Ap[] | undefined, series: Record<string, Point[]>, avecMagasin = true) {
  const espions: string[] = [];
  const m = { points: (n: string, de: number, a = MAINT, o: { prive?: boolean } = {}) => (o.prive === true ? (series[n] ?? []).filter((p) => p[0] >= de && p[0] <= a) : []) } as unknown as Pick<Metrics, 'points'>;
  const src = {
    appareilsMaison: async () => { espions.push('appareils'); return appareils ? { unites: 'metrique', appareils } : undefined; },
    ...(avecMagasin ? { relevesMaison: (() => { let r: ReturnType<typeof lectureReleves> | undefined; return () => { espions.push('releves'); return (r ??= lectureReleves(m, FZ, () => MAINT)); }; })() } : {}),
  } as unknown as Pick<SourceWidget, 'appareilsMaison' | 'relevesMaison'>;
  return { src, espions };
}
/** e1 : 0,6 kWh aujourd'hui (pont de minuit), 1,0 kWh il y a 2 jours ; rien les autres jours. w1 : des watts toutes les 10 min. */
function releves(): Record<string, Point[]> {
  const hier = jourPlus(ICI.jour, -1), avantHier = jourPlus(ICI.jour, -2), s: Record<string, Point[]> = {};
  s[serie('e1', 'energie')] = [[aLHeure(avantHier, 8), 3], [aLHeure(avantHier, 20), 4], [aLHeure(hier, 23, 0), 1.0], [aLHeure(hier, 23, 30), 1.4], [aLHeure(ICI.jour, 0, 30), 1.9], [aLHeure(ICI.jour, 1, 0), 2.5]];
  const w1: Point[] = []; for (let m = 0; m < 11 * 60; m += 10) w1.push([aLHeure(ICI.jour, 0, m), 100 + m / 10]);
  s[serie('w1', 'puissance')] = w1;
  s[serie('g1', 'energie')] = [[aLHeure(ICI.jour, 0, 30), 5000], [aLHeure(ICI.jour, 1, 0), 5010]];
  return s;
}
type D = Record<string, any>;
const lirePour = async (proprio: boolean, appareils: Ap[] | undefined, series: Record<string, Point[]>, choisi = '', magasin = true) => { const f = fausse(appareils, series, magasin); return { e: await energiePour(proprio, f.src, choisi, () => MAINT) as D, espions: f.espions }; };

// ------------------------------------------------------------------ le calcul, sur une fausse source

test('les prises qui mesurent : un capteur de watts ou d\'énergie qui partage un lien avec une prise ; ni le compteur général, ni une température, ni une prise sans capteur', () => {
  const g = prisesQuiMesurent(JEU() as never);
  assert.deepEqual(g.map((x) => [x.prise.id, x.puissance?.id, x.energie?.id]).sort(), [['pr1', 'w1', 'e1'], ['pr2', 'w2', 'e2']]);
});

test('refusé : rien n\'est lu (ni les appareils, ni le magasin)', async () => {
  const { e, espions } = await lirePour(false, JEU(), releves());
  assert.deepEqual(e, { etat: 'refuse', raison: 'proprietaire_seul' }); assert.deepEqual(espions, []);
});

test('aucune prise qui mesure : « vide », et le magasin n\'est pas lu ; Midgard muette : dit', async () => {
  const { e, espions } = await lirePour(true, [ap('pr3', 'prise', 'off', { liens: ['tasmota:0c'] }), ap('g1', 'capteur', '5000', { unite: 'kWh' })], releves());
  assert.deepEqual(e, { etat: 'vide', raison: 'aucune_prise' }); assert.deepEqual(espions, ['appareils']);
  assert.deepEqual((await lirePour(true, undefined, {})).e, { etat: 'source_absente', raison: 'appli_muette' });
});

test('un relevé simulé donne le bon total du jour, au fuseau d\'Odin ; le compteur général n\'est pas compté', async () => {
  const { e } = await lirePour(true, JEU(), releves());
  assert.equal(e.etat, 'ok');
  const d = e.donnee, b = d.appareils.find((x: D) => x.id === 'pr1');
  assert.equal(b.jour.kwh, 0.6, 'la prise : 0,6 kWh aujourd\'hui');
  assert.equal(d.jour.etat, 'ok'); assert.equal(d.jour.donnee.total.kwh, 0.6, 'le total du jour : 0,6 kWh (pas les 10 kWh du compteur général)');
  assert.equal(d.jour.donnee.total.prises, 1);
  assert.equal(d.fuseau, FZ); assert.equal(d.prises, 2);
});

test('jamais un zéro à la place d\'une absence ; « pas encore 7 jours »', async () => {
  const { e } = await lirePour(true, JEU(), releves()), d = e.donnee;
  // e2 n'a aucun relevé : ni jour, ni semaine (pas de 0).
  const a = d.appareils.find((x: D) => x.id === 'pr2');
  assert.equal('jour' in a, false); assert.equal('semaine' in a, false);
  // e1 : trois jours connus sur la semaine (avant-hier 1, hier 0,4, aujourd'hui 0,6) ; les autres : sans valeur.
  const b = d.appareils.find((x: D) => x.id === 'pr1');
  assert.deepEqual(b.semaine, { kwh: 2, jours: 3 });
  assert.equal(d.semaine.etat, 'ok'); assert.equal(d.semaine.donnee.complet, false, 'pas encore 7 jours');
  for (const j of d.semaine.donnee.jours) if (![0, -1, -2].map((n) => jourPlus(ICI.jour, n)).includes(j.jour)) assert.equal('kwh' in j, false, `${j.jour} : sans valeur, pas de zéro`);
  assert.doesNotMatch(JSON.stringify(e), /usage|prix|tarif|euro|cout|coût/i, 'aucune part « par usage », aucun prix');
});

test('7 jours de relevés : la semaine est complète', async () => {
  const s: Record<string, Point[]> = {};
  const pts: Point[] = []; let v = 10;
  for (let i = -7; i <= 0; i++) { const j = jourPlus(ICI.jour, i); for (const h of [0, 6, 11]) { pts.push([aLHeure(j, h, i === -7 ? 0 : 5), v]); v += 0.5; } }
  s[serie('e1', 'energie')] = pts;
  const { e } = await lirePour(true, JEU(), s);
  assert.equal(e.donnee.semaine.donnee.complet, true);
  assert.equal(e.donnee.appareils.find((x: D) => x.id === 'pr1').semaine.jours, 7);
});

test('maintenant : les watts lus, en W ; hors ligne et illisible sont dits non lus ; l\'heure est celle d\'Odin, jamais celle d\'une box', async () => {
  const jeu = JEU();
  const { e } = await lirePour(true, jeu, {}), d = e.donnee;
  const p1 = d.appareils.find((x: D) => x.id === 'pr1'), p2 = d.appareils.find((x: D) => x.id === 'pr2');
  assert.deepEqual(p1.puissance, { w: 120, at: MAINT - 2 * MIN }); assert.deepEqual(p2.puissance, { w: 50, at: MAINT - 2 * MIN }, 'kW → W');
  assert.deepEqual(d.maintenant, { w: 170, lues: 2, prises: 2 });
  jeu.find((x) => x.id === 'w1')!.enLigne = false; jeu.find((x) => x.id === 'w2')!.etat = 'unavailable';
  const d2 = (await lirePour(true, jeu, {})).e.donnee;
  assert.deepEqual(d2.appareils.find((x: D) => x.id === 'pr1').puissance, { nonLu: 'hors_ligne' });
  assert.deepEqual(d2.appareils.find((x: D) => x.id === 'pr2').puissance, { nonLu: 'illisible' });
  assert.deepEqual(d2.maintenant, { lues: 0, prises: 2 }, 'aucune valeur inventée');
  // Une box reliée (« ha: ») : la valeur, sans l'heure (celle de la box) ; une heure dans l'avenir : pas dite.
  const box = [ap('ha:p', 'prise', 'on', { liens: ['x'] }), ap('ha:w', 'capteur', '10', { unite: 'W', liens: ['x'] }), ap('pr9', 'prise', 'on', { liens: ['y'] }), ap('w9', 'capteur', '5', { unite: 'W', liens: ['y'], vuA: MAINT + 3_600_000 })];
  const d3 = (await lirePour(true, box, {})).e.donnee;
  assert.deepEqual(d3.appareils.find((x: D) => x.id === 'ha:p').puissance, { w: 10 });
  assert.deepEqual(d3.appareils.find((x: D) => x.id === 'pr9').puissance, { w: 5 });
});

test('les sommes refaites à la main : trous, relevés en double, relevé à minuit, compteur remis à zéro, prise débranchée puis rebranchée, valeur négative, changement d\'heure', async () => {
  // Une prise, son compteur d'énergie (kWh) ; chaque cas est refait à la main dans son commentaire.
  const hier = jourPlus(ICI.jour, -1), j = ICI.jour;
  const cas: Array<[string, Point[], number]> = [
    // 1 → 1,5 → 2,25 (deux trous de plusieurs heures) : 0,5 + 0,75 = 1,25
    ['trous', [[aLHeure(j, 0, 5), 1], [aLHeure(j, 1, 0), 1.5], [aLHeure(j, 2, 40), 2.25]], 1.25],
    // 1, 1 (même minute), 1,2, 1,2 : 0,2 (un relevé en double ne compte pas deux fois)
    ['doubles', [[aLHeure(j, 0, 5), 1], [aLHeure(j, 0, 5), 1], [aLHeure(j, 1, 0), 1.2], [aLHeure(j, 1, 0), 1.2]], 0.2],
    // 23 h 50 la veille (4) → minuit pile (4,1) → 2 h (4,6) : le pont de minuit compte 0,1, puis 0,5 = 0,6
    ['minuit', [[aLHeure(hier, 23, 50), 4], [aLHeure(j, 0, 0), 4.1], [aLHeure(j, 2, 0), 4.6]], 0.6],
    // 5 → 5,4 (+0,4) → 0,1 (remis à zéro : +0,1) → 0,3 (+0,2) = 0,7
    ['remis à zéro', [[aLHeure(j, 0, 5), 5], [aLHeure(j, 0, 30), 5.4], [aLHeure(j, 1, 0), 0.1], [aLHeure(j, 2, 0), 0.3]], 0.7],
    // débranchée puis rebranchée, le compteur a perdu 0,02 : 1 → 1,3 (+0,3) ; 1,28 ignoré ; 1,5 (+0,2) = 0,5 (jamais plus que vrai)
    ['débranchée', [[aLHeure(j, 0, 5), 1], [aLHeure(j, 0, 30), 1.3], [aLHeure(j, 1, 0), 1.28], [aLHeure(j, 2, 0), 1.5]], 0.5],
    // une valeur négative (prise défaillante) n'est pas un relevé : 1 → 1,2 = 0,2
    ['négative', [[aLHeure(j, 0, 5), 1], [aLHeure(j, 1, 0), -5], [aLHeure(j, 2, 0), 1.2]], 0.2],
  ];
  for (const [nom, pts, kwh] of cas) {
    const { e } = await lirePour(true, JEU(), { [serie('e1', 'energie')]: pts });
    assert.equal(e.donnee.appareils.find((x: D) => x.id === 'pr1').jour.kwh, kwh, `${nom} : la prise`);
    assert.equal(e.donnee.jour.donnee.total.kwh, kwh, `${nom} : le total du jour`);
  }
  // Le jour d'un changement d'heure (23 h ou 25 h) : 1 → 1,2 → 2 dans la journée = 1, sans jour en double ni perdu.
  assert.equal(A.energieDuJour([[Date.parse('2026-03-29T00:30:00+01:00'), 1], [Date.parse('2026-03-29T03:30:00+02:00'), 1.2], [Date.parse('2026-03-29T23:30:00+02:00'), 2]], '2026-03-29', 'Europe/Paris'), 1);
  assert.equal(A.energieDuJour([[Date.parse('2026-10-25T00:10:00+02:00'), 1], [Date.parse('2026-10-25T02:30:00+02:00'), 1.1], [Date.parse('2026-10-25T02:30:00+01:00'), 1.2], [Date.parse('2026-10-25T23:50:00+01:00'), 2]], '2026-10-25', 'Europe/Paris'), 1);
});

test('maintenant : une puissance négative ou plus grande que ce qu\'une prise peut faire passer est dite non lue, jamais ajoutée au total', async () => {
  const jeu = JEU();
  jeu.find((x) => x.id === 'w1')!.etat = '-400'; jeu.find((x) => x.id === 'w2')!.etat = '99'; // 99 kW sur une prise
  const d = (await lirePour(true, jeu, {})).e.donnee;
  assert.deepEqual(d.appareils.find((x: D) => x.id === 'pr1').puissance, { nonLu: 'illisible' });
  assert.deepEqual(d.appareils.find((x: D) => x.id === 'pr2').puissance, { nonLu: 'illisible' });
  assert.deepEqual(d.maintenant, { lues: 0, prises: 2 });
  jeu.find((x) => x.id === 'w2')!.etat = '3.5'; // 3,5 kW : une vraie valeur
  assert.deepEqual((await lirePour(true, jeu, {})).e.donnee.maintenant, { w: 3500, lues: 1, prises: 2 });
});

test('beaucoup de prises : 40 sont toutes rendues ; au-delà de PRISES_MAX, le reste est compté, pas inventé', async () => {
  const beaucoup = (n: number) => Array.from({ length: n }, (_, i) => [ap(`p${i}`, 'prise', 'on', { liens: [`l${i}`], nom: `Prise ${i}` }), ap(`w${i}`, 'capteur', String(i + 1), { unite: 'W', liens: [`l${i}`] })]).flat();
  const d40 = (await lirePour(true, beaucoup(40), {})).e.donnee;
  assert.equal(d40.appareils.length, 40); assert.equal('autres' in d40, false); assert.deepEqual(d40.maintenant, { w: 820, lues: 40, prises: 40 }); // 1 + 2 + … + 40
  const dMax = (await lirePour(true, beaucoup(PRISES_MAX + 3), {})).e.donnee;
  assert.equal(dMax.appareils.length, PRISES_MAX); assert.equal(dMax.autres, 3); assert.equal(dMax.prises, PRISES_MAX + 3);
});

test('la courbe d\'une prise choisie : ses watts des dernières 24 heures ; une prise inconnue : rien ; sans magasin : les valeurs du moment seulement', async () => {
  const d = (await lirePour(true, JEU(), releves(), 'pr1')).e.donnee;
  assert.equal(d.courbe.appareil, 'pr1'); assert.equal(d.courbe.unite, 'W'); assert.ok(d.courbe.donnee.morceaux.flat().length >= 2);
  assert.equal('donnee' in (await lirePour(true, JEU(), {}, 'pr2')).e.donnee.courbe, false, 'pas deux relevés : pas de courbe');
  assert.equal('courbe' in (await lirePour(true, JEU(), releves(), 'inconnue')).e.donnee, false);
  const { e, espions } = await lirePour(true, JEU(), releves(), 'pr1', false);
  assert.equal(e.donnee.releves, false); assert.equal('jour' in e.donnee, false); assert.equal('semaine' in e.donnee, false); assert.equal('courbe' in e.donnee, false);
  assert.equal(e.donnee.maintenant.w, 170); assert.deepEqual(espions, ['appareils']);
});

test('l\'action : une lecture, propriétaire seul, ni rapide ni au journal, texte d\'ailleurs ; ses mots sont précis ; rangée dans Midgard (une fois)', () => {
  assert.equal(midgard.actions.filter((a) => a.id === 'energie_prises').length, 1, 'la page est branchée : l\'action est dans Midgard, une seule fois');
  assert.equal(midgard.actions.find((a) => a.id === 'energie_prises'), ACTION_ENERGIE);
  assert.equal(ACTION_ENERGIE.read, true); assert.equal(ACTION_ENERGIE.proprietaireSeul, true); assert.equal(ACTION_ENERGIE.quick, false); assert.equal(ACTION_ENERGIE.quiet, true); assert.equal(ACTION_ENERGIE.external, true);
  for (const w of ACTION_ENERGIE.words ?? []) assert.match(w, /prises/, `« ${w} » : parle des prises`);
});

// ------------------------------------------------------------------ la page, sans document

const PAGE = readFileSync(new URL('../src/web/pages/maison-energie.js', import.meta.url), 'utf8');
const P = (() => { const window: Record<string, any> = {}; vm.runInNewContext(PAGE, { window, document: undefined }); return window.OdinMaisonEnergie; })();

test('la page : chaque état dit en clair (pas encore branchée, refusé, fermé, panne, vide, muette) ; ok : la donnée', () => {
  assert.equal(P.lire(null).cas, 'charge');
  // L'action est rangée dans Midgard : « action inconnue » n'arrive pas ; si elle arrivait, ce serait une panne (rien de mort à l'écran).
  assert.equal(P.lire({ ok: false, error: 'action inconnue' }).cas, 'panne'); assert.equal('pasBranchee' in P.TEXTES, false);
  assert.equal(P.lire({ ok: false, code: 'proprietaire', text: 'x' }).cas, 'refuse');
  assert.equal(P.lire({ ferme: true }).cas, 'ferme'); assert.equal(P.lire({ panne: true }).cas, 'panne');
  assert.equal(P.lire({ ok: true, data: { etat: 'vide', raison: 'aucune_prise' } }).cas, 'vide');
  assert.equal(P.lire({ ok: true, data: { etat: 'source_absente', raison: 'appli_muette' } }).cas, 'muette');
  assert.equal(P.lire({ ok: false, text: 'Maison est désactivée.' }).texte, 'Maison est désactivée.');
  assert.equal(P.lire({ ok: true, data: { etat: 'ok', donnee: { a: 1 } } }).cas, 'ok');
  assert.match(P.TEXTES.limite, /Sans compteur, Odin ne connaît pas l'énergie de toute la maison/);
});

test('la page, une ligne : non lu reste non lu ; un jour sans relevé n\'est pas un zéro ; moins de 7 jours dit', () => {
  const l = P.ligne({ id: 'a', nom: 'Prise A', piece: 'P', mesure: ['puissance', 'energie'], puissance: { nonLu: 'illisible' } }, FZ);
  assert.equal(l.maintenant, 'non lu'); assert.equal(l.aujourdhui, 'pas encore de relevé'); assert.equal(l.semaine, 'pas encore de relevé');
  assert.doesNotMatch(JSON.stringify(l), /\b0\b/);
  assert.equal(P.ligne({ puissance: { nonLu: 'hors_ligne' }, mesure: ['puissance'] }).maintenant, 'hors ligne');
  const l2 = P.ligne({ id: 'b', nom: 'B', mesure: ['puissance', 'energie'], puissance: { w: 12.5, at: MAINT }, jour: { kwh: 0.6 }, semaine: { kwh: 1.6, jours: 2 } }, FZ);
  assert.match(l2.maintenant, /^12[.,]5\u00a0W$/); assert.match(l2.semaine, /sur 2 jours/); assert.match(l2.lu, /^lu à /);
  // Sans fuseau connu : pas d'heure (jamais celle de l'appareil ni de la machine).
  assert.equal('lu' in P.ligne({ mesure: ['puissance'], puissance: { w: 1, at: MAINT } }, ''), false);
});

// ------------------------------------------------------------------ par le vrai chemin, sur un vrai Odin d'essai

const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, membre = '', membreSansMaison = '', cleMaison = '', cleComplet = '', lusPrives = 0;
const MDP = 'un-boutre-blanc-au-large-du-recif-58';
const MAC = '0A0B0C0D0E61', EN = `tasmota_${MAC}_ENERGY_Today`, PU = `tasmota_${MAC}_ENERGY_Power`;
const reglages: Record<string, unknown> = { port: 0 };
const ctxRelais = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date() } as unknown as ModCtx;
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string, mdp: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' });
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: mdp }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' });
  return cookieDe(r, 'odin_session');
}
const connus = async (ids: string[]) => { for (let i = 0; i < 200; i++) { const l = (await homeDevices(valhallaOf()!.ctx('midgard')).catch(() => [])).map((x) => x.id); if (ids.every((id) => l.includes(id))) return; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('appareils inconnus'); };
const PUBLICS = (): Array<[string, Record<string, string>]> => [
  ['membre', { cookie: membre }], ['membre sans le droit sur la maison', { cookie: membreSansMaison }], ['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }],
  ['sa session avec une clé d\'accès', { cookie: v.session, authorization: `Bearer ${v.token}` }], ['sa session avec une clé d\'API', { cookie: v.session, 'x-api-key': v.token }],
  ['tablette « maison »', { cookie: '', 'x-odin-maison': cleMaison }], ['tablette « complet »', { cookie: '', 'x-odin-maison': cleComplet }], ['sans session', { cookie: '' }],
];
const energie = (h: Record<string, string> = {}, input: Record<string, unknown> = {}, chemin = '/api/valhalla/act') => v.json(chemin, { module: 'midgard', action: 'energie_prises', input }, h);
/** L'écran de la maison tel qu'un public le reçoit, sans ce qui change d'une seconde à l'autre (l'heure, la mascotte, la météo, les identifiants tirés au sort de la fenêtre de départ). */
const ecran = async (h: Record<string, string>) => { const r = await v.json('/api/maison/etat', undefined, h); const b = { ...r.body } as D; delete b.at; delete b.mascotte; delete b.weather; return { status: r.status, corps: JSON.stringify(b).replace(/"id":"[0-9a-f]{8}"/g, '"id":"x"') }; };
let avant: Record<string, { status: number; corps: string }> = {};

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'var', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-e', nom: 'Membre E', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'midgard']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-e' })).ok, true);
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-f', nom: 'Membre F', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  assert.equal((await va.act('var', 'donner_acces', { appli: 'odin', qui: '@membre-f' })).ok, true);
  lierProprietaire(persona()!);
  membre = await entrer('membre-e', MDP); assert.ok(membre);
  membreSansMaison = await entrer('membre-f', MDP); assert.ok(membreSansMaison);
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctxRelais);
  const b = A.brokerOf()!;
  b.publish(`tasmota/discovery/${MAC}/config`, JSON.stringify({ mac: MAC, t: 'prise_energie', ft: '%prefix%/%topic%/', tp: ['cmnd', 'stat', 'tele'], rl: [1], dn: 'Prise A', onln: 'Online', ofln: 'Offline' }));
  b.publish(`tasmota/discovery/${MAC}/sensors`, JSON.stringify({ sn: { ENERGY: { Power: 0, Today: 0 } } }));
  await connus([`tasmota_${MAC}_1`, EN, PU]);
  b.publish('tele/prise_energie/SENSOR', JSON.stringify({ ENERGY: { Power: 120, Today: 1.5 } }));
  await new Promise((ok) => setTimeout(ok, 200));
  // Ce que chaque public reçoit AVANT : Midgard sans l'action (exactement comme avant le lot), sans relevé gardé ; puis
  // l'action remise à sa place.
  const acts = va.module('midgard')!.actions, place = acts.indexOf(ACTION_ENERGIE);
  assert.ok(place > 0, 'l\'action est rangée dans Midgard');
  acts.splice(place, 1);
  try { for (const [qui, h] of PUBLICS()) avant[qui] = await ecran(h); } finally { acts.splice(place, 0, ACTION_ENERGIE); }
  // Les relevés des trois dernières heures, une minute sur deux (rangés comme le relais les range).
  const m = va.metrics, t1 = Math.floor(Date.now() / MIN) * MIN - MIN;
  for (let k = 180; k >= 1; k -= 2) m.put({ [serie(EN, 'energie')]: 1.5 - k * 0.005, [serie(PU, 'puissance')]: 100 + (k % 30) }, t1 - k * MIN);
  m.flush();
  const lu = m.points.bind(m); m.points = ((n: string, ...r: unknown[]) => { if (String(n).startsWith('appareils.')) lusPrives++; return (lu as (...x: unknown[]) => ReturnType<Metrics['points']>)(n, ...r); }) as Metrics['points'];
});
after(async () => { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; await tt.end(); Object.assign(console, orig); });

test('vrai chemin : sa session reçoit ce que mesure sa prise (maintenant, aujourd\'hui, la courbe) ; aucun nom de série', async () => {
  await fetch(`${v.url}/`).then((r) => r.arrayBuffer()).catch(() => undefined);
  lusPrives = 0;
  const r = await energie({}, { appareil: `tasmota_${MAC}_1` });
  assert.equal(r.status, 200); assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const e = r.body.data as D; assert.equal(e.etat, 'ok');
  const a = e.donnee.appareils[0];
  assert.equal(a.id, `tasmota_${MAC}_1`); assert.equal(a.puissance.w, 120); assert.ok(Number.isFinite(a.puissance.at));
  assert.equal(e.donnee.courbe.appareil, a.id); assert.ok(e.donnee.courbe.donnee.morceaux.flat().length >= 2);
  assert.ok(lusPrives > 0, 'le magasin est lu pour lui');
  assert.doesNotMatch(JSON.stringify(r.body), /appareils\.[0-9a-f]{16}/, 'aucun nom de série');
});

test('vrai chemin : un membre (avec le droit sur la maison), une clé d\'accès, une tablette « maison » ou « complet », sans session : refusés, rien des relevés, le magasin n\'est pas lu', async () => {
  for (const [qui, h] of PUBLICS()) {
    lusPrives = 0;
    const r = await energie(h, { appareil: `tasmota_${MAC}_1` });
    assert.notEqual(r.body.ok, true, `${qui} : refusé (${r.status})`);
    assert.doesNotMatch(JSON.stringify(r.body), /kwh|morceaux|puissance|"w":/i, `${qui} : rien des relevés`);
    assert.equal(lusPrives, 0, `${qui} : le magasin n'est pas lu`);
  }
});

test('vrai chemin : une automatisation, une conversation marquée, une autre appli, un membre nommé, un réflexe, une clé dans l\'adresse : refusés avant toute lecture', async () => {
  const va = valhallaOf()!;
  const qui: Array<[string, Record<string, unknown>]> = [['automatisation', { auto: true }], ['conversation marquée', { marque: true }], ['une autre appli', { de: 'gladsheim' }], ['un membre (Persona)', { qui: 'member' }], ['un réflexe', { by: 'réflexe' }]];
  for (const [nom, o] of qui) {
    lusPrives = 0;
    const r = await va.act('midgard', 'energie_prises', { appareil: `tasmota_${MAC}_1` }, o as never);
    assert.equal(r.ok, false, `${nom} : refusé`); assert.doesNotMatch(JSON.stringify(r), /kwh|morceaux|"w":/i, `${nom} : rien des relevés`);
    assert.equal(lusPrives, 0, `${nom} : le magasin n'est pas lu`);
  }
  // Sa session, mais une adresse qui porte autre chose (une clé collée dans l'adresse) : refusé aussi.
  lusPrives = 0;
  const r = await energie({}, {}, `/api/valhalla/act?token=${v.token}`);
  assert.notEqual(r.body.ok, true); assert.equal(lusPrives, 0);
});

test('vrai chemin : l\'écran de la maison ne rend rien de plus qu\'avant à un membre, une clé, une tablette « maison » ou « complet », sans session', async () => {
  for (const [qui, h] of PUBLICS()) {
    lusPrives = 0;
    const apres = await ecran(h);
    assert.equal(apres.status, avant[qui].status, `${qui} : même réponse`);
    assert.equal(apres.corps, avant[qui].corps, `${qui} : rien de plus qu'avant le lot`);
    assert.equal(lusPrives, 0, `${qui} : le magasin n'est pas lu`);
  }
});
