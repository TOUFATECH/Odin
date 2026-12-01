// Les paramètres d'un appel d'outil, masqués avant d'être gardés (l'historique), montrés (la trace d'une mission) ou
// diffusés (les événements). Le texte des réponses et les résultats des outils l'étaient déjà ; les paramètres, non :
// une clé passée directement à un outil restait lisible. L'outil, lui, reçoit toujours la vraie valeur.

const PROFONDEUR_MAX = 12;

/**
 * Une copie de `entree` où chaque texte est passé par `masquer`. Un texte rangé sous un nom (« token », « mot de passe »)
 * est aussi lu avec ce nom devant lui, comme il le serait dans une phrase : la valeur seule ne dit pas toujours qu'elle
 * est un secret. Les noms des champs, les nombres et les booléens ne changent pas.
 */
export function masquerEntree<T>(entree: T, masquer: (texte: string) => string): T {
  const voir = (v: unknown, nom: string | undefined, profondeur: number): unknown => {
    if (typeof v === 'string') {
      const seul = masquer(v);
      if (!nom || seul !== v) return seul;
      const devant = `${nom}: `, avecNom = masquer(devant + v);
      return avecNom.startsWith(devant) ? avecNom.slice(devant.length) : seul;
    }
    if (v === null || typeof v !== 'object') return v;
    if (profondeur >= PROFONDEUR_MAX) return '[…]';
    if (Array.isArray(v)) return v.map((x) => voir(x, nom, profondeur + 1));
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, voir(x, k, profondeur + 1)]));
  };
  return voir(entree, undefined, 0) as T;
}
