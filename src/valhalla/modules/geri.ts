// Méduse — l'anti-malware d'Odin pour CE QUI N'EST PAS UN FICHIER : les connexions sortantes (comparées à
// toutes les listes d'adresses malveillantes — FireHOL, Feodo Tracker des botnets, et les indicateurs
// ThreatFox/URLhaus d'Asclépios), les requêtes DNS, et le COMPORTEMENT des programmes (règles Sigma :
// persistance, tâche planifiée, service, processus anormal, connexion). Chaque connexion est aussi notée
// dans un journal (qui parle à qui, depuis quand). Une adresse malveillante est bannie par Cerbère,
// l'alerte part dans Forseti. Le cerveau de décision est pur (src/valhalla/geri/malveillant.ts), réutilisé
// sans doublon par la console EDR.

import { isIP } from 'node:net';
import { lookup as dnsLookup, reverse as dnsReverse } from 'node:dns/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chargerPlusieurs, type RegleCompilee } from '../geri/sigma.ts';
import { verdictComportement } from '../geri/malveillant.ts';
import { isPrivateV4 } from '../../hlidskjalf/discover.ts';
import { deepIdentify, formatDeep } from '../../hlidskjalf/deep.ts';
import { pageTitle } from '../../hlidskjalf/identify.ts';
import { country, countryName, flag, hasTable } from '../geoip.ts';
import { reseauxAttaquants } from '../loki/attaquants.ts';
import type { Action, ActionResult, ModCtx, Module } from '../types.ts';
import { tabletteQuiDemande } from '../gjoll/session.ts';
import { adresseSpeciale, contexteBannir, normaliser, refusBannir } from '../ran-bannir.ts';
import {
  GRAVITES, STATUTS, ajouterEvenement, changerDetection, changerEnquete, changerGravite, changerStatut, commenter, detection, enqueteVue,
  lireDetections, lireEnquetes, noterDetection, ouvrirEnquete, propre, type Detection, type Evenement,
} from '../geri/console.ts';

export interface Conn { proto: string; local: string; remote: string; rip: string; rport: number; prog: string }
export function parseSs(out: string): Conn[] {
  return out.split('\n').map((l) => {
    const c = l.trim().split(/\s+/); if (c.length < 5) return undefined;
    const proto = c[0], local = c[3] ?? '', remote = c[4] ?? '';
    const cut = remote.lastIndexOf(':'), rip = remote.slice(0, cut).replace(/^\[|\]$/g, '').replace(/^::ffff:/, ''), rport = Number(remote.slice(cut + 1));
    if (!isIP(rip)) return undefined;
    return { proto, local, remote, rip, rport, prog: /users:\(\("([^"]+)"/.exec(l)?.[1] ?? '?' };
  }).filter((x): x is Conn => Boolean(x));
}
/** Listes d'adresses : une IP ou un réseau CIDR par ligne (commentaires #). */
export function parseList(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const l of text.split('\n')) { const m = /^\s*(\d+\.\d+\.\d+\.\d+)(?:\/(\d+))?/.exec(l); if (!m) continue; const ip = toInt(m[1]), bits = Number(m[2] ?? 32); const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0; out.push([(ip & mask) >>> 0, mask]); }
  return out;
}
const toInt = (ip: string) => ip.split('.').reduce((a, x) => ((a << 8) | Number(x)) >>> 0, 0);
export const inList = (ip: string, list: Array<[number, number]>) => { if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false; const n = toInt(ip); return list.some(([net, mask]) => ((n & mask) >>> 0) === net); };
const BAD_PORTS: Record<number, string> = { 3333: 'pool de minage', 4444: 'porte dérobée courante', 5555: 'pool de minage / ADB', 6667: 'IRC (botnets)', 14444: 'pool de minage', 1337: 'porte dérobée', 31337: 'porte dérobée' };
const LISTS = ['https://iplists.firehol.org/files/firehol_level1.netset', 'https://feodotracker.abuse.ch/downloads/ipblocklist.txt'];

let cache: Array<[number, number]> | undefined;
function list(ctx: ModCtx): Array<[number, number]> { if (!cache) { const f = join(ctx.dir, 'listes.txt'); cache = existsSync(f) ? parseList(readFileSync(f, 'utf8')) : []; } return [...cache, ...reseauxAttaquants(ctx.home)]; }
const HEURE_MS = 3_600_000, JOUR_MS = 86_400_000;
const dateDe = (v: unknown) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? t : 0; };
/**
 * La veille retélécharge-t-elle les listes maintenant ? Pur. Une fois par jour ; après un échec, au plus une fois par heure
 * (sa réponse du 01/12 ; avant : toutes les 45 secondes). Une heure qui recule (date notée « dans le futur ») ou qui saute
 * en avant ne bloque jamais pour toujours : l'essai part, et sa date (réussite ou échec) devient la nouvelle référence —
 * jamais de rafale, puisque chaque essai note sa date.
 */
export function listesDues(s: Record<string, unknown>, maintenant: number): boolean {
  const ok = dateDe(s.listsAt), echec = dateDe(s.listsEchecAt);
  if (ok && maintenant - ok >= 0 && maintenant - ok <= JOUR_MS) return false; // à jour
  if (echec && maintenant - echec >= 0 && maintenant - echec < HEURE_MS) return false; // échec il y a moins d'une heure
  return true;
}
/** Quand la veille réessaiera (pour la page) : rien = au prochain passage (toutes les 45 s). Pur. */
export function prochainEssaiListes(s: Record<string, unknown>, maintenant: number): number | null {
  const ok = dateDe(s.listsAt), echec = dateDe(s.listsEchecAt);
  const t = Math.max(ok && maintenant - ok >= 0 && maintenant - ok <= JOUR_MS ? ok + JOUR_MS : 0, echec && maintenant - echec >= 0 && maintenant - echec < HEURE_MS ? echec + HEURE_MS : 0);
  return t || null;
}
const raisonEchec = (e: unknown) => { const x = e as Error & { cause?: { code?: string } }; return String(x?.name === 'TimeoutError' ? 'délai dépassé' : x?.cause?.code ?? x?.message ?? 'erreur').slice(0, 80); };
/** Télécharge les deux listes (mêmes adresses, rien d'envoyé). Note la réussite, ou l'échec et sa raison (pour la page et le rythme de la veille). */
async function refresh(ctx: ModCtx): Promise<{ n: number; ok: boolean; erreur?: string }> {
  let text = ''; const pbs: string[] = [];
  for (const u of LISTS) { try { const r = await ctx.fetch(u, { signal: AbortSignal.timeout(30_000) }); if (r.ok) text += `${await r.text()}\n`; else pbs.push(`${new URL(u).host} : réponse ${r.status}`); } catch (e) { pbs.push(`${new URL(u).host} : ${raisonEchec(e)}`); } }
  const quand = ctx.now().toISOString(), erreur = pbs.length ? propre(pbs.join(' ; '), 300) : undefined;
  if (!text) { ctx.saveSettings({ listsEchecAt: quand, listsErreur: erreur ?? 'aucune liste reçue', listsErreurAt: quand }); return { n: list(ctx).length, ok: false, erreur: erreur ?? 'aucune liste reçue' }; }
  writeFileSync(join(ctx.dir, 'listes.txt'), text); cache = parseList(text);
  ctx.saveSettings({ listsAt: quand, listsEchecAt: undefined, listsErreur: erreur ? `une liste a manqué : ${erreur}` : undefined, listsErreurAt: erreur ? quand : undefined });
  return { n: cache.length, ok: true, ...(erreur ? { erreur } : {}) };
}
/** Pour la console EDR (Argos) : « cette IP est-elle dans les listes d'adresses malveillantes de Méduse ? », sur les connexions sortantes des postes du parc. Réutilise les mêmes listes, sans doublon. */
export function estMalveillante(ctx: ModCtx): (ip: string) => boolean { const l = list(ctx); return (ip) => inList(ip, l); }
type JournalRow = { prog: string; dest: string; first: string; last: string; n: number };
function journal(ctx: ModCtx): Record<string, JournalRow> { try { return JSON.parse(readFileSync(join(ctx.dir, 'journal.json'), 'utf8')); } catch { return {}; } }

