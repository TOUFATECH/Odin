// Cerbère : « Ma liste », la liste à lui des adresses et réseaux dangereux (sa réponse du 01/12 : « crée-la, une version
// à moi », puis « Odin + mes ajouts »). Rien n'est téléchargé, rien n'est envoyé :
// - Odin PROPOSE ce qu'il a vu lui-même : les adresses bannies plusieurs fois par Cerbère (les récidivistes), celles
//   prises par les pièges de Sirènes (sa liste locale d'attaquants, déjà partagée à Méduse : lue, jamais changée), celles
//   des alertes d'Ariane (son action de lecture « journal », appelée pendant l'action du propriétaire).
// - Le propriétaire DÉCIDE : une adresse proposée n'entre dans sa liste que quand il l'accepte ; il ajoute à la main une
//   adresse ou un réseau, en retire, vide la liste. Odin ne remplit jamais la liste tout seul.
// - Bloquer sa liste passe par « bloquer_liste » (liste « mienne ») : son accord à chaque fois. Ce qui est bloqué est la
//   copie faite à ce moment : la liste qui change ensuite ne change rien au pare-feu sans un nouveau « Bloquer ».
// Rangé dans les réglages de Cerbère (comme la liste blanche et les listes bloquées), borné en nombre d'entrées et en
// taille de texte ; aucun ménage par l'heure (une horloge fausse n'efface rien).
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { lireAttaquants, lokiDir } from '../loki/attaquants.ts';
import { normaliser } from '../ran-bannir.ts';
import { masquer } from '../ran-masque.ts';
import type { ModCtx } from '../types.ts';
import { chevauche, ipNum, lireReseau, numIp, plageSpeciale, type Plage, type Protege } from './reseaux.ts';

/** D'où vient une entrée : toi (à la main), ou ce qu'Odin a vu (Cerbère, Sirènes, Ariane), accepté par toi. */
export type Origine = 'toi' | 'cerbere' | 'sirenes' | 'ariane';
export const NOM_ORIGINE: Record<Origine, string> = { toi: 'ajoutée par toi', cerbere: 'Cerbère (bannie plusieurs fois)', sirenes: 'Sirènes (prise par un piège)', ariane: 'Ariane (alerte des règles)' };
/** Une entrée de sa liste : une adresse (« 203.0.113.9 ») ou un réseau (« 203.0.113.0/24 »). */
export interface Entree { v: string; de: Origine[]; ajoute: number; n?: number; raison?: string }
/** Une proposition d'Odin : une adresse vue, par qui, combien de fois, quand, la dernière raison (texte venu de dehors, masqué). */
export interface Vue { app: Origine; n: number; dernier: string; raison: string }
export interface Proposition { ip: string; vues: Vue[] }

export const MAX_ENTREES = 5000;
const MAX_RAISON = 160;
/** Ce qui est montré à la page au plus (les plus récentes d'abord) ; le reste est compté et dit. */
export const MAX_PROPOSITIONS = 300;
/** Les bannissements gardés en mémoire pour dire « quand » et « pourquoi » d'un récidiviste. */
const MAX_VUS = 2000;

export const FRANCHISE_MIENNE = 'Ma liste est la tienne : faite de ce que ton Odin a vu lui-même et de tes ajouts. Elle est petite au début : elle ne vaut pas une liste mondiale. Rien n\'est téléchargé, rien n\'est envoyé.';
/** Comme Ariane : l'adresse d'envoi d'un paquet peut être imitée. */
export const IMITE = 'Attention : l\'adresse d\'envoi d\'un paquet peut être imitée. N\'accepte que ce que tu reconnais comme une attaque.';

export const maListe = (ctx: ModCtx): Entree[] => ((ctx.settings.maListe as Entree[] | undefined) ?? []).filter((e) => e && typeof e.v === 'string');
const texte = (t: unknown) => masquer(String(t ?? '')).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_RAISON);

