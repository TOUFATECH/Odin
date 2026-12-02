// Cerbère — le chien de garde : lit les journaux (SSH, web, Odin), repère qui force tes portes et le bannit
// au pare-feu pour un temps (plus long à chaque récidive). Seule action de bannissement d'Odin : Sirènes,
// Méduse et Forseti l'appellent aussi. Jamais ton réseau local ni les adresses que tu protèges.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { isIP } from 'node:net';
import { isPrivateV4 } from '../../hlidskjalf/discover.ts';
import type { ModCtx, Module } from '../types.ts';
import { actionsListes, bloquees, FRANCHISE, reecrireListes, refusTablette } from '../garmr/actions-listes.ts';
import { chiffres, compter, duree, prison as prisonDe, PRISONS, reglagesPrisons, seuils } from '../garmr/prisons.ts';
import { noterBan } from '../garmr/ma-liste.ts';
import { contient, ipNum, lireReseau, numIp } from '../garmr/reseaux.ts';
import { normaliser } from '../ran-bannir.ts';

export interface Ban { ip: string; until: number; reason: string; count: number; source: string; /** la prison de Cerbère qui l'a banni (rien : une autre appli, ou toi) */ prison?: string }
const s = (v: unknown) => String(v ?? '');

/** Échecs d'authentification dans des lignes de journal (SSH, web, mail, Odin). */
export function failures(lines: string): Array<{ ip: string; what: string; prison: string }> {
  const out: Array<{ ip: string; what: string; prison: string }> = [];
  const pats: Array<[RegExp, string]> = [
    [/Failed password for (?:invalid user )?\S+ from ([\d.:a-f]+)/i, 'SSH : mauvais mot de passe'],
    [/Invalid user \S* ?from ([\d.:a-f]+)/i, 'SSH : utilisateur inconnu'],
    [/authentication failure;.*rhost=([\d.:a-f]+)/i, 'authentification refusée'],
    [/Connection closed by authenticating user \S+ ([\d.:a-f]+)/i, 'SSH : abandon après essai'],
    [/maximum authentication attempts exceeded .* from ([\d.:a-f]+)/i, 'SSH : trop d\'essais'],
    [/^([\d.:a-f]+) \S+ \S+ \[[^\]]+\] "(?:GET|POST)[^"]*(?:wp-login|xmlrpc|\.env|phpmyadmin|\/\.git)[^"]*" (?:4\d\d|200)/i, 'web : recherche de failles'],
    [/^([\d.:a-f]+) \S+ \S+ \[[^\]]+\] "[^"]*" 401 /, 'web : mot de passe refusé'],
    [/odin-auth: échec de connexion depuis ([\d.:a-f]+)/i, 'Odin : mauvais code'],
    [/SASL \w+ authentication failed.*\[([\d.:a-f]+)\]/i, 'mail : mot de passe refusé'],
  ];
  for (const l of lines.split('\n')) for (const [re, what] of pats) { const m = re.exec(l); if (m && isIP(m[1])) { out.push({ ip: m[1], what, prison: prisonDuMotif(what, l) }); break; } }
  return out;
}
/** La prison d'un échec reconnu (SSH, serveur web, sites WordPress, courrier, système, Odin). */
function prisonDuMotif(what: string, ligne: string): string {
  if (what.startsWith('SSH')) return 'ssh';
  if (what.startsWith('web')) return /wp-login|xmlrpc/i.test(ligne) ? 'wordpress' : 'web';
  if (what.startsWith('mail')) return 'mail';
  if (what.startsWith('Odin')) return 'odin';
  return 'systeme';
}
/** Dans la liste blanche : l'adresse elle-même, ou un réseau IPv4 entier qui la contient (« 203.0.113.0/24 »). */
function dansListeBlanche(ip: string, allow: string[]): boolean {
  if (allow.includes(ip)) return true;
  const n = ipNum(ip); if (n === undefined) return false;
  for (const a of allow) { if (!a.includes('/')) continue; const p = lireReseau(a); if (p && contient(p, n)) return true; }
  return false;
}
export const protectedIp = (ip: string, allow: string[] = []) => ip === '127.0.0.1' || ip === '::1' || isPrivateV4(ip) || /^fe80:|^fd/i.test(ip) || dansListeBlanche(ip, allow);
/** Une entrée de la liste blanche : une adresse IP, ou un réseau IPv4 de /8 à /32, réécrit depuis le début du réseau. */
export function entreeBlanche(t: string): string | undefined {
  // Une adresse IPv4 écrite en IPv6 (« ::ffff:203.0.113.7 ») est gardée en IPv4 : c'est sous cette forme qu'elle arrive.
  const x = String(t ?? '').trim(); if (isIP(x)) { const v4 = normaliser(x); return isIP(v4) === 4 ? v4 : x; }
  const m = /^[\d.]+\/(\d{1,2})$/.exec(x), p = m ? lireReseau(x) : undefined;
  if (!m || !p || Number(m[1]) < 8) return undefined;
  return `${numIp(p.a)}/${m[1]}`;
}

