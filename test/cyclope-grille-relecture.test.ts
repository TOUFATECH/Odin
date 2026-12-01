// Cyclope, onglet « Direct » : la grille rangée tient bon (relecture du lot « grille », 01/12). Dans un vrai navigateur
// et un vrai Odin d'essai, réseau coupé : deux dessins de « Direct » qui se croisent laissent UN minuteur qui rafraîchit
// encore les images ; « Terminé » sans réponse d'Odin garde le mode et le rangement à l'écran, et le dit ; la lecture du
// rangement sans réponse ne dit pas « réservé au propriétaire » ; deux fenêtres : le dernier « Terminé » gagne et le dit ;
// une souris relâchée hors de la fenêtre finit le geste ; la fenêtre qui perd le focus annule le geste ; changer
// d'onglet garde le mode, quitter l'appli en sort sans rien garder ; un nom de caméra avec du HTML reste du texte.
// Aucune vraie caméra : l'image est fabriquée par l'essai. Sans Playwright sur la machine, l'essai est ignoré.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import net from 'node:net';
import tls from 'node:tls';
import dgram from 'node:dgram';
import { after, before, describe, test } from 'node:test';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { valhallaOf } from '../src/valhalla/odin.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const document: any, window: any;
type HTMLElement = any; declare const CSSStyleSheet: any;
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<any> } }; } catch { return undefined; } })();
const sans = pw ? false : 'Playwright n\'est pas installé sur cette machine';
const HTML = '<b>Cour</b> & "x"';
const CAMS = ['Portail', 'Jardin', 'Garage', HTML];
const IMG = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#3b4652"/></svg>';
let nav: any, od: VraiOdin | undefined; const tt = new T();
const local = (h: unknown) => h === undefined || h === null || h === '' || /^(127\.\d+\.\d+\.\d+|::1|localhost|::ffff:127\.\d+\.\d+\.\d+)$/i.test(String(h));
const hoteDe = (a: unknown[]) => { const o = (Array.isArray(a[0]) ? a[0][0] : a[0]) as { host?: string; path?: string } | undefined; if (o && typeof o === 'object') return o.path ? 'localhost' : o.host; return typeof a[1] === 'string' ? a[1] : undefined; };
const couper = () => {
  const netConnect = net.Socket.prototype.connect, tlsConnect = tls.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...a: unknown[]) { const h = hoteDe(a); if (!local(h)) { process.nextTick(() => this.destroy(new Error('réseau coupé par l\'essai'))); return this; } return (netConnect as (...x: unknown[]) => net.Socket).apply(this, a); } as typeof net.Socket.prototype.connect;
  (tls as { connect: unknown }).connect = (...a: unknown[]) => { const h = hoteDe(a); if (!local(h)) { const s = new net.Socket(); process.nextTick(() => s.destroy(new Error('réseau coupé par l\'essai'))); return s; } return (tlsConnect as (...x: unknown[]) => unknown)(...a); };
  // L'UDP aussi (une recherche d'appareils du réseau, par diffusion) : rien ne part, l'envoi dit son échec.
  const udpSend = dgram.Socket.prototype.send;
  dgram.Socket.prototype.send = function (this: dgram.Socket, ...b: unknown[]) {
    let co: string | undefined; try { co = this.remoteAddress().address; } catch { co = undefined; }
    const adr = co ?? (b.length >= 5 && typeof b[4] === 'string' ? b[4] : typeof b[2] === 'string' ? b[2] : undefined);
    if (adr !== undefined && !local(adr)) { const cb = [...b].reverse().find((x) => typeof x === 'function') as ((e: Error) => void) | undefined; if (cb) process.nextTick(() => cb(new Error('réseau coupé par l\'essai'))); return; }
    return (udpSend as (...x: unknown[]) => void).apply(this, b);
  } as typeof dgram.Socket.prototype.send;
};
const attendre = async (p: any, f: () => unknown, ms = 20000): Promise<void> => { for (let t = 0; t < ms; t += 50) { if (await p.evaluate(f)) return; await p.waitForTimeout(50); } throw new Error(`toujours faux après ${ms} ms : ${String(f).slice(0, 90)}`); };
const ordre = (p: any): Promise<string[]> => p.evaluate(() => [...document.querySelectorAll('.cy-grid > .cy-tile')].map((n) => (n as HTMLElement).dataset.id));
const dit = (p: any): Promise<string> => p.evaluate(() => document.querySelector('.cy-dit')?.textContent ?? '');
const reglages = () => JSON.stringify(valhallaOf()!.ctx('himinbjorg').settings.grille ?? null);
const ACT = (u: URL) => u.pathname === '/api/valhalla/act';
const actionDe = (r: any): string => { try { return String(JSON.parse(r.request().postData() || '{}').action || ''); } catch { return ''; } };