/** L'empreinte de sa liste (pour dire « ta liste a changé depuis le blocage »). */
export function empreinte(l: Entree[]): string { return createHash('sha256').update(l.map((e) => e.v).sort().join('\n')).digest('hex').slice(0, 16); }

/**
 * Une entrée écrite à la main : une adresse IPv4, ou un réseau IPv4 de /8 à /32, réécrit depuis le début du réseau (mêmes
 * règles que le reste de Cerbère : `reseaux.ts`). Jamais un réseau spécial (maison, bouclage, opérateur, multidiffusion)
 * ni ce qui est protégé (la machine d'Odin, la passerelle, le serveur de noms, d'où tu es connecté, ta liste blanche).
 */
export function lireEntree(t: string, proteges: Protege[]): { v: string; p: Plage } | { refus: string } {
  const x0 = String(t ?? '').trim();
  if (x0.length > 60) return { refus: 'trop long : une adresse IPv4 (203.0.113.9) ou un réseau (203.0.113.0/24)' };
  const x = isIP(x0) === 6 ? normaliser(x0) : x0;
  if (isIP(x) === 6) return { refus: 'adresse IPv6 : le pare-feu de Cerbère ne bloque que les adresses IPv4' };
  const m = /^[\d.]+(?:\/(\d{1,2}))?$/.exec(x), p = m ? lireReseau(x) : undefined;
  if (!m || !p) return { refus: 'adresse invalide : une adresse IPv4 (203.0.113.9) ou un réseau (203.0.113.0/24, de /8 à /32)' };
  if (m[1] !== undefined && Number(m[1]) < 8) return { refus: 'réseau trop large : /8 au plus (16 777 216 adresses)' };
  const sp = plageSpeciale(p); if (sp) return { refus: `${sp} : jamais bloqué` };
  const pr = proteges.find((y) => chevauche(p, y.p)); if (pr) return { refus: `${pr.raison} : jamais bloqué` };
  return { v: m[1] === undefined || m[1] === '32' ? numIp(p.a) : `${numIp(p.a)}/${m[1]}`, p };
}

/** Les plages de sa liste (pour bloquer). */
export function plagesMiennes(ctx: ModCtx): Plage[] { const out: Plage[] = []; for (const e of maListe(ctx)) { const p = lireReseau(e.v); if (p) out.push(p); } return out; }
/** Combien d'adresses seules et combien de réseaux. */
export function compte(l: Plage[]): { adresses: number; reseaux: number } { let a = 0; for (const p of l) if (p.a === p.b) a++; return { adresses: a, reseaux: l.length - a }; }
export const dire = (c: { adresses: number; reseaux: number }) => `${c.adresses} adresse${c.adresses > 1 ? 's' : ''} et ${c.reseaux} réseau${c.reseaux > 1 ? 'x' : ''}`;

// ---------------- Ce que Cerbère a vu lui-même : ses bannissements (pour les récidivistes) ----------------
interface VuBan { n: number; dernier: string; raison: string; source: string }
/** Noté à chaque bannissement : la dernière fois et la dernière raison (ordre d'arrivée : la plus ancienne part en premier). */
export function noterBan(ctx: ModCtx, ip: string, raison: string, source: string, n: number): void {
  const vus = { ...((ctx.settings.vusBans as Record<string, VuBan> | undefined) ?? {}) };
  delete vus[ip]; vus[ip] = { n, dernier: ctx.now().toISOString(), raison: texte(raison), source: texte(source).slice(0, 40) };
  const cles = Object.keys(vus); for (let i = 0; i < cles.length - MAX_VUS; i++) delete vus[cles[i]];
  ctx.saveSettings({ vusBans: vus });
}

/**
 * Ce qu'Odin propose : les adresses vues par Cerbère (bannies au moins deux fois), Sirènes et Ariane, qui ne sont pas déjà
 * dans sa liste, ni protégées. Seulement des adresses IPv4 publiques. Rien n'est écrit ici.
 */
