// Les widgets de Vénus de l'accueil (maquette validée « Accueil », lot 52 : « Nouveautés », « En cours sur Vénus »,
// « Lecteurs vidéo ») : la part de Vénus de la famille « medias » (src/valhalla/widgets/medias-venus.ts,
// src/web/pages/widgets-medias-venus.js).
// - « Nouveautés » (ses réponses du 30/11) : les derniers films et séries arrivés (une série : une tuile), avec leurs
//   vraies affiches (une adresse d'Odin, jamais une adresse extérieure), et combien sont arrivés ces sept derniers
//   jours ; un appui ouvre la fiche du titre dans Vénus (pages/venus.js la vérifie d'abord auprès de Vénus).
// - « En cours sur Vénus » : le film ou l'épisode commencé et pas fini, le plus récemment regardé, d'après la reprise de
//   SON profil ; jamais celle d'un autre profil.
// - « Lecteurs vidéo » : Odin ne voit pas encore ses écrans : « source_absente », jamais un écran inventé.
// - Au propriétaire seul : un membre (même avec tous les droits), une tablette, l'écran de la maison (lui compris), une
//   clé d'accès, sans session : refusés sans un titre, et la bibliothèque n'est même pas lue.
// Un vrai magasin de Vénus dans un dossier temporaire ; aucun fichier média, aucun outil lancé.

import assert from 'node:assert/strict';
import fs, { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import vm from 'node:vm';
import type { Widget } from '../src/valhalla/modules/gladsheim.ts';
import { MagasinVenus, magasinVenus } from '../src/valhalla/venus/base.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { admiseALaMaison, copiable, donneeWidget, publicDe, sorteDe, type EtatWidget, type Lecteur, type SourceWidget } from '../src/valhalla/widgets/index.ts';
import { afficheLocale, GARDE_MS, idTitre, lectureVenus, lectureVenusGardee, SEMAINE_MS } from '../src/valhalla/widgets/medias-venus.ts';
import type { VenusVue } from '../src/valhalla/widgets/sorte.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const lire = (f: string) => { try { return readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'); } catch { return ''; } };
const RENDU = lire('src/web/pages/widgets-rendu.js'), VENUS = lire('src/web/pages/widgets-medias-venus.js'), GRILLE = lire('src/web/pages/accueil-grille.js'), PAGE_VENUS = lire('src/web/pages/venus.js');
const MAINT = 1_800_000_000_000, H = 3600_000, J = 24 * H;
const KINDS = ['venus_nouveaux', 'venus_en_cours', 'venus_lecteurs'] as const;
const W = (kind: string): Widget => ({ id: 'c5200000', kind, w: 1, c: 4, r: 2 }) as unknown as Widget;
const LUI: Lecteur = { qui: 'proprietaire', ecran: 'accueil' };
type Etat = EtatWidget & { raison?: string; donnee?: Record<string, any> };
const etat = async (kind: string, l: Lecteur, src: SourceWidget) => (await donneeWidget(W(kind), l, src)) as Etat;

/** Une source qui ne connaît que Vénus (et compte ses lectures). */
function source(vue: VenusVue | undefined, o: { venus?: boolean } = {}) {
  const n = { lu: 0 };
  const src = {
    appli: (id: string) => (id === 'freyja' ? { id, name: 'Vénus', family: 'Maison' } : undefined),
    vue: async () => null, action: () => undefined, meteo: async () => undefined,
    lieu: () => ({ choisi: true, nom: '', fuseau: 'UTC', heure12: false }), maintenant: () => MAINT,
    ...(o.venus === false ? {} : { venus: () => { n.lu++; return vue; } }),
  } as SourceWidget;
  return { src, n };
}

// ------------------------------------------------------------------ un vrai magasin de Vénus

