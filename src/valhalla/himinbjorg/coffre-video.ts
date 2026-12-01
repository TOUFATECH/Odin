// Cyclope — les vidéos rangées CHIFFRÉES (l'enregistrement en continu).
// Une vidéo est rangée par blocs de 64 Kio, chacun chiffré à part (AES-256-GCM) : on peut en relire un morceau (avancer
// dans la vidéo, plages d'octets) sans tout déchiffrer, et jamais le clair n'est écrit sur le disque.
//   - Fichier : « CYS1 » + 16 octets tirés au hasard (l'en-tête), puis les blocs : [étiquette 16 o][bloc chiffré].
//   - Bloc n : vecteur = 8 premiers octets de l'en-tête aléatoire + n (4 octets) ; données liées = en-tête + n + « dernier ? ».
//     Le dernier bloc porte la marque « dernier » : un fichier coupé (ou rallongé, ou des blocs échangés) ne se relit pas.
//   - La clé des vidéos (32 octets tirés au hasard) est rangée dans le dossier de Cyclope, elle-même chiffrée avec la clé
//     de la machine (chiffrerChamp, comme le journal des événements). Une clé illisible n'est jamais remplacée : les
//     vidéos déjà rangées resteraient sinon perdues.
// La lecture dans la page passe par une référence SIGNÉE (signerRef / lireRef), donnée seulement par une action réservée
// au propriétaire et valable deux heures : un nom de fichier deviné ne suffit pas.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, fstatSync, ftruncateSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, utimesSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { chiffrerChamp, dechiffrerChamp } from '../../vault.ts';

export const MAGIE = Buffer.from('CYS1', 'ascii');
export const BLOC = 64 * 1024;
const TAG = 16, ENTETE = 4 + 16;
export const FICHIER_CLE = 'cle-videos.odc';

const cles = new Map<string, Buffer>();
/** La clé des vidéos de ce dossier de Cyclope (créée la première fois). Erreur si elle existe et ne se relit pas. */
export function cleVideos(home: string, dir: string): Buffer {
  const k = cles.get(dir); if (k) return k;
  const f = join(dir, FICHIER_CLE);
  if (existsSync(f)) {
    const b = Buffer.from(dechiffrerChamp(home, readFileSync(f, 'utf8').trim()), 'base64');
    if (b.length !== 32) throw new Error('clé des vidéos de Cyclope illisible');
    cles.set(dir, b); return b;
  }
  mkdirSync(dir, { recursive: true });
  const n = randomBytes(32);
  writeFileSync(f, chiffrerChamp(home, n.toString('base64')), { mode: 0o600, flag: 'wx' });
  cles.set(dir, n); return n;
}
/** (essais) oublie les clés gardées en mémoire. */
export function oublierClesVideos(): void { cles.clear(); }

const vecteur = (entete: Buffer, n: number) => { const v = Buffer.alloc(12); entete.copy(v, 0, 4, 12); v.writeUInt32BE(n, 8); return v; };
const lie = (entete: Buffer, n: number, dernier: boolean) => { const a = Buffer.alloc(ENTETE + 5); entete.copy(a, 0); a.writeUInt32BE(n, ENTETE); a[ENTETE + 4] = dernier ? 1 : 0; return a; };

/** Écrit une vidéo chiffrée, morceau par morceau ; `fermer` pose le dernier bloc. */
export class EcrivainChiffre {
  private fd: number; private entete: Buffer; private n = 0; private tampon: Buffer[] = []; private taille = 0; private ferme = false;
  /** octets clairs reçus */
  octets = 0;
  readonly fichier: string; private cle: Buffer;
  constructor(fichier: string, cle: Buffer) {
    this.fichier = fichier; this.cle = cle;
    this.entete = Buffer.concat([MAGIE, randomBytes(16)]);
    this.fd = openSync(fichier, 'wx', 0o600);
    writeSync(this.fd, this.entete);
  }
  private bloc(clair: Buffer, dernier: boolean): void {
    const c = createCipheriv('aes-256-gcm', this.cle, vecteur(this.entete, this.n));
    c.setAAD(lie(this.entete, this.n, dernier));
    const ct = Buffer.concat([c.update(clair), c.final()]);
    writeSync(this.fd, Buffer.concat([c.getAuthTag(), ct]));
    this.n++;
  }
  ecrire(b: Buffer): void {
    if (this.ferme) throw new Error('vidéo déjà fermée');
    this.octets += b.length; this.tampon.push(b); this.taille += b.length;
    while (this.taille >= BLOC) {
      const tout = Buffer.concat(this.tampon);
      // Un bloc plein n'est écrit que s'il en reste derrière : le dernier bloc garde toujours sa marque.
      if (tout.length === BLOC) { this.tampon = [tout]; break; }
      this.bloc(tout.subarray(0, BLOC), false);
      this.tampon = [tout.subarray(BLOC)]; this.taille = tout.length - BLOC;
    }
  }
  /** Pose le dernier bloc et ferme le fichier. */
  fermer(): void {
    if (this.ferme) return; this.ferme = true;
    try { this.bloc(Buffer.concat(this.tampon), true); } finally { closeSync(this.fd); }
  }
  /** Ferme sans poser le dernier bloc (le fichier sera réparé ou jeté). */
  abandonner(): void { if (this.ferme) return; this.ferme = true; try { closeSync(this.fd); } catch { /* déjà fermé */ } }
}

