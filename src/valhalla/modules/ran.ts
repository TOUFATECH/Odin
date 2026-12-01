// Ariane (appli) : les paquets réseau, lus en entier et décodés couche par couche (OSI).
// Carte interactive de qui parle à qui (machines du réseau et sites d'Internet, avec des flèches), liste des
// paquets, détail de chaque paquet (couches, champs, contenu brut) et explication en français par Odin.
// « Lis les paquets » (tout le réseau ou une machine), « Pause » : plus rien n'est lu.
// Débit en direct (entrant / sortant), trafic par appareil, services, pays (table locale), alerte quand un appareil
// parle à un pays (ou, si tu le veux, à un service) nouveau ou quand le débit dépasse ton seuil.
// Analyse (propriétaire seul, refusée côté serveur aux autres) : filtre d'affichage, suivre une conversation,
// statistiques (protocoles, conversations, extrémités), journaux par protocole (DNS, web, connexions chiffrées avec
// l'empreinte JA3 du logiciel, SSH), anomalies (balayage, balise), règles de détection (alerte par signature),
// fichier de capture (.pcap) à enregistrer ou à ouvrir. Tout texte venu d'un paquet est écrit par d'autres (external)
// et passe par le masqueur avant de partir vers Odin, le journal ou une alerte.

import { isIP } from 'node:net';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ModCtx, Module } from '../types.ts';
import { JOURNAUX, NETWORK, currentRules, anomalies, capture, clear, devices, exportPcap, external, firstSeen, flows, history, isPaused, journal, knownSince, packet, recentFirsts, rulesCount, paquetsNonControles, setPaused, setRules, shutdown, startPump, state, stats, stopRecording, stream, throughput, type Journal, type Packet } from '../ran.ts';
import { PcapReader, hexdump, type Decoded } from '../ran-dissect.ts';
import { REGLES_ODIN, TAILLE_MAX, correspond, lireRegles, type Regle } from '../ran-regles.ts';
import { champSecret, masquer } from '../ran-masque.ts';
import { ATTRIBUTION, country, countryName, flag, hasTable, updateTable } from '../geoip.ts';