async function fw(ctx: ModCtx, op: 'ban' | 'unban' | 'init', ip = '', seconds = 0): Promise<string> {
  // Le pare-feu lit ses arguments comme un petit programme : seule une vraie adresse IP peut y entrer.
  if (op !== 'init' && !isIP(ip)) throw new Error(`adresse invalide : ${ip.slice(0, 60)}`);
  seconds = Math.min(Math.max(Math.round(Number(seconds) || 0), 0), 366 * 86_400);
  if (await ctx.has('nft')) {
    if (op === 'init') { await ctx.run('nft', ['add', 'table', 'inet', 'odin'], { sudo: true }); await ctx.run('nft', ['add', 'set', 'inet', 'odin', 'garmr4', '{ type ipv4_addr; flags timeout; }'], { sudo: true }); await ctx.run('nft', ['add', 'chain', 'inet', 'odin', 'entree', '{ type filter hook input priority -10; }'], { sudo: true }); const r = await ctx.run('nft', ['list', 'chain', 'inet', 'odin', 'entree'], { sudo: true }); if (!r.out.includes('@garmr4')) await ctx.run('nft', ['add', 'rule', 'inet', 'odin', 'entree', 'ip', 'saddr', '@garmr4', 'drop'], { sudo: true }); return 'nftables'; }
    if (ip.includes(':')) return 'IPv6 non géré';
    const r = await ctx.run('nft', [op === 'ban' ? 'add' : 'delete', 'element', 'inet', 'odin', 'garmr4', `{ ${ip}${op === 'ban' ? ` timeout ${seconds}s` : ''} }`], { sudo: true });
    if (r.code && op === 'ban') throw new Error(r.err.trim() || 'pare-feu inaccessible (droits administrateur nécessaires)');
    return 'nftables';
  }
  if (await ctx.has('iptables')) {
    if (op === 'init') return 'iptables';
    const r = await ctx.run('iptables', [op === 'ban' ? '-I' : '-D', 'INPUT', '-s', ip, '-j', 'DROP', '-m', 'comment', '--comment', 'odin-garmr'], { sudo: true });
    if (r.code && op === 'ban') throw new Error(r.err.trim() || 'pare-feu inaccessible');
    return 'iptables';
  }
  throw new Error('aucun pare-feu pilotable (nftables ou iptables)');
}

// ---------------- Ports ouverts sur la machine d'Odin (pare-feu de la machine) ----------------
export interface OpenPort { port: number; proto: 'tcp' | 'udp'; why: string; by: string; via: string; at: number; box?: boolean }
const openPorts = (ctx: ModCtx): OpenPort[] => (ctx.settings.openPorts as OpenPort[] | undefined) ?? [];
/** Le pare-feu actif de la machine (ufw, firewalld), ou aucun (alors le port est déjà joignable). */
async function hostFirewall(ctx: ModCtx): Promise<'ufw' | 'firewalld' | undefined> {
  if (await ctx.has('ufw')) { const r = await ctx.run('ufw', ['status'], { sudo: true }); if (/Status:\s*active|État\s*:\s*actif/i.test(r.out)) return 'ufw'; }
  if (await ctx.has('firewall-cmd')) { const r = await ctx.run('firewall-cmd', ['--state'], { sudo: true }); if (!r.code && /^running/m.test(r.out)) return 'firewalld'; }
  return undefined;
}
/** Ouvre (ou ferme) un port sur la machine. Rend le moyen utilisé. */
export async function hostPort(ctx: ModCtx, op: 'ouvrir' | 'fermer', port: number, proto: 'tcp' | 'udp', why = ''): Promise<string> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('port invalide');
  const fw = await hostFirewall(ctx);
  if (fw === 'ufw') { const r = await ctx.run('ufw', op === 'ouvrir' ? ['allow', `${port}/${proto}`, 'comment', `Odin ${why}`.slice(0, 60).replace(/[^\w .:-]/g, '')] : ['delete', 'allow', `${port}/${proto}`], { sudo: true }); if (r.code) throw new Error(r.err.trim() || 'ufw a refusé (droits administrateur nécessaires)'); return 'ufw'; }
  if (fw === 'firewalld') { for (const perm of [[], ['--permanent']]) { const r = await ctx.run('firewall-cmd', [...perm, op === 'ouvrir' ? `--add-port=${port}/${proto}` : `--remove-port=${port}/${proto}`], { sudo: true }); if (r.code) throw new Error(r.err.trim() || 'firewalld a refusé'); } return 'firewalld'; }
  return 'aucun pare-feu actif';
}

