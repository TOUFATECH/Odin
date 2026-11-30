// Le petit widget « Maison 3D » de l'accueil (maquette validée, lot 57 ; sa réponse 25 : la version du 17/11).
// - Un aperçu IMMOBILE de sa maison, dessiné une seule fois (un SVG, sans boucle, sans animation : rien ne tourne,
//   « moins d'animations » ou non) : ses pièces étage par étage, vues de biais comme une maison de poupée, avec la
//   couleur de murs qu'il a choisie et le sol de chaque pièce ; une pièce n'est éclairée que si une lumière reliée y est
//   vraiment allumée (le serveur ne le dit qu'au propriétaire). Sous l'aperçu : combien de pièces et d'appareils posés,
//   les lumières quand Odin les connaît, et « Visiter en 3D ».
// - Un appui (sur l'aperçu ou sur « Visiter en 3D ») ouvre la visite (pages/maison-3d.js, OdinMaison3D.ouvrir). Rien
//   en mode « Modifier ».
// - Plan vide : il le dit ; au propriétaire, « Dessiner ma maison » ouvre la visite déjà en « Aménager ». Plan illisible :
//   il le dit ; la visite propose d'en recommencer un (au propriétaire).
// Ce fichier DÉCLARE sa sorte au registre commun (pages/widgets-rendu.js) ; le dessin est fait de l'état que le serveur
// a rendu (src/valhalla/maison3d/widget.ts) et de rien d'autre : ni nom, ni identifiant, ni appareil n'y arrivent.
// Le serveur décide qui le reçoit : le propriétaire et un membre qui a le droit sur Hestia ; jamais une tablette,
// jamais l'écran de la maison, jamais la clé d'accès. Tout est créé élément par élément ; tous les mots sont dans TEXTES.
// Rien n'est touché au chargement : seulement window.OdinWidgetMaison3D (ses textes et calculs, pour les essais) et sa
// déclaration.
(() => {
  'use strict';
  if (window.OdinWidgetMaison3D) return;

  const TEXTES = {
    titre: 'Maison 3D', quoi: 'Ta maison en 3D : touche-la pour la visiter.',
    pieces: (n) => `${n} pièce${n === '1' ? '' : 's'}`, appareils: (n) => `${n} appareil${n === '1' ? '' : 's'}`, toucher: 'touche pour visiter',
    allumees: (n) => `${n} lumière${n === '1' ? '' : 's'} allumée${n === '1' ? '' : 's'}`, eteintes: 'Lumières éteintes',
    visiter: 'Visiter en 3D', visiterLong: 'Visiter la maison 3D', apercu: (p, e) => `Aperçu de la maison : ${p}, ${e}.`,
    etages: (n) => `${n} étage${n === '1' ? '' : 's'}`,
    vide: 'Aucune pièce dessinée.', dessiner: 'Dessiner ma maison',
    illisible: 'Le plan gardé ne se lit pas. Il n\'a pas été touché.', ouvrir: 'Ouvrir la maison 3D',
  };
  const T = TEXTES;

  // ---------------- Calculs (sans document)
  /** Les mesures de la maison 3D (pages/maison-3d.js : hauteur des murs, d'un étage). */
  const MUR = 2.6, ETAGE = 2.9;
  /** Les sols de la maquette (repris de la maison 3D quand elle est chargée, sinon ceux-ci). */
  const SOLS = { parquet: '#c9a37b', parquet_clair: '#e3cfae', carrelage: '#eceff3', moquette: '#d9cfe8', faience: '#d5ecf8', pelouse: '#4f9e5a', beton: '#c3c7cc' };
  const couleur = (c, defaut) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : defaut);
  const fini = (v) => typeof v === 'number' && Number.isFinite(v);
  /** Une couleur « #rrggbb » assombrie (k < 1) ou éclaircie (k > 1). */
  function teinte(c, k) {
    const n = parseInt(c.slice(1), 16), f = (x) => Math.max(0, Math.min(255, Math.round(k <= 1 ? x * k : x + (255 - x) * (k - 1))));
    return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => f(x).toString(16).padStart(2, '0')).join('')}`;
  }
  /** La vue de biais : (x, y, z) en mètres vers l'écran. */
  const C = Math.cos(Math.PI / 6), S = Math.sin(Math.PI / 6);
  const proj = (x, y, z) => [(x - y) * C, (x + y) * S - z];
  /** Les pièces lues sans confiance (une donnée abîmée ne fait rien dessiner de faux). */
  function piecesLues(d) {
    return (Array.isArray(d && d.pieces) ? d.pieces : []).filter((r) => r && fini(r.x) && fini(r.y) && fini(r.l) && fini(r.p) && r.l > 0 && r.p > 0 && Number.isInteger(r.n) && r.n >= 0 && r.n < 8)
      .slice(0, 200);
  }
  /**
   * Les polygones de l'aperçu, dans l'ordre où les peindre (le plus loin d'abord) : pour chaque pièce, son sol, puis
   * ses deux murs du fond en entier, puis ses deux murs de devant coupés bas (on voit dedans). Une pièce sans murs : son
   * sol seulement. Rend aussi la boîte qui les contient. Pur.
   */
  function polygones(d, sols = SOLS) {
    const mur = couleur(d && d.mur, '#f2ede4'), out = [];
    const pieces = piecesLues(d).map((r, i) => ({ r, i })).sort((a, b) => a.r.n - b.r.n || (a.r.x + a.r.l / 2 + a.r.y + a.r.p / 2) - (b.r.x + b.r.l / 2 + b.r.y + b.r.p / 2) || a.i - b.i);
    const face = (pts, fill, sorte) => out.push({ pts: pts.map((p) => proj(...p)), fill, sorte });
    // Une pièce couverte par une pièce de l'étage du dessus (au milieu) : ses murs de devant montent en entier (on ne
    // verrait pas dedans) ; les autres sont coupées bas, comme une maison de poupée.
    const toutes = pieces.map((x) => x.r);
    const couverte = (r) => { const cx = r.x + r.l / 2, cy = r.y + r.p / 2; return toutes.some((q) => q.n === r.n + 1 && cx > q.x && cx < q.x + q.l && cy > q.y && cy < q.y + q.p); };
    for (const { r } of pieces) {
      const z = r.n * ETAGE, x0 = r.x, y0 = r.y, x1 = r.x + r.l, y1 = r.y + r.p, sol = couleur(sols[r.sol], '#c3c7cc');
      face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], r.allumee === true ? '#ffc46b' : sol, r.allumee === true ? 'sol-allume' : 'sol');
      if (r.ouverte === true) continue;
      const plein = couverte(r), h = plein ? ETAGE : MUR, bas = plein ? ETAGE : 0.45;
      face([[x0, y0, z], [x1, y0, z], [x1, y0, z + h], [x0, y0, z + h]], teinte(mur, 0.93), 'mur');
      face([[x0, y0, z], [x0, y1, z], [x0, y1, z + h], [x0, y0, z + h]], teinte(mur, 0.82), 'mur');
      face([[x0, y1, z], [x1, y1, z], [x1, y1, z + bas], [x0, y1, z + bas]], teinte(mur, 0.88), 'mur');
      face([[x1, y0, z], [x1, y1, z], [x1, y1, z + bas], [x1, y0, z + bas]], teinte(mur, 0.76), 'mur');
      // Une pièce fermée par le dessus et vraiment allumée : sa lumière se voit à ses fenêtres de devant.
      if (plein && r.allumee === true) {
        const a = x0 + r.l * 0.3, b = x0 + r.l * 0.7, c = y0 + r.p * 0.3, d2 = y0 + r.p * 0.7, z0 = z + 0.9, z1 = z + 1.9;
        face([[a, y1, z0], [b, y1, z0], [b, y1, z1], [a, y1, z1]], '#ffc46b', 'fenetre-allumee');
        face([[x1, c, z0], [x1, d2, z0], [x1, d2, z1], [x1, c, z1]], '#ffc46b', 'fenetre-allumee');
      }
    }
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const f of out) for (const [x, y] of f.pts) { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
    return { faces: out, boite: out.length ? { x: bx0, y: by0, l: Math.max(1, bx1 - bx0), h: Math.max(1, by1 - by0) } : null };
  }
  const langue = () => { try { return document.documentElement.lang || undefined; } catch { return undefined; } };
  const nombre = (n, lg) => { try { return new Intl.NumberFormat(lg).format(n); } catch { return String(n); } };
  const entier = (v) => (Number.isInteger(v) && v >= 0 ? v : undefined);
  /** La fin du sous-titre : « 3 pièces · 5 appareils · touche pour visiter ». */
  function sous(e) {
    const d = e && (e.etat === 'ok' || e.etat === 'ancien') && e.donnee ? e.donnee : null;
    if (!d) return '';
    const lg = langue(), p = piecesLues(d).length, a = entier(d.appareils);
    return [T.pieces(nombre(p, lg)), a !== undefined ? T.appareils(nombre(a, lg)) : '', T.toucher].filter(Boolean).join(' · ');
  }
  /** Les lumières, seulement quand le serveur les a dites (propriétaire, appareils lus) ; sinon ''. */
  function lumieres(d, lg) {
    const l = d && d.lumieres && typeof d.lumieres === 'object' ? d.lumieres : null, n = l ? entier(l.allumees) : undefined;
    if (n === undefined) return '';
    if (n > 0) return T.allumees(nombre(n, lg));
    return l.toutesConnues === true ? T.eteintes : '';
  }

  // ---------------- Dessin (seulement quand l'hôte l'appelle)
  const CSS = `
