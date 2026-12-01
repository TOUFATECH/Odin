// Cerbère : des réseaux IPv4 (« 203.0.113.0/24 ») tenus comme des plages de nombres. Tout ce qui part au pare-feu est
// réécrit ici par Odin à partir de ces nombres : aucun texte venu d'une liste téléchargée n'atteint une commande.
// Pur : aucune lecture de fichier, aucun programme lancé.

/** Une plage d'adresses IPv4, bornes comprises (nombres de 0 à 2^32 - 1). */
export interface Plage { a: number; b: number }

/** Une adresse IPv4 écrite en quatre nombres (sans zéro en tête) en nombre, ou rien. */
export function ipNum(t: string): number | undefined {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(t ?? '').trim());
  if (!m) return undefined;
  let n = 0;
  for (let i = 1; i <= 4; i++) { const p = m[i]; if (p.length > 1 && p.startsWith('0')) return undefined; const v = Number(p); if (v > 255) return undefined; n = n * 256 + v; }
  return n;
}
export const numIp = (n: number): string => [Math.floor(n / 16777216) % 256, Math.floor(n / 65536) % 256, Math.floor(n / 256) % 256, n % 256].join('.');
const taille = (bits: number) => 2 ** (32 - bits);

/** « a.b.c.d/n » ou « a.b.c.d » en plage. Une adresse qui n'est pas le début de son réseau est ramenée au début. */
export function lireReseau(t: string): Plage | undefined {
  const [ip, bits0, ...reste] = String(t ?? '').trim().split('/');
  if (reste.length) return undefined;
  const n = ipNum(ip); if (n === undefined) return undefined;
  if (bits0 === undefined) return { a: n, b: n };
  if (!/^\d{1,2}$/.test(bits0)) return undefined;
  const bits = Number(bits0); if (bits > 32) return undefined;
  const a = n - (n % taille(bits));
  return { a, b: a + taille(bits) - 1 };
}

/** Une plage écrite pour le pare-feu : une adresse seule, ou « début-fin ». */
export const ecrirePlage = (p: Plage): string => (p.a === p.b ? numIp(p.a) : `${numIp(p.a)}-${numIp(p.b)}`);

/** Une plage découpée en réseaux « a.b.c.d/n » (pour l'affichage). */
export function enReseaux(p: Plage, max = 64): string[] {
  const out: string[] = []; let a = p.a;
  while (a <= p.b && out.length < max) {
    let bits = 32;
    while (bits > 0 && a % taille(bits - 1) === 0 && a + taille(bits - 1) - 1 <= p.b) bits--;
    out.push(`${numIp(a)}/${bits}`); a += taille(bits);
  }
  return out;
}

/** Les plages triées et réunies quand elles se touchent (une boucle : aucun étalement d'un grand tableau). */
export function fusionner(l: Plage[]): Plage[] {
  const t = l.slice().sort((x, y) => x.a - y.a || x.b - y.b), out: Plage[] = [];
  for (const p of t) { const d = out[out.length - 1]; if (d && p.a <= d.b + 1) { if (p.b > d.b) d.b = p.b; } else out.push({ a: p.a, b: p.b }); }
  return out;
}
/** Le nombre d'adresses couvertes. */
export function nombreAdresses(l: Plage[]): number { let n = 0; for (const p of l) n += p.b - p.a + 1; return n; }
export const contient = (p: Plage, n: number) => n >= p.a && n <= p.b;
export const chevauche = (p: Plage, q: Plage) => p.a <= q.b && q.a <= p.b;

// Les réseaux qui ne se bloquent jamais : la maison, la machine elle-même, l'opérateur, la multidiffusion. Écrits en
// nombres (premier nombre, deuxième nombre, longueur du préfixe).
const SPECIAUX: Array<[number, number, number, string]> = [
  [0, 0, 8, 'réseau réservé'], [10, 0, 8, 'réseau de la maison'], [100, 64, 10, 'réseau partagé de l\'opérateur (peut être le tien)'],
  [127, 0, 8, 'la machine elle-même'], [169, 254, 16, 'adresses locales automatiques'], [172, 16, 12, 'réseau de la maison'],
  [192, 168, 16, 'réseau de la maison'], [224, 0, 3, 'multidiffusion ou réservé'],
];
const PLAGES_SPECIALES = SPECIAUX.map(([x, y, bits, raison]) => { const a = x * 16777216 + y * 65536; return { p: { a, b: a + taille(bits) - 1 }, raison }; });
/** Pourquoi cette plage touche un réseau spécial (rien : elle n'en touche aucun). */
export function plageSpeciale(p: Plage): string | undefined { for (const s of PLAGES_SPECIALES) if (chevauche(p, s.p)) return s.raison; return undefined; }
/** Le plus grand réseau accepté dans une liste : /8 (une plage plus large que 16 777 216 adresses est écartée). */
export const PLUS_GRAND = taille(8);

/** Ce qui ne se bloque jamais, en plus des réseaux spéciaux : chaque entrée dit pourquoi. */
export interface Protege { p: Plage; raison: string }
/**
 * Trie des plages : celles qui peuvent entrer au pare-feu, et le compte de celles écartées, par raison.
 * Une plage qui contient (ou touche) une adresse protégée est écartée en entier : jamais se couper soi-même.
 * `largeurMax` : la largeur permise d'UN réseau tel qu'une liste téléchargée l'écrit (/8). Ce qui a déjà été trié
 * (la copie gardée) se relit sans cette limite ; réunir les réseaux se fait APRÈS le tri (`aEcrire`), jamais avant :
 * deux /8 voisins d'un même pays ne sont pas « trop larges », et une adresse protégée n'écarte que SON réseau.
 */
export function trier(l: Plage[], proteges: Protege[] = [], largeurMax = PLUS_GRAND): { gardees: Plage[]; ecartees: Record<string, number> } {
  const gardees: Plage[] = [], ecartees: Record<string, number> = {};
  const ecarter = (r: string) => { ecartees[r] = (ecartees[r] ?? 0) + 1; };
  for (const p of l) {
    if (!(Number.isInteger(p.a) && Number.isInteger(p.b) && p.a >= 0 && p.b <= 4294967295 && p.a <= p.b)) { ecarter('plage invalide'); continue; }
    if (p.b - p.a + 1 > largeurMax) { ecarter('réseau trop large (plus grand qu\'un /8)'); continue; }
    const sp = plageSpeciale(p); if (sp) { ecarter(sp); continue; }
    const pr = proteges.find((x) => chevauche(p, x.p)); if (pr) { ecarter(pr.raison); continue; }
    gardees.push(p);
  }
  return { gardees, ecartees };
}
/**
 * Ce qui part au pare-feu : trié (largeur déjà vérifiée au téléchargement), PUIS réuni. Vérifié une dernière fois :
 * aucune plage réunie ne touche un réseau spécial ni une adresse protégée (sinon : erreur, rien n'est écrit).
 */
export function aEcrire(l: Plage[], proteges: Protege[]): Plage[] {
  const f = fusionner(trier(l, proteges, Infinity).gardees);
  for (const p of f) if (plageSpeciale(p) || proteges.some((x) => chevauche(p, x.p))) throw new Error('une plage touche une adresse protégée : rien n\'est écrit');
  return f;
}
