// La maison, les commandes fines (lot 50) : la relecture. Ce qu'elle a vérifié, et ce qui était faux avant elle.
// - L'écran de la maison (/api/maison/etat) servait les réglages fins bruts du moteur : une tablette « maison » voyait la
//   position d'une porte de garage « commandable » (la route la lui refuse, mais l'écran lui dessinait un curseur), et le
//   propriétaire n'y lisait pas « demande ton accord ». Réponse du propriétaire (30/11) : « Oui, une ligne de plus » — la
//   même règle que les widgets (Midgard `sensitive`, la règle du moteur, jamais réécrite).
// - Ce que reçoit une tablette : ni sujet ni rien du relais, ni l'heure d'une demande en attente, ni la classe ; un membre
//   et la clé d'accès : rien (la route de l'écran de la maison les refuse).
// - Au clavier, des flèches répétées sur la position du garage : une seule demande, une seule fenêtre d'accord ;
//   « Annuler » : rien au relais, et le curseur revient sur la valeur lue.
// - L'écran de la maison entre 821 et 1000 px : une carte à deux colonnes ne fait pas déborder la page.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import * as A from '../src/valhalla/modules/appareils.ts';
import { oublierAttentes } from '../src/valhalla/modules/appareils-reglages.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { homeDevices } from '../src/valhalla/modules/midgard.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, cleMaison = '', cleComplet = '';
const PAGE = 'b5100001', ID = { garage: 'd5100001', vs: 'd5100002', rl: 'd5100003', cl: 'd5100004' } as const;
const recus: Array<[string, string]> = [];
const horloge = { t: Date.now() }, reglages: Record<string, unknown> = { port: 0 };
const ctxRelais = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date(horloge.t) } as unknown as ModCtx;
const pub = (sujet: string, x: string | Record<string, unknown>) => A.brokerOf()!.publish(sujet, typeof x === 'string' ? x : JSON.stringify(x));
const annonce = (type: string, obj: string, c: Record<string, unknown>) => pub(`decouverte/${type}/rel/${obj}/config`, { unique_id: `rel_${obj}`, name: `Appareil ${obj}`, device: { suggested_area: 'Salon' }, ...c });

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'var', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette A', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette B', droits: 'complet' })).data as { key: string }).key;
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctxRelais);
  A.brokerOf()!.on('rel/#', (m: { topic: string; payload: Buffer }) => { const [, o, ...r] = m.topic.split('/'); if (/^(sp|cmd|t|m|set)$/.test(r.join('/'))) recus.push([`${o}/${r.join('/')}`, m.payload.toString()]); });
  annonce('cover', 'garage', { name: 'Porte du garage', command_topic: 'rel/garage/cmd', state_topic: 'rel/garage/e', position_topic: 'rel/garage/p', set_position_topic: 'rel/garage/sp' });
  annonce('cover', 'vs', { command_topic: 'rel/vs/cmd', state_topic: 'rel/vs/e', position_topic: 'rel/vs/p', set_position_topic: 'rel/vs/sp' });
  annonce('light', 'rl', { schema: 'json', state_topic: 'rel/rl', command_topic: 'rel/rl/set', brightness: true, supported_color_modes: ['rgb'], effect: true, effect_list: ['fixe', 'arc'] });
  annonce('climate', 'cl', { temperature_command_topic: 'rel/cl/t', temperature_state_topic: 'rel/cl/s', temperature_state_template: '{{ value_json.target }}', mode_state_topic: 'rel/cl/s', mode_state_template: '{{ value_json.mode }}', mode_command_topic: 'rel/cl/m', modes: ['off', 'heat', 'cool'], min_temp: 16, max_temp: 30, temp_step: 0.5 });
  for (let i = 0; i < 200; i++) { const l = (await homeDevices(va.ctx('midgard')).catch(() => [])).map((x) => x.id); if (['garage', 'vs', 'rl', 'cl'].every((o) => l.includes(`rel_${o}`))) break; await new Promise((ok) => setTimeout(ok, 50)); }
  pub('rel/garage/e', 'closed'); pub('rel/garage/p', '0'); pub('rel/vs/e', 'open'); pub('rel/vs/p', '60'); pub('rel/rl', { state: 'ON', brightness: 128, color_mode: 'rgb', color: { r: 255, g: 0, b: 0 }, effect: 'arc' }); pub('rel/cl/s', { target: 21, mode: 'cool' });
  for (let i = 0; i < 100; i++) { const d = await homeDevices(va.ctx('midgard')); if (d.find((x) => x.id === 'rel_cl')?.state === 'cool') break; await new Promise((ok) => setTimeout(ok, 50)); }
  const fen = { pages: [{ id: PAGE, name: 'Maison', widgets: (['garage', 'vs', 'rl', 'cl'] as const).map((o) => ({ id: ID[o], kind: 'maison_appareil', w: 1, c: 4, r: 4, cible: `appareil:rel_${o}` })) }] };
  const r = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify(fen) }); assert.equal(r.ok, true, r.text);
});
after(async () => { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; await tt.end(); Object.assign(console, orig); });

