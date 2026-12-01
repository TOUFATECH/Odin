// L'écran de la maison : créer et modifier une scène (lot 47b ; sa réponse du 01/12 : « Oui, construis-le », « avec ta
// session seulement, jamais depuis une tablette au mur »). Par le VRAI serveur d'un Odin d'essai, avec de faux appareils
// sur son vrai relais (aucun vrai appareil).
// Les lignes de src/valhalla/modules/midgard.ts (montrées au propriétaire, posées le 01/12) : « Créer une scène » passe
// par avecGardeScene, et les trois actions de l'écran (ACTIONS_SCENES_ECRAN) suivent. Le premier essai le vérifie.
// - Créer, modifier (nom, étapes ajoutées, retirées, réordonnées, une valeur changée), supprimer ; la donnée rangée n'a
//   que le nom et les étapes (aucune phrase) ; deux scènes du même nom : refusé ; un double envoi ne crée pas deux scènes.
// - Une étape qui pilote une autre appli (créée dans Odin) est gardée telle quelle ; l'écran ne peut pas en ajouter ni
//   changer sa valeur. Une scène changée entre-temps : rien n'est écrit.
// - Une scène qui ouvre la maison : la vérification le dit ; la lancer redemande l'accord, sans accord rien ne part.
// - Qui peut écrire : sa session seulement. Un membre (avec ou sans le droit sur la maison), une clé d'accès, sans
//   session, une tablette « maison » ET une tablette « complet » (par ses routes : bouton, bouton d'une page de l'écran,
//   parole), une automatisation, un réflexe, Odin seul, une conversation marquée, une autre appli : refusés, rien n'est écrit.
// - Une entrée hostile est refusée en entier, sans rien écrire (relecture du lot) ; ce qui lance une scène par son nom est
//   nommé avant de la renommer ou de la supprimer ; une scène supprimée qu'un bouton lance encore : le bouton le dit.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ACTIONS_SCENES_ECRAN, ORDRES_SORTES, ordrePermis, preparerScene } from '../src/valhalla/maison-scenes.ts';
import { parTablette } from '../src/valhalla/gjoll/session.ts';
import * as A from '../src/valhalla/modules/appareils.ts';
import { midgard } from '../src/valhalla/modules/midgard.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import type { ModCtx } from '../src/valhalla/types.ts';
import { T as Banc } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';

const tt = new Banc(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, membre = '', membreSansMaison = '', cleMaison = '', cleComplet = '';
const MDP = 'un-boutre-blanc-au-large-du-recif-58';
const recus: Array<[string, string]> = [];
const reglages: Record<string, unknown> = { port: 0 };
const ctxRelais = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date() } as unknown as ModCtx;
const annonce = (type: string, obj: string, piece: string, plus: Record<string, unknown> = {}) => A.brokerOf()!.publish(`decouverte/${type}/essai/${obj}/config`, JSON.stringify({ unique_id: `essai_${obj}`, name: `Appareil ${obj}`, state_topic: `essai/${obj}/etat`, ...(type === 'sensor' ? {} : { command_topic: `essai/${obj}/cmd` }), device: { suggested_area: piece }, ...plus }));
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string, mdp: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' }); assert.equal(r.status, 303);
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: mdp }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}
const attendre = async (f: () => boolean, ms = 3000) => { for (let i = 0; i < ms / 100 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); };

before(async () => {
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => ['gladsheim', 'midgard', 'var', 'apparence'].includes(m.id)) });
  const va = valhallaOf()!;
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-e', nom: 'Membre E', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'gladsheim', 'midgard']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-e' })).ok, true);
  lierProprietaire(persona()!);
  membre = await entrer('membre-e', MDP); assert.ok(membre);
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-f', nom: 'Membre F', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  assert.equal((await va.act('var', 'donner_acces', { appli: 'odin', qui: '@membre-f' })).ok, true);
  membreSansMaison = await entrer('membre-f', MDP); assert.ok(membreSansMaison);
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctxRelais);
  A.brokerOf()!.on('essai/+/cmd', (m: { topic: string; payload: Buffer }) => { recus.push([m.topic.split('/')[1], m.payload.toString()]); });
  annonce('light', 'l1', 'Pièce A'); annonce('lock', 'k1', 'Pièce A'); annonce('switch', 'p1', 'Pièce B'); annonce('sensor', 's1', 'Pièce B', { unit_of_measurement: '°C' });
  for (const [o, e] of [['l1', 'OFF'], ['k1', 'LOCKED'], ['p1', 'OFF'], ['s1', '21']]) A.brokerOf()!.publish(`essai/${o}/etat`, e);
  await attendre(() => A.allDevices().length >= 4);
});
after(async () => { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; await tt.end(); Object.assign(console, orig); });

