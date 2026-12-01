// Cyclope, onglet « Direct » : ranger la grille à l'écran, dans un vrai navigateur et un vrai Odin d'essai (sa demande
// du 01/12 : « je peux repositionner, les déplacer, les mettre en ordre, changer la taille »). Les mêmes gestes que
// l'accueil : le mode « Ranger » ; glisser à la souris ; au doigt après un appui long (un balayage fait défiler, ne
// déplace rien) ; tirer le coin ; au clavier sur la poignée (flèches, Maj + flèches), annoncé ; Échap annule ;
// « Terminé » garde (relu après rechargement) ; « Remettre comme avant ». Hors du mode, un appui ouvre la caméra en
// grand. Ranger ne redessine pas les tuiles (aucune image redemandée). Aucune vraie caméra : l'image est fabriquée
// par l'essai. Sans Playwright sur la machine, l'essai est ignoré (il le dit).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import net from 'node:net';
import tls from 'node:tls';
import { after, before, describe, test } from 'node:test';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { valhallaOf } from '../src/valhalla/odin.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
// Ce qui s'évalue dans la page (le navigateur) : déclaré ici seulement, sans changer les types de tout le dépôt.
declare const document: any, window: any, innerWidth: number;
type HTMLElement = any; type CSSStyleSheet = any; declare const CSSStyleSheet: any;
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<any> } }; } catch { return undefined; } })();
const sans = pw ? false : 'Playwright n\'est pas installé sur cette machine';
const CAMS = ['Portail', 'Jardin', 'Garage', 'Cave', 'Rue'];
const IMG = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#3b4652"/><text x="320" y="190" font-family="sans-serif" font-size="22" fill="#fff" text-anchor="middle">Image fabriquée (essai)</text></svg>';
let nav: any, od: VraiOdin | undefined; const tt = new T();
// Le réseau coupé pour l'Odin d'essai (ses autres applis sortiraient sinon : météo, test de la connexion) : seule la
// boucle de la machine répond (modèle : test/cyclope-lecture-serveur.test.ts).
const local = (h: unknown) => h === undefined || h === null || h === '' || /^(127\.\d+\.\d+\.\d+|::1|localhost|::ffff:127\.\d+\.\d+\.\d+)$/i.test(String(h));
const hoteDe = (a: unknown[]) => { const o = (Array.isArray(a[0]) ? a[0][0] : a[0]) as { host?: string; path?: string } | undefined; if (o && typeof o === 'object') return o.path ? 'localhost' : o.host; return typeof a[1] === 'string' ? a[1] : undefined; };
const sorties: string[] = [];
const couper = () => {
  const netConnect = net.Socket.prototype.connect, tlsConnect = tls.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...a: unknown[]) { const h = hoteDe(a); if (!local(h)) { sorties.push(String(h)); process.nextTick(() => this.destroy(new Error('réseau coupé par l\'essai'))); return this; } return (netConnect as (...x: unknown[]) => net.Socket).apply(this, a); } as typeof net.Socket.prototype.connect;
  (tls as { connect: unknown }).connect = (...a: unknown[]) => { const h = hoteDe(a); if (!local(h)) { sorties.push(String(h)); const s = new net.Socket(); process.nextTick(() => s.destroy(new Error('réseau coupé par l\'essai'))); return s; } return (tlsConnect as (...x: unknown[]) => unknown)(...a); };
};

/** Attend qu'une condition de la page soit vraie (relue toutes les 50 ms). */
const attendre = async (p: any, f: () => unknown, ms = 20000): Promise<void> => { for (let t = 0; t < ms; t += 50) { if (await p.evaluate(f)) return; await p.waitForTimeout(50); } throw new Error(`toujours faux après ${ms} ms : ${String(f).slice(0, 90)}`); };
const ordre = (p: any): Promise<string[]> => p.evaluate(() => [...document.querySelectorAll('.cy-grid > .cy-tile')].map((n) => (n as HTMLElement).dataset.id));
const tailles = (p: any): Promise<string[]> => p.evaluate(() => [...document.querySelectorAll('.cy-grid > .cy-tile')].map((n) => (n as HTMLElement).dataset.taille));
const dit = (p: any): Promise<string> => p.evaluate(() => document.querySelector('.cy-dit')?.textContent ?? '');
const boite = async (p: any, sel: string, i = 0) => { await p.locator(sel).nth(i).scrollIntoViewIfNeeded(); const b = await p.locator(sel).nth(i).boundingBox(); assert.ok(b, `${sel} #${i} à l'écran`); return b as { x: number; y: number; width: number; height: number }; };
const reglages = () => JSON.stringify(valhallaOf()!.ctx('himinbjorg').settings.grille ?? null);

