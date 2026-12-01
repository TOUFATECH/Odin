// Odin et le contenu qui arrive juste après lui. En entrant dans une page, Odin s'efface, attend qu'elle soit posée,
// puis ressort à une place libre. Si le contenu de la page arrive juste APRÈS (une liste qui finit de se charger) et
// met un bouton sous lui, il doit repartir dès que la page est de nouveau posée, en moins d'une seconde.
// Avant, il restait 2 à 3 secondes sur le bouton (vu une fois sur dix en ouvrant une appli dont la liste se charge
// après la page), pour deux raisons, chacune essayée ici :
//  - le bouton arrive dans la même milliseconde que sa recherche de place : il ne voyait pas que la page avait changé ;
//  - sa carte de la page, gardée 400 ms, datait d'avant l'arrivée du bouton : il se croyait encore à une place libre.
// Un vrai navigateur et un vrai Odin d'essai ; sans Playwright sur la machine, l'essai est ignoré (il le dit).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { sousOdin } from './banc/homogene.ts';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

interface Page { goto(u: string): Promise<unknown>; waitForSelector(s: string, o?: Record<string, unknown>): Promise<unknown>; evaluate<R = unknown>(js: string): Promise<R>; waitForTimeout(ms: number): Promise<void>; on(ev: string, f: (e: Error) => void): void }
interface Contexte { newPage(): Promise<Page>; addCookies(c: unknown[]): Promise<void>; addInitScript(js: string): Promise<void>; close(): Promise<void> }
interface Navigateur { newContext(o: Record<string, unknown>): Promise<Contexte>; close(): Promise<void> }
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Navigateur> } }; } catch { return undefined; } })();
const sans = pw ? false : 'Playwright n\'est pas installé sur cette machine';
let nav: Navigateur | undefined, od: VraiOdin | undefined; const tt = new T();
before(async () => { if (!pw) return; nav = await pw.chromium.launch(); od = await vraiOdin(tt, { compte: true }); });
after(async () => { await nav?.close(); await tt.end(); });

interface Piege { pose: number; odin: number[] | null; bouton: number[] | null }
/** Attend qu'une expression de la page soit vraie (relue toutes les 50 ms : la page interdit d'évaluer du texte chez elle). */
const attendre = async (p: Page, js: string, ms = 20000): Promise<void> => { for (let t = 0; t < ms; t += 50) { if (await p.evaluate<boolean>(js)) return; await p.waitForTimeout(50); } throw new Error(`toujours faux après ${ms} ms : ${js.slice(0, 90)}`); };
/** Odin est à l'écran, à sa place (ni caché, ni effacé, ni en marche). */
const POSE = `(() => { const o = document.querySelector('#buddyRoam'); return !!o && !o.hidden && !o.classList.contains('slip') && !window.OdinCompanion.etat().marche; })()`;
/** Dans la page : ajoute un bouton à la page affichée, sous la moitié basse du carré d'Odin, et note où et quand. */
const BOUTON = `((o, P) => {
  const v = document.querySelector('.view.on'), r = o.getBoundingClientRect(), b = document.createElement('button');
  b.type = 'button'; b.id = 'piege'; b.textContent = 'Piège';
  b.style.cssText = 'position:fixed;z-index:1;left:' + Math.round(r.left - 30) + 'px;top:' + Math.round(r.top + r.height / 2) + 'px;width:' + Math.round(r.width + 60) + 'px;height:' + Math.round(r.height) + 'px';
  v.append(b);
  const q = b.getBoundingClientRect();
  P.odin = [r.left, r.top, r.right, r.bottom].map(Math.round); P.bouton = [q.left, q.top, q.right, q.bottom].map(Math.round); P.pose = Date.now();
})`;