type Rep = { status: number; body: Record<string, any> };
const act = (action: string, input: Record<string, unknown>, h: Record<string, string> = {}) => v.json('/api/valhalla/act', { module: 'midgard', action, input }, h) as Promise<Rep>;
const etat = (h: Record<string, string> = {}) => v.json('/api/maison/etat', undefined, h) as Promise<Rep>;
const rangees = () => (valhallaOf()!.ctx('midgard').settings.scenes as Array<{ name: string; steps: Array<Record<string, string>> }> | undefined) ?? [];
const vuDe = async (nom: string) => JSON.stringify(((await etat()).body.scenesEtapes as any[]).find((x) => x.nom === nom)?.etapes ?? null);
const poser = (scenes: unknown[]) => valhallaOf()!.ctx('midgard').saveSettings({ scenes });

// ------------------------------------------------------------------ la règle, seule (sans serveur)

test('la préparation : une étape neuve est un appareil de la maison qui se commande, jamais une autre appli ni un capteur', () => {
  const app = [{ id: 'a1', name: 'Lampe', kind: 'lumière' }, { id: 's1', name: 'Sonde', kind: 'capteur' }], vue = () => null, sens = () => undefined;
  assert.equal(preparerScene({ nom: 'X', etapes: [{ appareil: 'gladsheim.theme', valeur: 'verre' }] }, [], app, vue, sens).ok, false);
  assert.deepEqual(preparerScene({ nom: 'X', etapes: [{ appareil: 's1', valeur: 'on' }] }, [], app, vue, sens), { ok: false, code: 'appareil_lecture', place: 0 });
  assert.deepEqual(preparerScene({ nom: 'X', etapes: '[{"appareil":"a1","valeur":"on"}]' }, [], app, vue, sens), { ok: true, scene: { name: 'X', steps: [{ appareil: 'a1', valeur: 'on' }] }, place: 0, ouvrent: [] });
  assert.deepEqual(preparerScene({ nom: '  ', etapes: [] }, [], app, vue, sens), { ok: false, code: 'nom_vide' });
  assert.deepEqual(preparerScene({ nom: 'X', etapes: [] }, [], app, vue, sens), { ok: false, code: 'etapes_vides' });
  assert.deepEqual(preparerScene({ nom: 'x', etapes: [{ appareil: 'a1', valeur: 'on' }] }, [{ name: 'X', steps: [] }], app, vue, sens), { ok: false, code: 'nom_pris' });
  // Une même étape gardée deux fois : refusé (on ne double pas une étape rangée en douce).
  assert.equal(preparerScene({ nom: 'X', ancien: 'X', vu: 'null', etapes: [{ garder: 0 }, { garder: 0 }] }, [{ name: 'X', steps: [{ appareil: 'a1', valeur: 'on' }] }], app, vue, sens).ok, false);
});

test('les lignes de midgard.ts sont posées : « Créer une scène » est « propriétaire seul » et gardée, les trois actions de l\'écran suivent', () => {
  const ids = midgard.actions.map((a) => a.id), i = ids.indexOf('creer_scene');
  assert.deepEqual(ids.slice(i, i + 4), ['creer_scene', 'verifier_scene', 'enregistrer_scene', 'supprimer_scene']);
  assert.equal(midgard.actions[i].proprietaireSeul, true);
  for (const a of ACTIONS_SCENES_ECRAN) { assert.equal(a.proprietaireSeul, true, a.id); assert.ok(!a.grave, a.id); }
});

