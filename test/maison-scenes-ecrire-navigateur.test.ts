// L'écran de la maison, dans un vrai navigateur : créer et modifier une scène (lot 47b ; « avec ta session seulement,
// jamais depuis une tablette au mur »). Un Odin d'essai, de faux appareils sur son vrai relais (aucun vrai appareil).
// Les lignes de src/valhalla/modules/midgard.ts sont posées (01/12) : la page parle au vrai Midgard.
// - Sa session : « Nouvelle scène » sous les scènes, « Modifier » dans la fenêtre d'une scène ; le nom, les étapes
//   (un appareil, ce qu'il fait), l'ordre, une valeur changée, « Supprimer la scène » (la confirmation dit son nom) ;
//   la phrase « ce que fait la scène » écrite par la page ; une scène qui ouvre la maison le dit ; un double appui
//   n'envoie qu'une fois ; l'étape d'une autre appli est montrée telle quelle et gardée.
// - Une tablette (« maison » et « complet ») : la carte comme avant, ni « Nouvelle scène », ni « Modifier ».
// - Aucune scène : pour sa session, la carte vient à la fin (« Aucune scène. », « Nouvelle scène »).
// - Un nom de scène écrit en HTML reste du texte ; renommer ou supprimer nomme d'abord ce qui la lance (un bouton).
// - Doigt (390 px), souris et clavier (1280 px) ; cibles de 44 px ; rien ne déborde ; aucune erreur dans la page.
// Sans Playwright sur la machine, ces essais sont ignorés (ils le disent).

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import * as A from '../src/valhalla/modules/appareils.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

declare const document: any, window: any, getComputedStyle: any, innerWidth: number;
const pw = (() => { try { return createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<any> } }; } catch { return undefined; } })();
const sansNav = pw ? false : 'Playwright n\'est pas installé sur cette machine';
const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, nav: any, cleMaison = '', cleComplet = '';
const reglages: Record<string, unknown> = { port: 0 };
const ctxRelais = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date() } as unknown as ModCtx;
const annonce = (type: string, obj: string, piece: string) => A.brokerOf()!.publish(`decouverte/${type}/essai/${obj}/config`, JSON.stringify({ unique_id: `essai_${obj}`, name: `Appareil ${obj}`, state_topic: `essai/${obj}/etat`, command_topic: `essai/${obj}/cmd`, device: { suggested_area: piece } }));
const attendre = async (f: () => boolean, ms = 3000) => { for (let i = 0; i < ms / 100 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); };
const CAPTURES = process.env.ODIN_CAPTURES;
const rangees = () => (valhallaOf()!.ctx('midgard').settings.scenes as Array<{ name: string; steps: Array<Record<string, string>> }> | undefined) ?? [];
const poser = (scenes: unknown[]) => valhallaOf()!.ctx('midgard').saveSettings({ scenes });

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'var', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctxRelais);
  annonce('light', 'l1', 'Pièce A'); annonce('lock', 'k1', 'Pièce A'); annonce('switch', 'p1', 'Pièce B');
  for (const [o, e] of [['l1', 'OFF'], ['k1', 'LOCKED'], ['p1', 'OFF']]) A.brokerOf()!.publish(`essai/${o}/etat`, e);
  await attendre(() => A.allDevices().length >= 3);
  if (pw) nav = await pw.chromium.launch();
});
after(async () => { await nav?.close(); A.appareils.stop!(); delete process.env.MQTT_PASSWORD; await tt.end(); Object.assign(console, orig); });

