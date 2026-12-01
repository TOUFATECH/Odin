// L'en-tête de la page d'une appli, aux largeurs entre le téléphone et le grand écran (tablette, téléphone couché,
// petite fenêtre) : quand tout ne tient pas sur une ligne, le retour et les boutons restent ensemble sur la 1re ligne,
// « Exporter / partager » le dernier à droite, et le nom passe sur la 2e ligne. Avant, les boutons tombaient un par un
// sous la phrase de l'appli, à une hauteur différente pour chaque appli. `test/homogene.test.ts` mesure 1280 et 390 px.
// Un vrai navigateur et un vrai Odin d'essai ; sans Playwright sur la machine, l'essai est ignoré (il le dit).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

interface Page { goto(u: string): Promise<unknown>; waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>; waitForFunction(js: string, a?: unknown, o?: Record<string, unknown>): Promise<unknown>; evaluate<R = unknown>(js: string): Promise<R>; waitForTimeout(ms: number): Promise<void> }
interface Contexte { newPage(): Promise<Page>; addCookies(c: unknown[]): Promise<void>; addInitScript(js: string): Promise<void>; close(): Promise<void> }
interface Navigateur { newContext(o: Record<string, unknown>): Promise<Contexte>; close(): Promise<void> }
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } }; } catch { return undefined; } })();
const sans = pw ? false : 'Playwright n\'est pas installé sur cette machine';
let nav: Navigateur | undefined, od: VraiOdin | undefined; const tt = new T();
before(async () => { if (!pw) return; nav = await pw.chromium.launch(); od = await vraiOdin(tt, { compte: true }); });
after(async () => { await nav?.close(); await tt.end(); });

interface Mesure { retour: number[]; boutons: Array<[string, number, number, number]>; titre: number[] }
const MESURE = `(() => {
  const h = document.querySelector('#v-app .va-head'); if (!h) return null;
  const r = (e) => { const q = e.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)]; };
  return { retour: r(h.querySelector('.va-back')), titre: r(h.querySelector('h1')),
    boutons: [...h.querySelectorAll(':scope > .va-share')].map((b) => [b.classList.contains('va-exporter') ? 'exporter' : b.classList.contains('va-epingle') ? 'epingle' : 'autre', ...r(b).slice(0, 3)]) };
})()`;

test('en-tête d\'une appli à 701, 1024 et 1180 px et téléphone couché : retour et boutons sur une ligne, « Exporter / partager » le dernier, le nom dessous', { skip: sans, timeout: 180_000 }, async () => {
  const fautes: string[] = [];
  // Une appli essentielle (sans « Désactiver »), une qu'on peut désactiver, une avec sa propre page.
  const applis = ['saga', 'ullr', 'eir'];
  for (const [l, h] of [[701, 800], [1024, 768], [1180, 800], [844, 390]]) {
    const ctx = await nav!.newContext({ viewport: { width: l, height: h }, deviceScaleFactor: 1, locale: 'fr-FR', hasTouch: h < 500, isMobile: false });
    try {
      const [n, ...v] = od!.session.split('=');
      await ctx.addCookies([{ name: n, value: v.join('='), url: od!.url, httpOnly: true, sameSite: 'Strict' }]);
      await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); } catch {}`);
      const p = await ctx.newPage();
      await p.goto(od!.url + '/'); await p.waitForSelector('#app:not([hidden])', { timeout: 30000 });
      await p.waitForFunction('!!window.OdinApps', undefined, { timeout: 20000 });
      const finExport = new Set<number>();
      for (const id of applis) {
        await p.evaluate(`window.OdinApps.app(${JSON.stringify(id)})`);
        await p.waitForFunction(`!!document.querySelector('#v-app.on .va-head .va-exporter')`, undefined, { timeout: 15000 });
        await p.waitForTimeout(300);
        const m = await p.evaluate<Mesure | null>(MESURE); const ou = `${id} à ${l}×${h}`;
        if (!m) { fautes.push(`${ou} : pas d'en-tête`); continue; }
        for (const [k, , haut] of m.boutons) if (Math.abs(haut - m.retour[1]) > 2) fautes.push(`${ou} : « ${k} » n'est pas sur la ligne du retour (${haut} au lieu de ${m.retour[1]})`);
        const ex = m.boutons.find((b) => b[0] === 'exporter');
        if (!ex || Math.max(...m.boutons.map((b) => b[3])) !== ex[3]) fautes.push(`${ou} : « Exporter / partager » n'est pas le dernier à droite`);
        else finExport.add(ex[3]);
        if (m.titre[1] < m.retour[3]) fautes.push(`${ou} : le nom n'est pas sous la ligne des boutons`);
      }
      if (finExport.size > 1) fautes.push(`${l}×${h} : « Exporter / partager » ne finit pas au même endroit d'une appli à l'autre (${[...finExport].join(', ')})`);
    } finally { await ctx.close(); }
  }
  assert.deepEqual(fautes, []);
});
