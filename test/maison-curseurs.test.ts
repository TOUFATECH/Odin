// La maison, les commandes fines (maquette validée, lot 50 : thermostat, rubans LED, ventilateur, intensité, curseurs), sur
// les widgets d'un appareil et dans l'écran de la maison (sa grille et la fenêtre d'une pièce). Elles s'appuient sur le
// moteur du lot 49 (src/valhalla/modules/appareils-reglages.ts) : un appareil n'a une commande que s'il l'annonce.
// - Rien d'inventé : un curseur n'est posé que sur une valeur lue ; « sans retour » et « en attente » sont écrits.
// - Une valeur part quand on lâche le curseur (pas à chaque pixel) ; au clavier, par pas, une fois les touches lâchées.
// - Un ordre refusé par le moteur l'est à l'écran, avec sa raison.
// - Ouvrir la maison (la position d'une porte de garage) demande l'accord, par le widget comme par l'écran de la maison ;
//   à une tablette « maison », la commande n'est pas servie.
// - Une même lampe montre le même état, où qu'on la regarde.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import * as A from '../src/valhalla/modules/appareils.ts';
import { oublierAttentes } from '../src/valhalla/modules/appareils-reglages.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { homeDevices } from '../src/valhalla/modules/midgard.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import type { Widget } from '../src/valhalla/modules/gladsheim.ts';
import { donneeWidget, type EtatWidget, type Lecteur, type SourceWidget } from '../src/valhalla/widgets/index.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const MAINT = 1_800_000_000_000, MIN = 60_000;
const LUI: Lecteur = { qui: 'proprietaire', ecran: 'accueil' }, TABLETTE: Lecteur = { qui: 'maison', ecran: 'maison' };
const W = (cible: string): Widget => ({ id: 'd5000000', kind: 'maison_appareil', w: 1, c: 4, r: 4, cible }) as unknown as Widget;
type Etat = EtatWidget & { donnee?: Record<string, any> };
const fins = (reglages: Record<string, unknown>, o: Record<string, unknown> = {}) => ({ reglages, ...o });
const ap = (id: string, sorte: string, o: Record<string, unknown> = {}): Record<string, any> => ({ id, nom: `Appareil ${id}`, commandable: true, ids: id, piece: 'Pièce A', sorte, etat: 'on', unite: '', marche: '', arret: '', vuA: MAINT - 2 * MIN, ...o });
const source = (appareils: unknown[]): SourceWidget => ({
  appli: (id) => (id === 'midgard' ? { id, name: 'Appli maison', family: 'Maison' } : undefined),
  vue: async () => null, action: () => undefined, meteo: async () => undefined,
  lieu: () => ({ choisi: true, nom: 'Lieu A', fuseau: 'UTC', heure12: false }), maintenant: () => MAINT,
  appareilsMaison: async () => ({ unites: 'metrique', appareils: appareils as never }),
}) as SourceWidget;

// ------------------------------------------------------------------ le serveur, avec une fausse source

test('le widget d\'un appareil sert ses réglages fins tels que lus, et rien sans eux ; hors ligne ou muet : aucun', async () => {
  const lampe = ap('l', 'lumière', { fins: fins({ intensite: { valeur: 40, vuA: MAINT - MIN, lu: true, commande: true, min: 0, max: 100, unite: '%' }, couleur: { lu: true, commande: true }, effet: { lu: false, commande: true, liste: ['a', 'b'] } }, { attente: { intensite: { voulu: 70, depuis: MAINT } }, classe: 'x' }) });
  const src = source([lampe, ap('nue', 'lumière'), ap('hors', 'lumière', { enLigne: false, fins: lampe.fins }), ap('muet', 'lumière', { vuA: MAINT - 30 * 3_600_000, fins: lampe.fins })]);
  const d = ((await donneeWidget(W('appareil:l'), LUI, src)) as Etat).donnee!;
  assert.deepEqual(d.fins, { reglages: { intensite: { valeur: 40, vuA: MAINT - MIN, lu: true, commande: true, min: 0, max: 100, unite: '%' }, couleur: { lu: true, commande: true }, effet: { lu: false, commande: true, liste: ['a', 'b'] } }, attente: { intensite: { voulu: 70 } } });
  assert.equal('couleur' in d.fins.reglages && 'valeur' in d.fins.reglages.couleur, false, 'une couleur jamais lue n\'a pas de valeur');
  for (const id of ['nue', 'hors', 'muet']) assert.equal(((await donneeWidget(W(`appareil:${id}`), LUI, src)) as Etat).donnee!.fins, undefined, id);
});

