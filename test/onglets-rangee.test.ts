// Genèse et Sphinx : la rangée d'onglets. Genèse (maquette validée « Systèmes » : une seule rangée qui défile). La page se relit toute
// seule toutes les 5 s sur « Odin te prévient » et « Installations » ; la rangée est alors redessinée. Ce qu'elle garde :
//  - une seule ligne, à l'ordinateur comme au téléphone ;
//  - le focus du clavier sur l'onglet où il était (sinon, à chaque relecture, il retombe en haut de la page) ;
//  - la position où on l'a fait défiler (elle ne revient pas toute seule sur l'onglet choisi) ;
//  - l'onglet qu'on choisit vient à l'écran.
// Un vrai navigateur et un vrai Odin d'essai ; sans Playwright sur la machine, l'essai est ignoré (il le dit).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

interface Page { goto(u: string): Promise<unknown>; waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>; waitForFunction(js: string, a?: unknown, o?: Record<string, unknown>): Promise<unknown>; evaluate<R = unknown>(js: string): Promise<R>; waitForTimeout(ms: number): Promise<void>; on(ev: string, f: (e: Error) => void): void }
interface Contexte { newPage(): Promise<Page>; addCookies(c: unknown[]): Promise<void>; addInitScript(js: string): Promise<void>; close(): Promise<void> }
interface Navigateur { newContext(o: Record<string, unknown>): Promise<Contexte>; close(): Promise<void> }
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } }; } catch { return undefined; } })();
const sans = pw ? false : 'Playwright n\'est pas installé sur cette machine';
let nav: Navigateur | undefined, od: VraiOdin | undefined; const tt = new T();
before(async () => { if (!pw) return; nav = await pw.chromium.launch(); od = await vraiOdin(tt, { compte: true }); });
after(async () => { await nav?.close(); await tt.end(); });

/** L'état de la rangée : position, défilement possible, lignes, onglet choisi (visible ?), onglet qui a le focus. */
const ETAT = `(() => {
  const t = document.querySelector('.tj-tabs'); if (!t) return null;
  const q = t.getBoundingClientRect(), vu = (b) => { const r = b.getBoundingClientRect(); return r.left >= q.left - 1 && r.right <= q.right + 1; };
  const s = t.querySelector('[aria-selected=true]'), a = document.activeElement;
  return { gauche: Math.round(t.scrollLeft), max: t.scrollWidth - t.clientWidth, lignes: new Set([...t.children].map((b) => Math.round(b.getBoundingClientRect().top))).size,
    choisi: s ? s.textContent : '', choisiVu: s ? vu(s) : false, focus: a && a.parentNode === t ? a.textContent : '' };
})()`;
const cliquer = (nom: string) => `[...document.querySelectorAll('.tj-tabs button')].find((b) => b.textContent === ${JSON.stringify(nom)}).click()`;

