// Le plan de la maison en 3D dans Alexandrie (réponse du 30/11 : « Base d'Alexandrie »), lot 54.
// - La base est celle de Hestia : HESTIA_ODIN, schéma « maison3d » ; elle ne reçoit que le texte déjà chiffré.
// - Chaque écriture réussie part dans la base ; trois versions y restent ; une écriture rejouée ne double rien.
// - Au branchement, la base fait foi : un fichier absent, illisible ou plus vieux est reposé depuis la dernière version
//   qui se relit et passe la vérification complète ; un illisible remplacé est gardé à côté ; un fichier inconnu de la
//   base y est envoyé ; une version de la base qui ne se relit pas n'est jamais posée.
// Une fausse appli de base (en mémoire) tient lieu de PostgreSQL ; le dernier essai prend un vrai serveur s'il y en a un.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import * as P from '../src/valhalla/maison3d/plan.ts';
import * as B from '../src/valhalla/maison3d/base.ts';
import { nomConforme } from '../src/valhalla/base/noms.ts';
import type { Valeur } from '../src/valhalla/base/index.ts';
import { pgDisponible, pgJetable } from './banc/pg-jetable.ts';
import { BaseOdin, utiliserBase } from '../src/valhalla/base/index.ts';

afterEach(() => B.debrancherPlans());

function odin() { const home = mkdtempSync(join(tmpdir(), 'odin-planb-')), dir = join(home, 'valhalla', 'gladsheim'); return { home, dir, f: join(dir, P.FICHIER_PLAN), fin: () => rmSync(home, { recursive: true, force: true }) }; }
const plan = (nom: string, o: Record<string, unknown> = {}) => ({ niveaux: 1, pieces: [{ id: 'p1', nom, x: 0, y: 0, largeur: 4, profondeur: 3 }], objets: [], ...o });

/** Une fausse appli de base : la table « plans » en mémoire, avec le sens des deux écritures déclarées. */
function fausseBase(pretAuDepart = true) {
  type Ligne = { id: string; rev: number; chiffre: string; maj: number };
  const table: Ligne[] = [], ecouteurs: Array<() => void> = [], journal: string[] = [];
  let horloge = 1_000;
  const a: B.AppliPlan & { prete: boolean } = {
    prete: pretAuDepart,
    ecrire(...ls: Array<[k: string, ...p: Valeur[]]>) {
      for (const [k, ...p] of ls) {
        assert.ok(k in B.DEF_PLAN.ecritures, `écriture déclarée : ${k}`); journal.push(k);
        if (k === 'plan_pose') { if (!table.some((l) => l.id === p[0])) table.push({ id: String(p[0]), rev: Number(p[1]), chiffre: String(p[2]), maj: horloge++ }); }
        if (k === 'plan_menage') { const garder = new Set(trie().slice(0, Number(p[0])).map((l) => l.id)); for (let i = table.length - 1; i >= 0; i--) if (!garder.has(table[i].id)) table.splice(i, 1); }
      }
    },
    async q(sql: string, params: Valeur[] = []) {
      assert.match(sql, /FROM maison3d\.plans ORDER BY maj DESC, id DESC LIMIT \$1/);
      return { rows: trie().slice(0, Number(params[0])).map((l) => [l.id, l.chiffre, String(l.maj)]) };
    },
    on(_ev: 'prete', f: () => void) { ecouteurs.push(f); return a; },
  };
  const trie = () => [...table].sort((x, y) => y.maj - x.maj || (x.id < y.id ? 1 : -1));
  return { a, table, journal, devientPrete: () => { a.prete = true; for (const f of ecouteurs) f(); }, source: (f: (x: B.AppliPlan) => void) => f(a) };
}
const attendre = async (cond: () => boolean) => { for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(cond(), 'délai dépassé'); };

