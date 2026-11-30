// Maison 3D, aménager (lot 56), relecture : ce que la route d'écriture du plan fait d'une demande retorse.
// - corps sans longueur annoncée (morceaux), longueur mensongère, JSON très profond : refus, Odin répond encore ;
// - un corps lent ne bloque pas les autres demandes ;
// - deux enregistrements en même temps sur la même version : un seul passe, l'autre est un conflit ;
// - versions passée, future, négative, énorme ; types de contenu trompeurs ;
// - un lien « déjà gardé » forgé (ancien identifiant d'objet, autre appareil ou autre sorte) : vérifié, refusé ;
// - tablette « maison » et « complet », membre sans Hestia, membre avec l'en-tête : jamais d'écriture ;
// - la liste des appareils : rien quand Hestia est désactivée ;
// - après chaque refus : le fichier ET la copie pour la base sont inchangés (aucune écriture partie).
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import * as P from '../src/valhalla/maison3d/plan.ts';
import { CORPS_PLAN_MAX } from '../src/web/widgets-api.ts';

const PLAN = {
  v: 1, niveaux: 1, style: {},
  pieces: [{ id: 'r1', nom: 'Une', niveau: 0, x: 0, y: 0, largeur: 4, profondeur: 3, sol: 'parquet', ouverte: false, murs: {} }],
  objets: [
    { id: 'o1', sorte: 'lumiere', nom: '', niveau: 0, x: 1, y: 1, tourne: false, appareil: 'l1' },
    { id: 'o2', sorte: 'prise', nom: '', niveau: 0, x: 2, y: 1, tourne: false, appareil: 'parti' },
  ],
};
const MDP = 'un-sentier-de-sable-sous-les-pins-31';
const ROUTE = '/api/widgets/donnees?plan=maison';
const tt = new T(), orig = { log: console.log, error: console.error, warn: console.warn };
let v: VraiOdin, membre = '', membreSansHestia = '', cleMaison = '', cleComplet = '';
const suites: string[] = []; let arret = () => {};
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' });
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: MDP }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}
const disque = () => { const g = valhallaOf()!.ctx('gladsheim'), l = P.lirePlan(g.home, g.dir); assert.equal(l.etat, 'ok'); return l as { etat: 'ok'; plan: P.PlanMaison }; };
/** Chaque essai part du même plan gardé (écrit ici, hors de la route) ; la copie vers la base est remise à zéro. */
function remettre() { const g = valhallaOf()!.ctx('gladsheim'), e = P.ecrirePlan(g.home, g.dir, PLAN, disque().plan.rev); assert.ok(e.ok); suites.length = 0; }
/** Rien n'a bougé : ni le fichier, ni la copie partie vers la base. */
function inchange(avant: string, quoi: string) { assert.equal(JSON.stringify(disque().plan), avant, quoi); assert.deepEqual(suites, [], quoi); }

/** Une demande brute (sans fetch) : pour les corps en morceaux, les longueurs mensongères et les corps lents. */
function brut(o: { headers: Record<string, string | number>; morceaux: Array<string | Buffer>; pause?: number }): Promise<{ status: number; body: string }> {
  return new Promise((res, rej) => {
    const u = new URL(v.url), q = request({ host: u.hostname, port: u.port, path: ROUTE, method: 'POST', headers: { cookie: v.session, 'x-odin': '1', 'content-type': 'application/json', ...o.headers } }, (r) => {
      const b: Buffer[] = []; r.on('data', (c) => b.push(c)); r.on('end', () => res({ status: r.statusCode ?? 0, body: Buffer.concat(b).toString('utf8') }));
    });
    q.on('error', (e) => rej(e));
    void (async () => { for (const m of o.morceaux) { if (q.destroyed) return; q.write(m); if (o.pause) await new Promise((r) => setTimeout(r, o.pause)); } q.end(); })();
  });
}