test('ce qu\'un appareil sait faire : les ordres de sa sorte et de ses réglages fins, les mêmes que la fenêtre de l\'écran', () => {
  // La fenêtre (pages/maison-scenes.js) et le serveur ont la même liste d'ordres par sorte.
  const bac: Record<string, any> = { window: {}, document: {} }; vm.runInNewContext(readFileSync('src/web/pages/maison-scenes.js', 'utf8'), bac);
  const page = bac.window.OdinMaisonScenes, sortes = Object.keys(ORDRES_SORTES);
  for (const k of sortes) assert.deepEqual(JSON.parse(JSON.stringify(page.choixDe({ kind: k }).map((x: string[]) => x[0]))), [...ORDRES_SORTES[k]], k);
  // Ses réglages fins : chaque ordre que la fenêtre propose passe ; hors des bornes ou de la liste, non.
  const fins = { intensite: { commande: true, min: 0, max: 100 }, blanc: { commande: true, min: 2000, max: 6500, unite: 'K' }, consigne: { commande: true, min: 7, max: 30, pas: 0.5 }, effet: { commande: true, liste: ['arc'] }, mode: { commande: true, liste: ['eco'] }, position: { commande: false, min: 0, max: 100 } };
  for (const [v] of page.choixDe({ kind: 'lumière', fins: { reglages: fins } })) assert.equal(ordrePermis('lumière', fins, v), true, v);
  for (const v of ['101 %', '1000K', '31', 'effet:autre', 'mode:turbo', 'ouvre', 'ON', '{"state":"ON"}', 'on;off', '']) assert.equal(ordrePermis('lumière', fins, v), false, v);
  assert.equal(ordrePermis('volet', { position: { commande: false, min: 0, max: 100 } }, '40 %'), false, 'un réglage qui ne se commande pas');
  assert.equal(ordrePermis('capteur', undefined, 'on'), false);
});

test('une entrée hostile est refusée en entier, sans rien écrire', async () => {
  const avant = JSON.stringify(rangees()), proto = JSON.stringify(Object.prototype);
  const cas: Array<[string, Record<string, unknown>, string]> = [
    ['nom énorme', { nom: 'x'.repeat(5000), etapes: [{ appareil: 'essai_l1', valeur: 'on' }] }, 'nom_long'],
    ['41 étapes', { nom: 'Mille', etapes: Array.from({ length: 41 }, () => ({ appareil: 'essai_l1', valeur: 'on' })) }, 'trop_d_etapes'],
    ['appareil inconnu', { nom: 'Z', etapes: [{ appareil: 'essai_zz', valeur: 'on' }] }, 'appareil_inconnu'],
    ['« appli.action » comme étape neuve', { nom: 'Z', etapes: [{ appareil: 'essai_l1', valeur: 'on' }, { appareil: 'gladsheim.theme', valeur: 'verre' }] }, 'appareil_inconnu'],
    ['valeur hors de ce que l\'appareil sait faire', { nom: 'Z', etapes: [{ appareil: 'essai_l1', valeur: 'mode:turbo' }] }, 'valeur_inconnue'],
    ['message forgé', { nom: 'Z', etapes: [{ appareil: 'essai_k1', valeur: '{"state":"UNLOCK"}' }] }, 'valeur_inconnue'],
    ['valeur longue', { nom: 'Z', etapes: [{ appareil: 'essai_l1', valeur: 'o'.repeat(41) }] }, 'valeur_longue'],
    ['« garder » sans scène modifiée', { nom: 'Z', etapes: [{ garder: 0 }] }, 'etape_inconnue'],
    ['étape qui n\'est pas un objet', { nom: 'Z', etapes: ['essai_l1 = on'] }, 'etape_illisible'],
    ['étapes illisibles', { nom: 'Z', etapes: '{pas du json' }, 'etapes_illisibles'],
    ['nom fait de caractères de contrôle', { nom: '\u0007\u0000 \u001b', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] }, 'nom_vide'],
  ];
  // 10 000 étapes : la règle les refuse ; par le serveur, la demande est trop grosse et n'est même pas lue.
  assert.deepEqual(preparerScene({ nom: 'Mille', etapes: Array.from({ length: 10_000 }, () => ({ appareil: 'essai_l1', valeur: 'on' })) }, [], [{ id: 'essai_l1', name: 'L', kind: 'lumière' }], () => null, () => undefined), { ok: false, code: 'trop_d_etapes' });
  const gros = await act('enregistrer_scene', { nom: 'Mille', etapes: Array.from({ length: 10_000 }, () => ({ appareil: 'essai_l1', valeur: 'on' })) }, { connection: 'close' });
  assert.notEqual(gros.body.ok, true); assert.equal(JSON.stringify(rangees()), avant);
  for (const [quoi, input, code] of cas) {
    const r = await act('enregistrer_scene', input);
    assert.equal(r.body.ok, false, `${quoi} : ${JSON.stringify(r.body).slice(0, 200)}`); assert.equal(r.body.data?.code, code, quoi);
  }
  // __proto__ dans une étape ou comme nom : du texte, rien d'autre ; le HTML d'un nom : rangé tel quel (la page l'écrit en texte).
  const r = await act('enregistrer_scene', { nom: '__proto__', etapes: JSON.parse('[{"__proto__":{"pollue":1},"appareil":"essai_l1","valeur":"on"}]') });
  assert.equal(r.body.ok, true, JSON.stringify(r.body)); assert.equal(JSON.stringify(Object.prototype), proto); assert.equal(({} as Record<string, unknown>).pollue, undefined);
  assert.deepEqual(rangees().at(-1), { name: '__proto__', steps: [{ appareil: 'essai_l1', valeur: 'on' }] });
  const h = await act('enregistrer_scene', { nom: '<img src=x onerror=alert(1)>\u0007B', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] });
  assert.equal(h.body.ok, true); assert.equal(rangees().at(-1)?.name, '<img src=x onerror=alert(1)> B', 'un caractère de contrôle devient une espace');
  poser(JSON.parse(avant));
});