/** Une boucle d'attente (la page interdit d'évaluer du texte chez elle : pas de waitForFunction). */
async function jusqua(p: any, f: string, ms = 8000): Promise<unknown> { let r: unknown; for (let i = 0; i < ms / 50; i++) { r = await p.evaluate(f); if (r) return r; await p.waitForTimeout(50); } return r; }
async function ouvrir(largeur: number, o: { cle?: string; sombre?: boolean } = {}) {
  const doigt = largeur < 500;
  const ctx = await nav.newContext({ viewport: { width: largeur, height: doigt ? 844 : 900 }, hasTouch: doigt, isMobile: doigt, colorScheme: o.sombre ? 'dark' : 'light' });
  if (!o.cle) { const [n, ...x] = v.session.split('='); await ctx.addCookies([{ name: n, value: x.join('='), url: v.url, httpOnly: true, sameSite: 'Strict' }]); }
  await ctx.addInitScript(`try { localStorage.setItem('odin.tour', 'done'); } catch { /* rien */ }`);
  const p = await ctx.newPage(), erreurs: string[] = [], envois: any[] = [];
  p.on('pageerror', (e: unknown) => erreurs.push(String(e)));
  await p.route(/\/api\/valhalla\/act/, async (r: any) => {
    envois.push(r.request().postDataJSON()); await r.continue();
  });
  await p.goto(v.url + '/maison' + (o.cle ? `#cle=${o.cle}` : ''));
  await p.waitForSelector('#maison-grille', { state: 'attached', timeout: 30000 });
  return { ctx, p, erreurs, envois };
}
const carte = (p: any) => p.evaluate(`(() => { const c = document.querySelector('#maison-grille .scenes-carte'); return c ? { texte: c.textContent.replace(/\\s+/g, ' ').trim(), boutons: [...c.querySelectorAll('button')].map((b) => b.textContent.trim()), derniere: c === document.querySelector('#maison-grille').lastElementChild } : null; })()`) as Promise<any>;
const vuEditeur = (p: any) => p.evaluate(`(() => {
  const d = document.querySelector('dialog.se[open]'); if (!d) return null;
  const vis = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const txt = (n) => (n?.textContent ?? '').replace(/\\s+/g, ' ').trim(), b = d.getBoundingClientRect();
  return { titre: txt(d.querySelector('#se-titre')), etapes: [...d.querySelectorAll('.se-etape')].map((li) => txt(li.querySelector('.se-quoi')) + (li.querySelector('select') ? ' = ' + li.querySelector('select').value : '')),
    apercu: txt(d.querySelector('.se-apercu')), dit: txt(d.querySelector('.se-dit')),
    petits: [...d.querySelectorAll('button,select,input')].filter(vis).filter((n) => { const r = n.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((n) => (n.getAttribute('aria-label') || txt(n) || n.tagName) + ' ' + Math.round(n.getBoundingClientRect().width) + 'x' + Math.round(n.getBoundingClientRect().height)),
    deborde: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 || d.scrollWidth > d.clientWidth + 1, dehors: b.left < -0.5 || b.right > innerWidth + 0.5 };
})()`) as Promise<any>;
async function ajouterEtape(p: any, app: string, fait: string) {
  await p.selectOption('#se-app', app); await p.selectOption('#se-fait', fait);
  await p.click('dialog.se .se-ajout button');
}
const cliquerTexte = (p: any, sel: string, texte: string) => p.evaluate(([s, t]: string[]) => [...document.querySelectorAll(s)].find((b: any) => b.textContent.trim() === t).click(), [sel, texte]);

