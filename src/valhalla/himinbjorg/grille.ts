// Cyclope : le rangement de la grille « Direct » (sa demande du 01/12 : « Il peut avoir plusieurs caméras visibles sur
// Cyclope et je peux repositionner, les déplacer, les mettre en ordre, changer la taille »).
// Gardé dans les réglages de Cyclope (clé `grille`), lu et écrit seulement par des actions « propriétaire seul » : la
// vue du module (lue sans session par l'écran de la maison) n'en sait rien.
// Une place = le nom d'une caméra et sa taille. Relu contre les caméras d'aujourd'hui : une caméra retirée disparaît du
// rangement, une caméra ajoutée plus tard arrive à la fin, à la taille d'origine.

/** Les tailles, de la plus petite à la plus grande (la page les montre dans cet ordre). */
export const TAILLES = ['petite', 'moyenne', 'grande', 'large'] as const;
export type Taille = typeof TAILLES[number];
/** La taille d'origine d'une caméra (celle d'avant ce lot : trois caméras par rangée sur un ordinateur). */
export const TAILLE_ORIGINE: Taille = 'moyenne';
/** Au plus tant de places dans une demande, et au plus tant de signes dans la demande écrite. */
export const MAX_PLACES = 200;
export const MAX_SIGNES = 40_000;

export interface Place { nom: string; taille: Taille }

const estTaille = (t: unknown): t is Taille => typeof t === 'string' && (TAILLES as readonly string[]).includes(t);

/**
 * Le rangement à montrer : les places gardées dont la caméra existe encore (dans l'ordre gardé, sans doublon), puis
 * les caméras qui n'y sont pas (dans l'ordre de la liste des caméras), à la taille d'origine. `origine` : rien n'est
 * gardé (l'ordre et les tailles d'origine).
 */
export function rangement(garde: unknown, noms: readonly string[]): { places: Place[]; origine: boolean } {
  const connus = new Set(noms), vus = new Set<string>(), places: Place[] = [];
  const liste = Array.isArray(garde) ? garde : [];
  for (const p of liste.slice(0, MAX_PLACES)) {
    const nom = p && typeof p === 'object' ? (p as { nom?: unknown }).nom : undefined, taille = p && typeof p === 'object' ? (p as { taille?: unknown }).taille : undefined;
    if (typeof nom !== 'string' || !connus.has(nom) || vus.has(nom)) continue;
    vus.add(nom); places.push({ nom, taille: estTaille(taille) ? taille : TAILLE_ORIGINE });
  }
  for (const nom of noms) if (!vus.has(nom)) { vus.add(nom); places.push({ nom, taille: TAILLE_ORIGINE }); }
  return { places, origine: !Array.isArray(garde) };
}

/**
 * Lit une demande de rangement venue de la page (un tableau, ou son texte JSON) : chaque place porte le nom EXACT d'une
 * caméra connue, une fois, et une taille de la liste. Une demande fausse est refusée en entier (rien n'est gardé).
 * Une caméra absente de la demande n'est pas oubliée : elle reviendra à la fin à la lecture.
 */
export function lireDemande(brut: unknown, noms: readonly string[]): Place[] {
  let v = brut;
  if (typeof v === 'string') {
    if (v.length > MAX_SIGNES) throw new Error('rangement trop long');
    try { v = JSON.parse(v); } catch { throw new Error('rangement illisible'); }
  }
  if (!Array.isArray(v)) throw new Error('rangement attendu comme une liste de caméras');
  if (v.length > MAX_PLACES) throw new Error(`${MAX_PLACES} caméras au plus dans un rangement`);
  const connus = new Set(noms), vus = new Set<string>(), places: Place[] = [];
  for (const p of v) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('place illisible dans le rangement');
    const { nom, taille } = p as { nom?: unknown; taille?: unknown };
    if (typeof nom !== 'string' || !connus.has(nom)) throw new Error('caméra inconnue dans le rangement');
    if (vus.has(nom)) throw new Error('une caméra est deux fois dans le rangement');
    if (!estTaille(taille)) throw new Error(`taille inconnue (attendu : ${TAILLES.join(', ')})`);
    vus.add(nom); places.push({ nom, taille });
  }
  return places;
}