// ------------------------------------------------------------------ par le vrai serveur : sa session

test('zéro scène : aucune scène de départ ni de la maquette ; la vérification à vide dit que l\'écriture est branchée, sans rien écrire', async () => {
  const r = await etat();
  assert.deepEqual(r.body.scenes, []); assert.deepEqual(r.body.scenesEtapes, []);
  const s = await act('verifier_scene', {});
  assert.equal(s.body.ok, true, JSON.stringify(s.body)); assert.equal(s.body.data.valide, false);
  assert.deepEqual(rangees(), [], 'rien d\'écrit');
});

test('créer : le nom et les étapes choisies, rien d\'autre dans la donnée ; un double envoi ne crée pas deux scènes ; le même nom (autre casse) : refusé', async () => {
  const corps = { nom: 'Soirée', etapes: [{ appareil: 'essai_l1', valeur: 'on' }, { appareil: 'essai_p1', valeur: 'off' }] };
  const [a, b] = await Promise.all([act('enregistrer_scene', corps), act('enregistrer_scene', corps)]);
  assert.deepEqual([a.body.ok, b.body.ok].sort(), [false, true], 'un des deux envois seulement');
  assert.match(String((a.body.ok ? b : a).body.text), /déjà ce nom/);
  assert.deepEqual(rangees(), [{ name: 'Soirée', steps: [{ appareil: 'essai_l1', valeur: 'on' }, { appareil: 'essai_p1', valeur: 'off' }] }], 'le nom et les étapes, sans phrase');
  const c = await act('enregistrer_scene', { ...corps, nom: 'SOIRÉE' });
  assert.equal(c.body.ok, false); assert.equal(c.body.data.code, 'nom_pris');
  // Un capteur, une autre appli, un appareil inconnu : refusés, rien d'écrit.
  for (const [appareil, code] of [['essai_s1', 'appareil_lecture'], ['gladsheim.theme', 'appareil_inconnu'], ['nulle-part', 'appareil_inconnu']]) {
    const r = await act('enregistrer_scene', { nom: `Essai ${code}`, etapes: [{ appareil, valeur: 'on' }] });
    assert.equal(r.body.ok, false, appareil); assert.equal(r.body.data.code, code, appareil);
  }
  assert.equal(rangees().length, 1);
  // Ce que l'écran reçoit : les étapes, jamais une phrase.
  assert.doesNotMatch(JSON.stringify((await etat()).body.scenesEtapes), /étape|accord|Ouvre la maison|lancée|Allumer/);
});

