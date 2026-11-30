// La maison en 3D : « visiter » (maquette validée, lot 55 ; sa réponse 25 : la version du 17/11, avec ses étages, ses
// portes, ses fenêtres, son toit, la vue en façade et la vue de l'intérieur).
//   - Le plan vient du serveur (GET /api/widgets/donnees?plan=maison) : le propriétaire et les membres le lisent ; le
//     serveur décide de tout (droitSurPlan, planPour : un membre ne reçoit pas l'appareil qu'il n'a pas le droit de voir).
//   - Visiter seulement : choisir l'étage, tourner, incliner, zoomer, façade ou intérieur, le toit montré ou non, la nuit.
//     Survoler (ou toucher) une pièce ou un objet dit son nom ; un objet relié à un appareil dit l'état VRAI de cet
//     appareil, quand le serveur l'a donné à cette personne ; sinon rien. Rien ne se commande d'ici, rien ne s'écrit.
//   - Dessiné par Odin, sans bibliothèque : WebGL (le plus léger pour le processeur : le dessin est fait une fois,
//     chaque image ne change que la caméra). Une image n'est dessinée que quand quelque chose change : rien ne bouge
//     seul ; « moins d'animations » (l'appareil) : la caméra saute au lieu de glisser ; page cachée : plus rien n'est
//     dessiné, et le relevé des appareils s'arrête.
//   - Plan vide : la page le dit (l'outil pour dessiner sa maison, « Aménager », vient au lot suivant).
//   - Tout est créé élément par élément ; un nom tapé par lui est toujours posé comme du texte (jamais du HTML).
//     Tous les mots sont dans MOTS.
// Où elle s'ouvre (en attendant son entrée dans les menus, lot 57) : un lien sur la page de Hestia.
// API : window.OdinMaison3D = { MOTS, ouvrir, monter, construire, opens, nomPiece, texteEtat }.
(() => {
  'use strict';
  const W = typeof window !== 'undefined' ? window : globalThis;
  if (W.OdinMaison3D) return;

  // ---------------------------------------------------------------- les mots
  const MOTS = {
    titre: 'Maison 3D',
    aide: 'Glisse pour tourner, molette ou pincement pour zoomer. Touche la maison pour entrer dans une pièce.',
    clavier: 'Au clavier : les flèches tournent et inclinent, + et − zooment.',
    vue: 'Vue', facade: 'Façade', interieur: 'Intérieur', toit: 'Toit', etages: 'Étages', tous: 'Tous', pieces: 'Pièces',
    rdc: 'Rez-de-chaussée', rdcCourt: 'RDC', etage: (n) => `Étage ${n}`,
    zoomer: 'Zoomer', dezoomer: 'Dézoomer', tourner: 'Tourner', incliner: 'Incliner', vueBouton: 'Façade ou intérieur', nuit: 'Nuit', recentrer: 'Recentrer',
    fermer: 'Fermer', toute: 'Toute la maison', appareils: (n) => (n === 1 ? '1 appareil' : `${n} appareils`), aucunAppareil: 'Aucun appareil posé dans cette pièce.',
    vide: 'Aucune pièce dessinée.', videSuite: 'Le dessin des pièces viendra avec « Aménager ».',
    charge: 'Chargement du plan…', refuse: 'Le plan de la maison est réservé au propriétaire et aux membres de la maison.',
    eteinte: 'Hestia est désactivée : le plan n\'est pas lu.', illisible: 'Le plan gardé ne se lit pas. Il n\'a pas été touché.',
    panne: 'Odin ne répond pas.', reessayer: 'Réessayer', sansGl: 'Ce navigateur ne sait pas dessiner en 3D : les pièces restent dans la liste.',
    sansEtats: 'L\'état des appareils n\'a pas pu être lu.',
    scene: (p, e) => `Maison en 3D : ${p === 1 ? '1 pièce' : `${p} pièces`}, ${e === 1 ? '1 étage' : `${e} étages`}.`,
    piece: 'Pièce', dans: (n) => `Dans : ${n}`,
    allume: 'Allumé', eteint: 'Éteint', verrouillee: 'Verrouillée', ouverte: 'Ouverte', muet: 'Sans nouvelles', retire: 'Appareil retiré',
    lienTitre: 'Maison 3D', lienTexte: 'Ta maison en 3D : touche-la pour la visiter.', lienBouton: 'Visiter la maison 3D',
    sortes: {
      canape: 'Canapé', table_basse: 'Table basse', meuble_tele: 'Meuble télé', lit: 'Lit', armoire: 'Armoire', bureau: 'Bureau', chaise: 'Chaise',
      plan_travail: 'Plan de travail', frigo: 'Frigo', table: 'Table à manger', baignoire: 'Baignoire', lavabo: 'Lavabo', plante: 'Plante', arbre: 'Arbre',
      piscine: 'Piscine', tapis: 'Tapis', lumiere: 'Ampoule', ruban: 'Ruban LED', tele: 'Télé', camera: 'Caméra', ventilateur: 'Ventilateur', clim: 'Clim',
      enceinte: 'Enceinte', prise: 'Prise', serrure: 'Serrure', capteur: 'Capteur',
    },
  };

  // ---------------------------------------------------------------- les mesures et le dessin de la maquette du 17/11
  const WALLH = 2.6, FH = 2.9;
  /** Les meubles : largeur, profondeur, hauteur (m) et couleur (la maquette). */
  const MEUBLES = {
    canape: [3, 1.1, 0.8, '#6b7a99'], table_basse: [1.6, 0.9, 0.42, '#a07850'], meuble_tele: [2.4, 0.5, 0.5, '#2b2f3a'], lit: [2.4, 3, 0.55, '#e9e3d6'],
    armoire: [2, 0.6, 2, '#b08a62'], bureau: [2.6, 0.9, 0.75, '#c9a97a'], chaise: [0.6, 0.6, 0.9, '#55607a'], plan_travail: [4.6, 0.8, 0.9, '#dfe6ee'],
    frigo: [0.9, 0.8, 1.9, '#cfd8e3'], table: [2, 1.2, 0.75, '#a07850'], baignoire: [1.6, 2.8, 0.6, '#f4f8fb'], lavabo: [1, 0.5, 0.85, '#f4f8fb'],
    plante: [0.6, 0.6, 1.2, '#2f8f4e'], arbre: [1.4, 1.4, 2.6, '#2f8f4e'], piscine: [3.5, 2, 0.04, '#22b8e6'], tapis: [3, 2, 0.02, '#c9b8e8'],
  };
  /** Les appareils : la hauteur de leur pastille (m). */
  const HAUT_PASTILLE = { lumiere: 2.3, ruban: 0.35, tele: 1.6, camera: 2.2, ventilateur: 2.6, clim: 2.5, enceinte: 1.3, prise: 1.4, serrure: 1.4, capteur: 1.4 };
  const SOLS = { parquet: '#c9a37b', parquet_clair: '#e3cfae', carrelage: '#eceff3', moquette: '#d9cfe8', faience: '#d5ecf8', pelouse: '#4f9e5a', beton: '#c3c7cc' };
  /** Le dessin de chaque appareil dans sa pastille (chemins de 24 × 24). */
  const GLYPHES = {
    lumiere: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
    ruban: 'M3 12h18M5 9v6M9 9v6M13 9v6M17 9v6',
    tele: 'M3 5h18v12H3zM8 21h8',
    camera: 'M3 7h12v10H3zM15 10l6-3v10l-6-3',
    ventilateur: 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 10c0-4 1-7 4-7M14 12c4 0 7 1 7 4M12 14c0 4-1 7-4 7M10 12c-4 0-7-1-7-4',
    clim: 'M12 2v20M4 7l16 10M4 17l16-10',
    enceinte: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M21 16a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
    prise: 'M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0',
    serrure: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    capteur: 'M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z',
  };
  const COTES = { n: [0, -1], s: [0, 1], o: [-1, 0], e: [1, 0] };

  // ---------------------------------------------------------------- petits outils
  const el = (t, a = {}, ...kids) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k === 'class') n.className = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat(9)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  const NS = 'http://www.w3.org/2000/svg';
  const icone = (d) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); s.append(p); return s; };
  const ICONES = {
    zin: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M21 21l-5-5M11 8v6M8 11h6', zout: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M21 21l-5-5M8 11h6',
    tourner: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5', incliner: 'M4 18h16M6 18l6-12 6 12', couches: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
    lune: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z', recentrer: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', fermer: 'M6 6l12 12M18 6L6 18', retour: 'M15 5l-7 7 7 7',
    maison: 'M3 11l9-8 9 8v10H3zM9 21v-6h6v6',
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduit = () => { try { return W.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true; } catch { return false; } };
  const hex = (c) => { const m = /^#([0-9a-f]{6})$/i.exec(String(c)); const n = m ? parseInt(m[1], 16) : 0x999999; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const melange = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const langue = () => { try { return document.documentElement.lang || undefined; } catch { return undefined; } };
  const nombreTexte = (v) => { try { return new Intl.NumberFormat(langue(), { maximumFractionDigits: 1 }).format(v); } catch { return String(v); } };
  /** Le sens d'écriture d'un nom (pour l'étiquette dessinée) : celui de sa première lettre forte. */
  const sens = (t) => { const m = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.exec(String(t)); return m && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(m[0]) ? 'rtl' : 'ltr'; };
  const nomEtage = (l, court) => (l === 0 ? (court ? MOTS.rdcCourt : MOTS.rdc) : MOTS.etage(l));
  const nomPiece = (p) => (p && p.nom) || MOTS.piece;
  const nomObjet = (o) => (o && o.nom) || MOTS.sortes[o?.sorte] || '';
  const estAppareil = (o) => Object.hasOwn(HAUT_PASTILLE, o?.sorte);
  /** La phrase de l'état d'un objet relié ; vide : rien à dire (on ne sait pas, ou pas le droit). */
  function texteEtat(e) {
    if (!e || typeof e !== 'object') return '';
    if (e.lien === 'retire') return MOTS.retire;
    if (e.muet) return MOTS.muet;
    if (typeof e.valeur === 'number' && Number.isFinite(e.valeur)) return `${nombreTexte(e.valeur)}${e.unite ? ` ${String(e.unite).slice(0, 12)}` : ''}`;
    if (e.verrou === true) return MOTS.verrouillee;
    if (e.verrou === false) return MOTS.ouverte;
    if (e.marche === true) return MOTS.allume;
    if (e.marche === false) return MOTS.eteint;
    return '';
  }

  // ---------------------------------------------------------------- la géométrie (pure : essayée sans navigateur)
  /** Les ouvertures d'un mur de longueur `len` (la maquette du 17/11) : de a à b le long du mur, de z1 à z2 en hauteur. */
  function opens(len, t) {
    if (t === 'fenetre') { if (len < 1.6) return []; const n = clamp(Math.floor(len / 2.6), 1, 16); return Array.from({ length: n }, (_, i) => { const c = len * (i + 0.5) / n; return { a: c - 0.6, b: c + 0.6, z1: 0.9, z2: 2.15, k: 'verre' }; }); }
    if (t === 'baie') { const w = Math.min(len - 0.8, Math.max(2, len * 0.62)); return w > 0.3 ? [{ a: (len - w) / 2, b: (len + w) / 2, z1: 0.04, z2: 2.3, k: 'verre' }] : []; }
    if (t === 'porte_fenetre') return len > 2 ? [{ a: len / 2 - 0.9, b: len / 2 + 0.9, z1: 0.04, z2: 2.3, k: 'verre' }] : [];
    if (t === 'porte') return len > 1.2 ? [{ a: len / 2 - 0.5, b: len / 2 + 0.5, z1: 0, z2: 2.2, k: 'porte' }, ...(len >= 5 ? [{ a: 0.7, b: 1.9, z1: 0.9, z2: 2.15, k: 'verre' }, { a: len - 1.9, b: len - 0.7, z1: 0.9, z2: 2.15, k: 'verre' }] : [])] : [];
    if (t === 'passage') return len > 1.1 ? [{ a: len / 2 - 0.45, b: len / 2 + 0.45, z1: 0, z2: 2.1, k: 'vide' }] : [];
    return [];
  }

  /** Un tampon de sommets : position (3), couleur (4), coupe (3 : la normale du mur et le pied du mur). */
  class Tampon {
    constructor() { this.f = new Float32Array(4096); this.n = 0; }
    pousser(x, y, z, c, cut) {
      if (this.n + 10 > this.f.length) { const g = new Float32Array(this.f.length * 2); g.set(this.f); this.f = g; }
      const f = this.f, i = this.n; f[i] = x; f[i + 1] = y; f[i + 2] = z; f[i + 3] = c[0]; f[i + 4] = c[1]; f[i + 5] = c[2]; f[i + 6] = c[3];
      f[i + 7] = cut ? cut[0] : 0; f[i + 8] = cut ? cut[1] : 0; f[i + 9] = cut ? cut[2] : -1e9; this.n += 10;
    }
    /** Un quadrilatère p0 p1 p2 p3 (deux triangles). */
    quad(p, c, cut) { const t = [0, 1, 2, 0, 2, 3]; for (const k of t) this.pousser(p[k][0], p[k][1], p[k][2], c, cut); }
    get sommets() { return this.n / 10; }
    donnees() { return this.f.subarray(0, this.n); }
  }

  /** L'ombre d'une face selon sa direction (le dessus plein, les côtés plus sombres, comme la maquette). */
  const ombre = (c, nx, ny, nz) => { const k = nz > 0.5 ? 1 : nz < -0.5 ? 0.55 : Math.abs(ny) > Math.abs(nx) ? 0.86 : 0.74; return [c[0] * k, c[1] * k, c[2] * k]; };
  function boite(t, x, y, z, w, d, h, c, a = 1, dessous = false) {
    const X = x + w, Y = y + d, Z = z + h, f = (rgb) => [rgb[0], rgb[1], rgb[2], a];
    t.quad([[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], f(ombre(c, 0, 0, 1)));
    t.quad([[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]], f(ombre(c, 0, 1, 0)));
    t.quad([[x, y, z], [X, y, z], [X, y, Z], [x, y, Z]], f(ombre(c, 0, -1, 0)));
    t.quad([[x, y, z], [x, Y, z], [x, Y, Z], [x, y, Z]], f(ombre(c, -1, 0, 0)));
    t.quad([[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]], f(ombre(c, 1, 0, 0)));
    if (dessous) t.quad([[x, y, z], [X, y, z], [X, Y, z], [x, Y, z]], f(ombre(c, 0, 0, -1)));
  }

  /**
   * Construit ce qu'il faut dessiner pour cette vue : les sommets opaques et transparents, les boîtes à toucher, les
   * étiquettes des pièces et les pastilles des appareils. `vue` : { mode: 'facade'|'interieur', etage: null|n, toit,
   * nuit }, `etats` : l'état des objets reliés (par identifiant d'objet). Pur.
   */
  function construire(plan, vue, etats = {}) {
    const pieces = Array.isArray(plan?.pieces) ? plan.pieces : [], objets = Array.isArray(plan?.objets) ? plan.objets : [];
    const style = plan?.style ?? {}, cMur = hex(style.mur ?? '#f2ede4'), cHuis = hex(style.huisserie ?? '#1c1f26');
    const niveaux = Math.max(1, Number(plan?.niveaux) || 1, ...pieces.map((p) => (p.niveau | 0) + 1), ...objets.map((o) => (o.niveau | 0) + 1));
    const haut = niveaux - 1, maxV = vue.etage == null ? haut : vue.etage, interieur = vue.mode === 'interieur' || vue.etage != null;
    const visible = (o) => (o.niveau | 0) <= maxV;
    const opaque = new Tampon(), verre = new Tampon(), touches = [], etiquettes = [], pastilles = [];
    // Une pièce et les pièces voisines (même étage) : un mur partagé n'est dessiné qu'une fois.
    const voisin = (r, s) => { const [nx, ny] = COTES[s], cx = r.x + r.largeur / 2 + nx * (r.largeur / 2 + 0.1), cy = r.y + r.profondeur / 2 + ny * (r.profondeur / 2 + 0.1); return pieces.find((o) => o !== r && o.niveau === r.niveau && cx > o.x && cx < o.x + o.largeur && cy > o.y && cy < o.y + o.profondeur); };
    const exterieur = (r, s) => { const v = voisin(r, s); return !v || Boolean(v.ouverte); };
    const couverte = (r) => pieces.some((o) => o.niveau === r.niveau + 1 && o.niveau <= maxV && r.x + r.largeur / 2 > o.x && r.x + r.largeur / 2 < o.x + o.largeur && r.y + r.profondeur / 2 > o.y && r.y + r.profondeur / 2 < o.y + o.profondeur);
    const pieceDe = (o) => { const x = o.x + 0.1, y = o.y + 0.1; for (let i = pieces.length - 1; i >= 0; i--) { const r = pieces[i]; if (r.niveau === o.niveau && x >= r.x && x <= r.x + r.largeur && y >= r.y && y <= r.y + r.profondeur) return r; } return undefined; };
    // Une pièce est éclairée quand une lumière ou un ruban posé dedans est vraiment allumé (l'état lu par Odin).
    const eclairees = new Set();
    for (const o of objets) if ((o.sorte === 'lumiere' || o.sorte === 'ruban') && etats[o.id]?.marche === true) { const r = pieceDe(o); if (r) eclairees.add(r.id); }
    const NUIT = [0.42, 0.47, 0.66], CHAUD = hex('#ff9a3c');
    const teinte = (c, lit) => (!vue.nuit ? c : lit ? melange(c, CHAUD, 0.35) : [c[0] * NUIT[0], c[1] * NUIT[1], c[2] * NUIT[2]]);
    const poteaux = new Set();
    for (const r of pieces) {
      if (!visible(r)) continue;
      const z0 = r.niveau * FH, lit = eclairees.has(r.id), L = r.largeur, P = r.profondeur;
      // Le sol, et la dalle sous un étage.
      opaque.quad([[r.x, r.y, z0], [r.x + L, r.y, z0], [r.x + L, r.y + P, z0], [r.x, r.y + P, z0]], [...teinte(hex(SOLS[r.sol] ?? SOLS.beton), lit), 1]);
      if (r.niveau > 0) boite(opaque, r.x, r.y, z0 - 0.4, L, P, 0.38, teinte(cHuis, false), 1, true);
      // Les murs, leurs fenêtres et leurs portes ; une pièce ouverte à l'étage : un garde-corps vitré.
      for (const s of ['n', 's', 'o', 'e']) {
        const ext = exterieur(r, s), v = s === 'o' || s === 'e', len = v ? P : L;
        let t = r.murs?.[s] || 'auto';
        if (r.ouverte) { if (!r.niveau || !ext) continue; t = 'garde_corps'; }
        else if (t === 'auto' && !ext && (s === 'n' || s === 'o')) continue;
        if (t === 'ouvert') continue;
        if (t === 'auto') t = ext ? (len >= 6.5 && s === 's' ? 'baie' : 'fenetre') : 'passage';
        const [nx, ny] = COTES[s], cut = [nx, ny, z0];
        // Un point du mur : `a` le long du mur, `z` en hauteur.
        const pt = (a, z) => (v ? [s === 'o' ? r.x : r.x + L, r.y + a, z0 + z] : [r.x + a, s === 'n' ? r.y : r.y + P, z0 + z]);
        const piece = (tp, a, b, z1, z2, c, alpha) => { if (b - a < 0.01 || z2 - z1 < 0.01) return; tp.quad([pt(a, z1), pt(b, z1), pt(b, z2), pt(a, z2)], [...c, alpha], cut); };
        const cM = teinte(ombre(cMur, v ? 1 : 0, v ? 0 : 1, 0), lit), cH = teinte(cHuis, false);
        if (t === 'garde_corps') { piece(verre, 0, len, 0, 1.05, [0.75, 0.86, 0.94], 0.35); piece(opaque, 0, len, 0.98, 1.05, cH, 1); continue; }
        const ops = opens(len, t).sort((p, q) => p.a - q.a); let c = 0;
        for (const o of ops) {
          piece(opaque, c, o.a, 0, WALLH, cM, 1); piece(opaque, o.a, o.b, 0, o.z1, cM, 1); piece(opaque, o.a, o.b, o.z2, WALLH, cM, 1);
          if (o.k === 'porte') piece(opaque, o.a, o.b, o.z1, o.z2, teinte(hex('#6a4630'), false), 1);
          else if (o.k === 'verre') {
            if (vue.nuit && lit) piece(opaque, o.a, o.b, o.z1, o.z2, hex('#ffc46b'), 1);
            else piece(verre, o.a, o.b, o.z1, o.z2, vue.nuit ? [0.1, 0.15, 0.27] : [0.72, 0.84, 0.93], vue.nuit ? 0.85 : 0.5);
          }
          c = o.b;
        }
        piece(opaque, c, len, 0, WALLH, cM, 1); piece(opaque, 0, len, WALLH - 0.1, WALLH, cH, 1);
      }
      if (!r.ouverte) {
        // Les poteaux des coins vers l'extérieur (une fois chacun).
        for (const [a, b, x, y] of [['n', 'o', 0, 0], ['n', 'e', L, 0], ['s', 'o', 0, P], ['s', 'e', L, P]]) {
          const k = `${r.niveau}:${(r.x + x).toFixed(2)}:${(r.y + y).toFixed(2)}`;
          if ((exterieur(r, a) || exterieur(r, b)) && !poteaux.has(k)) { poteaux.add(k); boite(opaque, r.x + x - 0.1, r.y + y - 0.1, z0, 0.2, 0.2, WALLH, teinte(cHuis, false)); }
        }
        // Le toit : sur une pièce qu'aucun étage montré ne couvre ; jamais à l'intérieur, ni quand il ne le veut pas.
        if (!interieur && vue.toit !== false && style.toit !== 'aucun' && !couverte(r)) {
          const d = (s) => (exterieur(r, s) ? 0.35 : 0), cT = style.toit === 'vegetal' ? hex('#4f8f45') : melange(cHuis, [1, 1, 1], 0.1);
          boite(opaque, r.x - d('o'), r.y - d('n'), z0 + WALLH, L + d('o') + d('e'), P + d('n') + d('s'), 0.3, teinte(cT, false), 1, true);
        }
      }
      touches.push({ sorte: 'piece', id: r.id, min: [r.x, r.y, z0], max: [r.x + L, r.y + P, z0 + (r.ouverte ? 1.05 : WALLH)] });
      if (interieur && !couverte(r)) etiquettes.push({ id: r.id, nom: nomPiece(r), sous: r.niveau ? nomEtage(r.niveau) : '', pos: [r.x + L / 2, r.y + P / 2, z0 + WALLH + 0.6] });
    }
    for (const o of objets) {
      if (!visible(o)) continue;
      const z0 = (o.niveau | 0) * FH, r = pieceDe(o), dedans = Boolean(r && !r.ouverte), e = etats[o.id];
      const m = MEUBLES[o.sorte];
      if (m) {
        let [w, d, h, c] = m; if (o.tourne) [w, d] = [d, w];
        const col = teinte(hex(c), r ? eclairees.has(r.id) : false);
        if (o.sorte === 'arbre') { boite(opaque, o.x + w / 2 - 0.15, o.y + d / 2 - 0.15, z0, 0.3, 0.3, 0.9, teinte(hex('#7a5a3a'), false)); boite(opaque, o.x, o.y, z0 + 0.9, w, d, 1.5, col); }
        else boite(opaque, o.x, o.y, z0 + 0.005, w, d, Math.max(0.02, h), col);
        touches.push({ sorte: 'objet', id: o.id, dedans, min: [o.x, o.y, z0], max: [o.x + w, o.y + d, z0 + h] });
        continue;
      }
      if (!estAppareil(o)) continue;
      // Les appareils : leur forme (télé, enceinte, clim, ruban) et une pastille.
      const allume = e?.marche === true;
      let w = 0.5, d = 0.5;
      if (o.sorte === 'tele') { w = 1.8; d = 0.12; if (o.tourne) [w, d] = [d, w]; boite(opaque, o.x, o.y, z0 + 0.5, w, d, 1, allume ? [0.29, 0.6, 1] : [0.07, 0.08, 0.1]); }
      else if (o.sorte === 'enceinte') boite(opaque, o.x, o.y, z0, 0.4, 0.4, 0.9, teinte(hex('#1f2430'), false));
      else if (o.sorte === 'clim') { w = 1.2; d = 0.3; if (o.tourne) [w, d] = [d, w]; boite(opaque, o.x, o.y, z0 + 1.9, w, d, 0.35, teinte(hex('#f1f5f9'), false)); }
      else if (o.sorte === 'ruban') { const lg = Number(o.longueur) > 0 ? Number(o.longueur) : 3; w = o.tourne ? 0.06 : lg; d = o.tourne ? lg : 0.06; boite(opaque, o.x, o.y, z0 + 0.04, w, d, 0.04, allume ? hex('#ff9f43') : teinte(hex('#9aa3ad'), false)); }
      const pos = [o.x + w / 2, o.y + d / 2, z0 + HAUT_PASTILLE[o.sorte]];
      touches.push({ sorte: 'objet', id: o.id, dedans, min: [o.x, o.y, z0], max: [o.x + w, o.y + d, pos[2]] });
      // Sous une pièce de l'étage du dessus (montré) : la pastille se cacherait derrière son sol.
      const couvert = pieces.some((q) => q.niveau === (o.niveau | 0) + 1 && q.niveau <= maxV && pos[0] > q.x && pos[0] < q.x + q.largeur && pos[1] > q.y && pos[1] < q.y + q.profondeur);
      pastilles.push({ id: o.id, sorte: o.sorte, dedans, couvert, pos, etat: e });
    }
    // Le sol autour : une ombre douce sous la maison.
    const b = bornes(plan), m = 3;
    const sol = new Tampon(); sol.quad([[b.x0 - m, b.y0 - m, -0.03], [b.x1 + m, b.y0 - m, -0.03], [b.x1 + m, b.y1 + m, -0.03], [b.x0 - m, b.y1 + m, -0.03]], vue.nuit ? [0.47, 0.59, 1, 0.05] : [0.5, 0.55, 0.6, 0.12]);
    return { opaque, verre, sol, touches, etiquettes, pastilles, niveaux, bornes: b };
  }
  /** L'étendue du plan (m), au moins 8 × 6 comme la maquette. */
  function bornes(plan) {
    let x0 = 0, y0 = 0, x1 = 8, y1 = 6;
    const pieces = Array.isArray(plan?.pieces) ? plan.pieces : [], objets = Array.isArray(plan?.objets) ? plan.objets : [];
    if (pieces.length || objets.length) { x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity; }
    for (const r of pieces) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.largeur); y1 = Math.max(y1, r.y + r.profondeur); }
    for (const o of objets) { x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y); x1 = Math.max(x1, o.x + 1); y1 = Math.max(y1, o.y + 1); }
    if (x1 - x0 < 4) x1 = x0 + 4; if (y1 - y0 < 4) y1 = y0 + 4;
    return { x0, y0, x1, y1 };
  }

  // ---------------------------------------------------------------- les matrices (colonnes d'abord, comme WebGL)
  const M = {
    mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
    perspective(fovy, asp, near, far) { const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far); return new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]); },
    regard(e, c, u) {
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
      let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
    },
    inverse(m) {
      const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
      const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
      const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!det) return undefined; det = 1 / det;
      return new Float32Array([(a11 * b11 - a12 * b10 + a13 * b09) * det, (a02 * b10 - a01 * b11 - a03 * b09) * det, (a31 * b05 - a32 * b04 + a33 * b03) * det, (a22 * b04 - a21 * b05 - a23 * b03) * det,
        (a12 * b08 - a10 * b11 - a13 * b07) * det, (a00 * b11 - a02 * b08 + a03 * b07) * det, (a32 * b02 - a30 * b05 - a33 * b01) * det, (a20 * b05 - a22 * b02 + a23 * b01) * det,
        (a10 * b10 - a11 * b08 + a13 * b06) * det, (a01 * b08 - a00 * b10 - a03 * b06) * det, (a30 * b04 - a31 * b02 + a33 * b00) * det, (a21 * b02 - a20 * b04 - a23 * b00) * det,
        (a11 * b07 - a10 * b09 - a12 * b06) * det, (a00 * b09 - a01 * b07 + a02 * b06) * det, (a31 * b01 - a30 * b03 - a32 * b00) * det, (a20 * b03 - a21 * b01 + a22 * b00) * det]);
    },
    point(m, p) { const x = p[0], y = p[1], z = p[2], w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w, w]; },
  };
  /** Le rayon contre une boîte : la distance d'entrée, ou rien. */
  function rayonBoite(o, d, min, max) {
    let t0 = -Infinity, t1 = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (o[i] < min[i] || o[i] > max[i]) return undefined; continue; }
      let a = (min[i] - o[i]) / d[i], b = (max[i] - o[i]) / d[i]; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return undefined;
    }
    return t1 < 0 ? undefined : Math.max(0, t0);
  }

  // ---------------------------------------------------------------- le dessin WebGL
  const VS = 'attribute vec3 aP;attribute vec4 aC;attribute vec3 aK;uniform mat4 uM;uniform vec2 uD;uniform float uCoupe;varying vec4 vC;void main(){vec3 p=aP;if(uCoupe>0.5&&dot(aK.xy,uD)>0.2){p.z=min(p.z,aK.z+0.06);}gl_Position=uM*vec4(p,1.0);vC=aC;}';
  const FS = 'precision mediump float;varying vec4 vC;void main(){gl_FragColor=vec4(vC.rgb*vC.a,vC.a);}';
  function moteur(canvas) {
    let gl = null;
    try { gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power', preserveDrawingBuffer: false }); } catch { gl = null; }
    if (!gl) return null;
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const A = { p: gl.getAttribLocation(prog, 'aP'), c: gl.getAttribLocation(prog, 'aC'), k: gl.getAttribLocation(prog, 'aK') };
    const U = { m: gl.getUniformLocation(prog, 'uM'), d: gl.getUniformLocation(prog, 'uD'), coupe: gl.getUniformLocation(prog, 'uCoupe') };
    const tampons = { opaque: { b: gl.createBuffer(), n: 0 }, verre: { b: gl.createBuffer(), n: 0 }, sol: { b: gl.createBuffer(), n: 0 } };
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const lier = (b) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(A.p); gl.vertexAttribPointer(A.p, 3, gl.FLOAT, false, 40, 0);
      gl.enableVertexAttribArray(A.c); gl.vertexAttribPointer(A.c, 4, gl.FLOAT, false, 40, 12);
      gl.enableVertexAttribArray(A.k); gl.vertexAttribPointer(A.k, 3, gl.FLOAT, false, 40, 28);
    };
    return {
      gl,
      charger(scene) { for (const k of ['opaque', 'verre', 'sol']) { const t = scene[k]; gl.bindBuffer(gl.ARRAY_BUFFER, tampons[k].b); gl.bufferData(gl.ARRAY_BUFFER, t.donnees(), gl.STATIC_DRAW); tampons[k].n = t.sommets; } },
      dessiner(mvp, dir, coupe, w, h) {
        gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(U.m, false, mvp); gl.uniform2f(U.d, dir[0], dir[1]); gl.uniform1f(U.coupe, coupe ? 1 : 0);
        gl.enable(gl.BLEND); gl.depthMask(false); if (tampons.sol.n) { lier(tampons.sol.b); gl.drawArrays(gl.TRIANGLES, 0, tampons.sol.n); }
        gl.disable(gl.BLEND); gl.depthMask(true); if (tampons.opaque.n) { lier(tampons.opaque.b); gl.drawArrays(gl.TRIANGLES, 0, tampons.opaque.n); }
        gl.enable(gl.BLEND); gl.depthMask(false); if (tampons.verre.n) { lier(tampons.verre.b); gl.drawArrays(gl.TRIANGLES, 0, tampons.verre.n); }
        gl.depthMask(true); gl.disable(gl.BLEND);
      },
      vider() { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); },
      liberer() { try { for (const t of Object.values(tampons)) gl.deleteBuffer(t.b); gl.deleteProgram(prog); gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* déjà perdu */ } },
    };
  }

  // ---------------------------------------------------------------- l'habillage
  const CSS = `
.m3{position:relative;display:block;height:100%;min-height:520px;overflow:hidden;background:radial-gradient(ellipse at 50% 30%,var(--panel2),var(--bg) 75%);color:var(--ink);font:inherit;border-radius:inherit}
.m3.nuit{background:radial-gradient(ellipse at 50% 80%,#24336a,#0a0f24 70%)}
.m3-scene{position:absolute;inset:0;touch-action:none;cursor:grab;outline:none}
.m3-scene:active{cursor:grabbing}
.m3-scene:focus-visible{box-shadow:inset 0 0 0 3px var(--accent)}
.m3-scene canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.m3-panel,.m3-ctl{background:var(--panel);border:1px solid var(--line);box-shadow:var(--shadow,0 8px 24px rgba(0,0,0,.2));color:var(--ink)}
.m3.nuit .m3-panel,.m3.nuit .m3-ctl{background:rgba(14,20,44,.86);color:#eef2ff;border-color:rgba(255,255,255,.16);--ink:#eef2ff;--muted:#aab4d4;--panel2:rgba(255,255,255,.08);--line:rgba(255,255,255,.18)}
.m3-panel{position:absolute;top:16px;right:16px;width:300px;max-height:calc(100% - 32px);overflow:auto;padding:14px;display:flex;flex-direction:column;gap:10px;border-radius:16px;box-sizing:border-box;z-index:2}
.m3-hd{display:flex;gap:10px;align-items:flex-start}
.m3-hd>div{flex:1;min-width:0}
.m3-hd b{font-size:16px;display:block;overflow-wrap:anywhere}
.m3-hd small,.m3-mut{color:var(--muted);font-size:12.5px;line-height:1.4;display:block}
.m3-panel h3{margin:4px 0 0;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:600}
.m3-seg{display:flex;gap:4px;padding:3px;border-radius:12px;background:var(--panel2);border:1px solid var(--line);flex-wrap:wrap}
.m3-seg button{flex:1 1 auto;border:0;background:transparent;color:var(--ink);font:inherit;font-weight:600;font-size:13px;min-height:44px;padding:0 10px;border-radius:9px;cursor:pointer}
.m3-seg button[aria-pressed=true]{background:var(--accent);color:var(--on-accent,#fff)}
.m3-puces{display:flex;flex-wrap:wrap;gap:6px}
.m3-puces button,.m3-bt{min-height:44px;min-width:44px;border-radius:12px;border:1px solid var(--line);background:var(--panel2);color:var(--ink);font:inherit;font-size:13px;padding:0 12px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.m3-puces button[aria-pressed=true]{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.m3-rb{width:44px;height:44px;min-width:44px;border-radius:50%;border:1px solid var(--line);background:var(--panel2);color:var(--ink);display:inline-grid;place-items:center;cursor:pointer;padding:0}
.m3-rb[aria-pressed=true]{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent)}
.m3 button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.m3-ctl{position:absolute;left:calc(50% - 158px);transform:translateX(-50%);bottom:18px;display:flex;gap:6px;padding:6px;border-radius:26px;z-index:2}
.m3-liste{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}
.m3-liste li{display:flex;gap:10px;align-items:center;min-height:44px;padding:4px 8px;border-radius:10px;background:var(--panel2)}
.m3-liste li span{flex:1;min-width:0;overflow-wrap:anywhere}
.m3-liste li small{color:var(--muted);white-space:nowrap}
.m3-bulle{position:absolute;z-index:3;pointer-events:none;max-width:240px;padding:6px 10px;border-radius:10px;background:var(--panel);color:var(--ink);border:1px solid var(--line);box-shadow:0 6px 16px rgba(0,0,0,.25);font-size:13px;line-height:1.35;overflow-wrap:anywhere}
.m3-bulle small{display:block;color:var(--muted)}
.m3-vide{position:absolute;left:0;right:316px;top:0;bottom:0;display:grid;place-items:center;text-align:center;padding:24px;z-index:1}
.m3-vide p{margin:6px 0;max-width:420px}
.m3-vide b{font-size:18px}
@media (max-width:700px){
.m3-panel{top:auto;bottom:10px;left:10px;right:10px;width:auto;max-height:38%}
.m3-scene{bottom:calc(38% + 20px)}
.m3-ctl{bottom:auto;top:10px;left:50%}
.m3-vide{right:0;bottom:38%}
}
dialog.m3-fen{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:var(--bg);color:var(--ink)}
dialog.m3-fen::backdrop{background:rgba(0,0,0,.5)}
dialog.m3-fen .m3{height:100%;min-height:0}
.m3-lien{display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:14px 16px;border-radius:16px;border:1px solid var(--line);background:var(--panel)}
.m3-lien>div{flex:1 1 220px;min-width:0}
.m3-lien b{display:block;font-size:15px}
.m3-lien .m3-bt{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent);font-weight:600}
@media (pointer:coarse){.m3-clavier{display:none}}
@media (prefers-reduced-motion:reduce){.m3 *{transition:none!important;animation:none!important}}
`;
  const poserStyle = () => { if (document.getElementById('m3-style')) return; const s = document.createElement('style'); s.id = 'm3-style'; s.textContent = CSS; document.head.append(s); };

  // ---------------------------------------------------------------- la page
  /**
   * Monte la visite dans `host`. `o.fermer` : un bouton « Fermer » dans le panneau (la fenêtre l'utilise). Rend
   * { detruire } : tout est rendu (contexte de dessin, minuteries, écouteurs).
   */
  function monter(host, o = {}) {
    poserStyle();
    const V = { rz: -24, tl: 58, zm: 1, cible: null, mode: 'facade', etage: null, toit: true, nuit: (() => { const h = new Date().getHours(); return h >= 18 || h < 7; })(), focus: null, pointe: null };
    let donnees = null, scene = null, gl = null, glEssaye = false, image = 0, anim = 0, detruit = false, minuterie = 0, enCours = false, derniereMvp = null, derniereInv = null;
    const racine = el('div', { class: 'm3' }), zone = el('div', { class: 'm3-scene', tabindex: '0', role: 'application', 'aria-label': MOTS.titre });
    const toile = el('canvas'), dessus = el('canvas', { 'aria-hidden': 'true' }), bulle = el('div', { class: 'm3-bulle', hidden: true, 'aria-hidden': 'true' });
    const panneau = el('div', { class: 'm3-panel' }), ctl = el('div', { class: 'm3-ctl', role: 'toolbar', 'aria-label': MOTS.vue, hidden: true });
    zone.append(toile, dessus); racine.append(zone, bulle, panneau, ctl); host.replaceChildren(racine);
    const ctx2 = dessus.getContext('2d');

    // ---- la caméra
    const telephone = () => { try { return W.matchMedia?.('(max-width:700px)').matches === true; } catch { return false; } };
    const largeurPanneau = () => (telephone() ? 0 : 316);
    const cibleDepart = () => { const b = scene?.bornes ?? { x0: 0, y0: 0, x1: 8, y1: 6 }; return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, V.etage != null ? V.etage * FH + 1 : (scene?.niveaux ?? 1) * FH / 2]; };
    const rayon = () => { const b = scene?.bornes ?? { x0: 0, y0: 0, x1: 8, y1: 6 }; return 0.5 * Math.hypot(b.x1 - b.x0, b.y1 - b.y0, (scene?.niveaux ?? 1) * FH); };
    const FOV = 30 * Math.PI / 180;
    function camera(w, h) {
      const asp = w / Math.max(1, h), fovMin = Math.min(FOV, 2 * Math.atan(Math.tan(FOV / 2) * asp));
      const base = rayon() / Math.sin(fovMin / 2) * 1.08, dist = base / V.zm, c = V.cible ?? cibleDepart();
      const rz = V.rz * Math.PI / 180, tl = V.tl * Math.PI / 180;
      const oeil = [c[0] + dist * Math.sin(tl) * Math.sin(rz), c[1] + dist * Math.sin(tl) * Math.cos(rz), c[2] + dist * Math.cos(tl)];
      const proj = M.perspective(FOV, asp, Math.max(0.05, dist * 0.02), dist * 6 + 50);
      // Le centre de l'image passe à gauche du panneau (grand écran), comme la maquette.
      proj[8] += largeurPanneau() / Math.max(1, zone.clientWidth); // le centre passe de la moitié du panneau à gauche
      const mvp = M.mul(proj, M.regard(oeil, c, [0, 0, 1]));
      return { mvp, dir: [Math.sin(rz), Math.cos(rz)], oeil };
    }

    // ---- le dessin, seulement quand quelque chose change
    const demander = () => { if (detruit || image || document.hidden) return; image = requestAnimationFrame(dessiner); };
    function dessiner() {
      image = 0; if (detruit || !scene) return;
      const dpr = Math.min(2, W.devicePixelRatio || 1), w = Math.max(1, Math.round(zone.clientWidth * dpr)), h = Math.max(1, Math.round(zone.clientHeight * dpr));
      for (const c of [toile, dessus]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const cam = camera(w, h); derniereMvp = cam.mvp; derniereInv = M.inverse(cam.mvp);
      const t0 = performance.now();
      if (gl) gl.dessiner(cam.mvp, cam.dir, V.mode === 'interieur' || V.etage != null, w, h);
      // Les étiquettes et les pastilles, dessinées à plat par-dessus.
      ctx2.setTransform(1, 0, 0, 1, 0, 0); ctx2.clearRect(0, 0, w, h); ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cs = getComputedStyle(racine), police = cs.fontFamily || 'system-ui', encre = cs.getPropertyValue('--ink').trim() || '#111', fond = cs.getPropertyValue('--panel').trim() || '#fff', trait = cs.getPropertyValue('--line').trim() || '#999', accent = cs.getPropertyValue('--accent').trim() || '#e3ac3f';
      const ecran = (p) => { const q = M.point(cam.mvp, p); return q[3] <= 0 || q[2] > 1 ? null : [(q[0] + 1) / 2 * w / dpr, (1 - q[1]) / 2 * h / dpr]; };
      const interieur = V.mode === 'interieur' || V.etage != null;
      scene.ecranPastilles = [];
      for (const p of scene.pastilles) {
        if ((!interieur && p.dedans) || p.couvert) continue; // en façade, ce qui est dans la maison reste dans la maison
        const s = ecran(p.pos); if (!s) continue;
        const e = p.etat, allume = e?.marche === true || (p.sorte === 'serrure' && e?.verrou === false), muet = e?.muet || e?.lien === 'retire';
        ctx2.beginPath(); ctx2.arc(s[0], s[1], 13, 0, Math.PI * 2); ctx2.fillStyle = allume ? '#ffcf5a' : fond; ctx2.fill();
        ctx2.lineWidth = V.pointe === p.id ? 3 : 1.5; ctx2.strokeStyle = V.pointe === p.id ? accent : trait; if (muet) ctx2.setLineDash([3, 3]); ctx2.stroke(); ctx2.setLineDash([]);
        const g = GLYPHES[p.sorte]; if (g && typeof Path2D === 'function') { ctx2.save(); ctx2.translate(s[0] - 8, s[1] - 8); ctx2.scale(16 / 24, 16 / 24); ctx2.strokeStyle = allume ? '#3a2a00' : encre; ctx2.lineWidth = 2.4; ctx2.lineCap = 'round'; ctx2.lineJoin = 'round'; ctx2.stroke(new Path2D(g)); ctx2.restore(); }
        scene.ecranPastilles.push({ id: p.id, x: s[0], y: s[1] });
      }
      ctx2.font = `600 12px ${police}`; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
      // Les étiquettes, de la plus proche à la plus lointaine ; une étiquette qui en chevaucherait une autre n'est pas posée.
      const posees = [], liste = [];
      for (const e of scene.etiquettes) { const q = M.point(cam.mvp, e.pos); if (q[3] > 0 && q[2] <= 1) liste.push([q[2], e, [(q[0] + 1) / 2 * w / dpr, (1 - q[1]) / 2 * h / dpr]]); }
      liste.sort((a, b) => a[0] - b[0]);
      for (const [, e, s] of liste) {
        const txt = e.nom.length > 28 ? `${[...e.nom].slice(0, 27).join('')}…` : e.nom; ctx2.direction = sens(txt);
        const lw = Math.min(220, ctx2.measureText(txt).width + 20), hh = e.sous ? 34 : 24;
        if (V.focus?.id !== e.id && posees.some((r) => Math.abs(r[0] - s[0]) * 2 < r[2] + lw && Math.abs(r[1] - s[1]) * 2 < r[3] + hh)) continue;
        posees.push([s[0], s[1], lw, hh]);
        ctx2.fillStyle = fond; ctx2.strokeStyle = V.focus?.id === e.id ? accent : trait; ctx2.lineWidth = V.focus?.id === e.id ? 2 : 1;
        ctx2.beginPath(); if (ctx2.roundRect) ctx2.roundRect(s[0] - lw / 2, s[1] - hh / 2, lw, hh, 10); else ctx2.rect(s[0] - lw / 2, s[1] - hh / 2, lw, hh); ctx2.fill(); ctx2.stroke();
        ctx2.fillStyle = encre; ctx2.fillText(txt, s[0], s[1] - (e.sous ? 6 : 0), 200);
        if (e.sous) { ctx2.font = `10px ${police}`; ctx2.fillText(e.sous, s[0], s[1] + 9, 200); ctx2.font = `600 12px ${police}`; }
      }
      // La pièce survolée : son contour au sol.
      const sp = V.pointe && scene.touches.find((t) => t.sorte === 'piece' && t.id === V.pointe);
      if (sp) { const pts = [[sp.min[0], sp.min[1]], [sp.max[0], sp.min[1]], [sp.max[0], sp.max[1]], [sp.min[0], sp.max[1]]].map(([x, y]) => ecran([x, y, sp.min[2] + 0.02])); if (pts.every(Boolean)) { ctx2.beginPath(); pts.forEach((p, i) => (i ? ctx2.lineTo(p[0], p[1]) : ctx2.moveTo(p[0], p[1]))); ctx2.closePath(); ctx2.lineWidth = 3; ctx2.strokeStyle = accent; ctx2.stroke(); } }
      W.OdinMaison3D.mesure = { ms: performance.now() - t0, sommets: scene.opaque.sommets + scene.verre.sommets, construction: scene.construction, pastilles: scene.ecranPastilles.length };
    }

    // ---- les mouvements de caméra : glisser, ou sauter quand l'appareil demande moins d'animations
    function aller(but) {
      cancelAnimationFrame(anim); anim = 0;
      if (reduit() || document.hidden) { Object.assign(V, but); demander(); return; }
      const depart = { rz: V.rz, tl: V.tl, zm: V.zm, cible: V.cible ?? cibleDepart() }, fin = { ...depart, ...but, cible: but.cible === undefined ? depart.cible : (but.cible ?? cibleDepart()) }, t0 = performance.now(), duree = 600;
      const pas = (t) => {
        anim = 0; if (detruit) return;
        if (document.hidden) { Object.assign(V, but); return; }
        const k = clamp((t - t0) / duree, 0, 1), e = 1 - Math.pow(1 - k, 3);
        V.rz = depart.rz + (fin.rz - depart.rz) * e; V.tl = depart.tl + (fin.tl - depart.tl) * e; V.zm = depart.zm + (fin.zm - depart.zm) * e;
        V.cible = depart.cible.map((v, i) => v + (fin.cible[i] - v) * e);
        dessiner();
        if (k < 1) anim = requestAnimationFrame(pas); else Object.assign(V, but);
      };
      anim = requestAnimationFrame(pas);
    }

    // ---- toucher : ce qui est sous le doigt ou la souris
    function viser(cx, cy) {
      if (!scene || !derniereInv) return null;
      const r = zone.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
      for (const p of scene.ecranPastilles ?? []) if (Math.hypot(p.x - x, p.y - y) <= 16) return { sorte: 'objet', id: p.id };
      const nx = x / r.width * 2 - 1, ny = 1 - y / r.height * 2, a = M.point(derniereInv, [nx, ny, -1]), b = M.point(derniereInv, [nx, ny, 1]);
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], interieur = V.mode === 'interieur' || V.etage != null;
      let mieux = null, tm = Infinity;
      for (const t of scene.touches) {
        if (t.sorte === 'objet' && t.dedans && !interieur) continue;
        const k = rayonBoite(a, d, t.min, t.max); if (k === undefined) continue;
        const bonus = t.sorte === 'objet' ? -1e-3 : 0; // un objet passe devant la pièce qui le contient
        if (k + bonus < tm) { tm = k + bonus; mieux = t; }
      }
      return mieux ? { sorte: mieux.sorte, id: mieux.id } : null;
    }
    const trouverPiece = (id) => donnees?.plan.pieces.find((p) => p.id === id);
    const trouverObjet = (id) => donnees?.plan.objets.find((p) => p.id === id);
    function montrerBulle(cible, cx, cy) {
      const ancien = V.pointe; V.pointe = cible?.id ?? null; if (ancien !== V.pointe) demander();
      if (!cible) { bulle.hidden = true; return; }
      let titre = '', sous = '';
      if (cible.sorte === 'piece') { const p = trouverPiece(cible.id); titre = nomPiece(p); sous = (scene?.niveaux ?? 1) > 1 ? nomEtage(p?.niveau ?? 0) : ''; }
      else { const ob = trouverObjet(cible.id); titre = nomObjet(ob); const e = donnees?.appareils?.[cible.id]; sous = [e?.nom && e.nom !== titre ? e.nom : '', texteEtat(e)].filter(Boolean).join(' · '); }
      bulle.replaceChildren(el('b', { dir: 'auto' }, titre), sous ? el('small', { dir: 'auto' }, sous) : null); bulle.hidden = false;
      const r = racine.getBoundingClientRect(); bulle.style.left = `${clamp(cx - r.left + 14, 4, Math.max(4, r.width - 250))}px`; bulle.style.top = `${clamp(cy - r.top + 14, 4, Math.max(4, r.height - 60))}px`;
    }

    // ---- les gestes
    const doigts = new Map(); let geste = null;
    zone.addEventListener('pointerdown', (e) => {
      if (!scene || e.button > 0) return; zone.setPointerCapture?.(e.pointerId); doigts.set(e.pointerId, [e.clientX, e.clientY]); cancelAnimationFrame(anim); anim = 0;
      if (doigts.size === 2) { const [a, b] = [...doigts.values()]; geste = { pince: Math.hypot(a[0] - b[0], a[1] - b[1]), zm0: V.zm }; return; }
      geste = { x: e.clientX, y: e.clientY, rz0: V.rz, tl0: V.tl, bouge: false, type: e.pointerType };
    });
    zone.addEventListener('pointermove', (e) => {
      if (doigts.has(e.pointerId)) doigts.set(e.pointerId, [e.clientX, e.clientY]);
      if (geste?.pince && doigts.size >= 2) { const [a, b] = [...doigts.values()]; V.zm = clamp(geste.zm0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / geste.pince, 0.3, 4); demander(); return; }
      if (geste && doigts.size === 1) {
        const dx = e.clientX - geste.x, dy = e.clientY - geste.y; if (Math.hypot(dx, dy) > 5) geste.bouge = true;
        if (geste.bouge) { bulle.hidden = true; V.rz = geste.rz0 + dx * 0.4; V.tl = clamp(geste.tl0 - dy * 0.25, 20, 75); demander(); }
        return;
      }
      if (e.pointerType === 'mouse' && !doigts.size) montrerBulle(viser(e.clientX, e.clientY), e.clientX, e.clientY);
    });
    const fin = (e) => {
      const g = geste; doigts.delete(e.pointerId); if (g?.pince) { if (doigts.size < 2) geste = null; return; } geste = null;
      if (!g || g.bouge || e.type === 'pointercancel') return;
      const c = viser(e.clientX, e.clientY);
      if (c?.sorte === 'piece') { montrerBulle(null); focaliser(V.focus?.id === c.id ? null : c.id); }
      else if (c) montrerBulle(c, e.clientX, e.clientY);
      else montrerBulle(null);
    };
    zone.addEventListener('pointerup', fin); zone.addEventListener('pointercancel', fin);
    zone.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !doigts.size) montrerBulle(null); });
    zone.addEventListener('wheel', (e) => { if (!scene) return; e.preventDefault(); V.zm = clamp(V.zm * (e.deltaY < 0 ? 1.1 : 0.9), 0.3, 4); demander(); }, { passive: false });
    zone.addEventListener('keydown', (e) => {
      if (!scene) return; const k = e.key; let fait = true;
      if (k === 'ArrowLeft') V.rz -= 15; else if (k === 'ArrowRight') V.rz += 15;
      else if (k === 'ArrowUp') V.tl = clamp(V.tl + 5, 20, 75); else if (k === 'ArrowDown') V.tl = clamp(V.tl - 5, 20, 75);
      else if (k === '+' || k === '=') V.zm = clamp(V.zm * 1.2, 0.3, 4); else if (k === '-' || k === '_') V.zm = clamp(V.zm / 1.2, 0.3, 4);
      else fait = false;
      if (fait) { e.preventDefault(); demander(); }
    });

    // ---- le panneau et les boutons
    const bouton = (nom, ic, quoi, presse) => el('button', { type: 'button', class: 'm3-rb', 'data-cle': `ctl:${ic}`, 'aria-label': nom, title: nom, ...(presse === undefined ? {} : { 'aria-pressed': String(presse) }), onclick: quoi }, icone(ICONES[ic]));
    /** Redessine une partie sans perdre le focus : l'élément de même clé le retrouve ; sinon la scène le prend. */
    function garderFocus(f) {
      const k = racine.contains(document.activeElement) ? document.activeElement.getAttribute('data-cle') : null;
      f();
      if (!k || detruit) return;
      const n = [...racine.querySelectorAll('[data-cle]')].find((x) => x.getAttribute('data-cle') === k && !x.disabled);
      if (n) n.focus(); else if (!racine.contains(document.activeElement)) zone.focus();
    }
    function barre() { garderFocus(barre0); }
    function barre0() {
      ctl.replaceChildren(
        bouton(MOTS.zoomer, 'zin', () => aller({ zm: clamp(V.zm * 1.25, 0.3, 4) })),
        bouton(MOTS.dezoomer, 'zout', () => aller({ zm: clamp(V.zm / 1.25, 0.3, 4) })),
        bouton(MOTS.tourner, 'tourner', () => aller({ rz: V.rz - 45 })),
        bouton(MOTS.incliner, 'incliner', () => aller({ tl: V.tl >= 70 ? 30 : V.tl < 45 ? 58 : 75 })),
        bouton(MOTS.vueBouton, 'couches', () => choisirMode(V.mode === 'interieur' ? 'facade' : 'interieur'), V.mode === 'interieur'),
        bouton(MOTS.nuit, 'lune', () => { V.nuit = !V.nuit; reconstruire(); barre(); }, V.nuit),
        bouton(MOTS.recentrer, 'recentrer', () => focaliser(null)));
      ctl.hidden = !scene || !donnees || donnees.etat !== 'ok';
    }
    const seg = (cle, options, cur, quoi) => el('div', { class: 'm3-seg', role: 'group', 'aria-label': cle === 'mode' ? MOTS.vue : MOTS.etages }, options.map(([v, n]) => el('button', { type: 'button', 'data-cle': `${cle}:${v}`, 'aria-pressed': String(cur === v), onclick: () => quoi(v) }, n)));
    function choisirMode(m) { V.mode = m; if (m === 'facade') { V.etage = null; V.focus = null; } reconstruire(); remplir(); aller({ cible: null }); }
    function choisirEtage(l) { V.etage = l; V.focus = null; if (l != null) V.mode = 'interieur'; reconstruire(); remplir(); aller({ cible: null }); }
    function focaliser(id) {
      const p = id ? trouverPiece(id) : null; montrerBulle(null);
      if (p) {
        V.focus = { id: p.id }; V.mode = 'interieur'; V.etage = p.niveau; reconstruire(); remplir();
        aller({ cible: [p.x + p.largeur / 2, p.y + p.profondeur / 2, p.niveau * FH + 0.6], zm: clamp(rayon() / Math.max(2.5, 0.5 * Math.hypot(p.largeur, p.profondeur) + 1), 0.3, 4) });
        setTimeout(() => panneau.querySelector('.m3-hd .m3-rb')?.focus(), 0);
      } else { V.focus = null; reconstruire(); remplir(); aller({ cible: null, zm: 1 }); }
    }
    const ferme = () => (typeof o.fermer === 'function' ? el('button', { type: 'button', class: 'm3-rb', 'data-cle': 'fermer', 'aria-label': MOTS.fermer, title: MOTS.fermer, onclick: () => o.fermer() }, icone(ICONES.fermer)) : null);
    function remplir(message) { garderFocus(() => remplir0(message)); }
    function remplir0(message) {
      const hd = (titre, sous, avant) => el('div', { class: 'm3-hd' }, avant ?? null, el('div', {}, el('b', { dir: 'auto' }, titre), sous ? el('small', {}, sous) : null), ferme());
      const poser = (...n) => panneau.replaceChildren(...n.flat().filter(Boolean));
      if (message) { poser(hd(MOTS.titre, null), message); barre(); return; }
      const plan = donnees.plan, niveaux = scene?.niveaux ?? Math.max(1, plan.niveaux | 0);
      if (V.focus) {
        const p = trouverPiece(V.focus.id), dedans = plan.objets.filter((ob) => estAppareil(ob) && ob.niveau === p.niveau && ob.x + 0.1 >= p.x && ob.x + 0.1 <= p.x + p.largeur && ob.y + 0.1 >= p.y && ob.y + 0.1 <= p.y + p.profondeur);
        const retour = el('button', { type: 'button', class: 'm3-rb', 'data-cle': 'retour', 'aria-label': MOTS.toute, title: MOTS.toute, onclick: () => focaliser(null) }, icone(ICONES.retour));
        poser(hd(nomPiece(p), `${niveaux > 1 ? `${nomEtage(p.niveau)} · ` : ''}${MOTS.appareils(dedans.length)}`, retour),
          dedans.length ? el('ul', { class: 'm3-liste' }, dedans.map((ob) => el('li', {}, icone(GLYPHES[ob.sorte]), el('span', { dir: 'auto' }, nomObjet(ob)), texteEtat(donnees.appareils?.[ob.id]) ? el('small', {}, texteEtat(donnees.appareils[ob.id])) : null))) : el('p', { class: 'm3-mut' }, MOTS.aucunAppareil),
          note());
        barre(); return;
      }
      const etages = Array.from({ length: niveaux }, (_, l) => l);
      poser(hd(MOTS.titre, MOTS.aide), el('small', { class: 'm3-mut m3-clavier' }, MOTS.clavier),
        el('h3', {}, MOTS.vue), seg('mode', [['facade', MOTS.facade], ['interieur', MOTS.interieur]], V.mode, choisirMode),
        el('div', { class: 'm3-puces' }, el('button', { type: 'button', 'data-cle': 'toit', 'aria-pressed': String(V.toit && V.mode === 'facade' && V.etage == null), disabled: V.mode !== 'facade' || V.etage != null ? true : null, onclick: () => { V.toit = !V.toit; reconstruire(); remplir(); demander(); } }, MOTS.toit)),
        el('h3', {}, MOTS.etages), seg('etage', [[null, MOTS.tous], ...etages.map((l) => [l, nomEtage(l, true)])], V.etage, choisirEtage),
        el('h3', {}, MOTS.pieces),
        ...etages.map((l) => { const ps = plan.pieces.filter((p) => p.niveau === l); return ps.length ? el('div', { class: 'm3-puces', role: 'group', 'aria-label': nomEtage(l) }, ps.map((p) => el('button', { type: 'button', dir: 'auto', 'data-cle': `piece:${p.id}`, onclick: () => focaliser(p.id) }, nomPiece(p)))) : null; }),
        note());
      barre();
    }
    const note = () => (donnees?.qui === 'proprietaire' && donnees.appareilsLus === false && donnees.plan.objets.some((ob) => ob.appareil) ? el('p', { class: 'm3-mut' }, MOTS.sansEtats) : null);

    function reconstruire() {
      if (!donnees || donnees.etat !== 'ok') return;
      const t0 = performance.now();
      scene = construire(donnees.plan, { mode: V.mode, etage: V.etage, toit: V.toit, nuit: V.nuit }, donnees.appareils ?? {});
      scene.construction = performance.now() - t0;
      racine.classList.toggle('nuit', V.nuit);
      zone.setAttribute('aria-label', MOTS.scene(donnees.plan.pieces.length, scene.niveaux));
      if (gl) gl.charger(scene);
      demander();
    }
    // Plus de plan à montrer (refus, Hestia désactivée, plan illisible, plan vidé) : l'ancienne image ne reste pas à l'écran.
    function sansScene() { scene = null; cancelAnimationFrame(image); image = 0; cancelAnimationFrame(anim); anim = 0; gl?.vider(); ctx2?.setTransform(1, 0, 0, 1, 0, 0); ctx2?.clearRect(0, 0, dessus.width, dessus.height); bulle.hidden = true; }
    function etatVide(phrases) { racine.querySelector('.m3-vide')?.remove(); if (phrases) racine.insertBefore(el('div', { class: 'm3-vide', role: 'status' }, el('div', {}, phrases.map((p, i) => el('p', {}, i ? p : el('b', {}, p))))), panneau); }

    async function charger(premier) {
      if (enCours || detruit) return; enCours = true;
      let r = null, statut = 0;
      try { const rep = await fetch('/api/widgets/donnees?plan=maison', { headers: { accept: 'application/json' }, cache: 'no-store' }); statut = rep.status; r = await rep.json().catch(() => null); } catch { r = null; }
      enCours = false; if (detruit) return;
      if (!r || typeof r !== 'object') { if (premier || !donnees) { donnees = null; sansScene(); etatVide(null); remplir(el('div', {}, el('p', { role: 'alert' }, MOTS.panne), el('button', { type: 'button', class: 'm3-bt', onclick: () => charger(true) }, MOTS.reessayer))); } return; }
      if (statut === 401 || statut === 403 || r.etat === 'refuse') { donnees = null; sansScene(); etatVide(null); remplir(el('p', { role: 'alert' }, MOTS.refuse)); return; }
      if (r.etat === 'eteinte' || r.etat === 'illisible') { donnees = null; sansScene(); etatVide(null); remplir(el('p', { role: 'status' }, MOTS[r.etat])); return; }
      if ((r.etat !== 'ok' && r.etat !== 'vide') || !r.plan || !Array.isArray(r.plan.pieces) || !Array.isArray(r.plan.objets)) { donnees = null; sansScene(); etatVide(null); remplir(el('p', { role: 'alert' }, MOTS.panne)); return; }
      const avant = donnees ? JSON.stringify([donnees.plan, donnees.appareils]) : '';
      donnees = r; if (!donnees.appareils || typeof donnees.appareils !== 'object') donnees.appareils = {};
      if (r.etat === 'vide') { sansScene(); etatVide([MOTS.vide, ...(r.qui === 'proprietaire' ? [MOTS.videSuite] : [])]); remplir(el('p', { class: 'm3-mut' }, MOTS.vide)); return; }
      // Le moteur de dessin est essayé à la première lecture qui donne un plan (même un relevé, après une panne ou un plan
      // vide) ; sans lui, la phrase reste à chaque relevé.
      if (!glEssaye) { glEssaye = true; gl = moteur(toile); }
      etatVide(gl ? null : [MOTS.sansGl]);
      // Un relevé qui ne change rien ne redessine rien (et ne touche ni à la vue, ni au panneau).
      if (!premier && scene && avant === JSON.stringify([r.plan, r.appareils])) return;
      if (V.focus && !trouverPiece(V.focus.id)) V.focus = null;
      reconstruire(); remplir();
    }
    // L'état des appareils est relu toutes les 60 s, seulement quand la page se voit (rien ne bouge pour autant).
    const relire = () => { clearInterval(minuterie); minuterie = 0; if (!document.hidden && !detruit) minuterie = setInterval(() => charger(false), 60_000); };
    const visibilite = () => { if (document.hidden) { cancelAnimationFrame(image); image = 0; cancelAnimationFrame(anim); anim = 0; } else { demander(); } relire(); };
    document.addEventListener('visibilitychange', visibilite);
    const taille = typeof ResizeObserver === 'function' ? new ResizeObserver(() => demander()) : null; taille?.observe(zone);
    remplir(el('p', { class: 'm3-mut', role: 'status' }, MOTS.charge));
    void charger(true).then(relire);
    return {
      racine,
      detruire() { detruit = true; cancelAnimationFrame(image); cancelAnimationFrame(anim); clearInterval(minuterie); document.removeEventListener('visibilitychange', visibilite); taille?.disconnect(); gl?.liberer(); gl = null; },
    };
  }

  /** Ouvre la visite en plein écran, dans une fenêtre (Échap ou « Fermer » la referme ; le focus revient au bouton). */
  function ouvrir(depuis) {
    poserStyle();
    const d = el('dialog', { class: 'm3-fen', 'aria-label': MOTS.titre });
    let vue = null;
    const fermer = () => { try { d.close(); } catch { /* déjà fermée */ } };
    d.addEventListener('close', () => {
      vue?.detruire(); d.remove();
      // La page de Hestia a pu être redessinée pendant la visite : le focus va alors au bouton qui l'a remplacé.
      const b = depuis && depuis.isConnected ? depuis : document.querySelector('.m3-lien .m3-bt');
      b?.focus?.();
    });
    document.body.append(d); d.showModal();
    vue = monter(d, { fermer });
    setTimeout(() => d.querySelector('.m3-scene')?.focus(), 0);
    return d;
  }

  W.OdinMaison3D = { MOTS, ouvrir, monter, construire, opens, bornes, nomPiece, texteEtat, mesure: null };

  // Le lien depuis la page de Hestia (en attendant l'entrée « Maison 3D » des menus, lot 57). La page de Hestia reste
  // la page générique (la fonction rend false) : seul ce lien s'y ajoute, en tête.
  W.OdinPages = W.OdinPages || {};
  if (!W.OdinPages.gladsheim) {
    W.OdinPages.gladsheim = async ({ host }) => {
      poserStyle();
      const b = el('button', { type: 'button', class: 'm3-bt', onclick: () => ouvrir(b) }, MOTS.lienBouton);
      host.append(el('section', { class: 'm3-lien', 'aria-label': MOTS.lienTitre }, icone(ICONES.maison), el('div', {}, el('b', {}, MOTS.lienTitre), el('span', { class: 'm3-mut' }, MOTS.lienTexte)), b));
      return false;
    };
  }
})();
