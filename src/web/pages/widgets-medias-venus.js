// La famille « medias » des widgets de l'accueil, la part de Vénus (maquette validée « Accueil », lot 52 : les cartes
// « Nouveautés », « En cours sur Vénus » et « Lecteurs vidéo »).
// - « Nouveautés » : le défilé des affiches des derniers films et séries arrivés dans sa bibliothèque (une série : une
//   tuile), les vraies, servies par Odin (une adresse /venus/… : jamais une adresse extérieure, jamais un dessin à la
//   place). Un titre sans affiche : une tuile neutre avec son titre. « Nouveau » seulement sur ceux arrivés ces sept
//   derniers jours. Le défilé ne bouge que si les affiches dépassent la carte, et jamais pour qui demande moins de
//   mouvement, ni en mode « Modifier » ; il s'arrête sous la souris et au clavier. Un appui ouvre la fiche du titre dans
//   Vénus (sa réponse du 30/11) ; un identifiant qui n'a pas la forme attendue : Vénus, sans titre.
// - « En cours sur Vénus » : le film ou l'épisode commencé et pas fini, le plus récemment regardé, où il en est (la
//   barre et les minutes, seulement quand Vénus les connaît) et quand il l'a regardé. Jamais « en ce moment ». Un appui
//   ouvre sa fiche dans Vénus ; rien ne se lance d'ici.
// - « Lecteurs vidéo » : Odin ne voit pas encore ses écrans ; l'état commun le dit (widgets-rendu.js), rien n'est dessiné.
// Ce fichier DÉCLARE ses sortes au registre commun (pages/widgets-rendu.js) ; chaque dessin est fait de l'état que le
// serveur a rendu (src/valhalla/widgets/medias-venus.ts). Au propriétaire seul (le serveur décide), jamais sur l'écran
// de la maison. Un titre vient de dehors : posé par textContent, isolé dans son sens d'écriture, coupé à l'écran avec
// son entier en info-bulle ; jamais du code. Les âges et les nombres dans la langue de la page (Intl).
// Rien n'est touché au chargement : seulement window.OdinWidgetsVenus (ses textes et calculs, pour les essais) et sa
// déclaration.
(() => {
  'use strict';
  if (window.OdinWidgetsVenus) return;

  // ---------------- Dictionnaire (tous les textes de cette part)
  const TEXTES = {
    nouveaux: 'Nouveautés', nouveauxQuoi: 'Vénus : le défilé des affiches des films et séries arrivés sur ton serveur.',
    enCours: 'En cours sur Vénus', enCoursQuoi: 'Vénus : le film ou l\'épisode que tu as commencé, et où tu en es.',
    lecteurs: 'Lecteurs vidéo', lecteursQuoi: 'Vénus : qui regarde quoi, sur quel écran. Odin ne le voit pas encore.',
    semaine: (n) => `${n} nouveauté${n === '1' ? '' : 's'} cette semaine`, derniers: 'derniers arrivés',
    nouveau: 'Nouveau', ouvrir: (t) => `${t} · ouvrir sa fiche dans Vénus`, ouvrirFiche: 'ouvrir sa fiche dans Vénus',
    aucunTitre: 'Ni film ni série dans Vénus pour l\'instant.', rienEnCours: 'Rien de commencé sur Vénus.', ouvrirVenus: 'Ouvrir Vénus',
    sortes: { film: 'Film', serie: 'Série' },
    episode: (s, e) => `saison ${s}, épisode ${e}`, regarde: (t) => `regardé ${t}`, ou: (p, d) => `${p} / ${d}`,
    autres: (n) => `et ${n} autre${n === '1' ? '' : 's'} commencé${n === '1' ? '' : 's'}`,
  };
  const T = TEXTES;

  // ---------------- Calculs (sans document)
  /** « il y a 3 heures », dans la langue donnée ; une heure illisible ou à venir : ''. */
  function ilYa(at, maintenant, langue) {
    const d = Number(maintenant) - Number(at);
    if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || !Number.isFinite(d) || d < 0) return '';
    const s = d / 1000, [v, u] = s < 60 ? [0, 'second'] : s < 3600 ? [Math.floor(s / 60), 'minute'] : s < 86400 ? [Math.floor(s / 3600), 'hour'] : [Math.floor(s / 86400), 'day'];
    try { return new Intl.RelativeTimeFormat(langue, { numeric: 'auto' }).format(-v, u); } catch { return ''; }
  }
  const nombre = (n, lg) => { try { return new Intl.NumberFormat(lg).format(n); } catch { return String(n); } };
  /** Des secondes en minutes entières, dans la langue donnée (« 47 min ») ; l'unité seulement si `unite`. */
  function minutes(s, lg, unite) {
    const m = Math.max(0, Math.round(Number(s) / 60));
    if (!unite) return nombre(m, lg);
    try { return new Intl.NumberFormat(lg, { style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(m); } catch { return `${m} min`; }
  }
  /** La part vue (0 à 100), seulement d'une position au milieu d'une durée connue ; sinon rien. */
  function part(position, duree) {
    const p = Number(position), d = Number(duree);
    return Number.isFinite(p) && Number.isFinite(d) && d > 0 && p > 0 && p < d ? Math.round((p / d) * 100) : undefined;
  }
  /** Une affiche que la page peut montrer : une adresse d'Odin de Vénus. Toute autre (extérieure, data:, chemin) : rien. */
  const afficheLocale = (u) => (typeof u === 'string' && (/^\/venus\/api\/image\/[a-f0-9]{32}$/.test(u) || /^\/venus\/vignette\/(?:film|serie)%3A[A-Za-z0-9_.-]{1,190}$/.test(u)) ? u : '');
  /** L'identifiant d'un titre de Vénus (la même règle que le serveur, medias-venus.ts, idTitre) ; sinon ''. */
  const idTitre = (x) => (typeof x === 'string' && /^(?:film|serie):[A-Za-z0-9_.-]{1,190}$/.test(x) && !/\.\./.test(x) ? x : '');
  const titreLu = (x) => (x && typeof x.titre === 'string' ? x.titre.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim() : '');
  const SEMAINE = 7 * 24 * 3600_000;
  const recent = (x, maint) => typeof x.arrive === 'number' && x.arrive <= maint && maint - x.arrive < SEMAINE;

  // ---------------- Dessin (seulement quand un hôte l'appelle)
  // Les couleurs : celles du thème d'Odin (--ink, --muted, --line, --accent). Aucune couleur écrite ici, sauf l'ombre
  // et le voile des affiches (posés sur une image, quel que soit le thème).
  const CSS = `
:has(>.wv-corps){display:flex;flex-direction:column}
.wv-corps{flex:1 1 auto;min-height:0;min-width:0;display:flex;flex-direction:column;gap:6px;color:var(--ink,var(--text,inherit))}
.wv-boite{flex:1 1 auto;min-height:0;min-width:0;overflow-x:auto;overflow-y:hidden;overscroll-behavior:contain;scrollbar-width:thin;padding:6px 2px}
.wv-boite.wv-roule{overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent);-webkit-mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent)}
.wv-rang{display:flex;gap:12px;height:100%;width:max-content}
.wv-pst{position:relative;height:100%;min-height:96px;aspect-ratio:2/3;flex:none;border:0;padding:0;border-radius:12px;overflow:hidden;background:var(--line,rgba(127,127,127,.25));color:inherit;font:inherit;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,.28)}
.wv-pst img{width:100%;height:100%;object-fit:cover;display:block}
.wv-pst:focus-visible,.wv-carte:focus-visible{outline:2px solid var(--accent,currentColor);outline-offset:2px}
.wv-sans{position:absolute;inset:0;display:flex;align-items:flex-end;padding:8px;font-size:12px;font-weight:700;line-height:1.25;text-align:left;overflow:hidden;overflow-wrap:anywhere;unicode-bidi:isolate}
.wv-nw{position:absolute;top:6px;left:6px;font-size:10px;font-weight:800;letter-spacing:.04em;padding:3px 7px;border-radius:7px;background:var(--accent,#333);color:var(--onAccent,#fff);text-transform:uppercase}
@media (prefers-reduced-motion:no-preference){.wv-roule>.wv-rang{animation:wv-defile var(--wv-duree,46s) linear infinite}.wv-roule:hover>.wv-rang,.wv-roule:focus-within>.wv-rang,.fe-edit .wv-roule>.wv-rang{animation-play-state:paused}.wv-pst{transition:transform .3s cubic-bezier(.2,.8,.2,1)}.wv-pst:hover{transform:translateY(-3px) scale(1.03)}}
@keyframes wv-defile{to{transform:translateX(-50%)}}
.wv-carte{flex:1 1 auto;min-height:44px;min-width:0;display:flex;align-items:stretch;gap:10px;padding:2px;border:0;border-radius:10px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.wv-carte .wv-pst{width:52px;height:auto;min-height:0;align-self:center;cursor:inherit;box-shadow:0 4px 12px rgba(0,0,0,.25)}
.wv-x{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;gap:4px}
.wv-x b{font-size:13.5px;font-weight:650;line-height:1.3;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;unicode-bidi:isolate}
.wv-m{margin:0;font-size:12px;line-height:1.35;color:var(--muted,inherit);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wv-ligne{display:flex;align-items:center;gap:8px;min-width:0}
.wv-barre{flex:1 1 auto;min-width:40px;height:6px;border-radius:3px;background:var(--line,rgba(127,127,127,.3));overflow:hidden}
.wv-barre>i{display:block;height:100%;border-radius:inherit;background:var(--accent,currentColor)}
.wv-ligne small{flex:none;font-size:11.5px;color:var(--muted,inherit);font-variant-numeric:tabular-nums}
.wv-calme{margin:0;font-size:13px;line-height:1.35;color:var(--muted,inherit)}
.wv-bas{flex:none;display:flex;gap:6px;min-width:0}
.wv-btn{min-height:44px;min-width:44px;padding:4px 12px;border-radius:12px;border:1px solid var(--line,currentColor);background:transparent;color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.wv-btn:focus-visible{outline:2px solid var(--accent,currentColor);outline-offset:2px}
@container (max-width:240px){.wv-carte>.wv-pst{display:none}}`;
  function poserStyle() {
    const R = window.OdinWidgetsRendu;
    if (R && typeof R.poserStyle === 'function') R.poserStyle();
    if (document.getElementById('odinWidgetsVenus')) return;
    // Hors téléphone, la carte a la hauteur de ses lignes : son corps (et ses images) ne compte pas dans cette hauteur. Au
    // téléphone, la carte suit son contenu : le défilé a une hauteur fixe.
    const G = window.OdinGrille, tel = G && G.GRILLE && Number.isInteger(G.GRILLE.telephone) ? G.GRILLE.telephone : 700;
    const s = document.createElement('style'); s.id = 'odinWidgetsVenus';
    s.textContent = `${CSS}
@media (min-width:${tel + 1}px){.fe-w>.wv-corps{contain:size}}
@media (max-width:${tel}px){.wv-boite{flex:none;height:210px}}`; document.head.append(s);
  }
  function el(t, cls, texte) { const n = document.createElement(t); if (cls) n.className = cls; if (texte !== undefined) n.textContent = texte; return n; }
  const langue = () => { try { return document.documentElement.lang || undefined; } catch { return undefined; } };
  const enModif = (n) => Boolean(n.closest('.fe-edit'));
  const reduit = () => { try { return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };
  /**
   * Ouvre Vénus, sur la fiche de ce titre s'il a un identifiant (pages/venus.js le revérifie auprès de Vénus : un titre
   * inconnu ouvre Vénus sans titre). Rien en mode « Modifier », jamais sur l'écran de la maison.
   */
  function versVenus(n, o, id) {
    if (o && o.ecran === 'maison') return;
    n.addEventListener('click', (ev) => {
      ev.stopPropagation(); if (enModif(n)) return;
      const t = idTitre(id); window.OdinOpenWant = t ? { module: 'freyja', titre: t } : undefined;
      location.hash = '#app=freyja';
    });
  }
  function calme(texte, o) {
    poserStyle();
    const c = el('div', 'wv-corps'); c.append(el('p', 'wv-calme', texte));
    if (!(o && o.ecran === 'maison')) { const bas = el('div', 'wv-bas'), b = el('button', 'wv-btn', T.ouvrirVenus); b.type = 'button'; versVenus(b, o); bas.append(b); c.append(bas); }
    return c;
  }
  /** Une affiche : la vraie image, ou une tuile neutre avec le titre (une image qui ne charge pas aussi). */
  function affiche(n, x) {
    const sans = () => { n.replaceChildren(...[...n.childNodes].filter((k) => k.className === 'wv-nw')); const s = el('span', 'wv-sans', titreLu(x)); s.dir = 'auto'; n.prepend(s); };
    const u = afficheLocale(x.affiche);
    if (!u) { sans(); return; }
    const i = el('img'); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.referrerPolicy = 'no-referrer'; i.draggable = false;
    i.addEventListener('error', sans, { once: true }); i.src = u; n.prepend(i);
  }

  /** « Nouveautés » : le défilé des affiches. Une donnée illisible : rien (null). */
  function nouveaux(e, o) {
    if (e && e.etat === 'vide') return e.raison === 'aucun_titre' ? calme(T.aucunTitre, o) : null;
    const d = e && e.donnee && typeof e.donnee === 'object' ? e.donnee : {};
    const films = (Array.isArray(d.titres) ? d.titres : []).filter((x) => x && typeof x === 'object' && titreLu(x));
    if (!films.length) return null;
    poserStyle();
    const maint = Date.now(), maison = o && o.ecran === 'maison';
    const c = el('div', 'wv-corps'), boite = el('div', 'wv-boite'), rang = el('div', 'wv-rang');
    const poster = (x, copie) => {
      const t = titreLu(x), lib = [Number.isInteger(x.annee) ? `${t} (${x.annee})` : t, x.sorte === 'serie' ? T.sortes.serie : ''].filter(Boolean).join(' · ');
      const b = el(maison ? 'div' : 'button', 'wv-pst'); b.title = lib; b.dir = 'auto';
      if (!maison) { b.type = 'button'; b.setAttribute('aria-label', T.ouvrir(lib)); versVenus(b, o, x.id); } else { b.setAttribute('role', 'img'); b.setAttribute('aria-label', lib); }
      if (recent(x, maint)) b.append(el('span', 'wv-nw', T.nouveau));
      affiche(b, x);
      // La copie qui fait boucler le défilé : ni lue, ni atteinte au clavier.
      if (copie) { b.setAttribute('aria-hidden', 'true'); b.tabIndex = -1; b.removeAttribute('aria-label'); b.inert = true; b.dataset.copie = '1'; }
      return b;
    };
    rang.append(...films.map((x) => poster(x, false)));
    boite.append(rang); c.append(boite);
    // Le défilé : seulement si les affiches dépassent la carte, et jamais pour qui demande moins de mouvement.
    const ajuster = () => {
      for (const k of [...rang.querySelectorAll('[data-copie]')]) k.remove();
      const roule = !reduit() && rang.scrollWidth > boite.clientWidth + 1;
      boite.classList.toggle('wv-roule', roule);
      if (roule) { rang.style.setProperty('--wv-duree', `${Math.max(20, films.length * 6)}s`); rang.append(...films.map((x) => poster(x, true))); }
    };
    if (typeof ResizeObserver === 'function') {
      let large = -1;
      const ro = new ResizeObserver(() => { if (!c.isConnected) { ro.disconnect(); return; } if (boite.clientWidth === large) return; large = boite.clientWidth; ajuster(); });
      ro.observe(boite);
    }
    return c;
  }
  function sousNouveaux(e) {
    const d = e && e.etat === 'ok' && e.donnee ? e.donnee : null;
    if (!d || !Number.isInteger(d.semaine)) return '';
    return d.semaine > 0 ? T.semaine(nombre(d.semaine, langue())) : T.derniers;
  }

  /** « En cours sur Vénus » : ce qu'il a commencé, où il en est. Une donnée illisible : rien (null). */
  function enCours(e, o) {
    if (e && e.etat === 'vide') return e.raison === 'rien_en_cours' ? calme(T.rienEnCours, o) : null;
    const d = e && e.donnee && typeof e.donnee === 'object' ? e.donnee : {};
    const t = titreLu(d);
    if (!t) return null;
    poserStyle();
    const lg = langue(), maison = o && o.ecran === 'maison';
    const c = el('div', 'wv-corps'), carte = el(maison ? 'div' : 'button', 'wv-carte');
    const lib = Number.isInteger(d.annee) ? `${t} (${d.annee})` : t;
    if (afficheLocale(d.affiche)) { const p = el('span', 'wv-pst'); p.setAttribute('aria-hidden', 'true'); affiche(p, d); carte.append(p); }
    const x = el('span', 'wv-x'), b = el('b', '', t); b.dir = 'auto'; b.title = lib; x.append(b);
    const ep = d.sorte === 'serie' && Number.isInteger(d.saison) && Number.isInteger(d.episode) ? T.episode(nombre(d.saison, lg), nombre(d.episode, lg)) : '';
    const quand = ilYa(d.regarde, Date.now(), lg);
    const meta = [ep, quand ? T.regarde(quand) : ''].filter(Boolean).join(' · ');
    if (meta) { const m = el('small', 'wv-m', meta); m.title = meta; x.append(m); }
    const pc = part(d.position, d.duree);
    if (pc !== undefined) {
      const ligne = el('span', 'wv-ligne'), barre = el('span', 'wv-barre'), i = el('i'); i.style.width = `${pc}%`; barre.append(i);
      barre.setAttribute('role', 'progressbar'); barre.setAttribute('aria-valuemin', '0'); barre.setAttribute('aria-valuemax', '100'); barre.setAttribute('aria-valuenow', String(pc));
      ligne.append(barre, el('small', '', T.ou(minutes(d.position, lg, false), minutes(d.duree, lg, true)))); x.append(ligne);
    }
    if (Number.isInteger(d.autres) && d.autres > 0) x.append(el('small', 'wv-m', T.autres(nombre(d.autres, lg))));
    carte.append(x);
    if (!maison) { carte.type = 'button'; carte.setAttribute('aria-label', [lib, meta, idTitre(d.id) ? T.ouvrirFiche : T.ouvrirVenus].filter(Boolean).join(' · ')); versVenus(carte, o, d.id); }
    c.append(carte);
    return c;
  }
  function sousEnCours(e) {
    const d = e && e.etat === 'ok' && e.donnee ? e.donnee : null;
    return d && (d.sorte === 'serie' || d.sorte === 'film') ? T.sortes[d.sorte] : '';
  }

  window.OdinWidgetsVenus = { TEXTES, CSS, ilYa, minutes, part, afficheLocale, idTitre, nouveaux, enCours, sousNouveaux };
  // La déclaration (lue par pages/widgets-rendu.js, quel que soit l'ordre de chargement). Les tailles de la maquette :
  // 8 × 4, 4 × 2, 4 × 4. Au propriétaire seul, jamais sur l'écran de la maison (la même marque que leurs sortes,
  // medias-venus.ts). « Nouveautés » et « Lecteurs vidéo » vont avec la famille de Vénus ; « En cours » avec Odin,
  // comme la maquette.
  (window.OdinWidgetsFamilles = window.OdinWidgetsFamilles || []).push({ famille: 'medias', sortes: [
    { sorte: 'venus_nouveaux', appli: 'freyja', proprio: true, jamaisALaMaison: true, titre: T.nouveaux, quoi: T.nouveauxQuoi, symbole: '🎬', poser: { c: 8, r: 4, pc: 4, pr: 3 }, vides: ['aucun_titre'], sous: sousNouveaux, dessiner: nouveaux },
    { sorte: 'venus_en_cours', appli: 'freyja', groupe: 'odin', proprio: true, jamaisALaMaison: true, titre: T.enCours, quoi: T.enCoursQuoi, symbole: '▶', poser: { c: 4, r: 2, pc: 4 }, vides: ['rien_en_cours'], sous: sousEnCours, dessiner: enCours },
    { sorte: 'venus_lecteurs', appli: 'freyja', proprio: true, jamaisALaMaison: true, titre: T.lecteurs, quoi: T.lecteursQuoi, symbole: '📺', poser: { c: 4, r: 4, pc: 4, pr: 2 }, vides: [], dessiner: () => null },
  ] });
})();