test('navigateur, 1280 px, sa session à la souris : créer une scène (deux appareils), elle ouvre la maison et le dit ; puis la modifier (renommer, réordonner, changer une valeur) ; puis la supprimer', { skip: sansNav, timeout: 120_000 }, async () => {
  poser([]);
  const va = valhallaOf()!; assert.equal((await va.act('midgard', 'creer_scene', { nom: 'Film', etapes: 'essai_l1 = off\ngladsheim.theme = verre' })).ok, true);
  const { ctx, p, erreurs, envois } = await ouvrir(1280);
  try {
    assert.ok(await jusqua(p, `!!document.querySelector('#maison-grille .sc-nouvelle')`), '« Nouvelle scène » est là');
    await p.click('#maison-grille .sc-nouvelle'); await p.waitForSelector('dialog.se[open]');
    assert.equal((await vuEditeur(p)).titre, 'Nouvelle scène');
    assert.equal(await p.evaluate(`document.activeElement?.id`), 'se-nom', 'le focus sur le nom');
    await p.fill('#se-nom', 'Je rentre');
    await ajouterEtape(p, 'essai_l1', 'on'); await ajouterEtape(p, 'essai_k1', 'deverrouille');
    assert.ok(await jusqua(p, `/accord à chaque lancement/.test(document.querySelector('dialog.se .se-apercu')?.textContent ?? '')`), 'la vérification dit qu\'elle ouvre la maison');
    const a = await vuEditeur(p);
    assert.deepEqual(a.etapes, ['Appareil l1Pièce A = on', '⚠ Appareil k1Pièce A = deverrouille']);
    assert.match(a.apercu, /2 étapes/); assert.match(a.apercu, /Appareil l1 → allumé/); assert.match(a.apercu, /⚠ Appareil k1 → déverrouillé/);
    assert.deepEqual(a.petits, [], 'cibles de 44 px'); assert.equal(a.deborde, false);
    if (CAPTURES) await p.screenshot({ path: `${CAPTURES}/editeur-nouvelle-1280.png` });
    // Un double appui sur « Enregistrer » : un seul envoi.
    envois.length = 0;
    await p.evaluate(`(() => { const b = [...document.querySelectorAll('dialog.se .acts button')].find((x) => x.textContent === 'Enregistrer'); b.click(); b.click(); })()`);
    assert.ok(await jusqua(p, `!document.querySelector('dialog.se[open]')`), 'la fenêtre se ferme');
    assert.equal(envois.filter((x) => x.action === 'enregistrer_scene').length, 1, 'un seul envoi');
    assert.deepEqual(rangees().find((x) => x.name === 'Je rentre'), { name: 'Je rentre', steps: [{ appareil: 'essai_l1', valeur: 'on' }, { appareil: 'essai_k1', valeur: 'deverrouille' }] });
    assert.ok(await jusqua(p, `document.activeElement?.getAttribute('data-scene') === 'Je rentre'`), 'le focus sur la scène créée');
    // Modifier : par la fenêtre de la scène.
    await p.click('#maison-grille .scenes-carte button.scene[data-scene="Je rentre"]'); await p.waitForSelector('dialog.sf[open]');
    await p.click('dialog.sf .sf-modifier'); await p.waitForSelector('dialog.se[open]');
    assert.equal((await vuEditeur(p)).titre, 'Modifier « Je rentre »');
    await p.fill('#se-nom', 'Retour');
    assert.ok(await jusqua(p, `!document.querySelector('dialog.se .se-corps > p.muted[hidden]')`), 'le renommage est dit');
    await p.click('dialog.se .se-etape[data-i="1"] [data-k="haut"]');
    assert.equal(await p.evaluate(`document.activeElement?.getAttribute('aria-label')`), 'Descendre l\'étape 1', 'le focus suit l\'étape montée (arrivée en haut : le bouton qui la redescend)');
    await p.selectOption('dialog.se .se-etape[data-i="1"] select', 'off');
    await cliquerTexte(p, 'dialog.se .acts button', 'Enregistrer');
    assert.ok(await jusqua(p, `!document.querySelector('dialog.se[open]')`));
    assert.deepEqual(rangees().find((x) => x.name === 'Retour'), { name: 'Retour', steps: [{ appareil: 'essai_k1', valeur: 'deverrouille' }, { appareil: 'essai_l1', valeur: 'off' }] });
    assert.equal(rangees().some((x) => x.name === 'Je rentre'), false);
    // L'étape d'une autre appli (créée dans Odin) : montrée telle quelle, gardée ; sa valeur ne se change pas ici.
    await jusqua(p, `!!document.querySelector('#maison-grille button.scene[data-scene="Film"]')`);
    await p.click('#maison-grille .scenes-carte button.scene[data-scene="Film"]'); await p.waitForSelector('dialog.sf[open]');
    await p.click('dialog.sf .sf-modifier'); await p.waitForSelector('dialog.se[open]');
    const f = await vuEditeur(p);
    assert.deepEqual(f.etapes, ['Appareil l1Pièce A = off', 'Hestia · Thème : verrecréée dans Odin, gardée telle quelle'] /* la ligne et sa petite note, collées par textContent */);
    await p.click('dialog.se .se-etape[data-i="0"] [data-k="retirer"]');
    await ajouterEtape(p, 'essai_p1', 'on');
    await cliquerTexte(p, 'dialog.se .acts button', 'Enregistrer'); assert.ok(await jusqua(p, `!document.querySelector('dialog.se[open]')`));
    assert.deepEqual(rangees().find((x) => x.name === 'Film')?.steps, [{ appareil: 'gladsheim.theme', valeur: 'verre' }, { appareil: 'essai_p1', valeur: 'on' }], 'l\'autre appli gardée telle quelle');
    // Supprimer : la confirmation dit son nom ; « Annuler » ne retire rien ; « Confirmer » la retire.
    await jusqua(p, `!!document.querySelector('#maison-grille button.scene[data-scene="Retour"]')`);
    await p.click('#maison-grille .scenes-carte button.scene[data-scene="Retour"]'); await p.waitForSelector('dialog.sf[open]');
    await p.click('dialog.sf .sf-modifier'); await p.waitForSelector('dialog.se[open]');
    await cliquerTexte(p, 'dialog.se .acts button', 'Supprimer la scène'); await p.waitForSelector('dialog[aria-label="Confirmation"][open]');
    assert.match(await p.evaluate(`document.querySelector('dialog[aria-label="Confirmation"] p').textContent`), /Supprimer la scène « Retour » \?/);
    await cliquerTexte(p, 'dialog[aria-label="Confirmation"] button', 'Annuler'); await p.waitForTimeout(200);
    assert.ok(rangees().some((x) => x.name === 'Retour'), '« Annuler » : rien n\'est retiré');
    await cliquerTexte(p, 'dialog.se .acts button', 'Supprimer la scène'); await p.waitForSelector('dialog[aria-label="Confirmation"][open]');
    await cliquerTexte(p, 'dialog[aria-label="Confirmation"] button', 'Confirmer');
    assert.ok(await jusqua(p, `!document.querySelector('dialog.se[open]')`));
    assert.equal(rangees().some((x) => x.name === 'Retour'), false);
    assert.ok(await jusqua(p, `!document.querySelector('#maison-grille button.scene[data-scene="Retour"]')`), 'elle quitte la carte');
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
});

test('navigateur, 1280 px, au clavier : ouvrir, nommer, ajouter une étape, fermer par Échap (avec la question si rien n\'est enregistré) ; le focus revient', { skip: sansNav, timeout: 90_000 }, async () => {
  poser([{ name: 'Matin', steps: [{ appareil: 'essai_l1', valeur: 'on' }] }]);
  const { ctx, p, erreurs } = await ouvrir(1280);
  try {
    await jusqua(p, `!!document.querySelector('#maison-grille .sc-nouvelle')`);
    await p.focus('#maison-grille .sc-nouvelle'); await p.keyboard.press('Enter'); await p.waitForSelector('dialog.se[open]');
    await p.keyboard.type('Nuit');
    await p.focus('#se-app'); await p.selectOption('#se-app', 'essai_p1'); await p.focus('#se-fait'); await p.selectOption('#se-fait', 'off');
    await p.focus('dialog.se .se-ajout button'); await p.keyboard.press('Enter');
    assert.deepEqual((await vuEditeur(p)).etapes, ['Appareil p1Pièce B = off']);
    await p.keyboard.press('Escape'); await p.waitForSelector('dialog[aria-label="Confirmation"][open]');
    assert.match(await p.evaluate(`document.querySelector('dialog[aria-label="Confirmation"] p').textContent`), /sans enregistrer/);
    await cliquerTexte(p, 'dialog[aria-label="Confirmation"] button', 'Confirmer');
    assert.ok(await jusqua(p, `!document.querySelector('dialog.se[open]')`));
    assert.ok(await jusqua(p, `document.activeElement?.classList.contains('sc-nouvelle')`), 'le focus revient sur « Nouvelle scène »');
    assert.deepEqual(rangees().map((x) => x.name), ['Matin'], 'rien d\'enregistré');
    // Sans changement, Échap ferme tout de suite.
    await p.keyboard.press('Enter'); await p.waitForSelector('dialog.se[open]'); await p.keyboard.press('Escape');
    assert.ok(await jusqua(p, `!document.querySelector('dialog.se[open]') && !document.querySelector('dialog[aria-label="Confirmation"]')`));
    // Enregistrer sans nom : dit en clair, rien d'envoyé.
    await p.keyboard.press('Enter'); await p.waitForSelector('dialog.se[open]');
    await cliquerTexte(p, 'dialog.se .acts button', 'Enregistrer');
    assert.equal((await vuEditeur(p)).dit, 'Donne un nom à la scène.');
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); }
});

