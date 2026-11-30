// Le plan de la maison en 3D, gardé (maquette validée, lot 54, le filet) : rien n'est dessiné, on tient le modèle.
// - Un plan vide est accepté, et c'est le départ : aucune pièce ni aucun objet d'exemple.
// - Les nombres sont bornés (étendue, taille d'une pièce, étages, nombre de pièces et d'objets) ; un nombre illisible,
//   hors bornes ou d'un mauvais type fait refuser tout le plan, avec le chemin fautif ; rien n'est corrigé en silence.
// - Les noms sont courts, dans toutes les écritures, sans balisage ni caractère de contrôle.
// - Un objet relié à un appareil inconnu est gardé, et dit « appareil retiré » ; seul un objet « appareil » se relie.
// - Écrire : chiffré sur le disque, écrit à côté puis mis en place d'un geste, numéro de version contre l'écrasement ;
//   un fichier illisible n'est jamais écrasé sans trace.
// - Le droit (réponse du 30/11) : lire, le propriétaire et les membres (sans les appareils qu'ils ne voient pas) ;
//   écrire, le propriétaire seul.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as P from '../src/valhalla/maison3d/plan.ts';

const dossier = () => mkdtempSync(join(tmpdir(), 'odin-plan-'));
/** Un Odin jetable : son dossier, et le dossier de données où vit le plan. */
function odin() { const home = dossier(), dir = join(home, 'valhalla', 'maison'); return { home, dir, fin: () => rmSync(home, { recursive: true, force: true }) }; }

/** Une pièce et un objet neutres (aucun nom de la maquette). */
const piece = (o: Record<string, unknown> = {}) => ({ id: 'p1', nom: 'A', niveau: 0, x: 0, y: 0, largeur: 4, profondeur: 3, sol: 'parquet', ...o });
const objet = (o: Record<string, unknown> = {}) => ({ id: 'o1', sorte: 'lumiere', niveau: 0, x: 1, y: 1, ...o });
const plan = (o: Record<string, unknown> = {}) => ({ v: 1, niveaux: 1, pieces: [piece()], objets: [objet()], ...o });

function refuse(entree: unknown, erreur: P.CodeRefus, chemin?: string) {
  const r = P.validerPlan(entree);
  assert.equal(r.ok, false, `devait être refusé (${erreur})`);
  if (!r.ok) { assert.equal(r.erreur, erreur); if (chemin !== undefined) assert.equal(r.chemin, chemin); }
}
function accepte(entree: unknown): P.PlanMaison {
  const r = P.validerPlan(entree);
  assert.ok(r.ok, `devait être accepté : ${JSON.stringify(r)}`);
  return (r as { plan: P.PlanMaison }).plan;
}