interface Forme { entete: Buffer; blocs: number; clair: number; dernierClair: number }
function forme(fd: number): Forme {
  const st = fstatSync(fd), entete = Buffer.alloc(ENTETE);
  if (st.size < ENTETE + TAG || readSync(fd, entete, 0, ENTETE, 0) !== ENTETE || !entete.subarray(0, 4).equals(MAGIE)) throw new Error('vidéo illisible');
  const reste = st.size - ENTETE, plein = BLOC + TAG, pleins = Math.floor(reste / plein), bout = reste % plein;
  if (bout > 0 && bout < TAG) throw new Error('vidéo coupée');
  const blocs = bout ? pleins + 1 : pleins, dernierClair = bout ? bout - TAG : BLOC;
  return { entete, blocs, clair: (blocs - 1) * BLOC + dernierClair, dernierClair };
}
function lireBloc(fd: number, f: Forme, cle: Buffer, n: number): Buffer {
  const dernier = n === f.blocs - 1, long = (dernier ? f.dernierClair : BLOC) + TAG, b = Buffer.alloc(long);
  if (readSync(fd, b, 0, long, ENTETE + n * (BLOC + TAG)) !== long) throw new Error('vidéo coupée');
  const d = createDecipheriv('aes-256-gcm', cle, vecteur(f.entete, n));
  d.setAAD(lie(f.entete, n, dernier)); d.setAuthTag(b.subarray(0, TAG));
  return Buffer.concat([d.update(b.subarray(TAG)), d.final()]);
}

/** Taille de la vidéo en clair (sans rien déchiffrer). */
export function tailleClaire(fichier: string): number {
  const fd = openSync(fichier, 'r'); try { return forme(fd).clair; } finally { closeSync(fd); }
}
/**
 * Les octets clairs de `debut` à `fin` (compris), bloc par bloc, sans jamais les écrire sur le disque. Le DERNIER bloc est
 * toujours vérifié d'abord (une vidéo coupée ou abîmée est refusée avant le premier octet rendu).
 */
export function* lirePlage(fichier: string, cle: Buffer, debut: number, fin: number): Generator<Buffer> {
  const fd = openSync(fichier, 'r');
  try {
    const f = forme(fd);
    if (f.blocs < 1) return;
    lireBloc(fd, f, cle, f.blocs - 1);
    const a = Math.max(0, debut), z = Math.min(fin, f.clair - 1);
    for (let n = Math.floor(a / BLOC); n <= Math.floor(z / BLOC) && z >= a; n++) {
      const b = lireBloc(fd, f, cle, n), o = n * BLOC;
      yield b.subarray(Math.max(0, a - o), Math.min(b.length, z - o + 1));
    }
  } finally { closeSync(fd); }
}
/**
 * Une vidéo restée sans dernier bloc (Odin arrêté net pendant l'enregistrement) : les blocs pleins sont gardés, un
 * dernier bloc vide est posé, puis le fichier prend son nom final. Rend le nombre d'octets clairs gardés (-1 : jetée).
 */
export function reparer(fichier: string, cle: Buffer, nomFinal: string): number {
  const fd = openSync(fichier, 'r+');
  let n: number, recopie: string | undefined;
  try {
    const st = fstatSync(fd), entete = Buffer.alloc(ENTETE);
    if (st.size < ENTETE || readSync(fd, entete, 0, ENTETE, 0) !== ENTETE || !entete.subarray(0, 4).equals(MAGIE)) return -1;
    n = Math.floor((st.size - ENTETE) / (BLOC + TAG));
    if ((st.size - ENTETE) % (BLOC + TAG) !== 0) {
      // Un bloc à moitié écrit (coupure de courant pendant l'écriture) a déjà servi le vecteur n : on ne le réemploie
      // jamais (AES-GCM ne le permet pas). La vidéo est alors recopiée sous un nouvel en-tête, bloc par bloc.
      recopie = `${nomFinal}.reparation`;
      n = recopier(fd, entete, n, cle, recopie);
    } else {
      ftruncateSync(fd, ENTETE + n * (BLOC + TAG));
      const c = createCipheriv('aes-256-gcm', cle, vecteur(entete, n)); c.setAAD(lie(entete, n, true));
      const ct = Buffer.concat([c.update(Buffer.alloc(0)), c.final()]);
      writeSync(fd, Buffer.concat([c.getAuthTag(), ct]), 0, TAG + ct.length, ENTETE + n * (BLOC + TAG));
    }
  } finally { closeSync(fd); }
  if (recopie) { renameSync(recopie, nomFinal); rmSync(fichier, { force: true }); }
  else renameSync(fichier, nomFinal);
  return n * BLOC;
}
/** Recopie les `n` blocs pleins d'une vidéo interrompue dans `vers` (nouvel en-tête, donc nouveaux vecteurs) ; rend le nombre de blocs gardés. */
function recopier(fd: number, entete: Buffer, n: number, cle: Buffer, vers: string): number {
  rmSync(vers, { force: true });
  const w = new EcrivainChiffre(vers, cle), f: Forme = { entete, blocs: n + 1, clair: 0, dernierClair: 0 };
  let k = 0;
  try {
    for (; k < n; k++) {
      let b: Buffer; try { b = lireBloc(fd, f, cle, k); } catch { break; } // un bloc abîmé : on garde ce qui précède
      w.ecrire(b);
    }
    w.fermer();
  } catch (x) { w.abandonner(); rmSync(vers, { force: true }); throw x; }
  return k;
}
/**
 * Chiffre un fichier vidéo clair (un clip de mouvement que l'outil vidéo vient d'écrire, ou un clip rangé en clair avant
 * le 01/12) dans `vers`, puis EFFACE le clair. Écrit d'abord sous un nom provisoire (« ….chiffrement »), renommé une fois
 * le dernier bloc posé : un arrêt net en plein milieu ne laisse jamais un fichier chiffré coupé sous le nom final. La
 * date du fichier est gardée (la garde des clips se compte sur elle). Rend la taille claire.
 */