before(async () => {
  for (const k of ['log', 'error', 'warn'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['var', 'gladsheim', 'midgard', 'appareils'].includes(m.id)) });
  const va = valhallaOf()!;
  for (const [login, applis] of [['membre-r', ['odin', 'gladsheim', 'midgard']], ['membre-s', ['odin']]] as const) {
    assert.equal((await va.act('var', 'ajouter', { login, nom: login, groupes: 'invite', mot_de_passe: MDP })).ok, true);
    for (const appli of applis) assert.equal((await va.act('var', 'donner_acces', { appli, qui: `@${login}` })).ok, true);
  }
  lierProprietaire(persona()!);
  membre = await entrer('membre-r'); membreSansHestia = await entrer('membre-s');
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'T1', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'T2', droits: 'complet' })).data as { key: string }).key;
  va.ctx('appareils').saveSettings({ devices: {
    l1: { id: 'l1', name: 'Lampe essai', kind: 'light', room: '', network: 'MQTT', state: 'OFF', stateTopic: 'a/b', commandTopic: 'a/c' },
    s1: { id: 's1', name: 'Verrou essai', kind: 'serrure', room: '', network: 'MQTT', state: 'locked', stateTopic: 'a/d', commandTopic: 'a/e' },
  } });
  const g = va.ctx('gladsheim'), e = P.ecrirePlan(g.home, g.dir, PLAN, 0); assert.ok(e.ok);
  arret = P.suivreEcritures(g.dir, (_texte, plan) => { suites.push(String(plan.rev)); });
});
beforeEach(() => remettre());
after(async () => { arret(); await tt.end(); Object.assign(console, orig); });

test('corps en morceaux sans longueur, longueur mensongère, JSON très profond : refus, Odin répond encore, rien n\'est écrit', async () => {
  const avant = JSON.stringify(disque().plan), un = 'x'.repeat(256 * 1024);
  // Sans Content-Length (morceaux) : compté en lisant.
  const r1 = await brut({ headers: { 'transfer-encoding': 'chunked' }, morceaux: ['{"plan":{},"rev":0,"b":"', ...Array.from({ length: Math.ceil(CORPS_PLAN_MAX / un.length) + 1 }, () => un), '"}'] }).catch((e) => ({ status: -1, body: String(e) }));
  assert.equal(r1.status, 413, `morceaux : ${r1.body.slice(0, 120)}`);
  // Longueur annoncée petite, corps plus long : Node coupe au Content-Length annoncé ; le reste n'est pas lu comme un plan.
  const r2 = await brut({ headers: { 'content-length': 5 }, morceaux: ['{"pl', 'an":{},"rev":0}'] }).catch((e) => ({ status: -1, body: String(e) }));
  assert.ok([400, -1].includes(r2.status), `longueur mensongère : ${r2.status}`);
  // JSON très profond (moins de 2 Mo) : JSON.parse le lit, validerPlan le refuse sans pile débordée.
  const profond = `{"plan":{"pieces":[${'['.repeat(400_000)}${']'.repeat(400_000)}]},"rev":${disque().plan.rev}}`;
  assert.ok(profond.length < CORPS_PLAN_MAX);
  const r3 = await v.json(ROUTE, profond);
  assert.equal(r3.status, 400, JSON.stringify(r3.body).slice(0, 200)); assert.equal(r3.body.erreur, 'pas_un_objet');
  const objetProfond = `{"plan":{"style":{"mur":${'{"a":'.repeat(200_000)}1${'}'.repeat(200_000)}}},"rev":${disque().plan.rev}}`;
  const r4 = await v.json(ROUTE, objetProfond); assert.equal(r4.status, 400); assert.equal(r4.body.erreur, 'couleur');
  // Odin répond toujours.
  assert.equal((await v.json(ROUTE)).status, 200);
  inchange(avant, 'corps retors');
});