async function ouvrir(p: any): Promise<void> {
  await p.goto(od!.url + '/'); await p.waitForSelector('#app:not([hidden])', { timeout: 30000 });
  await attendre(p, () => Boolean((window as any).OdinApps));
  await p.evaluate(() => { const s = new CSSStyleSheet(); s.replaceSync('#buddyRoam,.chat-buddy,.tip,.tour-bud{display:none!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; (window as any).OdinApps.app('himinbjorg'); });
  await attendre(p, () => document.querySelectorAll('.cy-grid > .cy-tile').length > 0);
}
async function contexte(): Promise<{ c: any; p: any; erreurs: string[]; images: { n: number } }> {
  const c = await nav.newContext({ viewport: { width: 1280, height: 1100 }, deviceScaleFactor: 1, locale: 'fr-FR' });
  const [n, ...v] = od!.session.split('=');
  await c.addCookies([{ name: n, value: v.join('='), url: od!.url, httpOnly: true, sameSite: 'Strict' }]);
  await c.addInitScript('try { localStorage.setItem(\'odin.tour\', \'done\'); } catch {}');
  const p = await c.newPage(), erreurs: string[] = [], images = { n: 0 };
  p.on('pageerror', (e: Error) => erreurs.push(e.message));
  await p.route((u: URL) => u.pathname === '/api/maison/camera', (r: any) => { images.n++; return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: IMG }); });
  return { c, p, erreurs, images };
}

describe('Cyclope : la grille rangée tient bon (relecture)', { skip: sans }, () => {
  before(async () => {
    couper(); nav = await pw!.chromium.launch(); od = await vraiOdin(tt, { compte: true });
    for (const nom of CAMS) assert.equal((await od.json('/api/valhalla/act', { module: 'himinbjorg', action: 'ajouter', input: { nom, adresse: 'rtsp://127.0.0.1:9/flux', mouvement: false } })).body.ok, true);
  });
  after(async () => { await nav?.close(); await tt.end(); });

  test('deux dessins de « Direct » qui se croisent : les images se rafraîchissent encore ; un nom avec du HTML reste du texte', async () => {
    const { c, p, erreurs, images } = await contexte();
    try {
      await ouvrir(p);
      // Le nom de caméra porteur de HTML : du texte, aucune balise posée.
      assert.equal(await p.evaluate((h: string) => [...document.querySelectorAll('.cy-cap > b')].some((b) => b.textContent === h), HTML), true);
      assert.equal(await p.evaluate(() => document.querySelectorAll('.cy-cap > b b').length), 0, 'aucune balise venue du nom');
      // La lecture du rangement ralentie : la page redessinée deux fois de suite (deux relectures rapprochées, comme
      // après une action puis une appli activée) fait deux dessins de « Direct » qui se croisent.
      let lectures = 0; const j: string[] = []; const t0 = Date.now();
      await p.route(ACT, async (r: any) => { j.push(`${Date.now() - t0} ${actionDe(r)}`); if (actionDe(r) === 'grille_lire') { lectures++; await new Promise((ok) => setTimeout(ok, 700)); } return r.continue(); });
      await p.evaluate(() => { (window as any).OdinApps.app('himinbjorg'); setTimeout(() => (window as any).OdinApps.app('himinbjorg'), 150); });
      await p.waitForTimeout(2000);
      assert.equal(lectures, 2, `deux lectures du rangement en même temps (deux dessins) : ${j.join(' · ')}`);
      await p.unroute(ACT);
      // Au bout de deux tours du minuteur (5 s), les images sont encore redemandées.
      await p.waitForTimeout(5600); const n0 = images.n; await p.waitForTimeout(5600);
      assert.ok(images.n > n0, `les images se rafraîchissent encore (${n0} puis ${images.n})`);
      assert.deepEqual(erreurs, []);
    } finally { await c.close(); }
  });

  test('« Terminé » sans réponse : le mode et le rangement restent, c\'est dit ; puis gardé ; la lecture sans réponse ne dit pas « réservé »', async () => {
    const { c, p, erreurs } = await contexte();
    try {
      await ouvrir(p);
      await p.getByRole('button', { name: 'Ranger', exact: true }).click();
      await p.locator('.cy-grid > .cy-tile .cy-grip').nth(0).focus(); await p.keyboard.press('ArrowRight');
      const voulu = await ordre(p);
      assert.deepEqual(voulu.slice(0, 2), ['Jardin', 'Portail']);
      await p.route(ACT, (r: any) => (actionDe(r).startsWith('grille_') ? r.abort('connectionrefused') : r.continue()));
      await p.getByRole('button', { name: 'Terminé', exact: true }).click();
      await attendre(p, () => /ne répond pas/.test(document.querySelector('.cy-dit')?.textContent ?? ''));
      assert.equal(await p.evaluate(() => document.querySelector('.cy-grid')!.classList.contains('rg')), true, 'toujours en mode « Ranger »');
      assert.deepEqual(await ordre(p), voulu, 'le rangement reste à l\'écran');
      assert.equal(reglages(), 'null', 'rien de gardé');
      // La lecture du rangement sans réponse (onglet rouvert) : « Ranger » désactivé, avec la vraie raison.
      // (l'appli rouverte relit le rangement : celui lu à la visite n'est plus gardé)
      await p.evaluate(() => { (window as any).OdinApps.app('himinbjorg'); });
      await attendre(p, () => document.querySelectorAll('.cy-grid > .cy-tile').length > 0 && Boolean(document.querySelector('#cy-rg-refus')));
      const raison = await p.evaluate(() => document.querySelector('#cy-rg-refus')?.textContent ?? '');
      assert.match(raison, /ne répond pas/); assert.doesNotMatch(raison, /réservé/i);
      await p.unroute(ACT);
      // Odin répond de nouveau : rouvrir « Direct » relit le rangement (rien n'était gardé pour la visite).
      await p.locator('#cy-tab-1').click(); await p.waitForTimeout(200); await p.locator('#cy-tab-0').click();
      await attendre(p, () => Boolean([...document.querySelectorAll('.cy-barre button')].find((b) => b.textContent === 'Ranger' && !b.disabled)));
      assert.deepEqual(erreurs, []);
    } finally { await c.close(); }
  });

  test('deux fenêtres : le dernier « Terminé » gagne et le dit', async () => {
    const A = await contexte(), B = await contexte();
    try {
      await ouvrir(A.p); await ouvrir(B.p);
      for (const x of [A.p, B.p]) await x.getByRole('button', { name: 'Ranger', exact: true }).click();
      await A.p.locator('.cy-grid > .cy-tile .cy-grip').nth(0).focus(); await A.p.keyboard.press('ArrowRight');
      await A.p.getByRole('button', { name: 'Terminé', exact: true }).click();
      await attendre(A.p, () => !document.querySelector('.cy-grid')!.classList.contains('rg'));
      assert.match(await dit(A.p), /^Rangement gardé\.$/, 'la première fenêtre : gardé, rien de plus');
      await B.p.locator('.cy-grid > .cy-tile .cy-grip').nth(3).focus(); await B.p.keyboard.press('ArrowLeft');
      const voulu = await ordre(B.p);
      await B.p.getByRole('button', { name: 'Terminé', exact: true }).click();
      await attendre(B.p, () => !document.querySelector('.cy-grid')!.classList.contains('rg'));
      assert.match(await dit(B.p), /remplace celui rangé entre-temps depuis une autre fenêtre/);
      assert.deepEqual((JSON.parse(reglages()) as Array<{ nom: string }>).map((x) => x.nom), voulu, 'le dernier « Terminé » gagne');
      await valhallaOf()!.act('himinbjorg', 'grille_remettre');
      assert.deepEqual([...A.erreurs, ...B.erreurs], []);
    } finally { await A.c.close(); await B.c.close(); }
  });

  test('souris relâchée hors de la fenêtre, fenêtre qui perd le focus, onglet changé, appli quittée', async () => {
    const { c, p, erreurs } = await contexte();
    try {
      await ouvrir(p);
      const avant = await ordre(p);
      await p.getByRole('button', { name: 'Ranger', exact: true }).click();
      const a = await p.locator('.cy-grid > .cy-tile').nth(0).boundingBox(), b = await p.locator('.cy-grid > .cy-tile').nth(2).boundingBox();
      // Relâchée hors de la fenêtre : le bouton n'est plus enfoncé au retour du pointeur, le geste finit (la copie part).
      await p.mouse.move(a.x + a.width / 2, a.y + 40); await p.mouse.down(); await p.mouse.move(b.x + b.width * 0.8, b.y + 40, { steps: 12 });
      await p.waitForTimeout(200); await p.mouse.move(b.x + b.width * 0.8 + 1, b.y + 41);
      assert.equal(await p.evaluate(() => Boolean(document.querySelector('.cy-ghost'))), true, 'tenue');
      await p.evaluate(() => window.dispatchEvent(new (window as any).PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0, clientX: 5, clientY: 5 })));
      await attendre(p, () => !document.querySelector('.cy-ghost') && !document.body.classList.contains('cy-glisse'));
      await p.mouse.up();
      const apres = await ordre(p);
      assert.notDeepEqual(apres, avant, 'le déplacement vu reste (rien de gardé avant « Terminé »)');
      // La fenêtre perd le focus pendant un geste : l'ordre d'avant le geste revient.
      const d = await p.locator('.cy-grid > .cy-tile').nth(0).boundingBox(), e = await p.locator('.cy-grid > .cy-tile').nth(2).boundingBox();
      await p.mouse.move(d.x + d.width / 2, d.y + 40); await p.mouse.down(); await p.mouse.move(e.x + e.width * 0.8, e.y + 40, { steps: 12 });
      await p.waitForTimeout(200); await p.mouse.move(e.x + e.width * 0.8 + 1, e.y + 41);
      await p.evaluate(() => window.dispatchEvent(new (window as any).Event('blur')));
      await attendre(p, () => !document.querySelector('.cy-ghost'));
      await p.mouse.up();
      assert.deepEqual(await ordre(p), apres, 'focus perdu : le geste est annulé');
      assert.match(await dit(p), /Geste annulé/);
      // Un autre onglet puis « Direct » : toujours en mode, avec ce qui est rangé et pas encore gardé.
      await p.locator('#cy-tab-3').click(); await attendre(p, () => !document.querySelector('.cy-grid'));
      await p.locator('#cy-tab-0').click(); await attendre(p, () => Boolean(document.querySelector('.cy-grid')));
      assert.equal(await p.evaluate(() => document.querySelector('.cy-grid')!.classList.contains('rg')), true, 'le mode reste');
      assert.deepEqual(await ordre(p), apres, 'le rangement pas encore gardé reste');
      // Quitter l'appli puis revenir : sorti du mode, rien de gardé, l'ordre gardé revient.
      await p.evaluate(() => (window as any).OdinApps.app('saga')); await p.waitForTimeout(800);
      await p.evaluate(() => (window as any).OdinApps.app('himinbjorg'));
      await attendre(p, () => document.querySelectorAll('.cy-grid > .cy-tile').length > 0 && !document.querySelector('.cy-grid')!.classList.contains('rg'));
      assert.deepEqual(await ordre(p), avant);
      assert.equal(reglages(), 'null');
      assert.equal(await p.evaluate(() => document.body.classList.contains('cy-glisse')), false);
      assert.deepEqual(erreurs, []);
    } finally { await c.close(); }
  });
});