for (const largeur of [390, 1280]) {
  test(`Genèse ${largeur} px : une seule rangée ; la relecture garde le focus et la position ; l'onglet choisi vient à l'écran`, { skip: sans, timeout: 120_000 }, async () => {
    const tel = largeur < 500;
    const ctx = await nav!.newContext({ viewport: { width: largeur, height: tel ? 844 : 800 }, deviceScaleFactor: 1, locale: 'fr-FR', hasTouch: tel, isMobile: tel });
    try {
      const [n, ...v] = od!.session.split('=');
      await ctx.addCookies([{ name: n, value: v.join('='), url: od!.url, httpOnly: true, sameSite: 'Strict' }]);
      await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); } catch {}`);
      const p = await ctx.newPage(); const erreurs: string[] = []; p.on('pageerror', (e) => erreurs.push(e.message));
      await p.goto(od!.url + '/'); await p.waitForSelector('#app:not([hidden])', { timeout: 30000 });
      await p.waitForFunction('!!window.OdinApps', undefined, { timeout: 20000 });
      await p.evaluate(`window.OdinApps.app('thjalfi')`);
      await p.waitForSelector('.tj-tabs button', { timeout: 20000 });
      // « Installations » : un onglet qui se relit toutes les 5 s.
      await p.evaluate(cliquer('Installations')); await p.waitForTimeout(600);
      let e = await p.evaluate<{ gauche: number; max: number; lignes: number; choisi: string; choisiVu: boolean; focus: string }>(ETAT);
      assert.equal(e.lignes, 1, 'une seule rangée'); assert.equal(e.choisi, 'Installations'); assert.ok(e.choisiVu, 'l\'onglet choisi est à l\'écran');
      // Le focus sur un onglet (au clavier) : après une relecture, il y est toujours, et la rangée n'a pas bougé.
      await p.evaluate(`[...document.querySelectorAll('.tj-tabs button')].find((b) => b.textContent === 'Historique').focus()`);
      const avant = await p.evaluate<{ gauche: number; focus: string }>(ETAT);
      assert.equal(avant.focus, 'Historique');
      await p.waitForTimeout(5600);
      e = await p.evaluate(ETAT);
      assert.equal(e.focus, 'Historique', 'le focus reste sur l\'onglet après la relecture');
      assert.ok(Math.abs(e.gauche - avant.gauche) <= 1, `la rangée garde sa position (${avant.gauche} → ${e.gauche})`);
      if (e.max > 0) {
        // Défilée à la main jusqu'au début (l'onglet choisi n'est plus à l'écran) : la relecture ne la ramène pas.
        await p.evaluate(`document.activeElement.blur(); document.querySelector('.tj-tabs').scrollLeft = 0`);
        await p.waitForTimeout(5600);
        assert.equal((await p.evaluate<{ gauche: number }>(ETAT)).gauche, 0, 'pas de saut de la rangée à la relecture');
        // Choisir un onglet du bout : il vient à l'écran.
        await p.evaluate(cliquer('Tout')); await p.waitForTimeout(400);
        e = await p.evaluate(ETAT); assert.equal(e.choisi, 'Tout'); assert.ok(e.choisiVu, 'l\'onglet choisi vient à l\'écran');
      }
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); }
  });
}

// Sphinx (maquette validée « Réseau » : une seule rangée qui défile) : au clavier, les flèches changent d'onglet, et
// l'onglet choisi vient EN ENTIER à l'écran (le focus seul le laissait coupé au bord de la rangée).
test('Sphinx 390 px : une seule rangée ; aux flèches, l\'onglet choisi est entier à l\'écran', { skip: sans, timeout: 120_000 }, async () => {
  const ctx = await nav!.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'fr-FR', hasTouch: true, isMobile: true });
  try {
    const [n, ...v] = od!.session.split('=');
    await ctx.addCookies([{ name: n, value: v.join('='), url: od!.url, httpOnly: true, sameSite: 'Strict' }]);
    await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); } catch {}`);
    const p = await ctx.newPage() as Page & { keyboard: { press(k: string): Promise<void> } };
    await p.goto(od!.url + '/'); await p.waitForSelector('#app:not([hidden])', { timeout: 30000 });
    await p.waitForFunction('!!window.OdinApps', undefined, { timeout: 20000 });
    await p.evaluate(`window.OdinApps.app('vidarr')`);
    await p.waitForSelector('.sa-tabs .sa-tab', { timeout: 20000 });
    const etat = `(() => { const t = document.querySelector('.sa-tabs'), s = t.querySelector('[aria-selected=true]'), q = t.getBoundingClientRect(), r = s.getBoundingClientRect();
      return { choisi: s.textContent, entier: r.left >= q.left - 1 && r.right <= q.right + 1, lignes: new Set([...t.children].map((b) => Math.round(b.getBoundingClientRect().top))).size, defile: t.scrollWidth > t.clientWidth }; })()`;
    const d = await p.evaluate<{ lignes: number; defile: boolean }>(etat);
    assert.equal(d.lignes, 1, 'une seule rangée'); assert.ok(d.defile, 'à 390 px, la rangée défile');
    await p.evaluate(`document.querySelector('.sa-tabs [aria-selected=true]').focus()`);
    const n0 = await p.evaluate<number>(`document.querySelectorAll('.sa-tabs .sa-tab').length`), coupes: string[] = [];
    for (let i = 0; i < n0; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(500); const e = await p.evaluate<{ choisi: string; entier: boolean }>(etat); if (!e.entier) coupes.push(e.choisi); }
    assert.deepEqual(coupes, [], 'onglets choisis coupés au bord');
  } finally { await ctx.close(); }
});