/** Ouvre Odin à 1280 px, attend qu'il soit posé sur l'accueil ; `f` reçoit la page. */
async function avecPage(f: (p: Page) => Promise<void>): Promise<void> {
  const ctx = await nav!.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale: 'fr-FR' });
  try {
    const [n, ...v] = od!.session.split('=');
    await ctx.addCookies([{ name: n, value: v.join('='), url: od!.url, httpOnly: true, sameSite: 'Strict' }]);
    await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); } catch {}`);
    const p = await ctx.newPage(); const erreurs: string[] = []; p.on('pageerror', (e) => erreurs.push(e.message));
    await p.goto(od!.url + '/'); await p.waitForSelector('#app:not([hidden])', { timeout: 30000 });
    await attendre(p, '!!window.OdinApps && !!window.OdinCompanion');
    await attendre(p, POSE); await p.waitForTimeout(600);
    await f(p);
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
}
/** 1,3 s après l'arrivée du bouton (la page est posée depuis plus d'une seconde : le moment où l'essai commun mesure), Odin n'est plus dessus. */
async function plusDessus(p: Page): Promise<void> {
  const P = await p.evaluate<Piege>('window.__piege');
  // Le piège est bien sous lui (sinon l'essai ne prouverait rien).
  const [ol, ot, odr, ob] = P.odin!, [bl, bt, br, bb] = P.bouton!;
  assert.ok(bl < odr && br > ol && bt < ob && bb > ot, `le bouton ${JSON.stringify(P.bouton)} est sous Odin ${JSON.stringify(P.odin)}`);
  await p.waitForTimeout(Math.max(0, 1300 - (await p.evaluate<number>('Date.now() - window.__piege.pose'))));
  const o = await sousOdin(p);
  assert.ok(o.visible, 'Odin est à l\'écran (il a trouvé une autre place)');
  assert.deepEqual(o.commandes.filter((c) => c.includes('piege')), [], `Odin est encore sur le bouton (${JSON.stringify(o.boite)})`);
}

test('un bouton arrive sous Odin au moment où il se place sur la page d\'une appli : une seconde plus tard, il n\'est plus dessus', { skip: sans, timeout: 120_000 }, async () => {
  await avecPage(async (p) => {
    // Le piège attend qu'Odin ressorte à sa place sur la page de l'appli (il perd sa classe `slip`) et pose le bouton
    // dans la même tâche : la page change dans la milliseconde où il vient de chercher sa place.
    await p.evaluate(`(() => {
      const o = document.querySelector('#buddyRoam'), P = window.__piege = { pose: 0, odin: null, bouton: null };
      const obs = new MutationObserver(() => {
        const v = document.querySelector('.view.on');
        if (P.pose || !v || v.id !== 'v-app' || o.hidden || o.classList.contains('slip')) return;
        obs.disconnect(); ${BOUTON}(o, P);
      });
      obs.observe(o, { attributes: true, attributeFilter: ['class', 'hidden'] });
    })()`);
    await p.evaluate(`window.OdinApps.app('saga')`);
    await attendre(p, 'window.__piege.pose > 0');
    await plusDessus(p);
  });
});

test('un bouton arrive sous Odin juste après qu\'il a regardé la page (sa carte est toute fraîche) : une seconde plus tard, il n\'est plus dessus', { skip: sans, timeout: 120_000 }, async () => {
  await avecPage(async (p) => {
    await p.evaluate(`window.OdinApps.app('saga')`);
    await attendre(p, `document.querySelector('.view.on')?.id === 'v-app' && ${POSE}`);
    await p.waitForTimeout(1500);
    // Lui demander d'aller là où il est déjà lui fait regarder la page (il refait sa carte) sans le déplacer. On le
    // fait une première fois (s'il préfère une place voisine, il y va), puis, sa carte oubliée (plus de 400 ms), une
    // seconde fois suivie du bouton dans la même tâche : sa carte date alors d'un instant AVANT le bouton.
    const ICI = `(() => { const o = document.querySelector('#buddyRoam'), r = o.getBoundingClientRect(); window.OdinCompanion.go(r.left + r.width / 2, r.top + r.height / 2); })()`;
    let pose = false;
    for (let essai = 0; essai < 4 && !pose; essai++) {
      await p.evaluate(ICI); await p.waitForTimeout(700); await attendre(p, POSE); await p.waitForTimeout(500);
      pose = await p.evaluate<boolean>(`(() => {
        const o = document.querySelector('#buddyRoam'), r = o.getBoundingClientRect(), P = window.__piege = { pose: 0, odin: null, bouton: null };
        window.OdinCompanion.go(r.left + r.width / 2, r.top + r.height / 2);
        if (window.OdinCompanion.etat().marche) return false; // il a préféré une autre place : on recommence
        ${BOUTON}(o, P); return true;
      })()`);
    }
    assert.ok(pose, 'Odin reste à sa place quand on lui demande d\'y aller');
    await plusDessus(p);
  });
});
