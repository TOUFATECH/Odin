// Talos, l'éditeur à nœuds (src/web/flows.js) : la barre flottante au bas du schéma (lot 61 de la maquette validée ;
// sa réponse du 30/11 : « Oui, en bas » — « la barre flottante au bas du schéma, avec le zoom à l'écran et au doigt »).
// Dans un vrai navigateur, à 390 et 1280 px, en clair, en sombre et dans le thème en verre, quand Playwright est là
// (NODE_PATH vers ses modules) : la barre est au bas du schéma, dans l'écran, ses six boutons font 44 px et se lisent ;
// « Cadrer » montre chaque bloc au-dessus d'elle ; − et + zooment ; au doigt, pincer zoome ; « Tester » lance le passage
// comme avant ; zoomer ne change rien à ce qui est enregistré. Valeurs neutres seulement.
// ODIN_CAPTURES=<dossier> : les captures d'écran y sont posées.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test, { after, before } from 'node:test';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { startDraupnir } from '../src/draupnir/odin.ts';

const FLOW = { name: 'Barre du bas', nodes: [
  { name: 'Lancer', type: 'déclencheur.manuel', params: {}, position: [60, 160] },
  { name: 'Si', type: 'logique.si', params: { valeur: '1', opérateur: 'égal', comparer: '1' }, position: [340, 160] },
  { name: 'Attendre', type: 'logique.attendre', params: { secondes: 0 }, position: [620, 60] },
  { name: 'Fin', type: 'logique.attendre', params: { secondes: 0 }, position: [620, 300] },
], connections: { Lancer: [[{ node: 'Si' }]], Si: [[{ node: 'Attendre' }], [{ node: 'Fin' }]] } };

interface Page {
  goto(u: string): Promise<unknown>; waitForSelector(s: string, o?: { timeout?: number }): Promise<unknown>; waitForTimeout(ms: number): Promise<void>;
  waitForFunction(f: () => boolean, a?: unknown, o?: { timeout?: number }): Promise<unknown>;
  evaluate<R, A = unknown>(f: (a: A) => R, a?: A): Promise<R>; click(s: string): Promise<void>; focus(s: string): Promise<void>;
  keyboard: { press(k: string): Promise<void>; down(k: string): Promise<void>; up(k: string): Promise<void> };
  mouse: { move(x: number, y: number): Promise<void>; wheel(dx: number, dy: number): Promise<void> }; on(ev: string, f: (x: { method?(): string; url?(): string } & Record<string, unknown>) => void): void;
  screenshot(o: { path: string; fullPage?: boolean }): Promise<unknown>; tap?(s: string): Promise<void>;
}
interface Ctx { newPage(): Promise<Page>; addCookies(c: unknown[]): Promise<void>; addInitScript(s: string): Promise<void>; newCDPSession(p: Page): Promise<{ send(m: string, o: unknown): Promise<unknown> }>; close(): Promise<void> }
interface Navigateur { newContext(o: Record<string, unknown>): Promise<Ctx>; close(): Promise<void> }

// (le code passé à page.evaluate tourne dans la page : ses noms viennent du navigateur)
declare const document: any, window: any, innerWidth: number;
declare function getComputedStyle(n: unknown): any;
type Element = any; type HTMLElement = any;

const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } }; } catch { return undefined; } })();
const sans = pw ? false : 'Playwright n\'est pas installé sur cette machine';
const CAPTURES = process.env.ODIN_CAPTURES;
const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn };
let od: VraiOdin, nav: Navigateur, idFlux = '';
before(async () => {
  if (!pw) return;
  for (const k of ['log', 'error', 'warn'] as const) console[k] = () => {};
  od = await vraiOdin(tt, { compte: true });
  tt.onEnd(startDraupnir(od.o, async () => undefined));
  const r = await od.json('/api/draupnir/save', { flow: { name: FLOW.name, active: false, nodes: FLOW.nodes, connections: FLOW.connections } });
  idFlux = String((r.body.flow as { id?: string } | undefined)?.id ?? '');
  assert.ok(idFlux, JSON.stringify(r.body));
  nav = await pw.chromium.launch();
});
after(async () => { await nav?.close(); await tt.end(); Object.assign(console, orig); });

