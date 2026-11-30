// Les trois widgets dédiés de la maison (maquette validée « Accueil » ; sa réponse du 30/11 : « Oui, trois de plus ») :
// « Thermostat », « Rubans LED », « Ventilateur », dans « Ajouter un widget », famille « maison ». Chacun est la tuile d'un
// appareil du lot 50 (le même dessin, les mêmes réglages fins, la même règle d'accord), réservée à un appareil de sa sorte :
// une clim ; une lumière qui annonce sa couleur ; un ventilateur.
// - La donnée d'un widget dédié est EXACTEMENT celle de la tuile « Appareil » sur le même appareil, pour chaque lecteur.
// - Un appareil d'une autre sorte : « L'appareil choisi n'est pas de cette sorte » ; retiré : « Cet appareil n'existe plus ».
// - Mêmes droits que la tuile : le propriétaire, une tablette « maison » ; jamais un membre (sans rien lire).
// - La liste des choix de « Régler » et la pose depuis le tiroir : seulement les appareils de la sorte (la même règle des
//   deux côtés).
// - Le navigateur : 390 et 1280 px, clair, sombre et verre, doigt et clavier ; 44 px ; rien ne sort.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import { TAILLE_SORTE, type Widget } from '../src/valhalla/modules/gladsheim.ts';
import * as A from '../src/valhalla/modules/appareils.ts';
import { oublierAttentes } from '../src/valhalla/modules/appareils-reglages.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { homeDevices } from '../src/valhalla/modules/midgard.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import { admiseALaMaison, donneeWidget, publicDe, sorteDe, type EtatWidget, type Lecteur, type SourceWidget } from '../src/valhalla/widgets/index.ts';
import { GENRES_DEDIES, appareilDeLaSorte } from '../src/valhalla/widgets/maison-appareils.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const lire = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const PAGE_JS = lire('src/web/pages/widgets-maison-appareils.js'), RENDU = lire('src/web/pages/widgets-rendu.js'), GRILLE = lire('src/web/pages/accueil-grille.js');
const DEDIES = ['maison_thermostat', 'maison_leds', 'maison_ventilateur'] as const;
const MAINT = 1_800_000_000_000, MIN = 60_000;
const LUI: Lecteur = { qui: 'proprietaire', ecran: 'accueil' }, TABLETTE: Lecteur = { qui: 'maison', ecran: 'maison' }, LUI_MAISON: Lecteur = { qui: 'proprietaire', ecran: 'maison' };
const MEMBRE: Lecteur = { qui: 'membre', ecran: 'accueil', peutLire: () => true, ouverts: new Set() };
const W = (kind: string, cible?: string): Widget => ({ id: 'd5050000', kind, w: 1, c: 4, r: 4, ...(cible ? { cible } : {}) }) as unknown as Widget;
type Etat = EtatWidget & { raison?: string; donnee?: Record<string, any>; choix?: Array<Record<string, unknown>> };
const etat = async (w: Widget, l: Lecteur, src: SourceWidget) => JSON.parse(JSON.stringify(await donneeWidget(w, l, src))) as Etat;
const ap = (id: string, sorte: string, o: Record<string, unknown> = {}): Record<string, any> => ({ id, nom: `Appareil ${id}`, commandable: sorte !== 'capteur', ids: id, piece: 'Pièce A', sorte, etat: 'on', unite: '', marche: '', arret: '', vuA: MAINT - 2 * MIN, ...o });
const COULEUR = { reglages: { couleur: { valeur: '#ff9f43', lu: true, commande: true }, intensite: { valeur: 40, lu: true, commande: true, min: 0, max: 100, unite: '%' } } };
const JEU = () => [
  ap('cl', 'clim', { etat: '21', fins: { reglages: { consigne: { valeur: 21.5, lu: true, commande: true, min: 16, max: 30, pas: 0.5, unite: '°C' }, mode: { valeur: 'cool', lu: true, commande: true, liste: ['off', 'cool'] } } } }),
  ap('cl2', 'clim', { etat: '20' }), ap('rl', 'lumière', { fins: COULEUR }),
  ap('bl', 'lumière', { fins: { reglages: { intensite: COULEUR.reglages.intensite } } }), ap('nue', 'lumière'),
  ap('fv', 'ventilateur', { fins: { reglages: { vitesse: { valeur: 66.667, lu: true, commande: true, min: 0, max: 100, pas: 33.333, unite: '%' } } } }),
  ap('pr', 'prise'), ap('t', 'capteur', { etat: '21', unite: '°C' }), ap('ha:cover.garage', 'volet'),
];
function source(appareils: unknown[] | undefined, espions?: string[]): SourceWidget {
  return {
    appli: (id) => (id === 'midgard' ? { id, name: 'Appli maison', family: 'Maison' } : undefined),
    vue: async () => null, action: () => undefined, meteo: async () => undefined,
    lieu: () => ({ choisi: true, nom: 'Lieu A', fuseau: 'UTC', heure12: false }), maintenant: () => MAINT,
    appareilsMaison: async () => { espions?.push('appareils'); return appareils ? { unites: 'metrique', appareils: appareils as never } : undefined; },
  } as SourceWidget;
}
const BONS: Record<(typeof DEDIES)[number], string[]> = { maison_thermostat: ['cl', 'cl2'], maison_leds: ['rl'], maison_ventilateur: ['fv'] };