for (const largeur of [390, 768] as const) {
  test(`navigateur, ${largeur} px, sa session au doigt : la fenêtre tient dans l'écran, 44 px, rien ne déborde ; le même nom qu'une autre scène est refusé et dit`, { skip: sansNav, timeout: 90_000 }, async () => {
    poser([{ name: 'Matin', steps: [{ appareil: 'essai_l1', valeur: 'on' }] }]);
    const { ctx, p, erreurs } = await ouvrir(largeur, { sombre: true });
    try {
      await jusqua(p, `!!document.querySelector('#maison-grille .sc-nouvelle')`);
      if (largeur < 500) await p.tap('#maison-grille .sc-nouvelle'); else await p.click('#maison-grille .sc-nouvelle');
      await p.waitForSelector('dialog.se[open]');
      await p.fill('#se-nom', 'matin'); await ajouterEtape(p, 'essai_p1', 'on');
      const a = await vuEditeur(p);
      assert.deepEqual(a.petits, []); assert.equal(a.deborde, false); assert.equal(a.dehors, false);
      assert.doesNotMatch(a.apercu, /null|undefined/, 'aucun mot de code dans la phrase');
      if (CAPTURES) await p.screenshot({ path: `${CAPTURES}/editeur-${largeur}-sombre.png` });
      await cliquerTexte(p, 'dialog.se .acts button', 'Enregistrer');
      assert.ok(await jusqua(p, `/déjà ce nom/.test(document.querySelector('dialog.se .se-dit')?.textContent ?? '')`), 'le même nom : refusé et dit');
      assert.deepEqual(rangees().map((x) => x.name), ['Matin']);
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); }
  });
}