test('modifier : renommer, réordonner, changer une valeur, ajouter, retirer ; l\'étape d\'une autre appli (créée dans Odin) est gardée telle quelle', async () => {
  const va = valhallaOf()!;
  assert.equal((await va.act('midgard', 'creer_scene', { nom: 'Film', etapes: 'essai_l1 = off\ngladsheim.theme = verre\nAppareil p1 = on' })).ok, true, 'créée dans Odin, comme avant');
  const vu = await vuDe('Film');
  // L'étape d'une autre appli : sa valeur ne change pas d'ici.
  const autre = await act('enregistrer_scene', { nom: 'Film', ancien: 'Film', vu, etapes: [{ garder: 0 }, { garder: 1, valeur: 'clair' }, { garder: 2 }] });
  assert.equal(autre.body.ok, false); assert.equal(autre.body.data.code, 'etape_autre_appli');
  // Réordonner (l'autre appli d'abord), changer la valeur de l'appareil écrit par son nom, retirer essai_l1, ajouter la serrure qui verrouille.
  const r = await act('enregistrer_scene', { nom: 'Cinéma', ancien: 'Film', vu, etapes: [{ garder: 1 }, { garder: 2, valeur: 'off' }, { appareil: 'essai_k1', valeur: 'verrouille' }] });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.deepEqual(rangees().find((x) => x.name === 'Cinéma'), { name: 'Cinéma', steps: [{ appareil: 'gladsheim.theme', valeur: 'verre' }, { appareil: 'Appareil p1', valeur: 'off' }, { appareil: 'essai_k1', valeur: 'verrouille' }] }, 'l\'autre appli, telle quelle ; l\'appareil gardé par son nom');
  assert.equal(rangees().some((x) => x.name === 'Film'), false, 'renommée, pas copiée');
  assert.deepEqual(rangees().map((x) => x.name), ['Soirée', 'Cinéma'], 'à sa place');
  // Changée entre-temps (ce que l'écran a vu n'est plus vrai) : rien n'est écrit.
  const avant = JSON.stringify(rangees());
  const vieux = await act('enregistrer_scene', { nom: 'Cinéma 2', ancien: 'Cinéma', vu, etapes: [{ garder: 0 }] });
  assert.equal(vieux.body.ok, false); assert.equal(vieux.body.data.code, 'change_entre_temps'); assert.equal(JSON.stringify(rangees()), avant);
  // Le nom d'une autre scène : refusé.
  const pris = await act('enregistrer_scene', { nom: 'soirée', ancien: 'Cinéma', vu: await vuDe('Cinéma'), etapes: [{ garder: 0 }] });
  assert.equal(pris.body.data.code, 'nom_pris'); assert.equal(JSON.stringify(rangees()), avant);
});

test('une scène qui ouvre la maison : la vérification le dit étape par étape ; enregistrée, la lancer redemande l\'accord, sans accord rien ne part', async () => {
  const corps = { nom: 'Je rentre', etapes: [{ appareil: 'essai_l1', valeur: 'on' }, { appareil: 'essai_k1', valeur: 'deverrouille' }] };
  const s = await act('verifier_scene', corps);
  assert.deepEqual(s.body.data, { valide: true, ouvre: true, ouvrent: [1] });
  assert.equal(rangees().some((x) => x.name === 'Je rentre'), false, 'vérifier n\'écrit rien');
  const r = await act('enregistrer_scene', corps);
  assert.equal(r.body.ok, true); assert.match(String(r.body.text), /accord à chaque lancement/);
  recus.length = 0;
  const l = await v.json('/api/maison/scene', { scene: 'Je rentre' }) as Rep;
  assert.equal(l.body.ok, false); assert.match(String(l.body.confirm), /déverrouiller/);
  await new Promise((x) => setTimeout(x, 300)); assert.deepEqual(recus, [], 'sans accord, rien ne part');
  assert.equal(((await etat()).body.scenesEtapes as any[]).find((x) => x.nom === 'Je rentre').ouvre, true);
});

test('supprimer : par son nom, avec ce que l\'écran a vu ; une scène inconnue ou changée : refusé, rien n\'est retiré', async () => {
  const avant = rangees().length;
  assert.equal((await act('supprimer_scene', { nom: 'Inconnue', vu: 'null' })).body.data.code, 'scene_inconnue');
  assert.equal((await act('supprimer_scene', { nom: 'Je rentre', vu: '[]' })).body.data.code, 'change_entre_temps');
  assert.equal(rangees().length, avant);
  const r = await act('supprimer_scene', { nom: 'Je rentre', vu: await vuDe('Je rentre') });
  assert.equal(r.body.ok, true); assert.equal(rangees().length, avant - 1); assert.equal(rangees().some((x) => x.name === 'Je rentre'), false);
});