test('la position d\'une porte de garage : l\'accord pour lui ; à une tablette, elle ne se commande pas ; un volet de fenêtre reste libre', async () => {
  const pos = { position: { valeur: 0, lu: true, commande: true, min: 0, max: 100, unite: '%' } };
  const src = source([ap('ha:cover.garage', 'volet', { fins: fins(pos) }), ap('ha:cover.salon', 'volet', { fins: fins(pos) })]);
  const lui = ((await donneeWidget(W('appareil:ha:cover.garage'), LUI, src)) as Etat).donnee!;
  assert.deepEqual(lui.fins.accord, ['position']); assert.equal(lui.fins.reglages.position.commande, true);
  const tab = ((await donneeWidget(W('appareil:ha:cover.garage'), TABLETTE, src)) as Etat).donnee!;
  assert.equal(tab.fins.accord, undefined); assert.equal(tab.fins.reglages.position.commande, false, 'la tablette ne l\'ouvre pas'); assert.equal(tab.fins.reglages.position.valeur, 0, 'la valeur lue reste dite');
  const salon = ((await donneeWidget(W('appareil:ha:cover.salon'), TABLETTE, src)) as Etat).donnee!;
  assert.equal(salon.fins.accord, undefined); assert.equal(salon.fins.reglages.position.commande, true);
});

// ------------------------------------------------------------------ un vrai Odin d'essai, des appareils simulés sur le relais