export function chiffrerFichier(clair: string, vers: string, cle: Buffer): number {
  const st = statSync(clair), tmp = `${vers}.chiffrement`;
  rmSync(tmp, { force: true });
  const w = new EcrivainChiffre(tmp, cle), fd = openSync(clair, 'r'), b = Buffer.alloc(BLOC);
  try {
    for (;;) { const n = readSync(fd, b, 0, BLOC, null); if (!n) break; w.ecrire(Buffer.from(b.subarray(0, n))); }
    w.fermer();
  } catch (x) { w.abandonner(); rmSync(tmp, { force: true }); throw x; } finally { closeSync(fd); }
  utimesSync(tmp, st.atime, st.mtime);
  renameSync(tmp, vers);
  rmSync(clair, { force: true });
  return w.octets;
}
export const octetsSurDisque = (f: string) => { try { return statSync(f).size; } catch { return 0; } };

// ------------------------------------------------------------------ Références de lecture signées
/** Ce qu'une référence de lecture désigne. */
export interface RefLecture { k: 'seg' | 'clip' | 'photo'; cam: string; f: string; exp: number }
const SECRET_REF = randomBytes(32);
export const DUREE_REF = 2 * 3600_000;
const RE_CAM = /^[a-z0-9-]{1,60}$/;
const RE_F: Record<RefLecture['k'], RegExp> = { seg: /^\d{13}-\d{1,9}\.cys$/, clip: /^[0-9T-]{10,40}Z\.mp4(?:\.cys)?$/, photo: /^[a-z0-9-]{1,60}-[0-9T-]{10,40}Z\.jpg$/ };
/** Une référence ne porte que des noms vérifiés (aucun chemin, aucun « .. »). */
export const refValide = (r: Pick<RefLecture, 'k' | 'cam' | 'f'>): boolean => Boolean(RE_F[r.k]) && (r.k === 'photo' ? r.cam === '' : RE_CAM.test(r.cam)) && RE_F[r.k].test(r.f);
/** Signe une référence de lecture (valable deux heures, et seulement tant qu'Odin n'a pas redémarré). */
export function signerRef(r: Omit<RefLecture, 'exp'>, maintenant = Date.now()): string {
  if (!refValide(r)) throw new Error('référence de lecture invalide');
  const corps = Buffer.from(JSON.stringify({ k: r.k, cam: r.cam, f: r.f, exp: maintenant + DUREE_REF })).toString('base64url');
  return `${corps}.${createHmac('sha256', SECRET_REF).update(corps).digest('base64url')}`;
}
/** Relit une référence signée ; undefined si elle est fausse, abîmée ou expirée. */
export function lireRef(t: unknown, maintenant = Date.now()): RefLecture | undefined {
  if (typeof t !== 'string' || t.length > 600) return undefined;
  const [corps, sig, ...plus] = t.split('.'); if (!corps || !sig || plus.length) return undefined;
  const attendu = createHmac('sha256', SECRET_REF).update(corps).digest(), donne = Buffer.from(sig, 'base64url');
  if (donne.length !== attendu.length || !timingSafeEqual(donne, attendu)) return undefined;
  try {
    const r = JSON.parse(Buffer.from(corps, 'base64url').toString('utf8')) as RefLecture;
    if (!r || typeof r !== 'object' || typeof r.k !== 'string' || typeof r.cam !== 'string' || typeof r.f !== 'string' || !Number.isFinite(r.exp) || r.exp < maintenant) return undefined;
    return refValide(r) ? { k: r.k, cam: r.cam, f: r.f, exp: r.exp } : undefined;
  } catch { return undefined; }
}