const dossiers: string[] = [];
after(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
/** Une bibliothèque d'essai : trois films, une série ; une affiche gardée ; des reprises pour « moi » et pour un autre profil. */
function bibliothequeEssai(): { mag: MagasinVenus; dossier: string } {
  const home = mkdtempSync(join(tmpdir(), 'widgets-venus-')); dossiers.push(home);
  const mag = new MagasinVenus(home, join(home, 'freyja'));
  const image = join(home, 'affiche-a.jpg'); writeFileSync(image, 'pas une vraie image');
  const fichier = (chemin: string, mtime: number) => mag.poser('fichiers', chemin.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(-199), { chemin, mtime });
  mag.poser('oeuvres', 'film:film-a', { type: 'film', titre: 'Film A', annee: 2026, fichier: '/essai/film-a.mkv', duree: 6000, affiche: image });
  mag.poser('oeuvres', 'film:film-b', { type: 'film', titre: 'Film B', fichier: '/essai/film-b.mkv', duree: 5400 });
  mag.poser('oeuvres', 'film:film-c', { type: 'film', titre: 'Film C', fichier: '/essai/film-c.mkv', duree: 3000 });
  mag.poser('oeuvres', 'serie:serie-s', { type: 'serie', titre: 'Série S' });
  for (const e of [1, 2, 3]) mag.poser('episodes', `serie:serie-s:s01e0${e}`, { oeuvre_id: 'serie:serie-s', saison: 1, episode: e, fichier: `/essai/s01e0${e}.mkv`, duree: 2820 });
  fichier('/essai/film-a.mkv', MAINT - 2 * J); fichier('/essai/film-b.mkv', MAINT - 20 * J); fichier('/essai/film-c.mkv', MAINT - 3 * H);
  for (const e of [1, 2, 3]) fichier(`/essai/s01e0${e}.mkv`, MAINT - 40 * J);
  // Les siennes : Film C à moitié (il y a 5 h) ; l'épisode 2 de la série commencé (il y a 1 h) ; Film B vu en entier.
  mag.poser('reprise', 'moi:film:film-c', { profil: 'moi', cible_id: 'film:film-c', type: 'video', position_s: 1500, duree_s: 3000, maj: MAINT - 5 * H });
  mag.poser('reprise', 'moi:serie:serie-s:s01e01', { profil: 'moi', cible_id: 'serie:serie-s:s01e01', type: 'video', position_s: 2820, duree_s: 2820, maj: MAINT - 2 * H });
  mag.poser('reprise', 'moi:serie:serie-s:s01e02', { profil: 'moi', cible_id: 'serie:serie-s:s01e02', type: 'video', position_s: 1080, duree_s: 2820, maj: MAINT - H });
  mag.poser('reprise', 'moi:film:film-b', { profil: 'moi', cible_id: 'film:film-b', type: 'video', position_s: 5400, duree_s: 5400, maj: MAINT - 30 * H });
  // Celle d'un autre profil, plus récente : jamais lue pour lui.
  mag.poser('reprise', 'autre:film:film-a', { profil: 'autre', cible_id: 'film:film-a', type: 'video', position_s: 600, duree_s: 6000, maj: MAINT - 60_000 });
  return { mag, dossier: home };
}

test('les sortes : famille « medias », tailles de la maquette, posables, propriétaire seul, jamais sur l\'écran de la maison', () => {
  const tailles = { venus_nouveaux: [[4, 3], 4], venus_en_cours: [[3, 2], 2], venus_lecteurs: [[3, 2], 4] };
  for (const k of KINDS) {
    const s = sorteDe(k)!;
    assert.deepEqual([s.famille, s.posable, s.jamaisALaMaison, publicDe(s), s.applis], ['medias', true, true, 'proprietaire', ['freyja']], k);
    assert.deepEqual([[...s.taille.mini], s.taille.r], tailles[k], `${k} : la taille`);
    assert.equal(admiseALaMaison(k), false, `${k} : jamais à la maison`); assert.equal(copiable(k), false, `${k} : jamais copiée vers la maison`);
  }
});

test('la lecture de Vénus : son profil seulement, des affiches d\'Odin, aucun chemin de fichier ; rien n\'est écrit', () => {
  const { mag, dossier } = bibliothequeEssai();
  const avant = JSON.stringify(mag.liste('reprise'));
  const v = lectureVenus(mag), t = (x: string) => v.titres.find((y) => y.titre === x)!;
  assert.deepEqual(v.titres.map((x) => x.titre).sort(), ['Film A', 'Film B', 'Film C', 'Série S']);
  assert.match(t('Film A').affiche ?? '', /^\/venus\/vignette\/film%3A/, 'l\'affiche : une adresse d\'Odin');
  assert.deepEqual(v.titres.map((x) => x.id).sort(), ['film:film-a', 'film:film-b', 'film:film-c', 'serie:serie-s'], 'chaque titre porte son identifiant de Vénus');
  assert.equal(t('Film A').enCours, false, 'la reprise d\'un autre profil n\'est pas la sienne');
  assert.deepEqual([t('Film C').enCours, t('Film C').suite], [true, { position: 1500, duree: 3000 }]);
  assert.deepEqual([t('Série S').enCours, t('Série S').suite], [true, { saison: 1, episode: 2, position: 1080, duree: 2820 }]);
  assert.equal(t('Film B').enCours, false, 'vu en entier : pas en cours');
  assert.equal(t('Film A').arrive, MAINT - 2 * J, 'l\'arrivée : la date de son fichier');
  const brut = JSON.stringify(v);
  assert.ok(!brut.includes(dossier) && !brut.includes('/essai/') && !brut.includes('autre'), 'ni chemin, ni autre profil');
  assert.equal(JSON.stringify(mag.liste('reprise')), avant, 'rien n\'est écrit');
});

test('« Nouveautés » : films et séries, les plus récents d\'abord, une tuile par série, avec affiche et identifiant ; combien cette semaine', async () => {
  const { mag } = bibliothequeEssai(), { src, n } = source(lectureVenus(mag));
  const e = await etat('venus_nouveaux', LUI, src);
  assert.equal(e.etat, 'ok', JSON.stringify(e));
  assert.deepEqual(e.donnee!.titres.map((x: any) => [x.titre, x.sorte, x.id]), [['Film C', 'film', 'film:film-c'], ['Film A', 'film', 'film:film-a'], ['Film B', 'film', 'film:film-b'], ['Série S', 'serie', 'serie:serie-s']]);
  assert.equal(e.donnee!.titres[3].arrive, MAINT - 40 * J, 'une série : la date de son épisode arrivé le plus récemment, une seule tuile');
  assert.deepEqual([e.donnee!.total, e.donnee!.semaine], [4, 2], 'Film C (3 h) et Film A (2 jours) : cette semaine ; Film B (20 jours), Série S (40 jours) : non');
  assert.match(e.donnee!.titres[1].affiche, /^\/venus\/vignette\//); assert.equal('affiche' in e.donnee!.titres[0], false, 'sans affiche : rien d\'inventé');
  assert.equal(e.donnee!.titres[1].annee, 2026);
  assert.equal(n.lu, 1);
  // Un épisode de plus arrivé hier : la série remonte, toujours une seule tuile, et compte dans la semaine.
  mag.poser('episodes', 'serie:serie-s:s01e04', { oeuvre_id: 'serie:serie-s', saison: 1, episode: 4, fichier: '/essai/s01e04.mkv', duree: 2820 });
  mag.poser('fichiers', '_essai_s01e04.mkv', { chemin: '/essai/s01e04.mkv', mtime: MAINT - J });
  const e2 = await etat('venus_nouveaux', LUI, source(lectureVenus(mag)).src);
  assert.deepEqual(e2.donnee!.titres.map((x: any) => x.titre), ['Film C', 'Série S', 'Film A', 'Film B']);
  assert.deepEqual([e2.donnee!.total, e2.donnee!.semaine], [4, 3]);
});

test('« En cours sur Vénus » : le plus récemment regardé, saison et épisode, où il en est ; pas celui d\'un autre profil', async () => {
  const { mag } = bibliothequeEssai(), { src } = source(lectureVenus(mag));
  const e = await etat('venus_en_cours', LUI, src);
  assert.equal(e.etat, 'ok', JSON.stringify(e));
  assert.deepEqual(e.donnee, { id: 'serie:serie-s', titre: 'Série S', sorte: 'serie', regarde: MAINT - H, saison: 1, episode: 2, position: 1080, duree: 2820, autres: 1 });
});

test('les états calmes et les absences : aucun film, rien de commencé, Vénus coupée, une source qui ne sait pas lire', async () => {
  assert.deepEqual(await etat('venus_nouveaux', LUI, source({ titres: [] }).src), { etat: 'vide', raison: 'aucun_titre' });
  assert.deepEqual(await etat('venus_en_cours', LUI, source({ titres: [{ sorte: 'film', titre: 'Film X', arrive: MAINT, regarde: 0, enCours: false }] }).src), { etat: 'vide', raison: 'rien_en_cours' });
  for (const k of KINDS.slice(0, 2)) {
    assert.deepEqual(await etat(k, LUI, source(undefined).src), { etat: 'source_absente', raison: 'appli_absente' }, k);
    assert.deepEqual(await etat(k, LUI, source(undefined, { venus: false }).src), { etat: 'source_absente', raison: 'pas_encore_lu' }, k);
  }
  // « Lecteurs vidéo » : Odin ne voit pas ses écrans, et ne lit rien pour le dire.
  const l = source({ titres: [] });
  assert.deepEqual(await etat('venus_lecteurs', LUI, l.src), { etat: 'source_absente', raison: 'ecrans_pas_lus' });
  assert.equal(l.n.lu, 0);
  // Une position sans durée, ou au-delà de la durée : pas de barre.
  for (const suite of [{ position: 50 }, { position: 9000, duree: 3000 }, { position: 0, duree: 3000 }]) {
    const e = await etat('venus_en_cours', LUI, source({ titres: [{ sorte: 'film', titre: 'Film X', arrive: MAINT, regarde: MAINT - H, enCours: true, suite }] }).src);
    assert.equal('position' in e.donnee! || 'duree' in e.donnee!, false, JSON.stringify(suite));
  }
});

test('une affiche extérieure, data: ou un chemin de fichier n\'est jamais servie ; un titre piégé reste du texte borné', async () => {
  // Relecture : « .. » et « %2e%2e » remontaient à /venus/ (une adresse d'Odin qui n'est pas une image) ; une vignette
  // est désormais celle d'un film ou d'une série (« film%3A… », « serie%3A… »).
  const refusees = ['https://example.org/a.jpg', '//example.org/a.jpg', '\\\\example.org\\a.jpg', '/\\example.org/a.jpg', 'data:image/png;base64,AAAA', '/home/x/a.jpg',
    '/venus/api/image/../../x', '/venus/vignette/a b', 'javascript:alert(1)', 'JAVASCRIPT:alert(1)', ' /venus/api/image/0123456789abcdef0123456789abcdef',
    '/VENUS/api/image/0123456789abcdef0123456789abcdef', '/venus/api/image/0123456789ABCDEF0123456789ABCDEF', '/venus/vignette/..', '/venus/vignette/%2e%2e', '/venus/vignette/.',
    '/venus/vignette/film%3Aa%2F..%2F..', '/venus/vignette/film:a', 'http://192.0.2.1/venus/api/image/0123456789abcdef0123456789abcdef', '/venus/vignette/film%3Aa\n'];
  for (const u of refusees) assert.equal(afficheLocale(u), undefined, u);
  assert.equal(afficheLocale('/venus/api/image/0123456789abcdef0123456789abcdef'), '/venus/api/image/0123456789abcdef0123456789abcdef');
  assert.equal(afficheLocale('/venus/vignette/serie%3Au--0a1b'), '/venus/vignette/serie%3Au--0a1b');
  // L'identifiant d'un titre : « film:… » ou « serie:… », rien d'autre.
  for (const x of ['film:a', 'serie:u--0123abcd', 'film:titre-2026']) assert.equal(idTitre(x), x, x);
  for (const x of ['', 'clip:a', 'album:a', 'film:', 'film:../x', 'film:a/b', 'film:a b', 'film:a%2Fb', 'film:a?x', 'film:a#b', 'FILM:a', 'film:<b>', 3, null]) assert.equal(idTitre(x), undefined, String(x));
  const piege = `<img src=x onerror=alert(1)>${'x'.repeat(400)}`;
  const { src } = source({ titres: [
    { sorte: 'film', id: 'film:../../x', titre: piege, arrive: MAINT - H, regarde: MAINT - H, enCours: true, affiche: 'https://example.org/a.jpg' },
    { sorte: 'film', titre: 'Film Y', arrive: MAINT - 2 * H, regarde: 0, enCours: false, affiche: 'data:image/png;base64,AAAA' },
  ] });
  const e = await etat('venus_nouveaux', LUI, src), c = await etat('venus_en_cours', LUI, src), brut = JSON.stringify([e, c]);
  assert.doesNotMatch(brut, /example\.org|data:image|\.\.\//);
  assert.equal(e.donnee!.titres[0].titre.length, 200, 'borné');
  assert.equal('id' in e.donnee!.titres[0] || 'id' in c.donnee!, false, 'un identifiant piégé n\'est pas servi');
  // Relecture : un caractère qui force le sens d'écriture (ou de commande) n'est pas servi ; les écritures restent.
  const bidi = await etat('venus_nouveaux', LUI, source({ titres: [{ sorte: 'serie', titre: 'تجربة \u202eevil\u202c עברית\u2066x\u2069\u0007 漢字', arrive: MAINT - H, regarde: 0, enCours: false }] }).src);
  assert.equal(bidi.donnee!.titres[0].titre, 'تجربة evil עבריתx 漢字');
});

test('qui voit quoi : un membre (même avec tous les droits), une tablette, l\'écran de la maison (lui compris) : refusés AVANT la lecture', async () => {
  const { mag } = bibliothequeEssai(), { src, n } = source(lectureVenus(mag));
  const tous: Lecteur[] = [
    { qui: 'membre', ecran: 'accueil', peutLire: () => true },
    { qui: 'membre', ecran: 'accueil', peutLire: () => true, ouverts: new Set(KINDS.map(() => 'c5200000@freyja')) },
    { qui: 'maison', ecran: 'maison' }, { qui: 'proprietaire', ecran: 'maison' },
  ];
  for (const l of tous) for (const k of KINDS) {
    const e = await etat(k, l, src);
    assert.equal(e.etat, 'refuse', `${k} pour ${l.qui} sur ${l.ecran}`); assert.equal(e.donnee, undefined);
  }
  assert.equal(n.lu, 0, 'la bibliothèque n\'a pas été lue');
});

test('relecture : la lecture de Vénus est gardée tant que rien n\'a bougé (le disque n\'est pas relu chaque minute)', () => {
  const { mag } = bibliothequeEssai();
  // Compte ce que la lecture demande au disque (statSync, existsSync : synchrones, sur chaque fichier vidéo et image).
  const vrai = { statSync: fs.statSync, existsSync: fs.existsSync }, n = { disque: 0 }, f = fs as unknown as Record<string, unknown>;
  const compter = () => { f.statSync = (...a: unknown[]) => { n.disque++; return (vrai.statSync as (...x: unknown[]) => unknown)(...a); }; f.existsSync = (p: fs.PathLike) => { n.disque++; return vrai.existsSync(p); }; syncBuiltinESMExports(); };
  const rendre = () => { Object.assign(f, vrai); syncBuiltinESMExports(); };
  compter();
  try {
    lectureVenus(mag); const une = n.disque; assert.ok(une > 0, 'la lecture regarde le disque');
    lectureVenus(mag); assert.equal(n.disque, 2 * une, 'sans garde : tout est relu à chaque demande');
    n.disque = 0;
    const a = lectureVenusGardee(mag, MAINT), b = lectureVenusGardee(mag, MAINT + 60_000);
    assert.equal(n.disque, une, 'gardée : une seule lecture du disque pour deux demandes');
    assert.equal(a, b);
    // Une reprise qui bouge : relue aussitôt (« En cours » suit ce qu'il regarde).
    mag.poser('reprise', 'moi:film:film-a', { profil: 'moi', cible_id: 'film:film-a', type: 'video', position_s: 900, duree_s: 6000, maj: MAINT });
    const c = lectureVenusGardee(mag, MAINT + 61_000);
    assert.notEqual(c, b); assert.equal(c.titres.find((x) => x.titre === 'Film A')!.enCours, true);
    // Rien n'a bougé, mais la garde a passé son temps : relue.
    assert.notEqual(lectureVenusGardee(mag, MAINT + 61_000 + GARDE_MS), c);
    // Un autre magasin (une autre bibliothèque) : jamais la garde d'un autre.
    assert.notEqual(lectureVenusGardee(bibliothequeEssai().mag, MAINT + 61_000), c);
  } finally { rendre(); }
});

test('relecture : la page de Vénus ouvre la fiche demandée par l\'accueil seulement pour un identifiant de titre', () => {
  const win: Record<string, any> = {};
  vm.runInNewContext(PAGE_VENUS, { window: win });
  const L = win.OdinVenus.logique;
  assert.equal(L.titreVoulu({ module: 'freyja', titre: 'film:film-a' }), 'film:film-a');
  assert.equal(L.titreUrl('serie:serie-s'), '/venus/app/#/titre/serie%3Aserie-s');
  for (const t of ['../reglages', 'film:../x', 'clip:a', 'film:a/b', 'film:a?x=1', 'film:a#/reglages', '', 7]) {
    assert.equal(L.titreVoulu({ titre: t }), null, String(t)); assert.equal(L.titreUrl(t), '/venus/app/#/', String(t));
  }
  assert.equal(L.titreVoulu(null), null); assert.equal(L.titreVoulu({}), null);
  // Un titre demandé ne change pas le choix d'ouvrir l'interface de Venus (seuls « lire » et l'onglet ouvrent cette page-ci).
  assert.equal(L.versAppli({ module: 'freyja', titre: 'film:a' }, ''), true);
  // La vue vérifie le titre auprès de Vénus avant d'ouvrir sa fiche (un titre inconnu : Vénus, sans rien en dire).
  assert.match(PAGE_VENUS, /fetch\(`\/venus\/api\/titre\/\$\{encodeURIComponent\(id\)\}`/);
  assert.match(PAGE_VENUS, /ok \? logique\.titreUrl\(id\) : logique\.appliUrl\(\)/);
});

// ------------------------------------------------------------------ la page (sans document)

const fenetreVm = () => { const win: Record<string, any> = {}; for (const s of [VENUS, RENDU, GRILLE]) vm.runInNewContext(s, { window: win }); return win; };
const ici = <X>(x: X): X => JSON.parse(JSON.stringify(x));

test('la page : la famille se déclare (propriétaire seul, jamais sur l\'écran de la maison, tailles de la maquette) ; la grille suit le serveur', () => {
  const win = fenetreVm(), R = win.OdinWidgetsRendu, G = win.OdinGrille;
  const poses = { venus_nouveaux: [8, 4], venus_en_cours: [4, 2], venus_lecteurs: [4, 4] };
  for (const k of KINDS) {
    const r = R.rendu(k);
    assert.deepEqual(ici([r?.appli, r?.proprio, r?.jamaisALaMaison]), ['freyja', true, true], k);
    assert.deepEqual(ici([r.w.c, r.w.r]), poses[k], `${k} : posé à la taille de la maquette`);
    assert.equal(R.copieRefusee({ kind: k, versMaison: true, privee: false }), 'maison');
    assert.deepEqual([[...G.MINI[k]], G.HAUTEUR[k]], [[...sorteDe(k)!.taille.mini], sorteDe(k)!.taille.r], `${k} : les tables de la grille suivent le serveur`);
  }
  assert.deepEqual(ici([R.rendu('venus_nouveaux').titre, R.rendu('venus_en_cours').titre, R.rendu('venus_lecteurs').titre]), ['Nouveautés', 'En cours sur Vénus', 'Lecteurs vidéo']);
  assert.equal(R.groupeTiroir(R.rendu('venus_en_cours'), 'Maison'), 'odin', '« En cours » avec Odin, comme la maquette');
  assert.equal(R.groupeTiroir(R.rendu('venus_nouveaux'), 'Maison'), 'Maison');
  assert.deepEqual(ici(R.posables({ proprio: false, aDroit: () => true }).filter((y: any) => y.famille === 'medias')), [], 'jamais à un membre');
  // « Lecteurs vidéo » : la phrase commune, sans bouton.
  const d = R.decrire({ etat: 'source_absente', raison: 'ecrans_pas_lus' }, { proprio: true, appli: 'Vénus', peutAgir: () => true });
  assert.equal(d.texte, 'Odin ne voit pas encore ce qui passe sur tes écrans.'); assert.equal(d.bouton, null);
  for (const [k, r] of [['venus_nouveaux', 'aucun_titre'], ['venus_en_cours', 'rien_en_cours']]) assert.equal(R.dessineElleMeme(R.rendu(k), { etat: 'vide', raison: r, donnee: false }), true, k);
});

test('la page : jamais une adresse extérieure, jamais du texte par innerHTML, aucune route, rien d\'inventé d\'une donnée illisible', () => {
  const win = fenetreVm(), V = win.OdinWidgetsVenus;
  assert.doesNotMatch(VENUS, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.doesNotMatch(VENUS, /https?:\/\/|fetch\(|\/api\//, 'aucune adresse, aucun appel');
  assert.ok(!new RegExp(`${'fr'}-FR|timeZone|\\d+\\.\\d+\\.\\d+\\.\\d+`).test(VENUS));
  for (const u of ['https://example.org/a.jpg', 'data:image/png;base64,AAAA', '/home/a.jpg', '/venus/vignette/..', '/venus/vignette/%2e%2e', '/venus/vignette/film:a']) assert.equal(V.afficheLocale(u), '', u);
  for (const x of ['film:a', 'serie:u--0a']) assert.equal(V.idTitre(x), x); for (const x of ['film:../a', 'clip:a', 'film:a/b', 3]) assert.equal(V.idTitre(x), '', String(x));
  assert.equal(V.part(1080, 2820), 38); for (const [p, d] of [[0, 100], [100, 100], [50, undefined], [50, 0]]) assert.equal(V.part(p, d), undefined, `${p}/${d}`);
  assert.equal(V.minutes(2820, 'en', false), '47'); assert.match(V.minutes(2820, 'en', true), /^47\s?min$/);
  assert.equal(V.ilYa(MAINT - 3 * H, MAINT, 'en'), '3 hours ago'); assert.equal(V.ilYa(MAINT + H, MAINT, 'en'), '');
  assert.equal(V.sousNouveaux({ etat: 'ok', donnee: { semaine: 3 } }), '3 nouveautés cette semaine');
  assert.equal(V.sousNouveaux({ etat: 'ok', donnee: { semaine: 0 } }), 'derniers arrivés');
  const o = { w: { kind: 'venus_nouveaux', c: 8, r: 4 }, ecran: 'accueil' };
  for (const donnee of [{}, { titres: 'x' }, { titres: [] }, { titres: [{ arrive: 3 }] }, { films: [{ titre: 'ancienne forme' }] }]) assert.equal(V.nouveaux({ etat: 'ok', at: MAINT, donnee }, o), null, JSON.stringify(donnee));
  for (const donnee of [{}, { titre: '' }, { titre: 3 }]) assert.equal(V.enCours({ etat: 'ok', at: MAINT, donnee }, o), null, JSON.stringify(donnee));
  // Le défilé : coupé pour qui demande moins de mouvement, arrêté sous la souris, au clavier et en mode « Modifier ».
  assert.match(V.CSS, /@media \(prefers-reduced-motion:no-preference\)\{\.wv-roule>\.wv-rang\{animation/);
  assert.match(V.CSS, /\.wv-roule:hover>\.wv-rang,\.wv-roule:focus-within>\.wv-rang,\.fe-edit \.wv-roule>\.wv-rang\{animation-play-state:paused\}/);
  assert.ok(SEMAINE_MS === 7 * J);
});

// ------------------------------------------------------------------ un vrai Odin d'essai

const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, membreTout = '';
const MDP = 'une-pirogue-sur-le-lagon-calme';
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string, mdp: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' }); assert.equal(r.status, 303);
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: mdp }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}
const PAGE = 'b5200001', ID = { nouveaux: 'c5200001', enCours: 'c5200002', lecteurs: 'c5200003' };
type Rendue = { id: string; kind: string; etat: string; raison?: string; donnee?: Record<string, any> };
const donnees = async (h: Record<string, string> = {}) => { const r = await v.json(`/api/widgets/donnees?page=${PAGE}`, undefined, h); return { status: r.status, corps: JSON.stringify(r.body), de: (id: string) => ((r.body.widgets as Rendue[] | undefined) ?? []).find((x) => x.id === id) }; };

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'var', 'freyja', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!, c = va.ctx('freyja'), mag = magasinVenus(c.home, c.dir);
  mag.poser('oeuvres', 'film:film-essai', { type: 'film', titre: 'Film essai', fichier: '/essai/film-essai.mkv', duree: 3000 });
  mag.poser('reprise', 'moi:film:film-essai', { profil: 'moi', cible_id: 'film:film-essai', type: 'video', position_s: 600, duree_s: 3000, maj: Date.now() - H });
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-v', nom: 'Membre V', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'freyja']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-v' })).ok, true);
  lierProprietaire(persona()!);
  membreTout = await entrer('membre-v', MDP); assert.ok(membreTout, 'le membre a une session');
  const fenetre = { pages: [{ id: PAGE, name: 'Vénus', widgets: [
    { id: ID.nouveaux, kind: 'venus_nouveaux', w: 2, c: 8, r: 4 }, { id: ID.enCours, kind: 'venus_en_cours', w: 1, c: 4, r: 2 }, { id: ID.lecteurs, kind: 'venus_lecteurs', w: 1, c: 4, r: 4 },
  ] }] };
  const r = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify(fenetre) }); assert.equal(r.ok, true, r.text);
});
after(async () => { await tt.end(); Object.assign(console, orig); });