const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, cleMaison = '';
const PAGE = 'b5000001';
const recus: Array<[string, string]> = [];
const OBJ = ['rl', 'sr', 'fv', 'cl', 'garage', 'vs'] as const;
const ID: Record<(typeof OBJ)[number], string> = { rl: 'd5000001', sr: 'd5000002', fv: 'd5000003', cl: 'd5000004', garage: 'd5000005', vs: 'd5000006' };
const FENETRE = () => ({ pages: [{ id: PAGE, name: 'Maison', widgets: OBJ.map((o) => ({ id: ID[o], kind: 'maison_appareil', w: 1, c: 4, r: 4, cible: `appareil:essai_${o}` })) }] });
const horloge = { t: Date.now() }, reglages: Record<string, unknown> = { port: 0 };
const ctxRelais = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date(horloge.t) } as unknown as ModCtx;
const pub = (sujet: string, x: string | Record<string, unknown>) => A.brokerOf()!.publish(sujet, typeof x === 'string' ? x : JSON.stringify(x));
const annonce = (type: string, obj: string, c: Record<string, unknown>) => pub(`decouverte/${type}/essai/${obj}/config`, { unique_id: `essai_${obj}`, name: `Appareil ${obj}`, device: { suggested_area: 'Salon' }, ...c });
const connus = async (ids: string[]) => { for (let i = 0; i < 200; i++) { const l = (await homeDevices(valhallaOf()!.ctx('midgard')).catch(() => [])).map((x) => x.id); if (ids.every((id) => l.includes(id))) return; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error(`appareils inconnus : ${ids.join(', ')}`); };
const ETAT_RL = { state: 'ON', brightness: 128, color_mode: 'rgb', color: { r: 255, g: 159, b: 67 }, color_temp: 370, effect: 'respire' };
const lumiereLue = () => pub('essai/rl', ETAT_RL);

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'var', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctxRelais);
  A.brokerOf()!.on('essai/#', (m: { topic: string; payload: Buffer }) => { const [, o, ...r] = m.topic.split('/'); if (r.length && !/^(e|p|s|me)$/.test(r.join('/')) && m.topic !== 'essai/rl') recus.push([`${o}/${r.join('/')}`, m.payload.toString()]); });
  annonce('light', 'rl', { schema: 'json', state_topic: 'essai/rl', command_topic: 'essai/rl/set', brightness: true, supported_color_modes: ['rgb', 'color_temp'], min_mireds: 153, max_mireds: 500, effect: true, effect_list: ['fixe', 'respire', 'arc'] });
  annonce('light', 'sr', { state_topic: 'essai/sr/e', command_topic: 'essai/sr/cmd', brightness_command_topic: 'essai/sr/bc' });
  annonce('fan', 'fv', { state_topic: 'essai/fv/e', command_topic: 'essai/fv/cmd', percentage_state_topic: 'essai/fv/p', percentage_command_topic: 'essai/fv/pc', speed_range_min: 1, speed_range_max: 3, preset_mode_state_topic: 'essai/fv/me', preset_mode_command_topic: 'essai/fv/m', preset_modes: ['auto', 'nuit', 'brise', 'turbo', 'eco'] });
  annonce('climate', 'cl', { temperature_command_topic: 'essai/cl/t', temperature_state_topic: 'essai/cl/s', temperature_state_template: '{{ value_json.target }}', current_temperature_topic: 'essai/cl/s', current_temperature_template: '{{ value_json.current }}', mode_state_topic: 'essai/cl/s', mode_state_template: '{{ value_json.mode }}', mode_command_topic: 'essai/cl/m', modes: ['off', 'heat', 'cool'], min_temp: 16, max_temp: 30, temp_step: 0.5 });
  annonce('cover', 'garage', { name: 'Porte du garage', command_topic: 'essai/garage/cmd', state_topic: 'essai/garage/e', position_topic: 'essai/garage/p', set_position_topic: 'essai/garage/sp' });
  annonce('cover', 'vs', { command_topic: 'essai/vs/cmd', state_topic: 'essai/vs/e', position_topic: 'essai/vs/p', set_position_topic: 'essai/vs/sp' });
  await connus(OBJ.map((o) => `essai_${o}`));
  lumiereLue(); pub('essai/sr/e', 'ON'); pub('essai/fv/e', 'ON'); pub('essai/fv/p', '2'); pub('essai/fv/me', 'nuit');
  pub('essai/cl/s', { target: 21.5, mode: 'cool', current: 26.5 }); pub('essai/garage/e', 'closed'); pub('essai/garage/p', '0'); pub('essai/vs/e', 'open'); pub('essai/vs/p', '60');
  for (let i = 0; i < 100; i++) { const d = await homeDevices(valhallaOf()!.ctx('midgard')); if (d.find((x) => x.id === 'essai_cl')?.state === 'cool') break; await new Promise((ok) => setTimeout(ok, 50)); }
  const r = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify(FENETRE()) }); assert.equal(r.ok, true, r.text);
});
after(async () => { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; await tt.end(); Object.assign(console, orig); });

type Rendue = { id: string; etat: string; donnee?: Record<string, any> };
const donnees = async (h: Record<string, string> = {}) => { const r = await v.json(`/api/widgets/donnees?page=${PAGE}`, undefined, h); return (id: string) => ((r.body.widgets as Rendue[] | undefined) ?? []).find((x) => x.id === id); };