test('navigateur : une tablette « maison » et une tablette « complet » voient la carte comme avant — ni « Nouvelle scène », ni « Modifier », ni rien de neuf', { skip: sansNav, timeout: 90_000 }, async () => {
  poser([{ name: 'Matin', steps: [{ appareil: 'essai_l1', valeur: 'on' }] }]);
  for (const cle of [cleMaison, cleComplet]) {
    const { ctx, p, erreurs, envois } = await ouvrir(390, { cle });
    try {
      await p.waitForSelector('#maison-grille .scenes-carte');
      await p.waitForTimeout(800);
      const c = await carte(p);
      assert.deepEqual(c.boutons, ['🎬 Matin'], 'ses scènes seulement'); assert.doesNotMatch(c.texte, /branché|Nouvelle/);
      await p.click('#maison-grille .scenes-carte button.scene'); await p.waitForSelector('dialog.sf[open]');
      assert.equal(await p.evaluate(`document.querySelectorAll('dialog.sf .sf-modifier').length`), 0);
      assert.deepEqual(envois.filter((x) => /_scene$/.test(String(x?.action))), [], 'aucune demande d\'écriture ni de vérification');
      assert.deepEqual(erreurs, []);
    } finally { await ctx.close(); }
  }
});

test('navigateur : aucune scène — pour sa session, la carte vient à la fin de la grille (« Aucune scène. », « Nouvelle scène ») ; pas pour une tablette', { skip: sansNav, timeout: 90_000 }, async () => {
  poser([]);
  const lui = await ouvrir(1280);
  try {
    const c = await jusqua(lui.p, `(() => { const c = document.querySelector('#maison-grille .scenes-carte'); return c && c.querySelector('.sc-nouvelle') ? true : false; })()`);
    assert.ok(c, 'la carte et son bouton'); const x = await carte(lui.p);
    assert.match(x.texte, /Aucune scène\./); assert.doesNotMatch(x.texte, /Crée-les dans Odin/); assert.equal(x.derniere, true, 'à la fin de la grille');
    if (CAPTURES) await lui.p.screenshot({ path: `${CAPTURES}/zero-scene-1280.png` });
    assert.deepEqual(lui.erreurs, []);
  } finally { await lui.ctx.close(); }
  const tab = await ouvrir(390, { cle: cleComplet });
  try { await tab.p.waitForTimeout(1200); assert.equal(await carte(tab.p), null, 'une tablette : pas de carte (« un Odin neuf n\'a que l\'heure »)'); } finally { await tab.ctx.close(); }
});