// ------------------------------------------------------------------ par le vrai serveur : les autres publics

test('un membre, une clé d\'accès, sans session : refusés, rien n\'est écrit ni retiré (les trois actions et « Créer une scène »)', async () => {
  const avant = JSON.stringify(rangees()), vu = await vuDe('Soirée');
  const essais: Array<[string, Record<string, unknown>]> = [
    ['enregistrer_scene', { nom: 'Pirate', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] }], ['enregistrer_scene', { nom: 'Pirate', ancien: 'Soirée', vu, etapes: [{ garder: 0 }] }],
    ['supprimer_scene', { nom: 'Soirée', vu }], ['verifier_scene', { nom: 'Pirate', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] }], ['creer_scene', { nom: 'Pirate', etapes: 'essai_l1 = on' }],
  ];
  for (const [qui, h] of [['membre', { cookie: membre }], ['membre sans le droit sur la maison', { cookie: membreSansMaison }], ['session + clé d\'accès', { authorization: `Bearer ${v.token}` }], ['clé d\'accès', { cookie: '', authorization: `Bearer ${v.token}` }], ['sans session', { cookie: '' }]] as Array<[string, Record<string, string>]>) {
    for (const [a, input] of essais) {
      const r = await act(a, input, h);
      assert.notEqual(r.body.ok, true, `${qui}, ${a} : ${JSON.stringify(r.body)}`);
      assert.doesNotMatch(JSON.stringify(r.body), /essai_l1|valide/, `${qui}, ${a} : rien de lu`);
    }
  }
  assert.equal(JSON.stringify(rangees()), avant, 'rien n\'a changé');
});

test('une tablette « maison » ET une tablette « complet » : leurs boutons (« Créer une scène », « Enregistrer une scène ») et la parole n\'écrivent rien', async () => {
  const va = valhallaOf()!, avant = JSON.stringify(rangees());
  // Deux boutons de l'écran posés par lui (Hestia) : ils pointent sur les actions d'écriture.
  for (const [nom, action, reglages] of [['B creer', 'creer_scene', 'nom=Pirate1\netapes=essai_l1 = on'], ['B enreg', 'enregistrer_scene', 'nom=Pirate2\netapes=[{"appareil":"essai_l1","valeur":"on"}]']]) assert.equal((await va.act('gladsheim', 'bouton', { nom, appli: 'midgard', action, reglages })).ok, true, nom);
  const tiles = (va.ctx('gladsheim').settings.tiles as Array<{ id: string; label: string }>).filter((t) => t.label.startsWith('B '));
  for (const [qui, cle] of [['tablette « maison »', cleMaison], ['tablette « complet »', cleComplet]]) {
    const h = { cookie: '', 'x-odin-maison': cle };
    for (const t of tiles) {
      const r = await v.json('/api/maison/bouton', { id: t.id, confirm: true }, h) as Rep;
      assert.equal(r.body.ok, false, `${qui}, ${t.label} : ${JSON.stringify(r.body)}`);
    }
    const p = await v.json('/api/maison/dire', { texte: 'crée une scène Pirate3 avec essai_l1 = on' }, h) as Rep;
    assert.notEqual(p.status, 500, qui);
  }
  // Toute route d'une tablette pose son nom pour la demande : l'action refuse elle-même, avant d'écrire.
  for (const [a, input] of [['enregistrer_scene', { nom: 'Pirate4', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] }], ['creer_scene', { nom: 'Pirate5', etapes: 'essai_l1 = on' }], ['supprimer_scene', { nom: 'Soirée' }]] as Array<[string, Record<string, unknown>]>) {
    const r = await parTablette.run('tablette « Tablette complète »', () => va.act('midgard', a, input, { by: 'toi', why: 'écran de la maison (tablette « Tablette complète »)' }));
    assert.equal(r.ok, false, a); assert.match(r.text, /tablette/, a);
  }
  assert.equal(JSON.stringify(rangees()), avant, 'aucune scène créée, modifiée ni retirée');
  // Sa session, par le même bouton : la scène se crée (la garde ne bloque que les autres).
  const lui = await v.json('/api/maison/bouton', { id: tiles[0].id }) as Rep;
  assert.equal(lui.body.ok, true, JSON.stringify(lui.body)); assert.ok(rangees().some((x) => x.name === 'Pirate1'));
  poser(JSON.parse(avant));
});

