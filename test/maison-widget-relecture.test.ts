// Le petit widget « Maison 3D » (lot 57), relu : un plan qui n'a que des objets (aucune pièce dessinée, des meubles ou
// des appareils posés) est « ok » pour le serveur, comme pour la visite. La carte ne doit pas se taire (l'hôte dirait
// alors « la lecture n'a pas répondu », ce qui est faux) : elle dit qu'aucune pièce n'est dessinée et garde la visite.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import * as P from '../src/valhalla/maison3d/plan.ts';
import { lireMaison3d } from '../src/valhalla/maison3d/widget.ts';
import type { SourceWidget } from '../src/valhalla/widgets/sorte.ts';

const CLIENT = readFileSync(new URL('../src/web/pages/widgets-maison-plan.js', import.meta.url), 'utf8');

/** Un document de poche : juste ce que la page touche pour dessiner une carte. */
function documentDePoche() {
  const noeud = (tag: string): any => {
    const n: any = {
      tagName: tag.toUpperCase(), nodeType: 1, className: '', textContent: '', children: [] as any[], attrs: {} as Record<string, string>, ecoutes: {} as Record<string, Array<(e: unknown) => void>>, parentElement: null,
      append(...c: any[]) { for (const x of c) { if (x && typeof x === 'object') { x.parentElement = n; n.children.push(x); } } },
      setAttribute(k: string, v: string) { n.attrs[k] = String(v); },
      addEventListener(t: string, f: (e: unknown) => void) { (n.ecoutes[t] ??= []).push(f); },
      closest() { return null; },
      querySelector(sel: string) { const cls = sel.replace(/^\./, ''); const pile = [...n.children]; while (pile.length) { const x = pile.shift(); if (String(x.className).split(' ').includes(cls)) return x; pile.push(...x.children); } return null; },
    };
    return n;
  };
  return { createElement: noeud, createElementNS: (_ns: string, t: string) => noeud(t), getElementById: () => null, head: { append() {} }, documentElement: { lang: 'fr' } };
}
const textes = (n: any): string[] => [n.textContent, ...n.children.flatMap(textes)].filter(Boolean);

function page() {
  const window: Record<string, any> = {}, ouverts: unknown[] = [];
  window.OdinMaison3D = { ouvrir: (_d: unknown, o: unknown) => { ouverts.push(o); } };
  vm.runInNewContext(CLIENT, { window, document: documentDePoche(), Intl });
  return { s: window.OdinWidgetsFamilles[0].sortes[0], ouverts };
}

test('serveur : un plan sans pièce mais avec des objets est « ok » (la visite les montre)', async () => {
  const r = P.validerPlan({ v: 1, niveaux: 1, pieces: [], objets: [{ id: 'o1', sorte: 'canape', nom: '', niveau: 0, x: 1, y: 1 }, { id: 'o2', sorte: 'prise', nom: '', niveau: 0, x: 3, y: 1 }] });
  assert.ok(r.ok);
  const src = { maintenant: () => 1_800_000_000_000, planMaison: () => ({ etat: 'ok', plan: r.plan }) } as unknown as SourceWidget;
  const e = await lireMaison3d(src, { qui: 'proprietaire', ecran: 'accueil' }) as { etat: string; donnee?: { pieces: unknown[]; appareils: number } };
  assert.equal(e.etat, 'ok');
  assert.equal(e.donnee!.pieces.length, 0);
  assert.equal(e.donnee!.appareils, 1);
});

test('page : sans pièce dessinée, la carte le dit et garde « Visiter en 3D » (jamais un corps vide)', () => {
  const { s, ouverts } = page();
  const corps = s.dessiner({ etat: 'ok', at: 1, donnee: { niveaux: 1, mur: '#e6d3b3', toit: 'plat', pieces: [], appareils: 1 } }, { ecran: 'accueil' });
  assert.ok(corps && corps.nodeType === 1, 'un corps dessiné, pas le silence (l\'hôte dirait « lecture échouée »)');
  const t = textes(corps);
  assert.ok(t.includes('Aucune pièce dessinée.'), t.join(' | '));
  assert.ok(t.includes('Visiter en 3D'), t.join(' | '));
  // Le bouton ouvre la visite (jamais l'aménagement d'office : le plan n'est pas vide).
  const b = corps.querySelector('.w3d-btn');
  b.ecoutes.click[0]({ stopPropagation() {} });
  assert.deepEqual(ouverts.map((o) => JSON.stringify(o)), ['{}']);
  // Sur l'écran de la maison (jamais servi, par prudence) : la phrase seule, aucun bouton.
  const c2 = s.dessiner({ etat: 'ok', at: 1, donnee: { pieces: [], appareils: 0 } }, { ecran: 'maison' });
  assert.ok(c2 && !c2.querySelector('.w3d-btn'));
});