// Règles de comportement au format Sigma : lues depuis sigma.yml (une ou plusieurs règles, séparées par « --- »),
// compilées une fois et gardées en cache. Mises à jour par Talos (source dédiée), testées avant activation ailleurs.
let regles: { regles: RegleCompilee[]; ecartees: number } | undefined;
function sigma(ctx: ModCtx): { regles: RegleCompilee[]; ecartees: number } {
  if (!regles) { const f = join(ctx.dir, 'sigma.yml'); regles = existsSync(f) ? chargerPlusieurs(readFileSync(f, 'utf8')) : { regles: [], ecartees: 0 }; }
  return regles;
}
/** Recharge les règles Sigma depuis le disque (après une mise à jour de la source). */
export function rechargerSigma(ctx: ModCtx): number { regles = undefined; return sigma(ctx).regles.length; }

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | undefined> => Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
/** Ce qu'on analyse : une adresse IP, un nom de machine, ou un lien. Pur. */
export function cibleDe(raw: string): { hote: string; url?: URL } {
  const t = raw.trim(); if (!t || t.length > 500 || /\s/.test(t)) throw new Error('donne une adresse IP, un nom de machine ou un lien');
  if (/^https?:\/\//i.test(t)) { let u: URL; try { u = new URL(t); } catch { throw new Error('lien illisible'); } if (u.username || u.password) throw new Error('lien avec identifiant refusé'); return { hote: u.hostname.replace(/^\[|\]$/g, ''), url: u }; }
  const hote = isIP(t) ? t : t.replace(/^\[|\]$/g, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  if (!isIP(hote) && !/^[A-Za-z0-9]([\w.-]{0,251}[A-Za-z0-9])?$/.test(hote)) throw new Error('adresse ou nom invalide');
  return { hote };
}
/** Une adresse de la maison (privée, locale) plutôt que d'Internet ? Pur. */
export const deLaMaison = (ip: string) => isPrivateV4(ip) || /^(127\.|169\.254\.|::1$|fe80:|f[cd][0-9a-f]{2}:)/i.test(ip);
/**
 * Pourquoi cette adresse n'est pas une adresse d'Internet où Odin peut aller lire une page (rien : elle l'est). Pur.
 * La maison, la machine elle-même (« 0.0.0.0 », « ::ffff:127.0.0.1 » compris), les adresses réservées et partagées.
 */
export function nonPublique(ip0: string): string | undefined {
  const ip = normaliser(String(ip0 ?? '').replace(/^\[|\]$/g, '').replace(/%.*$/, ''));
  if (!isIP(ip)) return 'adresse illisible';
  if (deLaMaison(ip)) return 'adresse de la maison ou de la machine';
  if (isIP(ip) === 4) { const [a, b] = ip.split('.').map(Number); if (a === 198 && (b === 18 || b === 19)) return 'adresse réservée aux essais de réseau'; }
  if (/^64:ff9b:/i.test(ip)) return 'adresse traduite (elle peut viser la maison)';
  const sp = adresseSpeciale(ip); return sp && sp !== 'adresse de diffusion' ? sp : undefined;
}
const resoudreNom = async (h: string): Promise<string[]> => ((await withTimeout(dnsLookup(h, { all: true }), 6000)) ?? []).map((x) => x.address);
/**
 * Regarde une page d'Internet (relecture du 01/12 : un lien venu d'un attaquant ne doit pas faire lire à Odin une page de
 * la maison ou de la machine). Chaque étape — le lien de départ et chaque redirection, 4 au plus — est vérifiée avant de
 * partir : toutes les adresses du nom doivent être d'Internet ; seuls http et https ; jamais les paramètres d'un lien.
 * Reste possible : un nom qui change d'adresse entre la vérification et la demande (le serveur de noms d'un attaquant).
 */
export async function regarderPage(depart: URL, f: typeof fetch, resoudre: (h: string) => Promise<string[]> = resoudreNom): Promise<{ r?: Response; url: URL; refus?: string; sauts: number }> {
  let u = depart;
  for (let sauts = 0; ; sauts++) {
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { url: u, refus: `lien ${u.protocol} non suivi`, sauts };
    if (u.username || u.password) return { url: u, refus: 'lien avec identifiant non suivi', sauts };
    const hote = u.hostname.replace(/^\[|\]$/g, ''), ips = isIP(hote) ? [hote] : await resoudre(hote);
    if (!ips.length) return { url: u, refus: `${hote} ne mène à aucune adresse`, sauts };
    for (const ip of ips) { const pb = nonPublique(ip); if (pb) return { url: u, refus: `${hote} mène à ${ip.slice(0, 60)} (${pb}) : Odin n'y va pas`, sauts }; }
    const r = await f(u, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; Odin)' } });
    const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (!loc) return { r, url: u, sauts };
    await r.body?.cancel().catch(() => undefined);
    if (sauts >= 4) return { url: u, refus: 'trop de redirections', sauts };
    try { const n = new URL(loc, u); u = n.protocol === 'http:' || n.protocol === 'https:' ? new URL(`${n.protocol}//${n.host}${n.pathname.slice(0, 300)}`) : n; } catch { return { url: u, refus: 'redirection illisible', sauts }; }
  }
}
/**
 * Analyse d'une adresse, d'un poste ou d'un lien, sans rien forcer :
 *  - adresse de la maison : identification complète (nom, système, ports ouverts, partages), comme Horus ;
 *  - adresse d'Internet : nom, pays, listes d'adresses malveillantes — jamais de balayage de ports chez les autres ;
 *  - nom ou lien : où il mène, la page (titre, serveur), le certificat, et l'avis de l'antivirus.
 */
async function analyser(ctx: ModCtx, raw: string): Promise<{ text: string; data: Record<string, unknown> }> {
  const c = cibleDe(raw), out: string[] = [], data: Record<string, unknown> = { cible: raw.trim() };
  let ips: string[] = [];
  if (isIP(c.hote)) ips = [normaliser(c.hote)];
  else { ips = (await resoudreNom(c.hote)).map(normaliser); if (!ips.length) { out.push(`${c.hote} : ce nom ne mène à aucune adresse (introuvable dans le DNS).`); return { text: out.join('\n'), data }; } out.push(`${c.hote} mène à ${ips.slice(0, 6).join(', ')}${ips.length > 6 ? '…' : ''}.`); }
  data.adresses = ips;
  const v4 = ips.find((x) => isIP(x) === 4) ?? ips[0], speciale = !deLaMaison(v4) ? nonPublique(v4) : undefined;
  if (speciale) {
    // Ni la maison ni Internet (« 0.0.0.0 », adresse partagée de l'opérateur, réservée…) : rien n'est demandé.
    out.push(`${v4} n'est pas une adresse d'Internet : ${speciale}. Rien n'est demandé.`);
  } else if (deLaMaison(v4)) {
    out.push(`${v4} est une adresse de la maison (réseau privé).`);
    if (isPrivateV4(v4)) { const d = await withTimeout(deepIdentify(v4), 25_000); if (d) { out.push(formatDeep(d)); data.appareil = d; } else out.push('L\'appareil ne répond pas (éteint, ou hors de portée de la machine d\'Odin).'); }
  } else {
    const noms = await withTimeout(dnsReverse(v4), 4000), cc = isIP(v4) === 4 && hasTable(ctx.home) ? country(ctx.home, v4) : undefined, listes = list(ctx);
    out.push(`${v4} est une adresse d'Internet (publique).`);
    out.push(`- Nom : ${noms?.length ? noms.slice(0, 3).join(', ') : 'aucun nom déclaré'}`);
    out.push(`- Pays : ${cc ? `${flag(cc)} ${countryName(cc)}` : hasTable(ctx.home) ? 'inconnu' : 'non connu (la table des pays n\'est pas encore téléchargée)'}`);
    out.push(isIP(v4) === 4 ? (inList(v4, listes) ? '- ⚠ Elle est dans les listes d\'adresses malveillantes.' : `- ✓ Dans aucune liste d'adresses malveillantes (${listes.length} réseaux connus${listes.length ? '' : ' : lance « Mettre à jour les listes »'}).`) : '- Listes : adresses IPv6 non couvertes.');
    out.push('- Je ne balaye pas les ports d\'une adresse d\'Internet qui n\'est pas à toi.');
    data.pays = cc; data.noms = noms ?? []; data.malveillante = isIP(v4) === 4 && inList(v4, listes);
  }
  // Un nom ou un lien : la page elle-même (sans ses paramètres), son certificat, l'avis de l'antivirus.
  if ((c.url || !isIP(c.hote)) && !deLaMaison(v4) && !speciale) {
    const u = c.url ? new URL(`${c.url.origin}${c.url.pathname.slice(0, 300)}`) : new URL(`https://${c.hote}/`);
    try {
      // Chaque étape est vérifiée avant de partir : jamais une page de la maison ni de la machine (relecture du 01/12).
      const p = await regarderPage(u, ctx.fetch, async (h) => (h === c.hote ? ips : (await resoudreNom(h)).map(normaliser)));
      if (p.refus || !p.r) { out.push(`Page ${u.href} : non regardée (${p.refus ?? 'pas de réponse'}).`); data.page = { refus: p.refus }; }
      else {
        const r = p.r, finale = p.url.href;
        const body = /html|text/.test(r.headers.get('content-type') ?? '') ? (await r.text()).slice(0, 200_000) : (await r.body?.cancel(), '');
        const titre = body ? pageTitle(body) : '';
        out.push(`Page ${u.href} : code ${r.status}${finale !== u.href ? ` · redirigée vers ${finale.slice(0, 200)}` : ''}${titre ? ` · titre « ${titre.slice(0, 120)} »` : ''}${r.headers.get('server') ? ` · serveur ${r.headers.get('server')!.slice(0, 60)}` : ''}`);
        data.page = { code: r.status, titre, finale };
      }
    } catch (e) { out.push(`Page ${u.href} : pas de réponse (${String((e as Error).name === 'TimeoutError' ? 'délai dépassé' : (e as { cause?: { code?: string } }).cause?.code ?? (e as Error).message).slice(0, 80)}).`); }
    if (c.url?.search) out.push('(Les paramètres du lien ne sont pas envoyés : seule la page est regardée.)');
    const av = await ctx.call('ullr', 'adresse', { lien: c.url?.href ?? c.hote }, 'avis de l\'antivirus sur ce lien').catch(() => undefined);
    if (av?.text) out.push(`Antivirus (Asclépios) : ${av.text.split('\n')[0].slice(0, 240)}`);
  }
  return { text: out.join('\n'), data };
}

// ---------- La console de sécurité (alertes → paquet → machine → historique, enquêtes) ----------
// Tout est au propriétaire seul (refusé côté serveur aux autres), et refusé à une tablette (même « complet » : Odin agit
// pour elle sur la route des boutons). Rien de cela ne va dans `view()`, lue sans session par l'écran de la maison.
const refusTablette = (quoi: string): ActionResult | undefined => {
  const t = tabletteQuiDemande();
  return t ? { ok: false, text: `Refusé depuis ${propre(t, 80)} : ${quoi}, c'est avec la session du propriétaire seulement (pas depuis une tablette). Rien n'est fait ni montré.`, data: { code: 'session' } } : undefined;
};
/** Une action réservée : propriétaire seul, et la tablette refusée avant toute lecture. */
const reservee = (a: Action, quoi: string): Action => ({ ...a, proprietaireSeul: true, run: (ctx, i) => refusTablette(quoi) ?? a.run(ctx, i) });

export const BAN_MINUTES_GERI = [60, 1440, 10_080] as const;
const minutesBan = (i: Record<string, unknown>) => ((BAN_MINUTES_GERI as readonly number[]).includes(Number(i.minutes)) ? Number(i.minutes) : 1440);
const duree = (m: number) => (m >= 1440 ? `${Math.round(m / 1440)} jour${m >= 2880 ? 's' : ''}` : `${Math.round(m / 60)} heure${m >= 120 ? 's' : ''}`);
const PERIODES = [1, 24, 168] as const;
const heures = (i: Record<string, unknown>) => ((PERIODES as readonly number[]).includes(Number(i.heures)) ? Number(i.heures) : 24);
const titreDetection = (d: Detection) => (d.sorte === 'liste' ? 'Connexion vers une adresse malveillante' : `Port de pirate : ${BAD_PORTS[d.port] ?? `port ${d.port}`}`);
const numero = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : 0; };

export interface LigneAlerte {
  ref: string; source: 'Méduse' | 'Ariane'; sorte: string; niveau: 'critique' | 'haute' | 'moyenne'; titre: string; at: number; premier?: number; n: number;
  src: string; dst: string; port?: number; prog?: string; paquet?: number; vu?: boolean;
  /** bannie EN CE MOMENT (relu chez Cerbère ; la fin d'un bannissement n'est plus « bannie ») */ banni?: boolean;
  /** l'adresse que « Bannir » proposerait (rien : aucune ne peut l'être) */ bannir: string | null;
  /** l'adresse que « Débannir » libérerait (rien : elle n'est pas bannie en ce moment) */ debannir?: string | null;
  /** où en est le bannissement de cette alerte de Méduse */ etat?: 'bannie' | 'débannie' | 'fini' | 'pas bannie';
  /** fin du bannissement (lue chez Cerbère) */ jusqua?: number; /** pourquoi elle n'a pas été bannie */ pasBannie?: string;
}
type Ban = { ip: string; until: number };
/**
 * Les bannis de Cerbère en ce moment (adresse → fin), lus par son action « bannis » ; rien : Cerbère n'a pas répondu
 * (désactivé, absent). L'état d'un bannissement se relit toujours chez lui : c'est lui qui le défait à la fin.
 */
async function bannisCerbere(ctx: ModCtx, pourquoi: string, interne: boolean): Promise<Map<string, number> | undefined> {
  const r = await ctx.call('garmr', 'bannis', {}, pourquoi, interne ? { interne: true } : undefined).catch(() => undefined);
  if (!r || r.ok === false || !Array.isArray(r.data)) return undefined;
  const m = new Map<string, number>(); for (const b of (r.data as Ban[]).slice(0, 10_000)) if (b && typeof b.ip === 'string' && Number(b.until) > 0) m.set(b.ip, Number(b.until));
  return m;
}
/** Les adresses que le propriétaire a débannies depuis Méduse : la veille ne les rebannit plus d'elle-même (elle propose « Bannir »). */
const MAX_DEBANNIES = 1000;
const debannies = (ctx: ModCtx): string[] => (Array.isArray(ctx.settings.debannies) ? (ctx.settings.debannies as unknown[]).filter((x): x is string => typeof x === 'string') : []);
/** Une durée lisible (« 24 heures », « 4 jours », « 30 minutes »). Pur. */
export const dureeLisible = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m >= 2880 ? `${Math.round(m / 1440)} jours` : m >= 120 ? `${Math.round(m / 60)} heures` : m >= 60 ? '1 heure' : `${m} minute${m > 1 ? 's' : ''}`; };
const niveauAriane = (p: unknown) => (Number(p) === 1 ? 'critique' : Number(p) === 2 ? 'haute' : 'moyenne') as LigneAlerte['niveau'];
type AlerteAriane = { id: number; at: number; paquet: number; sid: number; msg: string; priorite?: number; src: string; sport?: number; dst: string; dport?: number; proto?: string; bannir?: string | null };
type AnomalieAriane = { sorte: string; src: string; dst: string; detail: string; n: number; debut: number; fin: number };

