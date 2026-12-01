// Cyclope — les zones dessinées sur l'image d'une caméra.
// Une zone est un polygone posé sur l'image (coordonnées de 0 à 1, indépendantes de la taille du flux) :
//   - « zone »   : un mouvement n'est retenu que s'il a lieu dans au moins une zone (quand la caméra en a) ; l'événement
//                  dit dans quelles zones il a eu lieu ;
//   - « masque » : une partie de l'image qui ne compte jamais (un arbre qui bouge, la rue, l'heure incrustée).
// La détection travaille sur une image réduite (64 × 36 en niveaux de gris) : chaque zone devient un masque de pixels.

export type GenreZone = 'zone' | 'masque';
export interface Zone { nom: string; genre: GenreZone; points: Array<[number, number]>; actif: boolean }

/** Taille de l'image de détection (celle que rend frame() dans le module). */
export const LARGEUR = 64, HAUTEUR = 36;
export const MAX_ZONES = 16, MAX_POINTS = 32, MAX_NOM = 40;

const borne = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Vérifie une zone reçue (bouton, phrase, API) : un nom court sans caractère de contrôle, 3 à 32 points dans l'image.
 * Les points arrivent en tableau ou en texte JSON ; arrondis à 4 décimales. Lève une erreur claire sinon.
 */
export function lireZone(nom: unknown, genre: unknown, points: unknown, actif: unknown = true): Zone {
  const n = String(nom ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NOM);
  if (!n) throw new Error('donne un nom à la zone');
  const g: GenreZone = genre === 'masque' ? 'masque' : 'zone';
  let p: unknown = points;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { throw new Error('points illisibles'); } }
  if (!Array.isArray(p)) throw new Error('points illisibles');
  if (p.length < 3) throw new Error('il faut au moins 3 points pour fermer une zone');
  if (p.length > MAX_POINTS) throw new Error(`${MAX_POINTS} points au plus`);
  const pts = p.map((q) => {
    if (!Array.isArray(q) || q.length !== 2 || !q.every((v) => typeof v === 'number' && Number.isFinite(v))) throw new Error('points illisibles');
    return [Math.round(borne(q[0]) * 1e4) / 1e4, Math.round(borne(q[1]) * 1e4) / 1e4] as [number, number];
  });
  if (aire(pts) < 1e-4) throw new Error('cette zone n\'a pas de surface');
  return { nom: n, genre: g, points: pts, actif: actif !== false };
}

/** Les zones rangées d'une caméra, relues prudemment (un réglage abîmé ne fait rien planter). */
export function zonesDe(c: { zones?: unknown }): Zone[] {
  if (!Array.isArray(c.zones)) return [];
  const out: Zone[] = [];
  for (const z of c.zones.slice(0, MAX_ZONES)) { try { const o = z as Zone; out.push(lireZone(o.nom, o.genre, o.points, o.actif)); } catch { /* ignorée */ } }
  return out;
}

/** Aire d'un polygone (formule du lacet), dans l'unité de l'image (0 à 1). */
export function aire(p: Array<[number, number]>): number {
  let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a) / 2;
}
/** Le point (x, y) est-il dans le polygone ? (règle pair-impair) */
export function dedans(x: number, y: number, p: Array<[number, number]>): boolean {
  let d = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}
/** Le masque de pixels d'un polygone sur l'image de détection (1 = dans la zone), par le centre de chaque pixel. */
export function pixels(p: Array<[number, number]>, w = LARGEUR, h = HAUTEUR): Uint8Array {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dedans((x + 0.5) / w, (y + 0.5) / h, p)) m[y * w + x] = 1;
  return m;
}

export interface Analyse {
  /** part de l'image (hors masques) qui a changé, 0 à 1 */
  part: number;
  /** pour chaque zone active : la part de SES pixels qui a changé */
  parZone: Record<string, number>;
}
/**
 * Compare deux images de détection en tenant compte des zones : les masques ne comptent jamais ; chaque zone a sa part.
 * `px` : écart de gris au-delà duquel un pixel « a changé » (même règle que `changed` du module).
 */
export function analyser(a: Buffer, b: Buffer, zones: Zone[], px = 25, w = LARGEUR, h = HAUTEUR): Analyse {
  const n = Math.min(a.length, b.length, w * h);
  const actives = zones.filter((z) => z.actif);
  const ignore = new Uint8Array(w * h);
  for (const z of actives.filter((x) => x.genre === 'masque')) { const m = pixels(z.points, w, h); for (let i = 0; i < m.length; i++) if (m[i]) ignore[i] = 1; }
  const zs = actives.filter((x) => x.genre === 'zone').map((z) => ({ nom: z.nom, m: pixels(z.points, w, h), tot: 0, ch: 0 }));
  let tot = 0, ch = 0;
  for (let i = 0; i < n; i++) {
    if (ignore[i]) continue;
    const c = Math.abs(a[i] - b[i]) > px;
    tot++; if (c) ch++;
    for (const z of zs) if (z.m[i]) { z.tot++; if (c) z.ch++; }
  }
  return { part: tot ? ch / tot : 0, parZone: Object.fromEntries(zs.map((z) => [z.nom, z.tot ? z.ch / z.tot : 0])) };
}

/**
 * Le mouvement est-il retenu, et dans quelles zones ? Sans zone active : la part de toute l'image (hors masques) face au
 * seuil, comme avant. Avec des zones : seulement si au moins une zone dépasse le seuil ; on rend ces zones-là.
 */
export function retenu(an: Analyse, seuil: number): { oui: boolean; zones: string[]; part: number } {
  const noms = Object.keys(an.parZone);
  if (!noms.length) return { oui: an.part >= seuil, zones: [], part: an.part };
  const z = noms.filter((k) => an.parZone[k] >= seuil);
  return { oui: z.length > 0, zones: z, part: z.length ? Math.max(...z.map((k) => an.parZone[k])) : an.part };
}
