// L'écran de la maison : créer et modifier une scène (lot 47b ; sa réponse du 01/12 : « Oui, construis-le », « avec ta
// session seulement, jamais depuis une tablette au mur »). Chargé par maison.js, pour sa session seulement.
// La fenêtre a l'habillage de celle d'une pièce (mêmes bords, même tête, même bouton « Fermer ») :
//   - le nom ;
//   - les étapes, dans leur ordre : un appareil de la maison et ce qu'il fait (ce qu'il sait vraiment faire : allumer,
//     éteindre, ouvrir, fermer, une valeur de ses réglages fins quand il en annonce) ; monter, descendre, retirer ;
//   - « Ajouter une étape » en deux temps : l'appareil (rangé par pièce), puis ce qu'il fait ;
//   - « Ce que fait la scène » : écrit ici à partir des étapes (rien de cela n'est rangé) ;
//   - « Enregistrer », « Annuler », et pour une scène déjà là « Supprimer la scène » (la confirmation dit son nom).
// Une étape qui pilote une autre appli (créée dans Odin) est montrée telle quelle et gardée : elle se déplace ou se
// retire, sa valeur ne change pas ici. Une scène qui ouvre la maison : Odin le dit (sa vérification), et la lancer
// redemandera l'accord à chaque fois. Les noms sont des données : du texte, jamais du HTML.
(() => {
  'use strict';
  const MOTS = {
    nouvelle: 'Nouvelle scène', modifier: 'Modifier', modifierTitre: (n) => `Modifier « ${n} »`, nom: 'Nom', etapes: 'Étapes',
    aucuneEtape: 'Aucune étape pour l\'instant.', ajouter: 'Ajouter une étape', appareil: 'Appareil', choisirAppareil: 'Choisis un appareil',
    fait: 'Ce qu\'il fait', choisirFait: 'Choisis ce qu\'il fait', ajouterOk: 'Ajouter', aucunAppareil: 'Aucun appareil de la maison ne se commande : une scène ne peut rien faire pour l\'instant.',
    monter: (i) => `Monter l'étape ${i}`, descendre: (i) => `Descendre l'étape ${i}`, retirer: (i) => `Retirer l'étape ${i}`, valeurDe: (i) => `Ce que fait l'étape ${i}`,
    gardee: 'créée dans Odin, gardée telle quelle', apercu: 'Ce que fait la scène', ouvre: 'Cette scène ouvre la maison : elle te demandera ton accord à chaque lancement.',
    renomme: 'Un bouton ou une automatisation qui lance cette scène par son ancien nom ne la trouvera plus.',
    // Ce qui la lance par son nom, nommé (la vérification d'Odin le dit) : avant de la renommer ou de la supprimer.
    lanceurs: (l) => `Ce qui la lance par son nom ne la trouvera plus : ${l}.`,
    lanceur: { bouton: (n) => `le bouton « ${n} »`, automatisation: (n) => `l'automatisation « ${n} »`, reflexe: () => 'le réflexe de la caméra (un mouvement aux heures surveillées)' },
    enregistrer: 'Enregistrer', annuler: 'Annuler', supprimer: 'Supprimer la scène', enCours: 'Un instant…', fermer: 'Fermer',
    supprimerQ: (n) => `Supprimer la scène « ${n} » ? Elle ne pourra pas être retrouvée.`, quitterQ: 'Fermer sans enregistrer ? Tes changements seront perdus.',
    panne: 'Odin ne répond pas : rien n\'est écrit. Réessaie dans un instant.', nomVide: 'Donne un nom à la scène.', etapesVides: 'Ajoute au moins une étape.',
  };
  // Ce que sait faire un appareil, selon sa sorte : les mêmes ordres que sa carte de l'écran (devCard).
  const SORTES = {
    'lumière': [['on', 'Allumer'], ['off', 'Éteindre']], prise: [['on', 'Allumer'], ['off', 'Éteindre']], ventilateur: [['on', 'Allumer'], ['off', 'Éteindre']],
    volet: [['ouvre', 'Ouvrir'], ['ferme', 'Fermer']], clim: [['on', 'Marche'], ['off', 'Arrêt']], lecteur: [['lecture', 'Lecture'], ['pause', 'Pause']],
    aspirateur: [['on', 'Nettoyer'], ['off', 'Retour à la base']], serrure: [['verrouille', 'Verrouiller'], ['deverrouille', 'Déverrouiller']],
  };
  // Ses réglages fins qui se commandent (lot 50) : le nom du réglage, et l'ordre envoyé (celui de pages/widgets-maison-appareils.js).
  const FINS = {
    intensite: ['Intensité', (v) => `${v} %`], position: ['Position', (v) => `${v} %`], vitesse: ['Vitesse', (v) => `${v} %`], blanc: ['Blanc', (v) => `${v}K`],
    consigne: ['Consigne', (v) => String(v)], effet: ['Effet', (v) => `effet:${v}`], preset: ['Préréglage', (v) => `mode:${v}`], mode: ['Mode', (v) => `mode:${v}`],
  };
  /** Ce qu'un appareil sait faire : [valeur envoyée, mot]. Rien pour un appareil qui se lit seulement. */
  function choixDe(d) {
    const out = (SORTES[d?.kind] || []).map(([v, m]) => [v, m]);
    const r = d?.fins?.reglages && typeof d.fins.reglages === 'object' ? d.fins.reglages : {};
    for (const [code, [mot, ordre]] of Object.entries(FINS)) {
      const x = r[code]; if (!x || x.commande !== true) continue;
      if (Array.isArray(x.liste) && x.liste.length) { for (const it of x.liste.slice(0, 30)) if (typeof it === 'string' && it) out.push([ordre(it), `${mot} : ${it}`]); continue; }
      if (!Number.isFinite(x.min) || !Number.isFinite(x.max) || x.max <= x.min) continue;
      const pas = Number.isFinite(x.pas) && x.pas > 0 ? x.pas : 1, n = Math.min(10, Math.floor((x.max - x.min) / pas)), unite = typeof x.unite === 'string' ? x.unite : '';
      const vus = new Set();
      for (let k = 0; k <= n; k++) { const v = Math.round((x.min + ((x.max - x.min) * k) / n) / pas) * pas, w = Math.round(v * 10) / 10; if (vus.has(w)) continue; vus.add(w); out.push([ordre(w), `${mot} : ${w}${unite ? ` ${unite}` : ''}`]); }
    }
    return out;
  }
  function poserStyle() {
    if (document.getElementById('maison-scenes-css')) return;
    const st = document.createElement('style'); st.id = 'maison-scenes-css';
    st.textContent = `dialog.se{width:min(620px,calc(100vw - 24px))}.se-corps{display:flex;flex-direction:column;gap:14px}.se-corps h3{margin:0;font-size:12.5px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.se-champ{display:flex;flex-direction:column;gap:6px}.se-champ>span{font-weight:600}.se input[type=text],.se select{min-height:44px;width:100%;max-width:100%;padding:0 12px;border-radius:12px;border:1px solid var(--line);background:var(--card2);color:var(--text);font:inherit}
.se input[type=text]:focus-visible,.se select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.se-liste{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}.se-etape{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px;border:1px solid var(--line);border-radius:14px;background:var(--card)}
.se-etape .se-n{flex:none;min-width:1.6em;font-weight:700;color:var(--muted)}.se-etape .se-quoi{flex:1 1 180px;min-width:0;overflow-wrap:anywhere}.se-etape .se-quoi small{display:block;color:var(--muted)}.se-etape select{flex:1 1 160px;width:auto}
.se-etape .se-outils{display:flex;gap:6px;margin-inline-start:auto}.se .btn{min-width:44px;min-height:44px;height:auto}.se-ajout{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}.se-ajout .se-champ{flex:1 1 200px;min-width:0}
.se-apercu{border-top:1px solid var(--line);padding-top:12px}.se-apercu ul{margin:6px 0 0;padding-inline-start:20px}.se-apercu li{margin:3px 0;overflow-wrap:anywhere}.se-apercu p{margin:0}
.se-ouvre{font-weight:650;margin:0}.se-dit{min-height:1.3em;margin:0;overflow-wrap:anywhere}.se-dit.souci{color:var(--bad,#e0453a);font-weight:600}
.se .acts{flex-wrap:wrap}.se .se-suppr{margin-inline-end:auto}.se [hidden]{display:none!important}`;
    document.head.append(st);
  }

  /**
   * Ouvre la fenêtre. `o` : el, icon, api, confirmBox, D (l'état de l'écran), nom (la scène modifiée ; rien : une neuve),
   * ouvreur (le bouton à qui rendre le focus), ligne (une étape dite simplement, la même que la fenêtre d'une scène),
   * etapesTexte (le nombre d'étapes dit par le widget « Scènes »), fini (appelé après un enregistrement ou une suppression).
   */
  function ouvrir(o) {
    const { el, icon, api, confirmBox } = o; poserStyle();
    const D = o.D || {}, appareils = (D.rooms || []).flatMap((r) => (r.devices || []).map((d) => ({ ...d, piece: r.name })));
    const commandables = appareils.filter((d) => choixDe(d).length);
    const trouve = (id) => { const k = String(id).toLowerCase(); return appareils.find((d) => d.id === id || String(d.name).toLowerCase() === k); };
    const sc = o.nom != null ? (D.scenesEtapes || []).find((x) => x && x.nom === o.nom) : null;
    const vu = sc ? JSON.stringify(sc.etapes ?? null) : '';
    // Le brouillon : chaque étape garde d'où elle vient (`garder` : sa place dans la scène rangée) ; seule la valeur d'une
    // étape d'appareil change ici.
    let etapes = (sc?.etapes || []).map((e, i) => {
      if (e && typeof e.appli === 'string') return { garder: i, appli: e.appli, action: e.action, valeur: e.valeur };
      const d = e && typeof e.appareil === 'string' ? trouve(e.appareil) : null;
      return { garder: i, appareil: e?.appareil ?? '', valeur: e?.valeur ?? '', d: d && choixDe(d).length ? d : null, valeur0: e?.valeur ?? '' };
    });
    const nom0 = sc ? sc.nom : '';
    let ouvrent = new Set(sc ? (sc.etapes || []).flatMap((e, i) => (e?.ouvre ? [i] : [])) : []), ouvre = Boolean(sc?.ouvre), occupe = false, change = false, tVerif = 0, nVerif = 0;
    // Ce qui lance la scène par son nom (null : pas encore su ; [] : rien).
    let lanceurs = null;
    const lanceursTexte = () => (lanceurs && lanceurs.length ? MOTS.lanceurs(lanceurs.map((x) => (MOTS.lanceur[x?.sorte] || MOTS.lanceur.bouton)(String(x?.nom ?? ''))).join(', ')) : '');
    const majRenomme = () => { const r = Boolean(sc) && champNom.value.trim() !== nom0; renomme.textContent = lanceurs ? lanceursTexte() : MOTS.renomme; renomme.hidden = !r || !renomme.textContent; };
    const champNom = el('input', { type: 'text', id: 'se-nom', maxlength: '80', autocomplete: 'off', value: nom0, oninput: () => { change = true; majRenomme(); verifier(); } });
    const renomme = el('p', { class: 'muted', hidden: true }, MOTS.renomme);
    const liste = el('ol', { class: 'se-liste', 'aria-label': MOTS.etapes }), vide = el('p', { class: 'muted' }, MOTS.aucuneEtape);
    const apercu = el('div', { class: 'se-apercu', 'aria-live': 'polite' }), dit = el('p', { class: 'se-dit', role: 'status' });
    const choixApp = el('select', { id: 'se-app', onchange: () => remplirFait() }), choixFait = el('select', { id: 'se-fait', disabled: true, onchange: () => { boutonAjout.disabled = !choixFait.value; } });
    const boutonAjout = el('button', { type: 'button', class: 'btn', disabled: true, onclick: () => ajouter() }, icon('plus', 18), MOTS.ajouterOk);
    choixApp.append(el('option', { value: '' }, MOTS.choisirAppareil));
    for (const p of [...new Set(commandables.map((d) => d.piece))]) choixApp.append(el('optgroup', { label: p }, ...commandables.filter((d) => d.piece === p).map((d) => el('option', { value: d.id }, d.name))));
    function remplirFait() {
      const d = commandables.find((x) => x.id === choixApp.value);
      choixFait.replaceChildren(el('option', { value: '' }, MOTS.choisirFait), ...(d ? choixDe(d).map(([v, m]) => el('option', { value: v }, m)) : []));
      choixFait.disabled = !d; boutonAjout.disabled = true;
    }
    function ajouter() {
      const d = commandables.find((x) => x.id === choixApp.value); if (!d || !choixFait.value) return;
      etapes.push({ appareil: d.id, valeur: choixFait.value, d }); change = true;
      choixApp.value = ''; remplirFait(); dessiner(); verifier();
      liste.lastElementChild?.querySelector('select,button')?.focus({ preventScroll: false });
    }
    const ligneDe = (e) => (e.appli ? o.ligne({ appli: e.appli, action: e.action, valeur: e.valeur }) : o.ligne({ appareil: e.appareil, valeur: e.valeur }));
    /** Les étapes, redessinées ; le focus revient sur la même commande de la même étape (déplacée ou non). */
    function dessiner(focus) {
      liste.replaceChildren(...etapes.map((e, i) => {
        const n = i + 1, outils = el('div', { class: 'se-outils' },
          el('button', { type: 'button', class: 'btn', 'aria-label': MOTS.monter(n), title: MOTS.monter(n), disabled: i === 0, 'data-k': 'haut', onclick: () => bouger(i, -1, 'haut') }, icon('up', 18)),
          el('button', { type: 'button', class: 'btn', 'aria-label': MOTS.descendre(n), title: MOTS.descendre(n), disabled: i === etapes.length - 1, 'data-k': 'bas', onclick: () => bouger(i, 1, 'bas') }, icon('down', 18)),
          el('button', { type: 'button', class: 'btn', 'aria-label': MOTS.retirer(n), title: MOTS.retirer(n), 'data-k': 'retirer', onclick: () => retirer(i) }, icon('croix', 18)));
        let quoi;
        if (e.d) {
          const sel = el('select', { 'aria-label': MOTS.valeurDe(n), 'data-k': 'valeur', onchange: (ev) => { e.valeur = ev.target.value; change = true; dessinerApercu(); verifier(); } }, ...choixDe(e.d).map(([v, m]) => el('option', { value: v }, m)));
          // Une valeur rangée que cet écran ne propose pas (écrite dans Odin) : gardée et choisie telle quelle.
          if (![...sel.options].some((x) => x.value === e.valeur)) sel.prepend(el('option', { value: e.valeur }, e.valeur));
          sel.value = e.valeur;
          quoi = [el('span', { class: 'se-quoi' }, `${ouvrent.has(i) ? '⚠ ' : ''}${e.d.name}`, el('small', {}, e.d.piece || '')), sel];
        } else quoi = [el('span', { class: 'se-quoi' }, `${ouvrent.has(i) ? '⚠ ' : ''}${ligneDe(e)}`, e.garder !== undefined ? el('small', {}, MOTS.gardee) : null)];
        return el('li', { class: 'se-etape', 'data-i': String(i) }, el('span', { class: 'se-n', 'aria-hidden': 'true' }, `${n}.`), ...quoi, outils);
      }));
      vide.hidden = etapes.length > 0;
      dessinerApercu();
      // Le bouton de la même commande ; arrivé en haut (ou en bas), celui qui va dans l'autre sens.
      if (focus) { const li = liste.children[focus.i] || liste.lastElementChild, k = (c) => li?.querySelector(`[data-k="${c}"]:not(:disabled)`); (k(focus.k) || k(focus.k === 'haut' ? 'bas' : focus.k === 'bas' ? 'haut' : 'retirer') || li?.querySelector('button:not(:disabled),select') || champNom).focus({ preventScroll: false }); }
    }
    function dessinerApercu() {
      const n = etapes.length;
      apercu.replaceChildren(...[el('h3', {}, MOTS.apercu),
        el('p', { class: 'muted' }, o.etapesTexte ? `${o.etapesTexte(n)}.` : `${n}`),
        n ? el('ul', {}, ...etapes.map((e, i) => el('li', {}, `${ouvrent.has(i) ? '⚠ ' : ''}${ligneDe(e)}`))) : null,
        ouvre ? el('p', { class: 'se-ouvre' }, MOTS.ouvre) : null].filter(Boolean));
    }
    function bouger(i, k, cle) { const j = i + k; if (j < 0 || j >= etapes.length) return; [etapes[i], etapes[j]] = [etapes[j], etapes[i]]; ouvrent = new Set([...ouvrent].map((x) => (x === i ? j : x === j ? i : x))); change = true; dessiner({ i: j, k: cle }); verifier(); }
    function retirer(i) { etapes.splice(i, 1); ouvrent = new Set([...ouvrent].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x))); change = true; dessiner({ i: Math.min(i, etapes.length - 1), k: 'retirer' }); if (!etapes.length) choixApp.focus(); verifier(); }
    /** Ce qui part au serveur : une étape rangée par sa place (et sa nouvelle valeur), une neuve par son appareil. */
    const envoi = () => ({ nom: champNom.value.trim(), ...(sc ? { ancien: sc.nom, vu } : {}), etapes: etapes.map((e) => (e.garder !== undefined ? (e.d && e.valeur !== e.valeur0 ? { garder: e.garder, valeur: e.valeur } : { garder: e.garder }) : { appareil: e.appareil, valeur: e.valeur })) });
    /** La vérification d'Odin (rien n'est écrit) : quelles étapes ouvrent la maison. La dernière demande seule compte. */
    function verifier() {
      clearTimeout(tVerif);
      tVerif = setTimeout(async () => {
        const k = ++nVerif;
        if (!etapes.length) { ouvrent = new Set(); ouvre = false; dessiner(); return; }
        try {
          const r = await api('/api/valhalla/act', { module: 'midgard', action: 'verifier_scene', input: { ...envoi(), nom: envoi().nom || '·' } });
          if (k !== nVerif || !d.open || !r?.ok || !r.data) return;
          if (sc && Array.isArray(r.data.lanceePar)) { lanceurs = r.data.lanceePar; majRenomme(); }
          if (r.data.valide !== true) return;
          ouvrent = new Set(Array.isArray(r.data.ouvrent) ? r.data.ouvrent : []); ouvre = r.data.ouvre === true;
          const f = document.activeElement, li = f?.closest?.('.se-etape'), cle = li ? { i: Number(li.getAttribute('data-i')), k: f.getAttribute('data-k') } : null;
          dessiner(cle && cle.k ? cle : undefined);
        } catch { /* la vérification se refait au prochain changement */ }
      }, 250);
    }
    const enregistrer = el('button', { type: 'button', class: 'btn primary', onclick: () => sauver() }, MOTS.enregistrer);
    const supprimer = sc ? el('button', { type: 'button', class: 'btn se-suppr', onclick: () => effacer() }, MOTS.supprimer) : null;
    const annuler = el('button', { type: 'button', class: 'btn', onclick: () => fermer() }, MOTS.annuler);
    const occuper = (v) => { occupe = v; for (const b of [enregistrer, supprimer]) if (b) { if (v) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); } };
    const dire = (t, souci) => { dit.textContent = t || ''; dit.className = `se-dit${souci ? ' souci' : ''}`; dit.setAttribute('role', souci ? 'alert' : 'status'); };
    async function sauver() {
      if (occupe) return; // un double appui n'envoie rien de plus
      const corps = envoi();
      if (!corps.nom) { dire(MOTS.nomVide, true); champNom.focus(); return; }
      if (!corps.etapes.length) { dire(MOTS.etapesVides, true); choixApp.focus(); return; }
      occuper(true); dire(MOTS.enCours);
      let r = null;
      try { r = await api('/api/valhalla/act', { module: 'midgard', action: 'enregistrer_scene', input: corps }); } catch { r = null; }
      occuper(false);
      if (!r) { dire(MOTS.panne, true); return; }
      if (r.ok !== true) { dire(r.text || r.error || MOTS.panne, true); const p = r.data?.place; if (Number.isInteger(p)) liste.children[p]?.querySelector('select,button')?.focus(); else if (/nom/.test(String(r.data?.code))) champNom.focus(); return; }
      change = false; fermer(true); o.fini?.(r.text || '', corps.nom);
    }
    async function effacer() {
      if (occupe || !sc) return;
      if (!(await confirmBox(`${MOTS.supprimerQ(sc.nom)}${lanceursTexte() ? ` ${lanceursTexte()}` : ''}`))) return;
      occuper(true); dire(MOTS.enCours);
      let r = null;
      try { r = await api('/api/valhalla/act', { module: 'midgard', action: 'supprimer_scene', input: { nom: sc.nom, vu } }); } catch { r = null; }
      occuper(false);
      if (!r) { dire(MOTS.panne, true); return; }
      if (r.ok !== true) { dire(r.text || r.error || MOTS.panne, true); return; }
      change = false; fermer(true); o.fini?.(r.text || '', null);
    }
    const corps = el('div', { class: 'se-corps' },
      el('label', { class: 'se-champ', for: 'se-nom' }, el('span', {}, MOTS.nom), champNom), renomme,
      el('div', { class: 'se-champ' }, el('h3', {}, MOTS.etapes), liste, vide),
      commandables.length
        ? el('div', { class: 'se-ajout', role: 'group', 'aria-label': MOTS.ajouter }, el('label', { class: 'se-champ', for: 'se-app' }, el('span', {}, MOTS.ajouter), choixApp), el('label', { class: 'se-champ', for: 'se-fait' }, el('span', {}, MOTS.fait), choixFait), boutonAjout)
        : el('p', { class: 'muted' }, MOTS.aucunAppareil),
      apercu, dit, el('div', { class: 'acts' }, supprimer, annuler, enregistrer));
    let depart = null;
    const d = el('dialog', { class: 'pf se', 'aria-labelledby': 'se-titre',
      onpointerdown: (e) => { depart = e.target; },
      onclick: (e) => { if (e.target === d && depart === d) fermer(); depart = null; } },
    el('div', { class: 'pf-in' }, el('div', { class: 'pf-tete' }, el('h2', { id: 'se-titre' }, sc ? MOTS.modifierTitre(sc.nom) : MOTS.nouvelle), el('button', { type: 'button', class: 'round pf-fermer', 'aria-label': MOTS.fermer, title: MOTS.fermer, onclick: () => fermer() }, icon('croix', 20))), corps));
    const rendre = () => { d.remove(); const b = o.ouvreur?.isConnected ? o.ouvreur : o.retrouver?.(); b?.focus({ preventScroll: true }); };
    // Fermer avec des changements non enregistrés : demandé d'abord.
    async function fermer(sur) {
      if (!sur && change && !occupe && !(await confirmBox(MOTS.quitterQ))) return;
      clearTimeout(tVerif); nVerif++;
      if (d.open) d.close(); rendre();
    }
    d.addEventListener('cancel', (e) => { e.preventDefault(); fermer(); });
    dessiner();
    document.body.append(d); d.showModal();
    champNom.focus();
    if (sc) verifier();
    return d;
  }
  window.OdinMaisonScenes = { MOTS, choixDe, ouvrir };
})();