test('vrai Odin : les widgets reçoivent les valeurs lues sur les appareils (et seulement elles) ; l\'écran de la maison aussi', async () => {
  oublierAttentes();
  const de = await donnees();
  const rl = de(ID.rl)!.donnee!.fins.reglages;
  assert.equal(rl.intensite.valeur, 50); assert.equal(rl.couleur.valeur, '#ff9f43'); assert.ok(Math.abs(rl.blanc.valeur - 2703) <= 1, String(rl.blanc.valeur)); assert.equal(rl.effet.valeur, 'respire');
  assert.deepEqual(rl.effet.liste, ['fixe', 'respire', 'arc']);
  const sr = de(ID.sr)!.donnee!.fins.reglages.intensite;
  assert.deepEqual(sr, { lu: false, commande: true, min: 0, max: 100, unite: '%' }, 'sans retour : aucune valeur');
  const cl = de(ID.cl)!.donnee!.fins.reglages;
  assert.equal(cl.consigne.valeur, 21.5); assert.equal(cl.consigne.min, 16); assert.equal(cl.consigne.pas, 0.5); assert.equal(cl.mode.valeur, 'cool'); assert.equal(cl.mesure.valeur, 26.5);
  assert.deepEqual(de(ID.garage)!.donnee!.fins.accord, ['position']); assert.equal(de(ID.vs)!.donnee!.fins.accord, undefined);
  assert.ok(Math.abs(de(ID.fv)!.donnee!.fins.reglages.vitesse.valeur - 66.67) < 1);
  // L'écran de la maison : `fins` sur ces appareils ; ni sujet, ni gabarit, ni rien du relais.
  const e = await v.json('/api/maison/etat'), devs = (e.body.rooms as any[]).flatMap((r) => r.devices);
  assert.equal(devs.find((x) => x.id === 'essai_rl').fins.reglages.intensite.valeur, 50);
  assert.doesNotMatch(JSON.stringify(devs), /essai\/|value_json|\{\{/, 'rien du relais');
  // La tablette « maison » : la position du garage ne se commande pas.
  const tab = await donnees({ cookie: '', 'x-odin-maison': cleMaison });
  assert.equal(tab(ID.garage)?.donnee?.fins?.reglages?.position?.commande ?? false, false);
});

// ------------------------------------------------------------------ dans un vrai navigateur (s'il y en a un)

declare const document: any, window: any, Event: any;
interface Requete { postDataJSON(): any }
interface Route { fetch(): Promise<{ json(): Promise<any> }>; fulfill(o: Record<string, unknown>): Promise<void>; continue(): Promise<void>; request(): Requete }
interface Page {
  goto(u: string): Promise<unknown>; waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>;
  evaluate<X>(f: string | ((a?: any) => X), a?: unknown): Promise<X>; route(u: string | RegExp, h: (r: Route) => Promise<void> | void): Promise<void>;
  on(e: string, f: (x: any) => void): void; screenshot(o: Record<string, unknown>): Promise<unknown>; click(s: string): Promise<void>; focus(s: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> }; mouse: { move(x: number, y: number, o?: Record<string, unknown>): Promise<void>; down(): Promise<void>; up(): Promise<void> }; waitForTimeout(ms: number): Promise<void>;
}
interface Contexte { newPage(): Promise<Page>; addCookies(c: unknown[]): Promise<void>; addInitScript(f: string): Promise<void>; close(): Promise<void> }
interface Navigateur { newContext(o: Record<string, unknown>): Promise<Contexte>; close(): Promise<void> }
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } }; } catch { return undefined; } })();
const sansNav = pw ? false : 'Playwright n\'est pas installé sur cette machine';
let nav: Navigateur | undefined;
before(async () => { if (pw) nav = await pw.chromium.launch(); });
after(async () => { await nav?.close(); });
const CAPTURES = process.env.ODIN_CAPTURES;

