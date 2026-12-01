// Cyclope (identifiant interne himinbjorg) dans l'interface : quatre onglets, dans cet ordre.
//   « Direct »      : la grille des caméras, chaque image rafraîchie toutes les 5 s tant que l'onglet est visible ; un appui
//                     agrandit une caméra (photo, clip de 30 s, réglages).
//   « Événements »  : la ligne du temps d'une journée — à gauche les événements (caméra, heure, zones, part de l'image,
//                     clip, vu ou pas), à droite les 24 heures en barres ; filtres caméra, zone, jour, non vus ; « Tout
//                     marquer vu » ; le tri par sorte (« Tout ce qui bouge ») ; la frise de l'enregistrement en continu
//                     d'une caméra (ce qui est enregistré, les trous) ; le lecteur (morceaux du continu, clips).
//   « Reconnaissance » : ce qui bouge, les visages enrôlés, les plaques — « pas encore » tant que le modèle de vision
//                     d'Odin n'existe pas (ce qui ne peut pas marcher sans lui est montré désactivé, avec la raison).
//   « Réglages »    : choisir une caméra ; dessiner ses zones et ses masques sur sa vraie image ; détection, heures,
//                     sensibilité ; enregistrement en continu ; garde et place ; ajouter une caméra (trois étapes) ; retirer.
// La lecture d'une vidéo passe par GET /api/cyclope/lecture?ref=… (référence signée, propriétaire en personne) : tant que
// cette route n'est pas branchée dans le serveur, la page le dit et les boutons « Lire » sont désactivés avec la raison.
// L'image vient de la route qui existe (GET /api/maison/camera?nom=…, ta session) : jamais gardée sur le disque.
// Tout ce qui lit les événements ou les zones, ou règle, passe par des actions « propriétaire seul » de Cyclope : le
// serveur refuse les autres. Un nom de caméra ou de zone est toujours écrit comme du TEXTE.
(() => {
  'use strict';
  window.OdinPages = window.OdinPages || {};
  const el = (t, a = {}, ...kids) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(9)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (t, a = {}) => { const n = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, String(v)); return n; };
  const post = async (action, input = {}) => {
    try {
      const r = await fetch('/api/valhalla/act', { method: 'POST', headers: { 'content-type': 'application/json', 'x-odin': '1' }, body: JSON.stringify({ module: 'himinbjorg', action, input }) });
      const j = await r.json().catch(() => ({}));
      return { ok: r.ok && j.ok !== false, text: j.text || j.error || (r.ok ? '' : `Refusé (${r.status}).`), data: j.data };
    } catch (e) { return { ok: false, text: String((e && e.message) || e) }; }
  };
  const M = {
    onglets: ['Direct', 'Événements', 'Reconnaissance', 'Réglages'],
    aucune: 'Aucune caméra pour l\'instant.', ajouterUne: 'Ajouter une caméra',
    imageNonLue: 'Image non lue', chargement: 'Chargement…', retour: 'Retour à la grille',
    photo: 'Photo', clip: 'Clip 30 s', regler: 'Régler', enCours: 'En cours…',
    toutes: 'Toutes', toutesZones: 'Toutes les zones', jour: 'Jour', camera: 'Caméra', zone: 'Zone', nonVus: 'Non vus seulement',
    toutVu: 'Tout marquer vu', vu: 'Vu', nonVu: 'Non vu', imageEntiere: 'image entière', aucunEvt: 'Aucun mouvement retenu ce jour-là.',
    parHeure: 'Par heure', changé: (p) => `${p} % a changé`, avecClip: 'clip gardé', sansClip: 'pas de clip',
    zones: 'Zones et masques', zonesAide: 'Appuie sur « Dessiner », puis sur l\'image pour poser les points ; « Fermer la zone » quand le dessin est fini. Au clavier : les flèches déplacent le viseur (Maj : plus vite), Entrée pose un point, Retour arrière retire le dernier, Échap arrête. Une zone : seul un mouvement dedans compte. Un masque : cette partie ne compte jamais.',
    dessiner: 'Dessiner', arreterDessin: 'Arrêter de dessiner', ajouterPoint: 'Ajouter un point', points: (n) => `${n} point(s) posé(s)`, image: (n) => `Image de ${n}`,
    nomZone: 'Nom', genreZone: 'Genre', zoneMot: 'Zone', masqueMot: 'Masque', fermer: 'Fermer la zone', effacer: 'Effacer le dessin',
    aucuneZone: 'Aucune zone : toute l\'image compte.', retirerZone: 'Retirer', allumer: 'Allumer', eteindre: 'Éteindre', eteinte: 'éteinte',
    detection: 'Détection', mouvement: 'Détecter les mouvements', heures: 'Heures surveillées (ex. 22-6, vide : toujours)', sensibilite: 'Sensibilité (1 forte à 5 faible)', garderClip: 'Garder un clip à chaque mouvement surveillé', enregistrerR: 'Enregistrer',
    garde: 'Enregistrements et garde', jours: 'Garder clips, photos d\'alerte et événements (jours)', secondes: 'Durée d\'un clip de mouvement (secondes)',
    miseEnRoute: 'Ajouter une caméra', etapes: ['Nomme-la et donne l\'adresse de son flux (rtsp:// ou http://). Le mot de passe va dans le coffre : CAMERA_<NOM>=utilisateur:motdepasse.', 'Vérifie son image dans « Direct ».', 'Dessine ses zones ici, si tu veux.'],
    nom: 'Nom', adresse: 'Flux (rtsp://… ou http://…)', ajouter: 'Ajouter',
    retirerCam: 'Retirer cette caméra', retirerQ: (n) => `Retirer la caméra « ${n} » ? Ses clips restent sur le disque jusqu'à la fin de leur garde.`,
    reconnaissance: 'Reconnaissance', plaquesVisages: 'Visages et plaques : voir l\'onglet « Reconnaissance ».',
    sorte: 'Sorte', toutBouge: 'Tout ce qui bouge', mouvementNR: 'Mouvement (non reconnu)', sortes: { personne: 'Personne', animal: 'Animal', vehicule: 'Véhicule' }, pasEncoreMot: 'pas encore',
    lire: 'Lire', lecteur: 'Lecture', fermerLecteur: 'Fermer la lecture', nonBranchee: 'Lire dans la page : pas encore branché. Une ligne doit être ajoutée au serveur d\'Odin, avec ton accord ; en attendant, les vidéos restent rangées.',
    continuT: 'Enregistrement en continu', continuDe: (n, j) => `${n} · ${j}`, continuEteint: 'Le continu de cette caméra est éteint (Réglages).', continuDetection: 'Le continu et la détection sont deux réglages séparés : le continu enregistre même détection éteinte. Retirer la caméra arrête tout.',
    continuTourne: 'enregistre en ce moment', continuArrete: 'n\'enregistre pas en ce moment', plages: (n, t) => `${n} plage(s) enregistrée(s), ${t} trou(s)`, rienEnregistre: 'Rien d\'enregistré ce jour-là.',
    trou: 'trou', enregistre: 'enregistré', lirePlage: (a, b) => `Lire ${a} → ${b}`, trous: 'Trous', enCoursMot: 'en cours',
    continuCase: 'Enregistrer en continu (gardé chiffré)', continuJours: 'Garder l\'enregistrement en continu (jours)', plafond: 'Place au plus pour le continu (Go)', utilise: (u, p) => `${u} Go utilisés sur ${p} Go`,
    plafondVu: (at, n) => `Plafond atteint le ${at} : ${n} morceau(x) parmi les plus anciens effacés pour faire de la place.`, plafondAide: 'Quand le plafond est atteint, les morceaux les plus anciens partent d\'abord.',
    bouge: 'Ce qui bouge', bougeAide: 'Cyclope dira ce qui a bougé : une personne, un animal ou un véhicule. Le tri est déjà dans « Événements ».',
    visages: 'Visages', visagesAide: 'Seulement les personnes que tu enrôles toi-même, avec leur accord. Tout reste sur cette machine, le gabarit de chaque visage est rangé chiffré. Une personne non enrôlée n\'est jamais nommée. Éteint tant que personne n\'est enrôlé.',
    nomPers: 'Nom de la personne', camPers: 'Caméra devant laquelle elle se tient, seule', accord: 'Cette personne est d\'accord pour être reconnue', enroler: 'Enrôler', aucunVisage: 'Personne n\'est enrôlé.',
    accordDu: (j) => `accord du ${j}`, retirerPers: (n) => `Retirer ${n} ? Son gabarit sera effacé : Cyclope ne la reconnaîtra plus.`, visagesAllumes: 'Reconnaissance des visages allumée.', visagesEteints: 'Reconnaissance des visages éteinte.',
    plaques: 'Plaques', plaquesAide: 'Les plaques que tu connais, nommées par toi (rangées chiffrées). Cyclope dira quand il en voit une.', plaque: 'Plaque', aQui: 'À qui', ajouterPlaque: 'Ajouter la plaque', aucunePlaque: 'Aucune plaque connue.',
    plaquesVues: 'Plaques vues', aucuneVue: 'Aucune plaque vue.', retirerPlaqueQ: (p) => `Retirer la plaque ${p} des plaques connues ?`, raison: 'Pourquoi c\'est désactivé : ',
    refuse: 'Réservé au propriétaire, depuis sa session.',
  };
  const CSS = `
.cy{display:flex;flex-direction:column;gap:14px}
.cy-tabs{display:flex;gap:6px;flex-wrap:wrap}.cy-tabs button{min-height:44px;padding:0 16px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-family:inherit;font-weight:600;font-size:14px;cursor:pointer}.cy-tabs button[aria-selected=true]{background:var(--ink);color:var(--bg)}
.cy-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}@media (max-width:520px){.cy-grid{grid-template-columns:1fr}}
.cy-tile{background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden;display:flex;flex-direction:column;min-width:0}
.cy-img{position:relative;aspect-ratio:16/9;background:color-mix(in srgb,var(--ink) 8%,var(--panel));display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:13px;border:0;padding:0;width:100%;cursor:pointer}
.cy-img img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.cy-cap{display:flex;align-items:center;gap:8px;padding:8px 10px;flex-wrap:wrap}.cy-cap b{font-size:14px;margin-right:auto;overflow-wrap:anywhere}
.cy-b{min-height:44px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-family:inherit;font-weight:600;font-size:13px;cursor:pointer}.cy-b.p{background:var(--ink);color:var(--bg)}.cy-b:disabled{opacity:.55;cursor:default}
.cy-out{font-size:13px;color:var(--muted);min-height:1em}
.cy-c{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:14px 16px;min-width:0}.cy-c h3{margin:0 0 10px;font-size:15px}
.cy-ev-row{display:grid;grid-template-columns:minmax(0,1fr) 220px;gap:14px;align-items:start}@media (max-width:900px){.cy-ev-row{grid-template-columns:minmax(0,1fr)}}
.cy-filtres{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.cy-filtres select,.cy-f select,.cy-f input[type=text],.cy-f input[type=number],.cy-filtres input[type=date]{min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);padding:0 10px;font-family:inherit;font-size:14px;max-width:100%}
.cy-filtres label,.cy-f label.ck{display:inline-flex;align-items:center;gap:6px;min-height:44px;font-size:13.5px}
.cy-ev{display:flex;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--line);font-size:13.5px;flex-wrap:wrap}.cy-ev:first-child{border-top:0}
.cy-ev time{font-variant-numeric:tabular-nums;font-weight:700;min-width:3.2em}.cy-ev .m{color:var(--muted);flex:1 1 200px;overflow-wrap:anywhere}
.cy-chip{display:inline-flex;align-items:center;min-height:26px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;background:color-mix(in srgb,var(--ink) 10%,var(--panel))}.cy-chip.vu{background:color-mix(in srgb,#34c77b 25%,var(--panel))}.cy-chip.nv{background:color-mix(in srgb,#f0a020 28%,var(--panel))}
.cy-h{display:grid;grid-template-columns:3em 1fr 2em;gap:6px;align-items:center;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums;min-height:18px}.cy-h i{display:block;height:8px;border-radius:4px;background:#5b8def}
.cy-sel{display:flex;gap:6px;flex-wrap:wrap}.cy-sel button{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-family:inherit;font-weight:600;font-size:13px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis}.cy-sel button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.cy-draw{position:relative;aspect-ratio:16/9;background:color-mix(in srgb,var(--ink) 8%,var(--panel));border-radius:12px;overflow:hidden;touch-action:auto;max-width:760px}
.cy-draw.arme{touch-action:none;box-shadow:0 0 0 3px #5b8def}
.cy-draw img,.cy-draw svg{position:absolute;inset:0;width:100%;height:100%}.cy-draw img{object-fit:fill}.cy-draw svg{pointer-events:none}.cy-draw.arme svg{pointer-events:auto;cursor:crosshair}
.cy-draw svg:focus{outline:none}.cy-draw svg:focus-visible{outline:3px solid #5b8def;outline-offset:-3px}
.cy-f{display:grid;gap:8px;max-width:520px}.cy-f label{display:grid;gap:4px;font-size:13px;color:var(--muted)}
.cy-z{display:flex;gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--line);flex-wrap:wrap;font-size:13.5px}.cy-z:first-child{border-top:0}.cy-z b{margin-right:auto;overflow-wrap:anywhere}
.cy-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}@media (max-width:900px){.cy-two{grid-template-columns:minmax(0,1fr)}}
.cy-steps{margin:0 0 10px;padding-left:20px;font-size:13.5px;color:var(--muted)}
.cy-tabs{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin}.cy-tabs button{flex:0 0 auto}
.cy-frise{position:relative;height:28px;border-radius:8px;background:repeating-linear-gradient(135deg,color-mix(in srgb,#e5484d 22%,var(--panel)) 0 6px,color-mix(in srgb,#e5484d 10%,var(--panel)) 6px 12px);overflow:hidden;border:1px solid var(--line)}
.cy-frise i{position:absolute;top:0;bottom:0;background:#34c77b}.cy-frise b{position:absolute;top:0;bottom:0;right:0;background:var(--panel)}
.cy-graduation{display:flex;justify-content:space-between;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;margin-top:2px}
.cy-legende{display:flex;gap:12px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-top:6px}.cy-legende span::before{content:'';display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px;background:var(--c)}
.cy-video{width:100%;max-height:60vh;background:#000;border-radius:12px;display:block}
.cy-photo{max-width:100%;border-radius:10px;margin-top:6px;display:block}
.cy-off{font-size:12.5px;color:var(--muted);margin:4px 0 0}
.cy>p.cy-out{margin:0}
.cy-f select:disabled,.cy-f input:disabled{opacity:.6}
`;
  const S = { onglet: 0, cam: '', grand: '', filtre: { camera: '', zone: '', jour: '', nonVus: false, sorte: '' }, continuCam: '', recharger: () => {}, branchee: null };
  /** Les onglets, par nom (l'ordre est celui de M.onglets). */
  const O = { direct: 0, evts: 1, reco: 2, regl: 3 };
  /** La route de lecture répond-elle ? (elle se signale par son en-tête ; demandé une fois par visite de la page) */
  const lectureBranchee = async () => {
    if (S.branchee !== null) return S.branchee;
    // La sonde ne lit rien : la route répond « 204 » au propriétaire (aucune erreur dans la console).
    try { const r = await fetch('/api/cyclope/lecture?sonde=1', { headers: { 'x-odin': '1' } }); S.branchee = r.headers.get('x-cyclope-lecture') === '1'; } catch { S.branchee = false; }
    return S.branchee;
  };
  const lectureUrl = (ref) => `/api/cyclope/lecture?ref=${encodeURIComponent(ref)}`;
  /** Un bouton « Lire » : désactivé avec la raison tant que la lecture n'est pas branchée. */
  const boutonLire = (ref, f) => (S.branchee && ref ? el('button', { type: 'button', class: 'cy-b', onclick: f }, M.lire) : el('button', { type: 'button', class: 'cy-b', disabled: true, title: M.nonBranchee, 'aria-describedby': 'cy-nonbranchee' }, M.lire));
  const hm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const imgUrl = (nom) => `/api/maison/camera?nom=${encodeURIComponent(nom)}&t=${Date.now()}`;
  /** Un bouton qui attend la fin de son action (un double appui ne lance pas deux fois). */
  const bouton = (texte, f, cls = 'cy-b') => {
    const b = el('button', { type: 'button', class: cls }, texte);
    b.addEventListener('click', async () => { if (b.disabled) return; b.disabled = true; const t = b.textContent; b.textContent = M.enCours; try { await f(); } finally { b.disabled = false; b.textContent = t; } });
    return b;
  };
  let minuteur = 0;
  const arreter = () => { if (minuteur) clearInterval(minuteur); minuteur = 0; };
  // Les prises d'image de la page : deux à la fois au plus, les autres attendent leur tour (le serveur a aussi son plafond).
  const IMAGES_MAX = 2, fileImages = [];
  let imagesEnCours = 0;
  const tourImages = () => { while (imagesEnCours < IMAGES_MAX && fileImages.length) { const f = fileImages.shift(); imagesEnCours++; f(() => { imagesEnCours--; tourImages(); }); } };
  /**
   * Une image de caméra : redemandée seulement quand la précédente est arrivée, quand la tuile est visible à l'écran et
   * l'onglet du navigateur visible ; une tuile sortie de la page ne demande plus rien.
   */
  function image(nom, box) {
    const etat = el('span', {}, M.chargement); box.replaceChildren(etat);
    let enCours = false, visible = true, io = null, posee = false;
    const charger = () => {
      if (enCours || document.hidden || !visible) return;
      if (posee && !box.isConnected) { if (io) io.disconnect(); return; }
      enCours = true;
      fileImages.push((fini) => {
        if (posee && !box.isConnected) { enCours = false; fini(); return; }
        const im = new Image(); im.alt = nom;
        im.onload = () => { enCours = false; fini(); box.replaceChildren(im); };
        im.onerror = () => { enCours = false; fini(); if (!box.querySelector('img')) etat.textContent = M.imageNonLue; };
        im.src = imgUrl(nom);
      });
      tourImages();
    };
    if (typeof IntersectionObserver === 'function') {
      visible = false;
      io = new IntersectionObserver((es) => { const v = es.some((e) => e.isIntersecting); if (v) posee = true; visible = v; if (v && !box.querySelector('img')) charger(); });
      io.observe(box);
    } else charger();
    return () => { if (box.isConnected) posee = true; charger(); };
  }

  // ------------------------------------------------------------------ Direct
  function direct(corps, cams, aller) {
    arreter();
    if (!cams.length) { corps.append(el('div', { class: 'cy-c' }, el('p', {}, M.aucune), el('button', { type: 'button', class: 'cy-b p', onclick: () => aller(O.regl) }, M.ajouterUne))); return; }
    const liste = S.grand && cams.some((c) => c.nom === S.grand) ? cams.filter((c) => c.nom === S.grand) : cams;
    const grille = el('div', { class: 'cy-grid', style: S.grand ? 'grid-template-columns:1fr' : '' }), rafraichir = [];
    for (const c of liste) {
      const out = el('span', { class: 'cy-out', 'aria-live': 'polite' });
      const zone = el('button', { type: 'button', class: 'cy-img', 'aria-label': S.grand ? `${c.nom} : ${M.retour}` : c.nom, onclick: () => { S.grand = S.grand ? '' : c.nom; aller(0); } });
      rafraichir.push(image(c.nom, zone));
      grille.append(el('div', { class: 'cy-tile' }, zone, el('div', { class: 'cy-cap' }, el('b', {}, c.nom),
        bouton(M.photo, async () => { const r = await post('photo', { camera: c.nom }); out.replaceChildren(r.text || ''); if (r.ok && r.data && r.data.ref && (await lectureBranchee())) out.append(el('img', { class: 'cy-photo', alt: c.nom, src: lectureUrl(r.data.ref) })); }),
        bouton(M.clip, async () => { const r = await post('enregistrer', { camera: c.nom, secondes: 30 }); out.textContent = r.text; }),
        el('button', { type: 'button', class: 'cy-b', onclick: () => { S.cam = c.nom; aller(O.regl); } }, M.regler)), el('div', { style: 'padding:0 10px 8px' }, out)));
    }
    if (S.grand) corps.append(el('div', {}, el('button', { type: 'button', class: 'cy-b', onclick: () => { S.grand = ''; aller(0); } }, M.retour)));
    corps.append(grille);
    minuteur = setInterval(() => { if (!grille.isConnected) return arreter(); rafraichir.forEach((f) => f()); }, 5000);
  }

  // ------------------------------------------------------------------ Événements
  async function evenements(corps, cams, aller) {
    arreter();
    const F = S.filtre, [r] = await Promise.all([post('evenements', { camera: F.camera, zone: F.zone, jour: F.jour, non_vus: F.nonVus, sorte: F.sorte }), lectureBranchee()]);
    if (!r.ok || !r.data) { corps.append(el('div', { class: 'cy-c' }, el('p', {}, r.text || M.refuse))); return; }
    const d = r.data; F.jour = d.jour;
    const zonesCam = (d.cameras || []).filter((c) => !F.camera || c.nom === F.camera).flatMap((c) => c.zones);
    const choix = (val, opts, f, label) => { const s = el('select', { 'aria-label': label, onchange: () => f(s.value) }); for (const [v, t] of opts) s.append(el('option', { value: v, selected: v === val }, t)); return s; };
    const jours = [...new Set([d.jour, ...(d.jours || [])])].sort().reverse();
    const filtres = el('div', { class: 'cy-filtres' },
      choix(F.camera, [['', `${M.camera} : ${M.toutes}`], ...(d.cameras || []).map((c) => [c.nom, c.nom])], (v) => { F.camera = v; F.zone = ''; aller(1); }, M.camera),
      choix(F.zone, [['', M.toutesZones], ...[...new Set(zonesCam)].map((z) => [z, z])], (v) => { F.zone = v; aller(1); }, M.zone),
      choix(d.jour, jours.map((j) => [j, `${j}${d.nonVusParJour && d.nonVusParJour[j] ? ` · ${d.nonVusParJour[j]} non vu(s)` : ''}`]), (v) => { F.jour = v; aller(1); }, M.jour),
      sorteChoix(d.sortes, F.sorte, (v) => { F.sorte = v; aller(1); }),
      el('label', {}, el('input', { type: 'checkbox', checked: F.nonVus, onchange: (e) => { F.nonVus = e.target.checked; aller(1); } }), M.nonVus),
      bouton(M.toutVu, async () => { const x = await post('marquer_vu', { camera: F.camera, zone: F.zone, jour: d.jour }); if (x.ok) aller(1); }));
    const liste = el('div', {}), lecteur = el('div', {});
    if (!d.evenements.length) liste.append(el('p', { class: 'cy-out' }, M.aucunEvt));
    for (const e of d.evenements) {
      const puce = el('span', { class: `cy-chip ${e.vu ? 'vu' : 'nv'}` }, e.vu ? M.vu : M.nonVu);
      const ligne = el('div', { class: 'cy-ev' }, el('time', { datetime: e.at }, hm(e.at)), el('b', {}, e.cam),
        el('span', { class: 'm' }, `${e.zones.length ? e.zones.join(', ') : M.imageEntiere} · ${M.changé(e.part)} · ${e.clip ? M.avecClip : M.sansClip}`),
        el('span', { class: 'cy-chip' }, e.sorte ? M.sortes[e.sorte] : M.mouvementNR), ...(e.clip ? [boutonLire(e.ref, () => lire(lecteur, [{ ref: e.ref, debut: Date.parse(e.at) }], 0, `${e.cam} · ${hm(e.at)}`))] : []), puce);
      ligne.append(bouton(e.vu ? M.nonVu : M.vu, async () => { const x = await post('marquer_vu', { ids: e.id, vu: !e.vu }); if (x.ok) { e.vu = !e.vu; puce.className = `cy-chip ${e.vu ? 'vu' : 'nv'}`; puce.textContent = e.vu ? M.vu : M.nonVu; ligne.lastChild.textContent = e.vu ? M.nonVu : M.vu; } }));
      liste.append(ligne);
    }
    const max = Math.max(1, ...d.parHeure);
    const heures = el('div', { class: 'cy-c', role: 'img', 'aria-label': `${M.parHeure} : ${d.parHeure.reduce((a, b) => a + b, 0)}` }, el('h3', {}, M.parHeure),
      ...d.parHeure.map((n, h) => el('div', { class: 'cy-h' }, `${String(h).padStart(2, '0')} h`, el('span', {}, n ? el('i', { style: `width:${Math.max(4, Math.round((n / max) * 100))}%` }) : ''), n || '')));
    const camContinu = F.camera || S.continuCam || (d.cameras && d.cameras[0] && d.cameras[0].nom) || '';
    corps.append(filtres, d.sortes && d.sortes.pasEncore ? el('p', { class: 'cy-out' }, d.sortes.pasEncore) : '',
      S.branchee ? '' : el('p', { class: 'cy-out', id: 'cy-nonbranchee' }, M.nonBranchee), lecteur,
      el('div', { class: 'cy-ev-row' }, el('div', { class: 'cy-c' }, liste), heures),
      camContinu ? await continuJour(camContinu, d.jour, d.cameras || [], lecteur) : '', el('p', { class: 'cy-out' }, d.objets));
  }
  /** Le tri par sorte : « Tout ce qui bouge », « Mouvement » ; personne, animal, véhicule désactivés tant que le modèle manque. */
  function sorteChoix(so, val, f) {
    const s = el('select', { 'aria-label': M.sorte, onchange: () => f(s.value) });
    s.append(el('option', { value: '', selected: !val }, `${M.sorte} : ${M.toutBouge}`), el('option', { value: 'mouvement', selected: val === 'mouvement' }, M.mouvementNR));
    for (const k of (so && so.choix) || ['personne', 'animal', 'vehicule']) s.append(el('option', { value: k, selected: val === k, disabled: !(so && so.modele) }, `${M.sortes[k] || k}${so && so.modele ? '' : ` (${M.pasEncoreMot})`}`));
    return s;
  }
  /** Le lecteur : une suite de vidéos (les morceaux d'une plage s'enchaînent tout seuls). */
  function lire(boite, suite, i, titre) {
    const v = el('video', { class: 'cy-video', controls: true, playsinline: true, preload: 'metadata', autoplay: true });
    const t = el('h3', {}, `${M.lecteur} · ${titre}`);
    const poser = (j) => { i = j; v.src = lectureUrl(suite[j].ref); t.textContent = `${M.lecteur} · ${titre} · ${hm(new Date(suite[j].debut).toISOString())}`; };
    v.addEventListener('ended', () => { if (i + 1 < suite.length) { poser(i + 1); void v.play().catch(() => {}); } });
    v.addEventListener('error', () => { t.textContent = `${M.lecteur} · ${titre} : ${M.imageNonLue}`; });
    const fermer = el('button', { type: 'button', class: 'cy-b', onclick: () => { v.pause(); v.removeAttribute('src'); v.load(); boite.replaceChildren(); } }, M.fermerLecteur);
    boite.replaceChildren(el('div', { class: 'cy-c' }, t, v, el('div', { style: 'margin-top:8px' }, fermer)));
    poser(i);
    boite.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  /** La frise d'une journée d'enregistrement en continu : en vert ce qui est enregistré, hachuré les trous. */
  async function continuJour(cam, jour, cameras, lecteur) {
    const r = await post('enregistrements', { camera: cam, jour });
    const choix = el('select', { 'aria-label': `${M.continuT} : ${M.camera}`, onchange: () => { S.continuCam = choix.value; void aller(O.evts); } });
    for (const c of cameras) choix.append(el('option', { value: c.nom, selected: c.nom === cam }, c.nom));
    const carte = el('div', { class: 'cy-c' }, el('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px' }, el('h3', { style: 'margin:0;margin-right:auto' }, M.continuT), S.filtre.camera ? '' : el('div', { class: 'cy-filtres' }, choix)));
    if (!r.ok || !r.data) { carte.append(el('p', { class: 'cy-out' }, r.text || M.refuse)); return carte; }
    const d = r.data, long = d.fin - d.debut, pc = (t) => `${Math.max(0, Math.min(100, ((t - d.debut) / long) * 100)).toFixed(3)}%`;
    carte.append(el('p', { class: 'cy-out', style: 'margin:0 0 8px' }, `${M.continuDe(d.camera, d.jour)} · ${d.morceaux.length ? M.plages(d.plages.length, d.trous.length) : M.rienEnregistre} · ${d.tourne ? M.continuTourne : M.continuArrete}`));
    if (!d.continu) carte.append(el('p', { class: 'cy-off' }, M.continuEteint));
    const fr = el('div', { class: 'cy-frise', role: 'img', 'aria-label': `${M.continuT} : ${M.plages(d.plages.length, d.trous.length)}` });
    for (const [a, z] of d.plages) fr.append(el('i', { style: `left:${pc(a)};width:calc(${pc(z)} - ${pc(a)})` }));
    if (d.maintenant < d.fin) fr.append(el('b', { style: `left:${pc(d.maintenant)}` }));
    carte.append(fr, el('div', { class: 'cy-graduation', 'aria-hidden': 'true' }, ...[0, 6, 12, 18, 24].map((h) => el('span', {}, `${String(h).padStart(2, '0')} h`))),
      el('div', { class: 'cy-legende' }, el('span', { style: '--c:#34c77b' }, M.enregistre), el('span', { style: '--c:repeating-linear-gradient(135deg,color-mix(in srgb,#e5484d 22%,var(--panel)) 0 3px,color-mix(in srgb,#e5484d 10%,var(--panel)) 3px 6px)' }, M.trou)));
    const finis = d.morceaux.filter((m) => !m.enCours && m.ref);
    if (d.plages.length) {
      const l = el('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:10px' });
      for (const [a, z] of d.plages.slice(-24)) {
        const suite = finis.filter((m) => m.fin > a && m.debut < z), h = (t) => hm(new Date(t).toISOString());
        l.append(suite.length ? (S.branchee ? el('button', { type: 'button', class: 'cy-b', onclick: () => lire(lecteur, suite, 0, d.camera) }, M.lirePlage(h(a), h(z))) : el('button', { type: 'button', class: 'cy-b', disabled: true, title: M.nonBranchee }, M.lirePlage(h(a), h(z)))) : el('span', { class: 'cy-chip' }, `${h(a)} → ${M.enCoursMot}`));
      }
      carte.append(l);
    }
    if (d.trous.length) carte.append(el('p', { class: 'cy-out', style: 'margin:8px 0 0' }, `${M.trous} : ${d.trous.slice(0, 12).map(([a, z]) => `${hm(new Date(a).toISOString())}–${hm(new Date(z).toISOString())}`).join(', ')}${d.trous.length > 12 ? '…' : ''}`));
    return carte;
  }

  // ------------------------------------------------------------------ Réglages
  async function reglages(corps, _cams, aller) {
    arreter();
    const r = await post('reglages_lire');
    if (!r.ok || !r.data) { corps.append(el('div', { class: 'cy-c' }, el('p', {}, r.text || M.refuse))); return; }
    const d = r.data, cams = d.cameras;
    if (!cams.some((c) => c.nom === S.cam)) S.cam = cams[0] ? cams[0].nom : '';
    const cam = cams.find((c) => c.nom === S.cam);
    if (cams.length) corps.append(el('div', { class: 'cy-sel', role: 'group', 'aria-label': M.camera }, ...cams.map((c) => el('button', { type: 'button', 'aria-pressed': String(c.nom === S.cam), onclick: () => { S.cam = c.nom; aller(O.regl); } }, c.nom))));
    if (cam) corps.append(el('div', { class: 'cy-two' }, dessin(cam, aller), el('div', { style: 'display:grid;gap:14px;align-content:start' }, detection(cam), continu(cam), retirer(cam, aller))));
    const out = el('p', { class: 'cy-out', 'aria-live': 'polite' });
    const jours = el('input', { type: 'number', min: '1', max: '365', value: String(d.jours) }), sec = el('input', { type: 'number', min: '5', max: '300', value: String(d.secondes) });
    const cj = el('input', { type: 'number', min: '1', max: '365', value: String(d.continuJours) }), go = el('input', { type: 'number', min: '1', max: '10000', value: String(d.plafondGo) });
    const gio = (o) => (o / 1024 ** 3).toLocaleString([], { maximumFractionDigits: 1 });
    const garde = el('div', { class: 'cy-c' }, el('h3', {}, M.garde), el('div', { class: 'cy-f' }, el('label', {}, M.jours, jours), el('label', {}, M.secondes, sec),
      el('label', {}, M.continuJours, cj), el('label', {}, M.plafond, go), el('p', { class: 'cy-off' }, `${M.utilise(gio(d.continuOctets || 0), d.plafondGo)} · ${M.plafondAide}`),
      d.plafondVu ? el('p', { class: 'cy-off', role: 'status' }, M.plafondVu(new Date(d.plafondVu.at).toLocaleString(), d.plafondVu.partis)) : '',
      el('div', {}, bouton(M.enregistrerR, async () => { const x = await post('garde_regler', { jours: Number(jours.value), secondes: Number(sec.value), continu_jours: Number(cj.value), plafond_go: Number(go.value) }); out.textContent = x.text; }, 'cy-b p')), out));
    corps.append(el('div', { class: 'cy-two' }, ajout(aller), el('div', { style: 'display:grid;gap:14px;align-content:start' }, garde,
      el('div', { class: 'cy-c' }, el('h3', {}, M.reconnaissance), el('p', { class: 'cy-out' }, d.objets), el('p', { class: 'cy-out' }, M.plaquesVisages)))));
  }
  function detection(cam) {
    const out = el('p', { class: 'cy-out', 'aria-live': 'polite' });
    const mv = el('input', { type: 'checkbox', checked: cam.mouvement }), h = el('input', { type: 'text', value: cam.heures, inputmode: 'numeric', autocomplete: 'off' });
    const se = el('input', { type: 'number', min: '1', max: '5', value: String(cam.sensibilite) }), en = el('input', { type: 'checkbox', checked: cam.enregistrer });
    return el('div', { class: 'cy-c' }, el('h3', {}, M.detection), el('div', { class: 'cy-f' },
      el('label', { class: 'ck' }, mv, M.mouvement), el('label', {}, M.heures, h), el('label', {}, M.sensibilite, se), el('label', { class: 'ck' }, en, M.garderClip),
      el('div', {}, bouton(M.enregistrerR, async () => { const x = await post('camera_regler', { camera: cam.nom, mouvement: mv.checked, heures: h.value, sensibilite: Number(se.value), enregistrer: en.checked }); out.textContent = x.text; }, 'cy-b p')), out));
  }
  /** L'enregistrement en continu d'une caméra : allumé par lui seul, indépendant de la détection (sa réponse du 01/12 : « Oui, même détection éteinte »). */
  function continu(cam) {
    const out = el('p', { class: 'cy-out', 'aria-live': 'polite' }), on = el('input', { type: 'checkbox', checked: cam.continu });
    return el('div', { class: 'cy-c' }, el('h3', {}, M.continuT), el('div', { class: 'cy-f' },
      el('label', { class: 'ck' }, on, M.continuCase),
      el('p', { class: 'cy-off' }, `${cam.continu ? `${cam.continuTourne ? M.continuTourne : M.continuArrete} · ` : ''}${M.continuDetection}`),
      el('div', {}, bouton(M.enregistrerR, async () => { const x = await post('continu_regler', { camera: cam.nom, allume: on.checked }); out.textContent = x.text; }, 'cy-b p')), out));
  }
  function retirer(cam, aller) {
    return el('div', {}, bouton(M.retirerCam, async () => {
      if (!(await window.OdinDialog.confirm(M.retirerQ(cam.nom), { danger: true }))) return;
      const x = await post('retirer', { camera: cam.nom }); if (x.ok) { S.cam = ''; S.onglet = O.regl; S.recharger(); }
    }));
  }
  /** Le dessin des zones sur la vraie image de la caméra. Les points sont rangés de 0 à 1 (indépendants de la taille). */
  function dessin(cam, aller) {
    const out = el('p', { class: 'cy-out', 'aria-live': 'polite' });
    const box = el('div', { class: 'cy-draw' }), fond = el('div', { style: 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:13px' });
    box.append(fond); image(cam.nom, fond);
    const svg = sv('svg', { viewBox: '0 0 1000 1000', preserveAspectRatio: 'none', role: 'img', 'aria-label': M.zones }); box.append(svg);
    let pts = [], arme = false, viseur = [0.5, 0.5];
    const coul = (g) => (g === 'masque' ? '#e5484d' : '#34c77b');
    const genre = el('select', {}, el('option', { value: 'zone' }, M.zoneMot), el('option', { value: 'masque' }, M.masqueMot));
    const nom = el('input', { type: 'text', maxlength: '40', autocomplete: 'off' });
    const peindre = () => {
      svg.replaceChildren();
      for (const z of cam.zones) svg.append(sv('polygon', { points: z.points.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' '), fill: coul(z.genre), 'fill-opacity': z.actif ? 0.25 : 0.08, stroke: coul(z.genre), 'stroke-width': 4, 'stroke-dasharray': z.actif ? '' : '12 8', 'vector-effect': 'non-scaling-stroke' }));
      if (pts.length) svg.append(sv('polyline', { points: pts.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' '), fill: 'none', stroke: coul(genre.value), 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' }));
      for (const [x, y] of pts) svg.append(sv('circle', { cx: x * 1000, cy: y * 1000, r: 9, fill: coul(genre.value) }));
      if (arme) {
        const [x, y] = viseur, c = '#5b8def';
        svg.append(sv('line', { x1: x * 1000 - 30, y1: y * 1000, x2: x * 1000 + 30, y2: y * 1000, stroke: c, 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' }), sv('line', { x1: x * 1000, y1: y * 1000 - 30, x2: x * 1000, y2: y * 1000 + 30, stroke: c, 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' }));
      }
      compte.textContent = arme || pts.length ? M.points(pts.length) : '';
    };
    const compte = el('span', { class: 'cy-out', 'aria-live': 'polite' });
    const poser = (x, y) => { if (pts.length >= 32) return; pts.push([Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]); peindre(); };
    // Le dessin est armé par « Dessiner » : hors du dessin, l'image laisse le doigt faire défiler la page.
    const armer = (v) => {
      arme = v; box.classList.toggle('arme', v); basc.setAttribute('aria-pressed', String(v)); basc.textContent = v ? M.arreterDessin : M.dessiner;
      plus.hidden = !v;
      if (v) { svg.setAttribute('tabindex', '0'); svg.setAttribute('role', 'application'); svg.setAttribute('aria-label', M.zonesAide); svg.focus({ preventScroll: true }); }
      else { svg.removeAttribute('tabindex'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', M.image(cam.nom)); }
      peindre();
    };
    svg.addEventListener('keydown', (e) => {
      if (!arme) return;
      const pas = e.shiftKey ? 0.1 : 0.02, k = e.key;
      const d = { ArrowLeft: [-pas, 0], ArrowRight: [pas, 0], ArrowUp: [0, -pas], ArrowDown: [0, pas] }[k];
      if (d) { e.preventDefault(); viseur = [Math.min(1, Math.max(0, viseur[0] + d[0])), Math.min(1, Math.max(0, viseur[1] + d[1]))]; peindre(); }
      else if (k === 'Enter' || k === ' ') { e.preventDefault(); poser(viseur[0], viseur[1]); }
      else if (k === 'Backspace') { e.preventDefault(); pts.pop(); peindre(); }
      else if (k === 'Escape') { e.preventDefault(); armer(false); basc.focus(); }
    });
    const basc = el('button', { type: 'button', class: 'cy-b', 'aria-pressed': 'false', onclick: () => armer(!arme) }, M.dessiner);
    const plus = el('button', { type: 'button', class: 'cy-b', hidden: true, onclick: () => poser(viseur[0], viseur[1]) }, M.ajouterPoint);
    svg.addEventListener('pointerdown', (e) => {
      if (!arme || e.button !== 0) return; // hors du dessin, ou clic droit / du milieu : pas de point
      const b = svg.getBoundingClientRect(); if (!b.width || !b.height) return;
      const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
      viseur = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
      poser(x, y);
    });
    genre.addEventListener('change', peindre);
    peindre();
    const liste = el('div', {});
    if (!cam.zones.length) liste.append(el('p', { class: 'cy-out' }, M.aucuneZone));
    for (const z of cam.zones) liste.append(el('div', { class: 'cy-z' }, el('span', { class: 'cy-chip', style: `background:color-mix(in srgb,${coul(z.genre)} 30%,var(--panel))` }, z.genre === 'masque' ? M.masqueMot : M.zoneMot), el('b', {}, z.nom, z.actif ? '' : ` · ${M.eteinte}`),
      bouton(z.actif ? M.eteindre : M.allumer, async () => { const x = await post('zone_poser', { camera: cam.nom, nom: z.nom, genre: z.genre, points: JSON.stringify(z.points), actif: !z.actif }); out.textContent = x.text; if (x.ok) aller(O.regl); }),
      bouton(M.retirerZone, async () => { const x = await post('zone_retirer', { camera: cam.nom, nom: z.nom }); out.textContent = x.text; if (x.ok) aller(O.regl); })));
    armer(false);
    return el('div', { class: 'cy-c' }, el('h3', {}, M.zones), el('p', { class: 'cy-out', style: 'margin:0 0 8px' }, M.zonesAide), box,
      el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px' }, basc, plus, compte),
      el('div', { class: 'cy-f', style: 'margin-top:10px' }, el('label', {}, M.nomZone, nom), el('label', {}, M.genreZone, genre),
        el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
          bouton(M.fermer, async () => { const x = await post('zone_poser', { camera: cam.nom, nom: nom.value, genre: genre.value, points: JSON.stringify(pts) }); out.textContent = x.text; if (x.ok) { pts = []; armer(false); aller(O.regl); } }, 'cy-b p'),
          el('button', { type: 'button', class: 'cy-b', onclick: () => { pts = []; peindre(); } }, M.effacer)), out), liste);
  }
  // ------------------------------------------------------------------ Reconnaissance
  async function reconnaissance(corps) {
    arreter();
    const r = await post('reconnaissance_lire');
    if (!r.ok || !r.data) { corps.append(el('div', { class: 'cy-c' }, el('p', {}, r.text || M.refuse))); return; }
    const d = r.data, pe = d.pasEncore || {};
    const raison = (t) => (t ? el('p', { class: 'cy-off', id: `cy-r-${Math.random().toString(36).slice(2, 8)}` }, M.raison, t) : '');
    // Ce qui bouge
    const bouge = el('div', { class: 'cy-c' }, el('h3', {}, M.bouge), el('p', { class: 'cy-out' }, M.bougeAide), d.modele ? '' : el('p', { class: 'cy-out' }, pe.sortes || ''));
    // Visages
    const outV = el('p', { class: 'cy-out', 'aria-live': 'polite' });
    const nom = el('input', { type: 'text', maxlength: '60', autocomplete: 'off', disabled: !d.modele }), accord = el('input', { type: 'checkbox', disabled: !d.modele });
    const camSel = el('select', { disabled: !d.modele }); for (const c of d.cameras) camSel.append(el('option', { value: c }, c));
    const rv = raison(d.modele ? '' : pe.visages);
    const enroler = d.modele
      ? bouton(M.enroler, async () => { const x = await post('visage_enroler', { nom: nom.value, camera: camSel.value, accord: accord.checked }); outV.textContent = x.text; if (x.ok) aller(O.reco); }, 'cy-b p')
      : el('button', { type: 'button', class: 'cy-b p', disabled: true, 'aria-describedby': rv && rv.id }, M.enroler);
    const listeV = el('div', {});
    if (!d.visages.length) listeV.append(el('p', { class: 'cy-out' }, M.aucunVisage));
    for (const v of d.visages) listeV.append(el('div', { class: 'cy-z' }, el('b', {}, v.nom), el('span', { class: 'cy-out' }, M.accordDu(v.accord)),
      bouton(M.retirerZone, async () => { if (!(await window.OdinDialog.confirm(M.retirerPers(v.nom), { danger: true }))) return; const x = await post('visage_retirer', { id: v.id }); outV.textContent = x.text; if (x.ok) aller(O.reco); })));
    const visages = el('div', { class: 'cy-c' }, el('h3', {}, M.visages), el('p', { class: 'cy-out', style: 'margin:0 0 8px' }, M.visagesAide),
      el('p', { class: 'cy-chip', style: 'margin:0 0 8px' }, d.visagesAllumes ? M.visagesAllumes : M.visagesEteints), listeV,
      el('div', { class: 'cy-f', style: 'margin-top:10px' }, el('label', {}, M.nomPers, nom), el('label', {}, M.camPers, camSel), el('label', { class: 'ck' }, accord, M.accord), el('div', {}, enroler), rv, outV));
    // Plaques
    const outP = el('p', { class: 'cy-out', 'aria-live': 'polite' });
    const pl = el('input', { type: 'text', maxlength: '20', autocomplete: 'off', spellcheck: 'false' }), qui = el('input', { type: 'text', maxlength: '60', autocomplete: 'off' });
    const listeP = el('div', {});
    if (!d.plaques.length) listeP.append(el('p', { class: 'cy-out' }, M.aucunePlaque));
    for (const p of d.plaques) listeP.append(el('div', { class: 'cy-z' }, el('b', {}, p.plaque), el('span', { class: 'cy-out' }, p.nom),
      bouton(M.retirerZone, async () => { if (!(await window.OdinDialog.confirm(M.retirerPlaqueQ(p.plaque), { danger: true }))) return; const x = await post('plaque_retirer', { plaque: p.plaque }); outP.textContent = x.text; if (x.ok) aller(O.reco); })));
    const plaques = el('div', { class: 'cy-c' }, el('h3', {}, M.plaques), el('p', { class: 'cy-out', style: 'margin:0 0 8px' }, M.plaquesAide), listeP,
      el('div', { class: 'cy-f', style: 'margin-top:10px' }, el('label', {}, M.plaque, pl), el('label', {}, M.aQui, qui),
        el('div', {}, bouton(M.ajouterPlaque, async () => { const x = await post('plaque_poser', { plaque: pl.value, nom: qui.value }); outP.textContent = x.text; if (x.ok) aller(O.reco); }, 'cy-b p')), outP),
      el('h3', { style: 'margin-top:14px' }, M.plaquesVues), el('p', { class: 'cy-out' }, d.plaquesVues.length ? '' : M.aucuneVue), d.modele ? '' : el('p', { class: 'cy-out' }, pe.plaques || ''));
    corps.append(bouge, el('div', { class: 'cy-two' }, visages, plaques));
  }
  function ajout(aller) {
    const out = el('p', { class: 'cy-out', 'aria-live': 'polite' });
    const nom = el('input', { type: 'text', maxlength: '80', autocomplete: 'off' }), adr = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'rtsp://192.0.2.10/flux' });
    const mv = el('input', { type: 'checkbox', checked: true }), h = el('input', { type: 'text', autocomplete: 'off' });
    return el('div', { class: 'cy-c' }, el('h3', {}, M.miseEnRoute), el('ol', { class: 'cy-steps' }, ...M.etapes.map((t) => el('li', {}, t))),
      el('div', { class: 'cy-f' }, el('label', {}, M.nom, nom), el('label', {}, M.adresse, adr), el('label', { class: 'ck' }, mv, M.mouvement), el('label', {}, M.heures, h),
        el('div', {}, bouton(M.ajouter, async () => { const x = await post('ajouter', { nom: nom.value, adresse: adr.value, mouvement: mv.checked, heures: h.value }); out.textContent = x.text; if (x.ok) { S.cam = nom.value.trim(); S.grand = S.cam; S.onglet = O.direct; S.recharger(); } }, 'cy-b p')), out));
  }

  /** Aller à un onglet (posé à l'ouverture de la page). */
  let aller = async () => {};
  window.OdinPages.himinbjorg = async ({ host, view, reload }) => {
    S.recharger = typeof reload === 'function' ? reload : () => {};
    if (!document.getElementById('cy-css')) document.head.append(el('style', { id: 'cy-css' }, CSS));
    // Les caméras : celles du tableau de la vue (leurs noms seulement).
    const t = (view && view.sections || []).find((s) => s.kind === 'table' && s.title === 'Caméras');
    const cams = t ? t.rows.map((r) => ({ nom: r.cells[0] })) : [];
    const corps = el('div', { class: 'cy' });
    const onglets = el('div', { class: 'cy-tabs', role: 'tablist', 'aria-label': 'Cyclope' });
    const panneau = el('div', { role: 'tabpanel', id: 'cy-panneau', class: 'cy' });
    let tour = 0;
    aller = async (i) => {
      S.onglet = i; const moi = ++tour;
      onglets.replaceChildren(...M.onglets.map((n, j) => el('button', { type: 'button', role: 'tab', id: `cy-tab-${j}`, 'aria-selected': String(j === i), 'aria-controls': 'cy-panneau', tabindex: j === i ? '0' : '-1', onclick: () => aller(j),
        onkeydown: (e) => { const k = e.key, N = M.onglets.length, n2 = k === 'ArrowRight' ? (j + 1) % N : k === 'ArrowLeft' ? (j + N - 1) % N : -1; if (n2 >= 0) { e.preventDefault(); aller(n2).then(() => document.getElementById(`cy-tab-${n2}`)?.focus()); } } }, n)));
      panneau.setAttribute('aria-labelledby', `cy-tab-${i}`);
      const neuf = el('div', { class: 'cy' });
      if (i === O.direct) direct(neuf, cams, aller); else if (i === O.evts) await evenements(neuf, cams, aller); else if (i === O.reco) await reconnaissance(neuf); else await reglages(neuf, cams, aller);
      if (moi === tour) panneau.replaceChildren(neuf);
    };
    corps.append(onglets, panneau);
    host.replaceChildren(corps);
    await aller(S.onglet);
    return true;
  };
})();