// ------------------------------------------------------------------ le serveur, avec une fausse source

test('les trois sortes : famille « maison », Midgard lue, public « maison » (comme la tuile), les tailles de la maquette, posables, admises à l\'écran de la maison', () => {
  const tailles = { maison_thermostat: [[3, 3], 4], maison_leds: [[3, 2], 3], maison_ventilateur: [[3, 2], 3] };
  const tuile = sorteDe('maison_appareil')!;
  for (const k of DEDIES) {
    const s = sorteDe(k)!;
    assert.ok(s, k); assert.equal(s.famille, 'maison', k); assert.deepEqual(s.applis, ['midgard'], k); assert.equal(publicDe(s), publicDe(tuile), k); assert.equal(s.posable, true, k);
    assert.deepEqual([[...s.taille.mini], s.taille.r], tailles[k], k); assert.deepEqual(TAILLE_SORTE[k], { mini: tailles[k][0], r: tailles[k][1] }, k);
    assert.deepEqual([...s.styles], ['simple'], k); assert.equal(admiseALaMaison(k), true, k); assert.equal(s.nettoyer, tuile.nettoyer, `${k} : le même nettoyage du choix`);
  }
});

test('la même tuile : sur un appareil de sa sorte, la donnée est exactement celle de « Appareil », pour lui, pour une tablette, sur l\'écran de la maison', async () => {
  const src = source(JEU());
  for (const k of DEDIES) for (const id of BONS[k]) for (const l of [LUI, TABLETTE, LUI_MAISON]) {
    const a = await etat(W(k, `appareil:${id}`), l, src), b = await etat(W('maison_appareil', `appareil:${id}`), l, src);
    assert.equal(a.etat, 'ok', `${k} ${id}`);
    assert.deepEqual(a.donnee, b.donnee, `${k} ${id} ${l.qui}/${l.ecran}`);
  }
  // Les réglages fins y sont, tels que lus (l'anneau du thermostat, la couleur du ruban, la vitesse du ventilateur).
  assert.equal((await etat(W('maison_thermostat', 'appareil:cl'), LUI, src)).donnee!.fins.reglages.consigne.valeur, 21.5);
  assert.equal((await etat(W('maison_leds', 'appareil:rl'), LUI, src)).donnee!.fins.reglages.couleur.valeur, '#ff9f43');
  assert.equal((await etat(W('maison_ventilateur', 'appareil:fv'), TABLETTE, src)).donnee!.fins.reglages.vitesse.commande, true);
});

