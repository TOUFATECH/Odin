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
//   - Plan vide : la page le dit ; le propriétaire a « Dessiner ma maison ».
//   - « Aménager » (lot 56), au propriétaire SEUL (un membre ne voit pas le bouton ; le serveur refuse de toute façon) :
//     vue du dessus, pièces, murs, sols, style, meubles et objets appareils reliés à ses vrais appareils, étages ;
//     « Annuler » et « Refaire » ; « Enregistrer » envoie le plan entier (POST /api/widgets/donnees?plan=maison),
//     vérifié par le serveur, qui n'écrase jamais un plan changé ailleurs. Rien n'est commandé d'ici.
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
    vide: 'Aucune pièce dessinée.', videSuite: 'Dessine-la avec « Dessiner ma maison ».',
    charge: 'Chargement du plan…', refuse: 'Le plan de la maison est réservé au propriétaire et aux membres de la maison.',
    eteinte: 'Hestia est désactivée : le plan n\'est pas lu.', illisible: 'Le plan gardé ne se lit pas. Il n\'a pas été touché.',
    panne: 'Odin ne répond pas.', reessayer: 'Réessayer', sansGl: 'Ce navigateur ne sait pas dessiner en 3D : les pièces restent dans la liste.',
    sansEtats: 'L\'état des appareils n\'a pas pu être lu.',
    scene: (p, e) => `Maison en 3D : ${p === 1 ? '1 pièce' : `${p} pièces`}, ${e === 1 ? '1 étage' : `${e} étages`}.`,
    piece: 'Pièce', dans: (n) => `Dans : ${n}`,
    allume: 'Allumé', eteint: 'Éteint', verrouillee: 'Verrouillée', ouverte: 'Ouverte', muet: 'Sans nouvelles', retire: 'Appareil retiré',
    lienTitre: 'Maison 3D', lienTexte: 'Ta maison en 3D : touche-la pour la visiter.', lienBouton: 'Visiter la maison 3D',
    // Aménager (lot 56) : les mots de la maquette du 17/11, et ceux qu'il faut en plus (enregistrer, annuler, refuser).
    amenager: 'Aménager', dessinerMaison: 'Dessiner ma maison', amenagerTitre: 'Aménager la maison',
    amenagerAide: 'Choisis l\'étage, dessine les pièces, nomme-les, pose meubles et appareils.',
    etage1: 'Étage', ajouterEtage: 'Ajouter un étage', retirerEtage: 'Retirer cet étage', outils: 'Outils',
    outilChoisir: 'Choisir / déplacer', outilPiece: 'Dessiner une pièce', domotique: 'Domotique', meubles: 'Meubles',
    choisirIci: 'Choisir sur cet étage', rien: '—',
    pasPoses: 'Tes appareils pas encore posés', tousPoses: 'Tous tes appareils sont posés.', aucunAppareilOdin: 'Odin ne connaît encore aucun appareil à poser.',
    appareilsCharge: 'Lecture de tes appareils…', appareilsIllisibles: 'La liste de tes appareils n\'a pas pu être lue.', etAutres: (n) => `et ${n} de plus (choisis-les sur un objet posé)`,
    nom: 'Nom', sol: 'Sol', sansMurs: 'Sans murs (extérieur)', murs: 'Murs, fenêtres et portes', murInterieur: (n) => `${n} (intérieur)`,
    cotes: { s: 'Mur de devant', n: 'Mur du fond', o: 'Mur gauche', e: 'Mur droit' },
    typesMur: { auto: 'Automatique', plein: 'Plein', fenetre: 'Fenêtres', baie: 'Baie vitrée', porte_fenetre: 'Porte-fenêtre', porte: 'Porte d\'entrée', ouvert: 'Ouvert (sans mur)' },
    sols: { parquet: 'Parquet', parquet_clair: 'Parquet clair', carrelage: 'Carrelage', moquette: 'Moquette', faience: 'Faïence', pelouse: 'Pelouse', beton: 'Béton' },
    tireCoin: 'Tire le coin pour agrandir la pièce (ou ses flèches au clavier).', agrandir: 'Agrandir la pièce', aucunePiece: 'aucune pièce',
    supprimer: 'Supprimer', style: 'Style de la maison', mursCouleur: 'Murs', huisseries: 'Huisseries, dalles et toit', toitChoix: 'Toit',
    toits: { plat: 'Toit plat', vegetal: 'Toit végétal', aucun: 'Sans toit' },
    couleursMur: { '#f2ede4': 'Blanc cassé', '#ffffff': 'Blanc', '#e6d3b3': 'Sable', '#d9a066': 'Ocre', '#b9bec6': 'Béton', '#a8744f': 'Bois', '#3a3f4a': 'Anthracite' },
    couleursHuis: { '#1c1f26': 'Noir', '#4a505c': 'Gris', '#7a5236': 'Bois foncé', '#f5f5f5': 'Blanc', '#2d4a3e': 'Vert' },
    aideSelection: 'Touche une pièce ou un objet pour le régler. Choisis un objet ci-dessus puis touche le plan pour le poser.',
    aidePoser: (n) => `Touche le plan pour poser : ${n}. Au clavier, sur le plan : Entrée le pose au milieu.`,
    aidePiece: 'Glisse sur le plan pour dessiner la pièce, ou touche-le pour poser une pièce de 4 × 3 m. Au clavier, sur le plan : Entrée.',
    aideClavierPlan: 'Au clavier, sur le plan : les flèches déplacent ce qui est choisi de 10 cm (1 m avec Maj), Suppr le retire, Ctrl+Z annule.',
    appareilOdin: 'Appareil d\'Odin', aucun: 'Aucun', groupePasPoses: 'Pas encore posés', groupePoses: 'Déjà reliés à un autre objet (un appareil ne se relie qu\'une fois)', retireOption: 'Appareil retiré',
    longueur: 'Longueur (m)', posX: 'Position x (m)', posY: 'Position y (m)', largeur: 'Largeur (m)', profondeur: 'Profondeur (m)',
    annuler: 'Annuler', refaire: 'Refaire', enregistrer: 'Enregistrer', enregistrement: 'Enregistrement…', enregistre: 'Enregistré.', nonEnregistre: 'Changements pas encore enregistrés.',
    quitterSans: 'Quitter sans enregistrer', voir3d: 'Voir en 3D', confirmerQuitter: 'Quitter sans enregistrer ? Tes changements seront perdus.', continuer: 'Continuer l\'aménagement',
    conflit: 'Le plan a été changé ailleurs pendant que tu l\'aménageais. Rien n\'a été écrasé.', recharger: 'Reprendre le plan enregistré',
    confirmerRecharger: 'Reprendre le plan enregistré ? Tes changements d\'ici seront perdus.',
    pasEnregistre: 'Le plan n\'a pas été enregistré : ', incertain: 'Odin n\'a pas répondu : l\'enregistrement n\'est pas sûr. Réessaie.',
    raisons: {
      trop_grand: 'le plan est trop grand.', trop_de_pieces: 'il a plus de 200 pièces.', trop_d_objets: 'il a plus de 2000 objets.',
      hors_bornes: 'une pièce ou un objet sort des limites du plan.', nom: 'un nom porte un signe refusé.', nom_trop_long: 'un nom dépasse 40 caractères.',
      niveau: 'une pièce ou un objet est sur un étage qui n\'existe plus.', appareil: 'un objet porte un appareil qu\'il ne peut pas porter.',
      appareil_inconnu: 'un objet est relié à un appareil qu\'Odin ne connaît pas.', genre: 'un objet est relié à un appareil d\'un autre genre.',
      appareils_illisibles: 'la liste de tes appareils n\'a pas pu être lue pour vérifier un lien.', eteinte: 'Hestia est désactivée.',
      refuse: 'seul le propriétaire aménage la maison.', disque: 'le disque a refusé l\'écriture ; l\'ancien plan est intact.',
      appareil_double: 'un appareil est relié à deux objets : un appareil ne se relie qu\'une fois.',
      session: 'ta session a pris fin. Reconnecte-toi dans un autre onglet, puis enregistre : tes changements restent ici.',
      autre: 'une valeur n\'a pas la bonne forme.',
    },
    pieceCreee: 'Pièce créée : donne-lui un nom dans le panneau.', limitePieces: 'Le plan a déjà 200 pièces.', limiteObjets: 'Le plan a déjà 2000 objets.', limiteEtages: 'La maison a déjà 8 étages.',
    etageAjoute: (n) => `${n} ajouté : dessine ses pièces.`,
    questionEtage: (p, o) => `Cet étage porte ${p === 1 ? '1 pièce' : `${p} pièces`} et ${o === 1 ? '1 objet' : `${o} objets`}. Que faire d'eux ?`,
    // Supprimer une pièce (sa réponse du 30/11 : « Ils partent avec elle ») ; recommencer un plan illisible (« Recommencer »).
    questionPiece: (n) => (n === 0 ? 'Supprimer cette pièce ? Rien n\'est posé dedans.' : `Supprimer cette pièce ? ${n === 1 ? '1 objet posé dedans part' : `${n} objets posés dedans partent`} avec elle. « Annuler » rend tout.`),
    garderPiece: 'Garder la pièce',
    recommencer: 'Recommencer un plan', garderIllisible: 'Garder le plan tel quel',
    confirmerRecommencer: 'Repartir d\'un plan vide ? Le plan illisible reste gardé à côté, rien n\'est effacé.',
    deplacerVers: (n) => `Les mettre : ${n}`, retirerAussi: 'Les retirer aussi', garderEtage: 'Garder l\'étage',
    signesRefuses: 'Les signes < et > ne vont pas dans un nom.', planVue: (n) => `Plan vu du dessus : ${n}.`,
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
    annuler: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3', refaire: 'M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3', crayon: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
    deplacer: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3', carre: 'M4 4h16v16H4z',
    plus: 'M12 5v14M5 12h14', moins: 'M5 12h14', poubelle: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
    disquette: 'M5 3h11l3 3v15H5zM8 3v5h8V3M8 21v-7h8v7',
    meuble: 'M4 10h16v6H4zM6 16v3M18 16v3M6 10V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3',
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
.m3-panel>*{flex-shrink:0}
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
.m3-poignee{position:absolute;left:0;top:0;width:44px;height:44px;margin:-22px 0 0 -22px;border:0;padding:0;background:transparent;z-index:2;cursor:nwse-resize;touch-action:none;display:grid;place-items:center;border-radius:50%}
.m3-poignee::before{content:"";width:18px;height:18px;border-radius:50%;background:var(--accent);border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.m3-poignee:focus-visible{outline:3px solid var(--accent);outline-offset:0}
.m3-edit .m3-scene{cursor:default;user-select:none;-webkit-user-select:none}
.m3-outils{display:flex;flex-direction:column;gap:6px}
.m3-outils button,.m3-pal{min-height:44px;min-width:0;border:1px solid var(--line);background:var(--panel2);border-radius:12px;color:var(--ink);display:flex;align-items:center;gap:8px;padding:0 10px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;text-align:start}
.m3-outils button[aria-pressed=true],.m3-pal[aria-pressed=true]{background:var(--accent);color:var(--on-accent,#fff);border-color:transparent}
.m3-outils svg,.m3-pal svg{width:18px;height:18px;flex:none}
.m3-pals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.m3-pal span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.m3-carte{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:14px;border:1px solid var(--line);background:var(--panel2)}
.m3-carte>b{overflow-wrap:anywhere}
.m3-question{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.m3-champ{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted);min-width:0}
.m3-champ input,.m3-champ select{min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:inherit;font-size:14px;padding:0 10px;box-sizing:border-box;width:100%;min-width:0}
.m3-case{display:flex;gap:10px;align-items:center;min-height:44px;font-size:13.5px;cursor:pointer}
.m3-case input{width:22px;height:22px;margin:0}
.m3-deux{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.m3-nuances{display:flex;flex-wrap:wrap;gap:6px}
.m3-nuances button{width:44px;height:44px;border-radius:50%;border:2px solid var(--line);cursor:pointer;padding:0}
.m3-nuances button[aria-pressed=true]{box-shadow:0 0 0 3px var(--accent)}
.m3-actions{display:flex;flex-wrap:wrap;gap:6px}
.m3-actions .m3-bt{flex:1 1 auto}
.m3 .m3-prim{background:var(--accent);color:var(--on-accent,#fff);border-color:var(--accent);font-weight:600}
.m3-bt:disabled,.m3-rb:disabled{opacity:.45;cursor:default}
.m3-bt svg{vertical-align:-4px;margin-inline-end:6px}
.m3-statut{font-size:12.5px;color:var(--muted);margin:0;min-height:1.2em}
.m3-statut[data-ton=alerte]{color:var(--bad,#d6455d);font-weight:600}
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
    // Aménager (lot 56) : la poignée qui agrandit la pièce choisie (44 px, au doigt et au clavier).
    const poignee = el('button', { type: 'button', class: 'm3-poignee', 'data-cle': 'poignee', 'aria-label': MOTS.agrandir, title: MOTS.agrandir, hidden: true });
    zone.append(toile, dessus); racine.append(zone, poignee, bulle, panneau, ctl); host.replaceChildren(racine);
    const ctx2 = dessus.getContext('2d');
    /** L'aménagement en cours (la page seule le tient jusqu'à « Enregistrer ») ; voir plus bas. */
    const E = { actif: false, plan: null, base: '', rev: 0, pile: [], refaire: [], sel: null, outil: 'choisir', poser: null, niveau: 0, appareils: null, envoi: false, statut: null, question: null, cam: { s: 34, ox: 0, oy: 0 }, brouillon: null, cle: '', cleT: 0, saisie: false };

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
      image = 0; if (detruit) return;
      if (E.actif) { dessinerPlan(); return; }
      if (!scene) return;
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
      if (E.actif) { basPlan(e); return; }
      if (!scene || e.button > 0) return; zone.setPointerCapture?.(e.pointerId); doigts.set(e.pointerId, [e.clientX, e.clientY]); cancelAnimationFrame(anim); anim = 0;
      if (doigts.size === 2) { const [a, b] = [...doigts.values()]; geste = { pince: Math.hypot(a[0] - b[0], a[1] - b[1]), zm0: V.zm }; return; }
      geste = { x: e.clientX, y: e.clientY, rz0: V.rz, tl0: V.tl, bouge: false, type: e.pointerType };
    });
    zone.addEventListener('pointermove', (e) => {
      if (E.actif) { bougePlan(e); return; }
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
      if (E.actif) { finPlan(e); return; }
      const g = geste; doigts.delete(e.pointerId); if (g?.pince) { if (doigts.size < 2) geste = null; return; } geste = null;
      if (!g || g.bouge || e.type === 'pointercancel') return;
      const c = viser(e.clientX, e.clientY);
      if (c?.sorte === 'piece') { montrerBulle(null); focaliser(V.focus?.id === c.id ? null : c.id); }
      else if (c) montrerBulle(c, e.clientX, e.clientY);
      else montrerBulle(null);
    };
    zone.addEventListener('pointerup', fin); zone.addEventListener('pointercancel', fin);
    zone.addEventListener('pointerleave', (e) => { if (!E.actif && e.pointerType === 'mouse' && !doigts.size) montrerBulle(null); });
    zone.addEventListener('wheel', (e) => {
      if (E.actif) { e.preventDefault(); const r = zone.getBoundingClientRect(); zoomPlan(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top); return; }
      if (!scene) return; e.preventDefault(); V.zm = clamp(V.zm * (e.deltaY < 0 ? 1.1 : 0.9), 0.3, 4); demander(); }, { passive: false });
    zone.addEventListener('keydown', (e) => {
      if (E.actif) { touchePlan(e); return; }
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
      if (E.actif) { barrePlan(); return; }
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
      if (E.actif) { panneauPlan(); barre(); return; }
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
        note(), boutonAmenager(MOTS.amenager));
      barre();
    }
    const note = () => (donnees?.qui === 'proprietaire' && donnees.appareilsLus === false && donnees.plan.objets.some((ob) => ob.appareil) ? el('p', { class: 'm3-mut' }, MOTS.sansEtats) : null);
    /** « Aménager » : au propriétaire seul (un membre ne voit même pas le bouton ; le serveur refuse de toute façon). */
    const boutonAmenager = (mot) => (donnees?.qui === 'proprietaire' && donnees.plan ? el('button', { type: 'button', class: 'm3-bt m3-prim', 'data-cle': 'amenager', onclick: () => entrerPlan() }, icone(ICONES.crayon), mot) : null);

    // ================================================================ Aménager (lot 56)
    // La maquette du 17/11 : vue du dessus, l'étage choisi (celui du dessous en transparence), la grille d'un mètre ;
    // dessiner, déplacer, agrandir, nommer, retirer une pièce ; ses murs, son sol ; le style de la maison ; poser,
    // tourner, retirer un meuble ou un objet appareil, le relier à un vrai appareil (de son genre) ; ajouter et retirer
    // un étage. Tout reste dans la page jusqu'à « Enregistrer », qui envoie le plan entier ; le serveur le vérifie en
    // entier (au propriétaire seul) et refuse d'écraser un plan changé ailleurs. Aimanté sur 10 cm.
    // Le nom d'un objet relié n'est JAMAIS rempli avec celui de l'appareil (un membre lit le plan).
    const LIM = { pieces: 200, objets: 2000, niveaux: 8, etendue: 500, pieceMin: 0.5, nom: 40, longueurMin: 0.1, longueurMax: 50, pile: 40 };
    const SORTES_APPAREIL = Object.keys(HAUT_PASTILLE), SORTES_MEUBLE = Object.keys(MEUBLES), AVEC_TOUR = new Set([...SORTES_MEUBLE, 'tele', 'clim', 'ruban']);
    const snap = (v) => Math.round(v * 10) / 10;
    const borne = (v, a, b) => snap(clamp(v, a, b));
    const modifie = () => E.actif && JSON.stringify(E.plan) !== E.base;
    const nbNiveaux = () => Math.max(1, E.plan.niveaux | 0);
    const nouvelId = (p) => { const pris = new Set([...E.plan.pieces, ...E.plan.objets].map((x) => x.id)); let id; do { id = p + Math.random().toString(36).slice(2, 10); } while (pris.has(id) || id.length < 3); return id; };
    const choisi = () => (E.sel ? (E.sel.sorte === 'piece' ? E.plan.pieces : E.plan.objets).find((x) => x.id === E.sel.id) : undefined);
    /** Largeur et profondeur d'un objet (m), tourné ou non. */
    function dims(o) {
      const m = MEUBLES[o.sorte]; let w = 0.5, d = 0.5;
      if (m) [w, d] = m; else if (o.sorte === 'tele') [w, d] = [1.8, 0.12]; else if (o.sorte === 'clim') [w, d] = [1.2, 0.3]; else if (o.sorte === 'enceinte') [w, d] = [0.4, 0.4];
      else if (o.sorte === 'ruban') [w, d] = [Number(o.longueur) > 0 ? Number(o.longueur) : 3, 0.06];
      return o.tourne && AVEC_TOUR.has(o.sorte) ? [d, w] : [w, d];
    }
    const pieceDeObjet = (o, plan = E.plan) => { const x = o.x + 0.1, y = o.y + 0.1; for (let i = plan.pieces.length - 1; i >= 0; i--) { const r = plan.pieces[i]; if (r.niveau === o.niveau && x >= r.x && x <= r.x + r.largeur && y >= r.y && y <= r.y + r.profondeur) return r; } return undefined; };
    const voisinDe = (r, s) => { const [nx, ny] = COTES[s], cx = r.x + r.largeur / 2 + nx * (r.largeur / 2 + 0.1), cy = r.y + r.profondeur / 2 + ny * (r.profondeur / 2 + 0.1); return E.plan.pieces.find((o) => o !== r && o.niveau === r.niveau && cx > o.x && cx < o.x + o.largeur && cy > o.y && cy < o.y + o.profondeur); };
    const murExterieur = (r, s) => { const v = voisinDe(r, s); return !v || Boolean(v.ouverte); };
    /** Un nom tapé : sans < > ni caractère de contrôle ou invisible, au plus 40 caractères. */
    const NOM_REFUSE = /[<>\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]/g;
    const nettoyerNom = (t) => [...String(t).replace(NOM_REFUSE, '')].slice(0, LIM.nom).join('');

    // ---- l'historique : « Annuler » et « Refaire » dans la session d'aménagement
    /** Garde l'état d'avant un geste. Une suite de gestes de même clé (les flèches, une frappe) ne compte qu'une fois. */
    function noter(cle) {
      const t = Date.now(); E.statut = null; // « Enregistré. » ou un refus ne restent pas après un nouveau geste
      if (cle && cle === E.cle && t - E.cleT < 1500) { E.cleT = t; return; }
      E.cle = cle || ''; E.cleT = t;
      E.pile.push(JSON.stringify(E.plan)); if (E.pile.length > LIM.pile) E.pile.shift();
      E.refaire = [];
    }
    const finCle = () => { E.cle = ''; };
    function retablir(depuis, vers) {
      if (!depuis.length) return;
      vers.push(JSON.stringify(E.plan)); E.plan = JSON.parse(depuis.pop()); finCle();
      if (E.sel && !choisi()) E.sel = null;
      if (E.niveau >= nbNiveaux()) E.niveau = nbNiveaux() - 1;
      E.question = null; E.statut = null; apres();
    }
    const annuler = () => retablir(E.pile, E.refaire), refaire = () => retablir(E.refaire, E.pile);
    /** Après un geste : le panneau, la barre et l'image. */
    function apres() { remplir(); demander(); }

    // ---- la vue du dessus : un mètre = E.cam.s pixels ; l'origine du plan en (ox, oy)
    const versPlan = (cx, cy) => { const r = zone.getBoundingClientRect(); return [(cx - r.left - E.cam.ox) / E.cam.s, (cy - r.top - E.cam.oy) / E.cam.s]; };
    const versEcran = (x, y) => [x * E.cam.s + E.cam.ox, y * E.cam.s + E.cam.oy];
    const largeurUtile = () => Math.max(120, zone.clientWidth - largeurPanneau());
    const centreVue = () => { const r = zone.getBoundingClientRect(); return versPlan(r.left + largeurUtile() / 2, r.top + zone.clientHeight / 2); };
    function cadrer() {
      const choses = [...E.plan.pieces.filter((p) => p.niveau === E.niveau), ...E.plan.objets.filter((o) => o.niveau === E.niveau).map((o) => { const [w, d] = dims(o); return { x: o.x, y: o.y, largeur: w, profondeur: d }; })];
      let x0 = 0, y0 = 0, x1 = 8, y1 = 6;
      if (choses.length) { x0 = Math.min(...choses.map((c) => c.x)); y0 = Math.min(...choses.map((c) => c.y)); x1 = Math.max(...choses.map((c) => c.x + c.largeur)); y1 = Math.max(...choses.map((c) => c.y + c.profondeur)); }
      if (x1 - x0 < 8) { const c = (x0 + x1) / 2; x0 = Math.max(0, c - 4); x1 = x0 + 8; }
      if (y1 - y0 < 6) { const c = (y0 + y1) / 2; y0 = Math.max(0, c - 3); y1 = y0 + 6; }
      const W0 = largeurUtile(), H0 = Math.max(120, zone.clientHeight);
      E.cam.s = clamp(Math.min(W0 / ((x1 - x0) * 1.15), H0 / ((y1 - y0) * 1.15)), 1, 240);
      E.cam.ox = W0 / 2 - (x0 + x1) / 2 * E.cam.s; E.cam.oy = H0 / 2 - (y0 + y1) / 2 * E.cam.s;
      demander();
    }
    function zoomPlan(k, px, py) {
      const s = clamp(E.cam.s * k, 1, 240), x = (px - E.cam.ox) / E.cam.s, y = (py - E.cam.oy) / E.cam.s;
      E.cam.s = s; E.cam.ox = px - x * s; E.cam.oy = py - y * s; demander();
    }
    const zoomCentre = (k) => zoomPlan(k, largeurUtile() / 2, zone.clientHeight / 2);

    // ---- le dessin de la vue du dessus (une image seulement quand quelque chose change)
    const glyphes = {};
    const glyphe = (s) => (typeof Path2D === 'function' && GLYPHES[s] ? (glyphes[s] ??= new Path2D(GLYPHES[s])) : null);
    function dessinerPlan() {
      const dpr = Math.min(2, W.devicePixelRatio || 1), w = Math.max(1, Math.round(zone.clientWidth * dpr)), h = Math.max(1, Math.round(zone.clientHeight * dpr));
      if (dessus.width !== w || dessus.height !== h) { dessus.width = w; dessus.height = h; }
      const t0 = performance.now(), c = ctx2, s = E.cam.s, W0 = w / dpr, H0 = h / dpr;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cs = getComputedStyle(racine), police = cs.fontFamily || 'system-ui', encre = cs.getPropertyValue('--ink').trim() || '#111', fond = cs.getPropertyValue('--panel').trim() || '#fff', trait = cs.getPropertyValue('--line').trim() || '#999', accent = cs.getPropertyValue('--accent').trim() || '#e3ac3f';
      const X = (x) => x * s + E.cam.ox, Y = (y) => y * s + E.cam.oy;
      // La grille d'un mètre (de cinq ou vingt-cinq quand on est loin), dans le plan (0 à 500 m).
      const pas = s >= 10 ? 1 : s >= 2.5 ? 5 : 25;
      const xa = clamp(Math.floor(-E.cam.ox / s / pas) * pas, 0, LIM.etendue), xb = clamp(Math.ceil((W0 - E.cam.ox) / s / pas) * pas, 0, LIM.etendue);
      const ya = clamp(Math.floor(-E.cam.oy / s / pas) * pas, 0, LIM.etendue), yb = clamp(Math.ceil((H0 - E.cam.oy) / s / pas) * pas, 0, LIM.etendue);
      c.save(); c.strokeStyle = trait; c.lineWidth = 1; c.globalAlpha = 0.45; c.beginPath();
      for (let x = xa; x <= xb; x += pas) { c.moveTo(Math.round(X(x)) + 0.5, Y(ya)); c.lineTo(Math.round(X(x)) + 0.5, Y(yb)); }
      for (let y = ya; y <= yb; y += pas) { c.moveTo(X(xa), Math.round(Y(y)) + 0.5); c.lineTo(X(xb), Math.round(Y(y)) + 0.5); }
      c.stroke(); c.globalAlpha = 1; c.lineWidth = 2; c.strokeRect(X(0), Y(0), LIM.etendue * s, LIM.etendue * s); c.restore();
      // L'étage du dessous, en transparence (comme la maquette).
      c.save(); c.globalAlpha = 0.28; c.setLineDash([5, 4]); c.strokeStyle = encre;
      for (const r of E.plan.pieces) if (r.niveau === E.niveau - 1) { c.fillStyle = SOLS[r.sol] ?? SOLS.beton; c.fillRect(X(r.x), Y(r.y), r.largeur * s, r.profondeur * s); c.strokeRect(X(r.x), Y(r.y), r.largeur * s, r.profondeur * s); }
      c.restore();
      // Les pièces de l'étage.
      c.font = `600 12px ${police}`; c.textBaseline = 'top';
      for (const r of E.plan.pieces) {
        if (r.niveau !== E.niveau) continue;
        const x = X(r.x), y = Y(r.y), lw = r.largeur * s, lh = r.profondeur * s, choisie = E.sel?.sorte === 'piece' && E.sel.id === r.id;
        c.fillStyle = SOLS[r.sol] ?? SOLS.beton; c.fillRect(x, y, lw, lh);
        c.save(); if (r.ouverte) c.setLineDash([6, 4]); c.strokeStyle = choisie ? accent : 'rgba(0,0,0,.45)'; c.lineWidth = choisie ? 3 : 1.5; c.strokeRect(x, y, lw, lh); c.restore();
        if (lw > 34 && lh > 20) {
          const t = nomPiece(r), rtl = sens(t) === 'rtl';
          c.save(); c.beginPath(); c.rect(x + 2, y + 2, lw - 4, lh - 4); c.clip(); c.direction = rtl ? 'rtl' : 'ltr'; c.textAlign = 'start';
          c.fillStyle = 'rgba(255,255,255,.78)'; const tw = Math.min(lw - 12, c.measureText(t).width + 10); c.fillRect(rtl ? x + lw - 6 - tw : x + 6, y + 5, tw, 18);
          c.fillStyle = '#1f2430'; c.fillText(t, rtl ? x + lw - 11 : x + 11, y + 8, lw - 22); c.restore();
        }
      }
      // Les objets de l'étage : les meubles en boîtes vues du dessus, les appareils en pastilles (bord plein : relié ; pointillé : pas relié).
      const pastilles = [];
      for (const o of E.plan.objets) {
        if (o.niveau !== E.niveau) continue;
        const [ow, od] = dims(o), x = X(o.x), y = Y(o.y), choisi1 = E.sel?.sorte === 'objet' && E.sel.id === o.id, m = MEUBLES[o.sorte];
        if (m) {
          c.fillStyle = m[3];
          if (o.sorte === 'arbre' || o.sorte === 'plante') { c.beginPath(); c.ellipse(x + ow * s / 2, y + od * s / 2, Math.max(2, ow * s / 2), Math.max(2, od * s / 2), 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = choisi1 ? accent : 'rgba(0,0,0,.35)'; c.lineWidth = choisi1 ? 3 : 1; c.stroke(); }
          else { c.fillRect(x, y, Math.max(2, ow * s), Math.max(2, od * s)); c.strokeStyle = choisi1 ? accent : 'rgba(0,0,0,.35)'; c.lineWidth = choisi1 ? 3 : 1; c.strokeRect(x, y, Math.max(2, ow * s), Math.max(2, od * s)); }
          continue;
        }
        if (!estAppareil(o)) continue;
        if (o.sorte === 'tele' || o.sorte === 'clim' || o.sorte === 'enceinte' || o.sorte === 'ruban') { c.fillStyle = o.sorte === 'clim' ? '#f1f5f9' : o.sorte === 'ruban' ? '#ff9f43' : '#1f2430'; c.fillRect(x, y, Math.max(2, ow * s), Math.max(2, od * s)); }
        pastilles.push([o, x + ow * s / 2, y + od * s / 2, choisi1]);
      }
      for (const [o, px, py, ch] of pastilles) {
        c.beginPath(); c.arc(px, py, 13, 0, Math.PI * 2); c.fillStyle = fond; c.fill();
        // Bord plein : relié à un appareil qu'Odin connaît ; pointillé : pas relié, ou appareil retiré.
        const connu = o.appareil && (!Array.isArray(E.appareils) || E.appareils.some((a) => a.id === o.appareil));
        c.lineWidth = ch ? 3 : 1.5; c.strokeStyle = ch ? accent : trait; if (!connu) c.setLineDash([3, 3]); c.stroke(); c.setLineDash([]);
        const g = glyphe(o.sorte); if (g) { c.save(); c.translate(px - 8, py - 8); c.scale(16 / 24, 16 / 24); c.strokeStyle = encre; c.lineWidth = 2.4; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(g); c.restore(); }
      }
      // La pièce qu'on dessine.
      if (E.brouillon) { const b = E.brouillon; c.save(); c.setLineDash([6, 4]); c.strokeStyle = accent; c.lineWidth = 2; c.fillStyle = 'rgba(127,127,127,.18)'; c.fillRect(X(b.x), Y(b.y), b.largeur * s, b.profondeur * s); c.strokeRect(X(b.x), Y(b.y), b.largeur * s, b.profondeur * s); c.restore(); }
      placerPoignee();
      W.OdinMaison3D.mesure = { ms: performance.now() - t0, amenager: true, pieces: E.plan.pieces.length, objets: E.plan.objets.length, vue: { ...E.cam } };
    }
    function placerPoignee() {
      const p = E.sel?.sorte === 'piece' ? choisi() : undefined;
      if (!E.actif || !p || p.niveau !== E.niveau) { poignee.hidden = true; return; }
      const [x, y] = versEcran(p.x + p.largeur, p.y + p.profondeur);
      poignee.hidden = !(x >= 0 && y >= 0 && x <= zone.clientWidth && y <= zone.clientHeight);
      poignee.style.left = `${zone.offsetLeft + x}px`; poignee.style.top = `${zone.offsetTop + y}px`;
    }

    // ---- ce qui est sous le doigt : un objet (sa pastille, ou son dessus, au moins 44 px), sinon une pièce
    function viserPlan(cx, cy) {
      const r = zone.getBoundingClientRect(), px = cx - r.left, py = cy - r.top, s = E.cam.s;
      for (let i = E.plan.objets.length - 1; i >= 0; i--) {
        const o = E.plan.objets[i]; if (o.niveau !== E.niveau) continue;
        const [w, d] = dims(o), [x, y] = versEcran(o.x, o.y), mx = x + w * s / 2, my = y + d * s / 2;
        if (estAppareil(o) && Math.hypot(px - mx, py - my) <= 22) return { sorte: 'objet', id: o.id };
        const hw = Math.max(22, w * s / 2), hd = Math.max(22, d * s / 2);
        if (MEUBLES[o.sorte] && Math.abs(px - mx) <= hw && Math.abs(py - my) <= hd) return { sorte: 'objet', id: o.id };
      }
      const [x, y] = versPlan(cx, cy);
      for (let i = E.plan.pieces.length - 1; i >= 0; i--) { const p = E.plan.pieces[i]; if (p.niveau === E.niveau && x >= p.x && x <= p.x + p.largeur && y >= p.y && y <= p.y + p.profondeur) return { sorte: 'piece', id: p.id }; }
      return null;
    }

    // ---- les gestes sur le plan
    let gp = null; const doigtsPlan = new Map();
    /** Ce qu'un déplacement emporte : la pièce et les objets posés dedans (comme la maquette), ou l'objet seul. */
    function emporte(c) {
      if (c.sorte === 'piece') { const p = E.plan.pieces.find((x) => x.id === c.id); return { p, x0: p.x, y0: p.y, objets: E.plan.objets.filter((o) => pieceDeObjet(o) === p).map((o) => [o, o.x, o.y]) }; }
      const o = E.plan.objets.find((x) => x.id === c.id); return { o, x0: o.x, y0: o.y };
    }
    function deplacer(m, dx, dy) {
      if (m.p) {
        const nx = borne(m.x0 + dx, 0, LIM.etendue - m.p.largeur), ny = borne(m.y0 + dy, 0, LIM.etendue - m.p.profondeur), ddx = nx - m.x0, ddy = ny - m.y0;
        m.p.x = nx; m.p.y = ny; for (const [o, ox, oy] of m.objets) { o.x = borne(ox + ddx, 0, LIM.etendue); o.y = borne(oy + ddy, 0, LIM.etendue); }
      } else { m.o.x = borne(m.x0 + dx, 0, LIM.etendue); m.o.y = borne(m.y0 + dy, 0, LIM.etendue); }
    }
    function basPlan(e) {
      if (e.button > 0) return; e.preventDefault(); zone.focus({ preventScroll: true }); // ni sélection de texte en glissant, et le clavier suit le doigt
      zone.setPointerCapture?.(e.pointerId); doigtsPlan.set(e.pointerId, [e.clientX, e.clientY]);
      if (doigtsPlan.size === 2) {
        // Deux doigts : zoomer et glisser la vue ; un geste commencé est défait.
        if (gp?.m && gp.bouge && E.pile.length) { E.plan = JSON.parse(E.pile.pop()); finCle(); }
        E.brouillon = null; const [a, b] = [...doigtsPlan.values()];
        gp = { pince: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s0: E.cam.s, ox0: E.cam.ox, oy0: E.cam.oy, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 }; demander(); return;
      }
      if (doigtsPlan.size > 2) return;
      const [x, y] = versPlan(e.clientX, e.clientY);
      gp = { cx: e.clientX, cy: e.clientY, x, y, bouge: false };
      if (E.poser) { gp.type = 'poser'; return; }
      if (E.outil === 'piece') { gp.type = 'brouillon'; return; }
      const c = viserPlan(e.clientX, e.clientY);
      if (c) { gp.type = 'deplacer'; gp.cible = c; if (E.sel?.id !== c.id) { E.sel = c; E.question = null; demander(); } return; }
      gp.type = 'vue'; gp.ox0 = E.cam.ox; gp.oy0 = E.cam.oy;
    }
    function bougePlan(e) {
      if (doigtsPlan.has(e.pointerId)) doigtsPlan.set(e.pointerId, [e.clientX, e.clientY]);
      if (!gp) return;
      if (gp.pince) {
        if (doigtsPlan.size < 2) return; const [a, b] = [...doigtsPlan.values()], r = zone.getBoundingClientRect();
        const k = Math.hypot(a[0] - b[0], a[1] - b[1]) / gp.pince, s = clamp(gp.s0 * k, 1, 240), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const px = gp.mx - r.left, py = gp.my - r.top, wx = (px - gp.ox0) / gp.s0, wy = (py - gp.oy0) / gp.s0;
        E.cam.s = s; E.cam.ox = mx - r.left - wx * s; E.cam.oy = my - r.top - wy * s; demander(); return;
      }
      if (!gp.bouge && Math.hypot(e.clientX - gp.cx, e.clientY - gp.cy) > 5) {
        gp.bouge = true;
        if (gp.type === 'deplacer') { noter(); gp.m = emporte(gp.cible); }
      }
      if (!gp.bouge) return;
      const [x, y] = versPlan(e.clientX, e.clientY);
      if (gp.type === 'deplacer') { deplacer(gp.m, x - gp.x, y - gp.y); demander(); }
      else if (gp.type === 'brouillon') { const x0 = borne(Math.min(x, gp.x), 0, LIM.etendue), y0 = borne(Math.min(y, gp.y), 0, LIM.etendue); E.brouillon = { x: x0, y: y0, largeur: borne(Math.max(x, gp.x), 0, LIM.etendue) - x0, profondeur: borne(Math.max(y, gp.y), 0, LIM.etendue) - y0 }; demander(); }
      else if (gp.type === 'vue') { E.cam.ox = gp.ox0 + e.clientX - gp.cx; E.cam.oy = gp.oy0 + e.clientY - gp.cy; demander(); }
    }
    function finPlan(e) {
      doigtsPlan.delete(e.pointerId);
      const g = gp; if (!g) return;
      if (g.pince) { if (doigtsPlan.size === 0) gp = null; return; }
      gp = null; if (e.type === 'pointercancel') { E.brouillon = null; demander(); return; }
      const [x, y] = versPlan(e.clientX, e.clientY);
      if (g.type === 'poser' && !g.bouge) { poserObjet(E.poser, x, y); return; }
      if (g.type === 'brouillon') {
        const b = E.brouillon; E.brouillon = null;
        if (g.bouge && b && b.largeur >= LIM.pieceMin && b.profondeur >= LIM.pieceMin) ajouterPiece(b.x, b.y, b.largeur, b.profondeur);
        else if (!g.bouge) ajouterPiece(x - 2, y - 1.5, 4, 3);
        else demander();
        return;
      }
      if (g.type === 'deplacer') { finCle(); apres(); return; }
      if (g.type === 'vue' && !g.bouge && E.sel) { E.sel = null; apres(); }
    }
    // La poignée : tirer (doigt, souris) ou ses flèches (clavier) agrandit la pièce de 10 cm (1 m avec Maj).
    let gpo = null;
    function agrandir(p, w, d) { p.largeur = borne(w, LIM.pieceMin, LIM.etendue - p.x); p.profondeur = borne(d, LIM.pieceMin, LIM.etendue - p.y); }
    poignee.addEventListener('pointerdown', (e) => { const p = choisi(); if (!p || e.button > 0) return; e.stopPropagation(); e.preventDefault(); poignee.setPointerCapture?.(e.pointerId); const [x, y] = versPlan(e.clientX, e.clientY); gpo = { p, x, y, w0: p.largeur, d0: p.profondeur, bouge: false }; });
    poignee.addEventListener('pointermove', (e) => { if (!gpo) return; if (!gpo.bouge) { gpo.bouge = true; noter(); } const [x, y] = versPlan(e.clientX, e.clientY); agrandir(gpo.p, gpo.w0 + x - gpo.x, gpo.d0 + y - gpo.y); demander(); });
    const finPoignee = () => { if (!gpo) return; const b = gpo.bouge; gpo = null; if (b) { finCle(); apres(); } };
    poignee.addEventListener('pointerup', finPoignee); poignee.addEventListener('pointercancel', finPoignee);
    poignee.addEventListener('keydown', (e) => {
      const p = choisi(), pas = e.shiftKey ? 1 : 0.1, k = e.key; if (!p) return;
      const d = { ArrowRight: [pas, 0], ArrowLeft: [-pas, 0], ArrowDown: [0, pas], ArrowUp: [0, -pas] }[k]; if (!d) return;
      e.preventDefault(); noter(`agrandir:${p.id}`); agrandir(p, p.largeur + d[0], p.profondeur + d[1]); majChamps(); demander();
    });
    // Le clavier sur le plan.
    function touchePlan(e) {
      const k = e.key, ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) refaire(); else annuler(); return; }
      if (ctrl && (k === 'y' || k === 'Y')) { e.preventDefault(); refaire(); return; }
      if (ctrl || e.altKey) return;
      const pas = e.shiftKey ? 1 : 0.1, d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[k];
      if (d) {
        e.preventDefault(); const o = choisi();
        if (o) { noter(`fleches:${o.id}`); deplacer(emporte(E.sel), d[0] * pas, d[1] * pas); majChamps(); demander(); }
        else { E.cam.ox -= d[0] * E.cam.s * (e.shiftKey ? 5 : 1); E.cam.oy -= d[1] * E.cam.s * (e.shiftKey ? 5 : 1); demander(); }
        return;
      }
      if (k === '+' || k === '=') { e.preventDefault(); zoomCentre(1.2); return; }
      if (k === '-' || k === '_') { e.preventDefault(); zoomCentre(1 / 1.2); return; }
      if (k === 'Enter' || k === ' ') {
        const [x, y] = centreVue();
        if (E.poser) { e.preventDefault(); poserObjet(E.poser, x, y); }
        else if (E.outil === 'piece') { e.preventDefault(); ajouterPiece(x - 2, y - 1.5, 4, 3); }
        return;
      }
      if ((k === 'Delete' || k === 'Backspace') && E.sel) { e.preventDefault(); retirer(); }
    }

    // ---- les gestes sur le plan, un à un
    function ajouterPiece(x, y, w, d) {
      if (E.plan.pieces.length >= LIM.pieces) { E.statut = { texte: MOTS.limitePieces, ton: 'alerte' }; remplir(); return; }
      noter(); w = borne(w, LIM.pieceMin, LIM.etendue); d = borne(d, LIM.pieceMin, LIM.etendue);
      const p = { id: nouvelId('p'), nom: '', niveau: E.niveau, x: borne(x, 0, LIM.etendue - w), y: borne(y, 0, LIM.etendue - d), largeur: w, profondeur: d, sol: 'parquet', ouverte: false, murs: {} };
      E.plan.pieces.push(p); E.sel = { sorte: 'piece', id: p.id }; E.outil = 'choisir'; E.statut = { texte: MOTS.pieceCreee }; apres();
    }
    function poserObjet(sorte, x, y, appareil) {
      if (E.plan.objets.length >= LIM.objets) { E.statut = { texte: MOTS.limiteObjets, ton: 'alerte' }; remplir(); return; }
      noter(); const o = { id: nouvelId('o'), sorte, nom: '', niveau: E.niveau, x: 0, y: 0, tourne: false };
      if (sorte === 'ruban') o.longueur = 3;
      const [w, d] = dims(o); o.x = borne(x - w / 2, 0, LIM.etendue); o.y = borne(y - d / 2, 0, LIM.etendue);
      if (appareil) o.appareil = appareil; // le nom reste vide : jamais celui de l'appareil
      E.plan.objets.push(o); E.sel = { sorte: 'objet', id: o.id }; E.poser = null; E.statut = null; apres();
    }
    function retirer() {
      const o = choisi(); if (!o) return;
      if (E.sel.sorte === 'piece') {
        // Une pièce : on demande d'abord, en disant combien d'objets partent avec elle (sa réponse du 30/11).
        E.question = { sorte: 'piece', id: o.id, n: E.plan.objets.filter((x) => pieceDeObjet(x) === o).length }; remplir();
        setTimeout(() => panneau.querySelector('[data-cle="q:garder"]')?.focus(), 0); return;
      }
      noter(); E.plan.objets = E.plan.objets.filter((x) => x !== o);
      E.sel = null; apres(); zone.focus();
    }
    /** Supprime la pièce et tout ce qui est posé dedans, en un seul pas (« Annuler » rend tout). */
    function retirerPiece(id) {
      const p = E.plan.pieces.find((x) => x.id === id); E.question = null; if (!p) { remplir(); return; }
      const dedans = new Set(E.plan.objets.filter((x) => pieceDeObjet(x) === p));
      noter(); E.plan.pieces = E.plan.pieces.filter((x) => x !== p); E.plan.objets = E.plan.objets.filter((x) => !dedans.has(x));
      E.sel = null; apres(); zone.focus();
    }
    function changer(f, cle) { noter(cle); f(); if (!cle) finCle(); apres(); }
    function ajouterEtage() {
      if (nbNiveaux() >= LIM.niveaux) { E.statut = { texte: MOTS.limiteEtages, ton: 'alerte' }; remplir(); return; }
      noter(); E.plan.niveaux = nbNiveaux() + 1; E.niveau = E.plan.niveaux - 1; E.sel = null; E.statut = { texte: MOTS.etageAjoute(nomEtage(E.niveau)) }; apres(); cadrer();
    }
    /** Retirer l'étage `l` ; ses pièces et objets vont à l'étage `vers` (renuméroté), ou partent avec lui (`vers` absent). */
    function retirerEtage(l, garder) {
      noter();
      const nv = (n) => (n > l ? n - 1 : n === l ? Math.max(0, l - 1) : n);
      if (!garder) { E.plan.pieces = E.plan.pieces.filter((p) => p.niveau !== l); E.plan.objets = E.plan.objets.filter((o) => o.niveau !== l); }
      for (const x of [...E.plan.pieces, ...E.plan.objets]) x.niveau = nv(x.niveau);
      E.plan.niveaux = nbNiveaux() - 1; E.niveau = clamp(Math.max(0, l - 1), 0, E.plan.niveaux - 1); E.sel = null; E.question = null; apres(); cadrer();
    }
    function demanderRetirerEtage() {
      const l = E.niveau, p = E.plan.pieces.filter((x) => x.niveau === l).length, o = E.plan.objets.filter((x) => x.niveau === l).length;
      if (!p && !o) { retirerEtage(l, false); return; }
      E.question = { sorte: 'etage', l, p, o }; remplir(); setTimeout(() => panneau.querySelector('[data-cle="q:garder"]')?.focus(), 0);
    }

    // ---- entrer, enregistrer, quitter
    async function chargerAppareils() {
      E.appareils = null;
      let r = null; try { const rep = await fetch('/api/widgets/donnees?plan=maison&liste=appareils', { headers: { accept: 'application/json' }, cache: 'no-store' }); r = rep.ok ? await rep.json().catch(() => null) : null; } catch { r = null; }
      if (!E.actif || detruit) return;
      E.appareils = r && r.lus === true && Array.isArray(r.appareils) ? r.appareils.filter((a) => a && typeof a.id === 'string' && Array.isArray(a.sortes)) : { panne: true };
      remplir();
    }
    function entrerPlan() {
      if (!donnees?.plan || donnees.qui !== 'proprietaire' || E.actif) return;
      E.actif = true; E.plan = JSON.parse(JSON.stringify(donnees.plan)); E.base = JSON.stringify(E.plan); E.rev = Number(donnees.plan.rev) || 0;
      Object.assign(E, { pile: [], refaire: [], sel: null, outil: 'choisir', poser: null, niveau: clamp(V.etage ?? 0, 0, nbNiveaux() - 1), envoi: false, statut: null, question: null, brouillon: null, cle: '', carteVue: '' });
      cancelAnimationFrame(anim); anim = 0; bulle.hidden = true; V.pointe = null; etatVide(null);
      toile.hidden = true; racine.classList.add('m3-edit'); racine.classList.remove('nuit');
      zone.setAttribute('aria-label', MOTS.planVue(nomEtage(E.niveau)));
      W.addEventListener('beforeunload', avantDepart);
      panneau.scrollTop = 0; remplir(); cadrer(); void chargerAppareils();
      setTimeout(() => zone.focus(), 0);
    }
    function sortirPlan() {
      E.actif = false; E.plan = null; E.pile = []; E.refaire = []; E.sel = null; E.question = null; gp = null; gpo = null;
      W.removeEventListener('beforeunload', avantDepart);
      poignee.hidden = true; toile.hidden = false; racine.classList.remove('m3-edit'); panneau.scrollTop = 0;
      ctx2.setTransform(1, 0, 0, 1, 0, 0); ctx2.clearRect(0, 0, dessus.width, dessus.height);
      void charger(true).then(() => { if (!detruit) { const b = panneau.querySelector('[data-cle="amenager"]'); (b || zone).focus(); } });
    }
    const avantDepart = (e) => { if (modifie()) { e.preventDefault(); e.returnValue = ''; } };
    function quitter() { if (modifie()) { E.question = { sorte: 'quitter' }; remplir(); setTimeout(() => panneau.querySelector('[data-cle="q:continuer"]')?.focus(), 0); } else sortirPlan(); }
    /** La seule écriture de la page : le plan entier, à sa route (le serveur vérifie tout, au propriétaire seul). */
    async function envoyerPlan(plan, rev) {
      const rep = await fetch('/api/widgets/donnees?plan=maison', { method: 'POST', headers: { 'content-type': 'application/json', 'x-odin': '1', accept: 'application/json' }, cache: 'no-store', body: JSON.stringify({ plan, rev }) });
      return { statut: rep.status, r: await rep.json().catch(() => null) };
    }
    /**
     * Plan gardé illisible (sa réponse du 30/11 : « Recommencer ») : au propriétaire seul, après confirmation, un plan
     * vide est écrit par le même chemin ; le serveur garde l'illisible à côté (rien n'est effacé).
     */
    function illisible(r) {
      const texte = el('p', { role: 'status' }, MOTS.illisible);
      if (r?.qui !== 'proprietaire') return texte;
      const zoneQ = el('div', { class: 'm3-actions' });
      const statutR = el('p', { class: 'm3-statut', role: 'status', 'aria-live': 'polite' });
      const bouton0 = () => el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'recommencer', onclick: demanderR }, MOTS.recommencer);
      async function recommencer(e) {
        e.currentTarget.disabled = true; statutR.removeAttribute('data-ton'); statutR.textContent = MOTS.enregistrement; let x = null;
        try { x = await envoyerPlan({ v: 1, niveaux: 1, style: {}, pieces: [], objets: [] }, 0); } catch { x = null; }
        if (detruit) return;
        if (x?.r?.ok === true) { await charger(true); setTimeout(() => panneau.querySelector('[data-cle="amenager"]')?.focus(), 0); return; }
        statutR.setAttribute('data-ton', 'alerte');
        statutR.textContent = !x ? MOTS.incertain : x.r?.erreur === 'conflit' ? MOTS.conflit : MOTS.pasEnregistre + (MOTS.raisons[x.r?.erreur] ?? (x.statut === 401 ? MOTS.raisons.session : MOTS.raisons.autre));
        zoneQ.replaceChildren(bouton0());
      }
      function demanderR() {
        zoneQ.replaceChildren(el('div', { class: 'm3-carte m3-question', role: 'alertdialog', 'aria-label': MOTS.recommencer }, el('b', {}, MOTS.confirmerRecommencer), el('div', { class: 'm3-actions' },
          el('button', { type: 'button', class: 'm3-bt m3-prim', 'data-cle': 'q:garder', onclick: () => { zoneQ.replaceChildren(bouton0()); zoneQ.querySelector('button')?.focus(); } }, MOTS.garderIllisible),
          el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'q:recommencer', onclick: recommencer }, MOTS.recommencer))));
        setTimeout(() => zoneQ.querySelector('[data-cle="q:garder"]')?.focus(), 0);
      }
      zoneQ.append(bouton0());
      return el('div', {}, texte, zoneQ, statutR);
    }
    async function enregistrer() {
      if (E.envoi || !E.actif) return;
      E.envoi = true; E.question = null; E.statut = { texte: MOTS.enregistrement }; remplir();
      const envoye = JSON.stringify(E.plan);
      let statut = 0, r = null;
      try {
        ({ statut, r } = await envoyerPlan(E.plan, E.rev));
      } catch { r = null; }
      E.envoi = false; if (!E.actif || detruit) return;
      if (r && r.ok === true && Number.isSafeInteger(r.rev)) {
        E.rev = r.rev; E.base = envoye; E.statut = { texte: MOTS.enregistre };
        if (donnees) donnees.plan = { ...JSON.parse(envoye), rev: r.rev };
      } else if (r && r.erreur === 'conflit') {
        E.question = { sorte: 'conflit' }; E.statut = null;
      } else if (r && typeof r.erreur === 'string') {
        E.statut = { texte: MOTS.pasEnregistre + (MOTS.raisons[r.erreur] ?? MOTS.raisons.autre), ton: 'alerte' };
        const m = /^(pieces|objets)\.(\d+)/.exec(String(r.chemin ?? '')), x = m ? E.plan[m[1]][Number(m[2])] : undefined;
        if (x) { E.sel = { sorte: m[1] === 'pieces' ? 'piece' : 'objet', id: x.id }; E.niveau = clamp(x.niveau | 0, 0, nbNiveaux() - 1); }
      } else E.statut = { texte: statut === 401 ? MOTS.pasEnregistre + MOTS.raisons.session : statut ? MOTS.pasEnregistre + MOTS.raisons.autre : MOTS.incertain, ton: 'alerte' };
      apres();
    }
    /** Échap pendant l'aménagement : fermer la question, sinon lâcher l'outil, sinon le choix, sinon quitter (en demandant). */
    function echap() {
      if (!E.actif) return false;
      if (E.question) { E.question = null; remplir(); zone.focus(); }
      else if (E.poser || E.outil !== 'choisir' || E.brouillon) { E.poser = null; E.outil = 'choisir'; E.brouillon = null; apres(); }
      else if (E.sel) { E.sel = null; apres(); }
      else quitter();
      return true;
    }

    // ---- la barre et le panneau de l'aménagement
    function barrePlan() {
      const b = (nom, ic, quoi, off) => { const n = bouton(nom, ic, quoi); if (off) n.disabled = true; return n; };
      ctl.replaceChildren(
        b(MOTS.annuler, 'annuler', annuler, !E.pile.length), b(MOTS.refaire, 'refaire', refaire, !E.refaire.length),
        b(MOTS.zoomer, 'zin', () => zoomCentre(1.25)), b(MOTS.dezoomer, 'zout', () => zoomCentre(1 / 1.25)), b(MOTS.recentrer, 'recentrer', cadrer));
      ctl.hidden = false;
    }
    const champ = (label, n) => el('label', { class: 'm3-champ' }, el('span', {}, label), n);
    function nombre(cle, label, val, min, max, f) {
      const n = el('input', { type: 'number', inputmode: 'decimal', step: '0.1', min: String(min), max: String(max), value: String(val), 'data-cle': cle });
      n.addEventListener('change', () => { const v = Number(n.value); if (!Number.isFinite(v)) { n.value = String(val); return; } changer(() => f(v)); });
      return champ(label, n);
    }
    function liste(cle, label, options, val, f) {
      const s = el('select', { 'data-cle': cle }, options.map(([v, t, g]) => (g ? el('optgroup', { label: g }, v.map(([v2, t2, off]) => el('option', { value: v2, selected: v2 === val ? true : null, disabled: off ? true : null }, t2))) : el('option', { value: v, selected: v === val ? true : null }, t))));
      s.addEventListener('change', () => changer(() => f(s.value)));
      return champ(label, s);
    }
    function nomChamp(o, defaut) {
      const n = el('input', { type: 'text', value: o.nom, placeholder: defaut, dir: 'auto', autocomplete: 'off', spellcheck: 'false', 'data-cle': `nom:${o.id}` });
      const aide = el('small', { class: 'm3-mut', hidden: true }, MOTS.signesRefuses);
      n.addEventListener('focus', () => { E.saisie = false; });
      n.addEventListener('input', () => {
        const propre = nettoyerNom(n.value); aide.hidden = !/[<>]/.test(n.value);
        if (propre !== n.value) n.value = propre;
        if (propre === o.nom) return;
        if (!E.saisie) { noter(); E.saisie = true; }
        o.nom = propre; demander(); majStatut(); barrePlan();
      });
      n.addEventListener('change', () => { const t = n.value.normalize('NFC').trim(); if (t !== o.nom) { o.nom = t; } n.value = o.nom; E.saisie = false; finCle(); demander(); majStatut(); });
      return [champ(MOTS.nom, n), aide];
    }
    let statutEl = null;
    /** Après une flèche : seulement les nombres du panneau (le panneau entier n'est pas refait à chaque touche). */
    function majChamps() {
      const o = choisi(); if (!o) return;
      for (const k of ['x', 'y', 'largeur', 'profondeur']) { const n = panneau.querySelector(`input[data-cle="${k}"]`); if (n && typeof o[k] === 'number') n.value = String(o[k]); }
      majStatut(); barrePlan();
    }
    function majStatut() {
      if (!statutEl) return;
      const s = E.statut ?? (modifie() ? { texte: MOTS.nonEnregistre } : null);
      statutEl.textContent = s?.texte ?? ''; if (s?.ton) statutEl.setAttribute('data-ton', s.ton); else statutEl.removeAttribute('data-ton');
      const m = modifie(), enr = panneau.querySelector('[data-cle="enregistrer"]'), q = panneau.querySelector('[data-cle="quitter"]');
      if (enr) enr.disabled = E.envoi || !m; if (q) q.textContent = m ? MOTS.quitterSans : MOTS.voir3d;
    }
    function panneauPlan() {
      const nv = nbNiveaux(), plan = E.plan, sel = choisi();
      const tete = el('div', { class: 'm3-hd' }, el('div', {}, el('b', {}, MOTS.amenagerTitre), el('small', {}, MOTS.amenagerAide)));
      statutEl = el('p', { class: 'm3-statut', role: 'status', 'aria-live': 'polite' });
      const actions = el('div', { class: 'm3-actions' },
        el('button', { type: 'button', class: 'm3-bt m3-prim', 'data-cle': 'enregistrer', disabled: E.envoi || !modifie() ? true : null, onclick: () => enregistrer() }, icone(ICONES.disquette), E.envoi ? MOTS.enregistrement : MOTS.enregistrer),
        el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'quitter', onclick: () => quitter() }, modifie() ? MOTS.quitterSans : MOTS.voir3d));
      // Une question en attente (quitter, retirer un étage, plan changé ailleurs).
      let question = null; const q = E.question;
      const qb = (cle, mot, f, prim) => el('button', { type: 'button', class: `m3-bt${prim ? ' m3-prim' : ''}`, 'data-cle': `q:${cle}`, onclick: f }, mot);
      if (q?.sorte === 'quitter') question = el('div', { class: 'm3-carte m3-question', role: 'alertdialog', 'aria-label': MOTS.quitterSans }, el('b', {}, MOTS.confirmerQuitter), el('div', { class: 'm3-actions' }, qb('continuer', MOTS.continuer, () => { E.question = null; remplir(); zone.focus(); }, true), qb('quitter', MOTS.quitterSans, () => sortirPlan())));
      else if (q?.sorte === 'conflit') question = el('div', { class: 'm3-carte m3-question', role: 'alertdialog', 'aria-label': MOTS.recharger }, el('b', {}, MOTS.conflit), el('div', { class: 'm3-actions' }, qb('continuer', MOTS.continuer, () => { E.question = null; remplir(); }, true), qb('recharger', MOTS.recharger, () => { E.question = { sorte: 'recharger' }; remplir(); setTimeout(() => panneau.querySelector('[data-cle="q:continuer"]')?.focus(), 0); })));
      else if (q?.sorte === 'recharger') question = el('div', { class: 'm3-carte m3-question', role: 'alertdialog', 'aria-label': MOTS.recharger }, el('b', {}, MOTS.confirmerRecharger), el('div', { class: 'm3-actions' }, qb('continuer', MOTS.continuer, () => { E.question = null; remplir(); }, true), qb('recharger', MOTS.recharger, () => sortirPlan())));
      else if (q?.sorte === 'piece') question = el('div', { class: 'm3-carte m3-question', role: 'alertdialog', 'aria-label': MOTS.supprimer }, el('b', {}, MOTS.questionPiece(q.n)), el('div', { class: 'm3-actions' }, qb('garder', MOTS.garderPiece, () => { E.question = null; remplir(); zone.focus(); }, true), qb('supprimer', MOTS.supprimer, () => retirerPiece(q.id))));
      else if (q?.sorte === 'etage') {
        const vers = q.l > 0 ? nomEtage(q.l - 1) : nomEtage(1);
        question = el('div', { class: 'm3-carte m3-question', role: 'alertdialog', 'aria-label': MOTS.retirerEtage }, el('b', {}, MOTS.questionEtage(q.p, q.o)), el('div', { class: 'm3-actions' },
          qb('garder', MOTS.garderEtage, () => { E.question = null; remplir(); }, true), qb('deplacer', MOTS.deplacerVers(vers), () => retirerEtage(q.l, true)), qb('retirer', MOTS.retirerAussi, () => retirerEtage(q.l, false))));
      }
      // L'étage.
      const etages = Array.from({ length: nv }, (_, l) => l);
      const etage = [el('h3', {}, MOTS.etage1), el('div', { class: 'm3-seg', role: 'group', 'aria-label': MOTS.etage1 }, etages.map((l) => el('button', { type: 'button', 'data-cle': `niv:${l}`, 'aria-pressed': String(E.niveau === l), onclick: () => { E.niveau = l; E.sel = null; E.question = null; zone.setAttribute('aria-label', MOTS.planVue(nomEtage(l))); apres(); cadrer(); } }, nomEtage(l, true)))),
        el('div', { class: 'm3-actions' }, el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'ajouter-etage', disabled: nv >= LIM.niveaux ? true : null, onclick: ajouterEtage }, icone(ICONES.plus), MOTS.etage1),
          nv > 1 ? el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'retirer-etage', onclick: demanderRetirerEtage }, icone(ICONES.moins), MOTS.retirerEtage) : null)];
      // Les outils et ce qu'on pose.
      const outil = (cle, mot, ic, actif, f) => el('button', { type: 'button', 'data-cle': `outil:${cle}`, 'aria-pressed': String(actif), onclick: f }, icone(ICONES[ic]), el('span', {}, mot));
      const outils = el('div', { class: 'm3-outils', role: 'group', 'aria-label': MOTS.outils },
        outil('choisir', MOTS.outilChoisir, 'deplacer', E.outil === 'choisir' && !E.poser, () => { E.outil = 'choisir'; E.poser = null; apres(); }),
        outil('piece', MOTS.outilPiece, 'carre', E.outil === 'piece', () => { E.outil = E.outil === 'piece' ? 'choisir' : 'piece'; E.poser = null; E.sel = null; apres(); }));
      const pal = (sortes) => el('div', { class: 'm3-pals' }, sortes.map((s) => el('button', { type: 'button', class: 'm3-pal', 'data-cle': `pal:${s}`, 'aria-pressed': String(E.poser === s), title: MOTS.sortes[s], onclick: () => { E.poser = E.poser === s ? null : s; E.outil = 'choisir'; apres(); } }, icone(GLYPHES[s] ?? ICONES.meuble), el('span', {}, MOTS.sortes[s]))));
      const aide = el('p', { class: 'm3-mut' }, E.poser ? MOTS.aidePoser(MOTS.sortes[E.poser]) : E.outil === 'piece' ? MOTS.aidePiece : MOTS.aideSelection);
      // Choisir au clavier : les pièces et objets de cet étage.
      const ici = [...plan.pieces.filter((p) => p.niveau === E.niveau).map((p) => [`piece:${p.id}`, `${MOTS.piece} · ${nomPiece(p)}`]), ...plan.objets.filter((o) => o.niveau === E.niveau).map((o) => [`objet:${o.id}`, nomObjet(o)])];
      let choix = null;
      if (ici.length) {
        const cur = E.sel ? `${E.sel.sorte}:${E.sel.id}` : '';
        const s = el('select', { 'data-cle': 'choisir-ici' }, [['', MOTS.rien], ...ici].map(([v, t]) => el('option', { value: v, dir: 'auto', selected: v === cur ? true : null }, t)));
        s.addEventListener('change', () => { const v = s.value, i = v.indexOf(':'); E.sel = v ? { sorte: v.slice(0, i), id: v.slice(i + 1) } : null; E.question = null; apres(); });
        choix = champ(MOTS.choisirIci, s);
      }
      // Tes appareils pas encore posés (d'abord, comme la fiche du lot le demande).
      const lies = new Set(plan.objets.map((o) => o.appareil).filter(Boolean));
      let pasPoses;
      if (E.appareils === null) pasPoses = el('p', { class: 'm3-mut', role: 'status' }, MOTS.appareilsCharge);
      else if (!Array.isArray(E.appareils)) pasPoses = el('p', { class: 'm3-mut' }, MOTS.appareilsIllisibles);
      else {
        const libres = E.appareils.filter((a) => !lies.has(a.id)), montre = libres.slice(0, 24);
        pasPoses = !E.appareils.length ? el('p', { class: 'm3-mut' }, MOTS.aucunAppareilOdin) : !libres.length ? el('p', { class: 'm3-mut' }, MOTS.tousPoses)
          : el('div', {}, el('div', { class: 'm3-pals' }, montre.map((a) => el('button', { type: 'button', class: 'm3-pal', 'data-cle': `libre:${a.id}`, title: a.nom, onclick: () => { const [x, y] = centreVue(); poserObjet(a.sortes[0], x, y, a.id); } }, icone(GLYPHES[a.sortes[0]]), el('span', { dir: 'auto' }, a.nom)))),
            libres.length > montre.length ? el('p', { class: 'm3-mut' }, MOTS.etAutres(libres.length - montre.length)) : null);
      }
      // Ce qui est choisi, ou le style de la maison.
      let carte;
      if (sel && E.sel.sorte === 'piece') {
        const p = sel;
        carte = el('div', { class: 'm3-carte' }, el('b', { dir: 'auto' }, `${MOTS.piece} · ${nomEtage(p.niveau)}`), ...nomChamp(p, MOTS.piece),
          liste('sol', MOTS.sol, Object.entries(MOTS.sols), p.sol, (v) => { p.sol = v; }),
          el('label', { class: 'm3-case' }, el('input', { type: 'checkbox', 'data-cle': 'ouverte', checked: p.ouverte ? true : null, onchange: (e) => changer(() => { p.ouverte = e.target.checked; }) }), MOTS.sansMurs),
          p.ouverte ? null : [el('h3', {}, MOTS.murs), ...['s', 'n', 'o', 'e'].map((c) => liste(`mur:${c}`, murExterieur(p, c) ? MOTS.cotes[c] : MOTS.murInterieur(MOTS.cotes[c]), Object.entries(MOTS.typesMur), p.murs?.[c] ?? 'auto', (v) => { if (v === 'auto') delete p.murs[c]; else p.murs[c] = v; }))],
          el('div', { class: 'm3-deux' }, nombre('x', MOTS.posX, p.x, 0, LIM.etendue, (v) => { deplacer(emporte(E.sel), v - p.x, 0); }), nombre('y', MOTS.posY, p.y, 0, LIM.etendue, (v) => { deplacer(emporte(E.sel), 0, v - p.y); }),
            nombre('largeur', MOTS.largeur, p.largeur, LIM.pieceMin, LIM.etendue, (v) => agrandir(p, v, p.profondeur)), nombre('profondeur', MOTS.profondeur, p.profondeur, LIM.pieceMin, LIM.etendue, (v) => agrandir(p, p.largeur, v))),
          el('p', { class: 'm3-mut' }, MOTS.tireCoin),
          el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'supprimer', onclick: retirer }, icone(ICONES.poubelle), MOTS.supprimer));
      } else if (sel) {
        const o = sel, r = pieceDeObjet(o), app = estAppareil(o);
        let lien = null;
        if (app && Array.isArray(E.appareils)) {
          const ok = E.appareils.filter((a) => a.sortes.includes(o.sorte)), libres = ok.filter((a) => !lies.has(a.id) || a.id === o.appareil), poses = ok.filter((a) => lies.has(a.id) && a.id !== o.appareil);
          const opts = [['', MOTS.aucun]];
          if (o.appareil && !ok.some((a) => a.id === o.appareil)) opts.push([o.appareil, MOTS.retireOption]);
          if (libres.length) opts.push([libres.map((a) => [a.id, a.nom]), '', MOTS.groupePasPoses]);
          if (poses.length) opts.push([poses.map((a) => [a.id, a.nom, true]), '', MOTS.groupePoses]); // grisés : le serveur refuse un appareil relié deux fois
          lien = liste('appareil', MOTS.appareilOdin, opts, o.appareil ?? '', (v) => { if (v) o.appareil = v; else delete o.appareil; });
        } else if (app) lien = el('p', { class: 'm3-mut' }, E.appareils === null ? MOTS.appareilsCharge : MOTS.appareilsIllisibles);
        carte = el('div', { class: 'm3-carte' }, el('b', {}, MOTS.sortes[o.sorte] ?? ''), ...nomChamp(o, MOTS.sortes[o.sorte] ?? ''),
          el('small', { class: 'm3-mut', dir: 'auto' }, MOTS.dans(r ? nomPiece(r) : MOTS.aucunePiece)), lien,
          o.sorte === 'ruban' ? nombre('longueur', MOTS.longueur, o.longueur ?? 3, LIM.longueurMin, LIM.longueurMax, (v) => { o.longueur = borne(v, LIM.longueurMin, LIM.longueurMax); }) : null,
          el('div', { class: 'm3-deux' }, nombre('x', MOTS.posX, o.x, 0, LIM.etendue, (v) => { o.x = borne(v, 0, LIM.etendue); }), nombre('y', MOTS.posY, o.y, 0, LIM.etendue, (v) => { o.y = borne(v, 0, LIM.etendue); })),
          el('div', { class: 'm3-actions' }, AVEC_TOUR.has(o.sorte) ? el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'tourner', onclick: () => changer(() => { o.tourne = !o.tourne; }) }, icone(ICONES.tourner), MOTS.tourner) : null,
            el('button', { type: 'button', class: 'm3-bt', 'data-cle': 'supprimer', onclick: retirer }, icone(ICONES.poubelle), MOTS.supprimer)));
      } else {
        const st = plan.style, nuances = (cle, couleurs, val, f) => el('div', { class: 'm3-nuances', role: 'group' }, Object.entries(couleurs).map(([c, n]) => el('button', { type: 'button', 'data-cle': `${cle}:${c}`, 'aria-label': n, title: n, 'aria-pressed': String(val === c), style: `background:${c}`, onclick: () => changer(() => f(c)) })));
        carte = el('div', { class: 'm3-carte' }, el('b', {}, MOTS.style), el('span', { class: 'm3-mut' }, MOTS.mursCouleur), nuances('mur', MOTS.couleursMur, st.mur, (c) => { st.mur = c; }),
          el('span', { class: 'm3-mut' }, MOTS.huisseries), nuances('huis', MOTS.couleursHuis, st.huisserie, (c) => { st.huisserie = c; }),
          liste('toit', MOTS.toitChoix, Object.entries(MOTS.toits), st.toit, (v) => { st.toit = v; }));
      }
      panneau.replaceChildren(...[tete, actions, statutEl, question, ...etage, el('h3', {}, MOTS.outils), outils, aide, el('small', { class: 'm3-mut m3-clavier' }, MOTS.aideClavierPlan), choix,
        el('h3', {}, MOTS.pasPoses), pasPoses, el('h3', {}, MOTS.domotique), pal(SORTES_APPAREIL), el('h3', {}, MOTS.meubles), pal(SORTES_MEUBLE), carte].flat().filter(Boolean));
      // Ce qui vient d'être choisi : sa carte (en bas du panneau, comme la maquette) est amenée sous les yeux.
      majStatut(); placerPoignee();
      const vu = sel ? `${E.sel.sorte}:${E.sel.id}` : '';
      if (vu && vu !== E.carteVue) setTimeout(() => { if (carte.isConnected) carte.scrollIntoView?.({ block: 'nearest' }); }, 0);
      E.carteVue = vu;
    }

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
      if (enCours || detruit || E.actif) return; enCours = true; // pendant l'aménagement, rien ne change le plan sous ses doigts
      let r = null, statut = 0;
      try { const rep = await fetch('/api/widgets/donnees?plan=maison', { headers: { accept: 'application/json' }, cache: 'no-store' }); statut = rep.status; r = await rep.json().catch(() => null); } catch { r = null; }
      enCours = false; if (detruit) return;
      // Un relevé parti avant « Aménager » et revenu pendant : il ne touche ni au plan dessiné, ni à la vue (relecture du lot 56).
      if (E.actif) return;
      if (!r || typeof r !== 'object') { if (premier || !donnees) { donnees = null; sansScene(); etatVide(null); remplir(el('div', {}, el('p', { role: 'alert' }, MOTS.panne), el('button', { type: 'button', class: 'm3-bt', onclick: () => charger(true) }, MOTS.reessayer))); } return; }
      if (statut === 401 || statut === 403 || r.etat === 'refuse') { donnees = null; sansScene(); etatVide(null); remplir(el('p', { role: 'alert' }, MOTS.refuse)); return; }
      if (r.etat === 'eteinte') { donnees = null; sansScene(); etatVide(null); remplir(el('p', { role: 'status' }, MOTS.eteinte)); return; }
      if (r.etat === 'illisible') { donnees = null; sansScene(); etatVide(null); remplir(illisible(r)); return; }
      if ((r.etat !== 'ok' && r.etat !== 'vide') || !r.plan || !Array.isArray(r.plan.pieces) || !Array.isArray(r.plan.objets)) { donnees = null; sansScene(); etatVide(null); remplir(el('p', { role: 'alert' }, MOTS.panne)); return; }
      const avant = donnees ? JSON.stringify([donnees.plan, donnees.appareils]) : '';
      donnees = r; if (!donnees.appareils || typeof donnees.appareils !== 'object') donnees.appareils = {};
      if (r.etat === 'vide') { sansScene(); etatVide([MOTS.vide, ...(r.qui === 'proprietaire' ? [MOTS.videSuite] : [])]); remplir(el('div', { class: 'm3-actions' }, el('p', { class: 'm3-mut' }, MOTS.vide), boutonAmenager(MOTS.dessinerMaison))); return; }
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
    // Ouverte par « Dessiner ma maison » (le petit widget, lot 57) : l'aménagement s'ouvre tout de suite, au propriétaire
    // seul (entrerPlan le redemande ; un membre ou un plan illisible restent sur la visite).
    void charger(true).then(() => { if (o.amenager === true && !detruit && donnees?.etat === 'vide') entrerPlan(); relire(); });
    return {
      racine,
      detruire() { detruit = true; cancelAnimationFrame(image); cancelAnimationFrame(anim); clearInterval(minuterie); document.removeEventListener('visibilitychange', visibilite); W.removeEventListener('beforeunload', avantDepart); taille?.disconnect(); gl?.liberer(); gl = null; },
      /** Échap pendant l'aménagement : la page s'en occupe (rien n'est perdu sans le demander). */
      echap,
      /** La fenêtre va se fermer : pendant l'aménagement, on demande d'abord (true : ne pas fermer). */
      retenir() { if (!E.actif) return false; quitter(); return true; },
      amenage: () => E.actif,
    };
  }

  /**
   * Ouvre la visite en plein écran, dans une fenêtre (Échap ou « Fermer » la referme ; le focus revient au bouton).
   * `opts.amenager` : sur un plan vide, l'aménagement s'ouvre tout de suite (« Dessiner ma maison » du petit widget).
   */
  function ouvrir(depuis, opts = {}) {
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
    // Pendant l'aménagement, Échap ne ferme pas la fenêtre : la page décide (et demande avant de perdre des changements).
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape' && vue?.amenage?.()) { e.preventDefault(); e.stopPropagation(); vue.echap(); } }, true);
    d.addEventListener('cancel', (e) => { if (vue?.retenir?.()) e.preventDefault(); });
    document.body.append(d); d.showModal();
    vue = monter(d, { fermer, amenager: opts && opts.amenager === true });
    setTimeout(() => d.querySelector('.m3-scene')?.focus(), 0);
    return d;
  }

  W.OdinMaison3D = { MOTS, ouvrir, monter, construire, opens, bornes, nomPiece, texteEtat, mesure: null, sols: Object.freeze({ ...SOLS }), menu: { montrer: montrerMenu } };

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

  // ---------------------------------------------------------------- l'entrée « Maison 3D » du menu (lot 57)
  // L'entrée est écrite dans ui.html (#navMaison3d, cachée au départ, juste après « Home Assistant », comme la maquette :
  // Aujourd'hui, Maison, Maison 3D, Applis…). Elle ouvre la visite. Elle ne se montre qu'à qui peut lire le plan : le
  // propriétaire, ou un membre qui a le droit sur Hestia — la liste des applis de qui regarde (déjà réduite à ses droits
  // par le serveur) contient Hestia. Le serveur décide de toute façon (la route du plan refuse les autres). Au téléphone,
  // elle est dans « Plus » (la barre du bas reste celle de sa réponse du 23/11). Rien n'est touché au chargement de ce
  // fichier, sauf écouter la page ; l'écran de la maison (/maison) ne charge pas ce fichier.
  /** Montrer l'entrée ? Seulement si la liste des applis de qui regarde contient Hestia. Pur. */
  function montrerMenu(applis) { return Array.isArray(applis) && applis.some((m) => (typeof m === 'string' ? m : m && m.id) === 'gladsheim'); }
  if (typeof document !== 'undefined' && typeof W.addEventListener === 'function') {
    let applis = null, demande = null, reessai = 0, branche = false;
    const entree = () => document.getElementById('navMaison3d');
    const peindre = () => { const e = entree(); if (e) e.hidden = !montrerMenu(applis); };
    const brancher = () => {
      const e = entree(); if (!e || branche) return;
      branche = true;
      e.addEventListener('click', () => {
        if (e.hidden) return;
        // Au téléphone, la feuille du menu a pu se refermer pendant la visite : le focus revient alors à « Plus ».
        const d = ouvrir(e);
        d.addEventListener('close', () => setTimeout(() => {
          const plus = document.getElementById('moreBtn'), feuille = document.getElementById('sideNav');
          if (plus && plus.getClientRects().length && !(feuille && feuille.classList.contains('open'))) plus.focus();
        }, 0));
      });
    };
    const lireApplis = () => {
      if (applis || demande || Date.now() < reessai) return;
      demande = fetch('/api/valhalla/catalog', { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (j && j.ok && Array.isArray(j.modules)) applis = j.modules; })
        .catch(() => { /* liste illisible : l'entrée reste cachée */ })
        .finally(() => { demande = null; if (!applis) reessai = Date.now() + 30_000; brancher(); peindre(); });
    };
    // L'état arrive après chaque /api/state (comme pages/menu-ecrans.js) ; la liste n'est lue qu'une fois.
    W.addEventListener('odin:etat', () => { brancher(); if (applis) peindre(); else lireApplis(); });
    W.addEventListener('load', () => { brancher(); lireApplis(); });
  }
})();