const places = async () => {
  const r = await od.json(`/api/draupnir/flow?id=${encodeURIComponent(idFlux)}`);
  return ((r.body.flow as { nodes: Array<{ name: string; position: number[] }> }).nodes).map((n) => [n.name, n.position]);
};

for (const apparence of ['clair', 'sombre', 'verre'] as const) for (const largeur of [390, 1280]) {
  test(`navigateur, ${largeur} px, ${apparence} : la barre au bas du schéma, six boutons de 44 px lisibles ; « Cadrer » au-dessus d'elle ; zoom à l'écran${largeur < 500 ? ' et au doigt' : ''} ; « Tester »`, { skip: sans }, async () => {
    const doigt = largeur < 500;
    await od.json('/api/valhalla/act', { module: 'apparence', action: 'theme', input: { theme: apparence === 'verre' ? 'h-verre' : 'valhalla' } });
    const ctx = await nav.newContext({ viewport: { width: largeur, height: doigt ? 844 : 900 }, hasTouch: doigt, isMobile: doigt, colorScheme: apparence === 'clair' ? 'light' : 'dark' });
    try {
      const [n, ...v] = od.session.split('='); await ctx.addCookies([{ name: n, value: v.join('='), url: od.url, httpOnly: true, sameSite: 'Strict' }]);
      await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done');${apparence === 'verre' ? '' : ` localStorage.setItem('odin.theme', ${JSON.stringify(apparence)});`} } catch {}`);
      const page = await ctx.newPage(), erreurs: string[] = [], envois: string[] = [];
      page.on('pageerror', (e) => erreurs.push(String(e)));
      page.on('request', (r) => { if (r.method?.() === 'POST') envois.push(String(r.url?.()).replace(od.url, '')); });
      await page.goto(od.url + '/'); await page.waitForSelector('#app:not([hidden])', { timeout: 30000 });
      if (apparence === 'verre') await page.waitForFunction(() => (document.documentElement.dataset.odinTheme || '') === 'h-verre', undefined, { timeout: 15000 });
      await page.evaluate(async (id: string) => { (window as any).OdinShow('flows'); await (window as any).OdinFlows.edit(id); }, idFlux);
      await page.waitForSelector('#drCanvas .dr-node', { timeout: 20000 }); await page.waitForTimeout(500);
      await page.evaluate(() => document.querySelector('#drCanvas')!.scrollIntoView({ block: 'start' }));
      const avant = await places();
      const mesure = () => page.evaluate(() => {
        const r = (e: Element) => e.getBoundingClientRect();
        const lum = (c: string) => { const x = (c.match(/[\d.]+/g) ?? []).map(Number); const f = (u: number) => { u /= 255; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; }; return { l: 0.2126 * f(x[0]) + 0.7152 * f(x[1]) + 0.0722 * f(x[2]), a: x.length > 3 ? x[3] : 1 }; };
        const fondDe = (n: Element) => { for (let e: Element | null = n; e; e = e.parentElement) { const b = lum(getComputedStyle(e).backgroundColor); if (b.a > 0.5) return b.l; } return lum(getComputedStyle(document.body).backgroundColor).l; };
        const c = r(document.querySelector('#drCanvas')!), bas = document.querySelector('.dr-bas')!, b = r(bas);
        const boutons = [...bas.querySelectorAll('button')].map((x) => { const q = r(x), t = lum(getComputedStyle(x).color).l, f = fondDe(x); return { t: (x.textContent ?? '').trim(), w: Math.round(q.width), h: Math.round(q.height), dedans: q.left >= 0 && q.right <= innerWidth, contraste: Math.round(((Math.max(t, f) + 0.05) / (Math.min(t, f) + 0.05)) * 10) / 10 }; });
        const blocs = [...document.querySelectorAll('#drCanvas .dr-node')].map((x) => { const q = r(x.querySelector('.dr-rond') ?? x), nm = r(x.querySelector('.dr-nom') ?? x); return { n: (x.querySelector('.dr-nom')?.textContent ?? ''), dessus: nm.bottom <= b.top + 0.5 && q.bottom <= b.top + 0.5, dans: q.left >= c.left - 0.5 && q.right <= c.right + 0.5 && q.top >= c.top - 0.5 }; });
        return { bas: { gauche: b.left - c.left, droite: c.right - b.right, dessous: c.bottom - b.bottom, haut: b.height }, boutons, blocs, zoom: (document.querySelector('#drCanvas .dr-world') as HTMLElement).style.transform, deborde: document.documentElement.scrollWidth > innerWidth + 1, role: bas.getAttribute('role') };
      });
      // Cadrer (bouton) : chaque bloc au-dessus de la barre.
      await page.click('#drCadrer'); await page.waitForTimeout(200);
      const m = await mesure();
      if (CAPTURES) { mkdirSync(CAPTURES, { recursive: true }); await page.screenshot({ path: `${CAPTURES}/barre-${largeur}-${apparence}-1-cadre.png` }); }
      assert.equal(m.role, 'toolbar');
      assert.deepEqual(m.boutons.map((x) => x.t), ['Tester', 'Enregistrer', 'Annuler', 'Refaire', '−', '+', 'Cadrer']);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('#v-flows button')].filter((x: Element) => (x.textContent ?? '').trim() === 'Enregistrer').length), 1, 'un seul « Enregistrer » (en bas)');
      assert.equal(await page.evaluate(() => { const b = document.querySelector('.dr-bas').getBoundingClientRect(); return Math.round(b.height); }) <= 60, true, 'la barre tient en une ligne');
      for (const x of m.boutons) { assert.ok(x.w >= 44 && x.h >= 44, `${x.t} : ${x.w} × ${x.h}`); assert.ok(x.dedans, `${x.t} dans l'écran`); }
      for (const x of m.boutons.filter((y) => y.t !== 'Tester' && y.t !== 'Annuler' && y.t !== 'Refaire')) assert.ok(x.contraste >= 4.5, `${x.t} se lit (${x.contraste})`);
      assert.ok(m.bas.dessous >= 6 && m.bas.dessous <= 16, `au bas du schéma (${m.bas.dessous} px)`);
      assert.ok(Math.abs(m.bas.gauche - m.bas.droite) < 2, `centrée (${m.bas.gauche} / ${m.bas.droite})`);
      assert.ok(m.blocs.length === 4 && m.blocs.every((x) => x.dessus && x.dans), `« Cadrer » : chaque bloc au-dessus de la barre ${JSON.stringify(m.blocs)}`);
      assert.equal(m.deborde, false, 'rien ne déborde');
      // − et + (boutons), puis la touche 0 : retour au cadrage.
      await page.click('#drZoomPlus'); await page.waitForTimeout(100);
      const z1 = (await mesure()).zoom; assert.notEqual(z1, m.zoom, '« + » zoome');
      await page.click('#drZoomMoins'); await page.click('#drZoomMoins'); await page.waitForTimeout(100);
      assert.notEqual((await mesure()).zoom, z1, '« − » dézoome');
      await page.focus('#drCadrer'); await page.keyboard.press('0'); await page.waitForTimeout(100);
      assert.equal((await mesure()).zoom, m.zoom, 'la touche 0 cadre comme le bouton');
      // La molette (sa réponse du 30/11 : « Déplacer le schéma ») : seule, elle déplace sans zoomer ; Ctrl + molette zoome.
      {
        const cv = await page.evaluate(() => { const q = document.querySelector('#drCanvas')!.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 3, haut: window.scrollY }; });
        const echelle = (z: string) => Number(/scale\(([\d.]+)\)/.exec(z)?.[1]);
        const z0 = (await mesure()).zoom;
        await page.mouse.move(cv.x, cv.y); await page.mouse.wheel(0, 120); await page.waitForTimeout(150);
        const z2 = (await mesure()).zoom;
        assert.notEqual(z2, z0, 'la molette déplace le schéma'); assert.equal(echelle(z2), echelle(z0), 'sans zoomer');
        assert.equal(await page.evaluate(() => window.scrollY), cv.haut, 'la page ne défile pas à sa place');
        await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control'); await page.waitForTimeout(150);
        assert.ok(echelle((await mesure()).zoom) > echelle(z2), 'Ctrl + molette zoome');
        await page.keyboard.press('0'); await page.waitForTimeout(100);
      }
      // Au doigt : pincer (deux doigts qui s'écartent) zoome.
      if (doigt) {
        const cdp = await ctx.newCDPSession(page);
        const cv = await page.evaluate(() => { const q = document.querySelector('#drCanvas')!.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + 60 }; });
        const pt = (dx: number, id: number) => ({ x: cv.x + dx, y: cv.y, id });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(-30, 1), pt(30, 2)] });
        for (const d of [45, 60, 80, 100]) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(-d, 1), pt(d, 2)] }); await page.waitForTimeout(30); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(200);
        const k0 = Number(/scale\(([\d.]+)\)/.exec(m.zoom)?.[1]), k1 = Number(/scale\(([\d.]+)\)/.exec((await mesure()).zoom)?.[1]);
        assert.ok(k1 > k0 * 1.5, `pincer rapproche (${k0} → ${k1})`);
        if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/barre-${largeur}-${apparence}-2-pince.png` });
        assert.equal(await page.evaluate(() => Boolean(document.querySelector('.dr-choix, .dr-fil-menu'))), false, 'pincer n\'ouvre rien');
      }
      assert.deepEqual(envois.filter((u) => u.startsWith('/api/draupnir')), [], 'zoomer, cadrer, pincer : rien n\'est envoyé');
      assert.deepEqual(await places(), avant, 'rien d\'enregistré n\'a bougé');
      // « Enregistrer » (en bas, à droite de « Tester ») : il enregistre, et « Enregistré » se voit.
      await page.click('#drEnregistrer');
      await page.waitForFunction(() => /Enregistré/.test(document.querySelector('#drSt')?.textContent ?? ''), undefined, { timeout: 20000 });
      assert.deepEqual(envois.filter((u) => u.startsWith('/api/draupnir/')), ['/api/draupnir/save'], 'un enregistrement, rien de lancé');
      // (vraiment à l'écran : le point au milieu du message est le message lui-même, pas l'en-tête posé dessus)
      const st = await page.evaluate(() => [...document.querySelectorAll('#drSt, .dr-bas-st')].map((e: Element) => { const q = e.getBoundingClientRect(); const x = q.left + q.width / 2, y = q.top + q.height / 2; const t = y > 0 && y < window.innerHeight && q.width > 0 ? document.elementFromPoint(x, y) : null; return { c: e.className || e.id, vu: Boolean(t && (t === e || e.contains(t) || (!e.hidden && e.classList.contains('dr-bas-st') && t.closest('.dr-plan')))), texte: e.textContent }; }));
      assert.ok(st.some((x: { vu: boolean; texte: string }) => x.vu && /Enregistré/.test(x.texte)), `« Enregistré » se voit à l'écran ${JSON.stringify(st)}`);
      if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/barre-${largeur}-${apparence}-2b-enregistre.png` });
      envois.length = 0;
      // « Tester » : il enregistre, puis lance le passage, comme avant.
      await page.click('.dr-bas .dr-tester');
      await page.waitForFunction(() => /succès|erreur/.test(document.querySelector('#drSt')?.textContent ?? ''), undefined, { timeout: 20000 });
      assert.deepEqual(envois.filter((u) => u.startsWith('/api/draupnir/save') || u.startsWith('/api/draupnir/run')), ['/api/draupnir/save', '/api/draupnir/run']);
      if (CAPTURES) await page.screenshot({ path: `${CAPTURES}/barre-${largeur}-${apparence}-3-teste.png` });
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); }
  });
}