test('un plan vide est accepté, et c\'est le départ : un étage, aucune pièce, aucun objet', () => {
  const vide = P.planVide();
  assert.deepEqual({ ...vide, style: undefined }, { v: 1, rev: 0, niveaux: 1, style: undefined, pieces: [], objets: [] });
  assert.deepEqual(accepte({}), vide);
  assert.deepEqual(accepte(vide), vide);
  assert.deepEqual(accepte({ pieces: [], objets: [] }), vide);
  // Le style de départ est un dessin (couleurs), pas une donnée : il est complet et valide.
  assert.match(vide.style.mur, /^#[0-9a-f]{6}$/); assert.match(vide.style.huisserie, /^#[0-9a-f]{6}$/); assert.equal(vide.style.toit, 'plat');
  // Un Odin neuf : la lecture rend un plan vide, et ne crée rien sur le disque.
  const o = odin();
  try {
    const l = P.lirePlan(o.home, o.dir);
    assert.equal(l.etat, 'vide');
    assert.deepEqual((l as { plan: P.PlanMaison }).plan, vide);
    assert.equal(existsSync(o.dir), false);
  } finally { o.fin(); }
});

test('ce qui n\'est pas un plan est refusé', () => {
  for (const x of [null, undefined, 3, 'plan', [], true]) refuse(x, 'pas_un_objet', '');
  refuse({ v: 2 }, 'version', 'v');
  refuse({ pieces: {} }, 'pas_un_objet', 'pieces');
  refuse({ objets: 'x' }, 'pas_un_objet', 'objets');
  refuse({ style: [] }, 'pas_un_objet', 'style');
  refuse(plan({ pieces: [null] }), 'pas_un_objet', 'pieces.0');
  refuse(plan({ objets: [[]] }), 'pas_un_objet', 'objets.0');
  refuse(plan({ pieces: [piece({ murs: [] })] }), 'pas_un_objet', 'pieces.0.murs');
});

test('les nombres sont bornés : illisible, hors bornes ou du mauvais type, tout le plan est refusé', () => {
  const E = P.BORNES.etendue;
  for (const v of [Number.NaN, Infinity, -Infinity, '2', null, true, {}]) refuse(plan({ pieces: [piece({ x: v })] }), 'nombre', 'pieces.0.x');
  refuse(plan({ pieces: [piece({ largeur: undefined })] }), 'nombre', 'pieces.0.largeur');
  refuse(plan({ pieces: [piece({ x: -0.5 })] }), 'hors_bornes', 'pieces.0.x');
  refuse(plan({ pieces: [piece({ y: E + 1 })] }), 'hors_bornes', 'pieces.0.y');
  refuse(plan({ pieces: [piece({ largeur: 0 })] }), 'hors_bornes', 'pieces.0.largeur');
  refuse(plan({ pieces: [piece({ profondeur: P.BORNES.pieceMin - 0.1 })] }), 'hors_bornes', 'pieces.0.profondeur');
  refuse(plan({ pieces: [piece({ largeur: 1e9 })] }), 'hors_bornes', 'pieces.0.largeur');
  // Une pièce ne sort pas du plan, même si chaque nombre est dans ses bornes.
  refuse(plan({ pieces: [piece({ x: E - 1, largeur: 2 })] }), 'hors_bornes', 'pieces.0.largeur');
  refuse(plan({ pieces: [piece({ y: E - 1, profondeur: 2 })] }), 'hors_bornes', 'pieces.0.profondeur');
  refuse(plan({ objets: [objet({ x: E + 0.5 })] }), 'hors_bornes', 'objets.0.x');
  refuse(plan({ objets: [objet({ y: -1 })] }), 'hors_bornes', 'objets.0.y');
  // Les étages : un entier de 1 à la borne ; une pièce ou un objet sur un étage qui n'existe pas est refusé.
  for (const n of [0, -1, P.BORNES.niveaux + 1]) refuse(plan({ niveaux: n }), 'hors_bornes', 'niveaux');
  for (const n of [1.5, '2', Number.NaN]) refuse(plan({ niveaux: n }), 'nombre', 'niveaux');
  refuse(plan({ niveaux: 2, pieces: [piece({ niveau: 2 })] }), 'niveau', 'pieces.0.niveau');
  refuse(plan({ pieces: [piece({ niveau: -1 })] }), 'niveau', 'pieces.0.niveau');
  refuse(plan({ pieces: [piece({ niveau: 0.5 })] }), 'nombre', 'pieces.0.niveau');
  refuse(plan({ objets: [objet({ niveau: 1 })] }), 'niveau', 'objets.0.niveau');
  assert.equal(accepte(plan({ niveaux: P.BORNES.niveaux, pieces: [piece({ niveau: P.BORNES.niveaux - 1 })] })).pieces[0].niveau, P.BORNES.niveaux - 1);
  // Le nombre de pièces et d'objets.
  const pieces = Array.from({ length: P.BORNES.pieces + 1 }, (_, i) => piece({ id: `p${i}` }));
  refuse(plan({ pieces, objets: [] }), 'trop_de_pieces', 'pieces');
  assert.equal(accepte(plan({ pieces: pieces.slice(1), objets: [] })).pieces.length, P.BORNES.pieces);
  const objets = Array.from({ length: P.BORNES.objets + 1 }, (_, i) => objet({ id: `o${i}` }));
  refuse(plan({ objets }), 'trop_d_objets', 'objets');
  // Arrondi au centimètre, sans -0 ; les bornes sont comprises.
  const p = accepte(plan({ pieces: [piece({ x: 1.23456, y: -0.001, largeur: P.BORNES.pieceMin, profondeur: E })] })).pieces[0];
  assert.deepEqual([p.x, p.y, p.largeur, p.profondeur], [1.23, 0, P.BORNES.pieceMin, E]);
  assert.equal(Object.is(p.y, -0), false);
});

test('les noms sont courts, dans toutes les écritures, sans balisage ni caractère de contrôle', () => {
  const long = 'n'.repeat(P.BORNES.nom);
  assert.equal(accepte(plan({ pieces: [piece({ nom: long })] })).pieces[0].nom, long);
  refuse(plan({ pieces: [piece({ nom: `${long}n` })] }), 'nom_trop_long', 'pieces.0.nom');
  refuse(plan({ objets: [objet({ nom: `${long}n` })] }), 'nom_trop_long', 'objets.0.nom');
  // Compté en caractères, pas en unités de code : des signes hors du plan de base comptent pour un.
  const signe = String.fromCodePoint(0x1f3e0);
  assert.equal(accepte(plan({ pieces: [piece({ nom: signe.repeat(P.BORNES.nom) })] })).pieces[0].nom.length, 2 * P.BORNES.nom);
  // D'autres écritures que la latine : gardées telles quelles.
  for (const cp of [[0x0628, 0x064a, 0x062a], [0x5ba2, 0x5385], [0x0915, 0x092e, 0x0930, 0x093e], [0x043a, 0x043e, 0x043c]]) {
    const n = String.fromCodePoint(...cp);
    assert.equal(accepte(plan({ pieces: [piece({ nom: n })] })).pieces[0].nom, n);
  }
  // Les espaces au bord sont retirés, rien d'autre ; un nom absent ou nul devient vide.
  assert.equal(accepte(plan({ pieces: [piece({ nom: '  B c  ' })] })).pieces[0].nom, 'B c');
  assert.equal(accepte(plan({ pieces: [piece({ nom: undefined })] })).pieces[0].nom, '');
  assert.equal(accepte(plan({ objets: [objet({ nom: null })] })).objets[0].nom, '');
  // Aucun balisage, aucun caractère de contrôle, aucun séparateur de ligne, aucune marque de sens d'écriture.
  for (const n of ['<b>x</b>', 'a<script>', 'x>y', `a${String.fromCharCode(0)}b`, `a${String.fromCharCode(10)}b`, `a${String.fromCharCode(0x2028)}b`, `a${String.fromCharCode(0x202e)}b`, `a${String.fromCharCode(0x7f)}b`]) {
    refuse(plan({ pieces: [piece({ nom: n })] }), 'nom', 'pieces.0.nom');
    refuse(plan({ objets: [objet({ nom: n })] }), 'nom', 'objets.0.nom');
  }
  refuse(plan({ pieces: [piece({ nom: 3 })] }), 'nom', 'pieces.0.nom');
});

test('codes, couleurs et identifiants : seulement ceux qu\'Odin connaît', () => {
  refuse(plan({ pieces: [piece({ sol: 'marbre' })] }), 'code_inconnu', 'pieces.0.sol');
  refuse(plan({ pieces: [piece({ murs: { x: 'plein' } })] }), 'code_inconnu', 'pieces.0.murs.x');
  refuse(plan({ pieces: [piece({ murs: { s: 'vitre' } })] }), 'code_inconnu', 'pieces.0.murs.s');
  refuse(plan({ objets: [objet({ sorte: 'licorne' })] }), 'code_inconnu', 'objets.0.sorte');
  refuse(plan({ objets: [objet({ sorte: undefined })] }), 'code_inconnu', 'objets.0.sorte');
  refuse(plan({ style: { toit: 'pointu' } }), 'code_inconnu', 'style.toit');
  for (const c of ['red', '#fff', '#12345g', 'url(x)', '#1234567', 3]) refuse(plan({ style: { mur: c } }), 'couleur', 'style.mur');
  refuse(plan({ style: { huisserie: 'var(--x)' } }), 'couleur', 'style.huisserie');
  assert.deepEqual(accepte(plan({ style: { mur: '#ABCDEF', toit: 'vegetal' } })).style, { mur: '#abcdef', huisserie: P.STYLE_DEPART.huisserie, toit: 'vegetal' });
  // Chaque mur, chaque sol, chaque sorte connue passe ; « auto » n'est pas gardé (c'est la valeur sans réglage).
  for (const m of P.MURS) for (const c of P.COTES) {
    const murs = accepte(plan({ pieces: [piece({ murs: { [c]: m } })] })).pieces[0].murs;
    assert.deepEqual(murs, m === 'auto' ? {} : { [c]: m });
  }
  for (const sol of P.SOLS) assert.equal(accepte(plan({ pieces: [piece({ sol })] })).pieces[0].sol, sol);
  assert.equal(accepte(plan({ pieces: [piece({ sol: undefined })] })).pieces[0].sol, P.SOLS[0]);
  for (const sorte of [...P.MEUBLES, ...P.OBJETS_APPAREIL]) assert.equal(accepte(plan({ objets: [objet({ sorte })] })).objets[0].sorte, sorte);
  assert.equal(P.genreObjet('canape'), 'meuble'); assert.equal(P.genreObjet('serrure'), 'appareil'); assert.equal(P.genreObjet('toString'), undefined);
  // Identifiants : courts, sans signe ; un seul jeu pour les pièces et les objets.
  for (const id of ['', 'a b', 'a/b', '<x>', 'x'.repeat(P.BORNES.id + 1), 7, undefined]) refuse(plan({ pieces: [piece({ id })] }), 'identifiant', 'pieces.0.id');
  refuse(plan({ pieces: [piece(), piece({ x: 5 })] }), 'identifiant_double', 'pieces.1.id');
  refuse(plan({ pieces: [piece({ id: 'z' })], objets: [objet({ id: 'z' })] }), 'identifiant_double', 'objets.0.id');
  // Les champs inconnus ne sont pas gardés (ni HTML, ni état d'appareil recopié dans le plan).
  const p = accepte({ ...plan(), html: '<b>', pieces: [{ ...piece(), html: '<i>', etat: 'on' }], objets: [{ ...objet(), on: true, c: '#ff0000' }] });
  assert.deepEqual(Object.keys(p).sort(), ['niveaux', 'objets', 'pieces', 'rev', 'style', 'v']);
  assert.deepEqual(Object.keys(p.pieces[0]).sort(), ['id', 'largeur', 'murs', 'niveau', 'nom', 'ouverte', 'profondeur', 'sol', 'x', 'y']);
  assert.deepEqual(Object.keys(p.objets[0]).sort(), ['id', 'niveau', 'nom', 'sorte', 'tourne', 'x', 'y']);
});

test('un objet relié à un appareil : seul un objet « appareil » se relie ; un appareil inconnu reste, dit « retiré »', () => {
  refuse(plan({ objets: [objet({ sorte: 'canape', appareil: 'dev1' })] }), 'appareil', 'objets.0.appareil');
  for (const a of [3, ' dev1', 'dev1 ', '<x>', `a${String.fromCharCode(10)}`, 'x'.repeat(P.BORNES.appareil + 1)]) refuse(plan({ objets: [objet({ appareil: a })] }), 'appareil', 'objets.0.appareil');
  // Vide ou nul : pas de lien.
  assert.equal(accepte(plan({ objets: [objet({ appareil: '' })] })).objets[0].appareil, undefined);
  const p = accepte(plan({ objets: [objet({ id: 'a', appareil: 'zb_0x00124b0001' }), objet({ id: 'b', sorte: 'serrure', appareil: 'disparu' }), objet({ id: 'c', sorte: 'prise' }), objet({ id: 'd', sorte: 'canape' })] }));
  assert.equal(p.objets.length, 4, 'rien n\'est retiré du plan');
  assert.equal(p.objets[1].appareil, 'disparu');
  const l = P.etatDesLiens(p, ['zb_0x00124b0001', 'autre']);
  assert.deepEqual([...l], [['a', 'relie'], ['b', 'retire'], ['c', 'sans'], ['d', 'sans']]);
  // Plus aucun appareil connu : tous les liens sont « retiré », les objets restent.
  assert.deepEqual([...P.etatDesLiens(p, [])].map((x) => x[1]), ['retire', 'retire', 'sans', 'sans']);
  // La longueur : seulement pour un ruban, bornée.
  assert.equal(accepte(plan({ objets: [objet({ sorte: 'ruban', longueur: 3.456 })] })).objets[0].longueur, 3.46);
  refuse(plan({ objets: [objet({ sorte: 'lumiere', longueur: 3 })] }), 'longueur', 'objets.0.longueur');
  refuse(plan({ objets: [objet({ sorte: 'ruban', longueur: 0 })] }), 'hors_bornes', 'objets.0.longueur');
  refuse(plan({ objets: [objet({ sorte: 'ruban', longueur: P.BORNES.longueurMax + 1 })] }), 'hors_bornes', 'objets.0.longueur');
  assert.equal(accepte(plan({ objets: [objet({ tourne: true })] })).objets[0].tourne, true);
  assert.equal(accepte(plan({ objets: [objet({ tourne: 'oui' })] })).objets[0].tourne, false);
});

test('écrire puis relire : chiffré sur le disque, numéro de version, aucun fichier à côté qui reste', () => {
  const o = odin();
  try {
    const nom = 'Zq9-piece-temoin';
    const entree = plan({ pieces: [piece({ nom })], objets: [objet({ appareil: 'dev-temoin-7' })] });
    const e1 = P.ecrirePlan(o.home, o.dir, entree, 0);
    assert.ok(e1.ok); assert.equal((e1 as { plan: P.PlanMaison }).plan.rev, 1);
    const f = join(o.dir, P.FICHIER_PLAN), brut = readFileSync(f, 'utf8');
    assert.equal(brut.includes(nom), false, 'le nom n\'est pas en clair sur le disque');
    assert.equal(brut.includes('dev-temoin-7'), false, 'l\'appareil n\'est pas en clair sur le disque');
    assert.equal(brut.includes('pieces'), false);
    assert.deepEqual(readdirSync(o.dir), [P.FICHIER_PLAN], 'aucun fichier à côté ne reste');
    const l = P.lirePlan(o.home, o.dir);
    assert.equal(l.etat, 'ok');
    const lu = (l as { plan: P.PlanMaison }).plan;
    assert.equal(lu.rev, 1); assert.equal(lu.pieces[0].nom, nom); assert.equal(lu.objets[0].appareil, 'dev-temoin-7');
    // Le numéro de version : écrire sur une version périmée est refusé, rien ne change.
    const c = P.ecrirePlan(o.home, o.dir, plan({ pieces: [] }), 0);
    assert.deepEqual(c, { ok: false, erreur: 'conflit', rev: 1 });
    assert.equal(readFileSync(f, 'utf8'), brut);
    // Le rev envoyé par la page n'y fait rien : c'est le disque qui compte.
    const e2 = P.ecrirePlan(o.home, o.dir, { ...plan({ pieces: [] }), rev: 99 }, 1);
    assert.ok(e2.ok); assert.equal((e2 as { plan: P.PlanMaison }).plan.rev, 2);
    assert.deepEqual((P.lirePlan(o.home, o.dir) as { plan: P.PlanMaison }).plan.pieces, []);
    // Un plan refusé n'écrit rien.
    const avant = readFileSync(f, 'utf8');
    const r = P.ecrirePlan(o.home, o.dir, plan({ niveaux: 0 }), 2);
    assert.deepEqual(r, { ok: false, erreur: 'hors_bornes', chemin: 'niveaux' });
    assert.equal(readFileSync(f, 'utf8'), avant);
    assert.deepEqual(readdirSync(o.dir), [P.FICHIER_PLAN]);
  } finally { o.fin(); }
});

test('un fichier illisible : il est dit illisible, et gardé à côté avant d\'être remplacé', () => {
  const o = odin();
  try {
    mkdirSync(o.dir, { recursive: true });
    const f = join(o.dir, P.FICHIER_PLAN);
    // En clair (jamais écrit ainsi par Odin), abîmé, ou trop gros : illisible, et le fichier n'est pas touché.
    for (const t of [JSON.stringify(P.planVide()), 'odc1:abime', '{']) {
      writeFileSync(f, t);
      assert.deepEqual(P.lirePlan(o.home, o.dir), { etat: 'illisible' });
      assert.equal(readFileSync(f, 'utf8'), t);
    }
    writeFileSync(f, 'x'.repeat(P.BORNES.octets * 2 + 5000));
    assert.deepEqual(P.lirePlan(o.home, o.dir), { etat: 'illisible' });
    // Un plan chiffré avec la clé de cette machine, copié depuis un autre dossier : lisible.
    const ok = P.ecrirePlan(o.home, join(o.home, 'autre'), plan(), 0); assert.ok(ok.ok);
    const faux = readFileSync(join(o.home, 'autre', P.FICHIER_PLAN), 'utf8');
    writeFileSync(f, faux); assert.equal(P.lirePlan(o.home, o.dir).etat, 'ok', 'chiffré avec la même clé : lisible');
    // Remplacer un illisible : sa copie est gardée à côté, une seule.
    writeFileSync(f, 'odc1:abime');
    const e = P.ecrirePlan(o.home, o.dir, plan(), 0);
    assert.ok(e.ok);
    assert.equal(readFileSync(`${f}.illisible`, 'utf8'), 'odc1:abime');
    assert.equal(P.lirePlan(o.home, o.dir).etat, 'ok');
    writeFileSync(f, 'odc1:autre');
    assert.ok(P.ecrirePlan(o.home, o.dir, plan(), 0).ok);
    assert.equal(readFileSync(`${f}.illisible`, 'utf8'), 'odc1:autre');
    // Illisible une seconde fois : la première copie n'est pas perdue, elle est décalée (relecture : elle était effacée).
    assert.equal(readFileSync(`${f}.illisible.1`, 'utf8'), 'odc1:abime');
    assert.deepEqual(readdirSync(o.dir).sort(), [P.FICHIER_PLAN, `${P.FICHIER_PLAN}.illisible`, `${P.FICHIER_PLAN}.illisible.1`]);
    // Au-delà de COPIES_ILLISIBLES, la plus vieille part ; les plus récentes restent.
    for (const t of ['odc1:c3', 'odc1:c4']) { writeFileSync(f, t); assert.ok(P.ecrirePlan(o.home, o.dir, plan(), 0).ok); }
    assert.equal(P.COPIES_ILLISIBLES, 3);
    assert.deepEqual([`${f}.illisible`, `${f}.illisible.1`, `${f}.illisible.2`].map((p) => readFileSync(p, 'utf8')), ['odc1:c4', 'odc1:c3', 'odc1:autre']);
    assert.equal(readdirSync(o.dir).length, 4);
  } finally { o.fin(); }
});

test('une écriture qui échoue laisse l\'ancien plan entier et aucun fichier à côté', () => {
  const o = odin();
  try {
    // Le dossier de données est un fichier : l'écriture ne peut pas se faire.
    const bloque = join(o.home, 'bloque'); writeFileSync(bloque, 'x');
    assert.deepEqual(P.ecrirePlan(o.home, bloque, plan(), 0), { ok: false, erreur: 'disque' });
    assert.equal(readFileSync(bloque, 'utf8'), 'x');
    // Le fichier du plan ne peut pas être remplacé (un dossier occupe sa place) : l'écriture échoue proprement.
    assert.ok(P.ecrirePlan(o.home, o.dir, plan(), 0).ok);
    const f = join(o.dir, P.FICHIER_PLAN), avant = readFileSync(f, 'utf8');
    // Illisible : l'écriture voudra le garder à côté ; la place de la plus vieille copie est prise par un dossier plein.
    const verrou = join(o.dir, `${P.FICHIER_PLAN}.illisible.${P.COPIES_ILLISIBLES - 1}`); mkdirSync(join(verrou, 'plein'), { recursive: true });
    writeFileSync(f, 'odc1:abime');
    const r = P.ecrirePlan(o.home, o.dir, plan({ pieces: [] }), 0);
    // L'illisible ne peut pas être gardé à côté : rien n'est remplacé, et aucun fichier temporaire ne reste.
    assert.deepEqual(r, { ok: false, erreur: 'disque' });
    assert.equal(readFileSync(f, 'utf8'), 'odc1:abime');
    assert.equal(readdirSync(o.dir).some((n) => n.endsWith('.tmp')), false);
    // Et un plan lisible n'a pas besoin de copie : l'écriture passe, la version suivante est rangée.
    rmSync(verrou, { recursive: true }); writeFileSync(f, avant);
    const ok = P.ecrirePlan(o.home, o.dir, plan({ pieces: [] }), 1);
    assert.ok(ok.ok); assert.equal((ok as { plan: P.PlanMaison }).plan.rev, 2);
  } finally { o.fin(); }
});

test('le droit (réponse du 30/11) : lire, le propriétaire et les membres ; écrire, le propriétaire seul', () => {
  const autres = ['tablette_maison', 'tablette_complet', 'cle', 'sans_session', 'maison', 'complet', '', undefined, null, 0, { qui: 'proprietaire' }, ['proprietaire'], ['membre'], 'Proprietaire', 'Membre', ' membre', new String('proprietaire')];
  assert.equal(P.droitSurPlan('proprietaire', 'lire'), true);
  assert.equal(P.droitSurPlan('membre', 'lire'), true);
  assert.equal(P.droitSurPlan('proprietaire', 'ecrire'), true);
  assert.equal(P.droitSurPlan('membre', 'ecrire'), false, 'un membre visite sans changer');
  for (const g of ['lire', 'ecrire'] as const) for (const qui of autres) assert.equal(P.droitSurPlan(qui, g), false, `${String(qui)} ne doit pas pouvoir ${g}`);
  // Un geste inconnu : non, même pour le propriétaire.
  for (const g of ['effacer', '', undefined, 'LIRE', ['lire']]) { assert.equal(P.droitSurPlan('proprietaire', g), false); assert.equal(P.droitSurPlan('membre', g), false); }
});

test('ce que reçoit chacun : un membre a le plan sans les appareils qu\'il ne voit pas ; les autres, rien', () => {
  const p = accepte(plan({ objets: [objet({ id: 'a', appareil: 'dev-a' }), objet({ id: 'b', sorte: 'serrure', appareil: 'dev-b' }), objet({ id: 'c', sorte: 'canape' })] }));
  const avant = JSON.stringify(p);
  assert.deepEqual(P.planPour(p, 'proprietaire'), p);
  // Aujourd'hui un membre ne voit aucun appareil : sans règle donnée, aucun identifiant ne part.
  const m = P.planPour(p, 'membre')!;
  assert.deepEqual(m.objets.map((o) => [o.id, o.sorte, o.appareil]), [['a', 'lumiere', undefined], ['b', 'serrure', undefined], ['c', 'canape', undefined]]);
  assert.equal(JSON.stringify(m).includes('dev-'), false);
  assert.deepEqual({ ...m, objets: undefined }, { ...p, objets: undefined }, 'le reste du plan est le même');
  // Le jour où un membre voit certains appareils : seulement ceux-là, et une règle qui lève ne montre rien.
  assert.deepEqual(P.planPour(p, 'membre', (id) => id === 'dev-a')!.objets.map((o) => o.appareil), ['dev-a', undefined, undefined]);
  assert.deepEqual(P.planPour(p, 'membre', () => { throw new Error('x'); })!.objets.map((o) => o.appareil), [undefined, undefined, undefined]);
  assert.deepEqual(P.planPour(p, 'membre', (() => 'oui') as unknown as (id: string) => boolean)!.objets.map((o) => o.appareil), [undefined, undefined, undefined]);
  for (const qui of ['tablette_maison', 'tablette_complet', 'cle', 'sans_session', undefined, { qui: 'membre' }]) assert.equal(P.planPour(p, qui, () => true), undefined);
  assert.equal(JSON.stringify(p), avant, 'le plan reçu n\'est pas touché');
});

test('le module ne sort rien de la machine et ne porte aucun plan d\'exemple', () => {
  const src = readFileSync(new URL('../src/valhalla/maison3d/plan.ts', import.meta.url), 'utf8');
  assert.equal(/\bfetch\s*\(|node:https?|node:net|node:dgram|fetch-propre/.test(src), false, 'aucun appel réseau');
  assert.equal(/innerHTML|insertAdjacentHTML/.test(src), false, 'aucun HTML fabriqué');
  // Aucune pièce ni aucun objet écrit en dur : le seul plan de départ est vide.
  assert.equal(/\bpieces\s*:\s*\[\s*\{|\bobjets\s*:\s*\[\s*\{/.test(src), false);
});

// Relecture du lot : chaque essai ci-dessous échouait avant la correction.
test('relecture : un nom qui s\'allonge en forme composée est compté après composition', () => {
  // U+0958 n'a pas de forme composée : sa forme normale a deux signes. Compté avant, le nom passait, puis le plan relu
  // dépassait la borne et devenait illisible.
  const n = String.fromCodePoint(0x0958);
  refuse(plan({ pieces: [piece({ nom: n.repeat(P.BORNES.nom) })] }), 'nom_trop_long', 'pieces.0.nom');
  const p = accepte(plan({ pieces: [piece({ nom: n.repeat(P.BORNES.nom / 2) })] }));
  assert.deepEqual(P.validerPlan(JSON.parse(JSON.stringify(p))), { ok: true, plan: p }, 'relu tel quel');
});

test('relecture : un tableau creux est refusé, il n\'est pas écrit « null »', () => {
  const creux: unknown[] = []; creux.length = 1;
  refuse({ pieces: creux }, 'pas_un_objet', 'pieces.0');
  refuse({ objets: creux }, 'pas_un_objet', 'objets.0');
});

test('relecture : signes invisibles et marque de sens de l\'arabe refusés ; les liants des écritures gardés', () => {
  for (const c of [0x061c, 0x200b, 0x2060, 0x2063, 0x206a, 0xfeff, 0xfff9]) {
    refuse(plan({ pieces: [piece({ nom: `a${String.fromCharCode(c)}b` })] }), 'nom', 'pieces.0.nom');
  }
  // Liant sans largeur (persan, signes composés) : gardé.
  for (const c of [0x200c, 0x200d]) {
    const n = `${String.fromCodePoint(0x0645, 0x06cc)}${String.fromCharCode(c)}${String.fromCodePoint(0x062e)}`;
    assert.equal(accepte(plan({ pieces: [piece({ nom: n })] })).pieces[0].nom, n);
  }
});

test('relecture : jamais -0, et aucun identifiant qui piège un objet JavaScript', () => {
  const p = accepte(plan({ pieces: [piece({ niveau: -0 })], objets: [objet({ niveau: -0 })] }));
  assert.equal(Object.is(p.pieces[0].niveau, -0), false); assert.equal(Object.is(p.objets[0].niveau, -0), false);
  for (const id of ['__proto__', 'constructor', 'prototype']) {
    refuse(plan({ pieces: [piece({ id })] }), 'identifiant', 'pieces.0.id');
    refuse(plan({ objets: [objet({ id })] }), 'identifiant', 'objets.0.id');
  }
  // Une clé « __proto__ » lue d'un texte JSON ne change rien : elle n'est pas un mur connu.
  refuse(JSON.parse('{"pieces":[{"id":"p","x":0,"y":0,"largeur":1,"profondeur":1,"murs":{"__proto__":"plein"}}]}'), 'code_inconnu', 'pieces.0.murs.__proto__');
  assert.deepEqual(accepte(JSON.parse('{"__proto__":{"pieces":[{"id":"p"}]},"niveaux":1}')).pieces, []);
});

test('relecture : un fichier temporaire laissé par une écriture coupée est effacé, un récent est laissé', () => {
  const o = odin();
  try {
    mkdirSync(o.dir, { recursive: true });
    const vieux = join(o.dir, `${P.FICHIER_PLAN}.123.abcd0123.tmp`), recent = join(o.dir, `${P.FICHIER_PLAN}.124.abcd0124.tmp`);
    const autre = join(o.dir, 'autre.tmp');
    for (const p of [vieux, recent, autre]) writeFileSync(p, 'odc1:x');
    const t = new Date(Date.now() - 3_600_000); utimesSync(vieux, t, t); utimesSync(autre, t, t);
    assert.ok(P.ecrirePlan(o.home, o.dir, plan(), 0).ok);
    assert.deepEqual(readdirSync(o.dir).sort(), ['autre.tmp', P.FICHIER_PLAN, `${P.FICHIER_PLAN}.124.abcd0124.tmp`].sort());
  } finally { o.fin(); }
});

test('relecture : seul un vrai fichier est lu ; un dossier à sa place est illisible, puis gardé à côté', () => {
  const o = odin();
  try {
    const f = join(o.dir, P.FICHIER_PLAN);
    mkdirSync(join(f, 'dedans'), { recursive: true });
    assert.deepEqual(P.lirePlan(o.home, o.dir), { etat: 'illisible' });
    assert.ok(P.ecrirePlan(o.home, o.dir, plan(), 0).ok);
    assert.equal(P.lirePlan(o.home, o.dir).etat, 'ok');
    assert.ok(existsSync(join(`${f}.illisible`, 'dedans')));
  } finally { o.fin(); }
});
