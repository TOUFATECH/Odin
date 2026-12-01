// La page « Énergie » de l'écran de la maison (lot 51b ; sa réponse du 01/12 : « Oui, construis-la ») : ce que mesurent
// ses prises, et rien d'autre. Sans compteur, Odin ne connaît pas l'énergie de toute la maison : la page le dit, toujours.
// Chargée par maison.js la première fois que la page s'ouvre (avec le nonce de la page) ; sa donnée vient de l'action
// « Ce que mesurent tes prises » (src/valhalla/maison-energie.ts), au propriétaire seul.
// - Maintenant (la puissance lue à l'instant, prise par prise, et l'heure d'Odin où elle a été lue), aujourd'hui, 7 jours
//   (le dessin des widgets « Consommation du jour » et « Énergie de la semaine », pages/widgets-maison-courbes.js,
//   réutilisé tel quel), prise par prise, et la courbe d'une prise (le dessin de la courbe du widget « Capteur »).
// - Une valeur non lue est dite non lue ; un jour sans relevé n'a pas de barre ; « pas encore 7 jours » ; aucune part
//   « par usage » ; aucun prix. Les nombres et les heures dans la langue de la page.
// - Tout est créé élément par élément ; un nom d'appareil reste du texte.
// Rien n'est touché au chargement : seulement window.OdinMaisonEnergie.
(() => {
  'use strict';
  if (window.OdinMaisonEnergie) return;
  const pluriel = (n, un, plusieurs) => (n === 1 ? un : plusieurs);
  const TEXTES = {
    titre: 'Ce que mesurent tes prises',
    limite: 'Sans compteur, Odin ne connaît pas l\'énergie de toute la maison : seulement ce que mesurent tes prises.',
    maintenant: 'Maintenant', aujourdhui: 'Aujourd\'hui', semaine: '7 jours', parPrise: 'Prise par prise',
    lues: (n, m) => `${n} sur ${m} ${pluriel(m, 'prise lue', 'prises lues')}`,
    nonLu: 'non lu', horsLigne: 'hors ligne', illisible: 'non lu', luA: (h) => `lu à ${h}`,
    sansMesure: 'ne donne pas sa puissance',
    sansReleve: 'pas encore de relevé', surJours: (n) => `sur ${n} ${pluriel(n, 'jour', 'jours')}`, incomplet: 'journée incomplète',
    pasEncore7: 'pas encore 7 jours',
    courbe: 'Courbe', courbeFermer: 'Fermer la courbe', courbeDe: (nom) => `${nom} · dernières 24 heures`,
    axeDebut: 'il y a 24 h', axeFin: 'maintenant',
    courbeVide:'Pas encore deux relevés sur les dernières 24 heures.', courbeCharge: 'Un instant…',
    courbeChiffres: (min, max, der) => `minimum ${min} · maximum ${max} · dernière valeur ${der}`,
    vide: 'Aucune prise qui mesure sa consommation. Une prise qui donne ses watts ou son énergie apparaîtra ici d\'elle-même.',
    charge: 'Un instant…',
    ferme: 'Cette page ne s\'ouvre qu\'avec ta session d\'Odin.',
    refuse: 'Seul le propriétaire voit ce que mesurent les prises.',
    panne: 'Odin ne répond pas pour le moment. Nouvel essai dans quelques secondes.',
    muette: 'Odin ne lit pas les appareils de la maison en ce moment.',
    sansMagasin: 'Les relevés gardés ne se lisent pas : seules les valeurs du moment sont montrées.',
    autres: (n) => `et ${n} ${pluriel(n, 'autre prise', 'autres prises')}, non montrées`,
  };
  const T = TEXTES;
  const fini = (v) => typeof v === 'number' && Number.isFinite(v);
  const texte = (v) => (typeof v === 'string' ? v : '');
  const C = () => window.OdinWidgetsMaisonCourbes || {};
  const langue = () => { try { return document.documentElement.lang || undefined; } catch { return undefined; } };
  /** Un nombre dans la langue de la page (le même dessin que les widgets ; sinon Intl seul). */
  function nombre(v, chiffres = 1) {
    if (!fini(v)) return '';
    if (typeof C().nombre === 'function') return C().nombre(v, chiffres);
    try { return new Intl.NumberFormat(langue(), { maximumFractionDigits: chiffres }).format(v); } catch { return String(v); }
  }
  const avecUnite = (v, u, ch) => (fini(v) ? `${nombre(v, ch)}\u00a0${u}` : '');
  /** L'heure d'un instant au fuseau d'Odin, dans la langue de la page ; sans fuseau connu : rien (jamais celle de l'appareil). */
  function heureOdin(t, fuseau) {
    if (!fini(t) || !texte(fuseau)) return '';
    try { return new Intl.DateTimeFormat(langue(), { hour: '2-digit', minute: '2-digit', timeZone: fuseau }).format(new Date(t)); } catch { return ''; }
  }

  /**
   * Ce que la page dit d'un état (sans document) : 'charge', 'ferme', 'refuse', 'panne', 'muette', 'vide', 'erreur'
   * (le texte d'Odin) ou 'ok'. `r` : la réponse de l'action (ou null, ou { ferme } / { panne }). L'action est rangée
   * dans Midgard, toujours chargée avec cette page : une réponse « action inconnue » n'arrive pas (ce serait une panne).
   */
  function lire(r) {
    if (!r) return { cas: 'charge' };
    if (r.ferme) return { cas: 'ferme' };
    if (r.panne) return { cas: 'panne' };
    if (r.code === 'proprietaire') return { cas: 'refuse' };
    const e = r.data && typeof r.data === 'object' ? r.data : null;
    if (!e) return r.ok === false && typeof r.text === 'string' && r.text ? { cas: 'erreur', texte: r.text } : { cas: 'panne' };
    if (e.etat === 'refuse') return { cas: 'refuse' };
    if (e.etat === 'vide') return { cas: 'vide' };
    if (e.etat === 'source_absente') return { cas: 'muette' };
    if (e.etat !== 'ok' || !e.donnee || typeof e.donnee !== 'object') return { cas: 'panne' };
    return { cas: 'ok', d: e.donnee };
  }

  /** Une ligne « prise par prise » (sans document) : ses mots, déjà écrits. */
  function ligne(a, fuseau) {
    const p = a && typeof a.puissance === 'object' && a.puissance ? a.puissance : null;
    let maintenant = T.sansMesure, lu = '';
    if (p && fini(p.w)) { maintenant = avecUnite(p.w, 'W', p.w >= 100 ? 0 : 1); lu = fini(p.at) ? heureOdin(p.at, fuseau) : ''; }
    else if (p && p.nonLu === 'hors_ligne') maintenant = T.horsLigne;
    else if (p) maintenant = T.nonLu;
    const j = a && a.jour && fini(a.jour.kwh) ? a.jour : null, s = a && a.semaine && fini(a.semaine.kwh) && Number.isInteger(a.semaine.jours) ? a.semaine : null;
    const mesureEnergie = Array.isArray(a && a.mesure) && a.mesure.includes('energie');
    return {
      nom: texte(a && a.nom), piece: texte(a && a.piece),
      maintenant, ...(lu ? { lu: T.luA(lu) } : {}),
      aujourdhui: j ? `${avecUnite(j.kwh, 'kWh', 2)}${j.incomplet ? ` · ${T.incomplet}` : ''}` : (mesureEnergie ? T.sansReleve : '—'),
      semaine: s ? `${avecUnite(s.kwh, 'kWh', 2)}${s.jours < 7 ? ` · ${T.surJours(s.jours)}` : ''}` : (mesureEnergie ? T.sansReleve : '—'),
    };
  }

  // ---------------- Dessin
  const CSS = `
.mne{display:flex;flex-direction:column;gap:14px;min-width:0;max-width:1180px}
.mne-lim{margin:0;padding:10px 14px;border:1px solid var(--line);border-radius:14px;background:var(--card);font-size:14px;line-height:1.4;color:var(--text)}
.mne-haut{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr) minmax(0,2fr);gap:14px}
@media (max-width:900px){.mne-haut{grid-template-columns:minmax(0,1fr)}}
.mne-c{display:flex;flex-direction:column;gap:8px;min-width:0;container-type:inline-size}
.mne-c h3{margin:0;font-size:14px;font-weight:650;color:var(--muted)}
.mne-v{font-size:30px;font-weight:750;letter-spacing:-.02em;line-height:1.1;font-variant-numeric:tabular-nums}
.mne-v small{font-size:.55em;font-weight:600;color:var(--muted)}
.mne-s{font-size:13px;color:var(--muted);line-height:1.35}
.mne-g{display:flex;flex-direction:column;height:170px;min-width:0}
.mne-l{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.mne-i{border:1px solid var(--line);border-radius:16px;padding:10px 12px;background:var(--card2);display:grid;grid-template-columns:minmax(0,1.4fr) repeat(3,minmax(0,1fr)) auto;gap:6px 14px;align-items:center}
.mne-i b{display:block;overflow-wrap:anywhere;font-weight:650}
.mne-i .mne-p{font-size:12px;color:var(--muted);overflow-wrap:anywhere}
.mne-i .mne-k{display:flex;flex-direction:column;min-width:0}
.mne-i .mne-k span:first-child{font-size:11px;color:var(--muted)}
.mne-i .mne-k span+span{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.mne-i .btn{min-height:44px;min-width:44px}
.mne-i .mne-cb{grid-column:1/-1}
@media (max-width:700px){.mne-i{grid-template-columns:repeat(3,minmax(0,1fr))}.mne-i .mne-n{grid-column:1/-1}.mne-i .btn{grid-column:1/-1;justify-self:start}}
.mne-cb .mne-g{height:150px}
.mne-x{display:flex;justify-content:space-between;gap:6px;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
@media (prefers-reduced-motion:reduce){.mne *{animation:none!important;transition:none!important}}`;
  function poserStyle() {
    if (typeof C().poserStyle === 'function') C().poserStyle();
    if (document.getElementById('odinMaisonEnergie')) return;
    const s = document.createElement('style'); s.id = 'odinMaisonEnergie'; s.textContent = CSS; document.head.append(s);
  }
  function el(t, cls, ...kids) {
    const n = document.createElement(t); if (cls) n.className = cls;
    for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false && k !== '') n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  }
  /** Le dessin d'une sorte déclarée par la famille « maison » (le même que sur l'accueil), ou null. */
  function dessinDe(sorte) {
    const f = (window.OdinWidgetsFamilles || []).flatMap((x) => (x && Array.isArray(x.sortes) ? x.sortes : [])).find((x) => x && x.sorte === sorte);
    return f && typeof f.dessiner === 'function' ? f.dessiner : null;
  }
  function carte(titre, ...corps) { const c = el('section', 'card mne-c'); c.setAttribute('aria-label', titre); c.append(el('h3', '', titre), ...corps); return c; }
  function carteMaintenant(d) {
    const m = d.maintenant || {}, v = el('div', 'mne-v');
    if (fini(m.w)) v.append(nombre(m.w, m.w >= 100 ? 0 : 1), el('small', '', '\u00a0W')); else v.append(T.nonLu);
    const n = Number.isInteger(m.prises) ? m.prises : 0, l = Number.isInteger(m.lues) ? m.lues : 0;
    return carte(T.maintenant, v, n ? el('span', 'mne-s', T.lues(l, n)) : el('span', 'mne-s', T.sansMesure));
  }
  function carteGraphe(titre, sorte, e) {
    const g = el('div', 'mne-g'), f = dessinDe(sorte);
    if (f && e) g.append(f(e)); else g.append(el('span', 'mne-s', T.sansMagasin));
    const c = carte(titre, g);
    // « pas encore 7 jours » : dit aussi dans le titre de la carte, pour qu'il se lise sans la courbe.
    if (sorte === 'maison_energie_semaine' && e && e.etat === 'ok' && e.donnee && e.donnee.complet !== true) c.querySelector('h3').append(` · ${T.pasEncore7}`);
    return c;
  }
  /** La courbe d'une prise, sous sa ligne. */
  function blocCourbe(d, a, o) {
    const b = el('div', 'mne-cb'), c = d.courbe && d.courbe.appareil === a.id ? d.courbe : null;
    b.id = `mne-courbe-${o.index}`;
    if (!c) { b.append(el('span', 'mne-s', T.courbeCharge)); return b; }
    const donnee = c.donnee, unite = texte(c.unite) || 'W';
    const g = el('div', 'mne-g'), dessin = donnee && typeof C().courbeCapteur === 'function' ? C().courbeCapteur(donnee, unite) : null;
    if (!dessin) { b.append(el('span', 'mne-s', T.courbeVide)); return b; }
    g.append(dessin);
    const der = Array.isArray(donnee.derniere) ? donnee.derniere : [], ch = unite === 'W' ? 0 : 2;
    const x = el('div', 'mne-x'); x.setAttribute('aria-hidden', 'true');
    // Les deux bouts de l'axe : il y a 24 heures et maintenant (la même heure d'horloge : dite avec ses mots).
    x.append(el('span', '', T.axeDebut), el('span', '', `${T.axeFin} · ${heureOdin(Number(donnee.a), d.fuseau)}`.replace(/ · $/, '')));
    b.append(el('span', 'mne-s', T.courbeDe(texte(a.nom))), g, x, el('span', 'mne-s', T.courbeChiffres(avecUnite(donnee.min, unite, ch), avecUnite(donnee.max, unite, ch), avecUnite(der[1], unite, ch))));
    return b;
  }
  /**
   * La page (sans le titre, dessiné par maison.js). `r` : la réponse de l'action ; `o` : { choisi, choisir(id) }.
   * Rend un élément ; un bouton n'apparaît que s'il fait quelque chose.
   */
  function dessiner(r, o = {}) {
    poserStyle();
    const box = el('div', 'mne'), vu = lire(r);
    box.append(el('p', 'mne-lim', T.limite));
    const phrase = { charge: T.charge, ferme: T.ferme, refuse: T.refuse, panne: T.panne, muette: T.muette, vide: T.vide };
    if (vu.cas !== 'ok') {
      const p = el('p', 'card mne-s', vu.cas === 'erreur' ? vu.texte : phrase[vu.cas]); p.setAttribute('role', 'status'); box.append(p);
      return box;
    }
    const d = vu.d;
    const haut = el('div', 'mne-haut');
    haut.append(carteMaintenant(d),
      carteGraphe(T.aujourdhui, 'maison_conso_jour', d.releves ? d.jour : null),
      carteGraphe(T.semaine, 'maison_energie_semaine', d.releves ? d.semaine : null));
    box.append(haut);
    const liste = el('ul', 'mne-l'), apps = Array.isArray(d.appareils) ? d.appareils : [];
    apps.forEach((a, index) => {
      if (!a || typeof a.id !== 'string') return;
      const w = ligne(a, d.fuseau), li = el('li', 'mne-i'), ouvert = o.choisi === a.id;
      li.dataset.prise = a.id;
      const k = (titre, val, extra) => el('span', 'mne-k', el('span', '', titre), el('span', '', val), extra ? el('span', 'mne-s', extra) : null);
      li.append(el('span', 'mne-n', el('b', '', w.nom), w.piece ? el('span', 'mne-p', w.piece) : null),
        k(T.maintenant, w.maintenant, w.lu), k(T.aujourdhui, w.aujourdhui), k(T.semaine, w.semaine));
      if (typeof o.choisir === 'function' && Array.isArray(a.mesure) && a.mesure.length) {
        const bt = el('button', 'btn', ouvert ? T.courbeFermer : T.courbe); bt.type = 'button';
        bt.dataset.cle = `courbe:${a.id}`; bt.setAttribute('aria-expanded', String(ouvert)); bt.setAttribute('aria-controls', `mne-courbe-${index}`);
        bt.setAttribute('aria-label', `${ouvert ? T.courbeFermer : T.courbe} · ${w.nom}`);
        bt.addEventListener('click', () => o.choisir(ouvert ? '' : a.id));
        li.append(bt);
      }
      if (ouvert) li.append(blocCourbe(d, a, { index }));
      liste.append(li);
    });
    box.append(carte(T.parPrise, liste));
    if (Number.isInteger(d.autres) && d.autres > 0) box.append(el('p', 'mne-s', T.autres(d.autres)));
    return box;
  }
  window.OdinMaisonEnergie = { TEXTES, lire, ligne, heureOdin, dessiner, CSS };
})();