async function ouvrir(largeur: number, theme: 'clair' | 'sombre' | 'verre', ou: '/' | '/maison' = '/', forcer?: (j: any) => void) {
  const doigt = largeur < 500;
  const ctx = await nav!.newContext({ viewport: { width: largeur, height: doigt ? 800 : 900 }, hasTouch: doigt, isMobile: doigt, colorScheme: theme === 'sombre' ? 'dark' : 'light' });
  const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]);
  await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); localStorage.setItem('odin.fenetre.page', '1'); ${theme === 'sombre' ? 'localStorage.setItem(\'odin.theme\', \'sombre\');' : ''} } catch { /* rien */ }`);
  const p = await ctx.newPage(), erreurs: string[] = [], envois: any[] = [];
  p.on('pageerror', (e) => erreurs.push(String(e)));
  if (forcer) await p.route(/\/api\/widgets\/donnees/, async (r) => { const rep = await r.fetch(), j = await rep.json(); forcer(j); await r.fulfill({ response: rep, json: j }); });
  await p.route(/\/api\/maison\/appareil/, async (r) => { envois.push(r.request().postDataJSON()); await r.continue(); });
  await p.goto(v.url + ou);
  if (ou === '/') { await p.waitForSelector('#app:not([hidden])', { timeout: 30000 }); for (const id of Object.values(ID)) await p.waitForSelector(`#feGrid .fe-w[data-id="${id}"] .wma-fins`, { timeout: 45000 }); }
  else await p.waitForSelector('.tabs [role=tab]', { timeout: 30000 });
  return { ctx, page: p, erreurs, envois };
}
const carte = (o: string) => `#feGrid .fe-w[data-id="${ID[o as keyof typeof ID]}"]`;
const attendre = async (p: Page, l: unknown[], n: number) => { for (let i = 0; i < 60 && l.length < n; i++) await p.waitForTimeout(100); };
/** Ce que montre chaque carte : ses réglages fins (codes, posés, textes), ses cibles trop petites, ce qui sort de la carte. */
const vu = (p: Page) => p.evaluate((ids: Record<string, string>) => {
  const txt = (n: any) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim(), sp = (x: any) => (typeof x === 'string' ? x.replace(/\s+/g, ' ') : x), out: Record<string, any> = { deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  for (const [o, id] of Object.entries(ids)) {
    const c = document.querySelector(`#feGrid > .fe-w[data-id="${id}"]`), z = c?.querySelector('.wma-fins'); if (!z) { out[o] = null; continue; }
    const vis = (n: any) => n.getClientRects().length > 0, b = c.getBoundingClientRect();
    out[o] = {
      texte: txt(z), codes: [...new Set([...z.querySelectorAll('[data-code]')].map((n: any) => n.dataset.code))],
      poses: Object.fromEntries([...z.querySelectorAll('input[type=range],[role=slider]')].map((n: any) => [n.dataset.code, n.hasAttribute('data-pose') ? sp(n.getAttribute('aria-valuetext')) : null])),
      presses: [...z.querySelectorAll('[aria-pressed=true]')].map((n: any) => n.getAttribute('aria-label') || txt(n)),
      choisi: [...z.querySelectorAll('select')].map((s: any) => s.selectedOptions[0]?.textContent ?? ''),
      petits: [...z.querySelectorAll('button,input,select')].filter(vis).filter((n: any) => { const r = n.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((n: any) => `${n.dataset.code} ${Math.round(n.getBoundingClientRect().width)}×${Math.round(n.getBoundingClientRect().height)}`),
      dehors: [...c.querySelectorAll('.wma *')].filter(vis).filter((n: any) => { const r = n.getBoundingClientRect(); return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1); }).map((n: any) => `${n.tagName}.${n.className}`),
    };
  }
  return out;
}, ID);

for (const [largeur, theme] of [[1280, 'clair'], [390, 'sombre'], [1280, 'verre']] as const) {
  test(`navigateur, ${largeur} px, ${theme} : chaque appareil a les commandes qu'il annonce, posées sur les valeurs lues ; 44 px ; rien ne sort`, { skip: sansNav }, async () => {
    oublierAttentes(); lumiereLue();
    // Le thème d'Odin : « Valhalla » en clair, « Minuit » en sombre, « Vitre » pour le verre (la maquette).
    const r = await valhallaOf()!.act('apparence', 'theme', { theme: theme === 'clair' ? 'valhalla' : theme === 'sombre' ? 'minuit' : 'vitre' }); assert.equal(r.ok, true, r.text);
    const { ctx, page: p, erreurs } = await ouvrir(largeur, theme);
    try {
      const a = await vu(p);
      assert.equal(a.deborde, false, 'rien ne déborde de la page');
      assert.deepEqual(a.rl.codes, ['intensite', 'couleur', 'blanc', 'effet']);
      assert.equal(a.rl.poses.intensite, '50 %'); assert.match(a.rl.poses.blanc, /^2.?70\d K$/); assert.deepEqual(a.rl.presses, ['Couleur orange', 'respire']);
      // Sans retour : aucun pouce, et c'est écrit.
      assert.equal(a.sr.poses.intensite, null); assert.match(a.sr.texte, /non lue · sans retour/);
      // Le ventilateur : trois crans, le deuxième lu ; cinq modes en liste, « nuit » lu.
      assert.deepEqual(a.fv.presses, ['Vitesse 2']); assert.deepEqual(a.fv.choisi, ['nuit']);
      // La clim : l'anneau sur 21,5 °C, le mode, la mesure ; aucun degré inventé.
      assert.equal(a.cl.poses.consigne, '21,5 °C'); assert.match(a.cl.texte, /Froid · 26,5 °C mesurés/); assert.deepEqual(a.cl.presses, ['Froid']);
      assert.match(a.garage.texte, /demande ton accord/); assert.doesNotMatch(a.vs.texte, /accord/);
      for (const o of OBJ) { assert.deepEqual(a[o].petits, [], `${o} : 44 px`); assert.deepEqual(a[o].dehors, [], `${o} : dans sa carte`); }
      if (CAPTURES) {
        await p.screenshot({ path: `${CAPTURES}/curseurs-${largeur}-${theme}.png`, fullPage: true });
        for (const o of ['cl', 'garage']) { await p.evaluate((x: string) => document.querySelector(x).scrollIntoView({ block: 'start' }), carte(o)); await p.screenshot({ path: `${CAPTURES}/curseurs-${largeur}-${theme}-${o}.png` }); }
      }
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); await valhallaOf()!.act('apparence', 'theme', { theme: 'valhalla' }); }
  });
}

test('navigateur : au clavier par pas, un seul ordre une fois les touches lâchées ; au doigt, un seul ordre au lâcher ; sans valeur lue, une flèche ne part de rien', { skip: sansNav }, async () => {
  oublierAttentes(); lumiereLue();
  const { ctx, page: p, erreurs, envois } = await ouvrir(1280, 'clair');
  try {
    // L'intensité lue (50 %) : trois flèches, un seul ordre, 53 %.
    envois.length = 0; recus.length = 0; await p.focus(`${carte('rl')} input[data-code=intensite]`);
    for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(250); assert.equal(envois.length, 0, 'rien ne part pendant les appuis');
    await attendre(p, envois, 1); await p.waitForTimeout(300);
    assert.deepEqual(envois, [{ appareil: 'essai_rl', valeur: '53 %' }]);
    for (let i = 0; i < 30 && !recus.length; i++) await p.waitForTimeout(100);
    assert.deepEqual(recus, [['rl/set', JSON.stringify({ state: 'ON', brightness: 135 })]]);
    // Envoyé, pas encore relu par la lampe : « en attente », et le pouce reste sur la valeur lue.
    for (let i = 0; i < 40 && !(await p.evaluate((s: string) => /en attente/.test(document.querySelector(s)?.textContent ?? ''), `${carte('rl')} [data-fin=intensite]`)); i++) await p.waitForTimeout(100);
    assert.match(await p.evaluate((s: string) => document.querySelector(s).textContent, `${carte('rl')} [data-fin=intensite]`), /en attente : 53\s%/);
    // L'anneau de la clim (21,5 °C, pas de 0,5) : deux flèches, un seul ordre, 22,5.
    envois.length = 0; await p.focus(`${carte('cl')} [role=slider][data-code=consigne]`);
    await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp'); await attendre(p, envois, 1); await p.waitForTimeout(400);
    assert.deepEqual(envois, [{ appareil: 'essai_cl', valeur: '22.5' }]);
    // Au doigt : glisser sur l'anneau, plusieurs positions, un seul ordre au lâcher.
    pub('essai/cl/s', { target: 21.5, mode: 'cool', current: 26.5 }); await p.waitForTimeout(300);
    envois.length = 0;
    const b = await p.evaluate((s: string) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 }; }, `${carte('cl')} [role=slider][data-code=consigne]`);
    await p.mouse.move(b.x - b.r * 0.8, b.y + b.r * 0.3); await p.mouse.down();
    for (const k of [0.2, 0.5, 0.8]) { await p.mouse.move(b.x + Math.cos(Math.PI * (1 + k)) * b.r * 0.8, b.y + Math.sin(Math.PI * (1 + k)) * b.r * 0.8, { steps: 4 }); }
    await p.waitForTimeout(200); assert.equal(envois.length, 0, 'rien ne part pendant le geste');
    await p.mouse.up(); await attendre(p, envois, 1); await p.waitForTimeout(300);
    assert.equal(envois.length, 1, JSON.stringify(envois)); assert.equal(envois[0].appareil, 'essai_cl'); assert.match(envois[0].valeur, /^\d+(\.5)?$/);
    // Sans retour (aucune valeur lue) : une flèche n'envoie rien ; « Fin » choisit 100 % en absolu.
    envois.length = 0; await p.focus(`${carte('sr')} input[data-code=intensite]`); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(900);
    assert.equal(envois.length, 0, 'sans valeur lue, une flèche ne part de rien');
    await p.keyboard.press('End'); await attendre(p, envois, 1);
    assert.deepEqual(envois, [{ appareil: 'essai_sr', valeur: '100 %' }]);
    // Un cran de vitesse, un mode dans la liste, une couleur : chacun son ordre, sous la forme du moteur.
    for (const [sel, attendu] of [[`${carte('fv')} button[data-code=vitesse][aria-label="Vitesse 3"]`, '100 %'], [`${carte('rl')} button[data-code=couleur][aria-label="Couleur bleu"]`, '#4fc3ff'], [`${carte('cl')} button[data-code=mode]`, 'mode:off']] as const) {
      envois.length = 0; await p.click(sel); await attendre(p, envois, 1); await p.waitForTimeout(200);
      assert.deepEqual(envois.map((x) => x.valeur), [attendu], sel);
    }
    envois.length = 0; await p.evaluate((s: string) => { const x = document.querySelector(s); x.value = 'turbo'; x.dispatchEvent(new Event('change', { bubbles: true })); }, `${carte('fv')} select[data-code=preset]`);
    await attendre(p, envois, 1); assert.deepEqual(envois.map((x) => x.valeur), ['mode:turbo']);
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
});

