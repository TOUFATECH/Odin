// L'écran de la maison : quand l'appareil demande moins d'animations, la mascotte ne reste pas posée sur une commande.
// Vu par le relecteur de la page Énergie (lot maison-energie) : la boucle qui la replace s'arrêtait tout de suite
// (« || reduce || … return »), sur toutes les sections. Elle se replace maintenant sans animation dès que du contenu est
// sous elle ; la promenade, elle, reste coupée. L'essai pose une carte sous elle (comme un redessin) et attend.
// MAISON_JS (variable, essais du lot seulement) : sert ce fichier à la place de src/web/maison.js (pour voir l'essai
// rouge sur la version d'avant).
// Sans Playwright sur la machine, il est ignoré (il le dit).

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

const ICI = `(() => { const w = document.querySelector('.pet'); if (!w) return null; const r = w.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), s: Math.round(r.width) }; })()`;
for (const largeur of [1280, 390] as const) {
  test(`${largeur} px, moins d'animations : une carte arrive sous la mascotte, elle se replace (sans glisser) ; la promenade reste coupée`, { skip: sansNav, timeout: 90_000 }, async () => {
    const doigt = largeur < 500;
    const ctx = await nav.newContext({ viewport: { width: largeur, height: doigt ? 844 : 900 }, hasTouch: doigt, isMobile: doigt, reducedMotion: 'reduce' });
    try {
      const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]);
      await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); } catch { /* rien */ }`);
      const p = await ctx.newPage(), erreurs: string[] = [];
      p.on('pageerror', (e: unknown) => erreurs.push(String(e)));
      if (process.env.MAISON_JS) { const js = readFileSync(process.env.MAISON_JS); await p.route(/\/maison\.js$/, (r: any) => r.fulfill({ contentType: 'text/javascript', body: js })); }
      await p.goto(v.url + '/maison'); await p.waitForSelector('#maison-grille', { state: 'attached', timeout: 30000 });
      // Posée : immobile une seconde.
      let ici: any = null; for (let i = 0, stable = 0; i < 60 && stable < 4; i++) { await p.waitForTimeout(250); const a = await p.evaluate(ICI); if (a && JSON.stringify(a) === JSON.stringify(ici)) stable++; else { stable = 0; ici = a; } }
      assert.ok(ici, 'la mascotte est là');
      // Son bonjour (une bulle) arrive juste après la réponse d'Odin : on le ferme (un message ouvert la retient à sa place,
      // avec ou sans animations).
      for (let i = 0; i < 60 && !(await p.evaluate(`!!document.querySelector('.bubble')`)); i++) await p.waitForTimeout(50);
      await p.evaluate(`document.querySelector('.bubble .x')?.click()`); await p.waitForTimeout(600);
      // Une carte qui arrive sous elle (comme un redessin de l'écran), avec un bouton.
      await p.evaluate(`(() => { const r = document.querySelector('.pet').getBoundingClientRect(); const c = document.createElement('div'); c.className = 'card essai-dessous'; Object.assign(c.style, { position: 'fixed', left: (r.left - 20) + 'px', top: (r.top - 20) + 'px', width: (r.width + 40) + 'px', height: (r.height + 40) + 'px', zIndex: 10 }); c.append(Object.assign(document.createElement('button'), { textContent: 'Une commande' })); document.body.append(c); })()`);
      let parti = false;
      for (let i = 0; i < 120 && !parti; i++) {
        await p.waitForTimeout(100);
        parti = await p.evaluate(`(() => { const w = document.querySelector('.pet'), c = document.querySelector('.essai-dessous'); if (w.classList.contains('au-nid')) return true; const a = w.getBoundingClientRect(), b = c.getBoundingClientRect(); return a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom; })()`) as boolean;
      }
      assert.equal(parti, true, 'elle quitte la carte (ou rentre dans son nid) en moins de 12 secondes');
      // Sans glisser : la feuille de style coupe le mouvement.
      assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('.pet')).transitionDuration.split(',').every((d) => parseFloat(d) === 0)`), true, 'aucune transition');
      // Plus rien ne la fait bouger seule : 14 secondes sans promenade.
      const posee = await p.evaluate(ICI);
      await p.evaluate(`document.querySelector('.essai-dessous').remove()`);
      await p.waitForTimeout(14_000);
      assert.deepEqual(await p.evaluate(ICI), posee, 'pas de promenade');
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); }
  });
}