test('un corps lent ne bloque pas les autres demandes ; il est ensuite traité normalement', async () => {
  const p = disque().plan, corps = JSON.stringify({ plan: { ...PLAN, pieces: [{ ...PLAN.pieces[0], nom: 'Lente' }] }, rev: p.rev });
  const morceaux = corps.match(/.{1,40}/gs)!.slice(0, 30), reste = corps.slice(morceaux.join('').length);
  const lent = brut({ headers: { 'content-length': Buffer.byteLength(corps) }, morceaux: [...morceaux, reste], pause: 40 });
  const t0 = performance.now(); const autre = await v.json(ROUTE); const duree = performance.now() - t0;
  assert.equal(autre.status, 200); assert.ok(duree < 1000, `une lecture pendant un corps lent : ${duree} ms`);
  const r = await lent; assert.equal(r.status, 200, r.body);
  assert.equal(disque().plan.pieces[0].nom, 'Lente'); assert.deepEqual(suites, [String(p.rev + 1)]); suites.length = 0;
});

test('deux enregistrements en même temps sur la même version : un seul passe ; versions passée, future, négative, énorme', async () => {
  const p = disque().plan;
  const a = { plan: { ...PLAN, pieces: [{ ...PLAN.pieces[0], nom: 'A' }] }, rev: p.rev }, b = { plan: { ...PLAN, pieces: [{ ...PLAN.pieces[0], nom: 'B' }] }, rev: p.rev };
  const [ra, rb] = await Promise.all([v.json(ROUTE, a), v.json(ROUTE, b)]);
  assert.deepEqual([ra.status, rb.status].sort(), [200, 409]);
  const gagnant = ra.status === 200 ? 'A' : 'B'; assert.equal(disque().plan.pieces[0].nom, gagnant); assert.deepEqual(suites, [String(p.rev + 1)]); suites.length = 0;
  const avant = JSON.stringify(disque().plan), rev = disque().plan.rev;
  for (const [r, statut] of [[rev - 1, 409], [rev + 1, 409], [rev + 1000, 409], [-1, 400], [Number.MAX_SAFE_INTEGER + 2, 400], [1e300, 400], ['1', 400], [null, 400], [true, 400]] as const) {
    const x = await v.json(ROUTE, { plan: PLAN, rev: r }); assert.equal(x.status, statut, String(r));
  }
  inchange(avant, 'versions');
});

test('types de contenu trompeurs, en-tête x-odin faux : refus avant toute lecture', async () => {
  const avant = JSON.stringify(disque().plan), corps = JSON.stringify({ plan: PLAN, rev: disque().plan.rev });
  const essai = (h: Record<string, string>) => fetch(`${v.url}${ROUTE}`, { method: 'POST', headers: { cookie: v.session, ...h }, body: corps }).then((r) => r.status);
  for (const ct of ['application/jsonx', 'text/plain; x=application/json', 'multipart/form-data; boundary=application/json', 'application/x-www-form-urlencoded', ''])
    assert.equal(await essai({ 'x-odin': '1', 'content-type': ct }), 415, ct);
  for (const xo of ['0', 'true', '11', '01', '']) assert.equal(await essai({ 'x-odin': xo, 'content-type': 'application/json' }), 403, `x-odin=${xo}`);
  inchange(avant, 'en-têtes');
});

test('un lien « déjà gardé » forgé : ancien identifiant d\'objet, autre appareil ou autre sorte : vérifié, refusé', async () => {
  const avant = JSON.stringify(disque().plan), rev = disque().plan.rev;
  const essais: Array<[(o: typeof PLAN.objets) => void, string]> = [
    // o1 était relié à la lampe : même identifiant, la serrure s1 glissée dessous (sorte lumière) : genre.
    [(o) => { o[0].appareil = 's1'; }, 'genre'],
    // o1 devient une serrure, toujours sur la lampe : la paire change, donc vérifiée : genre.
    [(o) => { o[0].sorte = 'serrure'; }, 'genre'],
    // o2 (prise, appareil parti) : la paire gardée telle quelle passerait ; une prise sur la lampe ne passe pas.
    [(o) => { delete (o[0] as { appareil?: string }).appareil; o[1].appareil = 'l1'; }, 'genre'],
    // Un objet NEUF qui prend l'identifiant de l'ancien lien et son appareil, mais une autre sorte : vérifié.
    [(o) => { o[1].sorte = 'serrure'; }, 'appareil_inconnu'],
  ];
  for (const [f, erreur] of essais) {
    const plan = JSON.parse(JSON.stringify(PLAN)) as typeof PLAN; plan.pieces[0].nom = disque().plan.pieces[0].nom; f(plan.objets);
    const r = await v.json(ROUTE, { plan, rev }); assert.equal(r.status, 400, erreur); assert.equal(r.body.erreur, erreur, JSON.stringify(r.body));
  }
  inchange(avant, 'liens forgés');
});