/** Les alertes de Méduse et d'Ariane (lues par ses actions), sur la période ; les acquittées seulement si demandé. */
async function alertesConsole(ctx: ModCtx, h: number, acquittees: boolean): Promise<{ lignes: LigneAlerte[]; ariane: string; abime?: string }> {
  const maintenant = ctx.now().getTime(), depuis = maintenant - h * 3_600_000, cb = contexteBannir(ctx.home), lignes: LigneAlerte[] = [], det = lireDetections(ctx.dir);
  const vues = det.lignes.filter((d) => !(d.dernier < depuis || (d.vu && !acquittees)));
  // L'état de chaque bannissement se relit chez Cerbère (une fois pour toutes les lignes) : la pastille ne ment pas.
  const ban = vues.some((d) => d.banni || d.debannie) ? await bannisCerbere(ctx, 'quelles adresses sont bannies ? (console de Méduse)', true) : new Map<string, number>();
  for (const d of vues) {
    const jusqua = ban ? ban.get(d.ip) : d.banni && !d.debannie && (d.jusqua ?? 0) > maintenant ? d.jusqua : undefined; // Cerbère muet : la fin notée
    const etat: LigneAlerte['etat'] = jusqua ? 'bannie' : d.debannie ? 'débannie' : d.banni ? 'fini' : d.pasBannie ? 'pas bannie' : undefined;
    lignes.push({ ref: `m:${d.id}`, source: 'Méduse', sorte: d.sorte === 'liste' ? 'adresse malveillante' : 'port de pirate', niveau: d.niveau, titre: titreDetection(d), at: d.dernier, premier: d.premier, n: d.n,
      src: '', dst: propre(d.ip, 64), port: d.port, prog: propre(d.prog, 120), vu: Boolean(d.vu), banni: Boolean(jusqua), bannir: jusqua || refusBannir(d.ip, cb) ? null : d.ip,
      debannir: jusqua ? d.ip : null, ...(etat ? { etat } : {}), ...(jusqua ? { jusqua } : {}), ...(etat === 'pas bannie' ? { pasBannie: propre(d.pasBannie, 240) } : {}) });
  }
  let ariane = '';
  const j = await ctx.call('ran', 'journal', { sorte: 'alertes', minutes: h * 60 }, 'les alertes des règles, pour la console de Méduse', { interne: true }).catch((e) => ({ ok: false, text: String((e as Error).message) }) as ActionResult);
  if (j.ok === false) ariane = propre(j.text, 200);
  else for (const a of ((j.data as { lignes?: AlerteAriane[] } | undefined)?.lignes ?? []).slice(0, 1000)) {
    lignes.push({ ref: `a:${numero(a.id)}`, source: 'Ariane', sorte: 'règle de détection', niveau: niveauAriane(a.priorite), titre: propre(a.msg, 200) || `règle ${numero(a.sid)}`, at: Number(a.at) || 0, n: 1,
      src: propre(a.src, 64), dst: propre(a.dst, 64), port: Number(a.dport) || undefined, paquet: numero(a.paquet) || undefined, bannir: typeof a.bannir === 'string' ? propre(a.bannir, 64) : null });
  }
  const an = await ctx.call('ran', 'anomalies', {}, 'les anomalies, pour la console de Méduse', { interne: true }).catch(() => ({ ok: false, text: '' }) as ActionResult);
  if (an.ok !== false) for (const a of ((an.data as AnomalieAriane[] | undefined) ?? []).slice(0, 300)) {
    if (Number(a.fin) < depuis) continue;
    lignes.push({ ref: `n:${propre(a.sorte, 40)}|${propre(a.src, 64)}|${propre(a.dst, 64)}`, source: 'Ariane', sorte: 'anomalie', niveau: 'moyenne', titre: `Anomalie : ${propre(a.sorte, 40)} — ${propre(a.detail, 160)}`, at: Number(a.fin) || 0, premier: Number(a.debut) || undefined, n: 1,
      src: propre(a.src, 64), dst: propre(a.dst, 64), bannir: null });
  }
  lignes.sort((a, b) => b.at - a.at);
  return { lignes, ariane, ...(det.abime ? { abime: det.abime } : {}) };
}
/** Un événement d'enquête, lu par Odin d'après sa référence (jamais d'après un texte envoyé par la page). */
async function evenementDe(ctx: ModCtx, ref: string): Promise<Evenement> {
  const r = String(ref ?? '').slice(0, 200);
  if (r.startsWith('m:')) { const d = detection(ctx.dir, numero(r.slice(2))); if (!d) throw new Error('alerte de Méduse introuvable'); return { ref: `m:${d.id}`, source: 'Méduse', titre: `${titreDetection(d)} (${d.prog})`, at: d.dernier, src: '', dst: d.ip }; }
  if (r.startsWith('a:')) {
    const j = await ctx.call('ran', 'journal', { sorte: 'alertes', minutes: 7 * 1440 }, 'une alerte d\'Ariane, pour une enquête de Méduse', { interne: true }).catch(() => ({ ok: false, text: '' }) as ActionResult);
    const h = j.ok === false ? undefined : ((j.data as { lignes?: AlerteAriane[] } | undefined)?.lignes ?? []).find((x) => numero(x.id) === numero(r.slice(2)));
    if (!h) throw new Error('alerte d\'Ariane introuvable (effacée, plus vieille que 7 jours, ou Ariane ne répond pas)');
    return { ref: `a:${numero(h.id)}`, source: 'Ariane', titre: court(h.msg, 200), at: Number(h.at) || 0, src: court(h.src, 64), dst: court(h.dst, 64), paquet: numero(h.paquet) || undefined };
  }
  if (r.startsWith('n:')) {
    const an = await ctx.call('ran', 'anomalies', {}, 'une anomalie, pour une enquête de Méduse', { interne: true }).catch(() => ({ ok: false, text: '' }) as ActionResult);
    const a = an.ok === false ? undefined : ((an.data as AnomalieAriane[] | undefined) ?? []).find((x) => `n:${propre(x.sorte, 40)}|${propre(x.src, 64)}|${propre(x.dst, 64)}` === r);
    if (!a) throw new Error('anomalie introuvable (elle n\'est plus en cours)');
    return { ref: r, source: 'Ariane', titre: `Anomalie : ${court(a.sorte, 40)} — ${court(a.detail, 160)}`, at: Number(a.fin) || 0, src: court(a.src, 64), dst: court(a.dst, 64) };
  }
  throw new Error('alerte inconnue');
}
const court = (s: unknown, n: number) => String(s ?? '').slice(0, n);

