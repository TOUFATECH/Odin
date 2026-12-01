// Cyclope (identifiant interne himinbjorg) dans l'interface : quatre onglets, dans cet ordre.
//   « Direct »      : la grille des caméras, chaque image rafraîchie toutes les 5 s tant que l'onglet est visible ; un appui
//                     agrandit une caméra (photo, clip de 30 s, réglages). « Ranger » : déplacer les caméras, les mettre
//                     en ordre, changer leur taille (gardé chez Cyclope par une action « propriétaire seul »).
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
    } catch (e) { return { ok: false, horsLigne: true, text: String((e && e.message) || e) }; }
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
    ranger: 'Ranger', termine: 'Terminé', annuler: 'Annuler', remettre: 'Remettre comme avant',
    rangerAide: 'Glisse une caméra à une autre place (au doigt : appui long), tire son coin pour changer sa taille, ou choisis sa taille. Au clavier, sur la poignée ⠿ : les flèches déplacent, Maj + flèches changent la taille. Échap annule le geste en cours. « Terminé » pour garder.',
    rangerRefuse: 'Ranger les caméras : réservé au propriétaire, depuis sa session.',
    poignee: (n) => `Déplacer ${n} (flèches) · Maj + flèches : changer la taille`, tailleDe: (n) => `Taille de ${n}`,
    tailles: { petite: 'Petite', moyenne: 'Moyenne', grande: 'Grande', large: 'Toute la largeur' },
    tailleTel: (t, plein) => `${t} (écran étroit : ${plein ? 'toute la largeur' : 'une demi-largeur'})`,
    place: (n, p, t) => `${n} : place ${p} sur ${t}.`, taille: (n, t) => `${n} : taille ${t}.`,
    tailleRemise: (n, t) => `Geste annulé : ${n} garde sa taille, ${t}.`, revenu: (n) => `Geste annulé : la caméra ${n} est revenue à sa place.`,
    plusGrande: (n) => `${n} : c'est déjà la plus grande taille.`, plusPetite: (n) => `${n} : c'est déjà la plus petite taille.`,
    origineDite: 'Ordre et tailles d\'origine. « Terminé » pour garder.', annule: 'Rangement annulé : la grille gardée est revenue.', range: 'Rangement gardé.',
    rangeAutre: 'Rangement gardé. Il remplace celui rangé entre-temps depuis une autre fenêtre.',
    rangerSansReponse: 'Ranger les caméras : Odin ne répond pas pour l\'instant. Rouvre l\'onglet « Direct » pour réessayer.',
    sansReponse: 'Odin ne répond pas : rien n\'est gardé pour l\'instant. Ton rangement reste à l\'écran ; « Terminé » pour réessayer.',
  };
  const CSS = `
.cy{display:flex;flex-direction:column;gap:14px}
.cy-tabs{display:flex;gap:6px;flex-wrap:wrap}.cy-tabs button{min-height:44px;padding:0 16px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-family:inherit;font-weight:600;font-size:14px;cursor:pointer}.cy-tabs button[aria-selected=true]{background:var(--ink);color:var(--bg)}
.cy-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));grid-auto-flow:row dense;gap:12px;align-items:start}.cy-grid>.cy-tile{grid-column:span var(--c,4)}
@media (max-width:520px){.cy-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.cy-grid>.cy-tile{grid-column:span var(--pc,2)}}
.cy-tile{position:relative;background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden;display:flex;flex-direction:column;min-width:0}
.cy-act,.cy-rgc{display:contents}.cy-grid:not(.rg) .cy-rgc,.cy-grid.rg .cy-act,.cy-ghost .cy-act{display:none}
.cy-barre{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.cy-sp{flex:1 1 0}.cy-barre [hidden],.cy-rg-aide[hidden]{display:none}.cy-rg-aide{margin:0}.cy-dit:empty{display:none}.cy>p.cy-dit{margin:0}
.cy-grid.rg>.cy-tile{box-shadow:0 0 0 2px color-mix(in srgb,#5b8def 55%,transparent);cursor:grab;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.cy-grid.rg .cy-img{pointer-events:none;cursor:inherit}
.cy-grip{width:44px;padding:0;font-size:18px;touch-action:none;cursor:grab}
.cy-taille{min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);padding:0 8px;font-family:inherit;font-size:13px;max-width:100%}
.cy-rz{display:none;position:absolute;right:0;bottom:0;width:44px;height:44px;touch-action:none;cursor:nwse-resize}.cy-rz::after{content:'';position:absolute;right:8px;bottom:8px;width:14px;height:14px;border-right:3px solid #5b8def;border-bottom:3px solid #5b8def;border-radius:0 0 4px 0}
.cy-grid.rg .cy-rz,.cy-ghost .cy-rz{display:block}
.cy-szb{display:none;position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);padding:6px 12px;border-radius:999px;background:var(--ink);color:var(--bg);font-size:13px;pointer-events:none}.cy-tire .cy-szb{display:block}
.cy-tenue{opacity:.35;outline:2px dashed var(--muted);outline-offset:-2px}
.cy-ghost{position:fixed;left:0;top:0;margin:0;z-index:1000;pointer-events:none;box-shadow:0 14px 34px rgba(0,0,0,.32);opacity:.96}
body.cy-glisse{cursor:grabbing;user-select:none;-webkit-user-select:none}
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
  const S = { onglet: 0, cam: '', grand: '', filtre: { camera: '', zone: '', jour: '', nonVus: false, sorte: '' }, continuCam: '', recharger: () => {}, branchee: null,
    /** La grille « Direct » : le rangement gardé (lu une fois par visite), le mode « Ranger », ce qui est rangé et pas encore gardé. */
    rang: null, ranger: false, brouillon: null };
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
  // La grille se range (sa demande du 01/12 : « je peux repositionner, les déplacer, les mettre en ordre, changer la
  // taille ») avec les mêmes gestes que l'accueil : un mode « Ranger » (hors de ce mode, rien ne bouge et un appui
  // ouvre la caméra en grand) ; glisser une caméra (souris ; doigt après un appui long ; la poignée ⠿) ; tirer son
  // coin ; au clavier, sur la poignée, les flèches déplacent et Maj + flèches changent la taille ; Échap annule le
  // geste. « Terminé » garde le rangement chez Cyclope (action « propriétaire seul »), « Annuler » remet celui gardé.
  // Les calculs du geste viennent de l'accueil quand la page les a (OdinGestes, OdinGrille, OdinAnimations).
  /** Les tailles : colonnes sur 12 à l'ordinateur, sur 2 au téléphone (le réglage de l'ordinateur reste gardé). */
  const TAILLES = ['petite', 'moyenne', 'grande', 'large'], ORIGINE = 'moyenne';
  const COLS = { petite: 3, moyenne: 4, grande: 6, large: 12 }, COLS_TEL = { petite: 1, moyenne: 2, grande: 2, large: 2 }, TEL = 520;
  const auTel = () => innerWidth <= TEL;
  const reduit = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  /** Le geste en cours (un seul à la fois) et l'appui long qui attend ; ceux qui attendent la fin du geste. */
  let geste = null, appui = null;
  const apresGeste = [];
  const finGeste = () => (geste || appui ? new Promise((ok) => apresGeste.push(ok)) : Promise.resolve());
  const gesteFini = () => { geste = null; if (!appui) for (const f of apresGeste.splice(0)) f(); };
  // Les règles du geste de l'accueil (pages/accueil-gestes.js et accueil-grille.js), avec les mêmes valeurs si absentes.
  const MES = () => (window.OdinGestes && window.OdinGestes.MESURES) || { appuiLong: 480, bougeAppui: 8, seuil: 6, bord: 70, pasDefil: 14, echange: 120, seul: 0.9 };
  const quoiGeste = (pid, v) => {
    if (window.OdinGrille && window.OdinGrille.geste) return window.OdinGrille.geste(pid, v);
    if (v.type === 'keydown') return v.key === 'Escape' ? 'annuler' : 'ignorer';
    if (v.type === 'blur') return 'annuler';
    if (v.pointerId !== pid) return 'ignorer';
    if (v.type === 'pointermove') return v.pointerType === 'mouse' && v.buttons === 0 ? 'finir' : 'suivre';
    return v.type === 'pointerup' || v.type === 'pointercancel' || v.type === 'lostpointercapture' ? 'finir' : 'ignorer';
  };
  const appuiTenu = (dx, dy, ecoule) => (window.OdinGestes ? window.OdinGestes.appui({ dx, dy, ecoule }) : Math.hypot(dx, dy) > MES().bougeAppui ? 'annuler' : ecoule >= MES().appuiLong ? 'tenir' : 'attendre');
  const seule = (r, l) => (window.OdinGestes ? window.OdinGestes.seule(r, l) : r.width >= MES().seul * l);
  const tuilesDe = (g) => [...g.querySelectorAll(':scope > .cy-tile')];
  /** Les autres caméras glissent à leur nouvelle place (l'animation choisie sur l'accueil ; rien avec « moins d'animations »). */
  const animer = (g, f, sauf) => { const A = window.OdinAnimations; if (A && A.jouer) A.jouer(() => tuilesDe(g), f, { sauf }); else f(); };
  /** Ce qui défile autour de la grille (la colonne de l'appli), sinon la page. */
  function defileur(n) {
    for (let p = n && n.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p; }
    return document.scrollingElement || document.documentElement;
  }
  /** Les places relues contre les caméras de la vue (la même règle que le serveur : retirées oubliées, nouvelles à la fin). */
  function placesPour(places, cams) {
    const noms = cams.map((c) => c.nom), connus = new Set(noms), vus = new Set(), r = [];
    for (const p of places || []) if (p && connus.has(p.nom) && !vus.has(p.nom)) { vus.add(p.nom); r.push({ nom: p.nom, taille: TAILLES.includes(p.taille) ? p.taille : ORIGINE }); }
    for (const n of noms) if (!vus.has(n)) { vus.add(n); r.push({ nom: n, taille: ORIGINE }); }
    return r;
  }
  const origine = (cams) => cams.map((c) => ({ nom: c.nom, taille: ORIGINE }));
  const ordreDe = (g) => tuilesDe(g).map((n) => ({ nom: n.dataset.id, taille: n.dataset.taille }));
  /** Le rangement gardé, lu une fois par visite (refusé : l'ordre d'origine, et « Ranger » dit pourquoi). */
  async function lireRang() {
    if (S.rang) return S.rang;
    const r = await post('grille_lire');
    // Sans réponse (réseau coupé) : ni gardé pour la visite, ni dit « réservé au propriétaire » (ce serait faux).
    if (r.horsLigne) return { places: [], refuse: true, texte: M.rangerSansReponse };
    S.rang = r.ok && r.data && Array.isArray(r.data.places) ? { places: r.data.places, refuse: false } : { places: [], refuse: true, texte: M.rangerRefuse };
    return S.rang;
  }
  /** Le dernier dessin de « Direct » commencé : un dessin dépassé pendant sa lecture ne pose ni grille ni minuteur. */
  let tourDirect = 0;
  const libelleTaille = (t) => (auTel() ? M.tailleTel(M.tailles[t], COLS_TEL[t] === 2) : M.tailles[t]);

  async function direct(corps, cams, aller) {
    arreter(); const moi = ++tourDirect;
    if (!cams.length) { corps.append(el('div', { class: 'cy-c' }, el('p', {}, M.aucune), el('button', { type: 'button', class: 'cy-b p', onclick: () => aller(O.regl) }, M.ajouterUne))); return; }
    if (S.grand && !cams.some((c) => c.nom === S.grand)) S.grand = '';
    const rang = S.grand ? null : await lireRang();
    if (moi !== tourDirect) return;
    const places = S.grand ? [{ nom: S.grand, taille: 'large' }] : placesPour(S.ranger && S.brouillon ? S.brouillon : rang.places, cams);
    const grille = el('div', { class: 'cy-grid' }), rafraichir = [];
    const dit = el('p', { class: 'cy-out cy-dit', role: 'status', 'aria-live': 'polite' });
    const dire = (t) => { dit.textContent = t; };
    const noter = () => { S.brouillon = ordreDe(grille); };
    const parNom = new Map();
    for (const p of places) { const t = tuile(p, grille, dire, noter, rafraichir, aller); parNom.set(p.nom, t); grille.append(t); }
    /** Pose un rangement entier (« Annuler », « Remettre comme avant ») : les caméras glissent à leur place. */
    const poserTout = (ps) => animer(grille, () => { for (const p of placesPour(ps, cams)) { const n = parNom.get(p.nom); if (n) { tailleDe(n, p.taille); grille.append(n); } } });
    if (S.grand) {
      corps.append(el('div', {}, el('button', { type: 'button', class: 'cy-b', onclick: () => { S.grand = ''; aller(O.direct); } }, M.retour)), grille);
    } else {
      const ranger = rang.refuse
        ? el('button', { type: 'button', class: 'cy-b', disabled: true, title: rang.texte, 'aria-describedby': 'cy-rg-refus' }, M.ranger)
        : el('button', { type: 'button', class: 'cy-b', onclick: () => basculer(true) }, M.ranger);
      const remettre = el('button', { type: 'button', class: 'cy-b', onclick: () => { if (geste) return; poserTout(origine(cams)); noter(); dire(M.origineDite); } }, M.remettre);
      const annuler = el('button', { type: 'button', class: 'cy-b', onclick: () => { if (geste) return; poserTout(rang.places); S.brouillon = null; basculer(false); dire(M.annule); } }, M.annuler);
      const termine = bouton(M.termine, async () => {
        if (geste) return;
        const p = ordreDe(grille), aOrigine = JSON.stringify(p) === JSON.stringify(origine(cams));
        // Deux fenêtres ouvertes : le dernier « Terminé » gagne, et il le dit si l'autre avait rangé entre-temps.
        const lu = await post('grille_lire'), autre = lu.ok && lu.data && Array.isArray(lu.data.places) && JSON.stringify(placesPour(lu.data.places, cams)) !== JSON.stringify(placesPour(rang.places, cams));
        const r = aOrigine ? await post('grille_remettre') : await post('grille_ranger', { grille: JSON.stringify(p) });
        if (!r.ok || !r.data || !Array.isArray(r.data.places)) { dire(r.horsLigne || lu.horsLigne ? M.sansReponse : r.text || M.refuse); return; }
        S.rang = { places: r.data.places, refuse: false }; rang.places = r.data.places; S.brouillon = null;
        basculer(false); dire(autre ? M.rangeAutre : M.range);
      }, 'cy-b p');
      const aide = el('p', { class: 'cy-off cy-rg-aide' }, M.rangerAide);
      // Comme la barre de l'accueil : « Ranger » à droite ; en mode, les outils à gauche, « Annuler » et « Terminé » à droite.
      const outils = el('div', { class: 'cy-barre' }, remettre, el('span', { class: 'cy-sp', 'aria-hidden': 'true' }), ranger, annuler, termine);
      /** Le mode « Ranger » : rien n'est redessiné (aucune image redemandée), seuls les contrôles changent. */
      const basculer = (on) => {
        S.ranger = on; grille.classList.toggle('rg', on);
        ranger.hidden = on; remettre.hidden = !on; annuler.hidden = !on; termine.hidden = !on; aide.hidden = !on;
        for (const t of tuilesDe(grille)) { const z = t.querySelector('.cy-img'); if (on) { z.setAttribute('tabindex', '-1'); z.setAttribute('aria-hidden', 'true'); } else { z.removeAttribute('tabindex'); z.removeAttribute('aria-hidden'); } }
        if (on) { if (!S.brouillon) noter(); const g = grille.querySelector('.cy-grip'); if (g) g.focus({ preventScroll: true }); }
        else if (ranger.isConnected) ranger.focus({ preventScroll: true });
      };
      corps.append(outils, aide, rang.refuse ? el('p', { class: 'cy-off', id: 'cy-rg-refus' }, rang.texte) : '', dit, grille);
      grille.classList.toggle('rg', Boolean(S.ranger));
      ranger.hidden = Boolean(S.ranger); remettre.hidden = !S.ranger; annuler.hidden = !S.ranger; termine.hidden = !S.ranger; aide.hidden = !S.ranger;
      if (S.ranger) for (const t of tuilesDe(grille)) { const z = t.querySelector('.cy-img'); z.setAttribute('tabindex', '-1'); z.setAttribute('aria-hidden', 'true'); }
    }
    // Le minuteur ne s'arrête que lui-même (un ancien ne coupe jamais celui d'une grille plus récente).
    arreter();
    const id = setInterval(() => { if (!grille.isConnected) { clearInterval(id); if (minuteur === id) minuteur = 0; return; } rafraichir.forEach((f) => f()); }, 5000);
    minuteur = id;
  }
  /** Pose la taille d'une tuile (colonnes à l'ordinateur et au téléphone, son choix, son étiquette). */
  function tailleDe(n, t) {
    n.dataset.taille = t; n.style.setProperty('--c', String(COLS[t])); n.style.setProperty('--pc', String(COLS_TEL[t]));
    const s = n.querySelector('.cy-taille'); if (s && s.value !== t) s.value = t;
    const b = n.querySelector('.cy-szb'); if (b) b.textContent = M.tailles[t];
  }
  /** Une caméra de la grille : son image (un appui l'ouvre en grand), ses boutons ; en mode « Ranger » : poignée, taille, coin. */
  function tuile(p, grille, dire, noter, rafraichir, aller) {
    const c = { nom: p.nom }, out = el('span', { class: 'cy-out', 'aria-live': 'polite' });
    const zone = el('button', { type: 'button', class: 'cy-img', 'aria-label': S.grand ? `${c.nom} : ${M.retour}` : c.nom, onclick: () => { if (grille.classList.contains('rg') || geste) return; S.grand = S.grand ? '' : c.nom; aller(O.direct); } });
    rafraichir.push(image(c.nom, zone));
    const grip = el('button', { type: 'button', class: 'cy-b cy-grip', title: M.poignee(c.nom), 'aria-label': M.poignee(c.nom) }, '⠿');
    const choix = el('select', { class: 'cy-taille', 'aria-label': M.tailleDe(c.nom) }, ...TAILLES.map((t) => el('option', { value: t }, M.tailles[t])));
    const rz = el('span', { class: 'cy-rz', 'aria-hidden': 'true' }), szb = el('b', { class: 'cy-szb', 'aria-hidden': 'true' });
    const n = el('div', { class: 'cy-tile', 'data-id': c.nom }, zone,
      el('div', { class: 'cy-cap' }, el('span', { class: 'cy-rgc' }, grip), el('b', {}, c.nom),
        el('span', { class: 'cy-act' },
          bouton(M.photo, async () => { const r = await post('photo', { camera: c.nom }); out.replaceChildren(r.text || ''); if (r.ok && r.data && r.data.ref && (await lectureBranchee())) out.append(el('img', { class: 'cy-photo', alt: c.nom, src: lectureUrl(r.data.ref) })); }),
          bouton(M.clip, async () => { const r = await post('enregistrer', { camera: c.nom, secondes: 30 }); out.textContent = r.text; }),
          el('button', { type: 'button', class: 'cy-b', onclick: () => { S.cam = c.nom; aller(O.regl); } }, M.regler)),
        el('span', { class: 'cy-rgc' }, choix)),
      el('div', { style: 'padding:0 10px 8px' }, out), rz, szb);
    tailleDe(n, p.taille);
    if (S.grand) { n.style.gridColumn = '1 / -1'; return n; }
    const enMode = () => grille.classList.contains('rg');
    const changerTaille = (t, pourquoi) => { if (t === n.dataset.taille) return; animer(grille, () => tailleDe(n, t)); noter(); dire(pourquoi || M.taille(c.nom, libelleTaille(t))); };
    choix.addEventListener('change', () => { if (enMode() && !geste) changerTaille(choix.value); else choix.value = n.dataset.taille; });
    // Au clavier, sur la poignée : flèches = une place avant ou après ; Maj + flèches = une taille de plus ou de moins.
    grip.addEventListener('keydown', (e) => {
      if (!enMode() || geste || !e.key.startsWith('Arrow') || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const plus = e.key === 'ArrowRight' || e.key === 'ArrowDown';
      if (e.shiftKey) {
        const j = TAILLES.indexOf(n.dataset.taille) + (plus ? 1 : -1);
        if (j < 0 || j >= TAILLES.length) { dire(plus ? M.plusGrande(c.nom) : M.plusPetite(c.nom)); return; }
        changerTaille(TAILLES[j]); return;
      }
      const cartes = tuilesDe(grille), a = cartes.indexOf(n), b = a + (plus ? 1 : -1);
      if (b < 0 || b >= cartes.length) { dire(M.place(c.nom, a + 1, cartes.length)); return; }
      animer(grille, () => grille.insertBefore(n, plus ? cartes[b].nextSibling : cartes[b]));
      grip.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest' });
      noter(); dire(M.place(c.nom, b + 1, cartes.length));
    });
    n.addEventListener('pointerdown', (e) => attraper(e, n, grille, dire, noter));
    rz.addEventListener('pointerdown', (e) => tirerCoin(e, n, grille, dire, noter));
    return n;
  }
  /** Un appui sur une caméra en mode « Ranger » : la poignée et la souris attrapent ; le doigt attend un appui long. */
  function attraper(e, n, grille, dire, noter) {
    if (!grille.classList.contains('rg') || geste || appui || e.button > 0 || e.isPrimary === false) return;
    const t = e.target; if (!t || !t.closest || t.closest('.cy-rz')) return;
    const poignee = Boolean(t.closest('.cy-grip'));
    if (!poignee && t.closest('button,select,input,a,label,option')) return;
    if (poignee || e.pointerType === 'mouse') glisser(e, n, grille, dire, noter);
    else appuiLong(e, n, grille, dire, noter);
  }
  /** Au doigt : l'appui long (480 ms sans bouger). S'il bouge avant, il fait défiler la page : l'appui est oublié. */
  function appuiLong(e, n, grille, dire, noter) {
    const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY, t0 = performance.now(), cible = e.target, etat = { x: x0, y: y0, tenu: false };
    appui = etat;
    const bloque = (t) => { if (etat.tenu || geste) t.preventDefault(); }, menu = (t) => { if (appui || geste) t.preventDefault(); };
    cible.addEventListener('touchmove', bloque, { passive: false }); cible.addEventListener('contextmenu', menu);
    const liberer = () => { cible.removeEventListener('touchmove', bloque); cible.removeEventListener('contextmenu', menu); };
    const EV = ['pointermove', 'pointerup', 'pointercancel'];
    const fini = (tenu) => { clearTimeout(attente); for (const k of EV) removeEventListener(k, ev); removeEventListener('blur', ev); if (appui === etat) appui = null; if (!tenu) { liberer(); gesteFini(); } };
    function ev(v) {
      if (v.type === 'blur') { fini(false); return; }
      if (v.pointerId !== pid) return;
      if (v.type !== 'pointermove') { fini(false); return; }
      etat.x = v.clientX; etat.y = v.clientY;
      if (appuiTenu(etat.x - x0, etat.y - y0, performance.now() - t0) === 'annuler') fini(false);
    }
    const attente = setTimeout(() => {
      if (appuiTenu(etat.x - x0, etat.y - y0, performance.now() - t0) !== 'tenir' || !n.isConnected || !grille.classList.contains('rg')) { fini(false); return; }
      etat.tenu = true; fini(true);
      try { navigator.vibrate && navigator.vibrate(18); } catch { /* pas de vibreur */ }
      glisser({ pointerId: pid, pointerType: e.pointerType, button: 0, clientX: etat.x, clientY: etat.y }, n, grille, dire, noter, { tenu: true, liberer });
    }, MES().appuiLong);
    for (const k of EV) addEventListener(k, ev);
    addEventListener('blur', ev);
  }
  /**
   * Glisser une caméra : une copie suit le pointeur, un cadre en pointillé reste à sa place, elle prend la place de celle
   * qu'elle survole (selon la moitié), la page défile près du haut ou du bas. Échap, ou la fenêtre qui perd le focus,
   * remet l'ordre d'avant. Rien n'est gardé avant « Terminé ».
   */
  function glisser(e, n, grille, dire, noter, o = {}) {
    if (geste) { if (o.liberer) o.liberer(); return; }
    if (e.preventDefault) e.preventDefault();
    const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY, red = reduit(), ordre0 = tuilesDe(grille).map((t) => t.dataset.id), scr = defileur(grille);
    let ghost = null, gx = 0, gy = 0, x = x0, y = y0, dernier = 0, raf = 0;
    geste = { quoi: 'glisser', nom: n.dataset.id };
    const pose = () => { ghost.style.transform = `translate(${x - gx}px,${y - gy}px)${red ? '' : ' scale(1.02)'}`; };
    const commencer = () => {
      const r = n.getBoundingClientRect(); gx = Math.min(r.width, x0 - r.left); gy = Math.min(r.height, y0 - r.top);
      ghost = n.cloneNode(true); ghost.classList.add('cy-ghost'); ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
      for (const k of ghost.querySelectorAll('[id]')) k.removeAttribute('id');
      const sg = ghost.querySelector('.cy-taille'); if (sg) sg.value = n.dataset.taille; // une copie ne garde pas le choix en cours
      ghost.style.width = `${r.width}px`; ghost.style.height = `${r.height}px`;
      document.body.append(ghost); n.classList.add('cy-tenue'); document.body.classList.add('cy-glisse');
      try { const s = window.getSelection && window.getSelection(); if (s) s.removeAllRanges(); } catch { /* rien */ }
      pose();
    };
    const viser = (px, py) => {
      const t = performance.now(); if (t - dernier < MES().echange) return;
      const h = document.elementFromPoint(px, py), cible = h && h.closest ? h.closest('.cy-tile') : null;
      if (!cible || cible === n || cible.parentNode !== grille) return;
      const cartes = tuilesDe(grille), a = cartes.indexOf(n), r = cible.getBoundingClientRect();
      const apres = seule(r, grille.clientWidth) ? (py - r.top) / (r.height || 1) > 0.5 : (px - r.left) / (r.width || 1) > 0.5;
      let to = cartes.indexOf(cible) + (apres ? 1 : 0); if (a < to) to--;
      if (to === a) return;
      dernier = t;
      const reste = cartes.filter((k) => k !== n);
      animer(grille, () => grille.insertBefore(n, reste[to] || null), n.dataset.id);
    };
    const bords = () => { if (scr === document.scrollingElement || scr === document.documentElement) return [0, innerHeight]; const r = scr.getBoundingClientRect(); return [Math.max(0, r.top), Math.min(innerHeight, r.bottom)]; };
    const defiler = () => {
      raf = 0; if (!ghost) return;
      const [hh, bb] = bords(), m = MES(), v = y < hh + m.bord ? -m.pasDefil : y > bb - m.bord ? m.pasDefil : 0; if (!v) return;
      const avant = scr.scrollTop; scr.scrollTop += v; if (scr.scrollTop === avant) return;
      viser(x, y); raf = requestAnimationFrame(defiler);
    };
    const fin = (annule) => {
      removeEventListener('pointermove', ev); removeEventListener('pointerup', ev); removeEventListener('pointercancel', ev); removeEventListener('keydown', ev, true); removeEventListener('blur', ev);
      if (raf) cancelAnimationFrame(raf); raf = 0; if (o.liberer) o.liberer(); document.body.classList.remove('cy-glisse');
      if (!ghost) { gesteFini(); return; } // un simple clic : rien n'a bougé
      const nom = n.dataset.id, change = () => tuilesDe(grille).map((t) => t.dataset.id).join('\n') !== ordre0.join('\n');
      if (annule && change()) { animer(grille, () => { for (const id of ordre0) { const k = tuilesDe(grille).find((t) => t.dataset.id === id); if (k) grille.append(k); } }, nom); dire(M.revenu(nom)); }
      const r = n.getBoundingClientRect(), g = ghost, enlever = () => { g.remove(); n.classList.remove('cy-tenue'); };
      if (!red && g.animate) { const a = g.animate([{ transform: g.style.transform }, { transform: `translate(${r.left}px,${r.top}px)` }], { duration: 160, easing: 'ease-out' }); g.style.transform = `translate(${r.left}px,${r.top}px)`; a.onfinish = enlever; a.oncancel = enlever; }
      else enlever();
      if (!annule && change()) { const l = tuilesDe(grille); noter(); dire(M.place(nom, l.indexOf(n) + 1, l.length)); }
      gesteFini();
    };
    function ev(v) {
      const q = quoiGeste(pid, v);
      // Pendant le glisser, aucune autre touche n'agit (une flèche sur une poignée bougerait la grille sous le geste).
      if (q === 'ignorer') { if (ghost && v.type === 'keydown') { v.preventDefault(); v.stopPropagation(); } return; }
      if (q === 'suivre') {
        x = v.clientX; y = v.clientY;
        if (!ghost) {
          const ok = window.OdinGestes ? window.OdinGestes.suite({ dx: x - x0, dy: y - y0 }) : Math.hypot(x - x0, y - y0) >= MES().seuil ? 'commencer' : 'attendre';
          if (ok !== 'commencer') return;
          commencer();
        }
        if (v.cancelable) v.preventDefault();
        pose(); viser(x, y); if (!raf) defiler();
        return;
      }
      if (v.type === 'keydown') { v.preventDefault(); v.stopPropagation(); }
      fin(q === 'annuler');
    }
    addEventListener('pointermove', ev); addEventListener('pointerup', ev); addEventListener('pointercancel', ev);
    addEventListener('keydown', ev, true); addEventListener('blur', ev);
    if (o.tenu) commencer();
  }
  /** Tirer le coin : la taille suit le pointeur, de taille en taille ; Échap remet celle d'avant. */
  function tirerCoin(e, n, grille, dire, noter) {
    if (!grille.classList.contains('rg') || geste || appui || e.button > 0 || e.isPrimary === false) return;
    e.preventDefault(); e.stopPropagation();
    const pid = e.pointerId, rz = e.currentTarget, t0 = n.dataset.taille, gauche = n.getBoundingClientRect().left, largeur = grille.getBoundingClientRect().width || 1, nom = n.dataset.id;
    try { rz.setPointerCapture(pid); } catch { /* ancien navigateur */ }
    geste = { quoi: 'coin', nom }; n.classList.add('cy-tire'); tailleDe(n, t0);
    let t = t0;
    /** La taille la plus proche de la largeur tirée ; au téléphone, deux largeurs : petite, ou la taille d'avant. */
    const vers = (px) => {
      if (auTel()) { const k = (px / largeur) * 2; return k < 1.5 ? 'petite' : t0 === 'petite' ? ORIGINE : t0; }
      const k = (px / largeur) * 12; let best = TAILLES[0];
      for (const s of TAILLES) if (Math.abs(COLS[s] - k) < Math.abs(COLS[best] - k)) best = s;
      return best;
    };
    const EV = ['pointermove', 'pointerup', 'pointercancel'];
    const fin = (annule) => {
      for (const k of EV) removeEventListener(k, ev); removeEventListener('keydown', ev, true); removeEventListener('blur', ev); rz.removeEventListener('lostpointercapture', ev);
      n.classList.remove('cy-tire');
      if (annule) { if (t !== t0) { animer(grille, () => tailleDe(n, t0)); dire(M.tailleRemise(nom, libelleTaille(t0))); } }
      else if (t !== t0) { noter(); dire(M.taille(nom, libelleTaille(t))); }
      gesteFini();
    };
    function ev(v) {
      const q = quoiGeste(pid, v);
      if (q === 'ignorer') { if (v.type === 'keydown') { v.preventDefault(); v.stopPropagation(); } return; }
      if (q === 'suivre') { const s = vers(v.clientX - gauche); if (s !== t) { t = s; animer(grille, () => tailleDe(n, s), nom); } return; }
      if (v.type === 'keydown') { v.preventDefault(); v.stopPropagation(); }
      fin(q === 'annuler');
    }
    for (const k of EV) addEventListener(k, ev);
    addEventListener('keydown', ev, true); addEventListener('blur', ev); rz.addEventListener('lostpointercapture', ev);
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
  window.OdinPages.himinbjorg = async ({ host, view, reload, quiet }) => {
    // Pendant un geste (glisser, coin, appui long), la page ne se redessine pas sous le doigt : elle attend sa fin.
    await finGeste();
    S.recharger = typeof reload === 'function' ? reload : () => {};
    // Le rangement est relu à chaque dessin de la page ; une nouvelle visite sort du mode « Ranger » sans rien garder.
    S.rang = null;
    if (!quiet) { S.ranger = false; S.brouillon = null; }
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
      if (i === O.direct) await direct(neuf, cams, aller); else if (i === O.evts) await evenements(neuf, cams, aller); else if (i === O.reco) await reconnaissance(neuf); else await reglages(neuf, cams, aller);
      if (moi === tour) panneau.replaceChildren(neuf);
    };
    corps.append(onglets, panneau);
    host.replaceChildren(corps);
    await aller(S.onglet);
    return true;
  };
})();
