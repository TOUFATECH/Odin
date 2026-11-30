// La famille « medias » des widgets, la part de Vénus (maquette validée « Accueil », lot 52 : les cartes « vnew »,
// « freyja » et « vplayers ») :
// - « Nouveautés » : les derniers films et séries arrivés dans sa bibliothèque de Vénus (sa réponse du 30/11 : « Films
//   et séries arrivés, sous le nom « Nouveautés » »), avec leurs vraies affiches (celles que Vénus garde chez Odin :
//   jamais une adresse extérieure, jamais un dessin à la place), et combien sont arrivés ces sept derniers jours.
//   « Arrivé » : la date de son fichier, celle que Vénus montre déjà (« Ajoutés récemment ») ; une série : UNE tuile,
//   à la date de son épisode arrivé le plus récemment. Un appui ouvre la fiche du titre dans Vénus (sa réponse du 30/11 :
//   « Ouvre la fiche du film ») : le titre porte pour cela son identifiant dans Vénus, rien d'autre.
// - « En cours sur Vénus » : le film ou l'épisode qu'il a commencé et pas fini, le plus récemment regardé, d'après la
//   reprise de son profil (la même règle que la page de Vénus). Ce n'est pas « ce qui passe en ce moment » : Odin ne le
//   sait pas ; la carte dit quand il l'a regardé.
// - « Lecteurs vidéo » : qui regarde quoi, sur quel écran. Odin ne le sait pas encore (les écrans passent par la box ou
//   par le serveur Vénus à part) : `source_absente`, toujours, jamais un écran ni une personne inventés.
// Les trois : au propriétaire seul, sur son accueil seul. Vénus est à lui seul (sa page refuse un membre : routes.ts) et
// fait partie de la vie privée ; un membre, une tablette, l'écran de la maison, une clé d'accès, sans session : refusés
// AVANT toute lecture (index.ts, droitDeVoir ; la route des widgets), et la lecture le redit. Seul son profil
// (« moi ») est lu : jamais celui d'un autre, jamais l'historique (chiffré). Rien n'est écrit ; aucune lecture ne
// lance rien (ni analyse, ni vignette, ni fiche, ni lecteur). Un titre ou une affiche ne sort jamais d'Odin.
import type { MagasinVenus } from '../venus/base.ts';
import { catalogue, PROFIL_PROPRIETAIRE, type TitreVenus } from '../venus/app/appli.ts';
import type { EtatWidget, Lecteur, SorteWidget, TitreVenusVu, VenusVue } from './sorte.ts';

/** Les titres servis au plus par « Nouveautés » ; `total` et `semaine` disent le reste. */
export const FILMS_SERVIS = 16;
/** « Cette semaine » : les sept derniers jours. */
export const SEMAINE_MS = 7 * 24 * 3600_000;
const NOM_MAX = 200;

/**
 * Une affiche que la page peut montrer : une adresse d'Odin, celles que Vénus sert à son propriétaire (une image gardée,
 * ou la vignette d'un fichier). Toute autre (une adresse extérieure, data:, un chemin de fichier) : rien.
 */
// La vignette : `/venus/vignette/` suivi de l'identifiant encodé d'un film ou d'une série (« film%3A… », « serie%3A… » :
// appli.ts, afficheUrl ; un identifiant a la forme de idTitre). Jamais « .. » ni « %2e%2e », qui remonteraient d'un cran
// dans les adresses d'Odin, ni un autre signe encodé.
export const afficheLocale = (u: unknown): string | undefined =>
  typeof u === 'string' && (/^\/venus\/api\/image\/[a-f0-9]{32}$/.test(u) || /^\/venus\/vignette\/(?:film|serie)%3A[A-Za-z0-9_.-]{1,190}$/.test(u)) ? u : undefined;
/**
 * L'identifiant d'un film ou d'une série de Vénus, tel que sa page l'ouvre (« #/titre/<id> ») : « film:… » ou « serie:… »,
 * des lettres latines, des chiffres, « _ », « . », « - » (bibliotheque.ts, slug). Tout autre : rien (l'appui ouvre
 * alors Vénus, sans titre).
 */
export const idTitre = (x: unknown): string | undefined => (typeof x === 'string' && /^(?:film|serie):[A-Za-z0-9_.-]{1,190}$/.test(x) && !/\.\./.test(x) ? x : undefined);
// Un titre : sans caractère de commande ni de sens d'écriture forcé (un nom de fichier qui retournerait la ligne, ou
// l'info-bulle, autour de lui) ; la page l'isole déjà dans son sens (dir=auto).
const texte = (x: unknown): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, NOM_MAX) : '');
const entier = (x: unknown): number | undefined => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : undefined);
const duree = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.round(x) : undefined);
const instant = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);