const etat = async (h: Record<string, string> = {}) => {
  const e = await v.json('/api/maison/etat', undefined, h); assert.equal(e.status, 200, JSON.stringify(e.body).slice(0, 200));
  const devs = (e.body.rooms as Array<{ devices: Array<Record<string, any>> }>).flatMap((r) => r.devices);
  return (id: string) => devs.find((x) => x.id === id)!;
};
const TABLETTE = () => ({ cookie: '', 'x-odin-maison': cleMaison }), COMPLET = () => ({ cookie: '', 'x-odin-maison': cleComplet });

test('écran de la maison : la position du garage demande l\'accord au propriétaire (et à une tablette « complet ») ; à une tablette « maison », elle ne se commande pas', async () => {
  oublierAttentes();
  const lui = await etat();
  assert.deepEqual(lui('rel_garage').fins.accord, ['position'], 'le propriétaire lit « demande ton accord »');
  assert.equal(lui('rel_garage').fins.reglages.position.commande, true);
  assert.equal(lui('rel_vs').fins.accord, undefined, 'un volet de fenêtre reste libre');
  const tab = await etat(TABLETTE());
  assert.equal(tab('rel_garage').fins.reglages.position.commande, false, 'la tablette « maison » n\'a pas ce curseur');
  assert.equal(tab('rel_garage').fins.reglages.position.valeur, 0, 'la valeur lue reste dite');
  assert.equal(tab('rel_garage').fins.accord, undefined);
  assert.equal(tab('rel_vs').fins.reglages.position.commande, true, 'le volet du salon se commande toujours');
  const com = await etat(COMPLET());
  assert.deepEqual(com('rel_garage').fins.accord, ['position'], 'une tablette « complet » : comme les widgets, l\'accord');
});