test('un appareil d\'une autre sorte, retiré, ou pas encore choisi : dit tel quel ; Midgard muette : « source absente » ; aucun degré inventé', async () => {
  const src = source(JEU());
  for (const k of DEDIES) {
    for (const ap of JEU()) if (!BONS[k].includes(ap.id)) assert.deepEqual(await etat(W(k, `appareil:${ap.id}`), LUI, src), { etat: 'vide', raison: 'appareil_autre_sorte', choix: (await etat(W(k), LUI, src)).choix }, `${k} : ${ap.id}`);
    assert.equal((await etat(W(k, 'appareil:parti'), LUI, src)).raison, 'appareil_absent', k);
    assert.equal((await etat(W(k), LUI, src)).raison, 'appareil_non_choisi', k);
    assert.equal((await etat(W(k), LUI, source([ap('pr', 'prise')]))).raison, 'aucun_appareil', `${k} : aucun de sa sorte dans la maison`);
    assert.deepEqual(await etat(W(k, `appareil:${BONS[k][0]}`), LUI, source(undefined)), { etat: 'source_absente', raison: 'appli_muette' }, k);
  }
  // Une lumière qui n'annonce pas sa couleur (une intensité seule, ou rien) n'est pas un ruban LED.
  for (const id of ['bl', 'nue']) assert.equal((await etat(W('maison_leds', `appareil:${id}`), LUI, src)).raison, 'appareil_autre_sorte', id);
  // Une clim sans consigne lue : aucun degré (comme la tuile).
  const sans = (await etat(W('maison_thermostat', 'appareil:cl2'), LUI, source([ap('cl2', 'clim', { etat: 'cool' })]))).donnee!;
  assert.equal(sans.consigne, undefined); assert.equal(sans.fins, undefined);
});

test('les droits : un membre est refusé sans rien lire ; la liste des choix au propriétaire seul, sur l\'accueil seul, et seulement de la bonne sorte', async () => {
  for (const k of DEDIES) {
    const espions: string[] = [];
    assert.deepEqual(await etat(W(k, `appareil:${BONS[k][0]}`), MEMBRE, source(JEU(), espions)), { etat: 'refuse', raison: 'proprietaire_seul' }, k);
    assert.deepEqual(espions, [], `${k} : rien n'est lu pour un membre`);
    const lui = await etat(W(k), LUI, source(JEU()));
    assert.deepEqual(lui.choix!.map((c) => c.cible), BONS[k].map((id) => `appareil:${id}`), `${k} : les choix de « Régler »`);
    for (const l of [TABLETTE, LUI_MAISON]) assert.equal((await etat(W(k), l, source(JEU()))).choix, undefined, `${k} ${l.qui}/${l.ecran} : pas de liste`);
  }
});

test('appareilDeLaSorte (le contrôle de l\'enregistrement) : la même règle que la lecture ; les réglages lus seulement pour une lumière posée en ruban', () => {
  for (const k of DEDIES) for (const a of JEU()) assert.equal(appareilDeLaSorte(k, a.sorte, () => a.fins), BONS[k].includes(a.id), `${k} ${a.id}`);
  for (const k of ['maison_appareil', 'maison_lumiere', 'maison_capteur', 'heure', undefined, 7]) assert.equal(appareilDeLaSorte(k, 'prise'), true, String(k));
  let lus = 0; const f = () => { lus++; return COULEUR as never; };
  appareilDeLaSorte('maison_thermostat', 'clim', f); appareilDeLaSorte('maison_leds', 'prise', f); appareilDeLaSorte('maison_ventilateur', 'ventilateur', f);
  assert.equal(lus, 0, 'rien de lu hors d\'une lumière posée en ruban'); assert.equal(appareilDeLaSorte('maison_leds', 'lumière', f), true); assert.equal(lus, 1);
  assert.equal(appareilDeLaSorte('maison_leds', 'lumière'), false, 'sans réglages lus : pas un ruban');
  assert.deepEqual(Object.keys(GENRES_DEDIES).sort(), [...DEDIES].sort());
});

