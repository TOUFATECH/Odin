// Cerbère : les prisons prêtes. Une prison = un genre d'attaque reconnu dans les journaux (SSH, serveur web, sites
// WordPress, courrier, authentification du système, Odin), avec son seuil (combien d'échecs, en combien de minutes),
// sa durée de bannissement et ses chiffres (échecs vus, bannis en ce moment, bannis au total). Chacune s'allume ou
// s'éteint ; sans réglage à elle, elle prend les réglages communs de Cerbère, comme avant.
import type { ModCtx } from '../types.ts';

export interface Prison { id: string; nom: string; quoi: string }
export const PRISONS: readonly Prison[] = [
  { id: 'ssh', nom: 'SSH', quoi: 'mots de passe faux, comptes inconnus et abandons sur le terminal à distance' },
  { id: 'web', nom: 'Serveur web', quoi: 'mots de passe refusés et recherche de failles sur les sites' },
  { id: 'wordpress', nom: 'Sites WordPress', quoi: 'essais sur la page de connexion et l\'accès à distance des sites WordPress' },
  { id: 'mail', nom: 'Courrier', quoi: 'mots de passe refusés par le serveur de courrier' },
  { id: 'systeme', nom: 'Système', quoi: 'authentifications refusées par le système (connexions, sudo…)' },
  { id: 'odin', nom: 'Odin', quoi: 'mauvais codes de connexion à Odin' },
];
export const prison = (id: string) => PRISONS.find((p) => p.id === id);

/** Les réglages d'une prison (absents : ceux de Cerbère). */
export interface ReglagePrison { active?: boolean; maxretry?: number; findtime?: number; minutes?: number }
export const reglagesPrisons = (ctx: ModCtx): Record<string, ReglagePrison> => (ctx.settings.prisons as Record<string, ReglagePrison> | undefined) ?? {};
export function seuils(ctx: ModCtx, id: string): { active: boolean; maxretry: number; findtime: number; minutes: number } {
  const r = reglagesPrisons(ctx)[id] ?? {};
  return { active: r.active !== false, maxretry: Number(r.maxretry ?? ctx.settings.maxretry ?? 5), findtime: Number(r.findtime ?? ctx.settings.findtime ?? 10), minutes: Number(r.minutes ?? ctx.settings.minutes ?? 60) };
}

/** Les chiffres gardés de chaque prison : échecs vus et bannis, depuis toujours. */
export interface ChiffresPrison { echecs: number; bannis: number }
export const chiffres = (ctx: ModCtx): Record<string, ChiffresPrison> => (ctx.settings.chiffres as Record<string, ChiffresPrison> | undefined) ?? {};
export function compter(ctx: ModCtx, id: string, quoi: keyof ChiffresPrison, n = 1): void {
  const c = chiffres(ctx), x = c[id] ?? { echecs: 0, bannis: 0 };
  ctx.saveSettings({ chiffres: { ...c, [id]: { ...x, [quoi]: (x[quoi] ?? 0) + n } } });
}

/** La durée d'un bannissement : la durée de départ, multipliée par le facteur à chaque récidive, plafonnée. */
export function duree(baseMinutes: number, recidive: number, facteur = 4, maxJours = 30): number {
  const f = Math.min(Math.max(Number(facteur) || 4, 1), 10), max = Math.min(Math.max(Number(maxJours) || 30, 1), 365) * 1440;
  let m = Math.max(1, Number(baseMinutes) || 60);
  for (let i = 1; i < recidive && m < max; i++) m *= f;
  return Math.min(max, Math.round(m));
}