:has(>.w3d-corps){display:flex;flex-direction:column}
.w3d-corps{flex:1 1 auto;min-height:0;min-width:0;display:flex;flex-direction:column;gap:8px;color:var(--ink,var(--text,inherit))}
.w3d-vue{flex:1 1 auto;min-height:72px;min-width:0;display:block;border-radius:12px;cursor:pointer;background:color-mix(in srgb,var(--muted,#8a8f99) 10%,transparent)}
.w3d-vue svg{display:block;width:100%;height:100%}
.w3d-vue polygon{stroke:rgba(20,23,28,.28);stroke-width:.04;stroke-linejoin:round}
.w3d-bas{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0}
.w3d-tag{font-size:12px;line-height:1.3;padding:4px 10px;border-radius:999px;background:color-mix(in srgb,var(--muted,#8a8f99) 16%,transparent);color:var(--muted,inherit);white-space:nowrap}
.w3d-btn{min-height:44px;min-width:44px;padding:4px 14px;margin-left:auto;border-radius:12px;border:1px solid var(--line,currentColor);background:transparent;color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.w3d-btn.w3d-prim{margin-left:0;background:var(--accent,#2F5BD3);color:var(--on-accent,#fff);border-color:transparent}
.w3d-btn:focus-visible{outline:2px solid var(--accent,currentColor);outline-offset:2px}
.w3d-calme{margin:0;font-size:13px;line-height:1.35;color:var(--muted,inherit)}
.w3d-vide{flex:1 1 auto;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:10px}`;
  function poserStyle() {
    const R = window.OdinWidgetsRendu;
    if (R && typeof R.poserStyle === 'function') R.poserStyle();
    if (document.getElementById('odinWidgetMaison3D')) return;
    const G = window.OdinGrille, tel = G && G.GRILLE && Number.isInteger(G.GRILLE.telephone) ? G.GRILLE.telephone : 700;
    const s = document.createElement('style'); s.id = 'odinWidgetMaison3D';
    s.textContent = `${CSS}
@media (min-width:${tel + 1}px){.fe-w>.w3d-corps{contain:size}}
@media (max-width:${tel}px){.w3d-vue{flex:none;height:170px}}`; document.head.append(s);
  }
  const NS = 'http://www.w3.org/2000/svg';
  function el(t, cls, texte) { const n = document.createElement(t); if (cls) n.className = cls; if (texte !== undefined) n.textContent = texte; return n; }
  const enModif = (n) => Boolean(n.closest('.fe-edit'));
  /** Ouvre la visite (ou l'aménagement d'un plan vide) ; rien en mode « Modifier », jamais sur l'écran de la maison. */
  function ouvrirVisite(n, o, amenager) {
    if (o && o.ecran === 'maison') return;
    n.addEventListener('click', (ev) => {
      ev.stopPropagation(); if (enModif(n)) return;
      const M = window.OdinMaison3D; if (!M || typeof M.ouvrir !== 'function') return;
      // Le focus revient au bouton à la fermeture ; depuis l'aperçu (hors du clavier), il revient au bouton de la carte.
      const retour = n.tagName === 'BUTTON' ? n : n.parentElement && n.parentElement.querySelector('.w3d-btn');
      M.ouvrir(retour || n, amenager ? { amenager: true } : {});
    });
  }
  function bouton(texte, o, amenager, prim) {
    const b = el('button', `w3d-btn${prim ? ' w3d-prim' : ''}`, texte); b.type = 'button';
    if (!(o && o.ecran === 'maison')) ouvrirVisite(b, o, amenager);
    return b;
  }
  function calme(texte, o, b) {
    poserStyle();
    const c = el('div', 'w3d-corps'), v = el('div', 'w3d-vide'); v.append(el('p', 'w3d-calme', texte));
    if (b && !(o && o.ecran === 'maison')) v.append(b);
    c.append(v); return c;
  }
  /** Le corps : l'aperçu, ou un état calme (plan vide, illisible). Une donnée illisible : rien (null). */
  function dessiner(e, o) {
    if (e && e.etat === 'vide') {
      if (e.raison === 'plan_vide_a_dessiner') return calme(T.vide, o, bouton(T.dessiner, o, true, true));
      if (e.raison === 'plan_vide') return calme(T.vide, o, null);
      if (e.raison === 'plan_illisible') return calme(T.illisible, o, bouton(T.ouvrir, o, false, false));
      return null;
    }
    const d = e && e.donnee && typeof e.donnee === 'object' ? e.donnee : null;
    if (!d) return null;
    const M = window.OdinMaison3D, { faces, boite } = polygones(d, M && M.sols ? M.sols : SOLS);
    // Aucune pièce dessinée, mais des objets posés (le serveur dit « ok », comme la visite) : la carte le dit et garde
    // la visite ; jamais un corps vide (l'hôte dirait alors, à tort, que la lecture n'a pas répondu).
    if (!boite) return Array.isArray(d.pieces) && d.pieces.length === 0 ? calme(T.vide, o, bouton(T.visiter, o, false, true)) : null;
    poserStyle();
    const lg = langue(), c = el('div', 'w3d-corps'), vue = el('div', 'w3d-vue');
    const niveaux = Math.max(1, entier(d.niveaux) || 1, ...piecesLues(d).map((r) => r.n + 1));
    // L'aperçu se lit comme une image ; le bouton « Visiter en 3D » est la cible du clavier (une seule par carte).
    vue.setAttribute('role', 'img'); vue.setAttribute('aria-label', T.apercu(T.pieces(nombre(piecesLues(d).length, lg)), T.etages(nombre(niveaux, lg)))); vue.title = T.visiterLong;
    const svg = document.createElementNS(NS, 'svg'), m = Math.max(boite.l, boite.h) * 0.06;
    svg.setAttribute('viewBox', `${boite.x - m} ${boite.y - m} ${boite.l + 2 * m} ${boite.h + 2 * m}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    for (const f of faces) {
      const p = document.createElementNS(NS, 'polygon');
      p.setAttribute('points', f.pts.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' '));
      p.setAttribute('fill', f.fill);
      svg.append(p);
    }
    vue.append(svg); ouvrirVisite(vue, o, false);
    const bas = el('div', 'w3d-bas'), lum = lumieres(d, lg);
    if (lum) bas.append(el('span', 'w3d-tag', lum));
    if (!(o && o.ecran === 'maison')) { const b = bouton(T.visiter, o, false, false); b.setAttribute('aria-label', T.visiterLong); bas.append(b); }
    c.append(vue, bas);
    return c;
  }

  window.OdinWidgetMaison3D = { TEXTES, CSS, polygones, sous, lumieres, teinte, proj };
  // La déclaration (lue par pages/widgets-rendu.js, quel que soit l'ordre de chargement). La taille de la maquette :
  // 6 × 4 (4 × 3 au plus petit ; 4 × 3 au téléphone). Hestia garde le plan : le tiroir ne la propose qu'à qui a Hestia
  // dans sa liste d'applis ; jamais sur l'écran de la maison (la même marque que sa sorte, maison3d/widget.ts).
  (window.OdinWidgetsFamilles = window.OdinWidgetsFamilles || []).push({ famille: 'maison', sortes: [
    { sorte: 'maison_3d', appli: 'gladsheim', jamaisALaMaison: true, titre: T.titre, quoi: T.quoi, symbole: '▦', poser: { c: 6, r: 4, pc: 4, pr: 3 },
      vides: ['plan_vide_a_dessiner', 'plan_vide', 'plan_illisible'], sous, dessiner },
  ] });
})();