/**
 * La bibliothèque de Vénus pour les widgets, vue par le profil du propriétaire : son catalogue (le même que sa page),
 * réduit à ce que les widgets montrent. Lecture seule. Pur, sauf la lecture du magasin.
 */
export function lectureVenus(mag: MagasinVenus): VenusVue {
  const titres: TitreVenusVu[] = [];
  for (const t of catalogue(mag, PROFIL_PROPRIETAIRE) as TitreVenus[]) {
    if (t.type !== 'movie' && t.type !== 'show') continue; // les clips ne sont ni des films ni des séries
    const sorte = t.type === 'show' ? 'serie' : 'film', affiche = afficheLocale(t.poster), id = idTitre(t.id);
    let suite: TitreVenusVu['suite'];
    if (t.play) {
      // La durée de ce qui est à lire : celle notée par la reprise, sinon celle du fichier.
      const r = mag.get('reprise', `${PROFIL_PROPRIETAIRE}:${t.play.id}`), e = sorte === 'serie' ? mag.get('episodes', t.play.id) : undefined;
      const d = duree(Number(r?.data.duree_s)) ?? (sorte === 'serie' ? duree(Number(e?.data.duree)) : duree(t.progress?.duration) ?? (t.runtime ? t.runtime * 60 : undefined));
      suite = { ...(entier(t.play.season) ? { saison: t.play.season } : {}), ...(entier(t.play.episode) ? { episode: t.play.episode } : {}), position: Math.max(0, Math.round(Number(t.play.position) || 0)), ...(d ? { duree: d } : {}) };
    }
    titres.push({ sorte, ...(id ? { id } : {}), titre: texte(t.title), ...(entier(t.year) ? { annee: t.year } : {}), arrive: instant(t.added), regarde: instant(t.played), ...(affiche ? { affiche } : {}), enCours: t.status === 'progress', ...(suite ? { suite } : {}) });
  }
  return { titres };
}

/**
 * La même lecture, gardée tant que rien n'a bougé dans Vénus. L'accueil redemande ses widgets chaque minute et à chaque
 * page : le catalogue regarde sur le disque chaque fichier vidéo et chaque image (statSync, existsSync, synchrones), ce
 * qui, sur une grande bibliothèque ou un disque lent, bloquerait Odin chaque minute. Gardée : tant que les titres, les
 * épisodes, les fichiers, les reprises et les images de Vénus n'ont ni changé de nombre ni de date (lu en mémoire), et
 * au plus `GARDE_MS`. Un seul lecteur possible (le profil du propriétaire : medias-venus.ts ne lit que pour lui), donc
 * rien n'est mêlé entre deux personnes ; une garde par magasin.
 */
export const GARDE_MS = 10 * 60_000;
const gardes = new WeakMap<MagasinVenus, { sig: string; at: number; vue: VenusVue }>();
const signature = (mag: MagasinVenus): string => (['oeuvres', 'episodes', 'fichiers', 'reprise', 'images'] as const)
  .map((c) => { let n = 0, m = 0; for (const e of mag.liste(c)) { n++; if (e.maj > m) m = e.maj; } return `${n}.${m}`; }).join('|');
export function lectureVenusGardee(mag: MagasinVenus, maintenant: number = Date.now()): VenusVue {
  const sig = signature(mag), g = gardes.get(mag);
  if (g && g.sig === sig && maintenant >= g.at && maintenant - g.at < GARDE_MS) return g.vue;
  const vue = lectureVenus(mag); gardes.set(mag, { sig, at: maintenant, vue }); return vue;
}

/** Lui seul, sur son accueil : redit au moment de lire, même si une règle d'au-dessus changeait. */
const seulLui = (l: Lecteur): EtatWidget | undefined => (l?.qui === 'proprietaire' && l.ecran === 'accueil' ? undefined : { etat: 'refuse', raison: 'proprietaire_seul' });
/** Le libellé choisi par la personne : 40 signes. */
const etiquette: NonNullable<SorteWidget['nettoyer']> = (o, out, t) => { if (o.label) out.label = t.str(o.label, 40); return true; };
const objet = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? x as Record<string, unknown> : {});
/** Les titres lus, relus sans confiance (une source qui se trompe ne fait rien dire de faux). */
const titresLus = (v: unknown): TitreVenusVu[] => (Array.isArray(objet(v).titres) ? objet(v).titres as unknown[] : []).map(objet)
  .filter((x) => (x.sorte === 'film' || x.sorte === 'serie') && texte(x.titre))
  .map((x) => ({ ...(x as unknown as TitreVenusVu), id: idTitre(x.id), titre: texte(x.titre), arrive: instant(x.arrive), regarde: instant(x.regarde), affiche: afficheLocale(x.affiche) }));