test('une page de l\'écran (bouton d\'une page « maison »), une automatisation, un réflexe, Odin seul, une conversation marquée, une autre appli : refusés avant d\'écrire', async () => {
  const va = valhallaOf()!, avant = JSON.stringify(rangees()), vu = await vuDe('Soirée');
  const essais: Array<[string, Record<string, unknown>]> = [
    ['creer_scene', { nom: 'Pirate6', etapes: 'essai_l1 = on' }], ['enregistrer_scene', { nom: 'Pirate7', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] }],
    ['enregistrer_scene', { nom: 'Pirate8', ancien: 'Soirée', vu, etapes: [{ garder: 0 }] }], ['supprimer_scene', { nom: 'Soirée', vu }],
  ];
  // Les boutons d'une page « maison » de la fenêtre (route /api/maison/fenetre).
  const f = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify({ pages: [{ id: 'e1f2a3b4', name: 'Maison', maison: true, widgets: essais.map(([action, input], k) => ({ id: `c000000${k}`, kind: 'bouton', w: 1, module: 'midgard', action, label: `W${k}`, input })) }] }) });
  assert.equal(f.ok, true, f.text);
  for (const [qui, cle] of [['tablette « maison »', cleMaison], ['tablette « complet »', cleComplet]]) for (const k of essais.keys()) {
    const r = await v.json('/api/maison/fenetre', { id: `c000000${k}`, confirm: true }, { cookie: '', 'x-odin-maison': cle }) as Rep;
    assert.notEqual(r.body.ok, true, `${qui}, W${k} : ${JSON.stringify(r.body)}`);
  }
  // Une automatisation (Talos), un réflexe, Odin seul pendant une tâche, une conversation marquée (contenu extérieur lu),
  // une autre appli qui l'appelle sans action de départ, un membre qui parle à Odin.
  const qui: Array<[string, Record<string, unknown>]> = [['automatisation', { auto: true, by: 'automatisation' }], ['réflexe', { auto: true, by: 'réflexe', de: 'himinbjorg' }], ['Odin seul', { by: 'odin', qui: 'owner' }], ['conversation marquée', { qui: 'owner', marque: true }], ['autre appli', { de: 'gladsheim' }], ['membre (conversation)', { qui: 'member' }]];
  for (const [nom, o] of qui) for (const [a, input] of essais) {
    const r = await va.act('midgard', a, input, o as never);
    assert.equal(r.ok, false, `${nom}, ${a} : ${r.text}`);
  }
  assert.equal(JSON.stringify(rangees()), avant, 'rien n\'est écrit ni retiré');
  // Le propriétaire qui le DIT à Odin (sa conversation : l'outil des applis, au nom du propriétaire) : comme avant.
  { const d = await va.act('midgard', 'creer_scene', { nom: 'Dite', etapes: 'essai_l1 = on' }, { qui: 'owner' }); assert.equal(d.ok, true, d.text); }
  { const d = await va.act('midgard', 'enregistrer_scene', { nom: 'Dite 2', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] }, { qui: 'owner' }); assert.equal(d.ok, true, d.text); }
  // Sa session, par le bouton d'une page de l'écran : permis.
  const lui = await v.json('/api/maison/fenetre', { id: 'c0000000' }) as Rep;
  assert.equal(lui.body.ok, true, JSON.stringify(lui.body)); assert.ok(rangees().some((x) => x.name === 'Pirate6'));
  { const d = await va.act('gladsheim', 'regler_fenetre', { fenetre: JSON.stringify({ pages: [{ id: 'e1f2a3b4', name: 'Maison', maison: true, widgets: [] }] }) }); assert.equal(d.ok, true, d.text); }
  poser(JSON.parse(avant));
});