test('la base du plan est celle de Hestia : HESTIA_ODIN, schéma maison3d, un compteur seulement pour odin_lecture', () => {
  assert.equal(B.APPLI_PLAN, 'gladsheim');
  assert.equal(B.nomBasePlan(), 'HESTIA_ODIN'); assert.ok(nomConforme(B.nomBasePlan()));
  assert.equal(B.DEF_PLAN.appli, 'gladsheim'); assert.equal(B.DEF_PLAN.schema, 'maison3d');
  const sql = B.DEF_PLAN.migrations.map((m) => m.sql).join('\n');
  assert.match(sql, /chiffre text NOT NULL/);
  assert.deepEqual([...sql.matchAll(/GRANT SELECT ON ([^\n]+) TO odin_lecture/g)].map((m) => m[1]), ['v_compteurs']);
  assert.doesNotMatch(sql, /CREATE VIEW[^\n]*chiffre/);
  // Les écritures sont rejouables (« ajoute si absent », ménage borné).
  assert.match(B.DEF_PLAN.ecritures.plan_pose, /ON CONFLICT \(id\) DO NOTHING/);
});

test('chaque écriture part dans la base, chiffrée ; trois versions restent ; le fichier n\'attend pas la base', async () => {
  const o = odin(), fb = fausseBase();
  try {
    B.brancherPlan(o.home, o.dir, fb.source);
    for (let i = 0; i < 5; i++) assert.ok(P.ecrirePlan(o.home, o.dir, plan(`Zq9-temoin-${i}`), i).ok);
    assert.equal(fb.table.length, B.VERSIONS_EN_BASE);
    assert.deepEqual(fb.table.map((l) => l.rev).sort(), [3, 4, 5]);
    for (const l of fb.table) { assert.ok(l.chiffre.startsWith('odc'), 'texte chiffré'); assert.equal(l.chiffre.includes('Zq9-temoin'), false); assert.equal(l.chiffre.includes('pieces'), false); }
    // La dernière version de la base est exactement le fichier.
    const dernier = fb.table.find((l) => l.rev === 5)!;
    assert.equal(dernier.chiffre, readFileSync(o.f, 'utf8')); assert.equal(dernier.id, B.idVersion(dernier.chiffre));
    // Une écriture refusée (conflit, plan faux) n'envoie rien.
    const n = fb.journal.length;
    assert.equal(P.ecrirePlan(o.home, o.dir, plan('x'), 1).ok, false);
    assert.equal(P.ecrirePlan(o.home, o.dir, plan('<x>'), 5).ok, false);
    assert.equal(fb.journal.length, n);
  } finally { o.fin(); }
});

test('une base qui lève à l\'écriture ne défait pas l\'écriture du fichier', () => {
  const o = odin(), fb = fausseBase();
  try {
    fb.a.ecrire = () => { throw new Error('disque du journal plein'); };
    B.brancherPlan(o.home, o.dir, fb.source);
    const e = P.ecrirePlan(o.home, o.dir, plan('A'), 0);
    assert.ok(e.ok); assert.equal(P.lirePlan(o.home, o.dir).etat, 'ok');
  } finally { o.fin(); }
});

