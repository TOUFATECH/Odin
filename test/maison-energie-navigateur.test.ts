// La page « Énergie » de l'écran de la maison (lot 51b), dans un vrai navigateur : un vrai Odin d'essai, de fausses
// prises sur son relais, des relevés fabriqués rangés dans son vrai magasin de mesures, et l'action que Midgard range
// lui-même (src/valhalla/modules/midgard.ts, ACTION_ENERGIE) : la page est branchée, rien n'est ajouté par l'essai.
// - L'entrée « Énergie » : pour sa session seulement ; une tablette « maison » ou « complet » ne la voit pas.
// - Sans prise qui mesure : l'état vide ; une prise, moins de 7 jours : « pas encore 7 jours » ; six prises, plus de 7 jours.
// - Toujours visible : « Sans compteur, Odin ne connaît pas l'énergie de toute la maison ».
// - 390, 768 et 1280 px ; clair, sombre (pour de vrai) et verre ; rien ne déborde ; cibles de 44 px ; clavier : la courbe
//   d'une prise s'ouvre au clavier et le focus reste sur son bouton quand la page se relit.
// - Branchée : la donnée arrive par l'action de Midgard ; le script de la page est chargé une fois, avec le nonce de la
//   page ; s'il ne se charge pas, la page le dit en clair. Changer de section 20 fois : un seul script, aucun minuteur ni
//   écouteur de plus, la page n'est pas relue à chaque passage.
// - Un nom de prise reste du texte (du HTML dans un nom n'est jamais interprété).
// Sans Playwright sur la machine, ces essais sont ignorés (ils le disent). ODIN_CAPTURES=<dossier> : les captures.
// MAISON_AVANT_JS=<fichier> (le maison.js d'avant le lot) : la mise en page des écrans existants comparée avant/après.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { ACTION_ENERGIE } from '../src/valhalla/maison-energie.ts';
import * as A from '../src/valhalla/modules/appareils.ts';
import { homeDevices } from '../src/valhalla/modules/midgard.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const document: any, getComputedStyle: any, window: any;
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<any> } }; } catch { return undefined; } })();
const sansNav = pw ? false : 'Playwright n\'est pas installé sur cette machine';
const MIN = 60_000, H = 3_600_000;
const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, nav: any, cleMaison = '', cleComplet = '';
const CAPTURES = process.env.ODIN_CAPTURES, AVANT = process.env.MAISON_AVANT_JS;
const reglages: Record<string, unknown> = { port: 0 };
const ctxRelais = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date() } as unknown as ModCtx;
const MACS = ['0A0B0C0D0E71', '0A0B0C0D0E72', '0A0B0C0D0E73', '0A0B0C0D0E74', '0A0B0C0D0E75', '0A0B0C0D0E76'];
const PIECES = ['Pièce A', 'Pièce B', 'Pièce C'];
const connus = async (ids: string[]) => { for (let i = 0; i < 200; i++) { const l = (await homeDevices(valhallaOf()!.ctx('midgard')).catch(() => [])).map((x) => x.id); if (ids.every((id) => l.includes(id))) return; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('appareils inconnus'); };
/** Une prise qui mesure sur le relais (ses watts et son énergie du jour), son nom et sa pièce ; puis sa première nouvelle. */
async function prise(i: number, w: number) {
  const b = A.brokerOf()!, mac = MACS[i], t = `prise_e${i}`;
  b.publish(`tasmota/discovery/${mac}/config`, JSON.stringify({ mac, t, ft: '%prefix%/%topic%/', tp: ['cmnd', 'stat', 'tele'], rl: [1], dn: `Prise ${String.fromCharCode(65 + i)}`, onln: 'Online', ofln: 'Offline' }));
  b.publish(`tasmota/discovery/${mac}/sensors`, JSON.stringify({ sn: { ENERGY: { Power: 0, Today: 0 } } }));
  await connus([`tasmota_${mac}_1`, `tasmota_${mac}_ENERGY_Power`, `tasmota_${mac}_ENERGY_Today`]);
  for (const d of A.allDevices()) if (d.id.startsWith(`tasmota_${mac}`)) d.room = PIECES[i % PIECES.length];
  b.publish(`tele/${t}/SENSOR`, JSON.stringify({ ENERGY: { Power: w, Today: 1 } }));
}
/** Des relevés rangés comme le relais les range : `jours` jours en arrière, un point toutes les `pas` minutes. */
function releves(i: number, jours: number, pas: number) {
  const m = valhallaOf()!.metrics, mac = MACS[i], fin = Math.floor(Date.now() / MIN) * MIN - MIN;
  const en = A.nomSerie(`tasmota_${mac}_ENERGY_Today`, 'energie')!, pu = A.nomSerie(`tasmota_${mac}_ENERGY_Power`, 'puissance')!;
  // Le compteur d'énergie suit l'heure (le même instant donne la même valeur, d'un appel à l'autre) : il ne fait que monter.
  const base = Date.UTC(2026, 0, 1), kwhParHeure = 0.04 + i * 0.02;
  for (let t = fin - jours * 24 * H; t <= fin; t += pas * MIN) { const h = new Date(t).getUTCHours(); const w = 40 + i * 25 + (h >= 6 && h < 22 ? 60 : 0) + ((t / MIN) % 7); m.put({ [en]: Math.round((10 + ((t - base) / H) * kwhParHeure) * 1000) / 1000, [pu]: w }, t); }
  m.flush();
}

before(async () => {
  if (!pw) return;
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'var', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctxRelais);
  nav = await pw.chromium.launch();
});
after(async () => { await nav?.close(); if (pw) { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; } await tt.end(); Object.assign(console, orig); });

