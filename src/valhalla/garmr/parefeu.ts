// Cerbère : les listes bloquées vont dans un ensemble à part du pare-feu (« garmr4net », des intervalles), séparé des
// bannissements d'une adresse (« garmr4 », qui ne changent pas). L'ensemble est réécrit en UN passage : un seul
// programme du pare-feu reçoit tout le texte d'un coup (atomique : tout passe ou rien ne change). Ce texte est écrit
// ici par Odin, à partir de nombres : aucun nom de liste, aucun texte venu de dehors n'y entre.
// Sans l'outil nftables (Windows, ou iptables seul) : « pas disponible sur cette machine », rien n'est tenté.
import type { ModCtx } from '../types.ts';
import { ecrirePlage, type Plage } from './reseaux.ts';

/** Les éléments écrits par paquets, pour garder des lignes de taille raisonnable. */
const PAR_LIGNE = 1000;

/** Le texte donné au pare-feu : la table, l'ensemble, la chaîne d'entrée, la règle si elle manque, puis l'ensemble vidé et rempli. */
export function scriptEnsemble(plages: Plage[], regleManque: boolean): string {
  const l = [
    'add table inet odin',
    'add set inet odin garmr4net { type ipv4_addr; flags interval; auto-merge; }',
    'add chain inet odin entree { type filter hook input priority -10; }',
    ...(regleManque ? ['add rule inet odin entree ip saddr @garmr4net drop'] : []),
    'flush set inet odin garmr4net',
  ];
  for (let i = 0; i < plages.length; i += PAR_LIGNE) l.push(`add element inet odin garmr4net { ${plages.slice(i, i + PAR_LIGNE).map(ecrirePlage).join(', ')} }`);
  return `${l.join('\n')}\n`;
}

/** Le pare-feu des listes est-il là ? (nftables : il sait tenir des intervalles.) */
export async function listesDisponibles(ctx: ModCtx): Promise<boolean> { return ctx.has('nft'); }
export const PAS_DISPONIBLE = 'Pas disponible sur cette machine : bloquer une liste demande le pare-feu nftables d\'un Odin sous Linux. Rien n\'est bloqué.';

/** Écrit tout l'ensemble des listes bloquées (vide : plus rien de bloqué par liste). */
export async function ecrireEnsemble(ctx: ModCtx, plages: Plage[]): Promise<void> {
  if (!(await listesDisponibles(ctx))) throw new Error(PAS_DISPONIBLE);
  const ch = await ctx.run('nft', ['list', 'chain', 'inet', 'odin', 'entree'], { sudo: true, timeoutMs: 20_000 });
  const regleManque = ch.code !== 0 || !ch.out.includes('@garmr4net');
  const r = await ctx.run('nft', ['-f', '-'], { sudo: true, input: scriptEnsemble(plages, regleManque), timeoutMs: 120_000 });
  if (r.code) throw new Error(`le pare-feu a refusé : ${(r.err || r.out).trim().slice(0, 200) || 'droits administrateur nécessaires'}`);
}
