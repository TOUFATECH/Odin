// L'écran de la maison au téléphone, pendant qu'Odin n'a pas encore répondu (le ciel de démarrage) : la cause du rouge
// « 390 px, /maison : 0 note(s) jouée(s) au toucher » de test/homogene.test.ts, vu sous charge (lot maison-scenes).
// Avant la réponse d'Odin, la feuille de style de l'écran (qui vient avec le thème) n'était pas posée : la mascotte était
// un grand dessin dans le cours de la page (374 px de large), la page devenait plus large que l'écran (652 px pour 390)
// et le navigateur la dézoomait ; immobile, elle passait pour « posée », et un toucher à son centre tombait hors de l'écran.
// Une réponse lente d'Odin (ici retardée de 6 s, comme une machine chargée) le provoque à chaque fois.
// Maintenant : la page garde la largeur de l'écran ; la mascotte est posée à sa taille dès le départ, cachée sous le ciel ;
// une fois la réponse arrivée, la toucher fait son petit son.
// MAISON_JS (variable, essais du lot seulement) : sert ce fichier à la place de src/web/maison.js (pour voir l'essai
// rouge sur la version d'avant). Sans Playwright sur la machine, il est ignoré (il le dit).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { allModules } from '../src/valhalla/odin.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

declare const document: any;
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<any> } }; } catch { return undefined; } })();
const sansNav = pw ? false : 'Playwright n\'est pas installé sur cette machine';
const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, nav: any;
before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'apparence'].includes(m.id)) });
  if (pw) nav = await pw.chromium.launch();
});
after(async () => { await nav?.close(); await tt.end(); Object.assign(console, orig); });

const SONDE = `window.__sons = 0; { const s = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.__sons++; return s.apply(this, a); }; }`;

test('390 px au doigt, Odin lent à répondre : la page reste à la largeur de l\'écran, la mascotte est posée et cachée sous le ciel ; ensuite, la toucher fait son son', { skip: sansNav, timeout: 90_000 }, async () => {
  const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  try {
    const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]);
    await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); localStorage.setItem('odin-sound', '1'); } catch { /* rien */ } ${SONDE}`);
    const p = await ctx.newPage(), erreurs: string[] = [];
    p.on('pageerror', (e: unknown) => erreurs.push(String(e)));
    if (process.env.MAISON_JS) { const js = readFileSync(process.env.MAISON_JS); await p.route(/\/maison\.js$/, (r: any) => r.fulfill({ contentType: 'text/javascript', body: js })); }
    await p.route(/\/api\/maison\/etat/, async (r: any) => { await new Promise((ok) => setTimeout(ok, 6000)); await r.continue().catch(() => undefined); });
    await p.goto(v.url + '/maison', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.pet', { state: 'attached' });
    await p.waitForTimeout(1500); // la mascotte a fait son premier pas ; Odin n'a pas encore répondu
    const avant = await p.evaluate(`(() => { const w = document.querySelector('.pet'), r = w.getBoundingClientRect(), cs = getComputedStyle(w); return { voile: !!document.querySelector('.nuit'), largeur: innerWidth, contenu: document.documentElement.scrollWidth, position: cs.position, taille: Math.round(r.width), visible: cs.visibility !== 'hidden', dedans: r.right <= 390 && r.bottom <= 844 }; })()`) as any;
    assert.equal(avant.voile, true, 'Odin n\'a pas encore répondu');
    assert.deepEqual({ largeur: avant.largeur, contenu: avant.contenu }, { largeur: 390, contenu: 390 }, 'la page garde la largeur de l\'écran (aucun dézoom)');
    assert.equal(avant.position, 'fixed', 'la mascotte est posée, hors du cours de la page'); assert.ok(avant.taille <= 80, `à sa taille : ${avant.taille} px`);
    assert.equal(avant.visible, false, 'cachée sous le ciel de démarrage'); assert.equal(avant.dedans, true, 'dans l\'écran');
    // La réponse arrive : le ciel s'en va ; la toucher (elle, ou son nid si elle s'y est rangée) fait son son.
    for (let i = 0; i < 200 && await p.evaluate(`!!document.querySelector('.nuit')`); i++) await p.waitForTimeout(50);
    let stable = 0, ici = ''; for (let i = 0; i < 40 && stable < 4; i++) { await p.waitForTimeout(250); const a = await p.evaluate(`(() => { const r = document.querySelector('.pet').getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.top); })()`) as string; if (a === ici) stable++; else { stable = 0; ici = a; } }
    const c = await p.evaluate(`(() => { const r = document.querySelector('.pet').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`) as { x: number; y: number };
    assert.ok(c.x > 0 && c.x < 390 && c.y > 0 && c.y < 844, `le centre de la mascotte est dans l'écran : ${Math.round(c.x)},${Math.round(c.y)}`);
    const n0 = await p.evaluate('window.__sons') as number;
    await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(500);
    assert.ok((await p.evaluate('window.__sons') as number) - n0 > 0, 'le toucher fait son petit son');
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
});

// Relecture : quand le ciel dit une erreur (Odin ne répond pas, ou il faut se connecter), la mascotte reste visible
// au-dessus de sa boîte, comme avant le lot (seul le ciel de démarrage, qui attend Odin, la cache).
for (const largeur of [390, 1280] as const) {
  test(`${largeur} px, Odin en erreur : la boîte du ciel le dit, la mascotte reste visible au-dessus, la page garde la largeur de l'écran`, { skip: sansNav, timeout: 60_000 }, async () => {
    const doigt = largeur < 500;
    const ctx = await nav.newContext({ viewport: { width: largeur, height: doigt ? 844 : 900 }, deviceScaleFactor: 1, hasTouch: doigt, isMobile: doigt, colorScheme: 'dark' });
    try {
      const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]);
      await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); } catch { /* rien */ }`);
      const p = await ctx.newPage(), erreurs: string[] = [];
      p.on('pageerror', (e: unknown) => erreurs.push(String(e)));
      if (process.env.MAISON_JS) { const js = readFileSync(process.env.MAISON_JS); await p.route(/\/maison\.js$/, (r: any) => r.fulfill({ contentType: 'text/javascript', body: js })); }
      await p.route(/\/api\/maison\/etat/, (r: any) => r.fulfill({ status: 503, json: { ok: false, error: 'en panne pour l\'essai' } }));
      await p.goto(v.url + '/maison', { waitUntil: 'domcontentloaded' });
      for (let i = 0; i < 200 && !(await p.evaluate(`!!document.querySelector('.nuit .boite')`)); i++) await p.waitForTimeout(50);
      await p.waitForTimeout(800);
      const e = await p.evaluate(`(() => { const w = document.querySelector('.pet'), r = w.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { boite: document.querySelector('.nuit .boite')?.textContent ?? '', visible: getComputedStyle(w).visibility !== 'hidden', dessus: Boolean(h && h.closest('.pet')), contenu: document.documentElement.scrollWidth }; })()`) as any;
      assert.match(e.boite, /Odin ne répond pas/);
      assert.equal(e.visible, true, 'la mascotte reste visible'); assert.equal(e.dessus, true, 'au-dessus de la boîte');
      assert.equal(e.contenu, largeur, 'la page garde la largeur de l\'écran');
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); }
  });
}