test('écran de la maison : ce qu\'une tablette reçoit dans `fins` — ni sujet, ni gabarit, ni heure de demande, ni classe ; le même dessin que les widgets', async () => {
  oublierAttentes();
  // Une demande en attente (envoyée, pas encore relue) : la tablette sait « en attente », pas quand.
  const r = await v.json('/api/maison/appareil', { appareil: 'rel_rl', valeur: '70 %' }); assert.equal(r.body.ok, true, JSON.stringify(r.body));
  for (const h of [{}, TABLETTE(), COMPLET()]) {
    const de = await etat(h), rl = de('rel_rl').fins;
    assert.doesNotMatch(JSON.stringify([rl, de('rel_cl').fins, de('rel_garage').fins]), /rel\/|value_json|\{\{|"depuis"|"classe"/);
    assert.deepEqual(rl.attente, { intensite: { voulu: 70 } });
  }
  // Le même dessin que le widget du même appareil (une lampe, un état).
  const w = await v.json(`/api/widgets/donnees?page=${PAGE}`), wid = ((w.body.widgets as Array<{ id: string; donnee?: Record<string, any> }>).find((x) => x.id === ID.rl))!.donnee!.fins;
  assert.deepEqual((await etat())('rel_rl').fins, wid);
  // Un membre et la clé d'API n'entrent pas sur l'écran de la maison.
  assert.equal((await v.json('/api/maison/etat', undefined, { cookie: '', authorization: `Bearer ${v.token}` })).status, 401);
});

test('la route refuse toujours : une tablette « maison » ne bouge pas le garage, même avec « confirm » forgé ; le propriétaire sans accord non plus', async () => {
  recus.length = 0;
  for (const valeur of ['40 %', '40', '40°', '100 %', 'OPEN', '{"position":40}']) {
    const t = await v.json('/api/maison/appareil', { appareil: 'rel_garage', valeur, confirm: true }, TABLETTE());
    assert.equal(t.body.ok, false, valeur); assert.equal(t.body.confirm, undefined, valeur);
    const l = await v.json('/api/maison/appareil', { appareil: 'rel_garage', valeur });
    assert.equal(l.body.ok, false, valeur); assert.match(String(l.body.confirm), /garage/i, valeur);
  }
  await new Promise((ok) => setTimeout(ok, 300));
  assert.deepEqual(recus, [], 'rien au relais');
});

// ------------------------------------------------------------------ dans un vrai navigateur (s'il y en a un)

declare const document: any;
interface Route { continue(): Promise<void>; request(): { postDataJSON(): any } }
interface Page {
  goto(u: string): Promise<unknown>; waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>; evaluate<X>(f: string | ((a?: any) => X), a?: unknown): Promise<X>;
  route(u: string | RegExp, h: (r: Route) => Promise<void> | void): Promise<void>; on(e: string, f: (x: any) => void): void; click(s: string): Promise<void>; focus(s: string): Promise<void>;
  keyboard: { press(k: string): Promise<void> }; waitForTimeout(ms: number): Promise<void>; setViewportSize(s: { width: number; height: number }): Promise<void>;
}
interface Contexte { newPage(): Promise<Page>; addCookies(c: unknown[]): Promise<void>; addInitScript(f: string): Promise<void>; close(): Promise<void> }
interface Navigateur { newContext(o: Record<string, unknown>): Promise<Contexte>; close(): Promise<void> }
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } }; } catch { return undefined; } })();
const sansNav = pw ? false : 'Playwright n\'est pas installé sur cette machine';
let nav: Navigateur | undefined;
before(async () => { if (pw) nav = await pw.chromium.launch(); });
after(async () => { await nav?.close(); });

async function ouvrir(ou: '/' | '/maison', o: { largeur?: number; cle?: string } = {}) {
  const ctx = await nav!.newContext({ viewport: { width: o.largeur ?? 1280, height: 900 } });
  if (!o.cle) { const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]); }
  await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); localStorage.setItem('odin.fenetre.page', '1'); } catch { /* rien */ }`);
  const p = await ctx.newPage(), erreurs: string[] = [], envois: any[] = [];
  p.on('pageerror', (e) => erreurs.push(String(e)));
  await p.route(/\/api\/maison\/appareil/, async (r) => { envois.push(r.request().postDataJSON()); await r.continue(); });
  await p.goto(v.url + ou + (o.cle ? `#cle=${o.cle}` : ''));
  if (ou === '/') { await p.waitForSelector('#app:not([hidden])', { timeout: 30000 }); await p.waitForSelector(`#feGrid .fe-w[data-id="${ID.garage}"] .wma-fins`, { timeout: 45000 }); }
  else await p.waitForSelector('.tabs [role=tab]', { timeout: 30000 });
  return { ctx, page: p, erreurs, envois };
}
const salon = async (p: Page) => { await p.evaluate(() => [...document.querySelectorAll('.tabs [role=tab]')].find((b: any) => b.getAttribute('data-piece') === 'p:Salon').click()); await p.waitForSelector('[data-dev="rel_garage"]'); };