/** Ouvre Cyclope sur « Direct » (la mascotte est cachée : elle peut se poser sur une tuile). */
async function ouvrir(p: any): Promise<void> {
  await p.goto(od!.url + '/'); await p.waitForSelector('#app:not([hidden])', { timeout: 30000 });
  await attendre(p, () => Boolean((window as any).OdinApps));
  await p.evaluate(() => { const s = new CSSStyleSheet(); s.replaceSync('#buddyRoam,.chat-buddy,.tip,.tour-bud{display:none!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; (window as any).OdinApps.app('himinbjorg'); });
  await attendre(p, () => document.querySelectorAll('.cy-grid > .cy-tile').length > 0 && !document.querySelector('.cy-grid > .cy-tile img') === false);
}
async function contexte(largeur: number, doigt: boolean): Promise<{ c: any; p: any; erreurs: string[]; images: { n: number } }> {
  const c = await nav.newContext({ viewport: { width: largeur, height: doigt ? 844 : 1400 }, deviceScaleFactor: 1, locale: 'fr-FR', hasTouch: doigt, isMobile: doigt });
  const [n, ...v] = od!.session.split('=');
  await c.addCookies([{ name: n, value: v.join('='), url: od!.url, httpOnly: true, sameSite: 'Strict' }]);
  await c.addInitScript('try { localStorage.setItem(\'odin.tour\', \'done\'); } catch {}');
  const p = await c.newPage(), erreurs: string[] = [], images = { n: 0 };
  p.on('pageerror', (e: Error) => erreurs.push(e.message));
  await p.route((u: URL) => u.pathname === '/api/maison/camera', (r: any) => { images.n++; return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: IMG }); });
  return { c, p, erreurs, images };
}
/** Glisse à la souris de (x0, y0) à (x1, y1), puis un petit mouvement après une pause (le geste vise au plus toutes les 120 ms). */
async function glisserSouris(p: any, x0: number, y0: number, x1: number, y1: number, finir = true): Promise<void> {
  await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x0 + 12, y0 + 2, { steps: 3 });
  await p.mouse.move(x1, y1, { steps: 12 }); await p.waitForTimeout(200); await p.mouse.move(x1 + 1, y1 + 1);
  if (finir) await p.mouse.up();
}