// ------------------------------------------------------------------ la page, sans navigateur

test('la page : les trois se déclarent (famille « maison », Midgard), la grille suit le serveur, le tiroir les propose ; la pose et « Régler » gardent la même sorte que le serveur', async () => {
  const win: Record<string, any> = { document: { documentElement: { lang: 'fr' } } };
  for (const s of [PAGE_JS, RENDU, GRILLE]) vm.runInNewContext(s, { window: win, document: win.document, Intl });
  const R = win.OdinWidgetsRendu, G = win.OdinGrille, M = win.OdinWidgetsMaisonAppareils;
  const titres: Record<string, string> = { maison_thermostat: 'Thermostat', maison_leds: 'Rubans LED', maison_ventilateur: 'Ventilateur' };
  for (const k of DEDIES) {
    const x = R.rendu(k);
    assert.ok(x, k); assert.deepEqual([x.famille, x.appli, x.titre], ['maison', 'midgard', titres[k]], k);
    assert.deepEqual([[...G.MINI[k]], G.HAUTEUR[k]], [[...sorteDe(k)!.taille.mini], sorteDe(k)!.taille.r], `${k} : la grille suit le serveur`);
    assert.ok(M.genrePose(k), `${k} : un appareil se choisit à la pose`);
  }
  const posees = JSON.parse(JSON.stringify(R.posables({ proprio: true, aDroit: () => true }).filter((x: any) => (DEDIES as readonly string[]).includes(x.sorte)).map((x: any) => x.sorte)));
  assert.deepEqual(posees, [...DEDIES]); for (const x of R.posables({ proprio: true, aDroit: () => true }).filter((y: any) => (DEDIES as readonly string[]).includes(y.sorte))) assert.equal(R.groupeTiroir(x, 'Maison'), 'Maison');
  assert.equal(R.posables({ proprio: true, aDroit: () => false }).some((x: any) => (DEDIES as readonly string[]).includes(x.sorte)), false, 'sans le droit sur Midgard : aucun');
  // La pose : les appareils des pièces de l'écran de la maison (etat.rooms, avec leurs réglages fins) ; la même règle que
  // le serveur, comparée sur les mêmes appareils.
  const jeu = JEU(), rooms = [{ name: 'Pièce A', devices: jeu.map((a) => ({ id: a.id, name: a.nom, kind: a.sorte, ...(a.fins ? { fins: a.fins } : {}) })) }];
  for (const k of DEDIES) {
    const page = JSON.parse(JSON.stringify(M.choixDePose(k, rooms))).map((c: any) => c.cible), serveur = ((await etat(W(k), LUI, source(jeu))).choix ?? []).map((c) => c.cible);
    assert.deepEqual(page, serveur, `${k} : la page et le serveur gardent les mêmes appareils`);
  }
  // « Régler » : son champ, ses mots (aucun identifiant brut).
  const c = M.champChoix({ id: 'w', kind: 'maison_thermostat' }, { etat: 'vide', raison: 'appareil_non_choisi', choix: M.choixDePose('maison_thermostat', rooms) });
  assert.equal(c.libelle, 'La clim montrée'); assert.deepEqual(JSON.parse(JSON.stringify(c.options.map((o: any) => o.texte))), ['Choisir…', 'Appareil cl · Pièce A', 'Appareil cl2 · Pièce A']);
  assert.equal(M.TEXTES.choisirQuoi.ventilateur, 'Choisir un ventilateur'); assert.equal(M.TEXTES.aucun.leds, 'Aucune lumière de couleur dans la maison.');
});

// ------------------------------------------------------------------ un vrai Odin d'essai, des appareils simulés sur le relais