test('tablettes, membre avec ou sans Hestia, membre + en-têtes forgés : jamais d\'écriture, jamais la liste', async () => {
  const avant = JSON.stringify(disque().plan), corps = { plan: PLAN, rev: disque().plan.rev };
  const essais: Array<[Record<string, string>, number]> = [
    [{ cookie: '', 'x-odin-maison': cleMaison }, 401], [{ cookie: '', 'x-odin-maison': cleComplet }, 401],
    [{ cookie: membre, 'x-odin-maison': cleComplet }, 403], [{ cookie: membreSansHestia }, 403],
    [{ cookie: `${membre}; ${v.session.replace(/=.*/, '=faux')}` }, 403], [{ cookie: membre, 'x-odin': '1', 'x-forwarded-for': '192.0.2.7' }, 403],
  ];
  for (const [h, statut] of essais) {
    const r = await v.json(ROUTE, corps, h); assert.equal(r.status, statut, JSON.stringify(h));
    const l = await v.json(`${ROUTE}&liste=appareils`, undefined, h); assert.ok([401, 403].includes(l.status), `liste ${JSON.stringify(h)}`);
    assert.ok(!/Lampe|Verrou|"l1"|"s1"/.test(JSON.stringify(l.body)));
  }
  inchange(avant, 'publics');
});

test('la liste des appareils : rien quand Hestia est désactivée (comme le plan)', async () => {
  const va = valhallaOf()!; await va.activer('gladsheim', false);
  try {
    const l = await v.json(`${ROUTE}&liste=appareils`);
    assert.ok(!/Lampe|Verrou|"l1"|"s1"/.test(JSON.stringify(l.body)), JSON.stringify(l.body));
    assert.equal(l.status, 409); assert.equal(l.body.erreur, 'eteinte');
  } finally { await va.activer('gladsheim', true); }
  const l = await v.json(`${ROUTE}&liste=appareils`); assert.equal(l.status, 200); assert.equal(l.body.lus, true);
});

// ------------------------------------------------------------------ ses réponses du 30/11 (QCM du lot 56)
test('un appareil relié deux fois : refusé à l\'écriture (chemin du second objet) ; un plan gardé avec un doublon reste lisible', async () => {
  const avant = JSON.stringify(disque().plan), rev = disque().plan.rev;
  const double = JSON.parse(JSON.stringify(PLAN)) as typeof PLAN;
  double.objets.push({ id: 'o3', sorte: 'ruban', nom: '', niveau: 0, x: 3, y: 1, tourne: false, appareil: 'l1' });
  const r = await v.json(ROUTE, { plan: double, rev });
  assert.equal(r.status, 400); assert.deepEqual(r.body, { ok: false, erreur: 'appareil_double', chemin: 'objets.2.appareil' });
  // Même un doublon sur un lien déjà gardé (« parti ») : refusé.
  const double2 = JSON.parse(JSON.stringify(PLAN)) as typeof PLAN;
  double2.objets.push({ id: 'o4', sorte: 'prise', nom: '', niveau: 0, x: 3, y: 2, tourne: false, appareil: 'parti' });
  assert.equal((await v.json(ROUTE, { plan: double2, rev })).body.erreur, 'appareil_double');
  inchange(avant, 'doublon');
  // Un plan déjà gardé avec un doublon (écrit hors de la route) : il se lit, se visite, et se corrige en l'aménageant.
  const g = valhallaOf()!.ctx('gladsheim'); assert.ok(P.ecrirePlan(g.home, g.dir, double, rev).ok); suites.length = 0;
  assert.equal(P.lirePlan(g.home, g.dir).etat, 'ok'); const vu = await v.json(ROUTE); assert.equal(vu.status, 200); assert.equal(vu.body.etat, 'ok');
  const corrige = await v.json(ROUTE, { plan: PLAN, rev: rev + 1 }); assert.equal(corrige.status, 200, JSON.stringify(corrige.body));
});