test('navigateur : un nom écrit en HTML reste du texte ; renommer et supprimer nomment d\'abord le bouton qui lance la scène par son nom', { skip: sansNav, timeout: 90_000 }, async () => {
  const va = valhallaOf()!, html = '<img src=x onerror="window.__piege=1">';
  poser([{ name: html, steps: [{ appareil: 'essai_l1', valeur: 'on' }] }, { name: 'Soir', steps: [{ appareil: 'essai_l1', valeur: 'off' }] }]);
  assert.equal((await va.act('gladsheim', 'bouton', { nom: 'Bouton du soir', appli: 'midgard', action: 'scene', reglages: 'scene=Soir' })).ok, true);
  const { ctx, p, erreurs } = await ouvrir(1280);
  try {
    await jusqua(p, `!!document.querySelector('#maison-grille .sc-nouvelle')`);
    const t = await p.evaluate(`(() => { const b = [...document.querySelectorAll('#maison-grille button.scene')].find((x) => x.getAttribute('data-scene').startsWith('<img')); return { texte: b?.textContent ?? '', img: document.querySelectorAll('#maison-grille img').length, piege: window.__piege ?? 0 }; })()`) as any;
    assert.equal(t.texte, `🎬 ${html}`, 'le nom, tel quel, en texte'); assert.equal(t.piege, 0); assert.equal(t.img, 0);
    await p.evaluate(`[...document.querySelectorAll('#maison-grille button.scene')].find((x) => x.getAttribute('data-scene').startsWith('<img')).click()`);
    await p.waitForSelector('dialog.sf[open]'); await p.click('dialog.sf .sf-modifier'); await p.waitForSelector('dialog.se[open]');
    assert.equal(await p.evaluate(`document.querySelector('#se-titre').textContent`), `Modifier « ${html} »`);
    assert.equal(await p.evaluate(`document.querySelector('#se-nom').value`), html); assert.equal(await p.evaluate(`window.__piege ?? 0`), 0);
    await p.keyboard.press('Escape'); await jusqua(p, `!document.querySelector('dialog.se[open]')`);
    // « Soir » est lancée par un bouton de l'écran : la renommer le dit AVANT d'enregistrer, en le nommant.
    await p.click('#maison-grille .scenes-carte button.scene[data-scene="Soir"]'); await p.waitForSelector('dialog.sf[open]');
    await p.click('dialog.sf .sf-modifier'); await p.waitForSelector('dialog.se[open]');
    await p.fill('#se-nom', 'Soirée calme');
    assert.ok(await jusqua(p, `/le bouton « Bouton du soir »/.test(document.querySelector('dialog.se .se-corps > p.muted:not([hidden])')?.textContent ?? '')`), 'le bouton est nommé avant d\'enregistrer');
    // Revenir au même nom : la phrase s'en va.
    await p.fill('#se-nom', 'Soir'); assert.ok(await jusqua(p, `!document.querySelector('dialog.se .se-corps > p.muted:not([hidden])')`));
    // Supprimer : la confirmation dit son nom ET ce qui la lance.
    await cliquerTexte(p, 'dialog.se .acts button', 'Supprimer la scène'); await p.waitForSelector('dialog[aria-label="Confirmation"][open]');
    assert.match(await p.evaluate(`document.querySelector('dialog[aria-label="Confirmation"] p').textContent`), /Supprimer la scène « Soir » \? .*le bouton « Bouton du soir »/);
    await cliquerTexte(p, 'dialog[aria-label="Confirmation"] button', 'Annuler');
    assert.ok(rangees().some((x) => x.name === 'Soir'));
    assert.deepEqual(erreurs, []);
  } finally { await ctx.close(); await va.act('gladsheim', 'retirer_bouton', { nom: 'Bouton du soir' }); }
});