export function bans(ctx: ModCtx): Ban[] { return ((ctx.settings.bans as Ban[] | undefined) ?? []).filter((b) => b.until > ctx.now().getTime()); }
export async function ban(ctx: ModCtx, ip: string, reason: string, source = 'Cerbère', baseMinutes?: number, prison?: string): Promise<{ text: string; ok: boolean }> {
  if (!isIP(ip)) return { ok: false, text: `adresse invalide : ${ip}` };
  const allow = (ctx.settings.allow as string[] | undefined) ?? [];
  if (protectedIp(ip, allow)) return { ok: false, text: `${ip} est protégée (réseau local ou liste blanche) : pas de bannissement.` };
  const hist = (ctx.settings.history as Record<string, number> | undefined) ?? {};
  const n = (hist[ip] ?? 0) + 1;
  const minutes = duree(baseMinutes ?? Number(ctx.settings.minutes ?? 60), n, Number(ctx.settings.facteur ?? 4), Number(ctx.settings.maxJours ?? 30)); // récidive : ×4 (réglable), 30 jours au plus
  const how = await fw(ctx, 'ban', ip, minutes * 60);
  const until = ctx.now().getTime() + minutes * 60_000;
  ctx.saveSettings({ bans: [...bans(ctx).filter((b) => b.ip !== ip), { ip, until, reason, count: n, source, ...(prison ? { prison } : {}) }], history: { ...hist, [ip]: n } });
  noterBan(ctx, ip, reason, source, n); // pour « Ma liste » : quand et pourquoi d'un récidiviste (proposé, jamais ajouté seul)
  ctx.emit('banni', { ip, raison: reason, minutes, récidive: n, source });
  return { ok: true, text: `⛔ ${ip} banni ${minutes >= 1440 ? `${Math.round(minutes / 1440)} j` : minutes >= 60 ? `${Math.round(minutes / 60)} h` : `${minutes} min`} (${reason}${n > 1 ? `, récidive n°${n}` : ''}) via ${how}.` };
}

/** Chaque prison : allumée ou non, ses seuils, ses chiffres (échecs vus, bannis en ce moment et au total). */
export function tableauPrisons(ctx: ModCtx) {
  const c = chiffres(ctx), b = bans(ctx), vus = (ctx.settings.fails as Record<string, number[]> | undefined) ?? {};
  return PRISONS.map((p) => ({ id: p.id, nom: p.nom, quoi: p.quoi, ...seuils(ctx, p.id), echecs: c[p.id]?.echecs ?? 0, bannis: c[p.id]?.bannis ?? 0,
    bannisMaintenant: b.filter((x) => x.prison === p.id).length, echecsEnCours: Object.keys(vus).filter((k) => k.startsWith(`${p.id}|`)).length }));
}

/** Ce qu'un réglage rend moins sévère (rien : il ne désarme rien). Sans contexte : tout changement de seuil est dit. */
export function affaiblit(i: Record<string, unknown>, ctx?: ModCtx): string | undefined {
  const pr = s(i.prison).trim() ? prisonDe(s(i.prison).trim()) : undefined;
  if (s(i.prison).trim() && !pr) return undefined; // prison inconnue : refusée par l'action, rien ne change
  const out: string[] = [], eteindre = pr && i.active === false ? `éteindre la prison « ${pr.nom} » : les attaques qu'elle repère ne seront plus bannies` : '';
  const g = ctx?.settings ?? {}, act = pr && ctx ? seuils(ctx, pr.id) : { maxretry: Number(g.maxretry ?? 5), findtime: Number(g.findtime ?? 10), minutes: Number(g.minutes ?? 60) };
  const avant: Record<string, number> = { maxretry: act.maxretry, findtime: act.findtime, minutes: act.minutes, facteur: Number(g.facteur ?? 4), maxJours: Number(g.maxJours ?? 30) };
  const mots: Record<string, string> = { maxretry: 'échecs avant de bannir', findtime: 'minutes pour les compter', minutes: 'minutes du premier bannissement', facteur: 'multiplié à chaque récidive par', maxJours: 'jours au plus' };
  for (const [k, plus] of [['maxretry', true], ['findtime', false], ['minutes', false], ...(pr ? [] : [['facteur', false], ['maxJours', false]])] as Array<[string, boolean]>) {
    if (i[k] === undefined || i[k] === '' || i[k] === null) continue;
    const v = Number(i[k]); if (!Number.isFinite(v)) continue;
    if (!ctx || (plus ? v > avant[k] : v < avant[k])) out.push(`${mots[k]} : ${ctx ? `${avant[k]} → ` : ''}${Math.round(v)}`);
  }
  const moins = out.length ? `rendre ${pr ? `la prison « ${pr.nom} »` : 'Cerbère'} moins sévère (${out.join(' ; ')}) : des attaques pourront passer sans être bannies` : '';
  return [eteindre, moins].filter(Boolean).join(' ; et ') || undefined;
}

/**
 * Bannir, débannir, ouvrir et fermer un port, protéger : avec la session du propriétaire seulement, jamais depuis une
 * tablette « maison » ou « complet » (sa réponse du 01/12, qui remplace pour Cerbère sa décision du 26/11). Refusé avant
 * toute lecture, écriture ou commande. Une autre appli qui appelle Cerbère (Ariane, Sirènes, Méduse, Thermopyles…) n'est
 * pas une tablette : elle passe comme avant, sauf quand c'est une tablette qui l'a lancée.
 */
const sansTablette = (quoi: string) => refusTablette(quoi);