const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, cleMaison = '';
const PAGE = 'b5050001';
const ID = { th: 'd5050001', led: 'd5050002', fan: 'd5050003', faux: 'd5050004' } as const;
const FENETRE = () => ({ pages: [{ id: PAGE, name: 'Maison', widgets: [
  { id: ID.th, kind: 'maison_thermostat', w: 1, c: 3, r: 4, cible: 'appareil:essai_cl' },
  { id: ID.led, kind: 'maison_leds', w: 1, c: 4, r: 3, cible: 'appareil:essai_rl' },
  { id: ID.fan, kind: 'maison_ventilateur', w: 1, c: 4, r: 3, cible: 'appareil:essai_fv' },
  // Un ruban posé sur une lumière qui ne sait pas la couleur (une requête forgée) : retiré à l'enregistrement.
  { id: ID.faux, kind: 'maison_leds', w: 1, c: 3, r: 2, cible: 'appareil:essai_sr' },
] }] });
const horloge = { t: Date.now() }, reglages: Record<string, unknown> = { port: 0 };
const ctxRelais = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date(horloge.t) } as unknown as ModCtx;
const pub = (sujet: string, x: string | Record<string, unknown>) => A.brokerOf()!.publish(sujet, typeof x === 'string' ? x : JSON.stringify(x));
const annonce = (type: string, obj: string, c: Record<string, unknown>) => pub(`decouverte/${type}/essai/${obj}/config`, { unique_id: `essai_${obj}`, name: `Appareil ${obj}`, device: { suggested_area: 'Salon' }, ...c });
const connus = async (ids: string[]) => { for (let i = 0; i < 200; i++) { const l = (await homeDevices(valhallaOf()!.ctx('midgard')).catch(() => [])).map((x) => x.id); if (ids.every((id) => l.includes(id))) return; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error(`appareils inconnus : ${ids.join(', ')}`); };
const lus = () => { pub('essai/rl', { state: 'ON', brightness: 128, color_mode: 'rgb', color: { r: 255, g: 159, b: 67 }, color_temp: 370, effect: 'respire' }); pub('essai/cl/s', { target: 21.5, mode: 'cool', current: 26.5 }); pub('essai/fv/p', '2'); };

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'var', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctxRelais);
  annonce('light', 'rl', { schema: 'json', state_topic: 'essai/rl', command_topic: 'essai/rl/set', brightness: true, supported_color_modes: ['rgb', 'color_temp'], min_mireds: 153, max_mireds: 500, effect: true, effect_list: ['fixe', 'respire', 'arc'] });
  annonce('light', 'sr', { state_topic: 'essai/sr/e', command_topic: 'essai/sr/cmd', brightness_command_topic: 'essai/sr/bc' });
  annonce('fan', 'fv', { state_topic: 'essai/fv/e', command_topic: 'essai/fv/cmd', percentage_state_topic: 'essai/fv/p', percentage_command_topic: 'essai/fv/pc', speed_range_min: 1, speed_range_max: 3, preset_mode_state_topic: 'essai/fv/me', preset_mode_command_topic: 'essai/fv/m', preset_modes: ['auto', 'nuit', 'brise'] });
  annonce('climate', 'cl', { temperature_command_topic: 'essai/cl/t', temperature_state_topic: 'essai/cl/s', temperature_state_template: '{{ value_json.target }}', current_temperature_topic: 'essai/cl/s', current_temperature_template: '{{ value_json.current }}', mode_state_topic: 'essai/cl/s', mode_state_template: '{{ value_json.mode }}', mode_command_topic: 'essai/cl/m', modes: ['off', 'heat', 'cool'], min_temp: 16, max_temp: 30, temp_step: 0.5 });
  await connus(['essai_rl', 'essai_sr', 'essai_fv', 'essai_cl']);
  lus(); pub('essai/sr/e', 'ON'); pub('essai/fv/e', 'ON'); pub('essai/fv/me', 'nuit');
  for (let i = 0; i < 100; i++) { const d = await homeDevices(valhallaOf()!.ctx('midgard')); if (d.find((x) => x.id === 'essai_cl')?.state === 'cool') break; await new Promise((ok) => setTimeout(ok, 50)); }
  const r = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify(FENETRE()) }); assert.equal(r.ok, true, r.text);
});
after(async () => { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; await tt.end(); Object.assign(console, orig); });