test('plan illisible : « Recommencer un plan » (propriétaire seul) écrit un plan vide ; l\'illisible reste gardé à côté, octet pour octet', async () => {
  const { readFileSync, writeFileSync, existsSync } = await import('node:fs'); const { join } = await import('node:path');
  const g = valhallaOf()!.ctx('gladsheim'), f = join(g.dir, P.FICHIER_PLAN), abime = 'ceci-ne-se-dechiffre-pas';
  writeFileSync(f, abime); assert.equal(P.lirePlan(g.home, g.dir).etat, 'illisible');
  const vu = await v.json(ROUTE); assert.equal(vu.body.etat, 'illisible'); assert.equal(vu.body.qui, 'proprietaire');
  const vide = { v: 1, niveaux: 1, style: {}, pieces: [], objets: [] };
  // Un membre (avec Hestia), une tablette, la clé d'accès : refusés, le fichier abîmé n'est pas touché, aucune copie.
  for (const h of [{ cookie: membre }, { cookie: '', 'x-odin-maison': cleComplet }, { cookie: '', authorization: `Bearer ${v.token}` }] as Array<Record<string, string>>) {
    assert.ok([401, 403].includes((await v.json(ROUTE, { plan: vide, rev: 0 }, h)).status), JSON.stringify(h));
    assert.equal(readFileSync(f, 'utf8'), abime); assert.ok(!existsSync(`${f}.illisible`)); assert.deepEqual(suites, []);
  }
  // Le propriétaire : version 1, plan vide ; l'illisible gardé à côté tel quel ; la copie part vers la base.
  const r = await v.json(ROUTE, { plan: vide, rev: 0 }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body, { ok: true, rev: 1 });
  assert.equal(readFileSync(`${f}.illisible`, 'utf8'), abime);
  const l = P.lirePlan(g.home, g.dir); assert.notEqual(l.etat, 'illisible'); assert.deepEqual((l as { plan: P.PlanMaison }).plan.pieces, []);
  assert.deepEqual(suites, ['1']); suites.length = 0;
  // Remettre le plan des autres essais par-dessus (version 1).
  assert.ok(P.ecrirePlan(g.home, g.dir, PLAN, 1).ok); suites.length = 0;
});

test('la page : une pièce supprimée emporte ses objets après confirmation ; un appareil déjà relié est grisé ; « Recommencer » au propriétaire seul', async () => {
  const { readFileSync } = await import('node:fs');
  const SRC = readFileSync(new URL('../src/web/pages/maison-3d.js', import.meta.url), 'utf8');
  assert.match(SRC, /E\.question = \{ sorte: 'piece', id: o\.id, n: E\.plan\.objets\.filter\(\(x\) => pieceDeObjet\(x\) === o\)\.length \}/);
  assert.match(SRC, /noter\(\); E\.plan\.pieces = E\.plan\.pieces\.filter\(\(x\) => x !== p\); E\.plan\.objets = E\.plan\.objets\.filter\(\(x\) => !dedans\.has\(x\)\);/, 'un seul pas d\'annulation');
  assert.match(SRC, /poses\.map\(\(a\) => \[a\.id, a\.nom, true\]\)/); assert.match(SRC, /disabled: off \? true : null/);
  assert.match(SRC, /if \(r\?\.qui !== 'proprietaire'\) return texte;/);
  assert.equal([...SRC.matchAll(/method:\s*'POST'/g)].length, 1, 'une seule écriture, partagée');
  for (const m of ['Recommencer un plan', 'Garder la pièce', 'appareil_double', 'Garder le plan tel quel']) assert.ok(SRC.includes(m), m);
});