export const SORTES_MEDIAS_VENUS = [
  {
    // « Nouveautés » (la maquette : « vnew », 8 × 4, 4 × 3 au moins), l'appli Vénus : films et séries. L'identifiant de
    // sorte reste « venus_nouveaux » (celui de la maquette et des fenêtres déjà rangées).
    id: 'venus_nouveaux', famille: 'medias', applis: ['freyja'], taille: { mini: [4, 3], r: 4 }, styles: ['defile'], posable: true, jamaisALaMaison: true,
    nettoyer: etiquette,
    lire: async (_w, src, l): Promise<EtatWidget> => {
      const non = seulLui(l); if (non) return non;
      if (!src.venus) return { etat: 'source_absente', raison: 'pas_encore_lu' };
      const v = src.venus(); if (!v) return { etat: 'source_absente', raison: 'appli_absente' };
      const maint = src.maintenant();
      const arrives = titresLus(v).filter((x) => x.arrive > 0).sort((a, b) => b.arrive - a.arrive);
      if (!arrives.length) return { etat: 'vide', raison: 'aucun_titre' };
      const semaine = arrives.filter((x) => x.arrive <= maint && maint - x.arrive < SEMAINE_MS).length;
      return { etat: 'ok', at: maint, donnee: { total: arrives.length, semaine, titres: arrives.slice(0, FILMS_SERVIS).map((x) => ({ sorte: x.sorte, ...(x.id ? { id: x.id } : {}), titre: x.titre, ...(entier(x.annee) ? { annee: x.annee } : {}), arrive: x.arrive, ...(x.affiche ? { affiche: x.affiche } : {}) })) } };
    },
  },
  {
    // « En cours sur Vénus » (la maquette : « freyja », 4 × 2, 3 × 2 au moins).
    id: 'venus_en_cours', famille: 'medias', applis: ['freyja'], taille: { mini: [3, 2], r: 2 }, styles: ['simple'], posable: true, jamaisALaMaison: true,
    nettoyer: etiquette,
    lire: async (_w, src, l): Promise<EtatWidget> => {
      const non = seulLui(l); if (non) return non;
      if (!src.venus) return { etat: 'source_absente', raison: 'pas_encore_lu' };
      const v = src.venus(); if (!v) return { etat: 'source_absente', raison: 'appli_absente' };
      const commences = titresLus(v).filter((x) => x.enCours === true && x.regarde > 0).sort((a, b) => b.regarde - a.regarde);
      const t = commences[0];
      if (!t) return { etat: 'vide', raison: 'rien_en_cours' };
      const s = objet(t.suite), position = Math.max(0, Math.round(Number(s.position) || 0)), d = duree(s.duree);
      return { etat: 'ok', at: src.maintenant(), donnee: {
        ...(t.id ? { id: t.id } : {}), titre: t.titre, sorte: t.sorte, ...(entier(t.annee) ? { annee: t.annee } : {}), regarde: t.regarde, ...(t.affiche ? { affiche: t.affiche } : {}),
        ...(t.sorte === 'serie' && entier(s.saison) && entier(s.episode) ? { saison: s.saison, episode: s.episode } : {}),
        // Où il en est : seulement s'il est au milieu (une position sans durée, ou au-delà, ne fait pas de barre).
        ...(d && position > 0 && position < d ? { position, duree: d } : {}),
        autres: commences.length - 1,
      } };
    },
  },
  {
    // « Lecteurs vidéo » (la maquette : « vplayers », 4 × 4, 3 × 2 au moins) : Odin ne voit pas encore ses écrans.
    id: 'venus_lecteurs', famille: 'medias', applis: ['freyja'], taille: { mini: [3, 2], r: 4 }, styles: ['liste'], posable: true, jamaisALaMaison: true,
    nettoyer: etiquette,
    lire: async (_w, _src, l): Promise<EtatWidget> => seulLui(l) ?? { etat: 'source_absente', raison: 'ecrans_pas_lus' },
  },
] as const satisfies readonly SorteWidget[];