type Rendue = { id: string; etat: string; raison?: string; donnee?: Record<string, any>; choix?: Array<{ cible: string }> };
const donnees = async (h: Record<string, string> = {}) => { const r = await v.json(`/api/widgets/donnees?page=${PAGE}`, undefined, h); return (id: string) => ((r.body.widgets as Rendue[] | undefined) ?? []).find((x) => x.id === id); };

test('vrai Odin : chaque widget dédié reçoit les valeurs lues sur son appareil ; « Régler » n\'offre que la bonne sorte ; une tablette les reçoit sans liste', async () => {
  oublierAttentes(); lus();
  const de = await donnees();
  assert.equal(de(ID.th)!.donnee!.fins.reglages.consigne.valeur, 21.5); assert.equal(de(ID.th)!.donnee!.fins.reglages.mesure.valeur, 26.5);
  assert.equal(de(ID.led)!.donnee!.fins.reglages.couleur.valeur, '#ff9f43');
  assert.ok(Math.abs(de(ID.fan)!.donnee!.fins.reglages.vitesse.valeur - 66.67) < 1);
  // Le serveur a retiré à l'enregistrement le choix d'une lumière sans couleur pour un ruban (ciblesDeLaMaison) : à choisir.
  assert.equal(de(ID.faux)!.raison, 'appareil_non_choisi');
  assert.deepEqual(de(ID.th)!.choix!.map((c) => c.cible), ['appareil:essai_cl']);
  assert.deepEqual(de(ID.led)!.choix!.map((c) => c.cible), ['appareil:essai_rl'], 'la lumière sans couleur n\'est pas proposée');
  assert.deepEqual(de(ID.fan)!.choix!.map((c) => c.cible), ['appareil:essai_fv']);
  const tab = await donnees({ cookie: '', 'x-odin-maison': cleMaison });
  // (la page de cet essai est une page de l'accueil : la tablette n'en reçoit pas la liste des choix, quoi qu'elle reçoive)
  for (const id of [ID.th, ID.led, ID.fan]) assert.equal(tab(id)?.choix, undefined, id);
});

// ------------------------------------------------------------------ dans un vrai navigateur (s'il y en a un)

declare const document: any;
interface Page {
  goto(u: string): Promise<unknown>; waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  evaluate<X>(f: string | ((a?: any) => X), a?: unknown): Promise<X>; route(u: string | RegExp, h: (r: any) => Promise<void> | void): Promise<void>;
  on(e: string, f: (x: any) => void): void; screenshot(o: Record<string, unknown>): Promise<unknown>; click(s: string): Promise<void>; tap(s: string): Promise<void>; focus(s: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> }; waitForTimeout(ms: number): Promise<void>;
}
interface Contexte { newPage(): Promise<Page>; addCookies(c: unknown[]): Promise<void>; addInitScript(f: string): Promise<void>; close(): Promise<void> }
interface Navigateur { newContext(o: Record<string, unknown>): Promise<Contexte>; close(): Promise<void> }
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } }; } catch { return undefined; } })();
const sansNav = pw ? false : 'Playwright n\'est pas installé sur cette machine';
let nav: Navigateur | undefined;
before(async () => { if (pw) nav = await pw.chromium.launch(); });
after(async () => { await nav?.close(); });
const CAPTURES = process.env.ODIN_CAPTURES;