test('navigateur : des flèches répétées sur la position du garage → une seule demande, une seule fenêtre d\'accord ; « Annuler » : rien au relais, le curseur revient sur la valeur lue', { skip: sansNav }, async () => {
  pub('rel/garage/p', '0');
  const o = await ouvrir('/');
  try {
    const sel = `#feGrid .fe-w[data-id="${ID.garage}"] input[data-code=position]`;
    recus.length = 0; o.envois.length = 0; await o.page.focus(sel);
    for (let i = 0; i < 8; i++) await o.page.keyboard.press('ArrowRight');
    await o.page.keyboard.press('PageUp');
    await o.page.waitForSelector('dialog.wma-accord[open]', { timeout: 5000 }); await o.page.waitForTimeout(700);
    assert.equal(await o.page.evaluate(() => document.querySelectorAll('dialog.wma-accord[open]').length), 1, 'une seule fenêtre');
    assert.equal(o.envois.length, 1, JSON.stringify(o.envois)); assert.equal(o.envois[0].confirm, undefined);
    await o.page.click('dialog.wma-accord [data-choix=non]'); await o.page.waitForTimeout(600);
    assert.equal(o.envois.length, 1, 'Annuler n\'envoie rien'); assert.deepEqual(recus, [], 'rien au relais');
    const t = await o.page.evaluate((s: string) => document.querySelector(s)?.getAttribute('aria-valuetext'), sel);
    assert.match(String(t), /^0\s%$/, `revenu sur la valeur lue (${t})`);
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
});

test('navigateur : l\'écran de la maison — la tablette « maison » n\'a pas de curseur sur le garage ; le propriétaire lit « demande ton accord »', { skip: sansNav }, async () => {
  let o = await ouvrir('/maison', { cle: cleMaison });
  try {
    await salon(o.page);
    const t = await o.page.evaluate(() => ({ curseur: Boolean(document.querySelector('[data-dev="rel_garage"] input[data-code=position]')), texte: document.querySelector('[data-dev="rel_garage"] .dev-fins')?.textContent ?? '', volet: Boolean(document.querySelector('[data-dev="rel_vs"] input[data-code=position]')) }));
    assert.equal(t.curseur, false, 'pas de curseur sur le garage'); assert.match(t.texte, /se lit, ne se commande pas/); assert.equal(t.volet, true);
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
  o = await ouvrir('/maison');
  try {
    await salon(o.page);
    assert.match(await o.page.evaluate(() => document.querySelector('[data-dev="rel_garage"] .dev-fins')?.textContent ?? ''), /demande ton accord/);
    assert.doesNotMatch(await o.page.evaluate(() => document.querySelector('[data-dev="rel_vs"] .dev-fins')?.textContent ?? ''), /accord/);
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
});

test('navigateur : l\'écran de la maison de 760 à 1000 px — une carte à deux colonnes (la clim, la lampe) ne fait pas déborder la page', { skip: sansNav }, async () => {
  const o = await ouvrir('/maison');
  try {
    await salon(o.page);
    const faux: string[] = [];
    for (const largeur of [760, 821, 840, 880, 920, 1000]) {
      await o.page.setViewportSize({ width: largeur, height: 900 }); await o.page.waitForTimeout(250);
      const a = await o.page.evaluate(() => {
        const g = document.querySelector('[data-dev="rel_cl"]')?.closest('.grid'), d = document.documentElement;
        return { page: d.scrollWidth > d.clientWidth + 1, grille: g ? g.scrollWidth > g.clientWidth + 1 : false };
      });
      if (a.page || a.grille) faux.push(`${largeur} px : ${JSON.stringify(a)}`);
    }
    assert.deepEqual(faux, []);
    assert.deepEqual(o.erreurs, []);
  } finally { await o.ctx.close(); }
});