const THEMES = { clair: { theme: 'clair', schema: 'light' }, sombre: { theme: 'nuit', schema: 'dark' }, verre: { theme: 'verre', schema: 'dark' } } as const;
type Apparence = keyof typeof THEMES;
/** L'écran de la maison, avec sa session (ou une clé), à cette largeur et dans cette apparence. */
async function ouvrir(largeur: number, ap: Apparence, o: { cle?: string; avant?: boolean; compter?: boolean; scriptEnPanne?: boolean } = {}) {
  valhallaOf()!.ctx('gladsheim').saveSettings({ theme: THEMES[ap].theme });
  const doigt = largeur < 500;
  const ctx = await nav.newContext({ viewport: { width: largeur, height: doigt ? 780 : 900 }, hasTouch: doigt, isMobile: doigt, locale: 'fr-FR', colorScheme: THEMES[ap].schema, reducedMotion: 'reduce' });
  if (!o.cle) { const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]); }
  await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); localStorage.setItem('odin.maison.barre', '1'); localStorage.setItem('odin.maison.theme', ${JSON.stringify(THEMES[ap].theme)}); } catch { /* rien */ }`);
  if (o.avant && AVANT) await ctx.route('**/maison.js', (r: any) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: readFileSync(AVANT, 'utf8') }));
  if (o.scriptEnPanne) await ctx.route('**/pages/maison-energie.js', (r: any) => r.abort());
  // Les minuteurs vivants de la page (posés moins effacés), pour voir qu'aucun ne s'ajoute en changeant de section.
  if (o.compter) await ctx.addInitScript(`(() => { const vivants = new Set(); const si = window.setInterval, ci = window.clearInterval; window.setInterval = (...a) => { const id = si(...a); vivants.add(id); return id; }; window.clearInterval = (id) => { vivants.delete(id); return ci(id); }; window.__minuteurs = () => vivants.size; })();`);
  const page = await ctx.newPage(), erreurs: string[] = [];
  page.on('pageerror', (e: Error) => erreurs.push(String(e)));
  await page.goto(`${v.url}/maison${o.cle ? `#cle=${o.cle}` : ''}`);
  await page.waitForSelector('.app main .top', { timeout: 30000 });
  return { ctx, page, erreurs };
}
const entrees = (p: any) => p.evaluate(() => [...document.querySelectorAll('.side button.nav')].map((x: any) => x.getAttribute('aria-label')));
async function allerEnergie(p: any, largeur: number, attendre: string) {
  // La barre de côté quand elle est là ; sinon (téléphone, tablette en hauteur) la feuille « Plus » de la barre du bas.
  const cote = await p.evaluate(() => Boolean(document.querySelector('.side .nav[aria-label="Énergie"]')?.getClientRects().length) && getComputedStyle(document.querySelector('.side')).visibility !== 'hidden');
  if (cote) await p.click('.side .nav[aria-label="Énergie"]');
  else { const g = largeur < 500 ? 'tap' : 'click'; await p[g]('.bnav .plus'); await p[g]('.feuille [data-place=energie]'); }
  await p.waitForSelector(attendre, { timeout: 20000 });
}
const capture = async (p: any, nom: string) => { if (CAPTURES) await p.screenshot({ path: `${CAPTURES}/${nom}.png`, fullPage: true }); };
/** Ce que la page montre. */
const vue = (p: any) => p.evaluate(() => {
  const c = document.querySelector('.ma-energie'), txt = (n: any) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const fond = getComputedStyle(document.body).backgroundColor;
  return {
    titre: txt(document.querySelector('main h2.sec')), limite: txt(c?.querySelector('.mne-lim')),
    limiteVue: Boolean(c?.querySelector('.mne-lim')?.getClientRects().length),
    lignes: [...(c?.querySelectorAll('.mne-i') ?? [])].map((n: any) => txt(n)),
    statut: txt(c?.querySelector('[role=status]')), semaine: txt([...(c?.querySelectorAll('.mne-c h3') ?? [])].find((h: any) => h.textContent.startsWith('7 jours'))),
    barres: [...(c?.querySelectorAll('.wmc-b > div') ?? [])].map((d: any) => ({ dit: d.getAttribute('aria-label'), barre: Boolean(d.querySelector('i')) })),
    petits: [...(c?.querySelectorAll('button, a') ?? [])].filter((n: any) => { const r = n.getBoundingClientRect(); return r.width && (r.width < 44 || r.height < 44); }).map((n: any) => n.getAttribute('aria-label') || txt(n)),
    deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    dehors: c ? [...c.querySelectorAll('*')].filter((n: any) => { const r = n.getBoundingClientRect(), b = c.getBoundingClientRect(); return r.width > 0 && (r.left < b.left - 1 || r.right > b.right + 1); }).map((n: any) => { const r = n.getBoundingClientRect(), b = c.getBoundingClientRect(); return `${n.tagName}.${n.className} [${Math.round(r.left)}-${Math.round(r.right)} dans ${Math.round(b.left)}-${Math.round(b.right)}]`; }) : null,
    fond, sombre: (() => { const m = /(\d+), (\d+), (\d+)/.exec(getComputedStyle(document.querySelector('.ma-energie .card') ?? document.body).backgroundColor) ?? /(\d+), (\d+), (\d+)/.exec(fond); return m ? (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 < 110 : null; })(),
  };
});

test('navigateur : l\'entrée « Énergie » pour sa session seulement (avant « Automatisations », comme dans la maquette) ; ni une tablette « maison », ni une clé « complet »', { skip: sansNav }, async () => {
  for (const [qui, cle, voit] of [['sa session', undefined, true], ['tablette « maison »', cleMaison, false], ['clé « complet »', cleComplet, false]] as const) {
    const { ctx, page, erreurs } = await ouvrir(1280, 'verre', cle ? { cle } : {});
    try {
      const e = await entrees(page);
      assert.equal(e.includes('Énergie'), voit, `${qui} : ${e.join(', ')}`);
      if (voit) assert.equal(e.indexOf('Énergie') + 1, e.indexOf('Automatisations'), 'juste avant « Automatisations »');
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); }
  }
});

test('navigateur : branchée — l\'action est celle de Midgard ; si le script de la page ne se charge pas, la page le dit en clair, sans bouton ; la limite est dite', { skip: sansNav }, async () => {
  assert.equal(valhallaOf()!.module('midgard')!.actions.filter((a) => a === ACTION_ENERGIE).length, 1, 'l\'action est rangée dans Midgard, une fois (rien n\'est ajouté par l\'essai)');
  const { ctx, page, erreurs } = await ouvrir(1280, 'clair', { scriptEnPanne: true });
  try {
    await page.click('.side .nav[aria-label="Énergie"]');
    let statut = '';
    for (let k = 0; k < 100 && !/pas pu se charger/.test(statut); k++) { statut = await page.evaluate(() => (document.querySelector('main [role=status]')?.textContent ?? '').trim()); await new Promise((ok) => setTimeout(ok, 50)); }
    assert.equal(statut, 'La page n\'a pas pu se charger. Nouvel essai dans quelques secondes.');
    assert.equal(await page.evaluate(() => document.querySelectorAll('main .ma-energie button, script[src="/pages/maison-energie.js"]').length), 0, 'aucun bouton mort ; le script raté est retiré');
    await capture(page, 'script-en-panne-1280-clair');
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
});

async function verifier(largeur: number, ap: Apparence, nom: string, attendre: string, fin?: (p: any, r: any) => Promise<void>) {
  const { ctx, page, erreurs } = await ouvrir(largeur, ap);
  try {
    await allerEnergie(page, largeur, attendre);
    const r = await vue(page);
    assert.equal(r.titre, 'Ce que mesurent tes prises'); assert.equal(r.limiteVue, true, 'la limite est visible');
    assert.match(r.limite, /Sans compteur, Odin ne connaît pas l'énergie de toute la maison/);
    assert.equal(r.deborde, false, `${nom} : rien ne déborde de la page`); assert.deepEqual(r.dehors, [], `${nom} : tout tient dans la page`);
    assert.deepEqual(r.petits, [], `${nom} : cibles de 44 px`);
    if (ap !== 'clair') assert.equal(r.sombre, true, `${nom} : sombre pour de vrai (${r.fond})`); else assert.equal(r.sombre, false, `${nom} : clair (${r.fond})`);
    if (fin) await fin(page, r);
    await capture(page, nom);
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
}

test('navigateur : aucune prise qui mesure : l\'état vide le dit', { skip: sansNav }, async () => {
  for (const [l, ap] of [[390, 'sombre'], [1280, 'clair']] as const) await verifier(l, ap, `0-prise-${l}-${ap}`, '.ma-energie [role=status]', async (p) => {
    for (let k = 0; k < 60 && !/Aucune prise/.test((await vue(p)).statut); k++) await new Promise((ok) => setTimeout(ok, 50));
    assert.match((await vue(p)).statut, /Aucune prise qui mesure sa consommation/);
  });
});

test('navigateur : une prise, trois heures de relevés : maintenant, aujourd\'hui, « pas encore 7 jours » ; un jour sans relevé n\'a pas de barre ; la courbe au clavier, le focus gardé', { skip: sansNav }, async () => {
  await prise(0, 120); releves(0, 0.125, 2);
  for (const [l, ap] of [[390, 'clair'], [768, 'sombre'], [1280, 'verre'], [1280, 'sombre'], [390, 'sombre']] as const) await verifier(l, ap, `1-prise-${l}-${ap}`, '.ma-energie .mne-i', async (p, r) => {
    assert.equal(r.lignes.length, 1); assert.match(r.lignes[0], /Prise A/); assert.match(r.lignes[0], /120\s*W/);
    assert.match(r.semaine, /pas encore 7 jours/);
    for (const b of r.barres) if (/sans relevé/.test(b.dit)) assert.equal(b.barre, false, `${b.dit} : pas de barre`);
    if (l === 1280 && ap === 'verre') {
      await p.focus('.ma-energie .mne-i button'); await p.keyboard.press('Enter');
      await p.waitForSelector('.ma-energie .mne-cb .wmc-g', { timeout: 15000 });
      const cle = await p.evaluate(() => document.activeElement?.getAttribute('data-cle'));
      assert.match(String(cle), /^courbe:/, 'le focus reste sur le bouton de la courbe');
      // La page se relit (comme toutes les 15 s, ou au retour sur l'onglet) : le focus reste sur le même bouton.
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await new Promise((ok) => setTimeout(ok, 1500));
      assert.equal(await p.evaluate(() => document.activeElement?.getAttribute('data-cle')), cle, 'focus gardé après la relecture');
      assert.match(await p.evaluate(() => document.querySelector('.ma-energie .mne-cb .wmc-g').getAttribute('aria-label')), /minimum .+ maximum .+ dernière valeur/);
    }
  });
});

test('navigateur : six prises, plus de 7 jours de relevés : la semaine est complète, chaque prise a sa ligne ; un nom en HTML reste du texte', { skip: sansNav }, async () => {
  for (let i = 1; i < 6; i++) await prise(i, 30 + 40 * i);
  for (let i = 0; i < 6; i++) releves(i, 8.5, 30);
  // Un nom d'appareil vient de la prise (texte écrit par d'autres) : du HTML dedans reste du texte.
  const pirate = A.allDevices().find((d) => d.id === `tasmota_${MACS[5]}_1`)!; pirate.name = '<img src=x onerror="window.__pirate=1"><b>Prise F</b>';
  for (const l of [390, 768, 1280]) for (const ap of ['clair', 'sombre', 'verre'] as const) await verifier(l, ap, `6-prises-${l}-${ap}`, '.ma-energie .mne-i:nth-child(6)', async (_p, r) => {
    assert.equal(r.lignes.length, 6); assert.doesNotMatch(r.semaine, /pas encore 7 jours/);
    assert.equal(r.barres.length, 7); assert.ok(r.barres.every((b: any) => b.barre), 'sept barres');
    assert.ok(r.lignes.some((x: string) => x.includes('<img src=x onerror="window.__pirate=1"><b>Prise F</b>')), 'le nom, tel quel, en texte');
    assert.deepEqual(await _p.evaluate(() => [document.querySelectorAll('.ma-energie img, .ma-energie b b').length, (window as any).__pirate ?? null]), [0, null], 'rien d\'interprété');
  });
});

test('navigateur : changer de section 20 fois — un seul script (avec le nonce de la page), aucun minuteur ni écouteur de plus, une seule lecture à la fois ; la mascotte ne se pose pas sur une commande', { skip: sansNav }, async () => {
  const { ctx, page, erreurs } = await ouvrir(1280, 'sombre', { compter: true });
  const lectures: string[] = [], scripts: string[] = [];
  page.on('request', (q: any) => { if (q.url().endsWith('/api/valhalla/act') && /energie_prises/.test(q.postData() ?? '')) lectures.push(q.url()); if (q.url().endsWith('/pages/maison-energie.js')) scripts.push(q.url()); });
  try {
    await allerEnergie(page, 1280, '.ma-energie .mne-i');
    const cdp = await ctx.newCDPSession(page);
    const ecouteurs = async () => { let n = 0; for (const x of ['document', 'window']) { const { result } = await cdp.send('Runtime.evaluate', { expression: x }); n += (await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })).listeners.length; } return n; };
    const avant = { minuteurs: await page.evaluate(() => (window as any).__minuteurs()), ecouteurs: await ecouteurs(), lectures: lectures.length };
    for (let k = 0; k < 20; k++) {
      await page.click('.side .nav[aria-label="Accueil"]'); await page.waitForSelector('main .grid, main .sec', { timeout: 10000 });
      await page.click('.side .nav[aria-label="Énergie"]'); await page.waitForSelector('.ma-energie .mne-i', { timeout: 10000 });
    }
    const apres = { minuteurs: await page.evaluate(() => (window as any).__minuteurs()), ecouteurs: await ecouteurs(), lectures: lectures.length };
    assert.equal(apres.minuteurs, avant.minuteurs, 'aucun minuteur de plus'); assert.equal(apres.ecouteurs, avant.ecouteurs, 'aucun écouteur de plus sur la page');
    assert.ok(apres.lectures - avant.lectures <= 1, `relue au plus une fois en 20 passages (toutes les 25 s au plus) : ${apres.lectures - avant.lectures}`);
    assert.equal(scripts.length, 1, 'le script de la page, une seule fois');
    const s2 = await page.evaluate(() => { const e = [...document.querySelectorAll('script[src="/pages/maison-energie.js"]')] as any[], m = [...document.querySelectorAll('script')].find((x: any) => /\/maison\.js$/.test(x.src)) as any; return { n: e.length, nonce: e[0]?.nonce ?? '', page: m?.nonce ?? '' }; });
    assert.equal(s2.n, 1); assert.ok(s2.nonce.length > 8 && s2.nonce === s2.page, 'avec le nonce de la page');
    // La mascotte (sans « moins d'animations », elle bouge) : posée hors des commandes de la page.
    await new Promise((ok) => setTimeout(ok, 1500));
    const dessus = await page.evaluate(() => { const m = document.querySelector('.pet')?.getBoundingClientRect(); if (!m) return []; return [...document.querySelectorAll('.ma-energie button')].filter((b: any) => { const r = b.getBoundingClientRect(); return r.width && r.left < m.right - 4 && r.right > m.left + 4 && r.top < m.bottom - 4 && r.bottom > m.top + 4; }).map((b: any) => b.getAttribute('aria-label')); });
    assert.deepEqual(dessus, [], 'la mascotte n\'est sur aucune commande');
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
});

test('navigateur (avec MAISON_AVANT_JS) : la mise en page des écrans existants de la maison n\'a pas bougé', { skip: sansNav || (!AVANT || !existsSync(AVANT) ? 'MAISON_AVANT_JS absent' : false) }, async () => {
  const boites = (p: any) => p.evaluate(() => {
    const b = (sel: string) => [...document.querySelectorAll(sel)].filter((n: any) => !n.closest('.pet') && n.getClientRects().length).map((n: any) => { const r = n.getBoundingClientRect(); return `${n.tagName}.${n.getAttribute('class') ?? ''}|${n.getAttribute('aria-label') ?? ''}|${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`; });
    // La barre du bas (téléphone, tablette en hauteur) : chaque place, à la même place et de la même taille ; la barre de côté : chaque entrée, de la même taille.
    const tailles = (sel: string) => [...document.querySelectorAll(sel)].filter((n: any) => n.getClientRects().length).map((n: any) => { const r = n.getBoundingClientRect(); return `${n.getAttribute('aria-label') ?? n.getAttribute('data-place')}|${Math.round(r.width)}x${Math.round(r.height)}`; });
    return { main: b('main *'), side: b('.side .nav, .bnav [data-place]').map((x: string) => x.split('|').slice(0, 2).join('|')), bas: b('.bnav, .bnav *'), cote: tailles('.side .nav'), barre: b('.side') };
  });
  const feuille = async (p: any) => { if (!(await p.evaluate(() => Boolean(document.querySelector('.bnav .plus')?.getClientRects().length)))) return null; await p.click('.bnav .plus'); await p.waitForSelector('.feuille:not([hidden])', { timeout: 5000 }); return p.evaluate(() => [...document.querySelectorAll('.feuille [data-place]')].map((n: any) => { const r = n.getBoundingClientRect(); return `${n.getAttribute('data-place')}|${Math.round(r.width)}x${Math.round(r.height)}`; })); };
  const cas: Array<[string, string | undefined, number, Apparence]> = [];
  for (const l of [390, 768, 1280]) for (const ap of ['clair', 'sombre', 'verre'] as const) { cas.push(['tablette', cleMaison, l, ap], ['session', undefined, l, ap]); }
  cas.push(['clé « complet »', cleComplet, 1280, 'verre'], ['clé « complet »', cleComplet, 390, 'sombre']);
  for (const [qui, cle, l, ap] of cas) {
    const res: Record<string, { main: string[]; side: string[]; bas: string[]; cote: string[]; barre: string[]; feuille: string[] | null }> = {};
    for (const avant of [true, false]) {
      const { ctx, page } = await ouvrir(l, ap, { ...(cle ? { cle } : {}), avant });
      try { await new Promise((ok) => setTimeout(ok, 800)); res[String(avant)] = { ...(await boites(page)), feuille: await feuille(page) }; if (ap === 'verre' || l === 768) await capture(page, `${avant ? 'avant' : 'apres'}-accueil-${qui.replace(/\W+/g, '-')}-${l}-${ap}`); } finally { await ctx.close(); }
    }
    const nom = `${qui} ${l} px ${ap}`, sansEnergie = (l2: string[]) => l2.filter((x) => !/Énergie|^energie\|/.test(x));
    assert.deepEqual(res.false.main, res.true.main, `${nom} : la page n'a pas bougé`);
    assert.deepEqual(res.false.bas, res.true.bas, `${nom} : la barre du bas n'a pas bougé`);
    assert.deepEqual(res.false.barre, res.true.barre, `${nom} : la barre de côté garde sa place et sa taille`);
    // Les entrées : les mêmes, dans le même ordre, de la même taille ; sa session y gagne « Énergie », juste avant « Automatisations ».
    assert.deepEqual(sansEnergie(res.false.side), res.true.side, `${nom} : les entrées d'avant, dans le même ordre`);
    assert.deepEqual(sansEnergie(res.false.cote), res.true.cote, `${nom} : les entrées d'avant, de la même taille`);
    assert.deepEqual(sansEnergie(res.false.feuille ?? []), res.true.feuille ?? [], `${nom} : la feuille « Plus » d'avant`);
    if (qui === 'session') {
      for (const l2 of [res.false.cote, res.false.feuille ?? []]) if (l2.length) { const i = l2.findIndex((x) => /Énergie|^energie\|/.test(x)); assert.ok(i >= 0 && /Automatisations|^automatisations\|/.test(l2[i + 1]), `${nom} : « Énergie » juste avant « Automatisations » (${l2.join(', ')})`); }
    } else {
      assert.deepEqual(res.false.side, res.true.side, `${nom} : aucune entrée de plus`); assert.deepEqual(res.false.feuille, res.true.feuille, `${nom} : rien de plus dans « Plus »`);
    }
  }
});
