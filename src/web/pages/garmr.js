// Cerbère (identifiant interne garmr) dans l'interface : quatre onglets, sur une seule ligne.
// - « Bannis » : qui est banni, pourquoi, par qui (la prison, ou l'appli qui l'a demandé), jusqu'à quand, la récidive ;
//   « Débannir » (avec ton accord), et le formulaire « Bannir une adresse ».
// - « Prisons » : chaque prison prête (SSH, serveur web, WordPress, courrier, système, Odin), allumée ou éteinte, son
//   seuil, sa durée, et ses chiffres (échecs vus, en cours, bannis maintenant, au total) ; « Régler » et
//   « Éteindre » (avec ton accord) / « Allumer ».
// - « Listes » : « Ma liste », la sienne (ce que son Odin a vu, et ses ajouts) : ce qu'Odin propose (d'où, combien de
//   fois, quand, la dernière raison), « Accepter », « Ajouter » à la main, « Retirer », « Vider », « Bloquer » et
//   « Ne plus bloquer » (avec ton accord à chaque fois), et « ta liste a changé depuis le blocage : rebloquer ». Puis les
//   pays : le fichier des registres (téléchargé seulement à ta demande), « Bloquer ce pays ». La page dit en clair que
//   cela protège Odin lui-même, pas les autres appareils, et « Pas disponible sur cette machine » sans nftables.
// - « Réglages » : les seuils communs, la récidive, et la liste blanche (une adresse ou un réseau entier).
// Tout est lu par une action au propriétaire seul : quelqu'un d'autre garde la page générique, comme avant.
// Les adresses et les raisons viennent de dehors : toujours écrites comme du TEXTE.
(() => {
  'use strict';
  window.OdinPages = window.OdinPages || {};
  const el = (t, a = {}, ...kids) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(9)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  const post = async (action, input = {}, confirm = false) => {
    const fin = new AbortController(), minuteur = setTimeout(() => fin.abort(), action === 'telecharger_liste' ? 200_000 : 130_000);
    try {
      const res = await fetch('/api/valhalla/act', { method: 'POST', signal: fin.signal, headers: { 'content-type': 'application/json', 'x-odin': '1' }, body: JSON.stringify({ module: 'garmr', action, input, confirm }) });
      let j = {}; try { j = await res.json(); } catch { /* réponse vide */ }
      return { ...(j && typeof j === 'object' ? j : {}), statut: res.status };
    } catch (e) { return { ok: false, text: fin.signal.aborted ? 'Odin n\'a pas répondu à temps.' : String(e?.message ?? e), statut: 0 }; } finally { clearTimeout(minuteur); }
  };
  const ONGLETS = ['Bannis', 'Prisons', 'Listes', 'Réglages'];
  const K = { onglet: 'Bannis', t: null, l: null, m: null, occupe: false, choix: new Set() };

  const CSS = `
.ce{display:flex;flex-direction:column;gap:12px;margin:0 0 18px}
.ce-fr{margin:0;color:var(--muted);font-size:13.5px}
.ce-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}
.ce-tab{min-height:44px;padding:0 14px;border:0;border-bottom:3px solid transparent;background:none;color:var(--muted);font:600 14px var(--body,inherit);cursor:pointer;white-space:nowrap}
.ce-tab[aria-selected=true]{color:var(--ink);border-bottom-color:var(--accent)}
.ce-tab:focus-visible,.ce-btn:focus-visible,.ce input:focus-visible,.ce select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ce-c{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px;min-width:0}
.ce-c h3{margin:0 0 8px;font-size:15px}.ce-c p{margin:0 0 6px;font-size:13.5px}
.ce-m{color:var(--muted);font-size:13px}
.ce-sc{overflow-x:auto}
.ce-t{width:100%;border-collapse:collapse;font-size:13.5px}.ce-t th{text-align:left;font-weight:600;color:var(--muted);padding:6px;border-bottom:1px solid var(--line);white-space:nowrap}
.ce-t td{padding:6px;border-bottom:1px solid var(--line);vertical-align:middle}.ce-t td.n{font-variant-numeric:tabular-nums;text-align:right}.ce-t th.n{text-align:right}
.ce-t .ip{font-family:ui-monospace,monospace;white-space:nowrap}
.ce-btn{min-height:44px;min-width:44px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:600 13.5px var(--body,inherit);cursor:pointer}
.ce-btn.p{background:var(--ink);color:var(--bg);border-color:var(--ink)}.ce-btn.d{color:var(--bad)}.ce-btn:disabled{opacity:.55;cursor:default}
.ce-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ce-f{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.ce-f label{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted);min-width:0;flex:1 1 150px}
.ce-f input,.ce-f select{min-height:44px;padding:0 10px;border-radius:10px;border:1px solid var(--line);background:var(--field);color:var(--ink);font:14px var(--body,inherit);min-width:0;width:100%;box-sizing:border-box}
.ce-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
@media (max-width:480px){.ce-grid{grid-template-columns:1fr}}
.ce-pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--line)}
.ce-on{color:var(--good)}.ce-off{color:var(--muted)}.ce-bad{color:var(--bad)}
.ce-res{margin:0;padding:8px 12px;border-radius:10px;background:var(--field);font-size:13.5px;white-space:pre-wrap}.ce-res[data-ok=false]{color:var(--bad)}
@media (max-width:640px){.ce-t.pr thead{display:none}.ce-t.pr tr{display:grid;grid-template-columns:1fr 1fr;gap:2px 10px;padding:8px 0;border-bottom:1px solid var(--line)}.ce-t.pr td{border:0;padding:2px 0;text-align:left!important}.ce-t.pr td.l{grid-column:1/-1}.ce-t.pr td[data-l]::before{content:attr(data-l) ' : ';color:var(--muted);font-weight:400}}
.ce-prop{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
.ce-prop li{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line);border-radius:10px;padding:6px 10px}
.ce-prop label{display:flex;gap:10px;align-items:flex-start;flex:1;min-width:0;cursor:pointer;min-height:44px}
.ce-prop input[type=checkbox]{width:22px;height:22px;margin:11px 0 0;flex:none;accent-color:var(--accent)}
.ce-prop .q{min-width:0;overflow-wrap:anywhere;font-size:13px;padding-top:4px}
.ce-avert{margin:0;padding:8px 12px;border-radius:10px;border:1px solid var(--line);font-size:13px}
.ce-kv{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:13px;margin:6px 0}.ce-kv span{color:var(--muted)}.ce-kv b{font-weight:500;overflow-wrap:anywhere}
`;
  const css = () => { if (!document.getElementById('ce-css')) document.head.append(el('style', { id: 'ce-css' }, CSS)); };
  const date = (ms) => { const d = new Date(ms); return Number.isNaN(d.getTime()) ? '?' : d.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }); };
  const duree = (min) => (min >= 1440 ? `${Math.round(min / 1440)} j` : min >= 60 ? `${Math.round(min / 60)} h` : `${min} min`);
  const reseaux = (n) => `${n} réseau${n > 1 ? 'x' : ''}`;
  const ecartes = (o) => Object.entries(o ?? {}).map(([k, n]) => `${n} ${k}`).join(', ');

  async function relire() {
    const [t, l, m] = await Promise.all([post('tableau'), post('listes'), post('ma_liste')]);
    return { t, l, m };
  }

  window.OdinPages.garmr = async ({ host, quiet, reload }) => {
    if (!quiet) K.onglet = 'Bannis';
    const r = await relire();
    // Quelqu'un d'autre que le propriétaire (un membre qui a le droit sur Cerbère) : la page générique, comme avant.
    if (!r.t?.data) {
      if (r.t?.statut === 0 || r.t?.statut >= 500) { css(); host.append(el('div', { class: 'ce' }, el('section', { class: 'ce-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Lecture impossible'), el('p', {}, String(r.t?.text ?? r.t?.error ?? '').slice(0, 300) || 'Odin n\'a pas répondu.')))); return true; }
      return false;
    }
    css(); K.t = r.t.data; K.l = r.l?.data ?? null; K.m = r.m?.data ? r.m.data : { erreur: String(r.m?.text ?? r.m?.error ?? '').slice(0, 300) || 'Odin n\'a pas répondu.' };
    const root = el('div', { class: 'ce' }), msg = el('p', { class: 'ce-res', role: 'status', hidden: true }), corps = el('div', { role: 'tabpanel', id: 'ce-panneau', style: 'display:flex;flex-direction:column;gap:12px' });
    const dire = (t, ok = true) => { msg.hidden = !t; msg.textContent = t || ''; msg.setAttribute('data-ok', String(ok)); };
    const tabs = el('div', { class: 'ce-tabs', role: 'tablist', 'aria-label': 'Parties de Cerbère' });
    const choisir = (n, focus) => { K.onglet = n; dire(''); dessinerTabs(); dessiner(); if (focus) tabs.querySelector(`[data-o="${n}"]`)?.focus(); };
    function dessinerTabs() {
      tabs.replaceChildren(...ONGLETS.map((n, i) => el('button', { type: 'button', class: 'ce-tab', role: 'tab', 'data-o': n, 'aria-selected': String(n === K.onglet), 'aria-controls': 'ce-panneau', tabindex: n === K.onglet ? '0' : '-1', onclick: () => choisir(n),
        onkeydown: (e) => { const j = e.key === 'ArrowRight' ? (i + 1) % ONGLETS.length : e.key === 'ArrowLeft' ? (i + ONGLETS.length - 1) % ONGLETS.length : e.key === 'Home' ? 0 : e.key === 'End' ? ONGLETS.length - 1 : -1; if (j >= 0) { e.preventDefault(); choisir(ONGLETS[j], true); } } }, n)));
    }
    // Une action : un seul geste à la fois (un double appui ne lance pas deux fois) ; une action grave demande ton accord.
    async function agir(bouton, action, input, attente) {
      if (K.occupe) return; K.occupe = true;
      const texte = bouton?.textContent; if (bouton) { bouton.disabled = true; bouton.textContent = attente || '…'; bouton.setAttribute('aria-busy', 'true'); }
      // Annulé : la page ne bouge pas (ce qui est tapé ou choisi reste là).
      let fait = false;
      try {
        let x = await post(action, input);
        if (x.confirm) { if (!(await window.OdinDialog.confirm(x.confirm, { danger: true }))) { dire('Annulé : rien n\'a changé.'); return; } x = await post(action, input, true); }
        fait = true;
        const refuse = x.statut === 401 || x.statut === 403;
        dire(refuse ? `Refusé : ${String(x.error ?? x.text ?? '').slice(0, 300)}` : String(x.text ?? x.error ?? '').slice(0, 600), x.ok !== false && !refuse);
        // Toute la page d'Odin est relue (les chiffres du haut aussi) ; le message et le bouton qui avait le clavier restent.
        K.message = { t: msg.textContent, ok: msg.getAttribute('data-ok') !== 'false' }; K.focus = bouton ? bouton.getAttribute('aria-label') || texte : null;
      } finally { K.occupe = false; if (bouton?.isConnected) { bouton.disabled = false; bouton.textContent = texte; bouton.removeAttribute('aria-busy'); bouton.focus?.(); } if (fait) { if (reload) await reload(); else { const n = await relire(); if (n.t?.data) K.t = n.t.data; if (n.l?.data) K.l = n.l.data; if (n.m?.data) K.m = n.m.data; dessiner(); } } }
    }
    const bouton = (label, f, o = {}) => { const b = el('button', { type: 'button', class: `ce-btn${o.cls ? ` ${o.cls}` : ''}`, ...(o.attrs ?? {}) }, label); b.addEventListener('click', () => f(b)); return b; };
    const champ = (label, attrs) => el('label', {}, label, el('input', attrs));

    function ongletBannis() {
      const b = K.t.bannis ?? [];
      const ip = el('input', { name: 'ip', required: true, placeholder: '203.0.113.9', autocomplete: 'off', inputmode: 'decimal' }), raison = el('input', { name: 'raison', value: 'à la demande' }), minutes = el('input', { name: 'minutes', type: 'number', min: '1', value: '60' });
      return [
        el('section', { class: 'ce-c' }, el('h3', {}, `Bannis en ce moment (${b.length})`),
          b.length ? el('div', { class: 'ce-sc' }, el('table', { class: 'ce-t pr' }, el('thead', {}, el('tr', {}, ...['Adresse', 'Raison', 'Par', 'Jusqu\'à', 'Récidive', ''].map((h, i) => el('th', { class: i === 4 ? 'n' : null }, h)))),
            el('tbody', {}, ...b.map((x) => el('tr', {}, el('td', { class: 'ip l' }, x.ip), el('td', { class: 'l', 'data-l': 'Raison' }, x.reason), el('td', { 'data-l': 'Par' }, x.prisonNom ? `prison ${x.prisonNom}` : x.source), el('td', { 'data-l': "Jusqu'à" }, date(x.until)), el('td', { class: 'n', 'data-l': 'Récidive' }, String(x.count)),
              el('td', { class: 'l' }, bouton('Débannir', (bt) => agir(bt, 'debannir', { ip: x.ip }), { attrs: { 'aria-label': `Débannir ${x.ip}` } })))))))
            : el('p', { class: 'ce-m', 'data-etat': 'vide' }, 'Personne n\'est banni.')),
        el('section', { class: 'ce-c' }, el('h3', {}, 'Bannir une adresse'),
          el('form', { class: 'ce-f', onsubmit: (e) => { e.preventDefault(); agir(e.submitter, 'bannir', { ip: ip.value.trim(), raison: raison.value.trim() || 'à la demande', minutes: Number(minutes.value) || 60 }, 'Bannissement…'); } },
            el('label', {}, 'Adresse IP', ip), el('label', {}, 'Raison', raison), el('label', {}, 'Durée (minutes)', minutes), el('button', { type: 'submit', class: 'ce-btn p' }, 'Bannir')),
          el('p', { class: 'ce-m', style: 'margin-top:6px' }, `La durée est multipliée par ${K.t.reglages.facteur} à chaque récidive, ${K.t.reglages.maxJours} jours au plus. Jamais le réseau de la maison ni la liste blanche.`)),
      ];
    }
    function ongletPrisons() {
      const l = K.t.prisons ?? [];
      return [el('section', { class: 'ce-c' }, el('h3', {}, 'Prisons'), el('p', { class: 'ce-m' }, 'Chaque prison reconnaît un genre d\'attaque dans les journaux et bannit après son seuil.'),
        el('div', { class: 'ce-sc' }, el('table', { class: 'ce-t pr' }, el('thead', {}, el('tr', {}, ...['Prison', 'État', 'Seuil', 'Durée', 'Échecs vus', 'En cours', 'Bannis maintenant', 'Bannis au total', ''].map((h, i) => el('th', { class: i >= 4 && i <= 7 ? 'n' : null }, h)))),
          el('tbody', {}, ...l.map((p) => el('tr', { 'data-prison': p.id }, el('td', { class: 'l' }, el('b', {}, p.nom), el('div', { class: 'ce-m' }, p.quoi)), el('td', { 'data-l': 'État' }, el('span', { class: `ce-pill ${p.active ? 'ce-on' : 'ce-off'}` }, p.active ? 'Allumée' : 'Éteinte')),
            el('td', { 'data-l': 'Seuil' }, `${p.maxretry} échecs en ${p.findtime} min`), el('td', { 'data-l': 'Durée' }, duree(p.minutes)), el('td', { class: 'n', 'data-l': 'Échecs vus' }, String(p.echecs)), el('td', { class: 'n', 'data-l': 'En cours' }, String(p.echecsEnCours)), el('td', { class: 'n', 'data-l': 'Bannis maintenant' }, String(p.bannisMaintenant)), el('td', { class: 'n', 'data-l': 'Au total' }, String(p.bannis)),
            el('td', { class: 'l' }, el('div', { class: 'ce-row', style: 'flex-wrap:nowrap' }, bouton('Régler', () => { K.regler = K.regler === p.id ? '' : p.id; dessiner(); }, { attrs: { 'aria-expanded': String(K.regler === p.id), 'aria-label': `Régler la prison ${p.nom}` } }),
              bouton(p.active ? 'Éteindre' : 'Allumer', (bt) => agir(bt, 'regler', { prison: p.id, active: !p.active }), { cls: p.active ? 'd' : '', attrs: { 'aria-label': `${p.active ? 'Éteindre' : 'Allumer'} la prison ${p.nom}` } })))))))),
        K.regler && l.find((p) => p.id === K.regler) ? formPrison(l.find((p) => p.id === K.regler)) : null)];
    }
    function formPrison(p) {
      const a = el('input', { type: 'number', min: '1', max: '100', value: String(p.maxretry) }), b = el('input', { type: 'number', min: '1', max: '1440', value: String(p.findtime) }), c = el('input', { type: 'number', min: '1', value: String(p.minutes) });
      return el('form', { class: 'ce-f', style: 'margin-top:10px', 'aria-label': `Régler la prison ${p.nom}`, onsubmit: (e) => { e.preventDefault(); agir(e.submitter, 'regler', { prison: p.id, maxretry: Number(a.value), findtime: Number(b.value), minutes: Number(c.value) }, 'Enregistrement…'); } },
        el('label', {}, `${p.nom} : échecs avant de bannir`, a), el('label', {}, 'En combien de minutes', b), el('label', {}, 'Premier bannissement (minutes)', c), el('button', { type: 'submit', class: 'ce-btn p' }, 'Enregistrer'));
    }
    function ongletListes() {
      const L = K.l;
      if (!L) return [el('section', { class: 'ce-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Listes illisibles'), el('p', {}, 'Odin n\'a pas pu lire les listes. Réessaie dans un instant.'))];
      const dispo = L.disponible;
      const out = [el('p', { class: 'ce-fr' }, `${L.franchise}${L.sens ? ` ${L.sens}` : ''} Pour défaire : « Ne plus bloquer », ici.`)];
      if (!dispo) out.push(el('section', { class: 'ce-c', role: 'note', 'data-etat': 'indisponible' }, el('h3', {}, 'Pas disponible sur cette machine'), el('p', {}, 'Bloquer une liste demande le pare-feu nftables d\'un Odin sous Linux. Tu peux quand même tenir ta liste et télécharger le fichier des pays ; rien ne sera bloqué ici.')));
      out.push(maListe(dispo));
      const carte = (src) => {
        const inf = src.info;
        const lignes = el('div', { class: 'ce-kv' }, el('span', {}, 'Source'), el('b', {}, src.editeur), el('span', {}, 'Adresse'), el('b', {}, src.adresse), el('span', {}, 'Licence'), el('b', {}, src.licence),
          el('span', {}, 'Téléchargée'), el('b', {}, inf ? `le ${date(inf.date)} : ${reseaux(inf.reseaux)}${inf.pays ? ` dans ${inf.pays} pays` : ''}${inf.publiee ? ` (publiée le ${date(inf.publiee)})` : ''}${ecartes(inf.ecartees) ? ` ; écartés : ${ecartes(inf.ecartees)}` : ''}` : 'pas encore'));
        const btns = el('div', { class: 'ce-row' }, bouton(inf ? 'Mettre à jour' : 'Télécharger', (bt) => agir(bt, 'telecharger_liste', { liste: src.id }, 'Téléchargement…')));
        return el('section', { class: 'ce-c', 'data-liste': src.id }, el('h3', {}, src.nom), el('p', {}, src.quoi), lignes, btns, partiePays(src));
      };
      const partiePays = (src) => {
        const pays = L.pays ?? [], bl = (L.bloquees ?? []).filter((b) => b.id === 'pays');
        const blocs = bl.length ? el('ul', { style: 'margin:8px 0 0;padding-left:18px' }, ...bl.map((b) => el('li', { style: 'margin:4px 0' }, el('div', { class: 'ce-row' }, el('span', {}, `${b.nom} : ${reseaux(b.reseaux)} bloqué${b.reseaux > 1 ? 's' : ''} depuis le ${date(b.depuis)}`), bouton('Ne plus bloquer', (bt) => agir(bt, 'debloquer_liste', { liste: 'pays', pays: b.pays }), { attrs: { 'aria-label': `Ne plus bloquer ${b.nom}` } }))))) : null;
        if (!src.info || !pays.length || !dispo) return blocs;
        // Le pays choisi reste choisi quand la page se redessine.
        const sel = el('select', { 'aria-label': 'Pays à bloquer', onchange: (e) => { K.pays = e.target.value; } }, ...pays.filter((p) => !bl.some((b) => b.pays === p.code)).map((p) => el('option', { value: p.code, selected: p.code === K.pays }, `${p.nom} (${p.code}) · ${p.reseaux} réseau${p.reseaux > 1 ? 'x' : ''}`)));
        // Le choix prend toute la ligne (au téléphone, le nom du pays et son nombre de réseaux ne sont pas coupés).
        return [el('form', { class: 'ce-f', style: 'margin-top:10px', onsubmit: (e) => { e.preventDefault(); if (sel.value) agir(e.submitter, 'bloquer_liste', { liste: 'pays', pays: sel.value }); } }, el('label', { style: 'flex:1 1 100%' }, 'Bloquer tout un pays', sel), el('button', { type: 'submit', class: 'ce-btn p' }, 'Bloquer ce pays')), blocs];
      };
      out.push(el('div', { class: 'ce-grid' }, ...(L.sources ?? []).map(carte)));
      return out;
    }
    // « Ma liste » : la sienne. Odin propose (cases à cocher), lui décide ; ajouter à la main, retirer, vider, bloquer.
    function maListe(dispo) {
      const M = K.m;
      if (!M || M.erreur) return el('section', { class: 'ce-c', role: 'alert', 'data-etat': 'erreur', 'data-liste': 'mienne' }, el('h3', {}, 'Ma liste illisible'), el('p', {}, M?.erreur || 'Odin n\'a pas pu lire ta liste. Réessaie dans un instant.'));
      const entrees = M.entrees ?? [], props = M.propositions ?? [], b = M.bloquee;
      for (const ip of [...K.choix]) if (!props.some((p) => p.ip === ip)) K.choix.delete(ip);
      const quand = (iso) => (iso ? date(Date.parse(iso)) : 'date pas notée');
      const tete = el('h3', {}, 'Ma liste', ' ', b ? el('span', { class: 'ce-pill ce-bad' }, 'Bloquée') : el('span', { class: 'ce-pill ce-off' }, 'Pas bloquée'));
      const resume = el('p', { class: 'ce-m' }, `${M.adresses} adresse${M.adresses > 1 ? 's' : ''} et ${reseaux(M.reseaux)} dans ta liste${b ? `, bloquée depuis le ${date(b.depuis)}` : ''}.`);
      const parts = [tete, el('p', {}, M.franchise), resume];
      if (M.change) parts.push(el('p', { class: 'ce-avert ce-bad', role: 'status', 'data-etat': 'change' }, 'Ta liste a changé depuis le blocage : le pare-feu bloque encore l\'ancienne. Rebloquer pour l\'appliquer.'));
      const btns = el('div', { class: 'ce-row' });
      if (dispo && entrees.length) btns.append(bouton(b ? (M.change ? 'Rebloquer' : 'Bloquer de nouveau') : 'Bloquer ma liste', (bt) => agir(bt, 'bloquer_liste', { liste: 'mienne' }), { cls: 'p' }));
      if (b) btns.append(bouton('Ne plus bloquer', (bt) => agir(bt, 'debloquer_liste', { liste: 'mienne' }), { attrs: { 'aria-label': 'Ne plus bloquer ma liste' } }));
      if (entrees.length) btns.append(bouton('Vider', (bt) => agir(bt, 'ma_liste_vider', {}), { cls: 'd', attrs: { 'aria-label': 'Vider ma liste' } }));
      if (btns.childNodes.length) parts.push(btns);
      // Ce qu'Odin propose.
      const propos = el('div', { 'data-partie': 'propositions' }, el('h3', { style: 'margin-top:10px' }, `Ce que ton Odin propose (${props.length + (M.enPlus || 0)})`), el('p', { class: 'ce-m' }, M.imite));
      if (!props.length) propos.append(el('p', { class: 'ce-m', 'data-etat': 'vide' }, 'Odin n\'a encore rien vu : aucune adresse bannie plusieurs fois par Cerbère, prise par un piège de Sirènes ou signalée par une alerte d\'Ariane.'));
      else {
        const accepter = bouton(`Accepter la sélection (${K.choix.size})`, (bt) => { if (K.choix.size) agir(bt, 'ma_liste_accepter', { adresses: [...K.choix].join(',') }, 'Ajout…'); }, { cls: 'p', attrs: { 'data-b': 'accepter' } });
        accepter.disabled = !K.choix.size;
        const maj = () => { accepter.textContent = `Accepter la sélection (${K.choix.size})`; accepter.disabled = !K.choix.size; };
        propos.append(el('ul', { class: 'ce-prop' }, ...props.map((p) => {
          const c = el('input', { type: 'checkbox', checked: K.choix.has(p.ip), 'aria-label': `Choisir ${p.ip}`, onchange: (e) => { if (e.target.checked) K.choix.add(p.ip); else K.choix.delete(p.ip); maj(); } });
          return el('li', { 'data-ip': p.ip }, el('label', {}, c, el('span', { class: 'q' }, el('b', { class: 'ip' }, p.ip), ...p.vues.map((v) => el('div', { class: 'ce-m' }, `${v.nom} · ${v.n} fois · ${quand(v.dernier)}${v.raison ? ` · ${v.raison}` : ''}`)))));
        })), el('div', { class: 'ce-row', style: 'margin-top:8px' }, accepter, bouton('Tout cocher', () => { for (const p of props) K.choix.add(p.ip); dessiner(); })));
        if (M.enPlus) propos.append(el('p', { class: 'ce-m' }, `Et ${M.enPlus} de plus, plus anciennes : accepte d'abord celles-ci.`));
      }
      for (const n of M.notes ?? []) propos.append(el('p', { class: 'ce-m' }, n));
      parts.push(propos);
      // Sa liste, et l'ajout à la main.
      const ajout = el('input', { placeholder: '203.0.113.9 ou 203.0.113.0/24', autocomplete: 'off', value: K.ajout || '', oninput: (e) => { K.ajout = e.target.value; } });
      parts.push(el('h3', { style: 'margin-top:10px' }, `Dans ta liste (${entrees.length})`),
        entrees.length ? el('ul', { class: 'ce-prop' }, ...entrees.map((e) => el('li', { 'data-v': e.v }, el('span', { class: 'q', style: 'flex:1' }, el('b', { class: 'ip' }, e.v), el('div', { class: 'ce-m' }, `${(e.origines ?? []).join(', ')} · le ${date(e.ajoute)}${e.n ? ` · vue ${e.n} fois` : ''}${e.raison ? ` · ${e.raison}` : ''}`)), bouton('Retirer', (bt) => agir(bt, 'ma_liste_retirer', { entree: e.v }), { attrs: { 'aria-label': `Retirer ${e.v} de ma liste` } }))))
          : el('p', { class: 'ce-m', 'data-etat': 'vide' }, 'Ta liste est vide : accepte ce qu\'Odin propose, ou ajoute une adresse.'),
        el('form', { class: 'ce-f', style: 'margin-top:8px', onsubmit: (e) => { e.preventDefault(); const v = ajout.value.trim(); if (v) { K.ajout = ''; agir(e.submitter, 'ma_liste_ajouter', { entree: v }, 'Ajout…'); } } }, el('label', {}, 'Ajouter une adresse ou un réseau', ajout), el('button', { type: 'submit', class: 'ce-btn' }, 'Ajouter')),
        el('p', { class: 'ce-m', style: 'margin-top:6px' }, `${M.protege} ${M.sens} Jamais le réseau de la maison, la machine d'Odin, la box, le serveur de noms, l'adresse d'où tu es connecté ni ta liste blanche.`));
      return el('section', { class: 'ce-c', 'data-liste': 'mienne' }, ...parts);
    }
    function ongletReglages() {
      const g = K.t.reglages, allow = K.t.allow ?? [];
      const ins = { maxretry: el('input', { type: 'number', min: '1', max: '100', value: String(g.maxretry) }), findtime: el('input', { type: 'number', min: '1', max: '1440', value: String(g.findtime) }), minutes: el('input', { type: 'number', min: '1', value: String(g.minutes) }), facteur: el('input', { type: 'number', min: '1', max: '10', value: String(g.facteur) }), maxJours: el('input', { type: 'number', min: '1', max: '365', value: String(g.maxJours) }) };
      const ajout = el('input', { placeholder: '203.0.113.9 ou 203.0.113.0/24', autocomplete: 'off' });
      return [
        el('section', { class: 'ce-c' }, el('h3', {}, 'Réglages communs'), el('p', { class: 'ce-m' }, 'Pour toutes les prisons qui n\'ont pas de réglage à elles.'),
          el('form', { class: 'ce-f', onsubmit: (e) => { e.preventDefault(); agir(e.submitter, 'regler', Object.fromEntries(Object.entries(ins).map(([k, i]) => [k, Number(i.value)])), 'Enregistrement…'); } },
            el('label', {}, 'Échecs avant de bannir', ins.maxretry), el('label', {}, 'En combien de minutes', ins.findtime), el('label', {}, 'Premier bannissement (minutes)', ins.minutes), el('label', {}, 'Multiplié à chaque récidive par', ins.facteur), el('label', {}, 'Au plus (jours)', ins.maxJours), el('button', { type: 'submit', class: 'ce-btn p' }, 'Enregistrer'))),
        el('section', { class: 'ce-c' }, el('h3', {}, `Liste blanche (${allow.length})`), el('p', { class: 'ce-m' }, 'Jamais bannies, et jamais bloquées par une liste. Le réseau de la maison l\'est toujours.'),
          allow.length ? el('ul', { style: 'margin:0 0 8px;padding-left:18px' }, ...allow.map((a) => el('li', { style: 'margin:4px 0' }, el('div', { class: 'ce-row' }, el('span', { class: 'ip' }, a), bouton('Retirer', (bt) => agir(bt, 'ne_plus_proteger', { ip: a }), { attrs: { 'aria-label': `Retirer ${a} de la liste blanche` } }))))) : el('p', { class: 'ce-m', 'data-etat': 'vide' }, 'Aucune adresse.'),
          el('form', { class: 'ce-f', onsubmit: (e) => { e.preventDefault(); if (ajout.value.trim()) agir(e.submitter, 'proteger', { ip: ajout.value.trim() }, 'Ajout…'); } }, el('label', {}, 'Adresse ou réseau à protéger', ajout), el('button', { type: 'submit', class: 'ce-btn' }, 'Protéger'))),
      ];
    }
    function dessiner() {
      // Le clavier reste sur le même bouton (par son texte) après un redessin.
      const f = root.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || document.activeElement.textContent : null;
      corps.setAttribute('aria-label', K.onglet);
      corps.replaceChildren(...(K.onglet === 'Prisons' ? ongletPrisons() : K.onglet === 'Listes' ? ongletListes() : K.onglet === 'Réglages' ? ongletReglages() : ongletBannis()).filter(Boolean));
      if (f && !root.contains(document.activeElement)) [...corps.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent) === f)?.focus();
    }
    dessinerTabs(); dessiner();
    if (quiet && K.message) { dire(K.message.t, K.message.ok); K.message = null; }
    if (quiet && K.focus) { const f = K.focus; K.focus = null; setTimeout(() => [...root.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent) === f)?.focus(), 0); }
    root.append(tabs, msg, corps); host.append(root);
    return true;
  };
})();