test('vrai Odin : il voit ses nouveaux films et ce qu\'il a commencé ; « Lecteurs vidéo » dit « pas encore »', async () => {
  const d = await donnees();
  assert.equal(d.status, 200);
  const n = d.de(ID.nouveaux)!, e = d.de(ID.enCours)!, l = d.de(ID.lecteurs)!;
  assert.equal(n.etat, 'ok', JSON.stringify(n)); assert.deepEqual(n.donnee!.titres.map((x: any) => [x.titre, x.id]), [['Film essai', 'film:film-essai']]);
  assert.equal(e.etat, 'ok', JSON.stringify(e)); assert.deepEqual([e.donnee!.titre, e.donnee!.position, e.donnee!.duree], ['Film essai', 600, 3000]);
  assert.deepEqual([l.etat, l.raison], ['source_absente', 'ecrans_pas_lus']);
  assert.doesNotMatch(d.corps, /\/essai\//, 'aucun chemin de fichier');
});

test('vrai Odin : un membre avec tous les droits, une clé d\'accès, sans session : refusés sans un titre', async () => {
  const m = await donnees({ cookie: membreTout });
  assert.equal(m.status, 200);
  for (const id of Object.values(ID)) { const x = m.de(id)!; assert.deepEqual([x.etat, x.donnee], ['refuse', undefined], `membre : ${id}`); }
  assert.doesNotMatch(m.corps, /Film essai/, 'membre : rien');
  for (const [qui, h] of [['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }], ['sans session', { cookie: '' }]] as const) {
    const r = await donnees(h);
    assert.equal(r.status, 401, qui); assert.doesNotMatch(r.corps, /Film essai/, `${qui} : rien`);
  }
});