const LOGS = ['/var/log/auth.log', '/var/log/secure', '/var/log/nginx/access.log', '/var/log/apache2/access.log', '/var/log/mail.log'];

export const garmr: Module = {
  id: 'garmr', name: 'Cerbère', family: 'Sécurité',
  what: 'Bannit au pare-feu ceux qui essaient d\'entrer de force (SSH, sites, mail, Odin).',
  does: ['lit les journaux SSH, web, mail et ceux d\'Odin', 'bannit après 5 échecs en 10 minutes (réglable)', 'durée multipliée par 4 à chaque récidive', 'liste blanche (une adresse ou un réseau entier) ; jamais le réseau local', 'prisons prêtes (SSH, serveur web, WordPress, courrier, système, Odin) avec leurs seuils et leurs chiffres', 'bloque au pare-feu d\'Odin ta liste d\'adresses dangereuses (« Ma liste » : ce que ton Odin a vu, et tes ajouts) ou tout un pays, avec ton accord à chaque fois (protège Odin lui-même, pas les autres appareils)', 'seule action de bannissement d\'Odin, utilisée par Sirènes, Méduse et Forseti'],
  from: ['Fail2ban'], upstream: ['fail2ban/fail2ban'],
  words: ['bannir', 'banni', 'bannis', 'ban', 'bloquer une ip', 'force brute', 'brute force', 'tentatives', 'pare-feu', 'firewall', 'attaque ssh'],
  actions: [
    { id: 'bannis', label: 'Bannis en ce moment', what: 'Adresses bannies et pour combien de temps', read: true, words: ['bannis', 'liste', 'adresses bannies', 'qui est banni'], run: (ctx) => { const b = bans(ctx); return { text: b.map((x) => `- ${x.ip} · ${x.reason} · jusqu'à ${new Date(x.until).toLocaleString('fr-FR')}`).join('\n') || 'Personne n\'est banni.', data: b }; } },
    { id: 'bannir', undo: (i) => ({ action: 'debannir', input: { ip: i.ip }, label: 'adresse débannie' }), label: 'Bannir une adresse', what: 'Bloque une adresse au pare-feu', params: [{ key: 'ip', label: 'Adresse IP', kind: 'text', required: true }, { key: 'raison', label: 'Raison', kind: 'text', default: 'à la demande' }, { key: 'minutes', label: 'Durée (minutes)', kind: 'number', default: 60 }], words: ['bannis', 'bloque'], run: (ctx, i) => sansTablette('bannir une adresse') ?? ban(ctx, s(i.ip).trim(), s(i.raison) || 'à la demande', s(i.source) || 'toi', Number(i.minutes) || undefined) },
    { id: 'debannir', undo: (i) => ({ action: 'bannir', input: { ip: i.ip, raison: 'bannissement remis', minutes: 60 }, label: 'adresse bannie de nouveau (1 h)' }), label: 'Débannir', what: 'Retire une adresse du pare-feu', params: [{ key: 'ip', label: 'Adresse IP', kind: 'text', required: true }], words: ['debannis', 'débannis', 'autorise'], grave: (i) => `débannir ${s(i.ip).trim().slice(0, 60)} : cette adresse peut de nouveau joindre la machine`, run: async (ctx, i) => { const t = sansTablette('débannir une adresse'); if (t) return t; const ip = s(i.ip).trim(); if (!isIP(ip)) return { ok: false, text: `adresse invalide : ${ip.slice(0, 60)}` }; await fw(ctx, 'unban', ip).catch(() => ''); ctx.saveSettings({ bans: bans(ctx).filter((b) => b.ip !== ip) }); return { text: `✅ ${ip} n'est plus banni.` }; } },
    { id: 'ouvrir_port', label: 'Ouvrir un port', what: 'Sur la machine d\'Odin (pare-feu), et sur la box si demandé (UPnP)', params: [{ key: 'port', label: 'Port', kind: 'number', required: true }, { key: 'proto', label: 'Protocole', kind: 'select', options: ['tcp', 'udp'], default: 'tcp' }, { key: 'pour', label: 'Pour quoi (ex. proxy, VPN)', kind: 'text', default: '' }, { key: 'box', label: 'Aussi sur la box (accès depuis Internet)', kind: 'boolean', default: false }],
      // Ouvrir le pare-feu change le système et ouvre vers l'extérieur : ton accord, en voyant ce qui change (comme Thermopyles).
      grave: (i) => `ouvrir le port ${s(i.port)}/${i.proto === 'udp' ? 'udp' : 'tcp'}${s(i.pour).trim() ? ` pour ${s(i.pour).trim().slice(0, 60)}` : ''} ${i.box === true ? 'sur la machine d\'Odin ET sur la box : joignable depuis Internet' : 'dans le pare-feu de la machine d\'Odin seulement (pas la box)'}`, run: async (ctx, i) => {
      const t = sansTablette('ouvrir un port'); if (t) return t;
      const port = Number(i.port), proto = (i.proto === 'udp' ? 'udp' : 'tcp') as 'tcp' | 'udp', why = String(i.pour ?? '').slice(0, 60);
      const via = await hostPort(ctx, 'ouvrir', port, proto, why);
      let boxText = '';
      if (i.box === true) { try { const { openPorts: upnp } = await import('../upnp.ts'); boxText = ` ${(await upnp([{ port, proto: proto.toUpperCase() as 'TCP' | 'UDP' }], `Odin · ${why || 'port'}`, ctx.fetch)).text}`; } catch (e) { boxText = ` Box : ${(e as Error).message} (sinon : le tunnel Cloudflare, Bifröst, pour le web).`; } }
      ctx.saveSettings({ openPorts: [...openPorts(ctx).filter((x) => !(x.port === port && x.proto === proto)), { port, proto, why, by: String(i.par ?? 'toi'), via, at: Date.now(), ...(i.box === true ? { box: true } : {}) }] });
      return { text: `🔓 Port ${port}/${proto} ${via === 'aucun pare-feu actif' ? 'déjà joignable (pas de pare-feu actif sur la machine)' : `ouvert sur la machine (${via})`}${why ? ` pour ${why}` : ''}.${boxText}` };
    }, undo: (i) => ({ action: 'fermer_port', input: { port: i.port, proto: i.proto ?? 'tcp' }, label: 'Refermer le port' }) },
    { id: 'fermer_port', label: 'Fermer un port', what: 'Sur la machine d\'Odin (et la box si Odin l\'y avait ouvert)', quick: false, grave: (i) => `fermer le port ${String(i.port)} (le service ne sera plus joignable de l'extérieur de la machine)`, params: [{ key: 'port', label: 'Port', kind: 'number', required: true }, { key: 'proto', label: 'Protocole', kind: 'select', options: ['tcp', 'udp'], default: 'tcp' }], run: async (ctx, i) => {
      const t = sansTablette('fermer un port'); if (t) return t;
      const port = Number(i.port), proto = (i.proto === 'udp' ? 'udp' : 'tcp') as 'tcp' | 'udp', x = openPorts(ctx).find((y) => y.port === port && y.proto === proto);
      const via = await hostPort(ctx, 'fermer', port, proto);
      if (x?.box) { try { const { closePorts } = await import('../upnp.ts'); await closePorts([{ port, proto: proto.toUpperCase() as 'TCP' | 'UDP' }], ctx.fetch); } catch { /* box injoignable */ } }
      ctx.saveSettings({ openPorts: openPorts(ctx).filter((y) => y !== x) });
      return { text: `🔒 Port ${port}/${proto} fermé (${via}).` };
    } },
    { id: 'ports_ouverts', label: 'Ports ouverts par Odin', what: 'Ce qu\'Odin a ouvert, pour qui, et comment', read: true, words: ['ports ouverts du pare-feu', 'ports ouverts', 'port ouvert'], run: (ctx) => ({ text: openPorts(ctx).map((x) => `- ${x.port}/${x.proto} · ${x.why || 'sans nom'} · ${x.via}${x.box ? ' + box' : ''} · demandé par ${x.by}`).join('\n') || 'Aucun port ouvert par Odin.', data: openPorts(ctx) }) },
    { id: 'journal', label: 'Surveiller un journal', what: 'Ajoute un fichier journal à lire (application, site…)', params: [{ key: 'fichier', label: 'Chemin du fichier', kind: 'text', required: true }], run: (ctx, i) => { const f = s(i.fichier).trim(); if (!f.startsWith('/') || !existsSync(f)) return { ok: false, text: 'fichier introuvable (chemin complet attendu)' }; ctx.saveSettings({ logs: [...new Set([...((ctx.settings.logs as string[]) ?? []), f])] }); return { text: `👁 ${f} est maintenant surveillé.` }; } },
    { id: 'proteger', label: 'Protéger une adresse', what: 'Ajoute à la liste blanche (jamais bannie) : une adresse, ou un réseau entier (ex. 203.0.113.0/24)', params: [{ key: 'ip', label: 'Adresse IP ou réseau', kind: 'text', required: true }], grave: (i) => `mettre ${s(i.ip).trim().slice(0, 60)} sur la liste blanche : ${s(i.ip).includes('/') ? 'aucune adresse de ce réseau ne sera' : 'elle ne sera'} jamais bannie, quoi qu'elle tente`,
      // Une adresse seule : comme avant ce lot (avec l'accord de qui le demande). Un réseau entier (jusqu'à 16 millions
      // d'adresses que Cerbère ne bannira plus) : au propriétaire seul. Jamais depuis une tablette (sa réponse du 01/12).
      proprietaireSeul: (i) => s(i.ip).includes('/'),
      run: async (ctx, i) => {
        const r = sansTablette('protéger une adresse'); if (r) return r;
        const ip = entreeBlanche(s(i.ip)); if (!ip) return { ok: false, text: 'adresse invalide (une adresse IP, ou un réseau IPv4 comme 203.0.113.0/24, de /8 à /32)' };
        ctx.saveSettings({ allow: [...new Set([...((ctx.settings.allow as string[]) ?? []), ip])] });
        // La liste blanche passe avant les listes bloquées : l'ensemble du pare-feu est réécrit sans elle.
        let suite = ''; if (bloquees(ctx).length) { try { await reecrireListes(ctx); suite = ' Les listes bloquées la laissent passer.'; } catch (e) { suite = ` Les listes bloquées n'ont pas pu être réécrites : ${(e as Error).message.slice(0, 160)}`; } }
        return { text: `🛡 ${ip} ${ip.includes('/') ? '(tout le réseau) ' : ''}ne sera jamais bannie.${suite}` };
      } },
    { id: 'ne_plus_proteger', label: 'Retirer de la liste blanche', what: 'Une adresse (ou un réseau) de la liste blanche peut de nouveau être bannie', proprietaireSeul: true, quick: false, params: [{ key: 'ip', label: 'Adresse IP ou réseau', kind: 'text', required: true }],
      run: (ctx, i) => {
        const r = refusTablette(); if (r) return r;
        const ip = s(i.ip).trim(), l = (ctx.settings.allow as string[] | undefined) ?? [];
        if (!l.includes(ip)) return { ok: false, text: `${ip.slice(0, 60)} n'est pas dans la liste blanche.` };
        ctx.saveSettings({ allow: l.filter((x) => x !== ip) });
        return { text: `${ip} n'est plus dans la liste blanche : elle peut de nouveau être bannie. (Les listes bloquées la laissent passer jusqu'au prochain blocage.)` };
      } },
    { id: 'prisons', label: 'Prisons', what: 'Les prisons prêtes (SSH, serveur web, WordPress, courrier, système, Odin) : allumées ou non, seuils et chiffres', read: true, quiet: true,
      words: ['prisons', 'les prisons', 'prisons de cerbère', 'statistiques des prisons'],
      run: (ctx) => { const l = tableauPrisons(ctx); return { text: l.map((p) => `- ${p.nom} : ${p.active ? `allumée, ${p.maxretry} échecs en ${p.findtime} min → ${p.minutes} min` : 'éteinte'} · ${p.bannisMaintenant} banni(s) en ce moment · ${p.bannis} au total · ${p.echecs} échec(s) vus`).join('\n'), data: l }; } },
    { id: 'regler', label: 'Régler Cerbère', what: 'Les seuils communs (échecs, minutes, durée, récidive) ou ceux d\'une prison ; allumer ou éteindre une prison', proprietaireSeul: true, quick: false,
      params: [
        { key: 'prison', label: 'Prison (vide : réglages communs)', kind: 'select', options: ['', ...PRISONS.map((p) => p.id)], default: '' },
        { key: 'active', label: 'Allumée', kind: 'boolean' }, { key: 'maxretry', label: 'Échecs avant de bannir', kind: 'number' }, { key: 'findtime', label: 'En combien de minutes', kind: 'number' },
        { key: 'minutes', label: 'Durée du premier bannissement (minutes)', kind: 'number' }, { key: 'facteur', label: 'Multiplié à chaque récidive par', kind: 'number' }, { key: 'maxJours', label: 'Durée au plus (jours)', kind: 'number' },
      ],
      // Éteindre une prison, ou rendre Cerbère moins sévère (plus d'échecs, moins de minutes, une durée plus courte, moins
      // de récidive) laisse passer des attaques : ton accord, en voyant ce qui change.
      grave: (i, ctx) => affaiblit(i, ctx),
      run: (ctx, i) => {
        const r = refusTablette(); if (r) return r;
        const n = (k: string, min: number, max: number): number | undefined => { if (i[k] === undefined || i[k] === '' || i[k] === null) return undefined; const v = Number(i[k]); if (!Number.isFinite(v) || v < min || v > max) throw new Error(`« ${k} » doit être entre ${min} et ${max}`); return Math.round(v); };
        const p = s(i.prison).trim(), patch: Record<string, number> = {};
        for (const [k, min, max] of [['maxretry', 1, 100], ['findtime', 1, 1440], ['minutes', 1, 525_600]] as const) { const v = n(k, min, max); if (v !== undefined) patch[k] = v; }
        if (p) {
          const pr = prisonDe(p); if (!pr) return { ok: false, text: 'prison inconnue' };
          const avant = reglagesPrisons(ctx);
          ctx.saveSettings({ prisons: { ...avant, [p]: { ...avant[p], ...patch, ...(typeof i.active === 'boolean' ? { active: i.active } : {}) } } });
          const x = seuils(ctx, p); return { text: `Prison « ${pr.nom} » : ${x.active ? `allumée, ${x.maxretry} échecs en ${x.findtime} min → ${x.minutes} min` : 'éteinte'}.` };
        }
        const f = n('facteur', 1, 10), mj = n('maxJours', 1, 365);
        ctx.saveSettings({ ...patch, ...(f !== undefined ? { facteur: f } : {}), ...(mj !== undefined ? { maxJours: mj } : {}) });
        return { text: `Réglages communs : ${ctx.settings.maxretry ?? 5} échecs en ${ctx.settings.findtime ?? 10} min → ${ctx.settings.minutes ?? 60} min, ×${ctx.settings.facteur ?? 4} à chaque récidive, ${ctx.settings.maxJours ?? 30} jours au plus.` };
      } },
    // Tout ce que montre la page de Cerbère au propriétaire (la vue, elle, est lue sans session par l'écran de la maison).
    { id: 'tableau', label: 'Tableau de Cerbère', what: 'Bannis, prisons, liste blanche et réglages, pour la page', read: true, quiet: true, quick: false, proprietaireSeul: true, external: true,
      run: (ctx) => {
        const r = refusTablette(); if (r) return r;
        return { text: 'Tableau de Cerbère.', data: {
          bannis: bans(ctx).map((b) => ({ ...b, prisonNom: b.prison ? prisonDe(b.prison)?.nom ?? b.prison : '' })),
          prisons: tableauPrisons(ctx), allow: (ctx.settings.allow as string[] | undefined) ?? [],
          reglages: { maxretry: Number(ctx.settings.maxretry ?? 5), findtime: Number(ctx.settings.findtime ?? 10), minutes: Number(ctx.settings.minutes ?? 60), facteur: Number(ctx.settings.facteur ?? 4), maxJours: Number(ctx.settings.maxJours ?? 30) },
          franchise: FRANCHISE,
        } };
      } },
    ...actionsListes(),
  ],
  async start(ctx) {
    try {
      await fw(ctx, 'init');
      // Le pare-feu oublie tout au redémarrage de la machine : les bannissements encore valables sont remis.
      for (const b of bans(ctx)) await fw(ctx, 'ban', b.ip, Math.max(60, Math.round((b.until - ctx.now().getTime()) / 1000))).catch(() => '');
    } catch { /* pare-feu absent : signalé dans la vue */ }
    // Les listes bloquées aussi (la copie gardée au moment du blocage : rien n'est téléchargé au démarrage).
    try { await reecrireListes(ctx); } catch { /* pas de nftables : la page le dit */ }
  },
  view(ctx) {
    const b = bans(ctx), hist = (ctx.settings.history as Record<string, number> | undefined) ?? {};
    const top = Object.entries(hist).sort((a, x) => x[1] - a[1]).slice(0, 8);
    return {
      subtitle: `Bannit après ${ctx.settings.maxretry ?? 5} échecs en ${ctx.settings.findtime ?? 10} min · ${ctx.settings.minutes ?? 60} min la première fois, ×${ctx.settings.facteur ?? 4} à chaque récidive`,
      kpis: [{ label: 'Bannis en ce moment', value: String(b.length), tone: b.length ? 'attention' : 'bon' }, { label: 'Adresses déjà vues', value: String(Object.keys(hist).length) }, { label: 'Liste blanche', value: String(((ctx.settings.allow as string[]) ?? []).length) }],
      sections: [{ kind: 'table', title: 'Ports ouverts par Odin', columns: ['Port', 'Pour', 'Comment', 'Demandé par', 'Le'], empty: 'Aucun : les applis en ouvrent un quand elles en ont besoin.', rows: openPorts(ctx).map((x) => ({ cells: [`${x.port}/${x.proto}`, x.why || '—', `${x.via}${x.box ? ' + box (UPnP)' : ''}`, x.by, new Date(x.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })], actions: [{ action: 'fermer_port', label: 'Fermer', input: { port: x.port, proto: x.proto } }] })) }, { kind: 'table', title: 'Bannis', columns: ['Adresse', 'Raison', 'Par', 'Jusqu\'à', 'Récidive'], empty: 'Personne n\'est banni.', rows: b.map((x) => ({ cells: [x.ip, x.reason, x.source, new Date(x.until).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }), String(x.count)], actions: [{ action: 'debannir', label: 'Débannir', input: { ip: x.ip } }] })) }],
      side: [{ kind: 'form', title: 'Bannir une adresse', action: 'bannir', submit: 'Bannir', params: garmr.actions.find((a) => a.id === 'bannir')?.params ?? [] }, { kind: 'list', title: 'Les plus insistants', items: top.map(([ip, n]) => ({ title: ip, meta: `${n} fois` })), empty: 'Rien pour l\'instant.' }],
    };
  },
  watch: { every: 30, async run(ctx) {
    const all = (ctx.settings.bans as Ban[] | undefined) ?? [], over = all.filter((b) => b.until <= ctx.now().getTime());
    if (over.length) { for (const b of over) await fw(ctx, 'unban', b.ip).catch(() => ''); ctx.saveSettings({ bans: all.filter((b) => b.until > ctx.now().getTime()) }); }
    // Nouvelles lignes depuis la dernière lecture (journal système, puis fichiers classiques).
    let text = '';
    const since = (ctx.settings.since as string) || new Date(ctx.now().getTime() - 10 * 60_000).toISOString();
    if (ctx.settings.useJournal !== false && await ctx.has('journalctl')) { const r = await ctx.run('journalctl', ['--since', since.replace('T', ' ').slice(0, 19), '-o', 'cat', '--no-pager', '-q'], { sudo: true, timeoutMs: 20_000 }); if (!r.code) text += r.out; }
    const pos = (ctx.settings.pos as Record<string, number> | undefined) ?? {};
    for (const f of [...(ctx.settings.useSystemLogs === false ? [] : LOGS), ...((ctx.settings.logs as string[] | undefined) ?? [])]) { if (!existsSync(f)) continue; try { const size = statSync(f).size, from = pos[f] ?? Math.max(0, size - 200_000); if (size < from) pos[f] = 0; const buf = readFileSync(f).subarray(from <= size ? from : 0).toString('utf8'); text += `\n${buf}`; /* position en octets (comme la taille), pas en caractères */ pos[f] = size; } catch { /* illisible sans droits */ } }
    ctx.saveSettings({ since: ctx.now().toISOString(), pos });
    // Chaque échec va dans sa prison (seuils à elle) ; une prison éteinte ne compte rien. Clé « prison|adresse ».
    // Filet (relecture) : le total TOUS MOTIFS d'une adresse, avec les réglages communs, compte aussi, comme avant ce
    // lot (clé « *|adresse ») : qui alterne SSH et courrier n'est pas banni plus tard qu'avant. Le plus sévère gagne.
    const fails = failures(text), now = ctx.now().getTime();
    const seen = (ctx.settings.fails as Record<string, number[]> | undefined) ?? {};
    for (const k of Object.keys(seen)) if (!k.includes('|')) { seen[`*|${k}`] = [...(seen[`*|${k}`] ?? []), ...seen[k]]; delete seen[k]; } // forme d'avant ce lot : un total tous motifs
    const vus: Record<string, number> = {}, tous = Number(ctx.settings.findtime ?? 10) * 60_000;
    for (const f of fails) {
      const sp = seuils(ctx, f.prison); if (!sp.active) continue;
      const k = `${f.prison}|${f.ip}`; seen[k] = [...(seen[k] ?? []).filter((t) => now - t < sp.findtime * 60_000 && t <= now), now]; vus[f.prison] = (vus[f.prison] ?? 0) + 1;
      const kt = `*|${f.ip}`; seen[kt] = [...(seen[kt] ?? []).filter((t) => now - t < tous && t <= now), now];
    }
    for (const [p, n] of Object.entries(vus)) compter(ctx, p, 'echecs', n);
    // Les prisons d'abord (le bannissement leur est attribué), le total tous motifs ensuite.
    for (const [k, ts] of Object.entries(seen).sort((x, y) => Number(x[0].startsWith('*|')) - Number(y[0].startsWith('*|')))) {
      if (!seen[k]) continue; // oublié par un bannissement de la même adresse juste avant
      const [p, ip] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)], sp = seuils(ctx, p), filet = p === '*';
      if (sp.active && ts.length >= sp.maxretry && !bans(ctx).some((b) => b.ip === ip)) {
        const what = fails.find((f) => f.ip === ip && (filet || f.prison === p))?.what ?? 'échecs répétés';
        const r = await ban(ctx, ip, `${ts.length} échecs : ${what}`, 'Cerbère', sp.minutes, filet ? undefined : p).catch((e) => ({ ok: false, text: (e as Error).message }));
        if (r.ok) { if (!filet) compter(ctx, p, 'bannis'); ctx.alert({ level: 'moyenne', title: `${ip} banni`, detail: r.text, key: `ban:${ip}` }); }
        delete seen[k];
        // Banni : ses autres comptes repartent de zéro, comme avant ce lot (sinon il serait rebanni plus tôt à sa sortie).
        if (r.ok) for (const x of Object.keys(seen)) if (x.endsWith(`|${ip}`) && x.slice(x.indexOf('|') + 1) === ip) delete seen[x];
        continue;
      }
      // Une heure qui recule ne garde rien de faux : un échec « dans le futur » est oublié.
      if (seen[k] && !seen[k].some((t) => now - t < sp.findtime * 60_000 && t <= now)) delete seen[k];
    }
    ctx.saveSettings({ fails: seen });
  } },
};

// Les gestes que la page de Cerbère (src/web/pages/garmr.js) porte déjà : quand elle est montrée, la page générique dessous ne les redonne pas (ni bouton
// rapide, ni formulaire brut dans « Autres actions »). Droits, validations, mots et tablette ne changent pas.
// « Bannis en ce moment » et « Prisons » : la page les montre dans ses onglets (lus par « tableau »).
const DANS_SA_PAGE = new Set(['bannis', 'prisons', 'bannir', 'debannir', 'proteger', 'ne_plus_proteger', 'regler', 'tableau', 'listes', 'telecharger_liste', 'bloquer_liste', 'debloquer_liste', 'ma_liste', 'ma_liste_accepter', 'ma_liste_ajouter', 'ma_liste_retirer', 'ma_liste_vider']);
for (const a of garmr.actions) if (DANS_SA_PAGE.has(a.id)) a.dansSaPage = true;