test('navigateur : un ordre refusé par le moteur est écrit avec sa raison, et l\'anneau revient sur la valeur lue', { skip: sansNav }, async () => {
  oublierAttentes(); pub('essai/cl/s', { target: 21.5, mode: 'cool', current: 26.5 });
  // Une borne élargie dans ce que la page reçoit : l'appareil, lui, refuse au-delà de 30 °C.
  const { ctx, page: p, erreurs, envois } = await ouvrir(1280, 'clair', '/', (j) => { for (const w of j.widgets ?? []) if (w.id === ID.cl && w.donnee?.fins?.reglages?.consigne) w.donnee.fins.reglages.consigne.max = 40; });
  try {
    recus.length = 0; envois.length = 0; await p.focus(`${carte('cl')} [role=slider][data-code=consigne]`); await p.keyboard.press('End'); await attendre(p, envois, 1);
    assert.deepEqual(envois, [{ appareil: 'essai_cl', valeur: '40' }]);
    for (let i = 0; i < 40 && !/16/.test(await p.evaluate((s: string) => document.querySelector(s)?.textContent ?? '', `${carte('cl')} .wma-msg`)); i++) await p.waitForTimeout(100);
    const msg = await p.evaluate((s: string) => document.querySelector(s).textContent, `${carte('cl')} .wma-msg`);
    assert.match(msg, /consigne de 16 à 30/); assert.deepEqual(recus, [], 'rien n\'est parti au relais');
    assert.equal(await p.evaluate((s: string) => document.querySelector(s).getAttribute('aria-valuenow'), `${carte('cl')} [role=slider][data-code=consigne]`), '21.5');
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
});

test('navigateur : ouvrir la porte du garage demande l\'accord, par le widget et par la fenêtre d\'une pièce ; « Annuler » : rien ne part', { skip: sansNav }, async () => {
  oublierAttentes();
  const pousser = (p: Page, s: string) => p.evaluate((x: string) => { const r = document.querySelector(x); r.value = '40'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }, s);
  let o = await ouvrir(1280, 'clair');
  try {
    recus.length = 0; o.envois.length = 0;
    await pousser(o.page, `${carte('garage')} input[data-code=position]`); await o.page.waitForSelector('dialog.wma-accord[open]');
    await o.page.click('dialog.wma-accord [data-choix=non]'); await o.page.waitForTimeout(400);
    assert.deepEqual(o.envois, [{ appareil: 'essai_garage', valeur: '40 %' }], 'une seule demande, sans « confirm »'); assert.deepEqual(recus, []);
    // Le volet du salon : libre, il part tout de suite.
    o.envois.length = 0; await pousser(o.page, `${carte('vs')} input[data-code=position]`); await attendre(o.page, o.envois, 1);
    for (let i = 0; i < 30 && !recus.length; i++) await o.page.waitForTimeout(100);
    assert.deepEqual(recus, [['vs/sp', '40']]); assert.equal(await o.page.evaluate(() => document.querySelectorAll('dialog[open]').length), 0);
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
  o = await ouvrir(1280, 'clair', '/maison');
  try {
    await o.page.evaluate(() => [...document.querySelectorAll('.tabs [role=tab]')].find((b: any) => b.getAttribute('data-piece') === 'p:Salon').click());
    await o.page.waitForSelector('.piece-ouvrir'); await o.page.click('.piece-ouvrir'); await o.page.waitForSelector('dialog.pf[open] .pf-corps');
    // La fenêtre de la pièce : les mêmes commandes fines, posées sur les mêmes valeurs lues (une seule lampe, un seul état).
    const f = await o.page.evaluate(() => { const q = (s: string) => document.querySelector(`dialog.pf[open] ${s}`); const sp = (x: any) => (typeof x === 'string' ? x.replace(/\s+/g, ' ') : x); return { rl: sp(q('[data-dev="essai_rl"] input[data-code=intensite]')?.getAttribute('aria-valuetext')), cl: sp(q('[data-dev="essai_cl"] [role=slider]')?.getAttribute('aria-valuetext')), sr: q('[data-dev="essai_sr"] input[data-code=intensite]')?.hasAttribute('data-pose'), deux: document.querySelectorAll('dialog.pf[open] [data-dev="essai_rl"] input[data-code=intensite]').length }; });
    assert.deepEqual(f, { rl: '50 %', cl: '21,5 °C', sr: false, deux: 1 });
    recus.length = 0; o.envois.length = 0;
    await pousser(o.page, 'dialog.pf[open] [data-dev="essai_garage"] input[data-code=position]'); await o.page.waitForSelector('dialog[aria-label="Confirmation"][open]');
    await o.page.evaluate(() => [...document.querySelectorAll('dialog[aria-label="Confirmation"][open] button')].find((b: any) => b.textContent === 'Annuler').click()); await o.page.waitForTimeout(500);
    assert.deepEqual(o.envois, [{ appareil: 'essai_garage', valeur: '40 %' }]); assert.deepEqual(recus, [], 'sans accord, rien ne part');
    if (CAPTURES) await o.page.screenshot({ path: `${CAPTURES}/curseurs-piece-1280.png`, fullPage: false });
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
});

test('navigateur, 390 px, au doigt : la fenêtre d\'une pièce montre les commandes fines, de 44 px, sans rien qui déborde', { skip: sansNav }, async () => {
  oublierAttentes(); lumiereLue();
  const o = await ouvrir(390, 'clair', '/maison');
  try {
    await o.page.evaluate(() => [...document.querySelectorAll('.tabs [role=tab]')].find((b: any) => b.getAttribute('data-piece') === 'p:Salon').click());
    await o.page.waitForSelector('.piece-ouvrir'); await o.page.click('.piece-ouvrir'); await o.page.waitForSelector('dialog.pf[open] .pf-corps .wma-fins');
    const a = await o.page.evaluate(() => {
      const d = document.querySelector('dialog.pf[open]'), b = d.getBoundingClientRect(), vis = (n: any) => n.getClientRects().length > 0;
      return {
        codes: [...new Set([...d.querySelectorAll('.wma-fins [data-code]')].map((n: any) => n.dataset.code))].sort(),
        petits: [...d.querySelectorAll('.wma-fins button,.wma-fins input,.wma-fins select')].filter(vis).filter((n: any) => { const r = n.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((n: any) => n.dataset.code),
        dehors: [...d.querySelectorAll('.wma-fins *')].filter(vis).filter((n: any) => { const r = n.getBoundingClientRect(); return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1); }).map((n: any) => `${n.tagName}.${n.className}`),
        large: d.scrollWidth > d.clientWidth + 1,
      };
    });
    assert.deepEqual(a.codes, ['blanc', 'consigne', 'couleur', 'effet', 'intensite', 'mode', 'position', 'preset', 'vitesse']);
    assert.deepEqual(a.petits, []); assert.deepEqual(a.dehors, []); assert.equal(a.large, false);
    if (CAPTURES) { await o.page.screenshot({ path: `${CAPTURES}/curseurs-piece-390.png` }); await o.page.evaluate(() => document.querySelector('dialog.pf [data-dev="essai_cl"]').scrollIntoView({ block: 'start' })); await o.page.screenshot({ path: `${CAPTURES}/curseurs-piece-390-clim.png` }); }
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
});