async function ouvrir(largeur: number, theme: 'clair' | 'sombre' | 'verre') {
  const doigt = largeur < 500;
  const ctx = await nav!.newContext({ viewport: { width: largeur, height: doigt ? 800 : 900 }, hasTouch: doigt, isMobile: doigt, colorScheme: theme === 'sombre' ? 'dark' : 'light' });
  const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]);
  await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); localStorage.setItem('odin.fenetre.page', '1'); ${theme === 'sombre' ? 'localStorage.setItem(\'odin.theme\', \'sombre\');' : ''} } catch { /* rien */ }`);
  const p = await ctx.newPage(), erreurs: string[] = [], envois: any[] = [];
  p.on('pageerror', (e) => erreurs.push(String(e)));
  await p.route(/\/api\/maison\/appareil/, async (r: any) => { envois.push(r.request().postDataJSON()); await r.continue(); });
  await p.goto(v.url + '/');
  await p.waitForSelector('#app:not([hidden])', { timeout: 30000 });
  for (const id of [ID.th, ID.led, ID.fan]) await p.waitForSelector(`#feGrid .fe-w[data-id="${id}"] .wma[data-presentation] .wma-fins`, { timeout: 45000 });
  await p.waitForSelector(`#feGrid .fe-w[data-id="${ID.faux}"] .wma-vide`, { timeout: 45000 });
  return { ctx, page: p, erreurs, envois };
}
const carte = (id: string) => `#feGrid .fe-w[data-id="${id}"]`;
const attendre = async (p: Page, l: unknown[], n: number) => { for (let i = 0; i < 60 && l.length < n; i++) await p.waitForTimeout(100); };
const vu = (p: Page) => p.evaluate((ids: Record<string, string>) => {
  const txt = (n: any) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim(), out: Record<string, any> = { deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  for (const [o, id] of Object.entries(ids)) {
    const c = document.querySelector(`#feGrid > .fe-w[data-id="${id}"]`), w = c?.querySelector('.wma'); if (!w) { out[o] = null; continue; }
    const vis = (n: any) => n.getClientRects().length > 0, b = c.getBoundingClientRect();
    out[o] = {
      presentation: w.dataset.presentation ?? null, texte: txt(w), codes: [...new Set([...w.querySelectorAll('[data-code]')].map((n: any) => n.dataset.code))],
      anneau: (() => { const a = w.querySelector('[role=slider][data-code=consigne]'); if (!a) return null; const m = [...a.parentElement.children].map((n: any) => { const r = n.getBoundingClientRect(); return r.top + r.height / 2; });
        return { now: a.getAttribute('aria-valuenow'), l: Math.round(a.getBoundingClientRect().width), unRang: Math.max(...m) - Math.min(...m) < 2 }; })(),
      presses: [...w.querySelectorAll('[aria-pressed=true]')].map((n: any) => n.getAttribute('aria-label') || txt(n)),
      petits: [...w.querySelectorAll('button,input,select,[role=slider]')].filter(vis).filter((n: any) => { const r = n.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((n: any) => `${n.dataset.code} ${Math.round(n.getBoundingClientRect().width)}×${Math.round(n.getBoundingClientRect().height)}`),
      dehors: [...c.querySelectorAll('.wma *')].filter(vis).filter((n: any) => { const r = n.getBoundingClientRect(); return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1); }).map((n: any) => `${n.tagName}.${n.className}`),
    };
  }
  return out;
}, ID);

for (const [largeur, theme] of [[1280, 'clair'], [390, 'sombre'], [1280, 'verre']] as const) {
  test(`navigateur, ${largeur} px, ${theme} : le thermostat, le ruban et le ventilateur, posés sur les valeurs lues ; 44 px ; rien ne sort`, { skip: sansNav }, async () => {
    oublierAttentes(); lus();
    const r = await valhallaOf()!.act('apparence', 'theme', { theme: theme === 'clair' ? 'valhalla' : theme === 'sombre' ? 'minuit' : 'vitre' }); assert.equal(r.ok, true, r.text);
    const { ctx, page: p, erreurs } = await ouvrir(largeur, theme);
    try {
      const a = await vu(p);
      assert.equal(a.deborde, false, 'rien ne déborde de la page');
      assert.deepEqual([a.th.presentation, a.led.presentation, a.fan.presentation], ['thermostat', 'leds', 'ventilateur']);
      assert.equal(a.th.anneau.now, '21.5'); assert.match(a.th.texte, /Froid · 26,5\s°C mesurés/); assert.deepEqual(a.th.presses, ['Froid']);
      assert.ok(a.th.anneau.l >= 120, `l'anneau en grand (${a.th.anneau.l} px)`); assert.equal(a.th.anneau.unRang, true, '−, l\'anneau et + sur une seule ligne');
      assert.deepEqual(a.led.codes.filter((c: string) => ['intensite', 'couleur', 'blanc', 'effet'].includes(c)), ['intensite', 'couleur', 'blanc', 'effet']); assert.deepEqual(a.led.presses, ['Couleur orange', 'respire']);
      assert.deepEqual(a.fan.presses, ['Vitesse 2', 'nuit'], 'le cran lu, le mode lu (trois modes : des boutons)');
      // (la lumière sans couleur choisie par une requête forgée : retirée à l'enregistrement, le ruban est à choisir)
      assert.match(a.faux.texte, /Aucune lumière de couleur choisie/);
      for (const o of ['th', 'led', 'fan', 'faux']) { assert.deepEqual(a[o].petits, [], `${o} : 44 px`); assert.deepEqual(a[o].dehors, [], `${o} : dans sa carte`); }
      if (CAPTURES) {
        await p.screenshot({ path: `${CAPTURES}/dedies-${largeur}-${theme}.png`, fullPage: true });
        for (const [o, id] of Object.entries(ID)) { await p.evaluate((x: string) => document.querySelector(x).scrollIntoView({ block: 'start' }), carte(id)); await p.screenshot({ path: `${CAPTURES}/dedies-${largeur}-${theme}-${o}.png` }); }
      }
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); await valhallaOf()!.act('apparence', 'theme', { theme: 'valhalla' }); }
  });
}

test('navigateur : au clavier, l\'anneau du thermostat envoie un seul ordre ; au doigt, un cran du ventilateur et une couleur du ruban ; la présentation suit le redessin', { skip: sansNav }, async () => {
  oublierAttentes(); lus();
  let o = await ouvrir(1280, 'clair');
  try {
    o.envois.length = 0; await o.page.focus(`${carte(ID.th)} [role=slider][data-code=consigne]`);
    await o.page.keyboard.press('ArrowUp'); await o.page.keyboard.press('ArrowUp'); await attendre(o.page, o.envois, 1); await o.page.waitForTimeout(400);
    assert.deepEqual(o.envois, [{ appareil: 'essai_cl', valeur: '22.5' }]);
    // Après l'ordre, la carte est redessinée : elle reste un thermostat.
    await o.page.waitForTimeout(600);
    assert.equal(await o.page.evaluate((s: string) => document.querySelector(s)?.dataset.presentation, `${carte(ID.th)} .wma`), 'thermostat');
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
  o = await ouvrir(390, 'sombre');
  try {
    for (const [sel, attendu] of [[`${carte(ID.fan)} button[data-code=vitesse][aria-label="Vitesse 3"]`, ['essai_fv', '100 %']], [`${carte(ID.led)} button[data-code=couleur][aria-label="Couleur bleu"]`, ['essai_rl', '#4fc3ff']]] as const) {
      o.envois.length = 0; await o.page.evaluate((s: string) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await o.page.tap(sel); await attendre(o.page, o.envois, 1); await o.page.waitForTimeout(200);
      assert.deepEqual(o.envois.map((x) => [x.appareil, x.valeur]), [attendu], sel);
    }
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
});