const s = (v: unknown) => String(v ?? '').trim();
const recorded = (ctx: ModCtx): string[] => ((ctx.settings.record as string[] | undefined) ?? []).filter((x) => isIP(x) || x === NETWORK);
const time = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const day = (t: number) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const size = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} Mo` : b >= 1e3 ? `${Math.round(b / 1e3)} ko` : `${b} o`);
const line = (p: Packet) => `${time(p.at)}  ${p.src}${p.sport != null ? `:${p.sport}` : ''} → ${p.dst}${p.dport != null ? `:${p.dport}` : ''}  ${p.app || p.proto}${p.site ? ` (${p.site})` : ''}  ${size(p.len)}  ${p.info}`;
/** Portée demandée : une adresse IP, sinon tout le réseau (« tout », « réseau », vide). */
const scopeOf = (i: Record<string, unknown>) => { const ip = s(i.ip ?? i.adresse); if (!ip || /^(tout|tous|réseau|reseau|toutes?)/i.test(ip)) return NETWORK; if (!isIP(ip)) throw new Error('donne l\'adresse IP de la machine (ex. 192.168.1.20), ou « tout le réseau »'); return ip; };
const label = (sc: string) => (sc === NETWORK ? 'tout le réseau' : sc);

/** Résumé lisible (pour la discussion et pour Odin) : qui parle à qui, applis, sites. */
export function summary(home: string, scope: string, sinceMin = 60): string {
  const ip = scope === NETWORK ? undefined : scope, since = Date.now() - sinceMin * 60e3;
  const h = history(home, ip, { limit: 12, since }), f = flows(home, ip, { since });
  if (!h.total) return `Aucun paquet lu pour ${label(scope)} ces ${sinceMin} dernières minutes. Dis « lis les paquets${ip ? ` de ${ip}` : ''} » pour commencer.`;
  const name = (x: string) => (f.names[x] ? `${x} (${f.names[x]})` : x);
  return [`📡 ${label(scope)}, ${sinceMin} dernières minutes : ${h.total} paquets, ${size(h.bytes)}.`,
    `**Qui parle à qui** :\n${f.flows.slice(0, 10).map((x) => `- ${name(x.src)} → ${name(x.dst)} : ${x.n} paquets, ${size(x.bytes)} (${x.apps.join(', ')})`).join('\n')}`,
    h.apps.length ? `**Applis** : ${h.apps.slice(0, 8).map((a) => `${a.app} (${a.n})`).join(', ')}` : '',
    h.sites.length ? `**Sites et noms** : ${h.sites.slice(0, 10).map((x) => `${x.site} (${x.n})`).join(', ')}` : '',
    `**Derniers paquets** :\n${h.packets.slice(0, 8).map((p) => `- ${masquer(line(p))}`).join('\n')}`].filter(Boolean).join('\n');
}

/** Le trafic : appareils, applis et services, pays, sur la dernière heure. Pur sur le magasin. */
export function traffic(home: string, sinceMin = 60) {
  const since = Date.now() - sinceMin * 60e3, ext = external(home, since), devs = devices(home, since);
  const svc = new Map<string, number>(), cty = new Map<string, number>();
  for (const e of ext) { svc.set(e.site || e.app, (svc.get(e.site || e.app) ?? 0) + e.bytes); const c = country(home, e.far); if (c) cty.set(c, (cty.get(c) ?? 0) + e.bytes); }
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 10);
  return { devs, services: top(svc), countries: top(cty), table: hasTable(home) };
}
const LEARN_MS = 24 * 3600e3;

// ---------- Règles de détection : celles d'Odin, et le fichier que le propriétaire a ajouté (regles.rules) ----------
const fichierRegles = (ctx: ModCtx) => join(ctx.dir, 'regles.rules');
let etatRegles: { odin: number; ajoutees: number; ecartees: number; raisons: Array<{ ligne: number; raison: string }> } = { odin: 0, ajoutees: 0, ecartees: 0, raisons: [] };
export function chargerRegles(ctx: ModCtx): typeof etatRegles {
  const odin = ctx.settings.reglesOdin === false ? { regles: [] as Regle[], ecartees: 0, raisons: [] } : lireRegles(REGLES_ODIN.join('\n'));
  let a: ReturnType<typeof lireRegles> = { regles: [], ecartees: 0, raisons: [] };
  try { if (existsSync(fichierRegles(ctx))) a = lireRegles(readFileSync(fichierRegles(ctx), 'utf8')); } catch (e) { a = { regles: [], ecartees: 0, raisons: [{ ligne: 0, raison: (e as Error).message }] }; }
  setRules([...odin.regles, ...a.regles]);
  return (etatRegles = { odin: odin.regles.length, ajoutees: a.regles.length, ecartees: a.ecartees, raisons: a.raisons });
}

// ---------- Un fichier de capture ouvert (lu en mémoire, jamais mêlé à l'historique) ----------
export const OUVERT_MAX = 20_000, FICHIER_MAX = 64 * 1024 * 1024;
let ouvert: { nom: string; paquets: Decoded[]; alertes: Array<{ n: number; sid: number; msg: string }> } | undefined;
const court = (d: Decoded, i: number) => ({ id: i + 1, at: d.at, src: d.src, dst: d.dst, sport: d.sport, dport: d.dport, proto: d.proto, app: d.app, site: d.site, len: d.len, info: d.info, way: d.way, origin: 'fichier' });
/** Ouvre un fichier de capture (pcap) : décodé, contrôlé par les règles, gardé en mémoire jusqu'à la fermeture. */
export function ouvrirCapture(octets: Buffer, nom: string, regles: readonly Regle[] = []) {
  if (octets.length > FICHIER_MAX) throw new Error(`fichier de plus de ${FICHIER_MAX / 1024 / 1024} Mo`);
  if (octets.length >= 4 && octets.readUInt32BE(0) === 0x0a0d0d0a) throw new Error('ce fichier est au format pcapng : enregistre-le au format pcap (.pcap) pour l\'ouvrir ici');
  const r = new PcapReader('fichier'), paquets: Decoded[] = [];
  for (let i = 0; i < octets.length && paquets.length < OUVERT_MAX; i += 1024 * 1024) for (const d of r.push(octets.subarray(i, i + 1024 * 1024))) if (paquets.length < OUVERT_MAX) paquets.push(d);
  const alertes: Array<{ n: number; sid: number; msg: string }> = [];
  if (regles.length) paquets.forEach((d, i) => { for (const g of correspond(d, regles)) if (alertes.length < 2000) alertes.push({ n: i + 1, sid: g.sid, msg: g.msg }); });
  ouvert = { nom: basename(nom).slice(0, 120), paquets, alertes };
  return { nom: ouvert.nom, total: paquets.length, coupe: paquets.length >= OUVERT_MAX, alertes: alertes.length };
}
export const fermerCapture = () => { ouvert = undefined; };
export const captureOuverte = () => ouvert;
/** Le détail d'un paquet, champs secrets masqués pour tout ce qui part vers Odin. */
const enClair = (titre: string, story: string, layers: Decoded['layers']) => masquer(`${titre}\n${story}\n${layers.map((l) => `**${l.osi}. ${l.title}**\n${l.fields.map((x) => `- ${x.k} : ${champSecret(x.k) ? '[SECRET]' : x.v}`).join('\n')}`).join('\n')}`);
const minutes = (i: Record<string, unknown>, def = 60) => Math.min(7 * 1440, Math.max(1, Number(i.minutes) || def));
const filtreDe = (i: Record<string, unknown>) => String(i.filtre ?? '').slice(0, 400);
/** Un fichier de capture enregistré : remis dans la réponse de l'action (jamais écrit sur le disque), 24 Mo au plus. */
export const EXPORT_OCTETS_MAX = 24 * 1024 * 1024;

export const ran: Module = {
  id: 'ran', name: 'Ariane', family: 'Sécurité',
  what: 'Les paquets réseau lus en entier et décodés couche par couche : la carte de qui parle à qui, chaque paquet en détail, et Odin qui explique.',
  does: ['lit tous les paquets (tout le réseau ou une machine) et les décode couche par couche : liaison, réseau, transport, chiffrement, application', 'reconnaît les applis et les sites : DNS, HTTP, HTTPS (nom du site), QUIC, DHCP, SSH, mDNS, UPnP, NTP…', 'carte interactive : machines et sites d\'Internet reliés par des flèches, de qui vers qui', 'détail de chaque paquet : tous les champs et le contenu brut (hexadécimal) ; le contenu chiffré reste illisible', 'pause et reprise de la lecture ; historique 7 jours ; Odin explique ce qui se passe'],
  from: ['Wireshark', 'tcpdump'], upstream: ['wireshark/wireshark', 'the-tcpdump-group/tcpdump'],
  words: ['paquet', 'paquets', 'wireshark', 'tcpdump', 'trafic', 'capture réseau', 'capturer', 'sniffer', 'qui parle', 'flux réseau', 'lis les paquets', 'lire les paquets'],
  actions: [
    { id: 'lire', label: 'Lire les paquets', what: 'Lit les paquets de tout le réseau (ou d\'une machine) et les garde dans l\'historique', quick: false, proprietaireSeul: true, words: ['lis les paquets', 'lire les paquets', 'vas-y lis', 'reprends la lecture', 'capture le réseau'],
      params: [{ key: 'ip', label: 'Adresse IP (vide : tout le réseau)', kind: 'text', default: '' }],
      run: (ctx, i) => {
        const sc = scopeOf(i); if (isPaused()) { setPaused(ctx.home, false); ctx.saveSettings({ paused: false }); }
        const list = recorded(ctx); if (!list.includes(sc)) ctx.saveSettings({ record: [...list, sc] });
        const c = capture(ctx.home, sc, { recording: true, maxMs: 365 * 864e5 });
        if (c.error) return { ok: false, text: c.error };
        return { text: `📡 Je lis les paquets de ${label(sc)}. Points de capture : ${c.sources.map((x) => `${x.label}${x.machine ? ' (tout son trafic)' : ''}${x.error ? ` — ${x.error}` : ''}`).join(', ')}. Dis « pause » pour arrêter la lecture.` };
      } },
    { id: 'pause', label: 'Pause', what: 'Arrête toute lecture de paquets (l\'historique reste)', quick: true, words: ['pause', 'mets les paquets en pause', 'arrête la capture des paquets', 'stoppe la capture'],
      run: (ctx) => { setPaused(ctx.home, true); ctx.saveSettings({ paused: true }); return { text: '⏸ Pause : je ne lis plus aucun paquet. Dis « lis les paquets » pour reprendre.' }; } },
    { id: 'reprendre', label: 'Reprendre la lecture', what: 'Reprend la lecture des paquets après une pause', quick: true, proprietaireSeul: true, words: ['reprends la lecture des paquets', 'reprendre la lecture des paquets', 'continue de lire les paquets'],
      run: (ctx) => { setPaused(ctx.home, false); ctx.saveSettings({ paused: false }); const r = recorded(ctx); for (const sc of r) capture(ctx.home, sc, { recording: true, maxMs: 365 * 864e5 }); return { text: `▶ Lecture reprise${r.length ? ` (${r.map(label).join(', ')})` : ''}.` }; } },
    { id: 'expliquer', label: 'Ce qui se passe', what: 'Résumé de qui parle à qui, applis et sites (tout le réseau ou une machine)', read: true, quick: false, external: true, words: ['que se passe-t-il sur le réseau', 'qui parle à qui', 'explique les paquets', 'résume le trafic'],
      params: [{ key: 'ip', label: 'Adresse IP (vide : tout le réseau)', kind: 'text', default: '' }, { key: 'minutes', label: 'Sur les dernières… (minutes)', kind: 'number', default: 60 }],
      run: (ctx, i) => ({ text: summary(ctx.home, scopeOf(i), Math.min(7 * 1440, Math.max(1, Number(i.minutes) || 60))) }) },
    { id: 'trafic', label: 'Trafic par appareil', what: 'Ce que chaque appareil envoie et reçoit, ses applis, ses pays, sur la dernière heure', read: true, external: true, words: ['trafic', 'bande passante', 'débit', 'qui consomme', 'quels pays'], run: (ctx) => {
      const t = traffic(ctx.home);
      if (!t.devs.length) return { text: 'Rien de lu cette dernière heure : « lis les paquets » pour commencer.' };
      return { text: [`📶 Dernière heure :`, ...t.devs.slice(0, 8).map((d) => `- ${d.name || d.ip} : ↑ ${size(d.sent)} · ↓ ${size(d.recv)} (${d.apps.join(', ')})`),
        t.services.length ? `**Services** : ${t.services.slice(0, 8).map(([k, v]) => `${k} (${size(v)})`).join(', ')}` : '',
        t.table ? (t.countries.length ? `**Pays** : ${t.countries.map(([c, v]) => `${flag(c)} ${countryName(c)} (${size(v)})`).join(', ')}` : '') : '_Pays : ajoute la table des pays (« mets à jour la table des pays »)._'].filter(Boolean).join('\n'), data: t };
    } },
    { id: 'table_pays', label: 'Mettre à jour la table des pays', what: 'Télécharge la table « adresse → pays » (DB-IP, gratuite, CC BY 4.0) ; aucune adresse de ton réseau n\'est envoyée', words: ['table des pays', 'pays des adresses'], run: async (ctx) => { const r = await updateTable(ctx.home, ctx.fetch); return { text: `🌍 Table des pays à jour (${r.month}, ${r.rows.toLocaleString('fr-FR')} plages). ${ATTRIBUTION}.` }; } },
    { id: 'seuil', label: 'Alerte de débit', what: 'Prévenir quand le réseau dépasse un débit (Mo/s) ; 0 pour ne plus prévenir', params: [{ key: 'mo_s', label: 'Débit (Mo/s)', kind: 'text', required: true }], words: ['alerte de débit', 'seuil de débit'], run: (ctx, i) => {
      const v = Number(s(i.mo_s).replace(',', '.')); if (!Number.isFinite(v) || v < 0 || v > 10_000) throw new Error('un débit en Mo/s, par exemple 5');
      ctx.saveSettings({ seuil: v }); return { text: v ? `🔔 Odin te prévient au-delà de ${v} Mo/s.` : '🔕 Plus d\'alerte de débit.' };
    } },
    { id: 'paquet', label: 'Détail d\'un paquet', what: 'Toutes les couches d\'un paquet, par son numéro (les mots de passe et témoins sont masqués)', read: true, quick: false, proprietaireSeul: true, external: true,
      params: [{ key: 'id', label: 'Numéro du paquet', kind: 'number', required: true }, { key: 'fichier', label: 'Dans le fichier ouvert', kind: 'boolean', default: false }],
      run: (ctx, i) => {
        if (i.fichier === true) { const d = ouvert?.paquets[Number(i.id) - 1]; if (!d) return { ok: false, text: 'Paquet introuvable dans le fichier ouvert.' }; return { text: enClair(`Paquet n° ${Number(i.id)} du fichier « ${ouvert!.nom} » — ${day(d.at)}`, d.story ?? '', d.layers) }; }
        const p = packet(ctx.home, Number(i.id)); if (!p) return { ok: false, text: 'Paquet introuvable (effacé ou trop ancien).' };
        return { text: enClair(`Paquet n° ${p.id} — ${day(p.at)}`, p.story, p.layers) };
      } },
    { id: 'suivre', label: 'Suivre la conversation', what: 'Tout ce qu\'ont échangé les deux côtés de la conversation (TCP ou UDP) de ce paquet, dans l\'ordre', read: true, quick: false, proprietaireSeul: true, external: true,
      params: [{ key: 'id', label: 'Numéro d\'un paquet de la conversation', kind: 'number', required: true }],
      run: (ctx, i) => {
        const r = stream(ctx.home, Number(i.id)); if ('error' in r) return { ok: false, text: r.error ?? '' };
        const txt = r.segments.map((x) => `${x.cote === 'client' ? '→' : '←'} ${Buffer.from(x.b64, 'base64').toString('latin1').replace(/[^\t\n\x20-\x7e]/g, '.')}`).join('\n').slice(0, 4000);
        return { text: masquer(`${r.transport} ${r.client.ip}:${r.client.port} ⇄ ${r.serveur.ip}:${r.serveur.port} — ${r.paquets} paquet(s), ${size(r.total)} de données${r.coupes ? ` (${r.coupes} paquet(s) gardé(s) en partie : 4 ko chacun au plus)` : ''}\n${txt || '(aucune donnée transportée)'}`), data: r };
      } },
    { id: 'statistiques', label: 'Statistiques', what: 'Hiérarchie des protocoles, conversations et extrémités sur la période (et le filtre) choisis', read: true, quick: false, proprietaireSeul: true, external: true,
      params: [{ key: 'ip', label: 'Adresse IP (vide : tout le réseau)', kind: 'text', default: '' }, { key: 'minutes', label: 'Sur les dernières… (minutes)', kind: 'number', default: 60 }, { key: 'filtre', label: 'Filtre d\'affichage', kind: 'text', default: '' }],
      run: (ctx, i) => {
        const sc = scopeOf(i), r = stats(ctx.home, sc === NETWORK ? undefined : sc, { since: Date.now() - minutes(i) * 60e3, q: filtreDe(i) });
        if (r.filterError) return { ok: false, text: `Filtre : ${r.filterError}`, data: r };
        return { text: masquer([`📊 ${r.total.n} paquet(s), ${size(r.total.bytes)}.`, `**Protocoles** : ${r.hierarchie.filter((x) => x.niveau === 2 || (x.niveau === 1 && !r.hierarchie.some((y) => y.niveau === 2))).slice(0, 8).map((x) => `${x.nom} ${x.part} %`).join(', ') || '—'}`, `**Conversations** : ${r.conversationsIP.slice(0, 5).map((c) => `${c.a} ⇄ ${c.b} (${size(c.octets)})`).join(', ') || '—'}`].join('\n')), data: r };
      } },
    { id: 'journal', label: 'Journaux par protocole', what: 'Les questions DNS, les requêtes web, les débuts de connexion chiffrée (site et empreinte JA3), les connexions SSH, les alertes des règles', read: true, quick: false, proprietaireSeul: true, external: true,
      params: [{ key: 'sorte', label: 'Journal', kind: 'select', options: [...JOURNAUX], default: 'dns' }, { key: 'minutes', label: 'Sur les dernières… (minutes)', kind: 'number', default: 1440 }, { key: 'ip', label: 'Adresse IP (vide : tout le réseau)', kind: 'text', default: '' }],
      run: (ctx, i) => {
        const k = String(i.sorte ?? 'dns') as Journal; if (!JOURNAUX.includes(k)) throw new Error(`journal : ${JOURNAUX.join(', ')}`);
        const sc = scopeOf(i), l = journal(ctx.home, k, { since: Date.now() - minutes(i, 1440) * 60e3, ip: sc === NETWORK ? undefined : sc });
        return { text: masquer(l.length ? `${l.length} ligne(s) dans le journal ${k}. Dernière : ${JSON.stringify(l[0]).slice(0, 300)}` : `Journal ${k} vide sur cette période.`), data: { sorte: k, lignes: l } };
      } },
    { id: 'anomalies', label: 'Anomalies', what: 'Balayages (une machine qui essaie beaucoup de portes ou de machines) et balises (une machine qui rappelle un serveur d\'Internet à intervalle régulier)', read: true, quick: false, proprietaireSeul: true, external: true,
      run: (ctx) => { const l = anomalies(ctx.home); return { text: l.length ? l.map((a) => `⚠ ${a.sorte} : ${a.src} → ${a.dst} — ${a.detail}`).join('\n') : 'Aucune anomalie dans les paquets lus (balayage sur 10 minutes, balise sur 6 heures).', data: l }; } },
    { id: 'exporter', label: 'Enregistrer la capture (.pcap)', what: 'Un fichier de capture des paquets gardés (période et filtre au choix), remis à la page du propriétaire', quick: false, proprietaireSeul: true,
      params: [{ key: 'ip', label: 'Adresse IP (vide : tout le réseau)', kind: 'text', default: '' }, { key: 'minutes', label: 'Sur les dernières… (minutes)', kind: 'number', default: 60 }, { key: 'filtre', label: 'Filtre d\'affichage', kind: 'text', default: '' }],
      run: (ctx, i) => {
        const sc = scopeOf(i), r = exportPcap(ctx.home, sc === NETWORK ? undefined : sc, { since: Date.now() - minutes(i) * 60e3, q: filtreDe(i) });
        if ('error' in r) return { ok: false, text: r.error ?? '' };
        if (!r.n) return { ok: false, text: 'Aucun paquet gardé sur cette période (avec ce filtre) : rien à enregistrer.' };
        // Le fichier porte les contenus bruts (mots de passe compris) : il n'est JAMAIS écrit sur le disque ni remis par la
        // route des fichiers d'appli (un membre qui a droit à Ariane y passerait). Il part dans la réponse de cette action,
        // réservée au propriétaire en session, et la page le donne au navigateur.
        if (r.buf.length > EXPORT_OCTETS_MAX) return { ok: false, text: `Fichier trop lourd (${size(r.buf.length)} ; ${size(EXPORT_OCTETS_MAX)} au plus) : choisis une période plus courte ou un filtre.` };
        const t = new Date(), z = (n: number) => String(n).padStart(2, '0');
        const nom = `ariane-${t.getFullYear()}${z(t.getMonth() + 1)}${z(t.getDate())}-${z(t.getHours())}${z(t.getMinutes())}${z(t.getSeconds())}.pcap`;
        return { text: `💾 ${r.n} paquet(s) dans « ${nom} » (${size(r.buf.length)})${r.coupe ? ' — les 20 000 plus récents seulement' : ''}${r.perdus ? ` · ${r.perdus} sans contenu gardé` : ''}${r.sansIP ? ` · ${r.sansIP} hors IP laissés de côté` : ''}. Le contenu de chaque paquet est celui gardé (4 ko au plus).`, data: { n: r.n, nom, pcap: r.buf.toString('base64') } };
      } },
    { id: 'ouvrir', label: 'Ouvrir un fichier de capture', what: 'Lit un fichier .pcap (de ton appareil ou de la machine d\'Odin) et montre ses paquets, sans les mêler à l\'historique', quick: false, proprietaireSeul: true, external: true,
      params: [{ key: 'fichier', label: 'Fichier de capture (.pcap)', kind: 'text', required: true, depot: {}, help: 'Un fichier de cet appareil (il est envoyé à Odin, lu, puis effacé), ou son chemin sur la machine d\'Odin.' }],
      run: (ctx, i) => {
        const ref = String(i.fichier ?? '').trim(); if (!ref) throw new Error('quel fichier ?');
        const envoye = ref.startsWith('depot:'), f = envoye ? join(ctx.dir, 'depots', basename(ref.slice(6))) : ref;
        if (!existsSync(f) || !statSync(f).isFile()) return { ok: false, text: 'Fichier introuvable.' };
        if (statSync(f).size > FICHIER_MAX) { if (envoye) rmSync(f, { force: true }); return { ok: false, text: `Fichier trop lourd (${FICHIER_MAX / 1024 / 1024} Mo au plus).` }; }
        try { const r = ouvrirCapture(readFileSync(f), basename(f), currentRules()); return { text: `📂 « ${r.nom} » : ${r.total} paquet(s)${r.coupe ? ` (les ${OUVERT_MAX} premiers)` : ''}${r.alertes ? ` · ⚠ ${r.alertes} alerte(s) des règles` : ''}.`, data: { ...r, paquets: ouvert!.paquets.map(court), alertes: ouvert!.alertes } }; }
        catch (e) { return { ok: false, text: `Fichier illisible : ${(e as Error).message}` }; }
        finally { if (envoye) rmSync(f, { force: true }); }
      } },
    { id: 'fermer', label: 'Fermer le fichier de capture', what: 'Oublie le fichier ouvert (l\'historique ne change pas)', quick: false, proprietaireSeul: true, run: () => { fermerCapture(); return { text: 'Fichier fermé.' }; } },
    { id: 'fichier_brut', label: 'Contenu brut d\'un paquet du fichier', what: 'Les couches et l\'hexadécimal d\'un paquet du fichier ouvert (pour la page)', read: true, quick: false, proprietaireSeul: true, external: true,
      params: [{ key: 'id', label: 'Numéro', kind: 'number', required: true }],
      run: (_ctx, i) => { const d = ouvert?.paquets[Number(i.id) - 1]; if (!d) return { ok: false, text: 'Paquet introuvable dans le fichier ouvert.' }; return { text: `Paquet n° ${Number(i.id)} du fichier`, data: { ...court(d, Number(i.id) - 1), story: d.story ?? '', layers: d.layers, hex: hexdump(d.raw), origin: `fichier « ${ouvert!.nom} »` } }; } },
    { id: 'regles', label: 'Règles de détection', what: 'Combien de règles sont en service (celles d\'Odin et les tiennes), combien sont écartées et pourquoi', read: true, quick: false, proprietaireSeul: true, external: true,
      run: (ctx) => { const e = chargerRegles(ctx); return { text: `🛡 ${rulesCount()} règle(s) en service : ${e.odin} d'Odin, ${e.ajoutees} ajoutée(s) par toi${e.ecartees ? ` · ${e.ecartees} écartée(s) (un mot qu'Odin ne sait pas appliquer)` : ''}${paquetsNonControles() ? ` · ${paquetsNonControles()} paquet(s) gardé(s) sans contrôle (plafond de temps atteint : trop de règles pour le débit)` : ''}. Odin prévient ; il ne bloque rien en ligne.`, data: { ...e, nonControles: paquetsNonControles() } }; } },
    { id: 'importer_regles', label: 'Ajouter un fichier de règles', what: 'Remplace tes règles par ce fichier (.rules) ; celles d\'Odin restent', quick: false, proprietaireSeul: true, external: true,
      params: [{ key: 'fichier', label: 'Fichier de règles (.rules)', kind: 'text', required: true, depot: {}, help: 'Un fichier de cet appareil, ou son chemin sur la machine d\'Odin.' }],
      run: (ctx, i) => {
        const ref = String(i.fichier ?? '').trim(), envoye = ref.startsWith('depot:'), f = envoye ? join(ctx.dir, 'depots', basename(ref.slice(6))) : ref;
        try {
          if (!existsSync(f) || !statSync(f).isFile()) return { ok: false, text: 'Fichier introuvable.' };
          if (statSync(f).size > TAILLE_MAX) return { ok: false, text: `Fichier de règles trop lourd (${TAILLE_MAX / 1024 / 1024} Mo au plus).` };
          const t = readFileSync(f, 'utf8'), l = lireRegles(t);
          if (!l.regles.length) return { ok: false, text: `Aucune règle utilisable dans ce fichier (${l.ecartees} écartée(s)${l.raisons[0] ? ` ; ligne ${l.raisons[0].ligne} : ${l.raisons[0].raison}` : ''}).`, data: l.raisons };
          mkdirSync(ctx.dir, { recursive: true }); writeFileSync(fichierRegles(ctx), t, { mode: 0o600 });
          const e = chargerRegles(ctx); return { text: `🛡 ${e.ajoutees} règle(s) ajoutée(s)${e.ecartees ? `, ${e.ecartees} écartée(s)` : ''}. ${rulesCount()} en service.`, data: e };
        } catch (e) { return { ok: false, text: (e as Error).message }; }
        finally { if (envoye) rmSync(f, { force: true }); }
      } },
    { id: 'nouveautes', label: 'Alertes de nouveautés', what: 'Prévenir quand un appareil parle à un pays nouveau (oui par défaut) et à un service nouveau (non par défaut)', quick: false, proprietaireSeul: true,
      params: [{ key: 'pays', label: 'Pays nouveau', kind: 'boolean', default: true }, { key: 'services', label: 'Service ou site nouveau', kind: 'boolean', default: false }],
      run: (ctx, i) => { const pays = i.pays !== false, services = i.services === true; ctx.saveSettings({ alertePays: pays, alerteService: services }); return { text: `🔔 Nouveautés : pays ${pays ? 'oui' : 'non'}, services ${services ? 'oui' : 'non'} (après 24 h d'apprentissage de chaque appareil).` }; } },
    { id: 'retirer', label: 'Ne plus suivre en continu', what: 'Retire une machine (ou tout le réseau) de la lecture continue ; l\'historique reste', quick: false,
      params: [{ key: 'ip', label: 'Adresse IP (vide : tout le réseau)', kind: 'text', default: '' }],
      run: (ctx, i) => { const sc = scopeOf(i); ctx.saveSettings({ record: recorded(ctx).filter((x) => x !== sc) }); stopRecording(sc); return { text: `Lecture de ${label(sc)} arrêtée. L'historique reste 7 jours.` }; } },
    { id: 'effacer', label: 'Effacer l\'historique', what: 'Supprime les paquets gardés (tout le réseau ou une machine)', quick: false, grave: (i) => `effacer les paquets gardés de ${s(i.ip) || 'tout le réseau'}`,
      params: [{ key: 'ip', label: 'Adresse IP (vide : tout)', kind: 'text', default: '' }],
      run: (ctx, i) => { const sc = scopeOf(i); return { text: `${clear(ctx.home, sc === NETWORK ? undefined : sc)} paquet(s) effacé(s).` }; } },
  ],
  view(ctx) {
    const rec = recorded(ctx), h = history(ctx.home, undefined, { limit: 1, since: Date.now() - 3600e3 });
    return {
      subtitle: isPaused() ? '⏸ En pause : aucun paquet n\'est lu.' : rec.length ? `📡 Lecture en cours : ${rec.map(label).join(', ')}.` : 'Touche « Lire les paquets » : tout le réseau, ou tape l\'adresse d\'une machine.',
      kpis: [{ label: 'Paquets (1 h)', value: String(h.total), tone: h.total ? 'bon' : undefined }, { label: 'Volume (1 h)', value: size(h.bytes) }, { label: 'Lecture', value: isPaused() ? 'en pause' : rec.length ? 'en cours' : 'arrêtée', tone: isPaused() ? 'mauvais' : undefined }],
      refreshMs: rec.length && !isPaused() ? 5000 : undefined,
      sections: [
        ...(() => {
          const now = Date.now(), b = 10_000, tp = throughput(ctx.home, { since: now - 10 * 60e3, bucketMs: b, until: now }), t = traffic(ctx.home), firsts = recentFirsts(ctx.home, now - 24 * 3600e3);
          const mos = (x: number) => x / 1e6 / (b / 1000);
          return [
            { kind: 'courbe' as const, title: 'Débit en direct (10 min)', unit: 'Mo/s', empty: 'Pas encore de trafic lu : « Lire les paquets ».', labels: tp.map((x) => new Date(x.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })),
              series: [{ name: '↓ Entrant', tone: 'bon' as const, points: tp.map((x) => mos(x.entrant)) }, { name: '↑ Sortant', tone: 'attention' as const, points: tp.map((x) => mos(x.sortant)) }, { name: 'Dans la maison', tone: 'neutre' as const, points: tp.map((x) => mos(x.local)) }] },
            { kind: 'table' as const, title: 'Appareils (1 h)', columns: ['Appareil', 'Envoyé', 'Reçu', 'Applis', 'Pays'], empty: 'Aucun appareil vu cette dernière heure.',
              rows: t.devs.slice(0, 25).map((d) => ({ cells: [d.name ? `${d.name} (${d.ip})` : d.ip, size(d.sent), size(d.recv), d.apps.join(', '), [...new Set(d.peers.map(([ip]) => country(ctx.home, ip)).filter(Boolean) as string[])].slice(0, 5).map(flag).join(' ')] })) },
            { kind: 'bars' as const, title: 'Services et sites (1 h)', items: t.services.map(([k, v]) => ({ label: k, value: v, display: size(v) })) },
            ...(t.table ? [{ kind: 'bars' as const, title: 'Pays (1 h)', items: t.countries.map(([c, v]) => ({ label: `${flag(c)} ${countryName(c)}`, value: v, display: size(v) })) }]
              : [{ kind: 'text' as const, title: 'Pays', text: 'Pour voir les pays, ajoute la table « adresse → pays » (gratuite, gardée chez toi) : action « Mettre à jour la table des pays ».' }]),
            { kind: 'list' as const, title: 'Premières fois (24 h)', empty: 'Rien de nouveau : Odin apprend les habitudes de chaque appareil pendant 24 h, puis te prévient d\'un nouveau pays.', items: firsts.filter((f) => f.kind === 'pays').map((f) => ({ title: `${f.dev} → ${flag(f.val)} ${countryName(f.val)}`, detail: 'premier échange avec ce pays', meta: day(f.first), tone: 'attention' as const })) },
          ];
        })(),
        { kind: 'list', title: 'Points de capture', empty: 'Aucune lecture en cours.',
          items: rec.flatMap((sc) => state(sc).sources.map((x) => ({ title: `${label(sc)} — ${x.label}`, detail: x.error ?? (x.machine ? 'tout le trafic de cette machine' : 'ce qui passe par la carte réseau d\'Odin'), meta: `${x.count} paquet(s)`, tone: x.error ? 'mauvais' as const : 'bon' as const }))) },
        { kind: 'text', title: 'Ce que Ariane voit', text: 'Ariane lit les paquets en entier et les décode couche par couche. Ce qui est chiffré (HTTPS, QUIC, SSH, VPN) reste illisible : on voit qui parle à qui, le nom du site (quand il passe en clair), le volume, pas le contenu. Pour tout voir d\'une machine, donne à Odin un accès à cette machine (Réglages → Droits et machines) : un hôte Proxmox montre tout le trafic de ses machines virtuelles, un routeur Linux celui de tout le réseau. Sinon, sur un réseau avec switch ou box, Odin ne voit que ses propres échanges et ce que les machines diffusent à tout le réseau.' },
      ],
    };
  },
  // Les notifications : un appareil qui parle à un pays nouveau (après 24 h d'apprentissage), un débit trop fort.
  watch: { every: 60, run(ctx) {
    const since = Number(ctx.settings.vuJusque ?? Date.now() - 60e3), now = Date.now();
    for (const e of external(ctx.home, since)) {
      const c = country(ctx.home, e.far); if (!c) continue;
      const learning = (knownSince(ctx.home, e.dev) ?? now) > now - LEARN_MS;
      if (firstSeen(ctx.home, e.dev, 'pays', c, now) && !learning && ctx.settings.alertePays !== false) ctx.alert({ level: 'moyenne', title: `${e.dev} parle pour la première fois avec ${flag(c)} ${countryName(c)}`, detail: `${e.site || e.far} · ${e.app} · ${size(e.bytes)}`, key: `pays:${e.dev}:${c}` });
    }
    // Le service se retient pour tout échange (même sans pays connu) ; l'alerte « service nouveau » si tu l'as demandée.
    for (const e of external(ctx.home, since)) {
      const sv = e.site || e.app; if (!sv) continue;
      const learning = (knownSince(ctx.home, e.dev) ?? now) > now - LEARN_MS;
      if (firstSeen(ctx.home, e.dev, 'service', sv, now) && !learning && ctx.settings.alerteService === true) ctx.alert({ level: 'info', title: masquer(`${e.dev} parle pour la première fois avec ${sv}`).slice(0, 200), detail: masquer(`${e.far} · ${e.app} · ${size(e.bytes)}`), key: `service:${e.dev}:${sv}`.slice(0, 200) });
    }
    // Les alertes des règles de détection (par signature) et les anomalies : le texte passe par le masqueur.
    for (const h of journal(ctx.home, 'alertes', { since, limit: 50 }) as Array<{ at: number; paquet: number; sid: number; msg: string; priorite: number; src: string; sport: number | null; dst: string; dport: number | null }>) {
      ctx.alert({ level: h.priorite <= 1 ? 'haute' : 'moyenne', title: masquer(`Règle ${h.sid} : ${h.msg}`).slice(0, 200), detail: masquer(`${h.src}${h.sport != null ? `:${h.sport}` : ''} → ${h.dst}${h.dport != null ? `:${h.dport}` : ''} · paquet n° ${h.paquet}`), key: `regle:${h.sid}:${h.src}:${h.dst}` });
    }
    for (const a of anomalies(ctx.home, now)) ctx.alert({ level: 'moyenne', title: masquer(`${a.sorte === 'balise' ? 'Balise' : 'Balayage'} : ${a.src} → ${a.dst}`).slice(0, 200), detail: masquer(a.detail), key: `anomalie:${a.sorte}:${a.src}:${a.dst}` });
    const lim = Number(ctx.settings.seuil ?? 0);
    if (lim > 0) { const tp = throughput(ctx.home, { since: now - 60e3, bucketMs: 60e3, until: now })[0]; const v = (tp.entrant + tp.sortant) / 1e6 / 60; if (v > lim) ctx.alert({ level: 'moyenne', title: `Débit élevé : ${v.toFixed(1)} Mo/s`, detail: `au-delà de ton seuil de ${lim} Mo/s`, key: 'seuil' }); }
    ctx.saveSettings({ vuJusque: now });
  } },
  stop() { shutdown(); fermerCapture(); },
  // Les fichiers envoyés depuis l'appareil (une capture à ouvrir, des règles) : lus puis effacés.
  depot: (ctx) => ({ dossier: join(ctx.dir, 'depots'), ref: (nom) => `depot:${nom}` }),
  // Pas de « retrait » : la route des fichiers d'appli ne sait pas qui demande (un membre qui a droit à Ariane y passe),
  // et un fichier de capture porte les contenus bruts. « Enregistrer » remet le fichier dans la réponse de l'action.
  start(ctx) {
    // Les fichiers de capture qu'une version d'essai aurait laissés sur le disque (en clair) : effacés.
    rmSync(join(ctx.dir, 'exports'), { recursive: true, force: true });
    // Un fichier envoyé dont l'action n'a jamais tourné (refusée, page fermée) : il ne reste pas.
    rmSync(join(ctx.dir, 'depots'), { recursive: true, force: true });
    chargerRegles(ctx);
    startPump(ctx.home);
    if (ctx.settings.paused) setPaused(ctx.home, true);
    for (const sc of recorded(ctx)) { try { capture(ctx.home, sc, { recording: true, maxMs: 365 * 864e5 }); } catch { /* adresse devenue invalide */ } }
  },
};