test('au branchement, la base fait foi : fichier absent, illisible ou plus vieux reposé ; inconnu envoyé', async () => {
  const o = odin(), fb = fausseBase();
  try {
    B.brancherPlan(o.home, o.dir, fb.source);
    assert.ok(P.ecrirePlan(o.home, o.dir, plan('A'), 0).ok);
    const v1 = readFileSync(o.f, 'utf8');
    assert.ok(P.ecrirePlan(o.home, o.dir, plan('B'), 1).ok);
    // Fichier absent : reposé, avec sa version.
    rmSync(o.f);
    assert.equal(await B.accorder(o.home, o.dir, fb.a), 'repose');
    let l = P.lirePlan(o.home, o.dir) as { etat: 'ok'; plan: P.PlanMaison };
    assert.equal(l.plan.pieces[0].nom, 'B'); assert.equal(l.plan.rev, 2);
    // Fichier plus vieux que la base (une vieille copie remise) : reposé.
    writeFileSync(o.f, v1);
    assert.equal(await B.accorder(o.home, o.dir, fb.a), 'repose');
    assert.equal((P.lirePlan(o.home, o.dir) as { plan: P.PlanMaison }).plan.pieces[0].nom, 'B');
    // À jour : rien.
    assert.equal(await B.accorder(o.home, o.dir, fb.a), 'rien');
    // Illisible : reposé, et l'illisible gardé à côté.
    writeFileSync(o.f, 'odc1:abime');
    assert.equal(await B.accorder(o.home, o.dir, fb.a), 'repose');
    assert.equal(readFileSync(`${o.f}.illisible`, 'utf8'), 'odc1:abime');
    l = P.lirePlan(o.home, o.dir) as { etat: 'ok'; plan: P.PlanMaison }; assert.equal(l.plan.pieces[0].nom, 'B');
    // La page continue à partir de la version reposée.
    assert.ok(P.ecrirePlan(o.home, o.dir, plan('C'), 2).ok);
  } finally { o.fin(); }
});

test('un fichier écrit pendant que la base était absente y part au branchement ; une version illisible de la base n\'est jamais posée', async () => {
  const o = odin(), fb = fausseBase(false);
  try {
    // Écrit avant que la base soit là (et sans aucun branchement) : seulement le fichier.
    assert.ok(P.ecrirePlan(o.home, o.dir, plan('A'), 0).ok);
    B.brancherPlan(o.home, o.dir, fb.source);
    fb.devientPrete();
    await attendre(() => fb.table.length === 1);
    assert.equal(fb.table[0].chiffre, readFileSync(o.f, 'utf8'));
    // La base ne garde qu'une version qui ne se relit pas (une autre clé, abîmée, ou qui ne passe pas la vérification).
    const o2 = odin(), fb2 = fausseBase();
    try {
      // Une version abîmée, et celle d'une autre machine (autre clé) : aucune ne se relit ici.
      fb2.table.push({ id: 'a', rev: 9, chiffre: 'odc1:abime', maj: 5 }, { id: 'b', rev: 8, chiffre: readFileSync(o.f, 'utf8'), maj: 4 });
      assert.equal(await B.accorder(o2.home, o2.dir, fb2.a), 'base_illisible');
      assert.equal(existsSync(join(o2.dir, P.FICHIER_PLAN)), false, 'le fichier vide n\'est pas créé');
    } finally { o2.fin(); }
  } finally { o.fin(); }
});

test('avec un vrai PostgreSQL : la base HESTIA_ODIN reçoit le plan chiffré, et le rend', { skip: !pgDisponible() && 'PostgreSQL (initdb, pg_ctl) absent de la machine', timeout: 180_000 }, async () => {
  const pg = await pgJetable();
  const b = new BaseOdin(pg.home, { cible: pg.cible, hringhorni: false, log: () => undefined });
  const dir = join(pg.home, 'valhalla', 'gladsheim');
  try {
    utiliserBase(b); B.brancherPlan(pg.home, dir); await b.demarrer();
    const a = b.appli(B.DEF_PLAN, join(dir, 'base-plan'));
    await attendre(() => a.prete);
    assert.ok(P.ecrirePlan(pg.home, dir, plan('Zq9-temoin'), 0).ok);
    await a.vider();
    const r = await a.q('SELECT rev, chiffre FROM maison3d.plans');
    assert.equal(r.rows.length, 1); assert.equal(String(r.rows[0][1]).includes('Zq9-temoin'), false);
    assert.equal(a.nomDeBase, 'HESTIA_ODIN');
    rmSync(join(dir, P.FICHIER_PLAN));
    assert.equal(await B.accorder(pg.home, dir, a), 'repose');
    assert.equal((P.lirePlan(pg.home, dir) as { plan: P.PlanMaison }).plan.pieces[0].nom, 'Zq9-temoin');
  } finally { utiliserBase(undefined); await b.arreter(); await pg.fin(); }
});