export async function propositions(ctx: ModCtx, proteges: Protege[]): Promise<{ liste: Proposition[]; enPlus: number; notes: string[] }> {
  const par = new Map<string, Vue[]>(), notes: string[] = [];
  const voir = (ip0: string, v: Vue) => { const ip = normaliser(String(ip0 ?? '')); if (isIP(ip) !== 4) return; (par.get(ip) ?? par.set(ip, []).get(ip)!).push(v); };
  // (a) Cerbère : les récidivistes (bannies au moins deux fois).
  const hist = (ctx.settings.history as Record<string, number> | undefined) ?? {}, vus = (ctx.settings.vusBans as Record<string, VuBan> | undefined) ?? {};
  for (const [ip, n] of Object.entries(hist)) if (Number(n) >= 2) voir(ip, { app: 'cerbere', n: Number(n), dernier: vus[ip]?.dernier ?? '', raison: vus[ip] ? `${vus[ip].raison}${vus[ip].source ? ` (par ${vus[ip].source})` : ''}` : '' });
  // (b) Sirènes : sa liste locale des attaquants pris par ses pièges (lue telle quelle, jamais changée).
  try { for (const a of Object.values(lireAttaquants(lokiDir(ctx.home)))) if (a && typeof a.ip === 'string') voir(a.ip, { app: 'sirenes', n: Number(a.n) || 1, dernier: String(a.dernier ?? ''), raison: texte(a.dernierPiege ? `piège ${a.dernierPiege}` : 'piège') }); } catch { notes.push('Sirènes : liste des attaquants illisible.'); }
  // (c) Ariane : les alertes des règles des 30 derniers jours, par son action de lecture (rien n'est changé chez elle).
  const r = await ctx.call('ran', 'journal', { sorte: 'alertes', minutes: 30 * 1440 }, undefined, { interne: true }).catch((e) => ({ ok: false, text: (e as Error).message, data: undefined }));
  if (r.ok === false) notes.push('Ariane : ses alertes n\'ont pas pu être lues (Ariane éteinte ou absente).');
  else {
    const lignes = ((r.data as { lignes?: unknown[] } | undefined)?.lignes ?? []) as Array<{ bannir?: string | null; at?: number; msg?: string }>;
    const agr = new Map<string, Vue>();
    for (const x of lignes) {
      if (!x || typeof x.bannir !== 'string') continue;
      const d = Number.isFinite(Number(x.at)) ? new Date(Number(x.at)).toISOString() : '', v = agr.get(x.bannir);
      if (!v) agr.set(x.bannir, { app: 'ariane', n: 1, dernier: d, raison: texte(x.msg) });
      else { v.n++; if (d > v.dernier) { v.dernier = d; v.raison = texte(x.msg); } }
    }
    for (const [ip, v] of agr) voir(ip, v);
  }
  // Pas ce qui est déjà dans sa liste, ni ce qui ne se bloque jamais (Ariane l'écarte déjà ; Cerbère et Sirènes aussi ici).
  const miennes = plagesMiennes(ctx), out: Proposition[] = [];
  for (const [ip, vues] of par) {
    const n = ipNum(ip); if (n === undefined) continue;
    const p = { a: n, b: n };
    if (miennes.some((m) => chevauche(m, p)) || plageSpeciale(p) || proteges.some((x) => chevauche(p, x.p))) continue;
    out.push({ ip, vues: vues.sort((a, b) => b.dernier.localeCompare(a.dernier)) });
  }
  out.sort((a, b) => (b.vues[0]?.dernier ?? '').localeCompare(a.vues[0]?.dernier ?? '') || a.ip.localeCompare(b.ip));
  return { liste: out.slice(0, MAX_PROPOSITIONS), enPlus: Math.max(0, out.length - MAX_PROPOSITIONS), notes };
}

/** Range sa liste (bornée). */
export function ranger(ctx: ModCtx, l: Entree[]): void { ctx.saveSettings({ maListe: l.slice(0, MAX_ENTREES) }); }