/** Le pivot : une adresse → la machine (sans rien envoyer dehors) → son historique chez Méduse, Ariane, Cerbère et dans les enquêtes. */
async function pivot(ctx: ModCtx, ip0: string) {
  const ip = String(ip0 ?? '').trim().replace(/^::ffff:/, '');
  if (!isIP(ip)) throw new Error('donne une adresse IP');
  const maison = deLaMaison(ip), cc = !maison && isIP(ip) === 4 && hasTable(ctx.home) ? country(ctx.home, ip) : undefined;
  const t = await ctx.call('garmr', 'tableau', {}, 'cette adresse est-elle bannie ? (console de Méduse)', { interne: true }).catch(() => ({ ok: false, text: '' }) as ActionResult);
  const ban = t.ok === false ? undefined : ((t.data as { bannis?: Array<{ ip: string; until: number; reason: string; count: number }> } | undefined)?.bannis ?? []).find((b) => b.ip === ip);
  const al = await ctx.call('ran', 'journal', { sorte: 'alertes', minutes: 7 * 1440, ip }, 'les alertes de cette adresse (console de Méduse)', { interne: true }).catch(() => ({ ok: false, text: '' }) as ActionResult);
  const tls = await ctx.call('ran', 'journal', { sorte: 'tls', minutes: 1440, ip }, 'les sites de cette adresse (console de Méduse)', { interne: true }).catch(() => ({ ok: false, text: '' }) as ActionResult);
  const j = Object.values(journal(ctx)).filter((r) => r.dest.startsWith(`${ip}:`)).sort((a, b) => b.last.localeCompare(a.last)).slice(0, 30);
  const det = lireDetections(ctx.dir).lignes.filter((d) => d.ip === ip).sort((a, b) => b.dernier - a.dernier).slice(0, 30);
  const enq = lireEnquetes(ctx.dir).liste.filter((e) => e.observables.includes(ip)).map((e) => ({ id: e.id, titre: propre(e.titre, 140), statut: e.statut }));
  const sites = new Set<string>(); if (tls.ok !== false) for (const r of ((tls.data as { lignes?: Array<{ site?: string }> } | undefined)?.lignes ?? [])) { if (r.site && sites.size < 20) sites.add(propre(r.site, 120)); }
  return {
    ip, machine: {
      maison, pays: cc ? `${flag(cc)} ${countryName(cc)}` : maison ? '' : hasTable(ctx.home) ? 'inconnu' : 'non connu (table des pays pas téléchargée)',
      listes: isIP(ip) === 4 && !maison ? inList(ip, list(ctx)) : null,
      banni: ban ? { jusqua: ban.until, raison: propre(ban.reason, 120), fois: ban.count } : null, cerbere: t.ok !== false,
    },
    historique: {
      connexions: j.map((r) => ({ prog: propre(r.prog, 120), dest: propre(r.dest, 80), n: r.n, premier: r.first, dernier: r.last })),
      detections: det.map((d) => ({ ref: `m:${d.id}`, titre: titreDetection(d), prog: propre(d.prog, 120), port: d.port, n: d.n, dernier: d.dernier, banni: Boolean(ban) })), // bannie en ce moment : lu chez Cerbère
      ariane: al.ok === false ? null : ((al.data as { lignes?: AlerteAriane[] } | undefined)?.lignes ?? []).slice(0, 30).map((a) => ({ ref: `a:${numero(a.id)}`, titre: propre(a.msg, 200), at: Number(a.at) || 0, src: propre(a.src, 64), dst: propre(a.dst, 64), paquet: numero(a.paquet) || undefined })),
      sites: [...sites], enquetes: enq,
    },
  };
}