test('renommer ou supprimer : ce qui lance la scène par son nom est nommé d\'abord ; supprimée, le bouton qui la lançait le dit', async () => {
  const va = valhallaOf()!, avant = JSON.stringify(rangees());
  assert.equal((await va.act('midgard', 'creer_scene', { nom: 'Alerte intrusion', etapes: 'essai_l1 = on' })).ok, true);
  assert.equal((await va.act('gladsheim', 'bouton', { nom: 'Bouton nuit', appli: 'midgard', action: 'scene', reglages: 'scene=soirée' })).ok, true);
  const v1 = await act('verifier_scene', { nom: 'Autre', ancien: 'Soirée', vu: await vuDe('Soirée'), etapes: [{ garder: 0 }] });
  assert.deepEqual(v1.body.data.lanceePar, [{ sorte: 'bouton', nom: 'Bouton nuit' }], 'le bouton, par son nom (sans casse, comme au lancement)');
  const v2 = await act('verifier_scene', { nom: 'X', ancien: 'Alerte intrusion', vu: await vuDe('Alerte intrusion'), etapes: [] });
  assert.equal(v2.body.data.valide, false); assert.deepEqual(v2.body.data.lanceePar, [{ sorte: 'reflexe', nom: 'caméra' }], 'dit même pour un brouillon pas encore valable');
  assert.equal((await act('verifier_scene', { nom: 'Neuve', etapes: [{ appareil: 'essai_l1', valeur: 'on' }] })).body.data.lanceePar, undefined, 'une scène neuve : rien');
  // Supprimée : le bouton qui la lançait dit en clair qu'elle n'existe plus (rien de muet).
  assert.equal((await act('supprimer_scene', { nom: 'Soirée', vu: await vuDe('Soirée') })).body.ok, true);
  const t = (va.ctx('gladsheim').settings.tiles as Array<{ id: string; label: string }>).find((x) => x.label === 'Bouton nuit')!;
  const r = await v.json('/api/maison/bouton', { id: t.id }) as Rep;
  assert.equal(r.body.ok, false); assert.match(String(r.body.text), /scène inconnue : soirée/);
  assert.equal((await va.act('gladsheim', 'retirer_bouton', { nom: 'Bouton nuit' })).ok, true);
  poser(JSON.parse(avant));
});

test('l\'étape d\'une autre appli garde sa valeur même si un appareil porte le même nom (au lancement, l\'appli passe avant l\'appareil)', async () => {
  const avant = JSON.stringify(rangees());
  A.brokerOf()!.publish('decouverte/light/essai/homonyme/config', JSON.stringify({ unique_id: 'essai_homonyme', name: 'gladsheim.theme', state_topic: 'essai/homonyme/etat', command_topic: 'essai/homonyme/cmd', device: { suggested_area: 'Pièce C' } }));
  await attendre(() => A.allDevices().some((d) => d.name === 'gladsheim.theme'));
  assert.ok(A.allDevices().some((d) => d.name === 'gladsheim.theme'), 'l\'homonyme est un appareil de la maison');
  poser([{ name: 'Homonyme', steps: [{ appareil: 'gladsheim.theme', valeur: 'verre' }] }]);
  const r = await act('enregistrer_scene', { nom: 'Homonyme', ancien: 'Homonyme', vu: await vuDe('Homonyme'), etapes: [{ garder: 0, valeur: 'on' }] });
  assert.equal(r.body.ok, false, JSON.stringify(r.body)); assert.equal(r.body.data.code, 'etape_autre_appli');
  assert.deepEqual(rangees(), [{ name: 'Homonyme', steps: [{ appareil: 'gladsheim.theme', valeur: 'verre' }] }]);
  A.brokerOf()!.publish('decouverte/light/essai/homonyme/config', '');
  poser(JSON.parse(avant));
});

test('ce qui existait marche comme avant : « Créer une scène » dans Odin (session), lancer une scène', async () => {
  const va = valhallaOf()!;
  assert.equal((await va.act('midgard', 'creer_scene', { nom: 'Matin', etapes: 'essai_l1 = on' })).ok, true);
  recus.length = 0;
  const r = await v.json('/api/maison/scene', { scene: 'Matin' }) as Rep;
  assert.equal(r.body.ok, true); await attendre(() => recus.length > 0); assert.equal(recus[0]?.[0], 'l1');
});
