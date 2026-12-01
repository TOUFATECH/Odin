// Hygie (identifiant interne eir) dans l'interface : la santé de la machine d'Odin d'un coup d'œil, sur un seul écran.
// - En haut : la machine (nom, système, allumée depuis), puis l'aperçu (chaque cœur, processeur, mémoire, échange) et
//   quatre cartes : processeur (utilisateur, système, attente disque, temps volé), mémoire, échange, charge 1 / 5 / 15 min.
// - À gauche : réseau (en bits ou en octets par seconde), débit des disques, place des disques (utilisée ou libre),
//   capteurs, RAID, SMART, carte graphique, batterie, personnes connectées.
// - À droite : le résumé des tâches et les processus (tri automatique, processeur, mémoire, nom, temps ; filtre ;
//   « Arrêter » demande ton accord, comme avant).
// - Dessous : les courbes (1 h, 24 h, 7 j, 30 j, 1 an) et les seuils (bleu, orange, rouge) de chaque mesure.
// Chaque valeur porte la couleur de son niveau (bon vert, à suivre bleu, attention orange, grave rouge), calculé par Odin.
// Une mesure non lue (les capteurs sous Windows, ou le processeur au tout premier passage) est dite non lue : jamais un zéro.
// Sous Windows, la carte « Charge » montre la file d'attente du processeur, nommée pour ce qu'elle est.
// Le tableau se relit toutes les 5 secondes quand la page est visible ; « Pause » l'arrête. Un appel à la fois, 20 s au plus.
// Sur un autre poste (« Sur quel poste ? », au même endroit pour toute la page) : un poste suivi montre ses mesures du
// dernier passage (relu toutes les 5 minutes par SSH) ou « pas joignable depuis … » ; un poste non suivi garde la page
// générique, lue à la demande, comme avant. Les noms et commandes sont toujours écrits comme du TEXTE.
(() => {
  'use strict';
  window.OdinPages = window.OdinPages || {};
  const el = (t, a = {}, ...kids) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) { if (v == null || v === false) continue; if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else n.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(9)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  // La réponse garde le code HTTP (`statut`) : un refus (401, 403) se dit autrement qu'une panne.
  // Un délai maximal : une lecture qui ne revient pas ne bloque pas la page (elle le dit et la relecture suivante repart).
  const post = async (action, input = {}, confirm = false) => {
    const fin = new AbortController(), minuteur = setTimeout(() => fin.abort(), 20_000);
    try {
      const res = await fetch('/api/valhalla/act', { method: 'POST', signal: fin.signal, headers: { 'content-type': 'application/json', 'x-odin': '1' }, body: JSON.stringify({ module: 'eir', action, input, confirm }) });
      let j = {}; try { j = await res.json(); } catch { /* réponse vide */ }
      return { ...(j && typeof j === 'object' ? j : {}), statut: res.status };
    } catch (e) { return { ok: false, text: fin.signal.aborted ? 'Odin n\'a pas répondu à temps.' : String(e?.message ?? e), statut: 0 }; } finally { clearTimeout(minuteur); }
  };
  const act = async (action, input) => { let r = await post(action, input); if (r.confirm) { if (!(await window.OdinDialog.confirm(r.confirm, { danger: true }))) return { ok: false, text: 'Annulé.' }; r = await post(action, input, true); } return r; };

  const CSS = `
.hy{display:flex;flex-direction:column;gap:14px;margin:0 0 18px;--hy-bleu:color-mix(in srgb,#3a74d0 70%,var(--ink))}
.hy-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.hy-top h2{margin:0;font-size:20px;font-weight:800}.hy-top p{margin:0;color:var(--muted);font-size:13.5px;flex:1 1 220px}
.hy-btn{min-height:44px;min-width:44px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font:600 13.5px var(--body,inherit);cursor:pointer}
.hy-btn[aria-pressed=true]{background:var(--ink);color:var(--bg)}.hy-btn:disabled{opacity:.55;cursor:default}
.hy-btn:focus-visible,.hy input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.hy-cards{display:grid;grid-template-columns:minmax(0,1.4fr) repeat(4,minmax(0,1fr));gap:12px}
@media (max-width:1100px){.hy-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.hy-ql{grid-column:1/-1}}
@media (max-width:480px){.hy-cards{grid-template-columns:1fr}}
.hy-c{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:12px 14px;min-width:0}
.hy-c h3{margin:0 0 6px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);display:flex;gap:8px;align-items:baseline}
.hy-c h3 b{font-size:20px;letter-spacing:0;text-transform:none;color:inherit;margin-left:auto}
.hy-kv{display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:13.5px}.hy-kv span{color:var(--muted)}.hy-kv b{font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
.hy-nl{color:var(--muted);font-size:13px;margin:0}
.hy-bar{display:grid;grid-template-columns:6.2em 1fr 3.6em;align-items:center;gap:8px;font-size:12.5px;margin:3px 0}.hy-bar span{color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hy-bar i{display:block;height:8px;border-radius:4px;background:var(--field)}.hy-bar i u{display:block;height:100%;border-radius:4px;background:var(--good)}.hy-bar b{text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.hy-ok{color:var(--good)}.hy-suivre{color:var(--hy-bleu)}.hy-attention{color:var(--warn)}.hy-grave{color:var(--bad)}
u.hy-suivre{background:var(--hy-bleu)!important}u.hy-attention{background:var(--warn)!important}u.hy-grave{background:var(--bad)!important}
.hy-body{display:grid;grid-template-columns:minmax(260px,1fr) minmax(0,2.2fr);gap:14px;align-items:start}
.hy-sl{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:14px;align-items:start}
@media (max-width:900px){.hy-body,.hy-sl{grid-template-columns:1fr}}
.hy-col{display:flex;flex-direction:column;gap:12px;min-width:0}
.hy-t{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}.hy-t th{font-weight:600;color:var(--muted);text-align:right;padding:4px 6px;white-space:nowrap;border-bottom:1px solid var(--line)}
.hy-t td{padding:4px 6px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--line)}.hy-t th:first-child,.hy-t td:first-child,.hy-t .g{text-align:left}
.hy-t td.cmd{text-align:left;white-space:normal;word-break:break-all;min-width:9em}
/* Une longue ligne de commande se coupe proprement : trois lignes au plus (en entier au survol). */
.hy-t td.cmd span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden}
/* La dernière colonne (« Arrêter », « Ne plus suivre ») reste à l'écran quand le tableau défile de côté. */
.hy-t .stop{position:sticky;right:0;background:var(--panel);box-shadow:-8px 0 8px -8px color-mix(in srgb,var(--ink) 35%,transparent)}
.hy-sc{overflow-x:auto;-webkit-overflow-scrolling:touch}
/* Un long nom de carte réseau (écrit par le système ou par le poste) passe à la ligne : « Reçu » et « Envoyé » restent visibles. */
.hy-t td.nom{white-space:normal;overflow-wrap:anywhere;min-width:5em}
.hy-tools{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 8px}.hy-tools input{min-height:44px;flex:1 1 160px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);padding:0 10px;font:inherit}
.hy-res{font-size:13.5px;margin:6px 0 0}.hy-res[hidden]{display:none}
@media (max-width:640px){.hy-t .m{display:none}.hy-c h3 b{font-size:18px}}
.hy-per{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px}
.hy-courbes{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}@media (max-width:400px){.hy-courbes{grid-template-columns:1fr}}
.hy-courbes .va-sec{margin:0}
.hy-leg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;margin-top:6px}
.hy-top>span:first-child{margin-left:auto}
.hy-alerte{border-color:var(--warn)}.hy-alerte h3{color:var(--warn)}
.hy-liens{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.hy-suivi select{min-height:44px;flex:1 1 180px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);padding:0 10px;font:inherit}
@media (pointer:coarse){.hy .hy-btn{min-height:44px!important}}
`;
  const css = () => { if (!document.getElementById('hyCss')) document.head.append(el('style', { id: 'hyCss' }, CSS)); };

  // ---- Formats (les nombres suivent la langue du navigateur) ----
  const nf = (v, d = 1) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d });
  const octets = (b) => { const u = ['o', 'Ko', 'Mo', 'Go', 'To']; let i = 0; let x = Number(b) || 0; while (x >= 1024 && i < u.length - 1) { x /= 1024; i++; } return `${nf(x, x < 10 && i ? 1 : 0)} ${u[i]}`; };
  const debit = (b, bits) => (bits ? `${nf((Number(b) || 0) * 8 / 1e6, 1)} Mb/s` : `${octets(b)}/s`);
  const heure = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const NIV = { ok: 'bon', suivre: 'à suivre', attention: 'attention', grave: 'grave' };
  const val = (texte, niveau) => el('b', { class: niveau ? `hy-${niveau}` : null, title: niveau ? NIV[niveau] : null }, texte);
  const barre = (label, pct, niveau, texte) => el('div', { class: 'hy-bar' }, el('span', { title: label }, label), el('i', { role: 'img', 'aria-label': `${label} : ${texte ?? `${nf(pct)} %`}${niveau ? ` (${NIV[niveau]})` : ''}` }, el('u', { class: niveau ? `hy-${niveau}` : null, style: `width:${Math.max(0, Math.min(100, pct))}%` })), el('b', { class: niveau ? `hy-${niveau}` : null }, texte ?? `${nf(pct, 0)} %`));
  const kv = (rows) => el('div', { class: 'hy-kv' }, ...rows.filter(Boolean).flatMap(([k, v]) => [el('span', {}, k), v instanceof Node ? v : el('b', {}, v)]));
  const carte = (titre, gros, ...corps) => el('section', { class: 'hy-c', 'aria-label': titre }, el('h3', {}, titre, gros), ...corps);
  // Un poste suivi : le réseau et le débit des disques se mesurent entre deux passages ; on dit pourquoi il n'y a pas de chiffre.
  const SANS_DEBIT = { premier: 'mesure en cours (il se mesure entre deux passages, toutes les 5 minutes)', redemarre: 'le poste a redémarré depuis le passage précédent ; le débit revient au prochain passage', ecart: 'les deux derniers relevés sont trop éloignés ; le débit revient au prochain passage' };
  const nonLu = (d, quoi, debit = false) => el('p', { class: 'hy-nl' }, debit && d.poste?.sansDebit && SANS_DEBIT[d.poste.sansDebit] ? `${quoi} : ${SANS_DEBIT[d.poste.sansDebit]}.` : `${quoi} : non lu ${d.nonLu}.`);
  const table = (cols, lignes, vide) => lignes.length ? el('div', { class: 'hy-sc' }, el('table', { class: 'hy-t' }, el('thead', {}, el('tr', {}, ...cols.map((c) => el('th', { scope: 'col', class: c.cl ?? null }, c.t)))), el('tbody', {}, ...lignes))) : el('p', { class: 'hy-nl' }, vide);

  // ---- État de la page (gardé d'une relecture à l'autre, remis à zéro à chaque visite) ----
  // `suivi` : l'identifiant du poste suivi montré (vide : la machine d'Odin).
  const K = { tri: 'auto', filtre: '', bits: true, libre: false, periode: '24h', pause: false, minuteur: 0, enCours: false, rejouer: false, gel: false, d: null, suivi: '' };
  const entree = () => ({ tri: K.tri, ...(K.suivi ? { suivi: K.suivi } : {}) });
  const heureCourte = (t) => new Date(t).toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', ...(Date.now() - t > 20 * 3600_000 ? { day: '2-digit', month: '2-digit' } : {}) });

  function haut(d) {
    const cartes = [];
    const ql = [];
    // Chaque cœur (16 au plus, pour rester lisible), puis le total.
    if (d.cpu) { if (d.cpu.parCoeur.length <= 16) for (const [i, c] of d.cpu.parCoeur.entries()) ql.push(barre(`Cœur ${i + 1}`, c.v, c.niveau)); ql.push(barre('Processeur', d.cpu.total, d.cpu.niveau)); } else ql.push(el('p', { class: 'hy-nl' }, 'Processeur : mesure en cours (il se mesure entre deux lectures).'));
    ql.push(d.mem ? barre('Mémoire', d.mem.pct, d.mem.niveau) : nonLu(d, 'Mémoire'));
    if (d.swap) ql.push(barre('Échange', d.swap.pct, d.swap.niveau));
    cartes.push(el('section', { class: 'hy-c hy-ql', 'aria-label': 'Aperçu' }, el('h3', {}, 'Aperçu'), ...ql));
    cartes.push(d.cpu ? carte('Processeur', val(`${nf(d.cpu.total)} %`, d.cpu.niveau), kv([
      d.cpu.user !== undefined && ['Utilisateur', `${nf(d.cpu.user)} %`], d.cpu.system !== undefined && ['Système', `${nf(d.cpu.system)} %`],
      ['Libre', `${nf(Math.max(0, 100 - d.cpu.total))} %`], d.cpu.iowait !== undefined && ['Attente disque', val(`${nf(d.cpu.iowait)} %`, d.cpu.niveauAttente)],
      d.cpu.steal ? ['Temps volé (VM)', `${nf(d.cpu.steal)} %`] : null, ['Cœurs', String(d.cores)]]), d.cpu.user === undefined ? el('p', { class: 'hy-nl' }, `Le détail (utilisateur, système, attente disque) : non lu ${d.nonLu}.`) : null)
      : carte('Processeur', null, el('p', { class: 'hy-nl' }, 'Mesure en cours.'), kv([['Cœurs', String(d.cores)]])));
    cartes.push(d.mem ? carte('Mémoire', val(`${nf(d.mem.pct)} %`, d.mem.niveau), kv([['Totale', octets(d.mem.total)], ['Utilisée', octets(d.mem.used)], ['Libre', octets(d.mem.free)], d.mem.cached !== undefined && ['Cache', octets(d.mem.cached)], d.mem.buffers !== undefined && ['Tampons', octets(d.mem.buffers)]])) : carte('Mémoire', null, nonLu(d, 'Mémoire')));
    cartes.push(d.swap ? carte('Échange', val(`${nf(d.swap.pct)} %`, d.swap.niveau), kv([['Total', octets(d.swap.total)], ['Utilisé', octets(d.swap.used)], ['Libre', octets(d.swap.free)]]))
      : carte('Échange', null, el('p', { class: 'hy-nl' }, d.systeme === 'linux' ? 'Pas d\'échange (swap) sur cette machine.' : `Non lu ${d.nonLu}.`)));
    // Sous Windows, la charge de Linux n'existe pas : la file d'attente du processeur, nommée pour ce qu'elle est, sans ses seuils.
    cartes.push(d.load ? carte('Charge', val(nf(d.load.l1, 2), d.load.niveau), kv([['1 min', nf(d.load.l1, 2)], ['5 min', nf(d.load.l5, 2)], ['15 min', nf(d.load.l15, 2)], ['Cœurs', String(d.cores)]]))
      : d.fileAttente ? carte('File d\'attente', val(nf(d.fileAttente.v, 0)), kv([['Programmes en attente', nf(d.fileAttente.v, 0)], ['Cœurs', String(d.cores)]]), el('p', { class: 'hy-nl', style: 'margin-top:6px' }, 'Les programmes prêts qui attendent le processeur, lus par Windows. La charge de Linux n\'existe pas sous Windows.'))
        : carte('Charge', null, nonLu(d, 'Charge')));
    return el('div', { class: 'hy-cards' }, ...cartes);
  }

  function gauche(d, o) {
    const blocs = [];
    // Réseau : en bits ou en octets par seconde (le choix reste pendant la visite).
    const bascule = (label, pressed, faire, k) => el('button', { type: 'button', class: 'hy-btn', 'data-k': k, style: 'min-height:32px;padding:0 10px;margin-left:auto;font-size:12px', 'aria-pressed': String(pressed), onclick: () => { faire(); o.redessiner(); } }, label);
    blocs.push(carte('Réseau', d.net ? bascule('Mb/s', K.bits, () => { K.bits = !K.bits; }, 'bits') : null, d.net ? table([{ t: 'Carte' }, { t: 'Reçu' }, { t: 'Envoyé' }],
      d.net.map((n) => el('tr', {}, el('td', { class: 'nom', title: `${n.kind}${n.speed ? ` · ${n.speed} Mb/s` : ''}${n.signal ? ` · ${n.signal.dbm} dBm (${n.signal.word})` : ''}${n.errors ? ` · ${n.errors} erreurs` : ''}` }, n.name, n.kind === 'wifi' || n.kind === 'vpn' ? el('small', { style: 'color:var(--muted)' }, ` ${n.kind === 'wifi' ? 'Wi-Fi' : 'VPN'}`) : null), el('td', {}, debit(n.rx, K.bits)), el('td', {}, debit(n.tx, K.bits)))), 'Aucune carte réseau.') : nonLu(d, 'Réseau', true)));
    blocs.push(carte('Débit des disques', null, d.io ? table([{ t: 'Disque' }, { t: 'Lecture' }, { t: 'Écriture' }, { t: 'Occupé' }],
      d.io.map((x) => el('tr', {}, el('td', {}, x.name), el('td', {}, `${octets(x.read)}/s`), el('td', {}, `${octets(x.write)}/s`), el('td', { class: x.busy > 80 ? 'hy-attention' : null }, `${x.busy} %`))), 'Aucun disque lisible.') : nonLu(d, 'Débit des disques', true)));
    blocs.push(carte('Place des disques', d.fs ? bascule(K.libre ? 'Libre' : 'Utilisée', K.libre, () => { K.libre = !K.libre; }, 'libre') : null, d.fs ? table([{ t: 'Point de montage' }, { t: K.libre ? 'Libre' : 'Utilisée' }, { t: 'Taille' }, { t: '%' }],
      d.fs.map((f) => el('tr', {}, el('td', { title: `${f.dev} · ${f.fs}` }, f.mount), el('td', {}, octets(K.libre ? f.free : f.used)), el('td', {}, octets(f.size)), el('td', {}, val(`${nf(f.pct, 0)} %`, f.niveau)))), 'Aucun disque monté.') : nonLu(d, 'Place des disques')));
    blocs.push(carte('Capteurs', null, d.capteurs ? table([{ t: 'Capteur' }, { t: 'Valeur' }],
      d.capteurs.map((x) => el('tr', {}, el('td', {}, x.label), el('td', {}, x.kind === 'temp' ? val(`${nf(x.value)} °C${x.crit ? ` (critique ${x.crit})` : ''}`, x.niveau) : `${nf(x.value, 0)} tr/min`))), 'Pas de capteur lisible.') : d.raisonCapteurs ? el('p', { class: 'hy-nl' }, `Capteurs : ${d.raisonCapteurs}.`) : nonLu(d, 'Capteurs')));
    if (d.raid.length) blocs.push(carte('RAID', null, table([{ t: 'Grappe' }, { t: 'Type' }, { t: 'Disques' }, { t: 'État' }],
      d.raid.map((r) => el('tr', {}, el('td', {}, r.name), el('td', {}, r.level), el('td', {}, `${r.ok}/${r.disks}`), el('td', { class: r.state === 'dégradé' ? 'hy-grave' : r.state === 'reconstruction' ? 'hy-attention' : 'hy-ok' }, `${r.state}${r.progress ? ` (${nf(r.progress)} %)` : ''}`))), '')));
    if (d.smart.length) blocs.push(carte('Santé des disques (SMART)', null, table([{ t: 'Disque' }, { t: 'Santé' }, { t: 'Temp.' }, { t: 'Réalloués' }],
      d.smart.map((x) => el('tr', {}, el('td', { title: x.model ?? '' }, x.dev), el('td', { class: x.passed === false || (x.reallocated ?? 0) > 0 ? 'hy-grave' : x.passed ? 'hy-ok' : null }, x.passed === false ? 'défaillant' : x.passed ? 'bon' : 'non lu'), el('td', {}, x.temp ? `${x.temp} °C` : '—'), el('td', {}, x.reallocated !== undefined ? String(x.reallocated) : '—'))), ''),
      d.tiresias ? el('p', { class: 'hy-nl', style: 'margin-top:6px' }, `Le détail et l'historique : ${d.tiresias}.`) : null));
    if (d.gpu.length) blocs.push(carte('Carte graphique', null, table([{ t: 'Carte' }, { t: 'Charge' }, { t: 'Mémoire' }, { t: 'Temp.' }],
      d.gpu.map((g) => el('tr', {}, el('td', {}, g.name), el('td', {}, val(`${g.util} %`, g.niveau)), el('td', {}, `${octets(g.memUsed)} / ${octets(g.memTotal)}`), el('td', {}, `${g.temp} °C`))), '')));
    if (d.batteries.length) blocs.push(carte('Batterie', null, ...d.batteries.map((b) => barre(b.name, b.pct, b.pct < 15 ? 'grave' : null, `${b.pct} %`)), el('p', { class: 'hy-nl' }, d.batteries.map((b) => b.status).join(' · '))));
    if (d.who.length) blocs.push(carte('Personnes connectées', null, table([{ t: 'Personne' }, { t: 'Terminal', cl: 'g' }, { t: 'Depuis' }],
      d.who.map((w) => el('tr', {}, el('td', {}, w.user), el('td', { class: 'g' }, `${w.tty}${w.from ? ` · ${w.from}` : ''}`), el('td', {}, w.since))), '')));
    // Les écrans d'administration (services, journaux, comptes, terminal) sont dans d'autres applis : un lien vers elles.
    if (d.liens?.length) blocs.push(carte('Administrer la machine', null, el('p', { class: 'hy-nl' }, 'Les services, les journaux, les comptes et le terminal sont dans d\'autres applis d\'Odin.'),
      el('div', { class: 'hy-liens' }, ...d.liens.map((l) => el('button', { type: 'button', class: 'hy-btn', 'data-k': `lien-${l.id}`, onclick: () => window.OdinApps?.app?.(l.id) }, `Ouvrir ${l.nom}`)))));
    return el('div', { class: 'hy-col' }, ...blocs);
  }

  // ---- Processus ----
  const TRIS = [['auto', 'Auto'], ['processeur', 'Processeur'], ['memoire', 'Mémoire'], ['nom', 'Nom'], ['temps', 'Temps']];
  const NOM_TRI = { processeur: 'processeur', memoire: 'mémoire', nom: 'nom', temps: 'temps' };
  function lignesProcessus(d, o) {
    const p = d.processus;
    if (!p.liste) return el('p', { class: 'hy-nl' }, d.taches ? 'La liste des processus n\'a pas pu être lue.' : `Liste des processus : non lue ${d.nonLu}.`);
    const f = K.filtre.trim().toLowerCase(), l = f ? p.liste.filter((x) => x.cmd.toLowerCase().includes(f) || x.user.toLowerCase().includes(f) || String(x.pid) === f) : p.liste;
    const memTot = d.mem?.total ?? 0;
    // Une colonne que le système ne donne pour aucun processus (le compte et l'état sous Windows) n'est pas montrée vide.
    const compte = p.liste.some((x) => x.user), etat = p.liste.some((x) => x.state);
    return table([{ t: 'Proc. %' }, { t: 'Mém. %' }, { t: 'Virt.', cl: 'm' }, { t: 'Rés.' }, { t: 'PID' }, compte ? { t: 'Personne', cl: 'g' } : null, { t: 'Fils', cl: 'm' }, { t: 'Temps', cl: 'm' }, { t: 'Priorité', cl: 'm' }, etat ? { t: 'État', cl: 'm' } : null, { t: 'Commande', cl: 'g' }, p.arret ? { t: '', cl: 'stop' } : null].filter(Boolean),
      l.map((x) => {
        const niv = x.cpu / Math.max(1, d.cores) >= (d.seuils.cpu?.grave ?? 90) ? 'grave' : x.cpu / Math.max(1, d.cores) >= (d.seuils.cpu?.attention ?? 70) ? 'attention' : null;
        const memNiv = memTot && x.rss / memTot * 100 >= (d.seuils.mem?.attention ?? 70) ? 'attention' : null;
        const stop = !p.arret ? null : el('button', { type: 'button', class: 'hy-btn', style: 'min-height:36px;font-size:12.5px', 'data-k': `stop-${x.pid}`, 'aria-label': `Arrêter le processus ${x.pid}`, onclick: async (e) => {
          // Pendant la confirmation, la liste ne se relit pas : la ligne choisie ne bouge pas sous le doigt.
          const b = e.currentTarget; if (b.disabled) return; b.disabled = true; K.gel = true; o.message('…');
          const r = await act('arreter_processus', { pid: x.pid }).finally(() => { K.gel = false; }); b.disabled = false; o.message(r.text ?? r.error ?? ''); if (r.ok !== false) o.relire();
        } }, 'Arrêter');
        return el('tr', {}, el('td', { class: niv ? `hy-${niv}` : null }, nf(x.cpu)), el('td', { class: memNiv ? `hy-${memNiv}` : null }, nf(x.mem)), el('td', { class: 'm' }, x.virt !== undefined ? octets(x.virt) : '—'), el('td', {}, octets(x.rss)), el('td', {}, String(x.pid)), compte ? el('td', { class: 'g' }, x.user || '—') : null,
          el('td', { class: 'm' }, x.threads !== undefined ? String(x.threads) : '—'), el('td', { class: 'm' }, x.time), el('td', { class: 'm' }, x.nice !== undefined ? String(x.nice) : '—'), etat ? el('td', { class: 'm' }, x.state || '—') : null, el('td', { class: 'cmd' }, el('span', { title: x.cmd }, x.cmd)), p.arret ? el('td', { class: 'stop' }, stop) : null);
      }), f ? `Aucun processus ne contient « ${K.filtre} ».` : 'Aucun processus.');
  }
  function droite(d, o) {
    const t = d.taches, p = d.processus;
    const resume = t ? [`${t.total} tâches`, `${t.threads} fils`, t.running !== undefined ? `${t.running} actives` : null, t.sleeping !== undefined ? `${t.sleeping} endormies` : null, d.tcp ? `${d.tcp.etablies} connexions ouvertes` : null].filter(Boolean).join(' · ')
      : d.poste && p.liste ? (p.liste.length === 1 ? 'Le processus le plus gourmand au dernier passage.' : `Les ${p.liste.length} processus les plus gourmands au dernier passage.`) : `Résumé des tâches : non lu ${d.nonLu}.`;
    const tris = el('div', { class: 'hy-tools', role: 'group', 'aria-label': 'Trier les processus' }, el('span', { style: 'color:var(--muted);font-size:13px' }, 'Trier :'),
      ...TRIS.map(([v, label]) => el('button', { type: 'button', class: 'hy-btn', 'data-k': `tri-${v}`, 'aria-pressed': String(K.tri === v), onclick: () => { if (K.tri === v) return; K.tri = v; o.relire(); } }, label)));
    const filtre = el('input', { type: 'search', id: 'hyFiltre', placeholder: 'Filtrer (commande, personne ou PID)', 'aria-label': 'Filtrer les processus', value: K.filtre, oninput: (e) => { K.filtre = e.target.value; o.redessinerProcessus(); } });
    const corps = el('div', { id: 'hyProcs' }, lignesProcessus(d, o));
    return el('div', { class: 'hy-col' }, el('section', { class: 'hy-c', 'aria-label': 'Processus' },
      el('h3', {}, 'Processus', el('small', { style: 'text-transform:none;letter-spacing:0;margin-left:auto' }, p.liste ? `triés par ${NOM_TRI[p.tri]}${p.demande === 'auto' ? ' (auto)' : ''}` : '')),
      el('p', { class: 'hy-nl', style: 'margin:0 0 8px' }, resume), p.liste ? [tris, el('div', { class: 'hy-tools' }, filtre)] : null, corps));
  }

  // ---- Les postes suivis (relus toutes les 5 minutes par SSH) : leur état, et en suivre un de plus ----
  const ETAT = { ok: 'joignable', ancien: 'pas relu récemment', attente: 'première lecture en cours', injoignable: 'pas joignable' };
  function postesSuivis(d, o) {
    const s = d.suivi; if (!s) return null;
    const action = async (e, machine, suivre) => {
      const b = e.currentTarget; if (b.disabled) return; b.disabled = true; o.message('…');
      const r = await act('suivre_poste', { machine, suivre }); b.disabled = false;
      o.message(r.text ?? r.error ?? ''); if (r.ok !== false) o.relire();
    };
    const cell = (x, unite = ' %') => (x ? val(`${nf(x.v)}${unite}`, x.niveau) : '—');
    const lignes = s.postes.map((p) => el('tr', {}, el('td', {}, p.nom),
      el('td', { class: `g${p.etat === 'ok' ? ' hy-ok' : p.etat === 'injoignable' ? ' hy-attention' : ''}`, style: 'white-space:normal;min-width:7em' }, p.etat === 'injoignable' && p.injoignableDepuis ? `pas joignable depuis ${heureCourte(p.injoignableDepuis)}` : ETAT[p.etat] ?? p.etat),
      el('td', {}, cell(p.cpu)), el('td', {}, cell(p.mem)), el('td', { class: 'm' }, p.disque ? val(`${p.disque.mount} ${nf(p.disque.v, 0)} %`, p.disque.niveau) : '—'), el('td', { class: 'm' }, p.charge != null ? nf(p.charge, 2) : '—'),
      el('td', { class: 'm' }, p.mesureA ? heureCourte(p.mesureA) : '—'),
      el('td', { class: 'stop' }, el('button', { type: 'button', class: 'hy-btn', style: 'min-height:36px;font-size:12.5px', 'data-k': `nonsuivi-${p.id}`, 'aria-label': `Arrêter de suivre ${p.nom}`, onclick: (e) => action(e, p.id, false) }, 'Ne plus suivre'))));
    const choix = el('select', { 'aria-label': 'Poste à suivre', 'data-k': 'suivi-choix' }, ...s.proposables.map((m) => el('option', { value: m.id }, m.nom)));
    const ajout = s.proposables.length && s.postes.length < s.max ? el('div', { class: 'hy-tools hy-suivi', style: 'margin:8px 0 0' }, choix, el('button', { type: 'button', class: 'hy-btn', 'data-k': 'suivi-ajouter', onclick: (e) => action(e, choix.value, true) }, 'Suivre ce poste'))
      : el('p', { class: 'hy-nl', style: 'margin-top:8px' }, s.postes.length >= s.max ? `${s.max} postes suivis au plus.` : 'Pour suivre un autre poste Linux ou Mac, ajoute-le d\'abord : « Sur quel poste ? » puis « Ajouter un poste ».');
    return el('section', { class: 'hy-c', 'aria-label': 'Postes suivis' }, el('h3', {}, 'Postes suivis'),
      el('p', { class: 'hy-nl', style: 'margin:0 0 8px' }, `Odin relit chaque poste suivi toutes les ${s.periodeMin} minutes par SSH, sans rien y installer : ses courbes et ses alertes sont gardées. Choisis-le dans « Sur quel poste ? » pour voir ses mesures.`),
      s.postes.length ? table([{ t: 'Poste', cl: 'g' }, { t: 'État', cl: 'g' }, { t: 'Proc.' }, { t: 'Mém.' }, { t: 'Disque le plus plein', cl: 'm' }, { t: 'Charge', cl: 'm' }, { t: 'Relu à', cl: 'm' }, { t: '', cl: 'stop' }], lignes, '') : el('p', { class: 'hy-nl' }, 'Aucun poste suivi.'), ajout);
  }
  /** Un poste suivi sans mesure fraîche : on le dit, sans montrer d'anciens chiffres comme s'ils étaient neufs. */
  function bannierePoste(d) {
    const p = d.poste;
    const titre = p.etat === 'injoignable' ? `${p.nom} : pas joignable depuis ${heureCourte(p.injoignableDepuis)}` : p.etat === 'attente' ? `${p.nom} : première lecture en cours` : `${p.nom} : pas relu récemment`;
    const texte = p.etat === 'injoignable' ? `Raison : ${p.raison ?? 'pas de réponse'}. Odin le relit tout seul toutes les ${p.periodeMin} minutes.` : p.etat === 'attente' ? `Odin le lit par SSH ; ses mesures arrivent dans quelques secondes, puis toutes les ${p.periodeMin} minutes.` : `Ses dernières mesures ont plus de ${p.periodeMin * 2} minutes : elles ne sont pas montrées.`;
    return el('section', { class: 'hy-c hy-alerte', role: 'status', 'data-etat': p.etat }, el('h3', {}, titre), el('p', { class: 'hy-nl' }, texte), p.mesureA ? el('p', { class: 'hy-nl' }, `Dernier relevé réussi : ${heureCourte(p.mesureA)}.`) : null);
  }

  // ---- Une courbe : l'heure en abscisse (de `de` à `a`), aucun trait à travers un instant sans relevé (null) ----
  const SVGNS = 'http://www.w3.org/2000/svg';
  const COULEURS = ['var(--hy-bleu)', 'var(--warn)', 'var(--good)', 'var(--bad)', 'var(--accent)', 'var(--muted)'];
  function dessinCourbe(x, de, a, lab) {
    const W = 640, H = 200, G = 70, D = 8, Hh = 10, B = 26;
    const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
    const unite = (v) => `${fmt.format(v)}${x.unite ? ` ${x.unite}` : ''}`;
    const vals = x.series.flatMap((s) => s.points.filter((v) => v !== null));
    const max = Math.max(1, ...vals) * (x.unite === '%' ? 1 : 1.1), haut = x.unite === '%' ? Math.max(100, max) : max;
    const X = (t) => G + ((t - de) / Math.max(1, a - de)) * (W - G - D), Y = (v) => H - B - (v / haut) * (H - B - Hh);
    const n = (tag, attrs, texte) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); if (texte != null) e.textContent = texte; return e; };
    const svg = n('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', style: 'width:100%;height:auto;display:block' });
    const derniere = (s) => { for (let i = s.points.length - 1; i >= 0; i--) if (s.points[i] !== null) return s.points[i]; return null; };
    svg.setAttribute('aria-label', `${x.titre} : ${x.series.map((s) => `${s.nom} ${derniere(s) === null ? 'non lu' : unite(derniere(s))}`).join(', ')}`);
    for (const k of [0, 0.5, 1]) {
      const y = Y(haut * k);
      svg.append(n('line', { x1: G, x2: W - D, y1: y, y2: y, stroke: 'var(--line)', 'stroke-dasharray': '3 4' }), n('text', { x: G - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 13, fill: 'var(--muted)' }, unite(haut * k)));
    }
    for (let i = 0; i <= 4; i++) { const t = de + ((a - de) * i) / 4; svg.append(n('text', { x: X(t), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === 4 ? 'end' : 'middle', 'font-size': 13, fill: 'var(--muted)' }, lab(t))); }
    x.series.forEach((s, i) => {
      // Un morceau de trait par suite d'instants lus ; un instant seul entre deux trous : un point.
      const morceaux = []; let cur = [];
      s.points.forEach((v, j) => { if (v === null) { if (cur.length) morceaux.push(cur); cur = []; } else cur.push([X(x.t[j]), Y(v)]); });
      if (cur.length) morceaux.push(cur);
      const c = COULEURS[i % COULEURS.length];
      for (const m of morceaux) {
        if (m.length === 1) svg.append(n('circle', { cx: m[0][0], cy: m[0][1], r: 2.5, fill: c }));
        else svg.append(n('polyline', { points: m.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' '), fill: 'none', stroke: c, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      }
    });
    const legende = el('div', { class: 'hy-leg' }, ...x.series.map((s, i) => el('span', {}, el('b', { style: `color:${COULEURS[i % COULEURS.length]}`, 'aria-hidden': 'true' }, '● '), `${s.nom} : ${derniere(s) === null ? 'non lu' : unite(derniere(s))}`)));
    return el('section', { class: 'hy-c', 'aria-label': x.titre }, el('h3', {}, x.titre), svg, legende);
  }

  // ---- Courbes et seuils (dessinés une fois par visite, et au changement de période) ----
  async function courbes(host) {
    const PER = [['1h', '1 h'], ['24h', '24 h'], ['7j', '7 j'], ['30j', '30 j'], ['1an', '1 an']];
    const zone = el('div', { class: 'hy-courbes', 'aria-busy': 'true' }, el('p', { class: 'hy-nl' }, 'Lecture des mesures gardées…'));
    const choix = el('div', { class: 'hy-per', role: 'group', 'aria-label': 'Période des courbes' }, ...PER.map(([v, label]) => el('button', { type: 'button', class: 'hy-btn', 'aria-pressed': String(K.periode === v), onclick: (e) => { if (K.periode === v) return; K.periode = v; for (const b of choix.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); remplir(); } }, label)));
    host.replaceChildren(el('h2', { style: 'margin:4px 0 8px;font-size:17px' }, 'Courbes'), choix, zone);
    let tour = 0;
    async function remplir() {
      const n = ++tour; zone.setAttribute('aria-busy', 'true');
      const r = await post('courbes', { periode: K.periode, ...(K.suivi ? { suivi: K.suivi } : {}) }); if (n !== tour) return;
      zone.removeAttribute('aria-busy');
      const c = r?.data?.courbes ?? [];
      if (!c.length) { zone.replaceChildren(el('p', { class: 'hy-nl' }, r?.ok === false ? String(r.text ?? r.error ?? '') : K.suivi ? 'Pas encore assez de mesures gardées sur cette période : Odin en range une à chaque passage, toutes les 5 minutes.' : 'Pas encore assez de mesures gardées sur cette période : Odin en range une par minute.')); return; }
      const court = K.periode === '1h' || K.periode === '24h';
      const lab = (t) => new Date(t).toLocaleString(undefined, court ? { hour: '2-digit', minute: '2-digit' } : K.periode === '1an' ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit' });
      zone.replaceChildren(...c.map((x) => dessinCourbe(x, r.data.de, r.data.a, lab)));
    }
    await remplir();
  }
  function seuils(host, d, info) {
    const NOMS = { cpu: 'Processeur (%)', mem: 'Mémoire (%)', swap: 'Échange (%)', fs: 'Place d\'un disque (%)', load: 'Charge par cœur', temp: 'Température (°C)', iowait: 'Attente disque (%)', gpu: 'Carte graphique (%)' };
    const a = (info?.actions ?? []).find((x) => x.id === 'seuils');
    host.replaceChildren(el('h2', { style: 'margin:4px 0 8px;font-size:17px' }, 'Seuils'),
      el('div', { class: 'hy-sl' },
        el('section', { class: 'hy-c', 'aria-label': 'Seuils de chaque mesure' }, table([{ t: 'Mesure' }, { t: 'À suivre' }, { t: 'Attention' }, { t: 'Grave' }],
          Object.entries(d.seuils).map(([k, l]) => el('tr', {}, el('td', {}, NOMS[k] ?? k), el('td', { class: 'hy-suivre' }, nf(l.suivre, 2)), el('td', { class: 'hy-attention' }, nf(l.attention, 2)), el('td', { class: 'hy-grave' }, nf(l.grave, 2)))), ''),
          el('p', { class: 'hy-nl', style: 'margin-top:6px' }, 'En dessous du premier seuil : bon (vert).')),
        a && window.OdinApps?.section ? window.OdinApps.section('eir', { kind: 'form', title: 'Régler les seuils', action: 'seuils', params: a.params, submit: 'Enregistrer' }) : el('span', {})));
  }

  window.OdinPages.eir = async ({ host, view, reload, info, quiet }) => {
    if (!quiet) { K.tri = 'auto'; K.filtre = ''; K.pause = false; }
    K.enCours = false; K.rejouer = false; K.gel = false; K.suivi = view?.postes?.actuel || '';
    clearTimeout(K.minuteur);
    const r = await post('tableau', entree());
    // Un autre poste qui n'est pas suivi : la page générique (son état lu par SSH à la demande), comme avant.
    if (K.suivi && !r?.data) { K.suivi = ''; return false; }
    css();
    if (!r?.data) {
      // Refusée ou en panne : la page le dit en clair, avec la raison donnée par Odin, et propose de réessayer.
      const refuse = r?.statut === 401 || r?.statut === 403;
      const raison = String(r?.error ?? r?.text ?? '').slice(0, 300);
      const reessayer = el('button', { type: 'button', class: 'hy-btn', onclick: (e) => { e.currentTarget.disabled = true; reload(); } }, 'Réessayer');
      host.append(el('div', { class: 'hy' }, el('section', { class: 'hy-c', role: 'alert', 'data-etat': refuse ? 'refuse' : 'erreur' },
        el('h3', {}, refuse ? 'Lecture refusée' : 'Lecture impossible'),
        el('p', { class: 'hy-nl', style: 'margin:0 0 8px' }, refuse ? 'Tu n\'as pas le droit de lire la santé de cette machine. Demande-le au propriétaire d\'Odin.' : 'Odin n\'a pas pu lire la santé de la machine.'),
        raison ? el('p', { class: 'hy-nl', style: 'margin:0 0 8px' }, raison) : null,
        refuse ? null : reessayer)));
      return true;
    }
    const root = el('div', { class: 'hy' }), msg = el('p', { class: 'hy-res', role: 'status', hidden: true });
    const vivant = el('div', { style: 'display:contents' }), basCourbes = el('section', {}), basSeuils = el('section', {});
    host.append(root);
    const o = {
      message: (t) => { msg.hidden = !t; msg.textContent = t; },
      redessiner: () => dessiner(),
      redessinerProcessus: () => { const p = root.querySelector('#hyProcs'); if (p && K.d) p.replaceChildren(lignesProcessus(K.d, o)); },
      relire: () => relire(),
    };
    const pause = el('button', { type: 'button', class: 'hy-btn', 'data-k': 'pause', 'aria-pressed': String(K.pause), onclick: () => { K.pause = !K.pause; pause.setAttribute('aria-pressed', String(K.pause)); pause.textContent = K.pause ? 'Reprendre' : 'Pause'; if (!K.pause) relire(); else clearTimeout(K.minuteur); } }, K.pause ? 'Reprendre' : 'Pause');
    const quand = el('span', { style: 'color:var(--muted);font-size:12.5px' });
    function dessiner() {
      const d = K.d; if (!d) return;
      // Le champ de filtre garde le clavier et ce qui y est tapé pendant la relecture.
      const actif = document.activeElement?.id === 'hyFiltre', pos = actif ? document.activeElement.selectionStart : 0;
      // Un bouton qui avait le clavier (tri, bascule, Pause, Arrêter) le garde après la relecture.
      const cle = root.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
      // Les tableaux qui défilent de côté (le téléphone) gardent leur place.
      const defile = [...vivant.querySelectorAll('.hy-sc')].map((x) => x.scrollLeft);
      const p = d.poste;
      quand.textContent = p ? (p.frais ? `Relu par SSH à ${heure(d.at)} · toutes les ${p.periodeMin} minutes` : '') : `Mesuré à ${heure(d.at)}${d.windowsA && d.at - d.windowsA >= 1000 ? ` · disques, réseau et processus lus à ${heure(d.windowsA)}` : ''}`;
      vivant.replaceChildren(...[
        // Le nom de la machine, son système et sa durée d'allumage sont déjà dans l'en-tête de l'appli : pas une 2e fois.
        el('div', { class: 'hy-top' }, quand, pause),
        p ? el('p', { class: 'hy-nl' }, `${p.nom}${d.os ? ` · ${d.os}` : ''}${d.cores ? ` · ${d.cores} cœurs` : ''} · poste suivi par SSH, rien n'est installé dessus. Les capteurs de ce poste ne sont pas lus${d.net || d.io || p.sansDebit || !p.frais ? '' : ', ni son réseau et le débit de ses disques (Odin les lit sur un poste Linux)'}.`) : null,
        !p && d.systeme !== 'linux' && d.phraseNonLus ? el('p', { class: 'hy-nl' }, d.phraseNonLus) : null,
        p && !p.frais ? bannierePoste(d) : null,
        p && !p.frais ? null : haut(d), p && !p.frais ? null : el('div', { class: 'hy-body' }, gauche(d, o), droite(d, o)),
        p ? null : postesSuivis(d, o)].filter(Boolean));
      if (actif) { const f = root.querySelector('#hyFiltre'); f?.focus(); try { f?.setSelectionRange(pos, pos); } catch { /* */ } }
      else if (cle) [...root.querySelectorAll('[data-k]')].find((b) => b.getAttribute('data-k') === cle)?.focus();
      vivant.querySelectorAll('.hy-sc').forEach((x, i) => { if (defile[i]) x.scrollLeft = defile[i]; });
    }
    async function relire() {
      clearTimeout(K.minuteur);
      if (K.enCours) { K.rejouer = true; return; } K.enCours = true;
      const x = await post('tableau', entree()); K.enCours = false;
      if (!root.isConnected) return;
      if (x?.data) { const avant = JSON.stringify(K.d?.seuils); K.d = x.data; dessiner(); if (JSON.stringify(x.data.seuils) !== avant) seuils(basSeuils, x.data, info); } else o.message(String(x?.text ?? x?.error ?? 'Lecture impossible.'));
      if (K.rejouer) { K.rejouer = false; relire(); return; }
      suite();
    }
    function suite() {
      clearTimeout(K.minuteur);
      K.minuteur = setTimeout(() => {
        if (!root.isConnected) return;
        if (K.pause || K.gel || document.visibilityState === 'hidden') { suite(); return; }
        relire();
      }, 5000);
    }
    K.d = r.data;
    root.append(vivant, msg, basCourbes, basSeuils);
    dessiner();
    seuils(basSeuils, r.data, info);
    suite();
    void courbes(basCourbes);
    return true;
  };
  window.OdinHygie = { etat: K };
})();