describe('Cyclope : ranger la grille « Direct » à l\'écran', { skip: sans }, () => {
  before(async () => {
    couper(); nav = await pw!.chromium.launch(); od = await vraiOdin(tt, { compte: true });
    // Des caméras sans détection : aucune prise d'image ne part du serveur (l'image de la page est fabriquée).
    for (const nom of CAMS) assert.equal((await od.json('/api/valhalla/act', { module: 'himinbjorg', action: 'ajouter', input: { nom, adresse: 'rtsp://127.0.0.1:9/flux', mouvement: false } })).body.ok, true);
  });
  after(async () => { await nav?.close(); await tt.end(); });

  test('ordinateur : le mode « Ranger », glisser à la souris, Échap, le coin, le clavier, « Terminé » gardé après rechargement', async () => {
    const { c, p, erreurs, images } = await contexte(1280, false);
    try {
      await ouvrir(p);
      assert.deepEqual(await ordre(p), CAMS, 'l\'ordre d\'origine');
      assert.deepEqual(await tailles(p), CAMS.map(() => 'moyenne'));
      // Hors du mode : un appui ouvre la caméra en grand, et « Retour à la grille ».
      await p.locator('.cy-tile .cy-img').first().click();
      await attendre(p, () => document.querySelectorAll('.cy-grid > .cy-tile').length === 1);
      assert.equal(await p.locator('.cy-barre button').count(), 0, 'pas de « Ranger » sur la caméra en grand');
      await p.getByRole('button', { name: 'Retour à la grille', exact: true }).click();
      await attendre(p, () => document.querySelectorAll('.cy-grid > .cy-tile').length === 5);
      // Les tuiles sont marquées : ranger ne les redessine pas (aucune image redemandée par le rangement).
      await p.evaluate(() => { for (const n of document.querySelectorAll('.cy-grid > .cy-tile')) (n as any).__vu = 1; });
      await p.getByRole('button', { name: 'Ranger', exact: true }).click();
      assert.equal(await p.evaluate(() => document.querySelector('.cy-grid')!.classList.contains('rg')), true);
      assert.equal(await p.evaluate(() => (document.activeElement as HTMLElement)?.classList.contains('cy-grip')), true, 'le focus va sur la première poignée');
      // En mode : un appui sur l'image n'ouvre rien.
      const i0 = await boite(p, '.cy-grid > .cy-tile .cy-img', 0);
      await p.mouse.click(i0.x + i0.width / 2, i0.y + i0.height / 2); await p.waitForTimeout(200);
      assert.equal((await ordre(p)).length, 5, 'pas de caméra en grand en mode « Ranger »');
      // Glisser « Portail » sur la moitié droite de « Garage » : il passe après lui.
      const a = await boite(p, '.cy-grid > .cy-tile', 0), g = await boite(p, '.cy-grid > .cy-tile', 2);
      await glisserSouris(p, a.x + a.width / 2, a.y + a.height / 3, g.x + g.width * 0.8, g.y + g.height / 3);
      await attendre(p, () => !document.querySelector('.cy-ghost'));
      assert.deepEqual(await ordre(p), ['Jardin', 'Garage', 'Portail', 'Cave', 'Rue']);
      assert.match(await dit(p), /Portail : place 3 sur 5/);
      // Échap pendant le geste : l'ordre d'avant revient.
      const b = await boite(p, '.cy-grid > .cy-tile', 3), e = await boite(p, '.cy-grid > .cy-tile', 0);
      await glisserSouris(p, b.x + b.width / 2, b.y + b.height / 3, e.x + e.width * 0.2, e.y + e.height / 3, false);
      assert.notDeepEqual(await ordre(p), ['Jardin', 'Garage', 'Portail', 'Cave', 'Rue'], 'le geste a bien déplacé la caméra');
      await p.keyboard.press('Escape'); await p.mouse.up();
      await attendre(p, () => !document.querySelector('.cy-ghost'));
      assert.deepEqual(await ordre(p), ['Jardin', 'Garage', 'Portail', 'Cave', 'Rue'], 'Échap : revenu');
      assert.match(await dit(p), /Geste annulé/);
      // Tirer le coin de « Cave » jusqu'au bord droit : toute la largeur.
      const grille = await boite(p, '.cy-grid'), rz = await boite(p, '.cy-grid > .cy-tile .cy-rz', 3);
      await p.mouse.move(rz.x + 22, rz.y + 22); await p.mouse.down(); await p.mouse.move(grille.x + grille.width - 4, rz.y + 30, { steps: 10 }); await p.mouse.up();
      assert.equal((await tailles(p))[3], 'large');
      assert.match(await dit(p), /Cave : taille Toute la largeur/);
      // Au clavier, sur la poignée de « Rue » : flèche gauche (une place avant), Maj + flèche droite (une taille de plus).
      await p.locator('.cy-grid > .cy-tile .cy-grip').nth(4).focus();
      await p.keyboard.press('ArrowLeft');
      assert.deepEqual(await ordre(p), ['Jardin', 'Garage', 'Portail', 'Rue', 'Cave']);
      assert.match(await dit(p), /Rue : place 4 sur 5/);
      assert.equal(await p.evaluate(() => (document.activeElement as HTMLElement)?.closest('.cy-tile')?.getAttribute('data-id')), 'Rue', 'le focus reste sur la poignée');
      await p.keyboard.press('Shift+ArrowRight');
      assert.equal((await tailles(p))[3], 'grande'); assert.match(await dit(p), /Rue : taille Grande/);
      // Le petit choix de tailles.
      await p.locator('.cy-grid > .cy-tile .cy-taille').nth(0).selectOption('petite');
      assert.equal((await tailles(p))[0], 'petite');
      assert.equal(await p.evaluate(() => [...document.querySelectorAll('.cy-grid > .cy-tile')].every((n) => (n as any).__vu === 1)), true, 'aucune tuile redessinée');
      assert.equal(reglages(), 'null', 'rien de gardé avant « Terminé »');
      // « Terminé » (un double appui ne range pas deux fois) : gardé chez Cyclope.
      await p.getByRole('button', { name: 'Terminé', exact: true }).dblclick();
      await attendre(p, () => !document.querySelector('.cy-grid')!.classList.contains('rg'));
      const garde = JSON.parse(reglages()) as Array<{ nom: string; taille: string }>;
      assert.deepEqual(garde.map((x) => x.nom), ['Jardin', 'Garage', 'Portail', 'Rue', 'Cave']);
      assert.deepEqual(garde.map((x) => x.taille), ['petite', 'moyenne', 'moyenne', 'grande', 'large']);
      // Rechargé : le même rangement.
      await ouvrir(p);
      assert.deepEqual(await ordre(p), ['Jardin', 'Garage', 'Portail', 'Rue', 'Cave']);
      assert.deepEqual(await tailles(p), ['petite', 'moyenne', 'moyenne', 'grande', 'large']);
      // « Annuler » remet le rangement gardé ; « Remettre comme avant » + « Terminé » : l'origine.
      await p.getByRole('button', { name: 'Ranger', exact: true }).click();
      await p.locator('.cy-grid > .cy-tile .cy-grip').nth(0).focus(); await p.keyboard.press('ArrowRight');
      await p.getByRole('button', { name: 'Annuler', exact: true }).click();
      assert.deepEqual(await ordre(p), ['Jardin', 'Garage', 'Portail', 'Rue', 'Cave'], 'Annuler');
      await p.getByRole('button', { name: 'Ranger', exact: true }).click();
      await p.getByRole('button', { name: 'Remettre comme avant', exact: true }).click();
      assert.deepEqual(await ordre(p), CAMS); assert.deepEqual(await tailles(p), CAMS.map(() => 'moyenne'));
      await p.getByRole('button', { name: 'Terminé', exact: true }).click();
      await attendre(p, () => !document.querySelector('.cy-grid')!.classList.contains('rg'));
      assert.equal(reglages(), 'null', 'plus rien de gardé : l\'origine');
      assert.ok(images.n > 0, 'les images fabriquées sont arrivées');
      assert.deepEqual(erreurs, []);
    } finally { await c.close(); }
  });

  test('téléphone : appui long puis glisser au doigt ; un balayage rapide ne déplace rien ; les tailles se replient sans débordement', async () => {
    const { c, p, erreurs } = await contexte(390, true);
    try {
      await valhallaOf()!.act('himinbjorg', 'grille_ranger', { grille: JSON.stringify([{ nom: 'Portail', taille: 'large' }, { nom: 'Jardin', taille: 'petite' }]) });
      await ouvrir(p);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'aucun débordement à 390 px');
      const l = await p.evaluate(() => [...document.querySelectorAll('.cy-grid > .cy-tile')].map((n) => Math.round(n.getBoundingClientRect().width)));
      assert.ok(l[1] < l[0] * 0.6, `« petite » : une demi-largeur (${l})`); assert.ok(Math.abs(l[0] - l[2]) < 2, '« toute la largeur » et « moyenne » : la même largeur au téléphone');
      await p.getByRole('button', { name: 'Ranger', exact: true }).click();
      const cdp = await c.newCDPSession(p);
      const toucher = async (type: string, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }] });
      // Le tout premier toucher d'un navigateur neuf met plusieurs secondes à arriver (mesuré : aussi hors du mode « Ranger »,
      // c'est le navigateur d'essai qui démarre son toucher) : un appui sur le texte d'aide du mode (aucun bouton), d'abord.
      const h = await boite(p, '.cy-rg-aide');
      await toucher('touchStart', h.x + 8, h.y + h.height / 2); await toucher('touchEnd', 0, 0); await p.waitForTimeout(300);
      assert.equal(await p.evaluate(() => document.querySelector('.cy-grid')!.classList.contains('rg')), true, 'toujours en mode « Ranger » après l\'appui d\'essai');
      const avant = await ordre(p);
      // Un balayage rapide (sans appui long) : la page défile, rien ne bouge.
      const t0 = await boite(p, '.cy-grid > .cy-tile .cy-img', 0);
      await toucher('touchStart', t0.x + t0.width / 2, t0.y + t0.height / 2);
      for (let k = 1; k <= 6; k++) { await toucher('touchMove', t0.x + t0.width / 2, t0.y + t0.height / 2 - k * 20); await p.waitForTimeout(16); }
      await toucher('touchEnd', 0, 0); await p.waitForTimeout(700);
      assert.deepEqual(await ordre(p), avant, 'un balayage ne déplace rien');
      assert.equal(await p.evaluate(() => Boolean(document.querySelector('.cy-ghost'))), false);
      await p.evaluate(() => { const j: string[] = (window as any).__j = []; const t0 = performance.now(); for (const k of ['pointerdown', 'pointercancel', 'pointerup', 'pointermove', 'touchstart', 'touchend', 'scroll']) window.addEventListener(k, (e: any) => j.push(`${Math.round(performance.now() - t0)} ${k} ${e.target?.className ?? ''} ${e.clientY ?? ''}`), true); });
      // Appui long sur « Portail », puis glisser sur la moitié basse de « Jardin » : il passe après lui.
      await p.locator('.cy-grid > .cy-tile').nth(0).scrollIntoViewIfNeeded();
      // Les deux mesurées sans défiler entre elles (une mesure qui fait défiler rendrait l'autre fausse).
      await p.evaluate(() => document.querySelector('.cy-grid > .cy-tile')!.scrollIntoView({ block: 'start' })); await p.waitForTimeout(100);
      const a = await p.locator('.cy-grid > .cy-tile .cy-img').nth(0).boundingBox(), b = await p.locator('.cy-grid > .cy-tile').nth(1).boundingBox();
      const x0 = a.x + a.width / 2, y0 = a.y + a.height / 2;
      await toucher('touchStart', x0, y0); await p.waitForTimeout(250);
      assert.equal(await p.evaluate(() => Boolean(document.querySelector('.cy-ghost'))), false, 'pas encore tenue avant l\'appui long');
      await attendre(p, () => Boolean(document.querySelector('.cy-ghost')), 3000).catch(async (x) => { throw new Error(`${(x as Error).message} · ${JSON.stringify(await p.evaluate(() => (window as any).__j))}`); });
      const x1 = b.x + b.width / 2, y1 = b.y + b.height * 0.85;
      for (let k = 1; k <= 10; k++) { await toucher('touchMove', x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10); await p.waitForTimeout(16); }
      await p.waitForTimeout(200); await toucher('touchMove', x1, y1 + 1); await toucher('touchEnd', 0, 0);
      await attendre(p, () => !document.querySelector('.cy-ghost'));
      assert.deepEqual((await ordre(p)).slice(0, 2), ['Jardin', 'Portail']);
      assert.match(await dit(p), /Portail : place 2 sur 5/);
      // Au téléphone, Maj + flèche annonce ce que la taille devient sur un écran étroit.
      await p.locator('.cy-grid > .cy-tile .cy-grip').nth(0).focus(); await p.keyboard.press('Shift+ArrowRight');
      assert.match(await dit(p), /Jardin : taille Moyenne \(écran étroit : toute la largeur\)/);
      await p.getByRole('button', { name: 'Terminé', exact: true }).click();
      await attendre(p, () => !document.querySelector('.cy-grid')!.classList.contains('rg'));
      const garde = JSON.parse(reglages()) as Array<{ nom: string; taille: string }>;
      assert.deepEqual(garde.slice(0, 2), [{ nom: 'Jardin', taille: 'moyenne' }, { nom: 'Portail', taille: 'large' }], 'la taille de l\'ordinateur est gardée');
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.deepEqual(erreurs, []);
    } finally { await c.close(); }
  });

  test('sans session : ranger est refusé par le vrai serveur, rien n\'est gardé', async () => {
    const avant = reglages();
    for (const action of ['grille_ranger', 'grille_remettre', 'grille_lire']) {
      const r = await od!.json('/api/valhalla/act', { module: 'himinbjorg', action, input: { grille: JSON.stringify([{ nom: 'Rue', taille: 'large' }]) } }, { cookie: `odin_token=${od!.token}` });
      assert.notEqual(r.body.ok, true, `${action} sans session : refusé`);
      assert.equal(r.body.data, undefined);
    }
    assert.equal(reglages(), avant);
  });
});
