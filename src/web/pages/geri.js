// Méduse (identifiant interne geri) dans l'interface : la console de sécurité, cinq onglets sur une seule ligne.
// - « Alertes » : les alertes de Méduse (adresse malveillante, port de pirate) et d'Ariane (règles, anomalies), sur 1 h,
//   24 h (par défaut) ou 7 jours, groupées par titre (un groupe s'ouvre) ou une par une. Pour chacune : « Acquitter »
//   (Méduse), « Bannir » (avec ton accord : Méduse par Cerbère, ou Ariane par son propre bouton), « Débannir » quand
//   l'adresse est bannie en ce moment (relu chez Cerbère, avec la même question que chez lui), « Détail » : le paquet
//   (Ariane), la machine et l'historique de l'adresse, « Ouvrir une enquête » ou « Ajouter à l'enquête ».
// - « Enquêtes » : ouvertes d'abord ; une enquête : statut, gravité, commentaires, alertes jointes, adresses, historique.
// - « Connexions » : qui parle à qui en ce moment, et « Analyser une adresse, un poste ou un lien ».
// - « Journal » : les destinations vues, par programme.
// - « Détections » : d'où viennent les alertes (listes d'adresses de Méduse, règles de comportement, règles d'Ariane).
// Tout est lu par une action au propriétaire seul : quelqu'un d'autre garde la page générique, comme avant.
// Les adresses, programmes et messages viennent de dehors (souvent d'un attaquant) : toujours écrits comme du TEXTE.
(() => {
  'use strict';
  window.OdinPages = window.OdinPages || {};
  const el = (t, a = {}, ...kids) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(9)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  const post = async (action, input = {}, confirm = false, module = 'geri') => {
    const fin = new AbortController(), minuteur = setTimeout(() => fin.abort(), action === 'analyser' ? 70_000 : 40_000);
    try {
      const res = await fetch('/api/valhalla/act', { method: 'POST', signal: fin.signal, headers: { 'content-type': 'application/json', 'x-odin': '1' }, body: JSON.stringify({ module, action, input, confirm }) });
      let j = {}; try { j = await res.json(); } catch { /* réponse vide */ }
      return { ...(j && typeof j === 'object' ? j : {}), statut: res.status };
    } catch (e) { return { ok: false, text: fin.signal.aborted ? 'Odin n\'a pas répondu à temps.' : String(e?.message ?? e), statut: 0 }; } finally { clearTimeout(minuteur); }
  };
  const ONGLETS = ['Alertes', 'Enquêtes', 'Connexions', 'Journal', 'Détections'];
  const K = { onglet: 'Alertes', heures: 24, acq: false, groupes: true, ouverts: new Set(), detail: '', det: {}, a: null, e: null, enq: null, filtre: 'pas fermées', sousOnglet: 'Commentaires', occupe: false };

  const CSS = `
.me{display:flex;flex-direction:column;gap:12px;margin:0 0 18px}
.me-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}
.me-tab{min-height:44px;padding:0 14px;border:0;border-bottom:3px solid transparent;background:none;color:var(--muted);font:600 14px var(--body,inherit);cursor:pointer;white-space:nowrap}
.me-tab[aria-selected=true]{color:var(--ink);border-bottom-color:var(--accent)}
.me-tab:focus-visible,.me-btn:focus-visible,.me input:focus-visible,.me select:focus-visible,.me textarea:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.me-c{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px;min-width:0}
.me-c h3{margin:0 0 8px;font-size:15px}.me-c h4{margin:10px 0 6px;font-size:14px}.me-c p{margin:0 0 6px;font-size:13.5px}
.me-m{color:var(--muted);font-size:13px}
.me-btn{min-height:44px;min-width:44px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:600 13.5px var(--body,inherit);cursor:pointer}
.me-btn.p{background:var(--ink);color:var(--bg);border-color:var(--ink)}.me-btn.d{color:var(--bad)}.me-btn:disabled{opacity:.55;cursor:default}
.me-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.me-f{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.me-f label{display:flex;flex-direction:column;gap:4px;font-size:12.5px;color:var(--muted);min-width:0;flex:1 1 150px}
.me-f label.ck{flex-direction:row;align-items:center;gap:8px;min-height:44px;flex:0 1 auto;font-size:13.5px;color:var(--ink)}
.me-f input:not([type=checkbox]),.me-f select,.me-f textarea{min-height:44px;padding:0 10px;border-radius:10px;border:1px solid var(--line);background:var(--field);color:var(--ink);font:14px var(--body,inherit);min-width:0;width:100%;box-sizing:border-box}
.me-f textarea{padding:8px 10px;min-height:80px;resize:vertical}
.me input[type=checkbox]{width:22px;height:22px;accent-color:var(--accent)}
.me-pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--line);white-space:nowrap}
.me-critique{color:var(--bad);border-color:var(--bad)}.me-haute{color:var(--warn,var(--bad))}.me-moyenne{color:var(--muted)}
.me-res{margin:0;padding:8px 12px;border-radius:10px;background:var(--field);font-size:13.5px;white-space:pre-wrap;overflow-wrap:anywhere}.me-res[data-ok=false]{color:var(--bad)}
.me-l{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.me-l>li{border:1px solid var(--line);border-radius:12px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;min-width:0}
.me-l .t{font-weight:600;overflow-wrap:anywhere}
.me-ip{font-family:ui-monospace,monospace;overflow-wrap:anywhere}
.me-g{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;width:100%;min-height:44px;background:none;border:0;padding:0;color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.me-det{border-top:1px dashed var(--line);padding-top:8px;display:flex;flex-direction:column;gap:8px}
.me-kv{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:13px}.me-kv span{color:var(--muted)}.me-kv b{font-weight:500;overflow-wrap:anywhere}
.me-pre{margin:0;padding:8px;border-radius:10px;background:var(--field);font:12px ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto}
.me-sc{overflow-x:auto}
.me-t{width:100%;border-collapse:collapse;font-size:13.5px}.me-t th{text-align:left;font-weight:600;color:var(--muted);padding:6px;border-bottom:1px solid var(--line);white-space:nowrap}
.me-t td{padding:6px;border-bottom:1px solid var(--line);vertical-align:middle;overflow-wrap:anywhere}.me-t td.n,.me-t th.n{text-align:right;font-variant-numeric:tabular-nums}
.me-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:12px}
@media (max-width:760px){.me-grid{grid-template-columns:1fr}}
@media (max-width:480px){.me-tabs{gap:0}.me-tab{flex:1 1 auto;padding:0 6px;font-size:12.5px}}
@media (max-width:640px){.me-t.pr thead{display:none}.me-t.pr tr{display:grid;grid-template-columns:1fr 1fr;gap:2px 10px;padding:8px 0;border-bottom:1px solid var(--line)}.me-t.pr td{border:0;padding:2px 0;text-align:left!important}.me-t.pr td.l{grid-column:1/-1}.me-t.pr td[data-l]::before{content:attr(data-l) ' : ';color:var(--muted);font-weight:400}}
`;
  const css = () => { if (!document.getElementById('me-css')) document.head.append(el('style', { id: 'me-css' }, CSS)); };
  const date = (ms) => { const d = new Date(typeof ms === 'string' ? Date.parse(ms) : ms); return Number.isNaN(d.getTime()) || !ms ? '?' : d.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }); };
  // L'âge des listes, d'après l'heure d'Odin (pas celle de l'appareil qui regarde).
  const age = (at, maintenant) => { const m = Math.round((Number(maintenant) - Number(at)) / 60_000); if (!Number.isFinite(m) || m < 0) return 'heure à vérifier'; return m < 60 ? `il y a ${m} min` : m < 2880 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} jours`; };
  const niveau = (n) => el('span', { class: `me-pill me-${n}` }, n);
  const erreurDe = (x) => String(x?.text ?? x?.error ?? '').slice(0, 300) || 'Odin n\'a pas répondu.';

  window.OdinPages.geri = async ({ host, quiet }) => {
    if (!quiet) { K.onglet = 'Alertes'; K.detail = ''; K.det = {}; K.ancre = null; }
    const a = await post('alertes', { heures: K.heures, acquittees: K.acq });
    // Quelqu'un d'autre que le propriétaire (un membre qui a le droit sur Méduse) : la page générique, comme avant.
    if (!a?.data) {
      if (a?.statut === 0 || a?.statut >= 500) { css(); host.append(el('div', { class: 'me' }, el('section', { class: 'me-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Lecture impossible'), el('p', {}, erreurDe(a))))); return true; }
      return false;
    }
    css(); K.a = a.data;
    const root = el('div', { class: 'me' }), msg = el('p', { class: 'me-res', role: 'status', hidden: true }), corps = el('div', { role: 'tabpanel', id: 'me-panneau', style: 'display:flex;flex-direction:column;gap:12px' });
    const dire = (t, ok = true) => { msg.hidden = !t; msg.textContent = t || ''; msg.setAttribute('data-ok', String(ok)); };
    const tabs = el('div', { class: 'me-tabs', role: 'tablist', 'aria-label': 'Parties de Méduse' });
    // Le message d'un geste s'affiche PRÈS du geste (au téléphone, le haut de la page est hors de vue) : dans la ligne de
    // l'alerte, ou juste après le bouton ou le formulaire ; sinon, en haut. Il suit les redessins.
    function placerMsg() {
      const a = K.ancre; let lieu = null;
      if (a?.ref) lieu = [...corps.querySelectorAll('[data-ref]')].find((n) => n.getAttribute('data-ref') === a.ref) ?? null;
      if (lieu) { if (msg.parentNode !== lieu) lieu.append(msg); return; }
      const b = a?.label ? [...corps.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') || x.textContent) === a.label) : null;
      const pres = b?.closest('form, .me-row, .me-c');
      if (pres) { if (pres.nextSibling !== msg) pres.after(msg); return; }
      if (tabs.parentNode && tabs.nextSibling !== msg) tabs.after(msg);
    }
    const choisir = async (n, focus) => { K.onglet = n; K.ancre = null; dire(''); dessinerTabs(); await charger(); dessiner(); if (focus) tabs.querySelector(`[data-o="${n}"]`)?.focus(); };
    function dessinerTabs() {
      tabs.replaceChildren(...ONGLETS.map((n, i) => el('button', { type: 'button', class: 'me-tab', role: 'tab', 'data-o': n, 'aria-selected': String(n === K.onglet), 'aria-controls': 'me-panneau', tabindex: n === K.onglet ? '0' : '-1', onclick: () => choisir(n),
        onkeydown: (e) => { const j = e.key === 'ArrowRight' ? (i + 1) % ONGLETS.length : e.key === 'ArrowLeft' ? (i + ONGLETS.length - 1) % ONGLETS.length : e.key === 'Home' ? 0 : e.key === 'End' ? ONGLETS.length - 1 : -1; if (j >= 0) { e.preventDefault(); choisir(ONGLETS[j], true); } } }, n)));
    }
    // Ce que l'onglet ouvert a besoin de lire (une seule lecture à la fois).
    async function charger(dejaLues) {
      corps.setAttribute('aria-busy', 'true');
      try {
        if (K.onglet === 'Alertes' && !dejaLues) { const x = await post('alertes', { heures: K.heures, acquittees: K.acq }); if (x.data) K.a = x.data; else K.a = { erreur: erreurDe(x) }; }
        if (K.onglet === 'Alertes' || K.onglet === 'Enquêtes') { const x = await post('enquetes', K.enq ? { id: K.enq } : {}); K.e = x.data ?? { erreur: erreurDe(x) }; if (K.enq && !x.data?.enquete) K.enq = null; }
        if (K.onglet === 'Connexions') { const x = await post('connexions'); K.c = Array.isArray(x.data) ? x.data : { erreur: erreurDe(x) }; }
        if (K.onglet === 'Journal') { const x = await post('journal'); K.j = Array.isArray(x.data) ? x.data : { erreur: erreurDe(x) }; }
        if (K.onglet === 'Détections') { const x = await post('detections'); K.d = x.data ?? { erreur: erreurDe(x) }; }
      } finally { corps.removeAttribute('aria-busy'); }
    }
    // Un geste : un seul à la fois (un double appui ne lance pas deux fois) ; un geste grave demande ton accord.
    async function agir(bouton, action, input, attente, module = 'geri') {
      if (K.occupe) return; K.occupe = true;
      const texte = bouton?.textContent;
      K.ancre = { ref: bouton?.closest('[data-ref]')?.getAttribute('data-ref') ?? null, label: bouton ? bouton.getAttribute('aria-label') || texte : null };
      if (bouton) { bouton.disabled = true; bouton.textContent = attente || '…'; bouton.setAttribute('aria-busy', 'true'); }
      let fait = false, x = {};
      try {
        x = await post(action, input, false, module);
        if (x.confirm) { if (!(await window.OdinDialog.confirm(x.confirm, { danger: true }))) { dire('Annulé : rien n\'a changé.'); return x; } x = await post(action, input, true, module); }
        fait = true;
        const refuse = x.statut === 401 || x.statut === 403;
        dire(refuse ? `Refusé : ${erreurDe(x)}` : String(x.text ?? x.error ?? '').slice(0, 600), x.ok !== false && !refuse);
      } finally {
        K.occupe = false;
        if (bouton?.isConnected) { bouton.disabled = false; bouton.textContent = texte; bouton.removeAttribute('aria-busy'); }
        if (fait) { const f = bouton ? bouton.getAttribute('aria-label') || texte : null; await charger(); dessiner(); if (f) [...corps.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent) === f)?.focus(); }
        else placerMsg();
        if (!msg.hidden && msg.isConnected) msg.scrollIntoView({ block: 'nearest' });
      }
      return x;
    }
    // Une lecture pour le détail d'une alerte (paquet, machine) : rangée, puis le détail est redessiné.
    async function lire(bouton, cle, action, input, module = 'geri') {
      if (bouton) { bouton.disabled = true; bouton.setAttribute('aria-busy', 'true'); }
      const x = await post(action, input, false, module);
      K.det[cle] = x; if (bouton?.isConnected) { bouton.disabled = false; bouton.removeAttribute('aria-busy'); }
      dessiner();
    }
    const bouton = (label, f, o = {}) => { const b = el('button', { type: 'button', class: `me-btn${o.cls ? ` ${o.cls}` : ''}`, ...(o.attrs ?? {}) }, label); b.addEventListener('click', () => f(b)); return b; };
    const ouvertes = () => (K.e?.liste ?? []).filter((x) => x.statut !== 'fermée');

    // ---------- Alertes ----------
    function ongletAlertes() {
      if (K.a?.erreur) return [el('section', { class: 'me-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Alertes illisibles'), el('p', {}, K.a.erreur))];
      const l = K.a.lignes ?? [];
      const per = el('select', { 'aria-label': 'Période', onchange: async (e) => { K.heures = Number(e.target.value); await charger(); dessiner(); } }, ...[[1, '1 heure'], [24, '24 heures'], [168, '7 jours']].map(([v, t]) => el('option', { value: String(v), selected: v === K.heures }, t)));
      const acq = el('input', { type: 'checkbox', checked: K.acq, onchange: async (e) => { K.acq = e.target.checked; await charger(); dessiner(); } });
      const grp = el('input', { type: 'checkbox', checked: K.groupes, onchange: (e) => { K.groupes = e.target.checked; dessiner(); } });
      const barre = el('section', { class: 'me-c' }, el('div', { class: 'me-f' }, el('label', {}, 'Période', per), el('label', { class: 'ck' }, grp, 'Grouper par titre'), el('label', { class: 'ck' }, acq, 'Montrer les acquittées'),
        bouton('Relire', async (b) => { b.disabled = true; await charger(); dessiner(); }, { attrs: { 'aria-label': 'Relire les alertes' } })),
        K.a.ariane ? el('p', { class: 'me-m', style: 'margin-top:6px' }, `Ariane n'a pas répondu : ${K.a.ariane}`) : null,
        K.a.abime ? el('p', { class: 'me-res', role: 'alert', 'data-ok': 'false', 'data-etat': 'abime', style: 'margin-top:6px' }, K.a.abime) : null);
      if (!l.length) return [barre, el('section', { class: 'me-c', 'data-etat': 'vide' }, el('p', {}, `Aucune alerte sur ${K.heures === 1 ? 'la dernière heure' : K.heures === 24 ? 'les dernières 24 heures' : 'les 7 derniers jours'}.`), el('p', { class: 'me-m' }, 'Méduse surveille les connexions de la machine d\'Odin ; Ariane, les paquets qu\'elle lit (règles et anomalies).'))];
      if (!K.groupes) return [barre, el('section', { class: 'me-c' }, el('h3', {}, `${l.length} alerte${l.length > 1 ? 's' : ''}`), el('ul', { class: 'me-l' }, ...l.slice(0, 300).map(ligne)))];
      const g = new Map(); for (const x of l) { const k = `${x.source}|${x.titre}`; const y = g.get(k) ?? { k, titre: x.titre, source: x.source, niveau: x.niveau, n: 0, dernier: 0, lignes: [] }; y.n += x.n || 1; if (x.at > y.dernier) y.dernier = x.at; y.lignes.push(x); g.set(k, y); }
      const groupes = [...g.values()].sort((p, q) => q.dernier - p.dernier);
      return [barre, el('section', { class: 'me-c' }, el('h3', {}, `${l.length} alerte${l.length > 1 ? 's' : ''} en ${groupes.length} groupe${groupes.length > 1 ? 's' : ''}`), el('ul', { class: 'me-l' }, ...groupes.slice(0, 200).map((y) => {
        const ouvert = K.ouverts.has(y.k);
        return el('li', { 'data-groupe': y.titre }, el('button', { type: 'button', class: 'me-g', 'aria-expanded': String(ouvert), 'aria-label': `${ouvert ? 'Fermer' : 'Ouvrir'} le groupe ${y.titre}`, onclick: () => { if (ouvert) K.ouverts.delete(y.k); else K.ouverts.add(y.k); dessiner(); } },
          el('span', { class: 't' }, y.titre), el('span', { class: 'me-row' }, niveau(y.niveau), el('span', { class: 'me-pill' }, y.source), el('span', { class: 'me-m' }, `${y.n} fois · ${date(y.dernier)}`))),
        ouvert ? el('ul', { class: 'me-l' }, ...y.lignes.slice(0, 100).map(ligne)) : null);
      })))];
    }
    function ligne(x) {
      const ouvert = K.detail === x.ref;
      const qui = x.source === 'Méduse' ? `${x.prog} → ${x.dst}:${x.port}` : `${x.src || '?'} → ${x.dst || '?'}${x.port ? `:${x.port}` : ''}`;
      const btns = el('div', { class: 'me-row' },
        bouton(ouvert ? 'Fermer le détail' : 'Détail', () => { K.detail = ouvert ? '' : x.ref; dessiner(); }, { attrs: { 'aria-expanded': String(ouvert), 'aria-label': `${ouvert ? 'Fermer le détail' : 'Détail'} de ${x.ref}` } }),
        x.source === 'Méduse' ? bouton(x.vu ? 'Remontrer' : 'Acquitter', (b) => agir(b, 'acquitter', { detection: Number(x.ref.slice(2)), vu: !x.vu }), { attrs: { 'aria-label': `${x.vu ? 'Remontrer' : 'Acquitter'} ${x.ref}` } }) : null,
        x.bannir && !x.banni ? bouton(`Bannir ${x.bannir}`, (b) => (x.source === 'Méduse' ? agir(b, 'bannir', { detection: Number(x.ref.slice(2)) }, 'Bannissement…') : agir(b, 'bannir', { alerte: Number(x.ref.slice(2)) }, 'Bannissement…', 'ran')), { cls: 'd', attrs: { 'aria-label': `Bannir ${x.bannir} (${x.ref})` } }) : null,
        // Bannie en ce moment (relu chez Cerbère) : « Débannir » défait en un geste, avec la même question que dans Cerbère.
        x.source === 'Méduse' && x.debannir ? bouton(`Débannir ${x.debannir}`, (b) => agir(b, 'debannir', { detection: Number(x.ref.slice(2)) }, 'Débannissement…'), { attrs: { 'aria-label': `Débannir ${x.debannir} (${x.ref})` } }) : null,
        x.banni ? el('span', { class: 'me-pill me-critique', 'data-etat-ban': 'bannie' }, x.jusqua ? `bannie jusqu'au ${date(x.jusqua)}` : 'bannie par Cerbère') : null,
        x.etat === 'débannie' ? el('span', { class: 'me-pill', 'data-etat-ban': 'débannie' }, 'débannie') : null,
        x.etat === 'fini' ? el('span', { class: 'me-pill', 'data-etat-ban': 'fini' }, 'bannissement fini') : null);
      return el('li', { 'data-ref': x.ref },
        el('div', { class: 'me-row', style: 'justify-content:space-between' }, el('span', { class: 't' }, x.titre), el('span', { class: 'me-row' }, niveau(x.niveau), el('span', { class: 'me-pill' }, x.source))),
        el('div', { class: 'me-m' }, el('span', { class: 'me-ip' }, qui), ` · ${x.n > 1 ? `${x.n} fois, ` : ''}${date(x.at)}${x.vu ? ' · acquittée' : ''}`),
        x.etat === 'pas bannie' && x.pasBannie ? el('div', { class: 'me-m', 'data-etat-ban': 'pas bannie' }, `Pas bannie : ${x.pasBannie}`) : null,
        btns, ouvert ? detail(x) : null);
    }
    function detail(x) {
      const ips = [...new Set([x.src, x.dst].filter((a) => a && /^[0-9a-fA-F:.]+$/.test(a)))];
      const parts = [];
      if (x.paquet) {
        const p = K.det[`p:${x.paquet}`];
        parts.push(el('div', {}, bouton(`Voir le paquet n° ${x.paquet}`, (b) => lire(b, `p:${x.paquet}`, 'paquet', { id: x.paquet }, 'ran'), { attrs: { 'aria-label': `Voir le paquet n° ${x.paquet}` } }),
          p ? (p.ok === false || !p.text ? el('p', { class: 'me-res', 'data-ok': 'false' }, erreurDe(p)) : el('pre', { class: 'me-pre', 'data-partie': 'paquet' }, String(p.text).replace(/\*\*/g, '').slice(0, 8000))) : null,
          el('p', { class: 'me-m', style: 'margin-top:4px' }, 'Les mots de passe et témoins sont masqués. La conversation entière se suit dans Ariane.')));
      }
      for (const ip of ips) {
        const h = K.det[`h:${ip}`];
        parts.push(el('div', {}, bouton(`Machine et historique de ${ip}`, (b) => lire(b, `h:${ip}`, 'pivot', { ip }), { attrs: { 'aria-label': `Machine et historique de ${ip}` } }), h ? historique(h) : null));
      }
      // Escalader : une enquête neuve, ou une enquête qui existe.
      const ouv = ouvertes();
      const sel = el('select', { 'aria-label': 'Enquête où ajouter cette alerte' }, ...ouv.map((e) => el('option', { value: String(e.id) }, `n° ${e.id} · ${e.titre}`)));
      parts.push(el('div', { class: 'me-row' },
        bouton('Ouvrir une enquête', async (b) => { const t = await window.OdinDialog.prompt('Titre de l\'enquête', x.titre.slice(0, 140)); if (t == null || !String(t).trim()) return; const r = await agir(b, 'enquete_ouvrir', { titre: String(t), gravite: x.niveau === 'critique' ? 'critique' : x.niveau === 'haute' ? 'haute' : 'moyenne', alerte: x.ref }, 'Ouverture…'); if (r?.data?.id) { K.enq = r.data.id; } }, { cls: 'p', attrs: { 'aria-label': `Ouvrir une enquête pour ${x.ref}` } }),
        ouv.length ? el('form', { class: 'me-f', style: 'flex:1 1 260px', onsubmit: (e) => { e.preventDefault(); if (sel.value) agir(e.submitter, 'enquete_ajouter', { id: Number(sel.value), alerte: x.ref }, 'Ajout…'); } }, el('label', {}, 'Ou l\'ajouter à', sel), el('button', { type: 'submit', class: 'me-btn' }, 'Ajouter')) : null));
      return el('div', { class: 'me-det', 'data-partie': 'detail' }, ...parts);
    }
    function historique(h) {
      if (h.ok === false || !h.data) return el('p', { class: 'me-res', 'data-ok': 'false' }, erreurDe(h));
      const p = h.data, m = p.machine, H = p.historique;
      const kv = el('div', { class: 'me-kv', 'data-partie': 'machine' }, el('span', {}, 'Adresse'), el('b', { class: 'me-ip' }, p.ip), el('span', {}, 'Où'), el('b', {}, m.maison ? 'la maison (réseau privé)' : `Internet${m.pays ? ` · ${m.pays}` : ''}`),
        ...(m.listes == null ? [] : [el('span', {}, 'Listes'), el('b', {}, m.listes ? 'dans les listes d\'adresses malveillantes' : 'dans aucune liste')]),
        el('span', {}, 'Cerbère'), el('b', {}, !m.cerbere ? 'pas lu' : m.banni ? `bannie jusqu'au ${date(m.banni.jusqua)} (${m.banni.raison}, ${m.banni.fois} fois)` : 'pas bannie'));
      const liste = (titre, l, f) => (l && l.length ? [el('h4', {}, `${titre} (${l.length})`), el('ul', { style: 'margin:0;padding-left:18px;font-size:13px' }, ...l.map((x) => el('li', {}, f(x))))] : []);
      return el('div', { class: 'me-c', 'data-partie': 'historique' }, kv,
        ...liste('Connexions notées par Méduse', H.connexions, (x) => `${x.prog} → ${x.dest} · ${x.n} fois · ${date(x.dernier)}`),
        ...liste('Alertes de Méduse', H.detections, (x) => `${x.titre} · ${x.prog} · ${x.n} fois · ${date(x.dernier)}${x.banni ? ' · bannie' : ''}`),
        ...liste('Alertes d\'Ariane (7 jours)', H.ariane, (x) => `${x.titre} · ${x.src} → ${x.dst} · ${date(x.at)}${x.paquet ? ` · paquet n° ${x.paquet}` : ''}`),
        ...liste('Sites chiffrés vus par Ariane (24 h)', H.sites, (x) => x),
        ...liste('Enquêtes', H.enquetes, (x) => `n° ${x.id} · ${x.titre} · ${x.statut}`),
        !H.connexions.length && !H.detections.length && !(H.ariane ?? []).length && !H.sites.length && !H.enquetes.length ? el('p', { class: 'me-m', 'data-etat': 'vide' }, 'Rien dans l\'historique pour cette adresse.') : null);
    }

    // ---------- Enquêtes ----------
    function ongletEnquetes() {
      if (K.e?.erreur) return [el('section', { class: 'me-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Enquêtes illisibles'), el('p', {}, K.e.erreur))];
      const tout = K.e.liste ?? [], l = tout.filter((x) => K.filtre === 'toutes' || (K.filtre === 'fermées' ? x.statut === 'fermée' : x.statut !== 'fermée'));
      const filtre = el('select', { 'aria-label': 'Quelles enquêtes', onchange: (e) => { K.filtre = e.target.value; dessiner(); } }, ...['pas fermées', 'fermées', 'toutes'].map((v) => el('option', { value: v, selected: v === K.filtre }, v)));
      const titre = el('input', { required: true, maxlength: '140', autocomplete: 'off' }), desc = el('textarea', { maxlength: '2000' }), grav = el('select', {}, ...['basse', 'moyenne', 'haute', 'critique'].map((g) => el('option', { value: g, selected: g === 'moyenne' }, g)));
      const gauche = el('div', { style: 'display:flex;flex-direction:column;gap:12px;min-width:0' },
        el('section', { class: 'me-c' }, el('div', { class: 'me-f' }, el('label', {}, 'Montrer', filtre)),
          K.e.abime ? el('p', { class: 'me-res', role: 'alert', 'data-ok': 'false', 'data-etat': 'abime', style: 'margin-top:8px' }, K.e.abime) : null,
          l.length ? el('ul', { class: 'me-l', style: 'margin-top:8px' }, ...l.map((x) => el('li', { 'data-enquete': String(x.id) }, el('button', { type: 'button', class: 'me-g', 'aria-pressed': String(K.enq === x.id), onclick: async () => { K.enq = x.id; K.sousOnglet = 'Commentaires'; await charger(); dessiner(); } },
            el('span', { class: 't' }, `n° ${x.id} · ${x.titre}`), el('span', { class: 'me-row' }, el('span', { class: 'me-pill' }, x.statut), el('span', { class: `me-pill me-${x.gravite === 'basse' ? 'moyenne' : x.gravite}` }, x.gravite),el('span', { class: 'me-m' }, `${x.alertes} alerte(s) · ${date(x.maj)}`))))))
            : el('p', { class: 'me-m', 'data-etat': 'vide', style: 'margin-top:8px' }, tout.length ? 'Aucune enquête de cette sorte.' : 'Aucune enquête. Ouvre-en une ici, ou depuis le détail d\'une alerte.')),
        el('section', { class: 'me-c' }, el('h3', {}, 'Nouvelle enquête'),
          el('form', { class: 'me-f', onsubmit: async (e) => { e.preventDefault(); if (!titre.value.trim()) return; const r = await agir(e.submitter, 'enquete_ouvrir', { titre: titre.value, description: desc.value, gravite: grav.value }, 'Ouverture…'); if (r?.data?.id) { K.enq = r.data.id; await charger(); dessiner(); } } },
            el('label', { style: 'flex:1 1 100%' }, 'Titre', titre), el('label', { style: 'flex:1 1 100%' }, 'Description', desc), el('label', {}, 'Gravité', grav), el('button', { type: 'submit', class: 'me-btn p' }, 'Ouvrir l\'enquête'))));
      return [el('div', { class: 'me-grid' }, gauche, K.e.enquete ? fiche(K.e.enquete) : el('section', { class: 'me-c', 'data-etat': 'vide' }, el('p', { class: 'me-m' }, 'Choisis une enquête pour la voir.')))];
    }
    function fiche(e) {
      const st = el('select', { 'aria-label': 'Statut' }, ...['ouverte', 'en cours', 'fermée'].map((v) => el('option', { value: v, selected: v === e.statut }, v)));
      const gr = el('select', { 'aria-label': 'Gravité' }, ...['basse', 'moyenne', 'haute', 'critique'].map((v) => el('option', { value: v, selected: v === e.gravite }, v)));
      const SOUS = ['Commentaires', 'Alertes', 'Adresses', 'Historique'];
      const sous = el('div', { class: 'me-tabs', role: 'tablist', 'aria-label': 'Parties de l\'enquête' }, ...SOUS.map((n) => el('button', { type: 'button', class: 'me-tab', role: 'tab', 'aria-selected': String(n === K.sousOnglet), onclick: () => { K.sousOnglet = n; dessiner(); } }, `${n} (${n === 'Commentaires' ? e.commentaires.length : n === 'Alertes' ? e.evenements.length : n === 'Adresses' ? e.observables.length : e.historique.length})`)));
      let contenu;
      if (K.sousOnglet === 'Alertes') contenu = e.evenements.length ? el('ul', { class: 'me-l' }, ...e.evenements.map((v) => el('li', {}, el('span', { class: 't' }, v.titre), el('span', { class: 'me-m' }, `${v.source} · ${v.src || '?'} → ${v.dst || '?'} · ${date(v.at)}${v.paquet ? ` · paquet n° ${v.paquet}` : ''}`)))) : el('p', { class: 'me-m', 'data-etat': 'vide' }, 'Aucune alerte jointe : « Ajouter » depuis le détail d\'une alerte.');
      else if (K.sousOnglet === 'Adresses') contenu = e.observables.length ? el('ul', { class: 'me-l' }, ...e.observables.map((ip) => { const h = K.det[`h:${ip}`]; return el('li', {}, el('div', { class: 'me-row', style: 'justify-content:space-between' }, el('b', { class: 'me-ip' }, ip), bouton('Machine et historique', (b) => lire(b, `h:${ip}`, 'pivot', { ip }), { attrs: { 'aria-label': `Machine et historique de ${ip}` } })), h ? historique(h) : null); })) : el('p', { class: 'me-m', 'data-etat': 'vide' }, 'Aucune adresse : elles viennent des alertes jointes.');
      else if (K.sousOnglet === 'Historique') contenu = el('ul', { style: 'margin:0;padding-left:18px;font-size:13px' }, ...[...e.historique].reverse().map((h) => el('li', {}, `${date(h.at)} · ${h.quoi}`)));
      else {
        const t = el('textarea', { maxlength: '2000', 'aria-label': 'Commentaire' });
        contenu = el('div', { style: 'display:flex;flex-direction:column;gap:8px' }, e.commentaires.length ? el('ul', { class: 'me-l' }, ...[...e.commentaires].reverse().map((c) => el('li', {}, el('span', { class: 'me-m' }, date(c.at)), el('span', { style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, c.texte)))) : el('p', { class: 'me-m', 'data-etat': 'vide' }, 'Aucun commentaire.'),
          el('form', { class: 'me-f', onsubmit: (ev) => { ev.preventDefault(); if (t.value.trim()) agir(ev.submitter, 'enquete_commenter', { id: e.id, texte: t.value }, 'Ajout…'); } }, el('label', { style: 'flex:1 1 100%' }, 'Ajouter un commentaire', t), el('button', { type: 'submit', class: 'me-btn' }, 'Ajouter le commentaire')));
      }
      return el('section', { class: 'me-c', 'data-fiche': String(e.id) }, el('h3', {}, `Enquête n° ${e.id} · ${e.titre}`), e.description ? el('p', { style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, e.description) : null,
        el('p', { class: 'me-m' }, `Ouverte le ${date(e.cree)} · changée le ${date(e.maj)}`),
        el('form', { class: 'me-f', onsubmit: (ev) => { ev.preventDefault(); agir(ev.submitter, 'enquete_statut', { id: e.id, statut: st.value, gravite: gr.value }, 'Enregistrement…'); } }, el('label', {}, 'Statut', st), el('label', {}, 'Gravité', gr), el('button', { type: 'submit', class: 'me-btn p' }, 'Enregistrer')),
        sous, contenu);
    }

    // ---------- Connexions, Journal, Détections ----------
    function ongletConnexions() {
      const c = K.c, cible = el('input', { required: true, autocomplete: 'off', placeholder: '203.0.113.9 · nas.maison · https://exemple.fr', value: K.cible || '', oninput: (e) => { K.cible = e.target.value; } });
      const analyse = el('section', { class: 'me-c' }, el('h3', {}, 'Analyser une adresse, un poste ou un lien'),
        el('form', { class: 'me-f', onsubmit: async (e) => { e.preventDefault(); const v = cible.value.trim(); if (!v) return; const r = await agir(e.submitter, 'analyser', { cible: v }, 'Analyse…'); K.analyse = r; dessiner(); } }, el('label', {}, 'Adresse IP, nom ou lien', cible), el('button', { type: 'submit', class: 'me-btn p' }, 'Analyser')),
        el('p', { class: 'me-m', style: 'margin-top:6px' }, 'Pour un nom ou un lien, Odin regarde la page elle-même (sans ses paramètres). Jamais de balayage de ports d\'une adresse d\'Internet.'));
      if (!c || c.erreur) return [el('section', { class: 'me-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Connexions illisibles'), el('p', {}, c?.erreur ?? 'Odin n\'a pas répondu.')), analyse];
      return [el('section', { class: 'me-c' }, el('h3', {}, `Connexions vers Internet en ce moment (${c.length})`),
        c.length ? el('div', { class: 'me-sc' }, el('table', { class: 'me-t pr' }, el('thead', {}, el('tr', {}, ...['Programme', 'Destination', 'Port', ''].map((h) => el('th', {}, h)))),
          el('tbody', {}, ...c.slice(0, 300).map((x) => el('tr', {}, el('td', { class: 'l' }, x.prog), el('td', { class: 'me-ip', 'data-l': 'Destination' }, x.rip), el('td', { 'data-l': 'Port' }, String(x.rport)),
            el('td', { class: 'l' }, bouton('Historique', (b) => lire(b, `h:${x.rip}`, 'pivot', { ip: x.rip }),{ attrs: { 'aria-label': `Historique de ${x.rip}` } }), K.det[`h:${x.rip}`] ? historique(K.det[`h:${x.rip}`]) : null))))))
          : el('p', { class: 'me-m', 'data-etat': 'vide' }, 'Aucune connexion vers Internet.')), analyse, K.analyse ? el('pre', { class: 'me-pre', 'data-partie': 'analyse' }, String(K.analyse.text ?? K.analyse.error ?? '').slice(0, 4000)) : null];
    }
    function ongletJournal() {
      const j = K.j;
      if (!j || j.erreur) return [el('section', { class: 'me-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Journal illisible'), el('p', {}, j?.erreur ?? 'Odin n\'a pas répondu.'))];
      return [el('section', { class: 'me-c' }, el('h3', {}, 'Journal des connexions'), el('p', { class: 'me-m' }, 'Chaque programme et chaque destination vus par Méduse, la première et la dernière fois.'),
        j.length ? el('div', { class: 'me-sc' }, el('table', { class: 'me-t pr' }, el('thead', {}, el('tr', {}, ...['Programme', 'Destination', 'Fois', 'Première', 'Dernière'].map((h, i) => el('th', { class: i === 2 ? 'n' : null }, h)))),
          el('tbody', {}, ...j.map((r) => el('tr', {}, el('td', { class: 'l' }, r.prog), el('td', { class: 'me-ip', 'data-l': 'Destination' }, r.dest), el('td', { class: 'n', 'data-l': 'Fois' }, String(r.n)), el('td', { 'data-l': 'Première' }, date(r.first)), el('td', { 'data-l': 'Dernière' }, date(r.last)))))))
          : el('p', { class: 'me-m', 'data-etat': 'vide' }, 'Journal vide.'))];
    }
    function ongletDetections() {
      const d = K.d;
      if (!d || d.erreur) return [el('section', { class: 'me-c', role: 'alert', 'data-etat': 'erreur' }, el('h3', {}, 'Détections illisibles'), el('p', {}, d?.erreur ?? 'Odin n\'a pas répondu.'))];
      return [
        el('section', { class: 'me-c', 'data-partie': 'listes' }, el('h3', {}, 'Listes d\'adresses malveillantes (Méduse)'),
          el('div', { class: 'me-kv' }, el('span', {}, 'Réseaux connus'), el('b', {}, String(d.reseaux)), el('span', {}, 'Mises à jour'), el('b', { 'data-partie': 'age-listes' }, d.listesAt ? `${date(d.listesAt)} (${age(d.listesAt, d.maintenant)})` : 'jamais'),
            ...(d.erreurListes ? [el('span', {}, 'Dernière erreur'), el('b', { 'data-etat': 'erreur-listes', style: 'color:var(--bad)' }, `${d.erreurListes}${d.erreurListesAt ? ` (${date(d.erreurListesAt)})` : ''}`)] : []),
            el('span', {}, 'Prochain essai'), el('b', {}, d.prochain ? date(d.prochain) : 'au prochain passage de la veille'),
            el('span', {}, 'Sources'), el('b', {}, d.sources.join(', ')), el('span', {}, 'Quand'), el('b', {}, `${d.auto}, et quand tu le demandes`)),
          el('div', { class: 'me-row', style: 'margin-top:8px' }, bouton('Mettre à jour les listes', (b) => agir(b, 'listes', {}, 'Téléchargement…'), { cls: 'p' })),
          el('p', { class: 'me-m', style: 'margin-top:6px' }, 'Une connexion vers une adresse de ces listes est bannie 24 heures par Cerbère, tout de suite, sauf la machine d\'Odin, la box, le serveur de noms, ton adresse et les adresses spéciales. L\'alerte dit qu\'elle a été bannie et porte « Débannir » ; une adresse que tu as débannie n\'est plus rebannie toute seule. Un port de pirate : Méduse prévient et propose de bannir, avec ton accord.')),
        el('section', { class: 'me-c', 'data-partie': 'comportement' }, el('h3', {}, 'Règles de comportement (Méduse)'), el('p', {}, `${d.regles} règle${d.regles > 1 ? 's' : ''} en service${d.ecartees ? `, ${d.ecartees} écartée${d.ecartees > 1 ? 's' : ''}` : ''}.`), el('p', { class: 'me-m' }, 'Persistance, tâche planifiée, service, processus anormal, connexion : pour les postes suivis par Argos.')),
        el('section', { class: 'me-c', 'data-partie': 'ariane' }, el('h3', {}, 'Règles de détection des paquets (Ariane)'), el('p', { class: d.ariane.ok ? '' : 'me-res', 'data-ok': String(d.ariane.ok) }, d.ariane.texte || 'Ariane n\'a pas répondu.'),
          el('div', { class: 'me-row' }, bouton('Gérer les règles dans Ariane', () => { location.hash = '#app=ran'; }))),
      ];
    }
    function dessiner() {
      const f = root.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || document.activeElement.textContent : null;
      corps.setAttribute('aria-label', K.onglet);
      corps.replaceChildren(...(K.onglet === 'Enquêtes' ? ongletEnquetes() : K.onglet === 'Connexions' ? ongletConnexions() : K.onglet === 'Journal' ? ongletJournal() : K.onglet === 'Détections' ? ongletDetections() : ongletAlertes()).filter(Boolean));
      if (f && !root.contains(document.activeElement)) [...corps.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent) === f)?.focus();
      placerMsg();
    }
    await charger(K.onglet === 'Alertes');
    dessinerTabs(); dessiner();
    root.append(tabs, msg, corps); host.append(root);
    return true;
  };
})();
