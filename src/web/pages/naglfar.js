// Arche (identifiant interne naglfar) dans l'interface.
// Lot K1 (maquette « Arche et Hydre » validée le 23/11) : le tableau de bord (ce qui tourne, processeur, mémoire,
// disque, arrêtés, mises à jour connues) et la fiche d'un conteneur (journal en direct relu et borné, terminal d'une
// commande à la fois avec confirmation, réglages, ressources, redémarrer, arrêter, supprimer avec garde-fou : ses
// données gardées par défaut, son nom à taper pour les effacer). Sur un PC sans moteur (Windows aujourd'hui), la page
// le dit et dit ce qui viendra. Tout ce qui agit passe par les actions d'Arche (propriétaire seul, noté).
// En haut du tableau, chaque service mis à l'échelle (maquette validée « Mise à l'échelle automatique et base de
// données d'Odin ») — copies prêtes, visiteurs, processeur, budget de la machine, la journée en courbe, ce que le moteur
// a fait, les copies une à une, la base de données d'Odin. Dessous : le reste de l'appli (lancer, images…), comme avant.
// Tous les textes du tableau et de la fiche sont dans MOTS ; un nom, une ligne de journal ou une sortie de commande
// est toujours écrit comme du TEXTE.
(() => {
  'use strict';
  window.OdinPages = window.OdinPages || {};
  const el = (t, a = {}, ...kids) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(9)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  const post = async (module, action, input = {}, confirm = false) => (await fetch('/api/valhalla/act', { method: 'POST', headers: { 'content-type': 'application/json', 'x-odin': '1' }, body: JSON.stringify({ module, action, input, confirm }) })).json();
  const act = async (module, action, input) => { let r = await post(module, action, input); if (r.confirm) { if (!(await window.OdinDialog.confirm(r.confirm, { danger: true }))) return { ok: false, text: 'Annulé.' }; r = await post(module, action, input, true); } return r; };
  const BLUE = '#5b8def', GREEN = '#34c77b', ORANGE = '#f0a020';
  const CSS = `
.ec{display:flex;flex-direction:column;gap:14px;margin:0 0 18px}
.ec-top{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap}.ec-top h2{margin:0;font-size:24px;font-weight:800;letter-spacing:-.3px}.ec-top p{margin:3px 0 0;color:var(--muted);font-size:13.5px}
.ec-top .acts{margin-left:auto;display:flex;gap:8px}
.ec-svcs{display:flex;gap:6px;flex-wrap:wrap}.ec-svcs button{min-height:34px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:600 13px inherit;cursor:pointer}.ec-svcs button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
.ec-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}@media (max-width:1000px){.ec-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ec-k{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:12px 14px}.ec-k small{display:block;font-size:12.5px;color:var(--muted)}.ec-k b{display:block;font-size:26px;letter-spacing:-.4px;margin:2px 0}.ec-k span{font-size:12px;color:var(--muted)}
.ec-row{display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:14px;align-items:start}@media (max-width:1100px){.ec-row{grid-template-columns:minmax(0,1fr)}}
.ec-c{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:14px 16px;min-width:0}.ec-c h3{margin:0 0 8px;font-size:15px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ec-c h3 .lg{margin-left:auto;display:flex;gap:14px;font-size:12px;font-weight:500;color:var(--muted)}.ec-c h3 .lg i{display:inline-block;width:14px;height:3px;border-radius:2px;vertical-align:middle;margin-right:5px}
.ec-ev{display:flex;gap:12px;padding:8px 0;border-top:1px solid var(--line);font-size:13px}.ec-ev:first-of-type{border-top:0}.ec-ev time{color:var(--muted);font-variant-numeric:tabular-nums;flex:none}
.ec-t{width:100%;border-collapse:collapse}.ec-t th{text-align:left;font-size:12px;color:var(--muted);font-weight:600;padding:8px 10px;border-bottom:1px solid var(--line)}.ec-t td{padding:9px 10px;border-bottom:1px solid var(--line);font-size:13px;font-variant-numeric:tabular-nums}
.ec-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
.ec-chip{display:inline-flex;align-items:center;min-height:26px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;margin:0 6px 6px 0}
.ec-say{display:flex;align-items:center;gap:12px}.ec-say p{margin:0;background:color-mix(in srgb,${BLUE} 14%,var(--panel));border:1px solid color-mix(in srgb,${BLUE} 30%,transparent);border-radius:14px;padding:10px 14px;font-size:13.5px}
.ec-say .odin{width:40px;height:40px;flex:none}
`;
  const S = { svc: '' };
  const fmt = (n) => Number(n).toLocaleString('fr-FR');
  const hm = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const gb = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go` : `${Math.round(b / 1024 ** 2)} Mo`);
  /** La journée : visiteurs en même temps (courbe bleue) et copies (marches vertes), de minuit à maintenant. */
  function chart(hist, max) {
    const W = 900, H = 230, P = { l: 6, r: 6, t: 18, b: 22 }, day = new Date(); day.setHours(0, 0, 0, 0);
    const pts = hist.filter((h) => Date.parse(h.at) >= day.getTime());
    const x = (t) => P.l + ((t - day.getTime()) / 864e5) * (W - P.l - P.r), vmax = Math.max(10, ...pts.map((p) => p.active)) * 1.15;
    const yv = (v) => H - P.b - (v / vmax) * (H - P.t - P.b), yc = (c) => H - P.b - (c / Math.max(1, max)) * (H - P.t - P.b) * 0.8;
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', '100%'); svg.setAttribute('role', 'img');
    const peak = pts.reduce((a, p) => (p.active > (a?.active ?? -1) ? p : a), undefined);
    svg.setAttribute('aria-label', `Aujourd'hui : ${pts.length ? `au plus ${peak.active} visiteurs en même temps à ${hm(peak.at)}` : 'pas encore de mesure'}`);
    let g = '';
    for (let i = 1; i < 4; i++) g += `<line x1="${P.l}" x2="${W - P.r}" y1="${P.t + i * (H - P.t - P.b) / 4}" y2="${P.t + i * (H - P.t - P.b) / 4}" stroke="currentColor" stroke-opacity=".08"/>`;
    for (let hh = 0; hh <= 24; hh += 3) g += `<text x="${x(day.getTime() + hh * 36e5)}" y="${H - 5}" font-size="11" fill="currentColor" fill-opacity=".55" text-anchor="${hh === 0 ? 'start' : hh === 24 ? 'end' : 'middle'}">${String(hh).padStart(2, '0')} h</text>`;
    if (pts.length > 1) {
      const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(Date.parse(p.at)).toFixed(1)} ${yv(p.active).toFixed(1)}`).join(' ');
      g += `<path d="${line} L${x(Date.parse(pts.at(-1).at)).toFixed(1)} ${H - P.b} L${x(Date.parse(pts[0].at)).toFixed(1)} ${H - P.b}Z" fill="${BLUE}" fill-opacity=".14"/><path d="${line}" fill="none" stroke="${BLUE}" stroke-width="2.5" stroke-linejoin="round"/>`;
      const steps = pts.map((p, i) => { const X = x(Date.parse(p.at)).toFixed(1), Y = yc(p.copies).toFixed(1); return i ? `H${X} V${Y}` : `M${X} ${Y}`; }).join(' ');
      g += `<path d="${steps}" fill="none" stroke="${GREEN}" stroke-width="2.5"/>`;
      if (peak) { const X = x(Date.parse(peak.at)); g += `<line x1="${X}" x2="${X}" y1="${P.t}" y2="${H - P.b}" stroke="${ORANGE}" stroke-dasharray="3 4"/><text x="${Math.min(X + 6, W - 170)}" y="${P.t - 4}" font-size="12" font-weight="700" fill="${ORANGE}">pic ${hm(peak.at)} · ${fmt(peak.active)} visiteurs</text>`; }
    } else g += `<text x="${W / 2}" y="${H / 2}" font-size="13" fill="currentColor" fill-opacity=".55" text-anchor="middle">La courbe se remplit au fil de la journée.</text>`;
    svg.innerHTML = g; return svg;
  }
  const odinFace = () => { const t = document.querySelector('#buddy svg'); const s = el('span', { class: 'odin', 'aria-hidden': 'true' }); if (t) { const c = t.cloneNode(true); c.querySelectorAll('[id]').forEach((e) => { const o = e.id; e.id = `${o}-ec`; c.querySelectorAll('*').forEach((x) => { for (const a of ['fill', 'filter']) if (x.getAttribute(a) === `url(#${o})`) x.setAttribute(a, `url(#${o}-ec)`); }); }); s.append(c); } return s; };

  /** Les services mis à l'échelle (s'il y en a), en haut du tableau de bord. */
  const pageServices = async ({ host, reload, nom }, list) => {
    if (!document.getElementById('ecCss')) document.head.append(el('style', { id: 'ecCss' }, CSS));
    if (!list.some((x) => x.spec.name === S.svc)) S.svc = list[0].spec.name;
    const { spec: sp, state: st, budget: bu } = list.find((x) => x.spec.name === S.svc);
    const ready = st.replicas.filter((x) => x.healthy && !x.draining).length, starting = st.replicas.filter((x) => !x.healthy && !x.draining).length;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const hToday = st.history.filter((h) => Date.parse(h.at) >= today.getTime()), peak = hToday.reduce((a, h) => (h.active > (a?.active ?? -1) ? h : a), undefined);
    const cpu = st.replicas.length ? Math.round(st.replicas.reduce((k, x) => k + x.cpu, 0) / st.replicas.length) : 0;
    const root = el('div', { class: 'ec' });
    root.append(el('div', { class: 'ec-top' }, el('div', {}, el('h2', {}, `${nom} · ${sp.name}`), el('p', {}, `Mise à l'échelle automatique : de ${sp.scale.min} à ${sp.scale.max} copies selon les visiteurs, le processeur et la mémoire${sp.ports[0] ? ` · port ${sp.ports[0].host}` : ''} · ${sp.per.cpus} cœur${Number(sp.per.cpus) > 1 ? 's' : ''} et ${sp.per.memory} par copie`)),
      el('div', { class: 'acts' }, el('button', { class: 'btn small', type: 'button', onclick: () => { const d = document.querySelector('#v-app details summary'); const det = [...document.querySelectorAll('#v-app details')].find((x) => /Régler la mise à l'échelle/.test(x.textContent)); if (det) { det.open = true; det.scrollIntoView({ behavior: 'smooth', block: 'center' }); const f = det.querySelector('input'); if (f) { f.value = sp.name; f.focus(); } } void d; } }, 'Régler'),
        el('button', { class: 'btn small', type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; const x = await act('naglfar', 'arreter_service', { service: sp.name }); if (x.ok !== false) reload(); else e.currentTarget.disabled = false; } }, 'Arrêter'))));
    if (list.length > 1) root.append(el('div', { class: 'ec-svcs', role: 'group', 'aria-label': 'Services' }, ...list.map((x) => el('button', { type: 'button', 'aria-pressed': String(x.spec.name === S.svc), onclick: () => { S.svc = x.spec.name; reload(); } }, x.spec.name))));
    const k = (label, value, sub, color) => el('div', { class: 'ec-k' }, el('small', {}, label), el('b', { style: color ? `color:${color}` : '' }, value), el('span', {}, sub));
    const over = bu.usedCpus / bu.cpus > 0.85;
    root.append(el('div', { class: 'ec-kpis' }, k('Copies prêtes', `${ready} / ${st.want}`, starting ? `${starting} démarre` : st.status, GREEN), k('Visiteurs en ce moment', fmt(st.active), `${fmt(Math.round(st.rate))} nouveaux / s`),
      k('Visiteurs aujourd\'hui', fmt(st.total), peak ? `pic ${fmt(peak.active)} à ${hm(peak.at)}` : '—'), k('Processeur moyen', `${cpu} %`, `visé : ${sp.scale.cpu ?? 70} %`),
      k('Budget machine', `${bu.usedCpus.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} / ${bu.cpus.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} cœurs`, `${sp.budgetPct} % de la machine au plus · ${gb(bu.usedMemory)} / ${gb(bu.memory)}`, over ? '#e5484d' : ORANGE)));
    root.append(el('div', { class: 'ec-row' },
      el('div', { class: 'ec-c' }, el('h3', {}, 'Aujourd\'hui · visiteurs et copies', el('span', { class: 'lg' }, el('span', {}, el('i', { style: `background:${BLUE}` }), 'visiteurs en même temps'), el('span', {}, el('i', { style: `background:${GREEN}` }), `copies (${sp.scale.min} à ${sp.scale.max})`))), chart(st.history, sp.scale.max)),
      el('div', { class: 'ec-c' }, el('h3', {}, 'Ce que le moteur a fait'), ...st.events.slice(-8).reverse().map((e) => el('div', { class: 'ec-ev' }, el('time', {}, hm(e.at)), el('span', {}, e.text))), st.events.length ? null : el('p', { class: 'sub' }, 'Rien encore.'))));
    const stateOf = (x) => (x.draining ? ['se retire', '#94a3b8'] : x.healthy ? ['prête', GREEN] : ['démarre', ORANGE]);
    const pg = await post('urdr', 'bases').catch(() => ({})), base = (pg.data ?? []).find((b) => b.conteneur === 'odin-pg');
    root.append(el('div', { class: 'ec-row' },
      el('div', { class: 'ec-c' }, el('h3', {}, 'Les copies'), el('table', { class: 'ec-t' }, el('thead', {}, el('tr', {}, ...['Copie', 'Adresse', 'État', 'Processeur', 'Mémoire', 'Visiteurs'].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...st.replicas.map((x) => { const [t, c] = stateOf(x); return el('tr', {}, el('td', {}, el('b', {}, x.name)), el('td', {}, x.ip ?? '—'), el('td', { style: `color:${c}` }, el('span', { class: 'ec-dot', style: `background:${c}` }), t), el('td', {}, `${Math.round(x.cpu)} %`), el('td', {}, `${Math.round(x.mem)} %`), el('td', {}, fmt(x.conns))); })))),
      el('div', { class: 'ec-c' }, el('h3', {}, 'Base de données d\'Odin'), el('p', { class: 'sub', style: 'margin:0 0 8px' }, base ? `odin-pg · PostgreSQL${base.version ? ` ${base.version}` : ''} · adresse fixe, jamais publiée dehors` : 'odin-pg · créée à la première appli qui a besoin d\'une base'),
        el('div', {}, el('span', { class: 'ec-chip', style: `background:${GREEN}22;color:${GREEN}` }, 'grandit tout seul'), el('span', { class: 'ec-chip', style: `background:${BLUE}22;color:${BLUE}` }, '500 connexions au plus'), el('span', { class: 'ec-chip', style: `background:${GREEN}22;color:${GREEN}` }, 'sauvegardée chaque nuit (Amphore)')),
        el('p', { style: 'margin:4px 0 0;font-size:13.5px;line-height:1.5' }, 'Chaque appli a sa base et son compte. Mémoire +25 % si elle dépasse 85 %, +½ cœur si le processeur sature, sans arrêt ; elle redescend après 30 min de calme.'))));
    const last = st.events.at(-1);
    root.append(el('div', { class: 'ec-say' }, odinFace(), el('p', {}, `${last ? `${last.text}. ` : ''}${st.reason ? `${st.reason}. ` : ''}${bu.room > 0 ? `Il reste de la place pour ${bu.room} copie${bu.room > 1 ? 's' : ''} de plus dans le budget de la machine.` : 'Le budget de la machine est atteint : augmente-le dans « Régler » si besoin.'}`)));
    host.append(root);
  };
  // =================================================================================================================
  // Lot K1 : le tableau de bord et la fiche d'un conteneur.
  // =================================================================================================================
  const MOTS = {
    nom: 'Arche',
    erreurLecture: 'Odin n\'a pas pu lire les conteneurs : {raison}',
    // Ce PC sans moteur (Windows aujourd'hui)
    'pc.titre': 'Ce PC : {systeme}',
    'pc.windows': 'Windows', 'pc.autre': 'pas Linux ({plateforme})',
    'pc.rien': 'Rien n\'est lancé ici et rien ne plante : la page attend le moteur.',
    'pc.deja': 'Ce qui marche déjà : sur une machine Linux d\'Odin, tout ce que fait l\'appli (lancer depuis une image, ports, dossiers, variables, redémarrage, limites, base dans Alexandrie, mises à jour, nettoyage, services mis à l\'échelle).',
    // Les chiffres
    'k.marche': 'En marche', 'k.marche.sous': '{erreur} en erreur · {arretes} arrêté(s)',
    'k.cpu': 'Processeur', 'k.cpu.sous': 'de ce PC, pour les conteneurs', 'k.cpu.attente': 'mesure en cours…',
    'k.mem': 'Mémoire', 'k.mem.sous': 'sur {total} de la machine',
    'k.disque': 'Disque', 'k.disque.sous': '{n} image(s) · {libre} libres',
    // Les listes
    'l.tourne': 'Ce qui tourne', 'l.tourne.lead': 'Chaque appli a son conteneur. « Ouvrir » montre le journal en direct, le terminal, les réglages et les ressources.',
    'l.arretes': 'Arrêtés', 'l.arretes.lead': 'Ils gardent leurs réglages et leurs données : « Démarrer » les relance tels quels.',
    'l.vide': 'Aucun conteneur pour l\'instant. Lance une appli plus bas (« Lancer une appli »), ou dans la discussion : « run -d -p 8080:80 » suivi du nom de l\'image.',
    'l.rienTourne': 'Rien ne tourne en ce moment.',
    'e.marche': 'en marche', 'e.arrete': 'arrêté', 'e.erreur': 'en erreur', 'e.redemarre': 'redémarre', 'e.cree': 'créé',
    'tag.service': 'copie de {service}', 'tag.maj': 'mise à jour',
    'm.cpu': 'Processeur', 'm.mem': 'Mémoire', 'm.sans': '—', 'm.limite': ' / {limite}',
    'sous.ports': 'port {ports}', 'sous.aucunPort': 'aucun port ouvert',
    ouvrir: 'Ouvrir', 'ouvrir.nom': 'Ouvrir la fiche de {nom}', demarrer: 'Démarrer', arreter: 'Arrêter', redemarrer: 'Redémarrer',
    'demarrer.nom': 'Démarrer {nom}', 'arreter.nom': 'Arrêter {nom}',
    'alerte.titre': '{nom} ne tient pas debout', 'alerte.texte': 'Il s\'est arrêté{code}{erreur}. {relances}',
    'alerte.code': ' (code {code})', 'alerte.relances': 'Odin l\'a relancé {n} fois.', 'alerte.journal': 'Lire son journal',
    'maj.titre': 'Mises à jour connues', 'maj.lead': 'Une nouvelle image existe pour ces conteneurs. Rien n\'est mis à jour tout seul : tu décides.',
    'maj.lead.auto': 'Une nouvelle image existe pour ces conteneurs. Rien n\'est mis à jour tout seul, sauf ceux que tu as cochés « Mettre à jour tout seul » ({liste}) : aux heures creuses, avec copie et retour tout seul, et tu es prévenu après.',
    'maj.bouton': 'Mettre à jour {nom}', 'maj.rien': 'Toutes les images connues sont à jour (vérifié toutes les 6 heures).',
    'reste.titre': 'Lancer, images et le reste',
    // La fiche
    retour: 'Tableau de bord', 'retour.nom': 'Retour au tableau de bord',
    'f.adresse': 'Adresse', 'f.reseau': 'Dans le réseau des conteneurs', 'f.depuis': 'En marche depuis', 'f.relances': 'Relances',
    'f.aucuneAdresse': 'aucun port ouvert', 'f.maj': 'Mettre à jour', 'f.ajour': 'À jour', 'f.supprimer': 'Supprimer',
    'f.journal': 'Journal en direct', 'f.terminal': 'Terminal', 'f.reglages': 'Réglages', 'f.ressources': 'Ressources',
    'f.parties': 'Fiche de {nom}', 'f.introuvable': 'Ce conteneur n\'existe plus.',
    'j.direct': 'en direct', 'j.pause': 'en pause', 'j.arrete': 'arrêté', 'j.chercher': 'Chercher dans le journal',
    'j.pauser': 'Mettre en pause', 'j.reprendre': 'Reprendre', 'j.telecharger': 'Télécharger', 'j.vide': '(journal vide)',
    'j.reserve': 'Le journal est réservé au propriétaire : il se lit avec sa session. Le reste de la fiche (réglages, ressources) reste là.', 'j.reserveCourt': 'réservé au propriétaire',
    'j.nom': 'Journal de {nom}', 'j.borne': 'Les {n} dernières lignes au plus, relues toutes les 2 secondes ; les secrets des variables sont masqués.',
    't.avert': 'Pas encore de terminal interactif : une commande à la fois, qui finit seule. Chacune te demande confirmation, tourne avec les droits du conteneur (pas ceux du PC), au plus 30 secondes, et reste notée dans « qui a fait quoi ».',
    't.champ': 'Commande à lancer dans {nom}', 't.lancer': 'Lancer', 't.exemple': 'ls -la, df -h, cat /etc/os-release…',
    't.arrete': 'Le conteneur est arrêté : démarre-le pour lancer une commande.', 't.attente': 'Odin attend ta confirmation…', 't.code': 'code {code}',
    'r.ports': 'Ports', 'r.aucunPort': 'Aucun port ouvert vers la maison.', 'r.dossiers': 'Dossiers', 'r.aucunDossier': 'Aucun dossier de la machine.',
    'r.lecture': 'lecture seule', 'r.ecriture': 'lecture et écriture', 'r.dedans': 'dans le conteneur : {dedans} · {mode}',
    'r.redemarrage': 'Redémarrage automatique', 'r.variables': 'Variables', 'r.aucuneVariable': 'Aucune variable.', 'r.secret': 'secret : jamais montré, ni ici ni dans le journal',
    'r.image': 'Image', 'r.cree': 'créé le {date}', 'r.reseauTitre': 'Réseau', 'r.base': 'Sa base (Alexandrie)', 'r.ouvrirPort': 'Ouvrir le port {port}',
    'r.bientot': 'Changer ces réglages recréera le conteneur avec les mêmes dossiers (bientôt) ; aujourd\'hui, la mémoire et les cœurs se changent dans « Ressources ».',
    'res.mem': 'Mémoire', 'res.mem.sous': '{utilise} sur {permis} permis', 'res.cpu': 'Processeur', 'res.cpu.sous': 'au plus {coeurs} cœur(s) permis',
    'res.libre': 'sans limite', 'res.champMem': 'Mémoire max (ex. 512m, 2g)', 'res.champCpu': 'Cœurs max (ex. 0.5, 2)', 'res.appliquer': 'Appliquer sans arrêter',
    'res.grandir': 'Grandit tout seul entre {bornes}.',
    // Supprimer
    's.titre': 'Supprimer le conteneur « {nom} » ?', 's.texte': 'Il s\'arrête et part.',
    's.part': 'Ce qui part : le conteneur et ses réglages{port}.', 's.port': ', le port {port}',
    's.reste': 'Ce qui reste : l\'image (réutilisable){base}, les dossiers qu\'il ne faisait que lire.', 's.base': ', sa base dans Alexandrie (sauvegardée)',
    's.garder': 'Les garder (conseillé)', 's.effacer': 'Les supprimer aussi',
    's.jamais': 'Toujours gardé : {dossier} ({raison}).',
    's.confirmer': 'Les données ne pourront pas revenir (sauf sauvegarde). Écris « {nom} » pour confirmer :', 's.groupe': 'Ses données',
    's.ok': 'Supprimer', 's.okDonnees': 'Supprimer avec ses données', 's.non': 'Garder', 's.sansDonnees': 'Il n\'écrit dans aucun dossier de la machine : rien d\'autre à garder.',
    annule: 'Annulé.',
  };
  const T = (k, v = {}) => String(MOTS[k] ?? k).replace(/\{(\w+)\}/g, (_m, x) => (v[x] ?? ''));

  // ---------------------------------------------------------------- logique pure (essayée sans navigateur)
  const octets = (n) => { const x = Number(n) || 0; return x >= 1024 ** 3 ? `${(x / 1024 ** 3).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go` : x >= 1024 ** 2 ? `${Math.round(x / 1024 ** 2)} Mo` : `${Math.round(x / 1024)} Ko`; };
  const memTexte = (s) => { const m = /^(\d+(?:\.\d+)?)([kmg])$/i.exec(String(s ?? '').trim()); return m ? octets(Number(m[1]) * { k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[m[2].toLowerCase()]) : String(s ?? ''); };
  const pct = (n) => `${Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
  const etatDe = (c) => (c.enErreur ? ['bad', T('e.erreur')] : c.enMarche ? ['ok', T('e.marche')] : c.etat === 'redémarre' ? ['warn', T('e.redemarre')] : c.etat === 'créé' ? ['', T('e.cree')] : ['', T('e.arrete')]);
  const COULEURS = ['#e0559b', '#7c3aed', '#0f8a66', '#b45309', '#2563eb', '#0891b2', '#dc2626', '#475569', '#16a34a', '#db2777'];
  const couleur = (nom) => COULEURS[[...String(nom)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COULEURS.length];
  const initiale = (nom) => (String(nom).match(/[a-z0-9]/i)?.[0] ?? '?').toUpperCase();
  /** L'effacement des données n'est possible qu'avec le nom tapé à l'identique. */
  const peutEffacer = (nomTape, nom) => String(nomTape ?? '').trim() === String(nom);
  const filtrer = (lignes, q) => { const w = String(q ?? '').trim().toLowerCase(); return w ? lignes.filter((l) => l.texte.toLowerCase().includes(w)) : lignes; };
  const heure = (at) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
  const duree = (iso) => { if (!iso) return '—'; const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} jours`; };
  const texteJournal = (lignes) => lignes.map((l) => `${l.at} ${l.flux === 'erreur' ? '!' : ' '} ${l.texte}`).join('\n');
  const logique = { octets, memTexte, etatDe, couleur, initiale, peutEffacer, filtrer, heure, duree, texteJournal };

  // ---------------------------------------------------------------- état de la page (gardé entre deux dessins)
  const K = { fiche: '', ftab: 'journal', lignes: [], depuis: '', jPause: false, jq: '', term: [], supp: '', suppData: false, suppTxt: '', msg: '', minuteur: 0, attente: false };
  const arreterMinuteur = () => { if (K.minuteur) { clearTimeout(K.minuteur); K.minuteur = 0; } };

  const CSS_K1 = `
.ark{display:flex;flex-direction:column;gap:14px;margin:0 0 18px;min-width:0}
.ark .btn{min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px}
.ark .btn.danger-fill{background:var(--bad);border-color:var(--bad);color:#fff;font-weight:600}
.ark .btn[disabled]{opacity:.5;cursor:not-allowed}
.ark-msg{margin:0;padding:10px 14px;border-radius:12px;border:1px solid var(--line);background:var(--panel);font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere}
.ark-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}@media (max-width:900px){.ark-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ark-stat{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:12px 14px;min-width:0}
.ark-stat small{display:block;font-size:12.5px;color:var(--muted)}.ark-stat b{display:block;font-size:24px;font-weight:800;letter-spacing:-.3px;margin:2px 0}
.ark-stat.ok b{color:var(--good)}.ark-stat.warn b{color:var(--warn)}
.ark-bar{height:6px;border-radius:3px;background:color-mix(in srgb,var(--ink) 10%,transparent);overflow:hidden;margin:6px 0 4px}.ark-bar i{display:block;height:100%;background:var(--accent);border-radius:3px}
.ark-bar i.ok{background:var(--good)}.ark-bar i.warn{background:var(--warn)}.ark-bar i.bad{background:var(--bad)}
.ark-sec{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:16px;min-width:0}
.ark-sec h2{margin:0 0 4px;font-size:17px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.ark-cnt{display:inline-grid;place-items:center;min-width:24px;height:22px;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--ink) 8%,transparent);font-size:12px}
.ark-lead{margin:0 0 6px;color:var(--muted);font-size:13.5px}
.ark-ct{display:grid;grid-template-columns:44px minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr) auto;gap:12px;align-items:center;border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin-top:8px;min-width:0}
.ark-ct.err{border-color:var(--bad)}
@media (max-width:760px){.ark-ct{grid-template-columns:44px minmax(0,1fr)}.ark-ct .ark-mt,.ark-ct .ark-acts{grid-column:1/-1}}
.ark-mono{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;color:#fff;font-weight:800;font-size:18px;flex:none}
.ark-nm{min-width:0}.ark-nm b{font-size:15px;overflow-wrap:anywhere}.ark-nm small{display:block;color:var(--muted);font-size:12.5px;overflow-wrap:anywhere;margin-top:2px}
.ark-tag{display:inline-flex;align-items:center;min-height:22px;padding:0 8px;border-radius:999px;font-size:12px;font-weight:600;margin:2px 0 2px 6px;background:color-mix(in srgb,var(--ink) 8%,transparent);color:var(--ink);vertical-align:middle}
.ark-tag.ok{background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}.ark-tag.warn{background:color-mix(in srgb,var(--warn) 18%,transparent);color:var(--warn)}.ark-tag.bad{background:color-mix(in srgb,var(--bad) 14%,transparent);color:var(--bad)}
.ark-mt{font-size:12.5px;color:var(--muted);min-width:0}.ark-mt b{color:var(--ink)}
.ark-acts{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.ark-host{display:flex;gap:14px;align-items:flex-start}.ark-host .odin{width:48px;height:48px;flex:none}.ark-host ul{margin:8px 0 0;padding-left:18px;font-size:14px;line-height:1.55}.ark-host b.t{font-size:16px}
.ark-guard{border:2px solid var(--bad);background:color-mix(in srgb,var(--bad) 7%,var(--panel));border-radius:18px;padding:16px;min-width:0}
.ark-guard>b{font-size:16px;display:block;overflow-wrap:anywhere}.ark-guard p,.ark-guard li{font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.ark-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.ark-fhead{display:flex;gap:12px;align-items:center;margin-bottom:12px;min-width:0}.ark-fhead h2{margin:0;font-size:20px;overflow-wrap:anywhere}.ark-fhead small{color:var(--muted);font-size:13px;overflow-wrap:anywhere}
.ark-facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:12px}@media (max-width:760px){.ark-facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.ark-fact{border:1px solid var(--line);border-radius:12px;padding:10px 12px;min-width:0;overflow-wrap:anywhere}.ark-fact small{display:block;color:var(--muted);font-size:12px;margin-bottom:4px}
.ark-tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);overflow-x:auto;margin-top:12px}
.ark-tabs button{min-height:44px;padding:0 12px;border:0;border-bottom:2px solid transparent;background:none;color:var(--muted);font:600 14px/1 inherit;cursor:pointer;white-space:nowrap}
.ark-tabs button[aria-selected="true"]{color:var(--ink);border-bottom-color:var(--accent)}
.ark-logbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0 8px}.ark-logbar input{flex:1 1 180px;min-width:0;min-height:44px}
.ark-live{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--good)}.ark-live i{width:8px;height:8px;border-radius:50%;background:currentColor}.ark-live.off{color:var(--muted)}
.ark-term{background:#0d1117;color:#e6edf3;border-radius:12px;padding:12px 14px;font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;min-height:220px;max-height:460px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.ark-term .t{color:#8b949e}.ark-term .e{color:#ff7b72}.ark-term .p{color:#7ee787}
.ark-note{margin:6px 0 0;color:var(--muted);font-size:12.5px}
.ark-warn{background:color-mix(in srgb,var(--warn) 12%,var(--panel));border:1px solid color-mix(in srgb,var(--warn) 45%,transparent);border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.5;margin:12px 0}
.ark-tin{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.ark-tin input{flex:1 1 220px;min-width:0;min-height:44px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.ark-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:12px}@media (max-width:760px){.ark-two{grid-template-columns:minmax(0,1fr)}}
.ark-h3{font-size:13px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin:14px 0 6px}
.ark-rule{border-bottom:1px solid var(--line);padding:8px 0;display:flex;gap:10px;align-items:center;justify-content:space-between;min-width:0}.ark-rule span{min-width:0;overflow-wrap:anywhere}.ark-rule small{display:block;color:var(--muted);font-size:12.5px}
.ark-seg{display:inline-flex;border:1px solid var(--line);border-radius:12px;overflow:hidden}@media (max-width:520px){.ark-seg{display:flex;flex-direction:column;width:100%}.ark-seg button{text-align:left}}.ark-seg button{min-height:44px;padding:0 14px;border:0;background:none;color:var(--ink);font:600 14px inherit;cursor:pointer}.ark-seg button[aria-checked="true"]{background:var(--accent);color:var(--on-accent)}
.ark-confirm{margin:12px 0;padding:12px;border-radius:12px;background:var(--panel);border:1px solid var(--line)}.ark-confirm label{display:block;font-size:14px;margin-bottom:8px}.ark-confirm input{width:100%;min-height:44px;box-sizing:border-box}
.ark-dossiers{margin:0 0 10px;padding-left:18px;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.ark kbd{font:600 13px ui-monospace,Menlo,Consolas,monospace;padding:1px 6px;border-radius:6px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 6%,transparent)}
.ark-form{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:12px}.ark-form label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--muted);flex:1 1 160px;min-width:0}.ark-form input{min-height:44px}
`;
  const css = () => { if (!document.getElementById('arkCss')) document.head.append(el('style', { id: 'arkCss' }, CSS_K1)); if (!document.getElementById('ecCss')) document.head.append(el('style', { id: 'ecCss' }, CSS)); };
  const barre = (v, max, ton) => el('div', { class: 'ark-bar', role: 'presentation' }, el('i', { class: ton || '', style: `width:${Math.max(0, Math.min(100, max ? (v / max) * 100 : 0)).toFixed(1)}%` }));
  const mono = (nom) => el('span', { class: 'ark-mono', style: `background:${couleur(nom)}`, 'aria-hidden': 'true' }, initiale(nom));
  const tag = (ton, texte) => el('span', { class: `ark-tag ${ton}` }, texte);
  const bouton = (texte, onclick, o = {}) => el('button', { class: `btn ${o.cls ?? ''}`.trim(), type: 'button', onclick, 'aria-label': o.label, disabled: o.disabled }, texte);

  /** Lance une action d'Arche : la confirmation d'Odin si elle est grave ; le résultat est écrit en haut, comme du texte. */
  async function geste(module, action, input, apres) {
    const r = await act(module, action, input);
    K.msg = String(r.text ?? r.error ?? (r.ok === false ? '' : '✓'));
    if (apres) apres(r);
    return r;
  }

  // ---------------------------------------------------------------- Ce PC sans moteur
  function carteSansMoteur(t) {
    const sys = t.plateforme === 'win32' ? T('pc.windows') : T('pc.autre', { plateforme: t.plateforme });
    return el('section', { class: 'ark-sec ark-host', role: 'status' }, odinFace(),
      el('div', {}, el('b', { class: 't' }, T('pc.titre', { systeme: sys })),
        el('ul', {}, el('li', {}, t.raison), el('li', {}, t.avenir), el('li', {}, T('pc.rien')), el('li', {}, T('pc.deja')), el('li', {}, T('pc.k2')), el('li', {}, T('pc.k3')), el('li', {}, T('pc.k4')), el('li', {}, T('pc.k5')))));
  }

  // ---------------------------------------------------------------- le tableau de bord
  function ligneConteneur(c, o) {
    const [ton, etat] = etatDe(c), m = c.memoire ?? 0, lim = c.limiteMemoire || c.memoireMax || 0;
    const tons = lim && m / lim >= 0.95 ? 'bad' : lim && m / lim > 0.75 ? 'warn' : 'ok';
    const ports = (c.ports ?? []).map((p) => p.hote).join(', ');
    return el('div', { class: `ark-ct ${c.enErreur ? 'err' : ''}`.trim() }, mono(c.nom),
      el('span', { class: 'ark-nm' }, el('b', {}, c.nom), tag(ton, etat), c.service ? tag('', T('tag.service', { service: c.service })) : null, c.pile ? tag('', T('tag.pile', { pile: c.pile })) : null, c.majDispo ? tag('warn', T('tag.maj')) : null,
        el('small', {}, `${c.image} · ${ports ? T('sous.ports', { ports }) : T('sous.aucunPort')}`)),
      el('span', { class: 'ark-mt' }, `${T('m.cpu')} `, el('b', {}, c.enMarche && c.cpu !== undefined ? pct(c.cpu) : T('m.sans')), barre(c.enMarche ? c.cpu ?? 0 : 0, 100)),
      el('span', { class: 'ark-mt' }, `${T('m.mem')} `, el('b', {}, c.enMarche && c.memoire ? octets(m) : T('m.sans')), lim ? T('m.limite', { limite: octets(lim) }) : '', barre(c.enMarche ? m : 0, lim || 1, tons)),
      el('span', { class: 'ark-acts' },
        c.enMarche ? bouton(T('arreter'), () => geste('naglfar', 'geste_fiche', { conteneur: c.nom, geste: 'arreter' }, o.reload), { label: T('arreter.nom', { nom: c.nom }) })
          : bouton(T('demarrer'), () => geste('naglfar', 'geste_fiche', { conteneur: c.nom, geste: 'demarrer' }, o.reload), { label: T('demarrer.nom', { nom: c.nom }) }),
        bouton(T('ouvrir'), () => { K.fiche = c.nom; K.ftab = 'journal'; K.lignes = []; K.depuis = ''; K.term = []; K.supp = ''; K.msg = ''; o.reload(); }, { cls: 'primary', label: T('ouvrir.nom', { nom: c.nom }) })));
  }
  function tableau(t, o) {
    const l = t.conteneurs, tot = t.totaux, frag = [];
    const enErr = l.filter((c) => c.enErreur);
    if (enErr.length) {
      const c = enErr[0];
      frag.push(el('div', { class: 'ark-guard', role: 'alert' }, el('b', {}, T('alerte.titre', { nom: c.nom })),
        el('p', {}, T('alerte.texte', { code: c.code !== undefined && c.code !== null ? T('alerte.code', { code: c.code }) : '', erreur: c.erreur ? ` : ${c.erreur}` : '', relances: c.relances ? T('alerte.relances', { n: c.relances }) : '' })),
        el('div', { class: 'ark-row' }, bouton(T('alerte.journal'), () => { K.fiche = c.nom; K.ftab = 'journal'; K.lignes = []; K.depuis = ''; o.reload(); }, { cls: 'primary' }),
          bouton(T('demarrer'), () => geste('naglfar', 'geste_fiche', { conteneur: c.nom, geste: 'demarrer' }, o.reload)))));
    }
    const k = (cls, label, valeur, sous, bar) => el('div', { class: `ark-stat ${cls}`.trim() }, el('small', {}, label), el('b', {}, valeur), bar ?? null, el('small', {}, sous));
    frag.push(el('div', { class: 'ark-stats' },
      k(tot.enErreur ? 'warn' : tot.enMarche ? 'ok' : '', T('k.marche'), `${tot.enMarche} / ${tot.total}`, T('k.marche.sous', { erreur: tot.enErreur, arretes: tot.arretes })),
      k('', T('k.cpu'), tot.cpu !== undefined ? pct(tot.cpu) : T('m.sans'), tot.cpu !== undefined ? T('k.cpu.sous') : tot.enMarche ? T('k.cpu.attente') : T('k.cpu.sous'), barre(tot.cpu ?? 0, 100)),
      k('', T('k.mem'), octets(tot.memoire), T('k.mem.sous', { total: octets(tot.memoireMachine) }), barre(tot.memoire, tot.memoireMachine)),
      k('', T('k.disque'), octets(t.disque.images), T('k.disque.sous', { n: t.disque.nbImages, libre: t.disque.libre !== undefined ? octets(t.disque.libre) : T('m.sans') }), t.disque.total ? barre(t.disque.total - (t.disque.libre ?? 0), t.disque.total) : null)));
    const on = l.filter((c) => c.enMarche || c.etat === 'redémarre'), off = l.filter((c) => !on.includes(c));
    frag.push(el('section', { class: 'ark-sec' }, el('h2', {}, T('l.tourne'), el('span', { class: 'ark-cnt' }, String(on.length))), el('p', { class: 'ark-lead' }, T('l.tourne.lead')),
      ...(l.length ? (on.length ? on.map((c) => ligneConteneur(c, o)) : [el('p', { class: 'ark-note' }, T('l.rienTourne'))]) : [el('p', { class: 'ark-note' }, T('l.vide'))]),
      // lot K3 : déployer plusieurs conteneurs décrits ensemble (l'onglet « Piles »)
      // lot K4 : le catalogue (des applis prêtes, en un geste)
      el('div', { class: 'ark-row', style: 'margin-top:12px' }, bouton(T('l.catalogue'), () => { K.vue = 'catalogue'; K.msg = ''; K.focus = 'ark-v-catalogue'; arreterMinuteur(); o.reload(); }, { cls: 'primary' }),
        bouton(T('l.nouvellePile'), () => { K.vue = 'piles'; K.msg = ''; K.focus = 'arkCompo'; arreterMinuteur(); o.reload(); }),
        // lot K5 : le total de tous les conteneurs et leurs limites
        bouton(T('l.limites'), () => { K.vue = 'limites'; K.msg = ''; K.focus = 'ark-v-limites'; arreterMinuteur(); o.reload(); }),
        // parité (02/12) : le journal de tous les conteneurs, avec une recherche
        bouton(T('l.journaux'), () => { K.vue = 'journaux'; K.msg = ''; K.focus = 'arkJtQ'; arreterMinuteur(); o.reload(); }))));
    if (off.length) frag.push(el('section', { class: 'ark-sec' }, el('h2', {}, T('l.arretes'), el('span', { class: 'ark-cnt' }, String(off.length))), el('p', { class: 'ark-lead' }, T('l.arretes.lead')), ...off.map((c) => ligneConteneur(c, o))));
    // (lot K5 : « Mettre à jour » ouvre l'onglet Mises à jour, qui dit les étapes avant le geste ; rien ne part d'ici)
    const voirMajs = () => { K.vue = 'majs'; K.msg = ''; K.focus = 'ark-v-majs'; arreterMinuteur(); o.reload(); };
    const nCat = Number(t.majsK5?.propositionsCatalogue ?? 0);
    frag.push(el('section', { class: 'ark-sec' }, el('h2', {}, T('maj.titre'), el('span', { class: 'ark-cnt' }, String(t.majs.length + nCat))), el('p', { class: 'ark-lead' }, t.majs.length + nCat ? (t.autoCoches?.length ? T('maj.lead.auto', { liste: t.autoCoches.join(', ') }) : T('maj.lead')) : T('maj.rien')),
      ...t.majs.map((m) => el('div', { class: 'ark-rule' }, el('span', {}, el('b', {}, m.image), el('small', {}, m.conteneurs.join(', '))),
        bouton(T('maj.bouton', { nom: m.conteneurs[0] }), voirMajs))),
      el('div', { class: 'ark-row', style: 'margin-top:10px' }, bouton(T('l.majs'), voirMajs))));
    return frag;
  }

  // ---------------------------------------------------------------- la fiche
  async function lireJournal(nom) {
    const r = await post('naglfar', 'journal_direct', { conteneur: nom, depuis: K.depuis, n: K.depuis ? 400 : 200 });
    // (suite du 02/12) le journal d'un conteneur est au propriétaire seul : refusé, la fiche le dit en clair
    K.jRefus = r?.ok === false ? { nom, texte: String(r.text ?? r.error ?? '') } : undefined;
    if (K.jRefus) return r;
    const l = r.data?.lignes ?? [];
    if (l.length) { K.lignes = [...K.lignes, ...l].slice(-400); K.depuis = l.at(-1).at || K.depuis; }
    return r;
  }
  function dessinerLignes(boite) {
    if (K.jRefus && K.jRefus.nom === K.fiche) { boite.replaceChildren(el('p', { class: 'ark-reserve', role: 'status' }, /propri|session/i.test(K.jRefus.texte) ? T('j.reserve') : K.jRefus.texte)); return; }
    const l = filtrer(K.lignes, K.jq);
    boite.replaceChildren(...(l.length ? l.map((x) => el('div', {}, el('span', { class: 't' }, heure(x.at)), ' ', el('span', { class: x.flux === 'erreur' ? 'e' : '' }, x.texte))) : [el('span', { class: 't' }, T('j.vide'))]));
    boite.scrollTop = boite.scrollHeight;
  }
  function ongletJournal(f) {
    const boite = el('div', { class: 'ark-term', role: 'log', 'aria-live': 'off', 'aria-label': T('j.nom', { nom: f.nom }), tabindex: '0' });
    const etat = el('span', { class: `ark-live ${K.jPause || !f.enMarche ? 'off' : ''}`.trim(), role: 'status' }, el('i'), !f.enMarche ? T('j.arrete') : K.jPause ? T('j.pause') : T('j.direct'));
    const q = el('input', { type: 'search', placeholder: T('j.chercher'), 'aria-label': T('j.chercher'), value: K.jq, oninput: (e) => { K.jq = e.target.value; dessinerLignes(boite); } });
    const pause = bouton(K.jPause ? T('j.reprendre') : T('j.pauser'), () => { K.jPause = !K.jPause; pause.textContent = K.jPause ? T('j.reprendre') : T('j.pauser'); etat.lastChild.textContent = !f.enMarche ? T('j.arrete') : K.jPause ? T('j.pause') : T('j.direct'); etat.classList.toggle('off', K.jPause || !f.enMarche); if (!K.jPause) suivre(); });
    const dl = bouton(T('j.telecharger'), () => { const u = URL.createObjectURL(new Blob([texteJournal(filtrer(K.lignes, K.jq))], { type: 'text/plain;charset=utf-8' })); const a = el('a', { href: u, download: `journal-${f.nom}.txt` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); });
    const suivre = async () => {
      arreterMinuteur();
      if (!boite.isConnected && K.lignes.length) return;
      if (K.fiche !== f.nom || K.ftab !== 'journal') return;
      if (document.visibilityState !== 'hidden' && !K.jPause) { await lireJournal(f.nom).catch(() => undefined); dessinerLignes(boite); }
      if (K.jRefus && K.jRefus.nom === f.nom) { for (const x of [q, pause, dl]) x.disabled = true; etat.classList.add('off'); etat.lastChild.textContent = T('j.reserveCourt'); note.hidden = true; return; }
      if (f.enMarche && !K.jPause) K.minuteur = setTimeout(() => { if (boite.isConnected) suivre(); }, 2000);
    };
    const note = el('p', { class: 'ark-note' }, T('j.borne', { n: 400 }));
    dessinerLignes(boite);
    setTimeout(suivre, 0);
    return [el('div', { class: 'ark-logbar' }, etat, q, pause, dl), boite, note];
  }
  function ongletTerminal(f, o) {
    const boite = el('div', { class: 'ark-term', role: 'log', 'aria-label': T('t.champ', { nom: f.nom }) },
      ...K.term.flatMap((x) => [el('div', {}, el('span', { class: 'p' }, `${f.nom} $ `), x.cmd), el('div', { class: x.ok ? '' : 'e' }, x.sortie), x.code ? el('div', { class: 't' }, T('t.code', { code: x.code })) : null]));
    const champ = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: T('t.exemple'), 'aria-label': T('t.champ', { nom: f.nom }), disabled: !f.enMarche || K.attente });
    const lancer = async () => {
      const cmd = champ.value.trim(); if (!cmd || K.attente) return;
      K.attente = true; champ.disabled = true; go.disabled = true; go.textContent = T('t.attente');
      try {
        const r = await act('naglfar', 'terminal', { conteneur: f.nom, commande: cmd });
        K.term = [...K.term, { cmd, sortie: String(r.text ?? r.error ?? ''), ok: r.ok !== false, code: r.data?.code }].slice(-20);
      } finally { K.attente = false; }
      o.reload();
    };
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lancer(); } if (e.key === 'ArrowUp' && K.term.length) { e.preventDefault(); champ.value = K.term.at(-1).cmd; } });
    const go = bouton(T('t.lancer'), lancer, { cls: 'primary', disabled: !f.enMarche });
    return [el('div', { class: 'ark-warn', role: 'note' }, T('t.avert')), boite, el('div', { class: 'ark-tin' }, champ, go), f.enMarche ? null : el('p', { class: 'ark-note' }, T('t.arrete'))];
  }
  function ongletReglages(f) {
    const ici = location.hostname || 'localhost';
    const ports = f.ports.length ? f.ports.map((p) => el('div', { class: 'ark-rule' }, el('span', {}, el('b', {}, `${p.hote} → ${p.dedans} (${p.proto})`), el('small', {}, `http://${ici}:${p.hote}`)),
      el('a', { class: 'btn small', href: `http://${ici}:${p.hote}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': T('r.ouvrirPort', { port: p.hote }), style: 'min-height:44px' }, T('ouvrir')))) : [el('p', { class: 'ark-note' }, T('r.aucunPort'))];
    const dossiers = f.dossiers.length ? f.dossiers.map((d) => el('div', { class: 'ark-rule' }, el('span', {}, el('b', {}, d.hote), el('small', {}, T('r.dedans', { dedans: d.dedans, mode: d.lecture ? T('r.lecture') : T('r.ecriture') }))))) : [el('p', { class: 'ark-note' }, T('r.aucunDossier'))];
    const vars = f.variables.length ? f.variables.map((v) => el('div', { class: 'ark-rule' }, el('span', {}, el('b', {}, `${v.cle} = ${v.valeur}`), v.secrete ? el('small', {}, T('r.secret')) : null))) : [el('p', { class: 'ark-note' }, T('r.aucuneVariable'))];
    return [el('div', { class: 'ark-two' },
      el('div', {}, el('div', { class: 'ark-h3' }, T('r.ports')), ...ports, el('div', { class: 'ark-h3' }, T('r.dossiers')), ...dossiers, el('div', { class: 'ark-h3' }, T('r.reseauTitre')), el('p', { style: 'margin:0;font-size:14px' }, f.reseau)),
      el('div', {}, el('div', { class: 'ark-h3' }, T('r.redemarrage')), el('p', { style: 'margin:0;font-size:14px' }, f.redemarrage), el('div', { class: 'ark-h3' }, T('r.variables')), ...vars,
        el('div', { class: 'ark-h3' }, T('r.image')), el('p', { style: 'margin:0;font-size:14px;overflow-wrap:anywhere' }, f.image, el('br'), el('span', { class: 'ark-note' }, T('r.cree', { date: new Date(f.cree).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) }))),
        f.base ? el('div', { class: 'ark-row', style: 'margin-top:10px' }, bouton(T('r.base'), () => geste('urdr', 'ouvrir', { base: f.base.id }))) : null)),
    el('p', { class: 'ark-note' }, T('r.bientot'))];
  }
  function ongletRessources(f, o) {
    const lim = f.memoireMax || 0, m = f.memoire || 0;
    const mem = el('input', { type: 'text', value: f.memoireReglee ?? '', placeholder: '512m', autocomplete: 'off' }), cpu = el('input', { type: 'text', value: f.limiteCoeurs ?? '', placeholder: '1', autocomplete: 'off' });
    return [el('div', { class: 'ark-two' },
      el('div', { class: 'ark-stat' }, el('small', {}, T('res.mem')), el('b', {}, f.enMarche && m ? octets(m) : T('m.sans')), barre(m, lim || 1, lim && m / lim >= 0.95 ? 'bad' : 'ok'), el('small', {}, T('res.mem.sous', { utilise: f.enMarche ? octets(m) : '0', permis: f.limiteMemoire ? memTexte(f.limiteMemoire) : T('res.libre') }))),
      el('div', { class: 'ark-stat' }, el('small', {}, T('res.cpu')), el('b', {}, f.enMarche && f.cpu !== undefined ? pct(f.cpu) : T('m.sans')), barre(f.cpu ?? 0, 100), el('small', {}, f.limiteCoeurs ? T('res.cpu.sous', { coeurs: f.limiteCoeurs }) : T('res.libre')))),
    f.grandir ? el('p', { class: 'ark-note' }, T('res.grandir', { bornes: f.grandir })) : null,
    el('form', { class: 'ark-form', onsubmit: (e) => { e.preventDefault(); geste('naglfar', 'ressources', { conteneur: f.nom, memoire: mem.value.trim(), coeurs: cpu.value.trim() }, o.reload); } },
      el('label', {}, T('res.champMem'), mem), el('label', {}, T('res.champCpu'), cpu), el('button', { class: 'btn primary', type: 'submit' }, T('res.appliquer')))];
  }
  function garde(f, o) {
    const donnees = f.donnees ?? [], effacables = donnees.filter((d) => d.effacable), jamais = donnees.filter((d) => !d.effacable);
    const champ = el('input', { id: 'arkNom', type: 'text', autocomplete: 'off', spellcheck: 'false', value: K.suppTxt });
    const ok = bouton(K.suppData ? T('s.okDonnees') : T('s.ok'), async () => {
      if (K.suppData && !peutEffacer(K.suppTxt, f.nom)) return;
      const r = await geste('naglfar', 'supprimer_fiche', { conteneur: f.nom, donnees: K.suppData ? 'effacer' : 'garder', nom_tape: K.suppData ? K.suppTxt : '' });
      if (r.ok !== false) { K.fiche = ''; K.supp = ''; K.suppData = false; K.suppTxt = ''; }
      o.reload();
    }, { cls: 'danger-fill', disabled: K.suppData && !peutEffacer(K.suppTxt, f.nom) });
    champ.addEventListener('input', () => { K.suppTxt = champ.value; ok.disabled = !peutEffacer(K.suppTxt, f.nom); });
    const choix = (v, texte) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(K.suppData === v), onclick: () => { K.suppData = v; o.reload(); } }, texte);
    const non = bouton(T('s.non'), () => { K.supp = ''; K.suppData = false; K.suppTxt = ''; o.reload(); });
    const boite = el('section', { class: 'ark-guard', role: 'alertdialog', 'aria-labelledby': 'arkSuppT', onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); non.click(); } } },
      el('b', { id: 'arkSuppT' }, T('s.titre', { nom: f.nom })), el('p', {}, T('s.texte')),
      el('ul', {}, el('li', {}, T('s.part', { port: f.ports[0] ? T('s.port', { port: f.ports[0].hote }) : '' })), el('li', {}, T('s.reste', { base: f.base ? T('s.base') : '' }))),
      effacables.length ? [el('div', { class: 'ark-h3' }, T('s.groupe')), el('ul', { class: 'ark-dossiers' }, ...effacables.map((d) => el('li', {}, d.dossier))),
        el('div', { class: 'ark-seg', role: 'radiogroup', 'aria-label': T('s.groupe') }, choix(false, T('s.garder')), choix(true, T('s.effacer')))] : el('p', {}, T('s.sansDonnees')),
      ...jamais.map((d) => el('p', { class: 'ark-note' }, T('s.jamais', { dossier: d.dossier, raison: d.raison ?? '' }))),
      K.suppData ? el('div', { class: 'ark-confirm' }, el('label', { for: 'arkNom' }, T('s.confirmer', { nom: f.nom })), champ) : null,
      el('div', { class: 'ark-row' }, ok, non));
    setTimeout(() => (K.suppData ? champ : non).focus?.(), 0);
    return boite;
  }
  function fiche(f, t, o) {
    const ft = [['journal', T('f.journal')], ['terminal', T('f.terminal')], ['reglages', T('f.reglages')], ['ressources', T('f.ressources')]];
    const c = t.conteneurs.find((x) => x.nom === f.nom) ?? f;
    const [ton, etat] = etatDe(c);
    const ici = location.hostname || 'localhost';
    const adresse = f.ports[0] ? el('a', { href: `http://${ici}:${f.ports[0].hote}`, target: '_blank', rel: 'noopener noreferrer' }, `http://${ici}:${f.ports[0].hote}`) : T('f.aucuneAdresse');
    const aller = (k) => { K.ftab = k; arreterMinuteur(); o.reload(); };
    const onglets = el('div', { class: 'ark-tabs', role: 'tablist', 'aria-label': T('f.parties', { nom: f.nom }) }, ...ft.map(([k, n], i) => el('button', { type: 'button', role: 'tab', id: `ark-t-${k}`, 'aria-selected': String(K.ftab === k), tabindex: K.ftab === k ? '0' : '-1', onclick: () => aller(k),
      onkeydown: (e) => { const j = e.key === 'ArrowRight' ? (i + 1) % ft.length : e.key === 'ArrowLeft' ? (i + ft.length - 1) % ft.length : e.key === 'Home' ? 0 : e.key === 'End' ? ft.length - 1 : -1; if (j >= 0) { e.preventDefault(); aller(ft[j][0]); setTimeout(() => document.getElementById(`ark-t-${ft[j][0]}`)?.focus(), 0); } } }, n)));
    const corps = K.ftab === 'terminal' ? ongletTerminal(f, o) : K.ftab === 'reglages' ? ongletReglages(f) : K.ftab === 'ressources' ? ongletRessources({ ...f, cpu: c.cpu ?? f.cpu, memoire: c.memoire ?? f.memoire, memoireReglee: f.limiteMemoire }, o) : ongletJournal(f);
    return [
      el('div', { class: 'ark-row' }, bouton(`← ${T('retour')}`, () => { K.fiche = ''; K.supp = ''; arreterMinuteur(); o.reload(); }, { label: T('retour.nom') })),
      K.supp === f.nom ? garde(f, o) : null,
      el('section', { class: 'ark-sec' },
        el('div', { class: 'ark-fhead' }, mono(f.nom), el('div', { style: 'min-width:0' }, el('h2', {}, f.nom, tag(ton, etat)), el('small', {}, f.service ? `${T('tag.service', { service: f.service })} · ${f.image}` : f.image))),
        el('div', { class: 'ark-facts' },
          el('div', { class: 'ark-fact' }, el('small', {}, T('f.adresse')), el('b', {}, adresse)),
          el('div', { class: 'ark-fact' }, el('small', {}, T('f.reseau')), el('b', {}, f.ip ?? T('m.sans'))),
          el('div', { class: 'ark-fact' }, el('small', {}, T('f.depuis')), el('b', {}, f.enMarche ? duree(f.depuis) : T('m.sans'))),
          el('div', { class: 'ark-fact' }, el('small', {}, T('f.relances')), el('b', {}, String(f.relances ?? 0)))),
        el('div', { class: 'ark-row' },
          ...(f.enMarche ? [bouton(T('redemarrer'), () => geste('naglfar', 'geste_fiche', { conteneur: f.nom, geste: 'redemarrer' }, o.reload)), bouton(T('arreter'), () => geste('naglfar', 'geste_fiche', { conteneur: f.nom, geste: 'arreter' }, o.reload))]
            : [bouton(T('demarrer'), () => geste('naglfar', 'geste_fiche', { conteneur: f.nom, geste: 'demarrer' }, o.reload), { cls: 'primary' })]),
          f.majDispo ? bouton(T('f.maj'), () => { K.fiche = ''; K.vue = 'majs'; K.majCt = f.nom; K.majImg = ''; K.focus = 'ark-v-majs'; arreterMinuteur(); o.reload(); }) : bouton(T('f.ajour'), null, { disabled: true }),
          bouton(T('f.supprimer'), () => { K.supp = f.nom; K.suppData = false; K.suppTxt = ''; arreterMinuteur(); o.reload(); }, { cls: 'danger' })),
        onglets, el('div', { role: 'tabpanel', 'aria-labelledby': `ark-t-${K.ftab}` }, ...corps)),
    ];
  }

  // =================================================================================================================
  // Lot K2 : les volumes et les réseaux (deux onglets à côté du tableau de bord).
  // =================================================================================================================
  Object.assign(MOTS, {
    'pc.k2': 'Les volumes et les réseaux sont prêts aussi : ils viendront avec le moteur.',
    'v.tableau': 'Tableau de bord', 'v.volumes': 'Volumes', 'v.reseaux': 'Réseaux', 'v.parties': 'Parties d\'{nom}',
    // Volumes
    'vo.titre': 'Volumes', 'vo.lead': 'Les données des conteneurs. Elles restent quand on supprime ou met à jour un conteneur, et rien d\'autre ne peut les lire.',
    'vo.vide': 'Aucun volume. Un conteneur en reçoit un avec « nom:/dossier/dedans » (créé tout seul), ou crée-le ci-dessous.',
    'vo.utilise': 'utilisé par {qui}', 'vo.personne': 'plus aucun conteneur ne s\'en sert', 'vo.sans': 'sans conteneur', 'vo.plus': ' (compté sur une partie)',
    'vo.sauve': 'sauvegardé chaque nuit', 'vo.sauve.nom': 'Sauvegarder {nom} chaque nuit (Phénix)',
    'vo.phenix': 'Sauvegarde par Phénix : plan « {plan} », chaque nuit à 02:15 · dernière : {derniere}.', 'vo.jamais': 'jamais',
    'vo.phenixAbsent': 'Phénix (la sauvegarde) ne peut pas sauvegarder les volumes pour l\'instant : {raison}',
    'vo.supprimer': 'Supprimer', 'vo.supprimer.nom': 'Supprimer le volume {nom}',
    'vo.s.titre': 'Supprimer le volume « {nom} » ({taille}) ?', 'vo.s.aucun': 'Aucun conteneur ne s\'en sert.',
    'vo.s.jamais': 'Il n\'a jamais été sauvegardé : ses données ne pourront pas revenir.', 'vo.s.sauve': 'Phénix en garde les sauvegardes (dernière : {derniere}).',
    'vo.s.confirmer': 'Écris « {nom} » pour confirmer :', 'vo.s.ok': 'Supprimer', 'vo.s.non': 'Garder',
    'vo.creer': 'Créer un volume', 'vo.creer.champ': 'Nom du volume (minuscules, chiffres, - _ .)', 'vo.creer.ok': 'Créer',
    // Réseaux
    're.titre': 'Réseaux', 're.lead': 'Qui parle à qui. Sans service à côté : Odin crée le pont et ses règles au premier conteneur qui s\'y branche.',
    're.tous': 'Réseau des conteneurs', 're.tous.sous': '{sr} · tous les conteneurs par défaut', 're.tous.texte': 'Internet : oui · les réseaux à part : non',
    're.part': 'Réseau « {nom} »', 're.part.sous': '{sr} · à part', 're.part.texte': 'Internet : {internet} · les autres conteneurs : non',
    're.oui': 'oui', 're.non': 'non',
    're.aucun': 'Aucun réseau', 're.aucun.sous': '—', 're.aucun.texte': 'ni Internet ni la maison',
    're.machine': 'Le réseau de ce PC', 're.machine.sous': 'pas isolé', 're.machine.texte': 'il voit et ouvre ce que voit ce PC',
    're.n': '{n} conteneur(s)', 're.retirer': 'Retirer', 're.retirer.nom': 'Retirer le réseau {nom}',
    're.creer': 'Créer un réseau à part', 're.creer.champ': 'Nom du réseau (minuscules, chiffres, - _ .)', 're.creer.internet': 'Internet', 're.creer.ok': 'Créer',
    're.note': 'Un conteneur choisit son réseau quand il est lancé : « --network nom », ou « --network aucun ».',
  });
  Object.assign(K, { vue: 'tableau', vsupp: '', vsuppTxt: '', rInternet: true, focus: '' });
  /** Remet le clavier sur l'élément voulu une fois la page redessinée (le dessin est asynchrone). */
  // Lot K4 : pendant une installation, la page se redessine aussi d'elle-même ; un dessin qui arrive juste après
  // remettait le clavier au début de la page. Le clavier est donc reposé pendant un peu plus d'une seconde, tant
  // qu'il est tombé sur la page (jamais s'il est allé ailleurs : la personne a bougé) ; K.focus n'est vidé qu'après.
  const refocus = () => {
    const id = K.focus; if (!id) return;
    let n = 0;
    const poser = () => {
      const a = document.activeElement, x = document.getElementById(id);
      if (n > 0 && a && a !== document.body && a.id !== id) { if (K.focus === id) K.focus = ''; return; }
      if (x && a !== x) x.focus?.();
      if (++n < 8) setTimeout(poser, 150); else if (K.focus === id) K.focus = '';
    };
    setTimeout(poser, 0);
  };
  const VUES = [['tableau', 'v.tableau'], ['volumes', 'v.volumes'], ['reseaux', 'v.reseaux']];
  const CSS_K2 = `
.ark-vol{display:grid;grid-template-columns:44px minmax(0,1fr) auto minmax(112px,auto);gap:12px;align-items:center;border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin-top:8px;min-width:0}
@media (max-width:640px){.ark-vol{grid-template-columns:44px minmax(0,1fr)}.ark-vol .ark-sw,.ark-vol .ark-acts{grid-column:1/-1}}
.ark-ico{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--accent);flex:none}
.ark-sw{display:inline-flex;align-items:center;gap:10px;min-height:44px;padding:0 6px;border:0;background:none;color:var(--muted);font:500 13px inherit;cursor:pointer;text-align:left}
.ark-sw i{position:relative;flex:none;width:48px;height:28px;border-radius:999px;background:color-mix(in srgb,var(--ink) 18%,transparent);transition:background .15s}
.ark-sw i::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:left .15s}
.ark-sw[aria-checked="true"] i{background:var(--good)}.ark-sw[aria-checked="true"] i::after{left:23px}
@media (prefers-reduced-motion:reduce){.ark-sw i,.ark-sw i::after{transition:none}}
.ark-nets{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;margin-top:10px}
.ark-net{border:1px solid var(--line);border-radius:14px;padding:12px;min-width:0;display:flex;flex-direction:column;gap:8px}
.ark-net .hd{display:flex;gap:12px;align-items:flex-start;min-width:0}.ark-net .hd b{font-size:15px;overflow-wrap:anywhere}.ark-net .hd small{display:block;color:var(--muted);font-size:12.5px;overflow-wrap:anywhere}
.ark-net p{margin:0;font-size:13.5px;overflow-wrap:anywhere}.ark-net .qui{color:var(--muted);font-size:12.5px;overflow-wrap:anywhere}
`;
  const ICONES = {
    volume: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
    reseau: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01"/></svg>',
    aucun: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>',
  };
  // (des dessins fixes, écrits par Odin : jamais un texte venu d'ailleurs)
  const icone = (k) => { const s = el('span', { class: 'ark-ico', 'aria-hidden': 'true' }); s.innerHTML = ICONES[k] ?? ''; return s; };
  const dateCourte = (iso) => { if (!iso) return T('vo.jamais'); const d = new Date(iso); return Number.isNaN(d.getTime()) ? T('vo.jamais') : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); };
  Object.assign(logique, { dateCourte });

  function ongletsVues(o) {
    const L = o.vues ?? VUES;
    const aller = (k) => { if (K.vue === k) return; K.vue = k; K.msg = ''; K.vsupp = ''; K.vsuppTxt = ''; K.psupp = ''; K.focus = `ark-v-${k}`; arreterMinuteur(); o.reload(); };
    return el('div', { class: 'ark-tabs', role: 'tablist', 'aria-label': T('v.parties', { nom: o.nom }) }, ...L.map(([k, m], i) => el('button', {
      type: 'button', role: 'tab', id: `ark-v-${k}`, 'aria-selected': String(K.vue === k), tabindex: K.vue === k ? '0' : '-1', onclick: () => aller(k),
      onkeydown: (e) => { const j = e.key === 'ArrowRight' ? (i + 1) % L.length : e.key === 'ArrowLeft' ? (i + L.length - 1) % L.length : e.key === 'Home' ? 0 : e.key === 'End' ? L.length - 1 : -1; if (j >= 0) { e.preventDefault(); aller(L[j][0]); } },
    }, T(m))));
  }
  function gardeVolume(v, d, o) {
    const champ = el('input', { id: 'arkVolNom', type: 'text', autocomplete: 'off', spellcheck: 'false', value: K.vsuppTxt });
    const non = bouton(T('vo.s.non'), () => { K.vsupp = ''; K.vsuppTxt = ''; o.reload(); });
    const ok = bouton(T('vo.s.ok'), async () => {
      if (!peutEffacer(K.vsuppTxt, v.nom)) return;
      const r = await geste('naglfar', 'supprimer_volume', { volume: v.nom, nom_tape: K.vsuppTxt });
      if (r.ok !== false) { K.vsupp = ''; K.vsuppTxt = ''; }
      o.reload();
    }, { cls: 'danger-fill', disabled: !peutEffacer(K.vsuppTxt, v.nom) });
    champ.addEventListener('input', () => { K.vsuppTxt = champ.value; ok.disabled = !peutEffacer(K.vsuppTxt, v.nom); });
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !ok.disabled) { e.preventDefault(); ok.click(); } });
    setTimeout(() => champ.focus?.(), 0);
    return el('section', { class: 'ark-guard', role: 'alertdialog', 'aria-labelledby': 'arkVolT', onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); non.click(); } } },
      el('b', { id: 'arkVolT' }, T('vo.s.titre', { nom: v.nom, taille: octets(v.octets) })),
      el('p', {}, `${T('vo.s.aucun')} ${v.jamaisSauvegarde ? T('vo.s.jamais') : T('vo.s.sauve', { derniere: dateCourte(d.derniere) })}`),
      el('div', { class: 'ark-confirm' }, el('label', { for: 'arkVolNom' }, T('vo.s.confirmer', { nom: v.nom })), champ),
      el('div', { class: 'ark-row' }, ok, non));
  }
  function vueVolumes(d, o) {
    const l = d.volumes ?? [];
    const ligne = (v) => {
      const qui = v.utilisePar.length ? T('vo.utilise', { qui: v.utilisePar.join(', ') }) : T('vo.personne');
      const sw = el('button', { type: 'button', class: 'ark-sw', role: 'switch', 'aria-checked': String(!!v.sauvegarde), 'aria-label': T('vo.sauve.nom', { nom: v.nom }), disabled: d.phenix === false,
        onclick: () => geste('naglfar', 'sauvegarde_volume', { volume: v.nom, sauver: v.sauvegarde ? 'non' : 'oui' }, o.reload) }, el('i', { 'aria-hidden': 'true' }), T('vo.sauve'));
      return [el('div', { class: 'ark-vol' }, icone('volume'),
        el('span', { class: 'ark-nm' }, el('b', {}, v.nom), v.sansConteneur ? tag('warn', T('vo.sans')) : null, el('small', {}, `${qui} · ${octets(v.octets)}${v.compteCoupe ? T('vo.plus') : ''}`)),
        sw,
        el('span', { class: 'ark-acts' }, v.sansConteneur ? bouton(T('vo.supprimer'), () => { K.vsupp = v.nom; K.vsuppTxt = ''; o.reload(); }, { cls: 'danger', label: T('vo.supprimer.nom', { nom: v.nom }) }) : null)),
      K.vsupp === v.nom ? gardeVolume(v, d, o) : null];
    };
    const champ = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'photos-donnees' });
    return [el('section', { class: 'ark-sec' },
      el('h2', {}, T('vo.titre'), el('span', { class: 'ark-cnt' }, String(l.length))), el('p', { class: 'ark-lead' }, T('vo.lead')),
      el('p', { class: 'ark-note', role: 'note' }, d.phenix === false ? T('vo.phenixAbsent', { raison: d.phenixRaison ?? '' }) : T('vo.phenix', { plan: d.plan, derniere: dateCourte(d.derniere) })),
      ...(l.length ? l.flatMap(ligne).filter(Boolean) : [el('p', { class: 'ark-note' }, T('vo.vide'))]),
      el('h3', { class: 'ark-h3' }, T('vo.creer')),
      el('form', { class: 'ark-form', onsubmit: (e) => { e.preventDefault(); const n = champ.value.trim(); if (n) geste('naglfar', 'creer_volume', { nom: n }, o.reload); } },
        el('label', {}, T('vo.creer.champ'), champ), el('button', { class: 'btn', type: 'submit' }, T('vo.creer.ok'))))];
  }
  function vueReseaux(d, o) {
    const carte = (r) => {
      const [titre, sous, texte, ic] = r.genre === 'tous' ? [T('re.tous'), T('re.tous.sous', { sr: r.sousReseau }), T('re.tous.texte'), 'reseau']
        : r.genre === 'a-part' ? [T('re.part', { nom: r.nom }), T('re.part.sous', { sr: r.sousReseau }), T('re.part.texte', { internet: r.internet ? T('re.oui') : T('re.non') }), 'reseau']
          : r.genre === 'aucun' ? [T('re.aucun'), T('re.aucun.sous'), T('re.aucun.texte'), 'aucun'] : [T('re.machine'), T('re.machine.sous'), T('re.machine.texte'), 'reseau'];
      return el('div', { class: 'ark-net' }, el('div', { class: 'hd' }, icone(ic), el('span', { style: 'min-width:0' }, el('b', {}, titre), el('small', {}, sous))),
        el('p', {}, texte),
        el('div', { class: 'ark-row' }, tag('', T('re.n', { n: r.conteneurs.length })),
          r.genre === 'a-part' && !r.conteneurs.length ? bouton(T('re.retirer'), () => geste('naglfar', 'supprimer_reseau', { reseau: r.nom }, o.reload), { cls: 'danger', label: T('re.retirer.nom', { nom: r.nom }) }) : null),
        r.conteneurs.length ? el('p', { class: 'qui' }, r.conteneurs.join(', ')) : null);
    };
    const champ = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'serveur-de-jeux' });
    // Un groupe de deux choix : une seule étape au clavier (Tab), les flèches passent de l'un à l'autre.
    const choisir = (v) => { K.rInternet = v; for (const [x, b] of [[true, oui], [false, non]]) { b.setAttribute('aria-checked', String(x === v)); b.setAttribute('tabindex', x === v ? '0' : '-1'); } (v ? oui : non).focus?.(); };
    const choix = (v, texte) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(K.rInternet === v), tabindex: K.rInternet === v ? '0' : '-1', onclick: () => choisir(v),
      onkeydown: (e) => { if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); choisir(!v); } } }, texte);
    const oui = choix(true, `${T('re.creer.internet')} : ${T('re.oui')}`), non = choix(false, `${T('re.creer.internet')} : ${T('re.non')}`);
    return [el('section', { class: 'ark-sec' },
      el('h2', {}, T('re.titre')), el('p', { class: 'ark-lead' }, T('re.lead')),
      el('div', { class: 'ark-nets' }, ...(d.reseaux ?? []).map(carte)),
      el('h3', { class: 'ark-h3' }, T('re.creer')),
      el('form', { class: 'ark-form', onsubmit: (e) => { e.preventDefault(); const n = champ.value.trim(); if (n) geste('naglfar', 'creer_reseau', { nom: n, internet: K.rInternet ? 'oui' : 'non' }, o.reload); } },
        el('label', {}, T('re.creer.champ'), champ),
        el('div', { class: 'ark-seg', role: 'radiogroup', 'aria-label': T('re.creer.internet') }, oui, non),
        el('button', { class: 'btn', type: 'submit' }, T('re.creer.ok'))),
      el('p', { class: 'ark-note' }, T('re.note')))];
  }

  // =================================================================================================================
  // Lot K3 : les piles (plusieurs conteneurs décrits dans un fichier de composition). L'onglet « Piles » se montre dès
  // qu'une pile existe, ou depuis « Nouvelle pile depuis un fichier » sur le tableau de bord.
  // =================================================================================================================
  Object.assign(MOTS, {
    'pc.k3': 'Les piles (plusieurs conteneurs décrits dans un fichier de composition) sont prêtes aussi : elles viendront avec le moteur.',
    'v.piles': 'Piles', 'tag.pile': 'pile {pile}', 'l.nouvellePile': 'Nouvelle pile depuis un fichier',
    'pi.titre': 'Piles', 'pi.lead': 'Plusieurs conteneurs qui vont ensemble : ils démarrent dans le bon ordre et s\'arrêtent ensemble.',
    'pi.vide': 'Aucune pile pour l\'instant.',
    'pi.marche': 'en marche', 'pi.partie': 'en partie', 'pi.arretee': 'arrêtée',
    'pi.sous': '{n} conteneur(s) · fichier de composition déposé le {date}', 'pi.manque': '{n} conteneur(s) absent(s) : {noms}',
    'pi.demarrer': 'Tout démarrer', 'pi.arreter': 'Tout arrêter', 'pi.details': 'Détails', 'pi.replier': 'Replier', 'pi.supprimer': 'Supprimer',
    'pi.demarrer.nom': 'Démarrer toute la pile {nom}', 'pi.arreter.nom': 'Arrêter toute la pile {nom}', 'pi.details.nom': 'Détails de la pile {nom}', 'pi.supprimer.nom': 'Supprimer la pile {nom}',
    'pi.ordre': 'Ordre de démarrage', 'pi.ordre.texte': '{ordre} ; à l\'arrêt, l\'inverse.', 'pi.fichier': 'Son fichier', 'pi.fichier.note': 'Les valeurs qui ressemblent à des secrets sont masquées.', 'pi.fichier.reserve': 'Son fichier n\'est montré qu\'au propriétaire (il peut contenir des mots de passe).',
    'pi.absent': '{nom} : absent (supprimé à part)', 'pi.volumes': 'Ses volumes : {liste}', 'pi.aucunVolume': 'Aucun volume.',
    // Nouvelle pile
    'pn.titre': 'Nouvelle pile depuis un fichier', 'pn.lead': 'Rien ne démarre avant « Déployer la pile ». Odin lit le fichier et dit ce qu\'il accepte, ce qu\'il change et ce qu\'il refuse.',
    'pn.fichier': 'Fichier de composition', 'pn.nom': 'Nom de la pile (vide : celui du fichier)', 'pn.choisir': 'Choisir un fichier (.yaml)', 'pn.tropGros': 'Fichier trop gros (64 Ko au plus) : rien n\'a été lu.',
    'pn.verifier': 'Vérifier seulement', 'pn.deployer': 'Déployer la pile', 'pn.compris': 'Ce qu\'Odin a compris',
    'pn.attente': 'Colle un fichier puis « Vérifier seulement » : rien ne se lance pendant la vérification.',
    'pn.bloque': 'Rien n\'est déployé tant qu\'une ligne est refusée : retire-la ou corrige-la dans le fichier, puis vérifie à nouveau.',
    'pn.pret': 'Pile « {nom} » · {n} conteneur(s) · réseau à part pour la pile', 'pn.aVerifier': 'Vérifie le fichier avant de déployer.', 'pn.change': 'Le fichier a changé depuis la vérification : vérifie-le à nouveau.',
    'pn.ok': 'accepté', 'pn.refus': 'refusé', 'pn.changeTon': 'à savoir',
    // Supprimer une pile
    'ps.titre': 'Supprimer la pile « {nom} » ?', 'ps.texte': 'Ses conteneurs s\'arrêtent et partent : {conteneurs}. Les images restent.',
    'ps.garder': 'Garder ses volumes (conseillé)', 'ps.effacer': 'Effacer ses volumes', 'ps.groupe': 'Ses volumes',
    'ps.propres': 'Seuls ses dossiers à elle peuvent partir (les volumes qu\'elle a créés, si plus rien d\'autre ne s\'en sert) : {liste}.',
    'ps.aucunPropre': 'Elle n\'a créé aucun volume : rien d\'autre à effacer.', 'ps.jamais': 'Toujours gardés : les volumes qui étaient là avant elle et les dossiers de ce PC.',
    'ps.confirmer': 'Ses volumes ne pourront pas revenir (sauf sauvegarde). Écris « {nom} » pour confirmer :',
    'ps.ok': 'Supprimer', 'ps.okVol': 'Supprimer avec ses volumes', 'ps.non': 'Garder',
  });
  Object.assign(K, { pouv: '', psupp: '', psuppVol: false, psuppTxt: '', compo: '', compoNom: '', analyse: null, analyseDe: '' });
  // (lot K4 : l'onglet « Catalogue » se montre quand on l'ouvre, depuis « Ajouter depuis le catalogue » sur le tableau)
  // (lot K5 : « Mises à jour » dès qu'il y a une proposition ou une copie gardée, ou quand on l'ouvre ; « Limites » quand on l'ouvre)
  const vuesDe = (t) => [VUES[0], ...(K.vue === 'catalogue' ? [['catalogue', 'v.catalogue']] : []), ...(Number(t?.piles) > 0 || K.vue === 'piles' ? [['piles', 'v.piles']] : []), ...VUES.slice(1),
    ...(Number(t?.majsK5?.propositions) > 0 || Number(t?.majsK5?.copies) > 0 || K.vue === 'majs' ? [['majs', 'v.majs']] : []), ...(K.vue === 'limites' ? [['limites', 'v.limites']] : []), ...(K.vue === 'journaux' ? [['journaux', 'v.journaux']] : [])];
  /** Le déploiement n'est possible qu'après une vérification sans refus, du texte tel qu'il est maintenant. */
  const peutDeployer = (analyse, verifie, texte, nom) => Boolean(analyse && analyse.ok && verifie === `${nom}\n${texte}`);
  Object.assign(logique, { peutDeployer, vuesDe });
  const CSS_K3 = `
.ark-yaml{display:block;width:100%;min-height:300px;box-sizing:border-box;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 4%,var(--panel));color:var(--ink);font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;resize:vertical;tab-size:2}
.ark-lab{display:block;font-size:13px;font-weight:600;margin:0 0 6px}
.ark-chk{list-style:none;margin:0;padding:0}.ark-chk li{display:flex;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13.5px;line-height:1.45;min-width:0}
.ark-chk li span{min-width:0;overflow-wrap:anywhere}.ark-chk i{flex:none;width:20px;text-align:center;font-style:normal;font-weight:800}
.ark-chk .ok i{color:var(--good)}.ark-chk .refus i{color:var(--bad)}.ark-chk .change i{color:var(--warn)}
.ark-pile{border:1px solid var(--line);border-radius:14px;padding:12px;margin-top:10px;min-width:0}
.ark-pile .hd{display:flex;gap:12px;align-items:center;min-width:0}.ark-pile .hd b{font-size:15px;overflow-wrap:anywhere}.ark-pile .hd small{display:block;color:var(--muted);font-size:12.5px;overflow-wrap:anywhere}
.ark-code{background:color-mix(in srgb,var(--ink) 5%,var(--panel));border:1px solid var(--line);border-radius:12px;padding:10px 12px;font:12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto;margin:0}
.ark-foot{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}.ark-foot .grow{flex:1 1 220px;min-width:0;color:var(--muted);font-size:13px;overflow-wrap:anywhere}
@media (max-width:520px){.ark-tabs button{padding:0 8px;font-size:13.5px}}
.ark .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}
.ark-bloque{display:flex;gap:10px;align-items:flex-start;border:2px solid var(--bad);background:color-mix(in srgb,var(--bad) 7%,var(--panel));border-radius:14px;padding:12px;margin-top:12px;font-size:13.5px;line-height:1.5}
`;
  ICONES.pile = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="5" rx="1.5"/><rect x="3" y="10" width="18" height="5" rx="1.5"/><rect x="3" y="17" width="18" height="4" rx="1.5"/></svg>';

  function gardePile(p, o) {
    const champ = el('input', { id: 'arkPileNom', type: 'text', autocomplete: 'off', spellcheck: 'false' }); champ.value = K.psuppTxt;
    const non = bouton(T('ps.non'), () => { K.psupp = ''; K.psuppVol = false; K.psuppTxt = ''; K.focus = `ark-ps-${p.nom}`; o.reload(); });
    const ok = bouton(K.psuppVol ? T('ps.okVol') : T('ps.ok'), async () => {
      if (K.psuppVol && !peutEffacer(K.psuppTxt, p.nom)) return;
      const r = await geste('naglfar', 'supprimer_pile', { pile: p.nom, volumes: K.psuppVol ? 'effacer' : 'garder', nom_tape: K.psuppVol ? K.psuppTxt : '' });
      if (r.ok !== false) { K.psupp = ''; K.psuppVol = false; K.psuppTxt = ''; K.pouv = ''; }
      o.reload();
    }, { cls: 'danger-fill', disabled: K.psuppVol && !peutEffacer(K.psuppTxt, p.nom) });
    champ.addEventListener('input', () => { K.psuppTxt = champ.value; ok.disabled = !peutEffacer(K.psuppTxt, p.nom); });
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !ok.disabled) { e.preventDefault(); ok.click(); } });
    // Deux choix, une seule étape au clavier (Tab) ; les flèches passent de l'un à l'autre.
    const choisir = (v) => { K.psuppVol = v; K.focus = v ? 'arkPileNom' : 'ark-ps-garder'; o.reload(); };
    const choix = (v, texte) => el('button', { type: 'button', role: 'radio', id: v ? 'ark-ps-effacer' : 'ark-ps-garder', 'aria-checked': String(K.psuppVol === v), tabindex: K.psuppVol === v ? '0' : '-1', onclick: () => choisir(v),
      onkeydown: (e) => { if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); choisir(!v); } } }, texte);
    const propres = p.volumesPropres ?? [];
    if (!K.focus) setTimeout(() => (K.psuppVol ? champ : non).focus?.(), 0);
    return el('section', { class: 'ark-guard', role: 'alertdialog', 'aria-labelledby': 'arkPileT', onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); non.click(); } } },
      el('b', { id: 'arkPileT' }, T('ps.titre', { nom: p.nom })),
      el('p', {}, T('ps.texte', { conteneurs: p.services.map((x) => x.conteneur).join(', ') })),
      propres.length ? [el('div', { class: 'ark-h3' }, T('ps.groupe')), el('p', {}, T('ps.propres', { liste: propres.join(', ') })),
        el('div', { class: 'ark-seg', role: 'radiogroup', 'aria-label': T('ps.groupe') }, choix(false, T('ps.garder')), choix(true, T('ps.effacer')))] : el('p', {}, T('ps.aucunPropre')),
      el('p', { class: 'ark-note' }, T('ps.jamais')),
      K.psuppVol ? el('div', { class: 'ark-confirm' }, el('label', { for: 'arkPileNom' }, T('ps.confirmer', { nom: p.nom })), champ) : null,
      el('div', { class: 'ark-row' }, ok, non));
  }
  function cartePile(p, t, o) {
    const ton = p.etat === 'en marche' ? ['ok', T('pi.marche')] : p.etat === 'en partie' ? ['warn', T('pi.partie')] : ['', T('pi.arretee')];
    const ouv = K.pouv === p.nom, date = new Date(p.cree);
    const cts = p.services.map((x) => t.conteneurs.find((c) => c.nom === x.conteneur));
    return [el('div', { class: 'ark-pile' },
      el('div', { class: 'hd' }, icone('pile'), el('span', { style: 'min-width:0' }, el('b', {}, p.nom, ' ', tag(ton[0], ton[1])),
        el('small', {}, T('pi.sous', { n: p.total, date: Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('fr-FR') })),
        p.manquants?.length ? el('small', {}, T('pi.manque', { n: p.manquants.length, noms: p.manquants.join(', ') })) : null)),
      el('div', { class: 'ark-row', style: 'margin-top:10px' },
        p.enMarche < p.total - (p.manquants?.length ?? 0) ? bouton(T('pi.demarrer'), () => geste('naglfar', 'demarrer_pile', { pile: p.nom }, o.reload), { cls: p.enMarche ? '' : 'primary', label: T('pi.demarrer.nom', { nom: p.nom }) }) : null,
        p.enMarche ? bouton(T('pi.arreter'), () => geste('naglfar', 'arreter_pile', { pile: p.nom }, o.reload), { label: T('pi.arreter.nom', { nom: p.nom }) }) : null,
        el('button', { class: 'btn', type: 'button', id: `ark-pd-${p.nom}`, 'aria-expanded': String(ouv), 'aria-label': T('pi.details.nom', { nom: p.nom }), onclick: () => { K.pouv = ouv ? '' : p.nom; K.focus = `ark-pd-${p.nom}`; o.reload(); } }, ouv ? T('pi.replier') : T('pi.details')),
        el('button', { class: 'btn danger', type: 'button', id: `ark-ps-${p.nom}`, 'aria-label': T('pi.supprimer.nom', { nom: p.nom }), onclick: () => { K.psupp = p.nom; K.psuppVol = false; K.psuppTxt = ''; K.focus = ''; o.reload(); } }, T('pi.supprimer'))),
      ouv ? [el('div', { class: 'ark-h3' }, T('pi.ordre')), el('p', { style: 'margin:0;font-size:13.5px' }, T('pi.ordre.texte', { ordre: p.ordre.join(', puis ') })),
        ...p.services.map((x, i) => (cts[i] ? ligneConteneur(cts[i], o) : el('p', { class: 'ark-note' }, T('pi.absent', { nom: x.conteneur })))),
        el('p', { class: 'ark-note' }, p.volumes?.length ? T('pi.volumes', { liste: p.volumes.join(', ') }) : T('pi.aucunVolume')),
        el('div', { class: 'ark-h3' }, T('pi.fichier')), typeof p.fichier === 'string' ? [el('pre', { class: 'ark-code', tabindex: '0', 'aria-label': `${T('pi.fichier')} · ${p.nom}` }, p.fichier), el('p', { class: 'ark-note' }, T('pi.fichier.note'))] : el('p', { class: 'ark-note' }, T('pi.fichier.reserve'))] : null),
    K.psupp === p.nom ? gardePile(p, o) : null];
  }
  function nouvellePile(o, moteur) {
    const ta = el('textarea', { id: 'arkCompo', class: 'ark-yaml', spellcheck: 'false', autocomplete: 'off', 'aria-describedby': 'arkCompoAide' }); ta.value = K.compo;
    const nomI = el('input', { id: 'arkCompoNom', type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'serveur-de-jeux' }); nomI.value = K.compoNom;
    const a = K.analyse, pret = peutDeployer(a, K.analyseDe, K.compo, K.compoNom);
    const dep = bouton(T('pn.deployer'), async () => {
      if (!peutDeployer(K.analyse, K.analyseDe, K.compo, K.compoNom)) return;
      const r = await geste('naglfar', 'deployer_pile', { compose: K.compo, nom: K.compoNom });
      if (r.ok !== false && r.data?.pile) { K.compo = ''; K.compoNom = ''; K.analyse = null; K.analyseDe = ''; K.pouv = r.data.pile; }
      o.reload();
    }, { cls: 'primary', disabled: !pret || !moteur });
    const pied = el('span', { class: 'grow', role: 'status' }, a ? (K.analyseDe !== `${K.compoNom}\n${K.compo}` ? T('pn.change') : a.ok ? T('pn.pret', { nom: a.nom, n: a.services.length }) : T('pn.bloque')) : T('pn.aVerifier'));
    const maj = () => { K.compo = ta.value; K.compoNom = nomI.value; const p = peutDeployer(K.analyse, K.analyseDe, K.compo, K.compoNom); dep.disabled = !p || !moteur; if (K.analyse && !p) pied.textContent = T('pn.change'); };
    ta.addEventListener('input', maj); nomI.addEventListener('input', maj);
    const verifier = async () => {
      maj(); if (!K.compo.trim()) return;
      const r = await post('naglfar', 'verifier_pile', { compose: K.compo, nom: K.compoNom });
      if (r?.data) { K.analyse = r.data; K.analyseDe = `${K.compoNom}\n${K.compo}`; K.msg = ''; } else K.msg = String(r?.text ?? r?.error ?? '');
      K.focus = 'arkCompris'; o.reload();
    };
    // Un fichier déposé ou choisi : lu comme du texte (64 Ko au plus), jamais ouvert ni lancé.
    const lire = async (f) => { if (!f) return; if (f.size > 64 * 1024) { K.msg = T('pn.tropGros'); o.reload(); return; } K.compo = String(await f.text()); K.analyse = null; K.analyseDe = ''; K.focus = 'arkCompo'; o.reload(); };
    const fichier = el('input', { type: 'file', accept: '.yml,.yaml,text/yaml,text/plain', style: 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none', tabindex: '-1', 'aria-hidden': 'true', onchange: (e) => lire(e.target.files?.[0]) });
    const zone = el('div', {}, el('label', { class: 'ark-lab', for: 'arkCompo' }, T('pn.fichier')), ta,
      el('div', { class: 'ark-form', style: 'margin-top:10px' }, el('label', {}, T('pn.nom'), nomI)),
      el('div', { class: 'ark-row', style: 'margin-top:10px' }, bouton(T('pn.choisir'), () => fichier.click()), fichier));
    zone.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes?.('Files')) e.preventDefault(); });
    zone.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); lire(f); } });
    const icon = { ok: '✓', refus: '✗', change: '!' }, dit = { ok: T('pn.ok'), refus: T('pn.refus'), change: T('pn.changeTon') };
    const compris = el('div', {}, el('div', { class: 'ark-h3', id: 'arkCompris', tabindex: '-1' }, T('pn.compris')),
      a ? el('ul', { class: 'ark-chk' }, ...a.constats.map((c) => el('li', { class: c.ton }, el('i', { 'aria-hidden': 'true' }, icon[c.ton]), el('span', {}, el('span', { class: 'sr' }, `${dit[c.ton]} : `), el('b', {}, c.quoi), ` : ${c.texte}`))))
        : el('p', { class: 'ark-note', id: 'arkCompoAide' }, T('pn.attente')),
      a && !a.ok ? el('div', { class: 'ark-bloque', role: 'note' }, T('pn.bloque')) : null);
    return el('section', { class: 'ark-sec' }, el('h2', {}, T('pn.titre')), el('p', { class: 'ark-lead' }, T('pn.lead')),
      el('div', { class: 'ark-two' }, zone, compris),
      el('div', { class: 'ark-foot' }, pied, bouton(T('pn.verifier'), verifier), dep));
  }
  function vuePiles(d, t, o) {
    const l = d.piles ?? [];
    return [el('section', { class: 'ark-sec' }, el('h2', {}, T('pi.titre'), el('span', { class: 'ark-cnt' }, String(l.length))), el('p', { class: 'ark-lead' }, T('pi.lead')),
      ...(l.length ? l.flatMap((p) => cartePile(p, t, o)).flat(9).filter(Boolean) : [el('p', { class: 'ark-note' }, T('pi.vide'))])),
    nouvellePile(o, d.moteur !== false)];
  }

  // =================================================================================================================
  // Lot K4 : le catalogue. Des applis prêtes, écrites dans Odin : chacune dit ce qu'elle fait, ses images (version
  // épinglée), ses ports (libres sur ce PC), ses volumes et sa mémoire ; « Déployer » = une confirmation d'Odin qui
  // redit images, ports et volumes, puis la progression sur la carte. Les noms d'autres produits ne viennent que des
  // données (« Alternative à »), jamais de MOTS.
  // =================================================================================================================
  Object.assign(MOTS, {
    'pc.k4': 'Le catalogue (des applis à déployer en un geste) est prêt aussi : il viendra avec le moteur.',
    'v.catalogue': 'Catalogue', 'l.catalogue': 'Ajouter depuis le catalogue',
    'ca.titre': 'Catalogue',
    'ca.lead': 'Des applis prêtes, à déployer en un geste : Odin tire leur image (version épinglée) du registre officiel, choisit des ports libres, crée leurs volumes à elles et les démarre dans le bon ordre. Rien ne se met à jour tout seul : tu décides.',
    'ca.categories': 'Catégories', 'ca.tout': 'Tout', 'ca.chercher': 'Chercher une appli', 'ca.aucune': 'Aucune appli ne correspond.',
    'ca.sous': '{categorie} · {memoire} de mémoire au plus', 'ca.conteneurs': '{n} conteneurs',
    'ca.epinglee': 'version épinglée', 'ca.installee': 'déjà installée', 'ca.installees': 'déjà installée ({n})',
    'ca.deployer': 'Déployer', 'ca.copie': 'Une autre copie', 'ca.deployer.nom': 'Déployer {nom}', 'ca.copie.nom': 'Déployer une autre copie de {nom}',
    'ca.details': 'Détails', 'ca.replier': 'Replier', 'ca.details.nom': 'Ce qu\'installe {nom}',
    'ca.images': 'Images', 'ca.ports': 'Ports sur ce PC', 'ca.port': '{hote} → {dedans} · {quoi}', 'ca.deplace': '{voulu} est déjà pris : {hote} à la place',
    'ca.volumes': 'Volumes (gardés si tu la supprimes)', 'ca.memoire': 'Mémoire au plus', 'ca.pile': 'Sa pile : « {pile} »', 'ca.alternative': 'Alternative à',
    'ca.encours': 'Déploiement en cours…', 'ca.fini': 'En marche', 'ca.echec': 'Le déploiement s\'est arrêté : {erreur}',
    'ca.ouvrir': 'Ouvrir', 'ca.ouvrir.nom': 'Ouvrir {nom} (port {port})', 'ca.voirPiles': 'Voir ses piles',
    'ca.bloque': 'Pas déployable ici pour l\'instant : {raison}',
    'ca.acces': 'Qui peut l\'ouvrir',
    'ca.note': 'Les fiches viennent de la liste écrite dans Odin (mise à jour avec Odin) : aucun site n\'est consulté pour la montrer. Une appli qui demanderait des droits sur tout le PC, son disque ou ses dossiers à toi n\'y entre pas. La supprimer se fait dans « Piles » : ses volumes sont gardés, sauf si tu écris son nom.',
  });
  Object.assign(K, { catF: 'tout', catQ: '', catOuv: '' });
  /** Les applis d'une catégorie et d'une recherche (nom, ce qu'elle fait, catégorie, ce qu'elle remplace). Pur. */
  const filtrerApplis = (l, cat, q) => {
    const w = String(q ?? '').trim().toLowerCase();
    return (l ?? []).filter((a) => (cat === 'tout' || a.categorie === cat) && (!w || [a.nom, a.quoi, a.categorie, ...(a.alternativeA ?? [])].join(' ').toLowerCase().includes(w)));
  };
  /** Les ports confirmés, tels qu'ils partent avec « Déployer » : « web:20070 ». Pur. */
  const portsDe = (a) => (a.ports ?? []).map((p) => `${p.cle}:${p.hote}`).join(',');
  Object.assign(logique, { filtrerApplis, portsDe });
  const CSS_K4 = `
.ark-cfil{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:12px 0}
.ark-chip{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:600 13.5px inherit;cursor:pointer}
.ark-chip[aria-pressed="true"]{background:color-mix(in srgb,var(--accent) 16%,var(--panel));border-color:var(--accent)}
.ark-cfil input{flex:1 1 200px;min-width:0;min-height:44px}
.ark-cat{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:12px}
.ark-app{border:1px solid var(--line);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;background:var(--panel)}
.ark-app.on{border-color:var(--accent)}
.ark-app .top{display:flex;gap:12px;align-items:center;min-width:0}.ark-app .top b{font-size:15px;overflow-wrap:anywhere}.ark-app .top small{display:block;color:var(--muted);font-size:12.5px;overflow-wrap:anywhere}
.ark-app p{margin:0;font-size:13.5px;line-height:1.45;overflow-wrap:anywhere}
.ark-app .facts{display:flex;flex-wrap:wrap;gap:4px}.ark-app .facts .ark-tag{margin:0}
.ark-app .acts{display:flex;gap:8px;margin-top:auto}.ark-app .acts .btn{flex:1 1 0;min-width:0}
.ark-app dl{margin:0;display:grid;gap:6px;font-size:13px}.ark-app dt{font-weight:700;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em;margin-top:4px}.ark-app dd{margin:0;overflow-wrap:anywhere}
.ark-app code{font:12.5px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.ark-app .avert{margin:0;font-size:13px;line-height:1.45;padding:8px 10px;border-left:3px solid var(--warn);background:color-mix(in srgb,var(--warn) 10%,transparent);border-radius:6px;color:var(--ink);overflow-wrap:anywhere}
.ark-prog{height:8px;border-radius:4px;background:color-mix(in srgb,var(--ink) 10%,transparent);overflow:hidden}.ark-prog i{display:block;height:100%;background:var(--accent)}
`;
  function carteAppli(a, o) {
    const ouv = K.catOuv === a.id, enc = a.enCours, tourne = Boolean(enc && !enc.fini);
    // (la copie en train d'arriver n'est pas encore « déjà installée »)
    const n = (a.installees ?? []).filter((x) => !(tourne && x === enc.pile)).length;
    const ici = location.hostname || 'localhost';
    const facts = el('div', { class: 'facts' }, tag('ok', T('ca.epinglee')), a.services > 1 ? tag('', T('ca.conteneurs', { n: a.services })) : null, n ? tag('', n > 1 ? T('ca.installees', { n }) : T('ca.installee')) : null);
    const deployer = el('button', { class: 'btn primary', type: 'button', id: `ark-cd-${a.id}`, disabled: !a.pret || tourne, 'aria-label': T(n ? 'ca.copie.nom' : 'ca.deployer.nom', { nom: a.nom }),
      onclick: async () => {
        const r = await geste('naglfar', 'deployer_catalogue', { app: a.id, nom: a.pile, ports: portsDe(a) });
        K.focus = `ark-cd-${a.id}`; if (r.ok !== false) K.catOuv = ''; o.reload();
      } }, n ? T('ca.copie') : T('ca.deployer'));
    const details = el('button', { class: 'btn', type: 'button', id: `ark-cx-${a.id}`, 'aria-expanded': String(ouv), 'aria-label': T('ca.details.nom', { nom: a.nom }), onclick: () => { K.catOuv = ouv ? '' : a.id; K.focus = `ark-cx-${a.id}`; o.reload(); } }, ouv ? T('ca.replier') : T('ca.details'));
    const progres = enc ? el('div', { role: 'status' },
      enc.erreur ? el('p', { class: 'ark-note', style: 'color:var(--bad)' }, T('ca.echec', { erreur: enc.erreur }))
        : [el('div', { class: 'ark-prog', role: 'progressbar', 'aria-label': `${a.nom} · ${enc.pile ?? ''}`, 'aria-valuenow': String(enc.pct ?? 0), 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('i', { style: `width:${Math.max(3, Math.min(100, Number(enc.pct) || 0))}%` })),
          el('small', { class: 'ark-note' }, enc.fini ? T('ca.fini') : `${T('ca.encours')} ${enc.note ?? ''}`)]) : null;
    const corps = ouv ? el('dl', {},
      el('dt', {}, T('ca.images')), ...(a.images ?? []).map((i) => el('dd', {}, el('code', {}, `${i.nom}:${i.etiquette}`))),
      el('dt', {}, T('ca.ports')), ...(a.ports ?? []).map((p) => el('dd', {}, T('ca.port', { hote: p.hote, dedans: p.dedans, quoi: p.quoi }), p.deplace ? el('small', { class: 'ark-note', style: 'display:block' }, T('ca.deplace', { voulu: p.voulu, hote: p.hote })) : null)),
      el('dt', {}, T('ca.volumes')), el('dd', {}, (a.volumes ?? []).join(', ')),
      el('dt', {}, T('ca.memoire')), el('dd', {}, octets(a.memoire)),
      a.acces ? el('dt', {}, T('ca.acces')) : null, a.acces ? el('dd', {}, a.acces) : null,
      el('dt', {}, T('ca.alternative')), el('dd', {}, (a.alternativeA ?? []).join(', ')),
      el('dd', { class: 'ark-note' }, T('ca.pile', { pile: a.pile })), a.premiere ? el('dd', {}, a.premiere) : null, a.note ? el('dd', { class: 'ark-note' }, a.note) : null) : null;
    return el('div', { class: `ark-app ${enc && !enc.fini ? 'on' : ''}`.trim() },
      el('div', { class: 'top' }, mono(a.nom), el('span', { style: 'min-width:0' }, el('b', {}, a.nom), el('small', {}, T('ca.sous', { categorie: a.categorie, memoire: octets(a.memoire) })))),
      el('p', {}, a.quoi), facts, ...(a.avertissements ?? []).map((x) => el('p', { class: 'avert' }, x)), progres, corps,
      a.pret ? null : el('p', { class: 'ark-note' }, T('ca.bloque', { raison: (a.refus ?? [])[0] ?? '' })),
      el('div', { class: 'acts' }, deployer, details),
      enc?.fini && !enc.erreur ? el('div', { class: 'acts' }, enc.port ? el('a', { class: 'btn', href: `http://${ici}:${enc.port}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': T('ca.ouvrir.nom', { nom: a.nom, port: enc.port }), style: 'min-height:44px' }, T('ca.ouvrir')) : null,
        bouton(T('ca.voirPiles'), () => { K.vue = 'piles'; K.pouv = enc.pile ?? ''; K.focus = 'ark-v-piles'; o.reload(); })) : null);
  }
  function vueCatalogue(d, o) {
    const l = d.applis ?? [], cats = ['tout', ...new Set(l.map((a) => a.categorie))];
    const grille = el('div', { class: 'ark-cat' });
    const dessinerGrille = () => { const f = filtrerApplis(l, K.catF, K.catQ); grille.replaceChildren(...(f.length ? f.map((a) => carteAppli(a, o)) : [el('p', { class: 'ark-note' }, T('ca.aucune'))])); };
    const q = el('input', { type: 'search', id: 'arkCatQ', placeholder: T('ca.chercher'), 'aria-label': T('ca.chercher'), autocomplete: 'off', oninput: (e) => { K.catQ = e.target.value; dessinerGrille(); } }); q.value = K.catQ;
    const chips = el('div', { class: 'ark-cfil', role: 'group', 'aria-label': T('ca.categories') },
      ...cats.map((k) => el('button', { type: 'button', class: 'ark-chip', id: `ark-cf-${k}`, 'aria-pressed': String(K.catF === k), onclick: () => { K.catF = k; K.focus = `ark-cf-${k}`; o.reload(); } }, k === 'tout' ? T('ca.tout') : k)), q);
    dessinerGrille();
    // Un déploiement en cours : la carte se relit toutes les 2 secondes (pas pendant qu'on écrit dans la recherche) ;
    // le clavier reste sur le bouton où il était.
    if (l.some((a) => a.enCours && !a.enCours.fini)) {
      K.minuteur = setTimeout(() => {
        const x = document.activeElement; if (!grille.isConnected || K.vue !== 'catalogue' || document.visibilityState === 'hidden' || (x && /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName))) return;
        if (x?.id && /^ark-/.test(x.id)) K.focus = x.id;
        o.reload();
      }, 2000);
    }
    return [el('section', { class: 'ark-sec' }, el('h2', {}, T('ca.titre'), el('span', { class: 'ark-cnt' }, String(l.length))), el('p', { class: 'ark-lead' }, T('ca.lead')),
      chips, grille, el('p', { class: 'ark-note', style: 'margin-top:12px' }, T('ca.note')))];
  }

  // =================================================================================================================
  // Lot K5 : les mises à jour et les limites. « Mises à jour » : ce qu'Odin propose (jamais tout seul : tu décides),
  // les étapes dites avant le geste (copie des volumes, nouvelle image, mêmes réglages, vérification, retour tout seul),
  // une version choisie à la main (jamais « latest »), les copies gardées. « Limites » : le total de tous les
  // conteneurs, chacun, et les volumes qui grandissent vite. Les deux onglets se montrent quand on les ouvre (depuis le
  // tableau de bord), « Mises à jour » aussi dès qu'il y a quelque chose à proposer ou une copie gardée.
  // =================================================================================================================
  Object.assign(MOTS, {
    'pc.k5': 'Les mises à jour sûres (copie des volumes, retour tout seul) et les limites sont prêtes aussi : elles viendront avec le moteur.',
    'v.majs': 'Mises à jour', 'v.limites': 'Limites', 'l.majs': 'Voir les mises à jour', 'l.limites': 'Total et limites',
    'mj.titre': 'Mises à jour', 'mj.lead': 'Avant chaque mise à jour, Odin copie ses volumes ; si la nouvelle version ne tient pas debout {n} secondes, il revient tout seul à l\'ancienne et te le dit.',
    'mj.rien': 'Rien à proposer pour l\'instant. Odin connaît les versions de son catalogue et ce que les registres disent des images déjà là ; pour une autre version, choisis-la plus bas.',
    'mj.catalogue': 'version du catalogue d\'Odin', 'mj.registre': 'image plus récente sous la même étiquette (dit par son registre)',
    'mj.pile': 'pile {pile}', 'mj.fleche': '{avant} → {apres}',
    'mj.maj': 'Mettre à jour', 'mj.maj.nom': 'Mettre à jour {nom}', 'mj.maintenant': 'Mettre à jour maintenant', 'mj.pasMaintenant': 'Pas maintenant',
    'mj.e1': 'Copie de ses volumes, dans le dossier du moteur (place vérifiée avant)', 'mj.e2': 'Nouvelle image récupérée et vérifiée (antivirus)',
    'mj.e3': 'Conteneur recréé avec les mêmes réglages', 'mj.e4': 'Il doit tenir debout {n} secondes ; sinon, retour tout seul à l\'ancienne version et aux volumes copiés',
    'mj.encours': 'En cours', 'mj.fini': 'Fini', 'mj.occupe': 'en train de changer',
    'mj.choisir': 'Choisir une version', 'mj.choisir.lead': 'Odin ne cherche pas les versions sur Internet : écris l\'étiquette exacte voulue (jamais « latest »). Les mêmes étapes et le même retour tout seul s\'appliquent.',
    'mj.conteneur': 'Conteneur', 'mj.version': 'Version voulue (image:version)', 'mj.versionOk': 'Mettre à jour vers cette version', 'mj.aucun': 'Aucun conteneur à mettre à jour.',
    'mj.copies': 'Copies gardées', 'mj.copies.vide': 'Aucune copie gardée.', 'mj.copies.total': '{n} copie(s) · {taille} en tout',
    'mj.copie.quoi': '{date} · {quoi}', 'mj.retirer': 'Retirer', 'mj.retirer.nom': 'Retirer la copie du {date} ({quoi})',
    'mj.r.réussie': 'réussie', 'mj.r.revenue': 'revenue toute seule', 'mj.r.pas faite': 'pas faite', 'mj.r.retour incomplet': 'retour incomplet', 'mj.r.interrompue': 'interrompue', 'mj.r.en cours': 'en cours',
    'mj.nonCopies': 'Pas copiés (dossiers de ta machine) : {liste}',
    'mj.toutSeul': 'Mettre à jour tout seul', 'mj.jamais': 'Jamais : je décide (ton choix)', 'mj.jamais.texte': 'Aucune mise à jour ne part sans ton geste.',
    // Limites
    'li.titre': 'Tous les conteneurs ensemble', 'li.lead': 'Ce que tous les conteneurs prennent, et ce que chacun peut prendre au plus. Au-delà, il ralentit (processeur) ou s\'arrête (mémoire) : il ne gêne jamais Odin ni le PC.',
    'li.cpu': 'Processeur', 'li.cpu.sous': 'de {coeurs} cœurs', 'li.mem': 'Mémoire', 'li.mem.sous': 'utilisés sur {machine} de la machine',
    'li.limites': 'Limites additionnées : {limites} sur {machine} de la machine.', 'li.limites.trop': 'Limites additionnées : {limites}, plus que les {machine} de la machine : si tout se remplit, le système arrêtera des applis.',
    'li.sans': 'Sans limite de mémoire : {liste}.',
    'li.disque': 'Disque', 'li.disque.sous': 'images {images} · volumes {volumes} · copies {copies}', 'li.libre': 'Le disque du moteur : {libre} libres sur {total}.',
    'li.chacun': 'Chacun', 'li.chacun.lead': 'Changer les limites d\'un conteneur se fait sans l\'arrêter, dans sa fiche (Ressources).',
    'li.ligne': 'utilise {mem} · au plus {lim} · {coeurs}', 'li.ligneSans': 'utilise {mem} · sans limite de mémoire · {coeurs}', 'li.coeurs': '{n} cœur(s)', 'li.tousCoeurs': 'tous les cœurs', 'li.arrete': 'arrêté',
    'li.changer': 'Changer', 'li.changer.nom': 'Changer les limites de {nom}',
    'li.volumes': 'Volumes', 'li.grandit': 'grandit', 'li.grandit.texte': '+{parJour} par jour{plein}', 'li.plein': ' · à ce rythme, le disque est plein dans {jours} jours',
    'li.mesures': 'mesures en cours (au moins une heure de recul)', 'li.vol.ligne': '{taille} · {qui}', 'li.personne': 'sans conteneur',
  });
  Object.assign(K, { majOuv: '', majCt: '', majImg: '' });
  /** La clé d'une proposition (pour l'ouvrir) et le geste qu'elle envoie. Pur. */
  const clePropo = (p) => (p.genre === 'catalogue' ? `pile:${p.pile}` : `ct:${p.conteneur}`);
  const gestePropo = (p) => (p.genre === 'catalogue' ? ['mettre_a_jour_pile', { pile: p.pile }] : ['mettre_a_jour', { conteneur: p.conteneur }]);
  /** L'image proposée dans le champ « version voulue » : le nom de l'appli et sa version d'aujourd'hui. Pur. */
  const versionDe = (c) => (c ? `${c.appli}:${c.etiquette || ''}` : '');
  /** Une version écrite à la main : précise, jamais « latest » (la vérification complète est faite par Odin). Pur. */
  const versionPrecise = (v) => { const x = String(v ?? '').trim(); if (/@sha256:[a-f0-9]{64}$/.test(x)) return true; const i = x.lastIndexOf(':'), j = x.lastIndexOf('/'); return i > j && i < x.length - 1 && x.slice(i + 1).toLowerCase() !== 'latest' && /^[a-z0-9][a-z0-9._/:@-]*$/i.test(x); };
  Object.assign(logique, { clePropo, gestePropo, versionDe, versionPrecise });
  const CSS_K5 = `
.ark-maj{border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-top:10px;min-width:0}
.ark-maj .hd{display:flex;gap:12px;align-items:center;min-width:0}.ark-maj .hd b{font-size:15px;overflow-wrap:anywhere}.ark-maj .hd small{display:block;color:var(--muted);font-size:12.5px;overflow-wrap:anywhere}
.ark-maj ol{margin:10px 0 0;padding-left:20px;font-size:13.5px;line-height:1.6}
.ark-maj .ark-row{margin-top:10px}
.ark-sel{min-height:44px;max-width:100%;min-width:0}
.ark-lim{display:grid;grid-template-columns:44px minmax(0,1fr) minmax(120px,220px) auto;gap:12px;align-items:center;border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin-top:8px;min-width:0}
@media (max-width:640px){.ark-lim{grid-template-columns:44px minmax(0,1fr)}.ark-lim .ark-mt,.ark-lim .ark-acts{grid-column:1/-1}}
.ark-stat .ark-note{margin:4px 0 0}
@media (max-width:520px){.ark-tabs{flex-wrap:wrap;overflow-x:visible}}
`;
  const nomCopie = (c) => (c.pile ? T('mj.pile', { pile: c.pile }) : c.conteneurs.map((x) => x.nom).join(', '));
  function vueMajs(d, o, auto) {
    const ouvrir = (k) => { K.majOuv = K.majOuv === k ? '' : k; K.focus = `ark-mo-${k}`; o.reload(); };
    const carte = (p) => {
      const k = clePropo(p), ouv = K.majOuv === k, [action, input] = gestePropo(p);
      const titre = p.genre === 'catalogue' ? (p.appNom ? `${p.appNom} · ${T('mj.pile', { pile: p.pile })}` : T('mj.pile', { pile: p.pile })) : p.conteneur;
      const lignes = p.genre === 'catalogue' ? p.changes.map((c) => T('mj.fleche', { avant: c.avant, apres: c.apres })) : [p.image];
      const nomGeste = p.genre === 'catalogue' ? p.pile : p.conteneur;
      return el('div', { class: 'ark-maj' },
        el('div', { class: 'hd' }, mono(nomGeste), el('span', { style: 'min-width:0' }, el('b', {}, titre), ...lignes.map((l) => el('small', {}, l)), el('small', {}, p.genre === 'catalogue' ? T('mj.catalogue') : T('mj.registre')))),
        ouv ? [el('ol', {}, el('li', {}, T('mj.e1')), el('li', {}, T('mj.e2')), el('li', {}, T('mj.e3')), el('li', {}, T('mj.e4', { n: Number(d.sante).toLocaleString('fr-FR') }))),
          el('div', { class: 'ark-row' }, bouton(T('mj.maintenant'), () => geste('naglfar', action, input, (r) => { if (r.ok !== false) K.majOuv = ''; K.focus = 'ark-v-majs'; o.reload(); }), { cls: 'primary' }),
            el('button', { class: 'btn', type: 'button', id: `ark-mo-${k}`, onclick: () => ouvrir(k) }, T('mj.pasMaintenant')))]
          : el('div', { class: 'ark-row' }, el('button', { class: 'btn', type: 'button', id: `ark-mo-${k}`, 'aria-expanded': 'false', 'aria-label': T('mj.maj.nom', { nom: nomGeste }), onclick: () => ouvrir(k) }, T('mj.maj'))));
    };
    // (une mise à jour finie se lit dans « Copies gardées » : ici, seulement celles qui tournent)
    const enc = (d.enCours ?? []).filter((j) => !j.fini).map((j) => el('div', { class: 'ark-maj', role: 'status' }, el('div', { class: 'hd' }, mono(j.nom), el('span', { style: 'min-width:0' }, el('b', {}, j.nom), el('small', {}, j.erreur ? j.erreur : `${j.fini ? T('mj.fini') : T('mj.encours')} · ${j.note ?? ''}`))),
      j.erreur ? null : el('div', { class: 'ark-prog', role: 'progressbar', 'aria-label': j.nom, 'aria-valuenow': String(j.pct ?? 0), 'aria-valuemin': '0', 'aria-valuemax': '100', style: 'margin-top:10px' }, el('i', { style: `width:${Math.max(3, Math.min(100, Number(j.pct) || 0))}%` }))));
    // Choisir une version (pour une image tirée à la main : Odin dit seulement ce qu'il sait)
    const cts = d.conteneurs ?? [];
    if (!cts.some((c) => c.nom === K.majCt)) { K.majCt = cts[0]?.nom ?? ''; K.majImg = versionDe(cts[0]); }
    const choisi = cts.find((c) => c.nom === K.majCt);
    if (choisi && !K.majImg) K.majImg = versionDe(choisi);
    const champ = el('input', { id: 'arkMajImg', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'arkMajConnu' }); champ.value = K.majImg;
    const sel = el('select', { id: 'arkMajCt', class: 'ark-sel', onchange: (e) => { K.majCt = e.target.value; K.majImg = versionDe(cts.find((c) => c.nom === K.majCt)); K.focus = 'arkMajCt'; o.reload(); } },
      ...cts.map((c) => { const x = el('option', { value: c.nom }, c.pile ? `${c.nom} (${T('mj.pile', { pile: c.pile })})` : c.nom); if (c.nom === K.majCt) x.setAttribute('selected', ''); return x; }));
    const ok = el('button', { class: 'btn primary', type: 'submit', disabled: !choisi || !versionPrecise(K.majImg) || K.majImg.trim() === choisi?.image || choisi?.occupe }, T('mj.versionOk'));
    champ.addEventListener('input', () => { K.majImg = champ.value; ok.disabled = !choisi || !versionPrecise(K.majImg) || K.majImg.trim() === choisi.image || choisi.occupe; });
    const form = cts.length ? el('form', { class: 'ark-form', onsubmit: (e) => { e.preventDefault(); if (ok.disabled) return; geste('naglfar', 'mettre_a_jour_version', { conteneur: K.majCt, image: K.majImg.trim() }, () => { K.focus = 'arkMajImg'; o.reload(); }); } },
      el('label', {}, T('mj.conteneur'), sel), el('label', {}, T('mj.version'), champ), ok) : el('p', { class: 'ark-note' }, T('mj.aucun'));
    // Les copies gardées
    const cp = d.copies ?? [], tot = cp.reduce((a, c) => a + (c.copiee ? c.octets : 0), 0);
    const tonR = { 'réussie': 'ok', revenue: 'warn', 'pas faite': '', 'retour incomplet': 'bad', interrompue: 'bad', 'en cours': 'warn' };
    const ligneCopie = (c) => {
      const date = dateCourte(c.quand);
      return el('div', { class: 'ark-vol' }, icone('volume'),
        el('span', { class: 'ark-nm' }, el('b', {}, T('mj.copie.quoi', { date, quoi: nomCopie(c) })), tag(tonR[c.resultat] ?? '', T(`mj.r.${c.resultat}`)),
          el('small', {}, `${c.conteneurs.map((x) => T('mj.fleche', { avant: x.avant, apres: x.apres })).join(' ; ')} · ${octets(c.copiee ? c.octets : 0)}`),
          c.raison ? el('small', {}, c.raison) : null, c.dossiersNonCopies?.length ? el('small', {}, T('mj.nonCopies', { liste: c.dossiersNonCopies.join(', ') })) : null),
        el('span', {}),
        el('span', { class: 'ark-acts' }, c.resultat === 'en cours' ? null : el('button', { class: 'btn danger', type: 'button', id: `ark-cr-${c.id}`, 'aria-label': T('mj.retirer.nom', { date, quoi: nomCopie(c) }), onclick: () => geste('naglfar', 'retirer_copie', { copie: c.id }, () => { K.focus = 'ark-v-majs'; o.reload(); }) }, T('mj.retirer'))));
    };
    if ((d.enCours ?? []).some((j) => !j.fini)) K.minuteur = setTimeout(() => { const x = document.activeElement; if (K.vue !== 'majs' || document.visibilityState === 'hidden' || (x && /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName))) return; if (x?.id && /^ark/.test(x.id)) K.focus = x.id; o.reload(); }, 2000);
    const props = d.propositions ?? [];
    return [el('section', { class: 'ark-sec' }, el('h2', {}, T('mj.titre'), el('span', { class: 'ark-cnt' }, String(props.length))), el('p', { class: 'ark-lead' }, T('mj.lead', { n: Number(d.sante).toLocaleString('fr-FR') })),
      ...enc, ...(props.length ? props.map(carte) : [el('p', { class: 'ark-note' }, T('mj.rien'))]),
      el('div', { class: 'ark-h3' }, T('mj.toutSeul')), ...zoneAuto(auto, o)),
    el('section', { class: 'ark-sec' }, el('h2', {}, T('mj.choisir')), el('p', { class: 'ark-lead' }, T('mj.choisir.lead')), form,
      choisi ? el('p', { class: 'ark-note', id: 'arkMajConnu' }, choisi.connu) : null),
    el('section', { class: 'ark-sec' }, el('h2', {}, T('mj.copies'), el('span', { class: 'ark-cnt' }, String(cp.length))), el('p', { class: 'ark-lead' }, `${d.copiesRegle ?? ''}${cp.length ? ` ${T('mj.copies.total', { n: cp.length, taille: octets(tot) })}` : ''}`),
      ...(cp.length ? cp.map(ligneCopie) : [el('p', { class: 'ark-note' }, T('mj.copies.vide'))]))];
  }
  // =================================================================================================================
  // Suite du 02/12 (ses réponses) : « Mettre à jour tout seul », dans l'onglet Mises à jour, sous son titre déjà là.
  // Une case par conteneur (au propriétaire seul, décochée par défaut), les heures creuses, et ce qui a été fait tout
  // seul. Un autre que le propriétaire voit « réservé au propriétaire », en clair.
  // =================================================================================================================
  Object.assign(MOTS, {
    'au.reserve': 'Réservé au propriétaire : les cases « Mettre à jour tout seul », les heures creuses et ce qui a été fait tout seul se règlent avec sa session.',
    'au.lead': 'Coche un conteneur pour qu\'Arche le mette à jour toute seule aux heures creuses, quand son registre connaît une image plus récente sous la même étiquette : la même mise à jour qu\'à la main (copie de ses volumes, vérification, retour tout seul si elle ne tient pas), jamais une autre image ni d\'autres réglages, un seul à la fois, {plafond} au plus par nuit, jamais deux fois une version qui a cassé. Tu es prévenu après, à chaque fois.',
    'au.case.nom': 'Mettre à jour {nom} tout seul',
    'au.coche.depuis': 'coché le {date}', 'au.nouvelle': 'une version plus récente est connue', 'au.casse': 'la version connue a cassé : pas retentée sans toi',
    'au.heures': 'Heures creuses (heure d\'Odin)', 'au.de': 'De (heure)', 'au.a': 'À (heure)', 'au.heures.ok': 'Enregistrer les heures', 'au.heures.texte': 'Aujourd\'hui : {heures}.',
    'au.journal': 'Ce qui a été fait tout seul', 'au.journal.vide': 'Rien pour l\'instant.',
    'au.q.mise à jour': 'mis à jour', 'au.q.revenue': 'a cassé, revenu tout seul', 'au.q.pas faite': 'pas faite', 'au.q.sautée': 'sautée', 'au.q.décochée': 'décoché',
    'au.aucun': 'Aucun conteneur.',
  });
  Object.assign(K, { autoEnvoi: false });
  const CSS_AUTO = `
.ark-auto{display:flex;gap:12px;align-items:center;min-height:44px;border:1px solid var(--line);border-radius:14px;padding:8px 12px;margin-top:8px;min-width:0;cursor:pointer}
.ark-auto input[type=checkbox]{width:22px;height:22px;flex:none;margin:0;accent-color:var(--accent)}
.ark-auto span{min-width:0}.ark-auto b{display:block;font-size:14.5px;overflow-wrap:anywhere}.ark-auto small{display:block;color:var(--muted);font-size:12.5px;overflow-wrap:anywhere}
.ark-auto.off{cursor:not-allowed;opacity:.75}
.ark-heures{display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-top:8px}.ark-heures label{display:flex;flex-direction:column;gap:4px;font-size:13px}
.ark-heures input{min-height:44px;width:96px}
.ark-aj{list-style:none;margin:8px 0 0;padding:0;font-size:13.5px}.ark-aj li{border-top:1px solid var(--line);padding:8px 0;overflow-wrap:anywhere}.ark-aj small{display:block;color:var(--muted)}
.ark-reserve{margin:0;color:var(--muted);font-size:13.5px;white-space:normal}.ark-term .ark-reserve{color:#e5e7eb;font-size:14px}
`;
  /** La zone « Mettre à jour tout seul ». `auto` : la réponse de « auto_maj » (refusée à un autre que le propriétaire). */
  function zoneAuto(auto, o) {
    if (!auto || auto.ok === false || !auto.data) return [el('p', { class: 'ark-reserve', role: 'status' }, !auto || /propri|session/i.test(String(auto.text ?? '')) ? T('au.reserve') : String(auto.text ?? auto.error ?? ''))];
    const d = auto.data, cts = d.conteneurs ?? [], coches = cts.filter((c) => c.coche);
    const regle = coches.length ? String(d.regle ?? '') : `${T('mj.jamais')}. ${T('mj.jamais.texte')}`;
    const fini = (id) => () => { K.autoEnvoi = false; K.focus = id; o.reload(); };
    const ligne = (c) => {
      const id = `ark-auto-${c.nom}`;
      const box = el('input', { type: 'checkbox', id, disabled: Boolean(c.pourquoiPas) || K.autoEnvoi, 'aria-label': T('au.case.nom', { nom: c.nom }) });
      box.checked = Boolean(c.coche);
      box.addEventListener('change', () => {
        const voulu = box.checked; box.checked = !voulu; // (la case ne change qu'une fois la réponse d'Odin reçue)
        if (K.autoEnvoi) return;
        K.autoEnvoi = true; box.disabled = true;
        geste('naglfar', 'auto_maj_cocher', { conteneur: c.nom, oui: voulu }, fini(id)).catch(fini(id));
      });
      const infos = [c.image, c.coche && c.depuis ? T('au.coche.depuis', { date: dateCourte(c.depuis) }) : '', c.nouvelle ? (c.casse ? T('au.casse') : T('au.nouvelle')) : ''].filter(Boolean).join(' · ');
      return el('label', { class: `ark-auto${c.pourquoiPas ? ' off' : ''}`, for: id }, box, el('span', {}, el('b', {}, c.nom), el('small', {}, infos), c.pourquoiPas ? el('small', {}, c.pourquoiPas) : null));
    };
    const de = el('input', { id: 'arkAutoDe', type: 'number', min: '0', max: '23', step: '1', inputmode: 'numeric' }), a = el('input', { id: 'arkAutoA', type: 'number', min: '0', max: '23', step: '1', inputmode: 'numeric' });
    de.value = String(d.heures?.debut ?? 3); a.value = String(d.heures?.fin ?? 5);
    const ok = el('button', { class: 'btn', type: 'submit', id: 'arkAutoOk' }, T('au.heures.ok'));
    const form = el('form', { class: 'ark-heures', onsubmit: (e) => {
      e.preventDefault(); if (K.autoEnvoi) return;
      K.autoEnvoi = true; ok.disabled = true;
      geste('naglfar', 'auto_maj_heures', { debut: Number(de.value), fin: Number(a.value) }, fini('arkAutoOk')).catch(fini('arkAutoOk'));
    } }, el('label', {}, T('au.de'), de), el('label', {}, T('au.a'), a), ok);
    const j = d.journal ?? [];
    const lj = (x) => el('li', {}, el('b', {}, `${dateCourte(x.at)} · ${x.conteneur} · ${T(`au.q.${x.quoi}`)}`), x.avant ? el('small', {}, T('mj.fleche', { avant: x.avant, apres: x.apres })) : null, x.raison ? el('small', {}, x.raison) : null);
    return [el('p', { style: 'margin:0;font-size:13.5px' }, regle),
      el('p', { class: 'ark-note' }, T('au.lead', { plafond: String(d.plafond ?? 3) })),
      ...(cts.length ? cts.map(ligne) : [el('p', { class: 'ark-note' }, T('au.aucun'))]),
      el('div', { class: 'ark-h3', style: 'margin-top:14px' }, T('au.heures')), el('p', { class: 'ark-note' }, T('au.heures.texte', { heures: d.heuresTexte ?? '' })), form,
      el('div', { class: 'ark-h3', style: 'margin-top:14px' }, T('au.journal')),
      j.length ? el('ul', { class: 'ark-aj' }, ...j.map(lj)) : el('p', { class: 'ark-note' }, T('au.journal.vide'))];
  }
  function vueLimites(d, o) {
    const t = d.total ?? {}, dq = t.disque ?? {};
    const k = (cls, label, valeur, sous, bar, extra) => el('div', { class: `ark-stat ${cls}`.trim() }, el('small', {}, label), el('b', {}, valeur), bar ?? null, el('small', {}, sous), ...(extra ?? []));
    const trop = t.limites > t.memoireMachine;
    const stats = el('div', { class: 'ark-stats', style: 'grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))' },
      k('', T('li.cpu'), t.cpu !== undefined ? pct(t.cpu) : T('m.sans'), T('li.cpu.sous', { coeurs: t.coeurs }), barre(t.cpu ?? 0, 100)),
      k(trop ? 'warn' : '', T('li.mem'), octets(t.memoire), T('li.mem.sous', { machine: octets(t.memoireMachine) }), barre(t.memoire, t.memoireMachine, trop ? 'warn' : 'ok'),
        [el('p', { class: 'ark-note' }, trop ? T('li.limites.trop', { limites: octets(t.limites), machine: octets(t.memoireMachine) }) : T('li.limites', { limites: octets(t.limites), machine: octets(t.memoireMachine) })),
          t.sansLimite?.length ? el('p', { class: 'ark-note' }, T('li.sans', { liste: t.sansLimite.join(', ') })) : null]),
      k('', T('li.disque'), octets(dq.conteneurs), T('li.disque.sous', { images: octets(dq.images), volumes: octets(dq.volumes), copies: octets(dq.copies) }), dq.total ? barre(dq.total - (dq.libre ?? 0), dq.total) : null,
        [dq.libre !== undefined ? el('p', { class: 'ark-note' }, T('li.libre', { libre: octets(dq.libre), total: octets(dq.total) })) : null]));
    const ligne = (c) => {
      const lim = c.limiteMemoire, tons = lim && c.memoire / lim >= 0.95 ? 'bad' : lim && c.memoire / lim > 0.75 ? 'warn' : 'ok';
      return el('div', { class: 'ark-lim' }, mono(c.nom),
        el('span', { class: 'ark-nm' }, el('b', {}, c.nom), c.pile ? tag('', T('tag.pile', { pile: c.pile })) : null,
          el('small', {}, c.enMarche ? T(lim ? 'li.ligne' : 'li.ligneSans', { mem: octets(c.memoire), lim: lim ? octets(lim) : '', coeurs: c.coeurs ? T('li.coeurs', { n: String(c.coeurs).replace('.', ',') }) : T('li.tousCoeurs') }) : T('li.arrete'))),
        el('span', { class: 'ark-mt' }, barre(c.enMarche ? c.memoire : 0, lim || t.memoireMachine || 1, tons)),
        el('span', { class: 'ark-acts' }, bouton(T('li.changer'), () => { K.vue = 'tableau'; K.fiche = c.nom; K.ftab = 'ressources'; K.msg = ''; arreterMinuteur(); o.reload(); }, { label: T('li.changer.nom', { nom: c.nom }) })));
    };
    const vol = (v) => el('div', { class: 'ark-vol' }, icone('volume'),
      el('span', { class: 'ark-nm' }, el('b', {}, v.nom), v.grandit ? tag('warn', T('li.grandit')) : null,
        el('small', {}, T('li.vol.ligne', { taille: octets(v.octets), qui: v.utilisePar?.length ? v.utilisePar.join(', ') : T('li.personne') })),
        v.grandit ? el('small', {}, T('li.grandit.texte', { parJour: octets(v.parJour), plein: v.joursAvantPlein !== undefined ? T('li.plein', { jours: String(v.joursAvantPlein).replace('.', ',') }) : '' }))
          : v.recul < 1 ? el('small', {}, T('li.mesures')) : null),
      el('span', {}), el('span', {}));
    return [el('section', { class: 'ark-sec' }, el('h2', {}, T('li.titre')), el('p', { class: 'ark-lead' }, T('li.lead')), stats),
      el('section', { class: 'ark-sec' }, el('h2', {}, T('li.chacun'), el('span', { class: 'ark-cnt' }, String((d.conteneurs ?? []).length))), el('p', { class: 'ark-lead' }, T('li.chacun.lead')),
        ...((d.conteneurs ?? []).length ? d.conteneurs.map(ligne) : [el('p', { class: 'ark-note' }, T('l.vide'))])),
      el('section', { class: 'ark-sec' }, el('h2', {}, T('li.volumes'), el('span', { class: 'ark-cnt' }, String((d.volumes ?? []).length))), el('p', { class: 'ark-lead' }, d.mesuresRegle ?? ''),
        ...((d.volumes ?? []).length ? d.volumes.map(vol) : [el('p', { class: 'ark-note' }, T('vo.vide'))]))];
  }

  // =================================================================================================================
  // Parité (02/12, même maquette, sa mise en page gardée) : tous les journaux. L'onglet « Tous les journaux » se montre
  // quand on l'ouvre (bouton « Tous les journaux » sous « Ce qui tourne », comme « Total et limites ») : le journal de
  // tous les conteneurs mêlé par heure, une recherche (un mot), « erreurs seulement », pause, téléchargement. La boîte
  // se relit toutes les 5 secondes quand la page est visible ; la recherche ne redessine que la boîte (le clavier reste).
  // =================================================================================================================
  Object.assign(MOTS, {
    'l.journaux': 'Tous les journaux', 'v.journaux': 'Tous les journaux',
    'jt.titre': 'Tous les journaux', 'jt.lead': 'Le journal de tous les conteneurs, mêlé par heure. Les secrets des variables sont masqués avant la recherche.',
    'jt.chercher': 'Chercher dans tous les journaux', 'jt.erreurs': 'Erreurs seulement', 'jt.tous': 'Tous les conteneurs', 'jt.conteneur': 'Conteneur',
    'jt.compte': '{n} ligne(s) sur {lus} lue(s)', 'jt.compte.q': '{n} ligne(s) avec « {q} » sur {lus} lue(s)', 'jt.coupe': ' · les {max} dernières',
    'jt.laisses': ' · {n} conteneur(s) pas lus ({max} au plus à la fois)', 'jt.vide': 'Rien à montrer pour l\'instant.', 'jt.rien': 'Aucune ligne ne correspond.',
    'jt.borne': 'Les {n} dernières lignes de chaque conteneur au plus, relues toutes les 5 secondes ; la recherche ne tient pas compte des majuscules.',
    'jt.lecture': 'Lecture…', 'jt.aucun': 'Aucun conteneur : rien à lire.',
  });
  const CSS_JT = `
.ark-jt .ark-logbar select{min-height:44px;max-width:220px}.ark-jt .ark-logbar label{display:inline-flex;align-items:center;gap:6px;min-height:44px;font-size:13.5px;cursor:pointer}
.ark-jt .ark-logbar label input{width:20px;height:20px;min-height:0;flex:none}
.ark-term .c{color:#79c0ff;font-weight:600}
`;
  /** Le texte d'un bout de journal de tous les conteneurs (pour le téléchargement). Pur. */
  const texteTous = (lignes) => lignes.map((l) => `${l.at} ${l.conteneur} ${l.flux === 'erreur' ? '!' : ' '} ${l.texte}`).join('\n');
  Object.assign(logique, { texteTous });
  function vueJournaux(d0, o) {
    if (K.jtq === undefined) Object.assign(K, { jtq: '', jterr: false, jtct: '', jtPause: false });
    let d = d0, seq = 0, attente = 0;
    const boite = el('div', { class: 'ark-term', role: 'log', 'aria-live': 'off', 'aria-label': T('jt.titre'), tabindex: '0' });
    const compte = el('p', { class: 'ark-note', role: 'status' });
    const etat = el('span', { class: 'ark-live', role: 'status' }, el('i'), '');
    let premier = true;
    const dessiner = () => {
      const l = d?.lignes ?? [];
      // (relecture : on ne ramène en bas que si on y était déjà — qui remonte lire une ligne plus ancienne y reste)
      const enBas = premier || boite.scrollHeight - boite.scrollTop - boite.clientHeight < 24, haut = boite.scrollTop;
      premier = false;
      boite.replaceChildren(...(l.length ? l.map((x) => el('div', {}, el('span', { class: 't' }, heure(x.at)), ' ', el('span', { class: 'c' }, x.conteneur), ' ', el('span', { class: x.flux === 'erreur' ? 'e' : '' }, x.texte)))
        : [el('span', { class: 't' }, !(d?.conteneurs ?? []).length ? T('jt.aucun') : K.jtq || K.jterr ? T('jt.rien') : T('jt.vide'))]));
      boite.scrollTop = enBas ? boite.scrollHeight : haut;
      compte.textContent = d ? `${K.jtq ? T('jt.compte.q', { n: d.trouve, q: K.jtq, lus: d.lus }) : T('jt.compte', { n: d.lignes.length, lus: d.lus })}${d.coupe ? T('jt.coupe', { max: d.lignes.length }) : ''}${d.laisses ? T('jt.laisses', { n: d.laisses, max: 30 }) : ''}` : T('jt.lecture');
      etat.classList.toggle('off', K.jtPause); etat.lastChild.textContent = K.jtPause ? T('j.pause') : T('j.direct');
    };
    // Un seul appel à la fois ; une réponse plus ancienne que la dernière demande est jetée.
    // (relecture : un appel en vol ? la demande suivante attend sa fin, puis part une fois avec ce qui est tapé alors)
    let enVol = false, encore = false;
    const lire = async () => {
      if (enVol) { encore = true; return; }
      enVol = true;
      try {
        do {
          encore = false;
          const n = ++seq;
          const r = await post('naglfar', 'journaux_tous', { q: K.jtq, erreurs: K.jterr, conteneurs: K.jtct }).catch(() => undefined);
          if (n !== seq || !boite.isConnected) return;
          if (r?.data) { d = r.data; dessiner(); } else compte.textContent = String(r?.text ?? r?.error ?? '');
        } while (encore && boite.isConnected);
      } finally { enVol = false; }
    };
    const suivre = () => {
      arreterMinuteur();
      if (!boite.isConnected || K.vue !== 'journaux' || K.jtPause) return;
      K.minuteur = setTimeout(async () => { if (!boite.isConnected || K.vue !== 'journaux') return; if (document.visibilityState !== 'hidden') await lire(); suivre(); }, 5000);
    };
    const relire = () => { clearTimeout(attente); attente = setTimeout(async () => { await lire(); suivre(); }, 350); };
    const q = el('input', { id: 'arkJtQ', type: 'search', maxlength: '200', placeholder: T('jt.chercher'), 'aria-label': T('jt.chercher'), value: K.jtq, oninput: (e) => { K.jtq = e.target.value; relire(); } });
    const err = el('input', { id: 'arkJtErr', type: 'checkbox', onchange: (e) => { K.jterr = e.target.checked; relire(); } }); err.checked = K.jterr;
    const choix = el('select', { id: 'arkJtCt', 'aria-label': T('jt.conteneur'), onchange: (e) => { K.jtct = e.target.value; relire(); } },
      el('option', { value: '' }, T('jt.tous')), ...(d?.conteneurs ?? []).map((c) => el('option', { value: c.nom }, c.nom)));
    choix.value = (d?.conteneurs ?? []).some((c) => c.nom === K.jtct) ? K.jtct : '';
    const pause = bouton(K.jtPause ? T('j.reprendre') : T('j.pauser'), () => { K.jtPause = !K.jtPause; pause.textContent = K.jtPause ? T('j.reprendre') : T('j.pauser'); dessiner(); if (!K.jtPause) { lire().then(suivre); } else arreterMinuteur(); }, {});
    pause.id = 'arkJtPause';
    const dl = bouton(T('j.telecharger'), () => { const u = URL.createObjectURL(new Blob([texteTous(d?.lignes ?? [])], { type: 'text/plain;charset=utf-8' })); const a = el('a', { href: u, download: 'journaux-conteneurs.txt' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); });
    dessiner(); suivre();
    return [el('section', { class: 'ark-sec ark-jt' }, el('h2', {}, T('jt.titre')), el('p', { class: 'ark-lead' }, T('jt.lead')),
      el('div', { class: 'ark-logbar' }, etat, q, choix, el('label', { for: 'arkJtErr' }, err, T('jt.erreurs')), pause, dl), boite, compte, el('p', { class: 'ark-note' }, T('jt.borne', { n: 400 })))];
  }

  window.OdinPages.naglfar = async ({ host, generic, reload, info }) => {
    arreterMinuteur();
    // (lot K4 : la page se redessine aussi d'elle-même pendant une installation ; le clavier reste où il était)
    const avant = document.activeElement;
    if (!K.focus && avant?.id && /^ark/.test(avant.id) && avant.isConnected) K.focus = avant.id;
    const nom = info?.name || MOTS.nom;
    const r = await post('naglfar', 'tableau');
    if (!r?.data) return false; // un Odin d'avant le lot K1 : la page générique, comme avant
    css();
    if (!document.getElementById('arkCss2')) document.head.append(el('style', { id: 'arkCss2' }, CSS_K2));
    if (!document.getElementById('arkCss3')) document.head.append(el('style', { id: 'arkCss3' }, CSS_K3));
    if (!document.getElementById('arkCss4')) document.head.append(el('style', { id: 'arkCss4' }, CSS_K4));
    if (!document.getElementById('arkCss5')) document.head.append(el('style', { id: 'arkCss5' }, CSS_K5));
    if (!document.getElementById('arkCssJt')) document.head.append(el('style', { id: 'arkCssJt' }, CSS_JT));
    if (!document.getElementById('arkCssAuto')) document.head.append(el('style', { id: 'arkCssAuto' }, CSS_AUTO));
    const t = r.data, root = el('div', { class: 'ark' }), o = { reload, nom, vues: vuesDe(t) };
    host.append(root);
    if (K.msg) root.append(el('p', { class: 'ark-msg', role: 'status' }, K.msg));
    if (!t.moteur) { root.append(carteSansMoteur(t)); return true; }
    if (t.erreur) root.append(el('p', { class: 'ark-msg', role: 'alert' }, T('erreurLecture', { raison: t.erreur })));
    if (!K.fiche && K.vue !== 'tableau') {
      root.append(ongletsVues(o));
      const d = await post('naglfar', K.vue === 'volumes' ? 'volumes' : K.vue === 'piles' ? 'piles' : K.vue === 'catalogue' ? 'catalogue' : K.vue === 'majs' ? 'mises_a_jour' : K.vue === 'limites' ? 'limites' : K.vue === 'journaux' ? 'journaux_tous' : 'reseaux', K.vue === 'journaux' ? { q: K.jtq ?? '', erreurs: K.jterr === true, conteneurs: K.jtct ?? '' } : undefined);
      // le fichier d'une pile ouverte : lu à part, au propriétaire seul (refusé à un membre : la page le dit)
      // (suite du 02/12) les mises à jour toutes seules : lues à part, au propriétaire seul (refusé à un membre : la page le dit)
      const auto = K.vue === 'majs' && d?.data ? await post('naglfar', 'auto_maj').catch(() => undefined) : undefined;
      if (d?.data && K.vue === 'piles' && K.pouv) {
        const p = (d.data.piles ?? []).find((x) => x.nom === K.pouv);
        if (p) { const f = await post('naglfar', 'fichier_pile', { pile: p.nom }); p.fichier = f?.ok !== false && typeof f?.data?.fichier === 'string' ? f.data.fichier : null; }
      }
      if (d?.data) root.append(...(K.vue === 'volumes' ? vueVolumes(d.data, o) : K.vue === 'piles' ? vuePiles(d.data, t, o) : K.vue === 'catalogue' ? vueCatalogue(d.data, o) : K.vue === 'majs' ? vueMajs(d.data, o, auto) : K.vue === 'limites' ? vueLimites(d.data, o) : K.vue === 'journaux' ? vueJournaux(d.data, o) : vueReseaux(d.data, o)));
      else root.append(el('p', { class: 'ark-msg', role: 'alert' }, String(d?.text ?? d?.error ?? '')));
      refocus();
      return true;
    }
    if (!K.fiche) { root.append(ongletsVues(o)); refocus(); }
    if (K.fiche) {
      const f = await post('naglfar', 'fiche', { conteneur: K.fiche });
      if (f?.data) { root.append(...fiche(f.data, t, o).filter(Boolean)); return true; }
      K.msg = T('f.introuvable'); K.fiche = ''; K.supp = '';
    }
    // Le tableau : les services mis à l'échelle d'abord (s'il y en a), puis ce qui tourne, les arrêtés, les mises à jour.
    const sv = await post('naglfar', 'services').catch(() => ({})), list = sv.data ?? [];
    if (list.length) { const h = el('div', {}); await pageServices({ host: h, reload, nom }, list); root.append(h); }
    root.append(...tableau(t, o));
    // Le reste de l'appli (lancer une appli, images, nouvelles versions…), dessous ; les conteneurs y sont déjà au-dessus.
    const reste = generic.filter((n) => !(n.querySelector?.('h2')?.textContent === 'Conteneurs'));
    if (reste.length) host.append(el('h2', { style: 'margin:8px 0 10px;font-size:17px' }, T('reste.titre')), ...reste);
    // Le tableau se relit tout seul toutes les 5 secondes quand la page est visible (et pas pendant qu'on écrit).
    K.minuteur = setTimeout(() => {
      const a = document.activeElement;
      if (!root.isConnected || K.fiche || document.visibilityState === 'hidden' || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      reload();
    }, 5000);
    return true;
  };
  window.OdinArche = { MOTS, logique, etat: K };
})();
