// La mission du fil d'exécution : plusieurs demandes d'une même conversation avancent en même temps (01/12), chacune
// dans SA mission. Le fil d'exécution (AsyncLocalStorage) porte la mission : chaque message rangé dans la mémoire est
// rattaché à la mission qui l'a écrit (sous-agents compris), sans le passer de main en main.
//
// Ce que voit une tâche de l'historique (`vueDeTache`) : ce qui a été dit AVANT elle et qui est fini, puis ses propres
// messages, à la fin. Jamais les messages d'une tâche qui tourne encore (un appel d'outil sans son résultat casserait le
// tour suivant), jamais deux tâches mêlées : chaque mission finie est remise d'un seul tenant.

import { AsyncLocalStorage } from 'node:async_hooks';

export interface MissionDuFil { id: string; sessionId: string }

const fil = new AsyncLocalStorage<MissionDuFil>();
/** Les missions qui tournent dans ce processus : mission → conversation. */
const vivantes = new Map<string, string>();

/** Lance `fn` dans la mission `id` : tout ce qu'elle range dans la mémoire lui est rattaché. */
export async function dansLaMission<T>(m: MissionDuFil, fn: () => Promise<T>): Promise<T> {
  vivantes.set(m.id, m.sessionId);
  try { return await fil.run({ ...m }, fn); } finally { vivantes.delete(m.id); }
}

/** La mission du fil d'exécution (undefined hors d'un tour de l'agent). */
export function missionCourante(): MissionDuFil | undefined { return fil.getStore(); }
export function missionVivante(id: string): boolean { return vivantes.has(id); }

/** Une ligne de l'historique, réduite à ce qui sert ici. */
interface Ligne { id: number; mission?: string }

/**
 * La vue de la tâche `ici` sur les lignes d'une conversation (dans l'ordre des identifiants). Pur, sauf la lecture des
 * missions vivantes. Une mission est reprise d'un seul tenant si elle était finie avant le premier message de `ici` ;
 * une ligne sans mission (anciennes lignes, avant le 01/12) est reprise si elle est plus ancienne. Les lignes de `ici`
 * viennent toujours en dernier : la dernière demande vue par le modèle est la sienne.
 */
export function vueDeTache<L extends Ligne>(lignes: readonly L[], ici: string, vivante: (id: string) => boolean = missionVivante): L[] {
  const miennes = lignes.filter((l) => l.mission === ici);
  const debut = miennes[0]?.id ?? Number.POSITIVE_INFINITY;
  const groupes = new Map<string, L[]>();
  for (const l of lignes) {
    if (l.mission === ici) continue;
    const cle = l.mission ?? `#${l.id}`;
    const g = groupes.get(cle); if (g) g.push(l); else groupes.set(cle, [l]);
  }
  const avant: L[][] = [];
  for (const [cle, g] of groupes) {
    const fini = cle.startsWith('#') || !vivante(cle);
    if (fini && g[g.length - 1].id < debut) avant.push(g);
  }
  avant.sort((a, b) => a[0].id - b[0].id);
  return [...avant.flat(), ...miennes];
}

/**
 * Compaction : le point de coupe le plus haut, au plus `voulu`, qui ne coupe aucune mission en deux (une mission qui
 * tourne encore n'a pas de fin). Sans tâches mêlées, c'est `voulu` lui-même.
 */
export function coupePropre(lignes: readonly Ligne[], voulu: number, vivante: (id: string) => boolean = missionVivante): number {
  const bornes = new Map<string, [number, number]>();
  for (const l of lignes) {
    if (!l.mission) continue;
    const b = bornes.get(l.mission); if (b) { b[0] = Math.min(b[0], l.id); b[1] = Math.max(b[1], l.id); } else bornes.set(l.mission, [l.id, l.id]);
  }
  const intervalles = [...bornes].map(([m, [a, z]]) => [a, vivante(m) ? Number.POSITIVE_INFINITY : z] as const);
  let x = voulu;
  for (let tour = 0; tour <= intervalles.length; tour++) {
    const coupe = intervalles.find(([a, z]) => a <= x && x < z);
    if (!coupe) return Math.max(0, x);
    x = coupe[0] - 1;
  }
  return Math.max(0, x);
}