const CONSOLE: Action[] = [
  reservee({ id: 'alertes', label: 'Alertes de sécurité', what: 'Les alertes de Méduse (adresses malveillantes, ports de pirates) et d\'Ariane (règles, anomalies) sur la période, les plus récentes d\'abord', read: true, quiet: true, quick: false, external: true,
    params: [{ key: 'heures', label: 'Sur les dernières… (heures)', kind: 'select', options: PERIODES.map(String), default: '24' }, { key: 'acquittees', label: 'Montrer les acquittées', kind: 'boolean', default: false }],
    words: ['alertes de méduse', 'console de méduse', 'console de sécurité'],
    run: async (ctx, i) => {
      const h = heures(i), r = await alertesConsole(ctx, h, i.acquittees === true), m = r.lignes.filter((x) => x.source === 'Méduse').length;
      return { text: `${r.lignes.length} alerte(s) sur ${h} h : ${m} de Méduse, ${r.lignes.length - m} d'Ariane${r.ariane ? ` (Ariane : ${r.ariane})` : ''}.${r.lignes[0] ? ` Dernière : ${r.lignes[0].titre}.` : ''}${r.abime ? ` ⚠ ${r.abime}.` : ''}`, data: { heures: h, lignes: r.lignes, ariane: r.ariane, abime: r.abime ?? '' } };
    } }, 'lire les alertes de sécurité'),
  reservee({ id: 'pivot', label: 'Machine et historique d\'une adresse', what: 'Pour une adresse : ce qu\'elle est (maison ou Internet, pays, listes, bannie ?) et son historique (connexions, alertes de Méduse et d\'Ariane, sites, enquêtes). Rien n\'est envoyé dehors', read: true, quiet: true, quick: false, external: true,
    params: [{ key: 'ip', label: 'Adresse IP', kind: 'text', required: true }],
    run: async (ctx, i) => { const p = await pivot(ctx, String(i.ip ?? '')); return { text: `${p.ip} : ${p.machine.maison ? 'adresse de la maison' : `adresse d'Internet${p.machine.pays ? `, ${p.machine.pays}` : ''}`}${p.machine.listes ? ', dans les listes d\'adresses malveillantes' : ''}${p.machine.banni ? ', bannie par Cerbère' : ''} · ${p.historique.connexions.length} connexion(s) notée(s), ${p.historique.detections.length} alerte(s) de Méduse, ${p.historique.ariane?.length ?? 0} d'Ariane, ${p.historique.enquetes.length} enquête(s).`, data: p }; } }, 'voir l\'historique d\'une adresse'),
  reservee({ id: 'acquitter', label: 'Acquitter une alerte', what: 'Marque une alerte de Méduse comme vue (elle ne se montre plus par défaut) ; « non » la remontre', quiet: true, quick: false,
    params: [{ key: 'detection', label: 'Numéro de l\'alerte de Méduse', kind: 'number', required: true }, { key: 'vu', label: 'Vue', kind: 'boolean', default: true }],
    run: (ctx, i) => { const vu = i.vu !== false, d = changerDetection(ctx.dir, numero(i.detection), (x) => { x.vu = vu; }); if (!d) return { ok: false, text: 'Alerte de Méduse introuvable.' }; return { text: `${vu ? 'Acquittée' : 'Remontrée'} : ${titreDetection(d)} (${propre(d.prog, 80)} → ${d.ip}).` }; } }, 'acquitter une alerte'),
  reservee({ id: 'bannir', label: 'Bannir l\'adresse d\'une alerte', what: 'Bannit au pare-feu, par Cerbère, l\'adresse d\'Internet d\'une alerte de Méduse (jamais une adresse de la maison, d\'Odin, de la box ni la tienne) ; ton accord à chaque fois', quick: false,
    params: [{ key: 'detection', label: 'Numéro de l\'alerte de Méduse', kind: 'number', required: true }, { key: 'minutes', label: 'Durée (minutes)', kind: 'select', options: BAN_MINUTES_GERI.map(String), default: '1440' }],
    // Toujours grave : la question dit l'adresse, la durée et l'alerte, à chaque fois.
    grave: (i, ctx) => { const d = ctx ? detection(ctx.dir, numero(i.detection)) : undefined; return d ? `bannir ${d.ip} au pare-feu pendant ${duree(minutesBan(i))} (par Cerbère ; plus longtemps si elle a déjà été bannie ; à défaire dans Cerbère, « Débannir »). Alerte : ${titreDetection(d)} — ${propre(d.prog, 80)} → ${d.ip}:${d.port}` : `bannir l'adresse de l'alerte de Méduse n° ${numero(i.detection) || '?'} (introuvable)`; },
    run: async (ctx, i) => {
      const d = detection(ctx.dir, numero(i.detection)); if (!d) return { ok: false, text: 'Rien n\'est banni : alerte de Méduse introuvable.' };
      const refus = refusBannir(d.ip, contexteBannir(ctx.home)); if (refus) return { ok: false, text: `Rien n'est banni : ${d.ip}, ${refus}.` };
      const m = minutesBan(i), r = await ctx.call('garmr', 'bannir', { ip: d.ip, raison: `alerte de Méduse : ${titreDetection(d)}`.slice(0, 120), source: 'Méduse', minutes: m }, `bannir ${d.ip} (alerte de Méduse)`, { interne: true });
      if (r.ok !== false) {
        const fin = (await bannisCerbere(ctx, `jusqu'à quand ${d.ip} est bannie (console de Méduse)`, true))?.get(d.ip);
        changerDetection(ctx.dir, d.id, (x) => { x.banni = true; delete x.debannie; delete x.pasBannie; if (fin) x.jusqua = fin; });
        // Rebannie par lui : la veille peut de nouveau la bannir d'elle-même si elle revient (elle était « débannie »).
        if (debannies(ctx).includes(d.ip)) ctx.saveSettings({ debannies: debannies(ctx).filter((x) => x !== d.ip) });
      }
      return { ok: r.ok !== false, text: r.ok === false ? `Cerbère n'a pas banni ${d.ip} : ${propre(r.text, 300)}` : `${propre(r.text, 300)} Pour le défaire : « Débannir ${d.ip} » sur l'alerte.` };
    } }, 'bannir une adresse'),
  // « Débannir » sur une alerte dont l'adresse est bannie (sa réponse du 01/12 : le bannissement automatique reste, et
  // l'alerte porte de quoi le défaire en un geste). Passe par l'action « debannir » de Cerbère, sans la modifier : même
  // question que chez lui (une seule fois), l'adresse relue dans l'alerte gardée par Méduse (jamais prise à la page).
  reservee({ id: 'debannir', label: 'Débannir l\'adresse d\'une alerte', what: 'Retire du pare-feu, par Cerbère, l\'adresse bannie d\'une alerte de Méduse ; ton accord à chaque fois, comme dans Cerbère', quick: false,
    params: [{ key: 'detection', label: 'Numéro de l\'alerte de Méduse', kind: 'number', required: true }],
    grave: (i, ctx) => { const d = ctx ? detection(ctx.dir, numero(i.detection)) : undefined; return d ? `débannir ${d.ip} : cette adresse peut de nouveau joindre la machine (Méduse ne la rebannira plus d'elle-même ; si elle revient, l'alerte proposera « Bannir »). Alerte : ${titreDetection(d)} — ${propre(d.prog, 80)} → ${d.ip}:${d.port}` : `débannir l'adresse de l'alerte de Méduse n° ${numero(i.detection) || '?'} (introuvable)`; },
    run: async (ctx, i) => {
      const d = detection(ctx.dir, numero(i.detection)); if (!d) return { ok: false, text: 'Rien n\'est débanni : alerte de Méduse introuvable.' };
      if (!isIP(d.ip)) return { ok: false, text: 'Rien n\'est débanni : l\'adresse de l\'alerte est illisible.' };
      const r = await ctx.call('garmr', 'debannir', { ip: d.ip }, `débannir ${d.ip} (alerte de Méduse)`, { interne: true });
      if (r.ok === false) return { ok: false, text: `Cerbère n'a pas débanni ${d.ip} : ${propre(r.text, 300)}` };
      const q = ctx.now().getTime();
      changerDetection(ctx.dir, d.id, (x) => { x.debannie = q; });
      ctx.saveSettings({ debannies: [...debannies(ctx).filter((x) => x !== d.ip), d.ip].slice(-MAX_DEBANNIES) });
      return { text: `${d.ip} est débannie : elle peut de nouveau joindre la machine. Méduse ne la rebannira plus d'elle-même ; si elle revient, l'alerte te proposera « Bannir ».`, data: { ip: d.ip } };
    } }, 'débannir une adresse'),
  reservee({ id: 'enquetes', label: 'Enquêtes de sécurité', what: 'Les enquêtes (ouvertes d\'abord) ; avec un numéro : toute l\'enquête (alertes, adresses, commentaires, historique)', read: true, quiet: true, quick: false, external: true,
    params: [{ key: 'id', label: 'Numéro de l\'enquête (vide : la liste)', kind: 'number', default: 0 }],
    words: ['enquêtes de méduse', 'mes enquêtes de sécurité'],
    run: (ctx, i) => {
      const f = lireEnquetes(ctx.dir), l = f.liste, e = numero(i.id) ? l.find((x) => x.id === numero(i.id)) : undefined;
      if (numero(i.id) && !e) return { ok: false, text: `Enquête n° ${numero(i.id)} introuvable.` };
      const ordre = (s: string) => STATUTS.indexOf(s as typeof STATUTS[number]);
      const liste = [...l].sort((a, b) => ordre(a.statut) - ordre(b.statut) || b.maj - a.maj).map((x) => ({ id: x.id, titre: propre(x.titre, 140), statut: x.statut, gravite: x.gravite, cree: x.cree, maj: x.maj, alertes: x.evenements.length, adresses: x.observables.length }));
      const ouvertes = l.filter((x) => x.statut !== 'fermée').length;
      return { text: `${e ? `Enquête n° ${e.id} « ${propre(e.titre, 140)} » : ${e.statut}, gravité ${e.gravite}, ${e.evenements.length} alerte(s), ${e.observables.length} adresse(s), ${e.commentaires.length} commentaire(s).` : `${l.length} enquête(s), dont ${ouvertes} pas fermée(s).`}${f.abime ? ` ⚠ ${f.abime}.` : ''}`, data: { liste, enquete: e ? enqueteVue(e) : null, abime: f.abime ?? '' } };
    } }, 'lire les enquêtes'),
  reservee({ id: 'enquete_ouvrir', label: 'Ouvrir une enquête', what: 'Une enquête neuve (titre, description, gravité), avec une alerte si tu en donnes une', quick: false,
    params: [{ key: 'titre', label: 'Titre', kind: 'text', required: true }, { key: 'description', label: 'Description', kind: 'textarea', default: '' }, { key: 'gravite', label: 'Gravité', kind: 'select', options: [...GRAVITES], default: 'moyenne' }, { key: 'alerte', label: 'Alerte à joindre (référence)', kind: 'text', default: '' }],
    run: async (ctx, i) => {
      const ev = i.alerte ? await evenementDe(ctx, String(i.alerte)) : undefined;
      const e = ouvrirEnquete(ctx.dir, { titre: String(i.titre ?? ''), description: String(i.description ?? ''), gravite: String(i.gravite ?? ''), evenement: ev }, ctx.now().getTime());
      return { text: `Enquête n° ${e.id} ouverte : « ${propre(e.titre, 140)} »${ev ? ' (avec l\'alerte)' : ''}.`, data: { id: e.id } };
    } }, 'ouvrir une enquête'),
  reservee({ id: 'enquete_ajouter', label: 'Ajouter une alerte à une enquête', what: 'Joint une alerte (et ses adresses) à une enquête qui existe', quick: false,
    params: [{ key: 'id', label: 'Numéro de l\'enquête', kind: 'number', required: true }, { key: 'alerte', label: 'Alerte (référence)', kind: 'text', required: true }],
    run: async (ctx, i) => { const ev = await evenementDe(ctx, String(i.alerte)); const e = changerEnquete(ctx.dir, numero(i.id), ctx.now().getTime(), (x) => ajouterEvenement(x, ev)); return { text: `Enquête n° ${e.id} : ${propre(e.historique[e.historique.length - 1].quoi, 200)}.` }; } }, 'changer une enquête'),
  reservee({ id: 'enquete_commenter', label: 'Commenter une enquête', what: 'Ajoute un commentaire daté à une enquête', quick: false,
    params: [{ key: 'id', label: 'Numéro de l\'enquête', kind: 'number', required: true }, { key: 'texte', label: 'Commentaire', kind: 'textarea', required: true }],
    run: (ctx, i) => { const q = ctx.now().getTime(), e = changerEnquete(ctx.dir, numero(i.id), q, (x) => commenter(x, String(i.texte ?? ''), q)); return { text: `Commentaire ajouté à l'enquête n° ${e.id}.` }; } }, 'changer une enquête'),
  reservee({ id: 'enquete_statut', label: 'Statut d\'une enquête', what: 'Change le statut (ouverte, en cours, fermée) ou la gravité d\'une enquête', quick: false,
    params: [{ key: 'id', label: 'Numéro de l\'enquête', kind: 'number', required: true }, { key: 'statut', label: 'Statut', kind: 'select', options: ['', ...STATUTS], default: '' }, { key: 'gravite', label: 'Gravité', kind: 'select', options: ['', ...GRAVITES], default: '' }],
    run: (ctx, i) => {
      const s = String(i.statut ?? ''), g = String(i.gravite ?? ''); if (!s && !g) return { ok: false, text: 'Donne un statut ou une gravité.' };
      const e = changerEnquete(ctx.dir, numero(i.id), ctx.now().getTime(), (x) => [s ? changerStatut(x, s) : '', g ? changerGravite(x, g) : ''].filter(Boolean).join(' ; '));
      return { text: `Enquête n° ${e.id} : ${e.statut}, gravité ${e.gravite}.` };
    } }, 'changer une enquête'),
  reservee({ id: 'detections', label: 'Détections (listes et règles)', what: 'D\'où viennent les détections : les listes d\'adresses de Méduse (combien, quand), ses règles de comportement, les règles d\'Ariane', read: true, quiet: true, quick: false, external: true,
    run: async (ctx) => {
      const s = sigma(ctx), at = ctx.settings.listsAt ? Date.parse(String(ctx.settings.listsAt)) : 0;
      const r = await ctx.call('ran', 'regles', {}, 'l\'état des règles d\'Ariane, pour Méduse', { interne: true }).catch((e) => ({ ok: false, text: String((e as Error).message) }) as ActionResult);
      const maintenant = ctx.now().getTime(), erreurAt = dateDe(ctx.settings.listsErreurAt);
      const data = { reseaux: list(ctx).length, listesAt: at || null, maintenant, sources: LISTS.map((u) => new URL(u).host), auto: 'une fois par jour, par la veille de Méduse ; après un échec, au plus une fois par heure',
        erreurListes: ctx.settings.listsErreur ? propre(ctx.settings.listsErreur, 300) : '', erreurListesAt: erreurAt || null, prochain: prochainEssaiListes(ctx.settings, maintenant),
        regles: s.regles.length, ecartees: s.ecartees, ariane: { ok: r.ok !== false, texte: propre(r.text, 600) } };
      return { text: `${data.reseaux} réseaux malveillants connus (listes du ${at ? new Date(at).toLocaleString() : 'jamais'}${data.erreurListes ? ` ; dernière erreur : ${data.erreurListes}` : ''}), ${data.regles} règle(s) de comportement. Ariane : ${data.ariane.texte}`, data };
    } }, 'lire l\'état des détections'),
];

export const geri: Module = {
  id: 'geri', name: 'Méduse', family: 'Sécurité',
  what: 'L\'anti-malware d\'Odin pour ce qui n\'est pas un fichier : connexions sortantes vers des serveurs malveillants (adresses, domaines, liens), requêtes DNS dangereuses, et comportement des programmes (règles Sigma : persistance, tâches planifiées, services, processus anormaux, rançongiciel en action). Journal de qui parle à qui.',
  does: ['compare chaque connexion aux listes publiques d\'adresses malveillantes (FireHOL, Feodo Tracker) et aux indicateurs ThreatFox et URLhaus d\'Asclépios (domaines, liens)', 'repère les ports typiques des pirates (minage, portes dérobées, IRC)', 'surveille le comportement des programmes avec des règles Sigma (persistance, tâche planifiée, service, processus anormal, connexion)', 'repère un rançongiciel en action (corrélation)', 'journal des connexions (mode Clio) : programme, destination, première et dernière fois', 'bannit les adresses malveillantes via Cerbère', 'alerte quand un programme contacte une nouvelle destination à l\'étranger la nuit', 'analyse d\'une adresse, d\'un poste ou d\'un lien : appareil de la maison identifié à fond, adresse d\'Internet située (nom, pays, listes), lien vérifié (page, antivirus)', 'console de sécurité : ses alertes et celles d\'Ariane, à acquitter ; d\'une alerte au paquet, à la machine et à son historique', 'enquêtes : ouvrir, y joindre des alertes, commenter, fermer', 'propose de bannir (par Cerbère, avec ton accord) l\'adresse d\'un port de pirate'],
  from: ['Malwarebytes', 'Suricata', 'Zeek'], upstream: ['OISF/suricata', 'zeek/zeek'],
  modes: ['Clio · journal des connexions'],
  words: ['intrusion', 'connexion', 'connexions', 'trafic', 'reseau suspect', 'réseau suspect', 'qui parle', 'adresse malveillante', 'botnet', 'freki', 'ids', 'malware', 'logiciel malveillant', 'anti-malware', 'antimalware', 'comportement', 'sigma', 'rançongiciel', 'rancongiciel', 'persistance'],
  actions: [
    { id: 'etat', label: 'État de l\'anti-malware', what: 'En une phrase : les listes d\'adresses malveillantes sont-elles à jour, combien de réseaux et de règles connus ?', read: true, words: ['etat anti-malware', 'état anti-malware', 'etat meduse', 'état méduse'],
      run: (ctx) => { const n = list(ctx).length, nr = sigma(ctx).regles.length, at = ctx.settings.listsAt ? Date.parse(String(ctx.settings.listsAt)) : 0, retard = !at || ctx.now().getTime() - at > 2 * 86_400_000; return { ok: !retard, text: `${retard ? '⚠' : '✓'} ${n} réseaux malveillants connus${nr ? `, ${nr} règle(s) Sigma` : ''} · listes à jour : ${at ? new Date(at).toLocaleString('fr-FR') : 'jamais'}${retard ? ' (en retard : lance « Mettre à jour les listes »)' : ''}.`, data: { reseaux: n, regles: nr } }; } },
    { id: 'connexions', label: 'Connexions en cours', what: 'Qui parle à qui en ce moment', read: true, words: ['connexions', 'qui parle'], run: async (ctx) => { const c = parseSs((await ctx.run('ss', ['-tunpH', 'state', 'established'], { timeoutMs: 10_000 })).out).filter((x) => !isPrivateV4(x.rip)).map((x) => ({ ...x, prog: propre(x.prog, 120) })); return { text: c.map((x) => `- ${x.prog} →${x.rip}:${x.rport}${inList(x.rip, list(ctx)) ? ' ⚠ MALVEILLANTE' : ''}`).join('\n') || 'Aucune connexion vers Internet.', data: c }; } },
    { id: 'journal', label: 'Journal des connexions', what: 'Destinations vues récemment, par programme', read: true, words: ['journal', 'historique'], run: (ctx) => { const j = Object.values(journal(ctx)).sort((a, b) => b.last.localeCompare(a.last)).slice(0, 60).map((r) => ({ ...r, prog: propre(r.prog, 120) })); return { text: j.map((r) => `- ${r.prog} → ${r.dest} · ${r.n} fois · dernière ${r.last.slice(0, 16).replace('T', ' ')}`).join('\n') || 'Journal vide.', data: j }; } },
    // « Mettre à jour les listes » et « Analyser » font sortir Odin sur Internet (le site voit l'adresse de la maison) : au
    // propriétaire seul, refusés côté serveur aux autres, jamais depuis une tablette (sa réponse du 01/12). La veille, elle,
    // télécharge les listes sans passer par cette action (une fois par jour ; après un échec, au plus une fois par heure).
    reservee({ id: 'listes', label: 'Mettre à jour les listes', what: 'Télécharge les listes d\'adresses malveillantes', run: async (ctx) => {
      const r = await refresh(ctx);
      return r.ok ? { text: `🛰 ${r.n} réseaux malveillants connus.${r.erreur ? ` (Une liste a manqué : ${r.erreur}.)` : ''}` }
        : { ok: false, text: `Les listes n'ont pas pu être téléchargées (${r.erreur}). Méduse garde les ${r.n} réseaux déjà connus et réessaiera d'elle-même dans une heure.` };
    } }, 'mettre à jour les listes d\'adresses (Odin sort sur Internet)'),
    reservee({ id: 'analyser', label: 'Analyser une adresse, un poste ou un lien', what: 'Une adresse IP (de la maison ou d\'Internet), un nom de machine ou un lien : ce que c\'est, où c\'est, et si c\'est connu comme dangereux. Sans rien forcer.', read: true, external: true, params: [{ key: 'cible', label: 'Adresse IP, nom ou lien', kind: 'text', required: true, help: 'ex. 10.0.0.20 · 8.8.8.8 · nas.maison · https://exemple.fr' }],
      words: ['analyse l\'adresse', 'analyse cette adresse', 'analyse cette ip', 'analyse l\'ip', 'analyse ce lien', 'analyse ce poste', 'analyse le poste', 'c\'est quoi cette ip', 'identifie cette adresse'], run: (ctx, i) => analyser(ctx, String(i.cible ?? '')) }, 'analyser une adresse ou un lien (Odin ouvre la page : le site voit l\'adresse de la maison)'),
    { id: 'verifier', label: 'Vérifier une adresse', what: 'Est-elle dans les listes ?', read: true, params: [{ key: 'ip', label: 'Adresse IP', kind: 'text', required: true }], run: (ctx, i) => { const ip = String(i.ip).trim(); return { text: inList(ip, list(ctx)) ? `⚠ ${ip} est dans les listes d'adresses malveillantes.` : `✓ ${ip} n'est dans aucune liste.` }; } },
    { id: 'comportement', label: 'Juger un comportement', what: 'Un événement d\'un poste (processus, persistance, registre, tâche planifiée, service, connexion) est comparé aux règles Sigma chargées.', read: true, external: true, params: [{ key: 'evenement', label: 'Événement (JSON : Image, CommandLine…)', kind: 'text', required: true, help: 'ex. {"Image":"powershell.exe","CommandLine":"-enc ..."}' }],
      words: ['comportement', 'sigma', 'juge ce comportement'], run: (ctx, i) => { let ev: Record<string, unknown>; try { ev = JSON.parse(String(i.evenement ?? '{}')); } catch { throw new Error('événement illisible : donne un objet JSON'); } const s = sigma(ctx); const v = verdictComportement(ev, s.regles); return { text: `${v.malveillant ? '⚠' : '✓'} ${v.raison}.${s.regles.length ? ` (${s.regles.length} règle(s) Sigma chargée(s)${s.ecartees ? `, ${s.ecartees} écartée(s)` : ''}.)` : ' (Aucune règle Sigma chargée pour l\'instant.)'}`, data: v as unknown as Record<string, unknown> }; } },
    ...CONSOLE,
  ],
  async view(ctx) {
    const c = parseSs((await ctx.run('ss', ['-tunpH', 'state', 'established'], { timeoutMs: 10_000 })).out).filter((x) => !isPrivateV4(x.rip));
    const j = Object.values(journal(ctx)).sort((a, b) => b.last.localeCompare(a.last)).slice(0, 40), bad = c.filter((x) => inList(x.rip, list(ctx)));
    return {
      subtitle: `Listes à jour : ${ctx.settings.listsAt ? new Date(String(ctx.settings.listsAt)).toLocaleString('fr-FR') : 'jamais'} · ${list(ctx).length} réseaux malveillants connus`,
      tabs: ['Méduse · intrusions', 'Clio · journal'],
      kpis: [{ label: 'Connexions vers Internet', value: String(c.length) }, { label: 'Vers une adresse malveillante', value: String(bad.length), tone: bad.length ? 'mauvais' : 'bon' }, { label: 'Destinations connues', value: String(Object.keys(journal(ctx)).length) }],
      sections: [
        { kind: 'table', title: 'Connexions en cours', columns: ['Programme', 'Destination', 'Port', 'Statut'], empty: 'Aucune connexion vers Internet.', rows: c.map((x) => ({ cells: [propre(x.prog, 120), x.rip, String(x.rport), inList(x.rip, list(ctx)) ? 'MALVEILLANTE' : BAD_PORTS[x.rport] ?? 'normal'], tone: inList(x.rip, list(ctx)) ? 'mauvais' : BAD_PORTS[x.rport] ? 'attention' : undefined, actions: [{ action: 'verifier', label: 'Vérifier', input: { ip: x.rip } }] })) },
        { kind: 'table', title: 'Clio · journal des connexions', columns: ['Programme', 'Destination', 'Fois', 'Première', 'Dernière'], rows: j.map((r) => ({ cells: [propre(r.prog, 120), r.dest, String(r.n), r.first.slice(0, 16).replace('T', ' '), r.last.slice(0, 16).replace('T', ' ')] })) },
      ],
      side: [{ kind: 'form', title: 'Analyser une adresse, un poste ou un lien', action: 'analyser', submit: 'Analyser', params: [{ key: 'cible', label: 'Adresse IP, nom ou lien', kind: 'text', required: true, help: 'ex. 10.0.0.20 · 8.8.8.8 · nas.maison · https://exemple.fr' }] }],
    };
  },
  watch: { every: 45, async run(ctx) {
    // Les listes : une fois par jour ; après un échec, au plus une fois par heure (avant : toutes les 45 secondes).
    if (listesDues(ctx.settings, ctx.now().getTime())) await refresh(ctx);
    const r = await ctx.run('ss', ['-tunpH', 'state', 'established'], { timeoutMs: 10_000 }); if (r.code) return;
    const j = journal(ctx), now = ctx.now().toISOString();
    let cb: ReturnType<typeof contexteBannir> | undefined; const refus = (ip: string) => refusBannir(ip, cb ??= contexteBannir(ctx.home));
    for (const c of parseSs(r.out)) {
      if (isPrivateV4(c.rip) || c.rip === '127.0.0.1') continue;
      const k = `${c.prog}|${c.rip}:${c.rport}`;
      const row = j[k] ?? { prog: c.prog, dest: `${c.rip}:${c.rport}`, first: now, last: now, n: 0 };
      if (!j[k]) ctx.emit('nouvelle_destination', { programme: c.prog, ip: c.rip, port: c.rport });
      row.last = now; row.n++; j[k] = row;
      if (inList(c.rip, list(ctx))) {
        // Le lien d'avant ce lot (geri → garmr, annoncé et vérifié par les essais des liens) : une adresse DES LISTES est bannie 24 h.
        // Jamais une adresse qu'Odin ne doit pas couper (relecture du 01/12) : la machine d'Odin, la box, le serveur de noms,
        // l'adresse d'où le propriétaire est connecté, une adresse spéciale (les listes publiques contiennent aussi des réseaux
        // réservés, comme 100.64.0.0/10 des opérateurs) — Cerbère, lui, ne refuse que le réseau privé et sa liste blanche.
        // Sa réponse du 01/12 : bannie 24 h tout de suite, et l'alerte dit qu'elle A ÉTÉ bannie, pour combien de temps, avec
        // « Débannir » pour défaire en un geste ; pas bannie (protégée, IPv6, débannie par lui, Cerbère indisponible) :
        // l'alerte le dit, sans « Débannir ». Une adresse déjà bannie n'est pas rebannie à chaque passage (avant : la
        // récidive de Cerbère multipliait la durée toutes les 45 s). Une adresse qu'il a débannie depuis Méduse n'est plus
        // rebannie d'elle-même : l'alerte propose « Bannir », avec son accord.
        const ip = c.rip, quand = ctx.now().getTime();
        let pas = refus(ip), jusqua = 0, deja = false;
        if (!pas && debannies(ctx).includes(ip)) pas = 'tu l\'as débannie depuis Méduse, elle ne la rebannit plus d\'elle-même';
        if (!pas) {
          const avant = (await bannisCerbere(ctx, `${ip} est-elle déjà bannie ? (veille de Méduse)`, false))?.get(ip);
          if (avant) { jusqua = avant; deja = true; }
          else {
            const r = await ctx.call('garmr', 'bannir', { ip, raison: 'adresse malveillante (Méduse)', source: 'Méduse', minutes: 1440 }).catch((e) => ({ ok: false, text: String((e as Error).message) }) as ActionResult);
            if (r.ok === false) pas = `Cerbère n'a pas pu la bannir (${propre(r.text, 160) || 'pas de réponse'})`;
            else jusqua = (await bannisCerbere(ctx, `jusqu'à quand ${ip} est bannie (veille de Méduse)`, false))?.get(ip) ?? 0;
          }
        }
        let d: Detection | undefined;
        try { d = noterDetection(ctx.dir, { sorte: 'liste', niveau: 'critique', prog: c.prog, ip, port: c.rport, detail: 'dans les listes d\'adresses malveillantes', banni: !pas, ...(jusqua ? { jusqua } : {}), ...(pas ? { pasBannie: pas } : {}) }, quand); } catch { /* la console ne gêne jamais la veille */ }
        const fix = !d ? undefined : !pas ? { module: 'geri', action: 'debannir', label: `Débannir ${ip}`, input: { detection: d.id } } : !refus(ip) ? { module: 'geri', action: 'bannir', label: `Bannir ${ip}`, input: { detection: d.id } } : undefined;
        const etat = pas ? `Pas bannie : ${pas}.` : `${deja ? 'Déjà bannie' : 'Bannie'} par Cerbère${jusqua ? ` ${deja ? 'encore ' : 'pendant '}${dureeLisible(jusqua - quand)}` : ' (durée non lue chez Cerbère)'}.${d ? ` « Débannir ${ip} » la libère.` : ''}`;
        ctx.alert({ level: 'critique', title: `${propre(c.prog, 80)} parle à une adresse malveillante`, detail: `${ip}:${c.rport} est dans les listes publiques (botnet, serveur de commande…). ${etat}`, key: pas ? `bad:${ip}:pas` : `bad:${ip}`, data: { ip }, ...(fix ? { fix } : {}) });
        ctx.emit('malveillant', { ip, programme: c.prog });
      } else if (BAD_PORTS[c.rport]) {
        // Un port de pirate : Méduse prévient et PROPOSE de bannir (son accord à chaque fois), jamais tout seule.
        let fix: { module: string; action: string; label: string; input: Record<string, unknown> } | undefined;
        try { const d = noterDetection(ctx.dir, { sorte: 'port', niveau: 'haute', prog: c.prog, ip: c.rip, port: c.rport, detail: BAD_PORTS[c.rport] }, ctx.now().getTime()); if (!refus(c.rip)) fix = { module: 'geri', action: 'bannir', label: `Bannir ${c.rip}`, input: { detection: d.id } }; } catch { /* idem */ }
        ctx.alert({ level: 'haute', title: `${propre(c.prog, 80)} utilise le port ${c.rport}`, detail: `${BAD_PORTS[c.rport]} — vers ${c.rip}.`, key: `port:${c.prog}:${c.rport}`, ...(fix ? { fix } : {}) });
      }
    }
    const keys = Object.keys(j); if (keys.length > 5000) for (const k of keys.sort((a, b) => j[a].last.localeCompare(j[b].last)).slice(0, keys.length - 5000)) delete j[k];
    writeFileSync(join(ctx.dir, 'journal.json'), JSON.stringify(j));
  } },
};

// Les gestes que la console de Méduse (src/web/pages/geri.js) porte déjà : quand elle est montrée, la page générique dessous ne les redonne pas (ni bouton
// rapide, ni formulaire brut dans « Autres actions »). Droits, validations, mots et tablette ne changent pas.
const DANS_SA_PAGE = new Set(['connexions', 'journal', 'listes', 'analyser', 'alertes', 'pivot', 'acquitter', 'bannir', 'debannir', 'enquetes', 'enquete_ouvrir', 'enquete_ajouter', 'enquete_commenter', 'enquete_statut', 'detections']);
for (const a of geri.actions) if (DANS_SA_PAGE.has(a.id)) a.dansSaPage = true;
