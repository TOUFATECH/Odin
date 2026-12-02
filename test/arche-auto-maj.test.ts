// Arche (identifiant interne naglfar), suite du 02/12 (ses réponses) — par les VRAIES actions et la VRAIE veille
// d'Arche, sur le VRAI moteur rangé dans un dossier jetable : AUCUN conteneur lancé, AUCUN téléchargement (faux
// lanceur ; « récupérer » ne fait qu'inscrire une image), aucune sortie réseau, heure d'Odin et horloge qui ne recule pas
// imitées.
// - le journal d'un conteneur est au propriétaire seul (les autres publics, par le vrai serveur : arche-droits-relecture) ;
//   la fiche reste lisible sans son journal ;
// - « Mettre à jour tout seul » : décoché par défaut (rien ne change tant qu'il ne coche rien), coché par lui seul ;
//   aux heures creuses, la même mise à jour qu'à la main (copie, vérification, retour tout seul), un seul à la fois,
//   jamais deux fois une version qui a cassé, un plafond par nuit, rien pendant une autre action d'Arche ; il est
//   prévenu après (alerte et journal des mises à jour automatiques) ;
// - essais hostiles : version connue fabriquée (autre image, empreinte illisible, autre empreinte au téléchargement),
//   conteneur recréé sous le même nom, horloge qui recule ou qui saute, place qui manque.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { auNomDe, setVerificateur } from '../src/valhalla/sso/acces.ts';
import type { Image } from '../src/valhalla/hringhorni/store.ts';

const dossiers: string[] = [];
const neuf = (p: string) => { const d = mkdtempSync(join(tmpdir(), p)); dossiers.push(d); return d; };
process.env.ODIN_HRINGHORNI_BAUX = neuf('arche-auto-baux-');
let A: typeof import('../src/valhalla/modules/naglfar.ts');
let H: typeof import('../src/valhalla/hringhorni/engine.ts');
let J: typeof import('../src/valhalla/hringhorni/majs.ts');
let origine: Record<string, unknown> = {}, sante0: Record<string, number> = {}, mono0: () => number;
before(async () => {
  A = await import('../src/valhalla/modules/naglfar.ts'); H = await import('../src/valhalla/hringhorni/engine.ts'); J = await import('../src/valhalla/hringhorni/majs.ts');
  origine = { ...A.systemeArche }; sante0 = { ...J.SANTE }; mono0 = A.horlogeArche.mono; Object.assign(J.SANTE, { secondes: 0.1, pasMs: 10 });
});
after(() => { Object.assign(A.systemeArche, origine); Object.assign(J.SANTE, sante0); A.horlogeArche.mono = mono0; setVerificateur(() => undefined); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

const ID = (k: number) => String(k).repeat(64);
const img = (n: string, k: number): Image => ({ id: ID(k), names: [n], digest: `sha256:${ID(k)}`, config: { config: { Cmd: ['/bin/appli'] } } as never, configDigest: `sha256:${ID(k)}`, layers: [], size: 1000, pulled: new Date().toISOString() });
const IMAGE = 'registre.maison/appli:1.0';
/** Une nuit d'Odin (heure locale), et l'horloge qui ne recule pas, toutes deux réglées par l'essai. */
const H0 = { d: new Date(2026, 11, 3, 3, 30), mono: 0 };
function monde(o: { libre?: number; registre?: number; casse?: number } = {}) {
  const home = neuf('arche-auto-'), dir = neuf('arche-auto-moteur-'), journal: string[] = [], sorties: string[] = [];
  const registre = { k: o.registre ?? 7 };
  class MoteurEssai extends H.Engine {
    override async start(n: string) {
      const c = this.find(n); journal.push(`start ${c.spec.name} ${c.spec.imageId.slice(0, 4)}`);
      if (o.casse !== undefined && c.spec.imageId === ID(o.casse)) { this.store.saveState(c.id, { status: 'sorti', exitCode: 1, error: 'mauvais réglage' }); throw new Error(`${c.spec.name} s'est arrêté au démarrage : mauvais réglage`); }
      this.store.saveState(c.id, { status: 'en marche', pid: process.pid, gardien: process.pid, startedAt: new Date().toISOString(), restarts: 0 }); return this.find(n);
    }
    override async stop(n: string) { const c = this.find(n); journal.push(`stop ${c.spec.name}`); this.store.saveState(c.id, { status: 'arrêté', finishedAt: new Date().toISOString() }); return this.find(n); }
    // « récupérer » la même étiquette : l'image du registre prend le nom, l'ancienne le perd (comme le vrai moteur)
    override async pull(n: string) {
      journal.push(`pull ${n}`); const i = img(n, registre.k);
      this.store.saveImages([...this.images().filter((x) => x.id !== i.id).map((x) => ({ ...x, names: x.names.filter((y) => y !== n) })), i]); return i;
    }
  }
  const aucuneSortie = (async (u: unknown) => { sorties.push(String(u)); throw new Error('essai : aucune sortie réseau'); }) as never;
  const e = new MoteurEssai(dir, { rootless: false, run: async () => ({ code: 0, out: '', err: '' }), fetch: aucuneSortie });
  e.store.saveImages([img(IMAGE, 3)]);
  A.useEngine(() => e as never);
  Object.assign(A.systemeArche, { plateforme: () => 'linux', coeurs: () => 4, dossierMoteur: () => dir, maison: () => join(home, 'maison'), disque: () => ({ libre: o.libre ?? 1024 ** 4, total: 2 * 1024 ** 4 }), memoireMachine: () => 16 * 1024 ** 3, stat: () => undefined });
  A.horlogeArche.mono = () => H0.mono;
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), {
    run: async (cmd: string) => ({ code: 1, out: '', err: `essai : aucune commande (${cmd})` }), fetch: aucuneSortie, notify: async () => {}, autonomy: () => 'equilibre', now: () => H0.d,
  } as never);
  const ctx = () => v.ctx('naglfar');
  // ce que la vérification des registres (existante, toutes les 6 heures) a dit : une image plus récente sous la même étiquette
  const connue = (k: number | string = 7, image = IMAGE, conteneurs = ['appli']) => ctx().saveSettings({ versionsQuand: H0.d.getTime(), versions: [{ image, conteneurs, locale: `sha256:${ID(3)}`, distante: typeof k === 'number' ? `sha256:${ID(k)}` : k, nouvelle: true, quand: H0.d.toISOString() }] });
  const finJobs = async () => { for (let k = 0; k < 500; k++) { if (!e.jobs().some((j) => !j.ended)) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error('mise à jour jamais finie'); };
  const veille = async () => { await A.veilleAuto(ctx()); await finJobs(); };
  return { v, e, ctx, journal, sorties, registre, connue, veille, finJobs, fin: () => v.stop() };
}
async function appli(w: ReturnType<typeof monde>) {
  await w.e.create({ image: IMAGE, name: 'appli', network: 'aucun', mounts: 'appli-donnees:/donnees', memory: '1g' });
  await w.e.start('appli');
  writeFileSync(join(w.e.store.volumeData('appli-donnees'), 'notes.txt'), 'mes données');
  w.journal.length = 0;
}
type Auto = { conteneurs: Array<{ nom: string; coche: boolean; pourquoiPas?: string; nouvelle: boolean; casse: boolean }>; journal: Array<{ conteneur: string; quoi: string; avant?: string; apres?: string; raison?: string }>; heures: { debut: number; fin: number }; regle: string };
const auto = async (w: ReturnType<typeof monde>) => { const r = await w.v.act('naglfar', 'auto_maj'); assert.equal(r.ok, true, r.text); return r.data as Auto; };
const cocher = async (w: ReturnType<typeof monde>, oui = true, nom = 'appli') => { const r = await w.v.act('naglfar', 'auto_maj_cocher', { conteneur: nom, oui }); assert.equal(r.ok, true, r.text); return r; };
const nuit = (h = 3, m = 30, jour = 3) => { H0.d = new Date(2026, 11, jour, h, m); };

test('le journal d\'un conteneur : au propriétaire seul ; la fiche reste lisible sans son journal ; identifiants et nature gardés', async () => {
  nuit(); const w = monde();
  try {
    await appli(w);
    assert.deepEqual(A.RESERVEES_JOURNAL, ['journaux', 'journal_direct']);
    for (const id of ['journaux', 'journal_direct', 'journaux_tous']) assert.equal(w.v.action('naglfar', id)!.a.proprietaireSeul, true, id);
    assert.equal(w.v.action('naglfar', 'journaux')!.a.read, true, 'journaux reste une lecture');
    assert.equal((await w.v.act('naglfar', 'journaux', { conteneur: 'appli' })).ok, true, 'le propriétaire lit');
    assert.equal((await w.v.act('naglfar', 'journal_direct', { conteneur: 'appli' })).ok, true, 'le propriétaire lit');
    const membre = { login: 'ami', name: 'Ami', groups: [] };
    setVerificateur(() => undefined);
    for (const id of ['journaux', 'journal_direct']) {
      const r = await auNomDe(membre, () => w.v.act('naglfar', id, { conteneur: 'appli' }));
      assert.equal(r.ok, false, id); assert.match(r.text, /seul le propriétaire/);
    }
    const f = await auNomDe(membre, () => w.v.act('naglfar', 'fiche', { conteneur: 'appli' }));
    assert.equal(f.ok, true, f.text); assert.equal((f.data as { nom: string }).nom, 'appli');
    assert.ok(!('lignes' in (f.data as object)) && !('journal' in (f.data as object)), 'la fiche ne porte pas de journal');
  } finally { w.fin(); }
});

test('rien coché (installation d\'aujourd\'hui) : la veille ne lit rien, n\'écrit rien, ne lance rien — même la nuit, même avec une version connue', async () => {
  nuit(); const w = monde();
  try {
    await appli(w); w.connue();
    const avant = JSON.stringify(w.ctx().settings);
    for (let k = 0; k < 3; k++) { H0.mono += 3600_000; await w.v.module('naglfar')!.watch!.run(w.ctx()); await w.finJobs(); }
    assert.deepEqual(w.journal.filter((x) => x.startsWith('pull')), [], 'aucun téléchargement');
    assert.equal(w.e.find('appli').spec.imageId, ID(3));
    const apres = w.ctx().settings as Record<string, unknown>;
    for (const k of ['autoMaj', 'autoJournal', 'autoVu', 'autoNuit', 'autoCasse']) assert.equal(apres[k], undefined, k);
    assert.equal(JSON.stringify({ ...apres, running: undefined, tailles: undefined, taillesQuand: undefined }), JSON.stringify({ ...JSON.parse(avant), running: undefined, tailles: undefined, taillesQuand: undefined }));
    const d = await auto(w);
    assert.deepEqual(d.conteneurs.map((c) => [c.nom, c.coche]), [['appli', false]], 'décoché par défaut');
    assert.deepEqual(d.heures, { debut: 3, fin: 5 });
    assert.match(d.regle, /^Jamais toute seule : Odin propose, tu décides/);
    assert.match((await w.v.act('naglfar', 'mises_a_jour')).text, /Jamais toute seule : Odin propose, tu décides/);
    assert.deepEqual(w.sorties, []);
  } finally { w.fin(); }
});

test('cocher : à lui seul (membre, automatisation, réflexe, Odin, conversation marquée, autre appli refusés) ; sa confirmation dit tout ; les heures creuses à lui seul', async () => {
  nuit(); const w = monde();
  try {
    await appli(w);
    const a = w.v.action('naglfar', 'auto_maj_cocher')!.a;
    assert.equal(a.proprietaireSeul, true);
    const g = String(a.grave!({ conteneur: 'appli', oui: true }, w.ctx()));
    assert.match(g, /laisser Arche mettre à jour appli toute seule, aux heures creuses \(de 3 h à 5 h, heure d'Odin\), vers la version plus récente de la même image \(registre\.maison\/appli:1\.0\)/);
    assert.match(g, /copie de ses volumes avant.*retour tout seul sinon ; jamais une autre image ni d'autres réglages ; tu es prévenu après/);
    assert.equal(a.grave!({ conteneur: 'appli', oui: false }, w.ctx()), undefined, 'décocher ne demande rien');
    setVerificateur(() => undefined);
    const membre = { login: 'ami', name: 'Ami', groups: [] };
    for (const id of ['auto_maj_cocher', 'auto_maj_heures', 'auto_maj']) {
      const input = { conteneur: 'appli', oui: true, debut: 0, fin: 23 };
      for (const [qui, r] of [
        ['membre', await auNomDe(membre, () => w.v.act('naglfar', id, input))],
        ['automatisation', await w.v.act('naglfar', id, input, { auto: true, by: 'automatisation' })],
        ['réflexe', await w.v.act('naglfar', id, input, { by: 'réflexe' })],
        ['Odin', await w.v.act('naglfar', id, input, { by: 'odin' })],
        ['conversation marquée', await w.v.act('naglfar', id, input, { marque: true })],
        ['autre appli', await w.v.act('naglfar', id, input, { de: 'saga', by: 'toi' })],
        ['clé', await w.v.act('naglfar', id, input, { qui: 'guest' })],
      ] as const) assert.equal(r.ok, false, `${qui} : ${id} (${r.text})`);
    }
    assert.equal(w.ctx().settings.autoMaj, undefined, 'personne d\'autre n\'a coché');
    assert.equal(w.ctx().settings.autoHeures, undefined, 'personne d\'autre n\'a changé les heures');
    // lui
    assert.match((await cocher(w)).text, /appli : coché « Mettre à jour tout seul » \(de 3 h à 5 h, heure d'Odin\)/);
    assert.deepEqual((await auto(w)).conteneurs.map((c) => [c.nom, c.coche]), [['appli', true]]);
    assert.match((await w.v.act('naglfar', 'qui_a_fait')).text, /Mettre à jour tout seul/);
    for (const [d, f] of [[3, 3], [24, 2], [-1, 2], [1.5, 3], ['x', 2]]) assert.equal((await w.v.act('naglfar', 'auto_maj_heures', { debut: d, fin: f })).ok, false, `${d}-${f}`);
    const h = await w.v.act('naglfar', 'auto_maj_heures', { debut: 22, fin: 2 });
    assert.equal(h.ok, true, h.text); assert.match(h.text, /de 22 h à 2 h/);
    assert.equal(A.dansHeuresCreuses(23, { debut: 22, fin: 2 }), true); assert.equal(A.dansHeuresCreuses(1, { debut: 22, fin: 2 }), true); assert.equal(A.dansHeuresCreuses(2, { debut: 22, fin: 2 }), false);
    assert.equal(A.nuitDe(new Date(2026, 11, 4, 1, 0), { debut: 22, fin: 2 }), '2026-12-03', 'après minuit : encore la nuit d\'avant');
    // « latest » ne se coche pas (ce n'est pas une version)
    w.e.store.saveImages([...w.e.images(), img('registre.maison/autre:latest', 4)]);
    await w.e.create({ image: 'registre.maison/autre:latest', name: 'autre', network: 'aucun' });
    const l = await w.v.act('naglfar', 'auto_maj_cocher', { conteneur: 'autre', oui: true });
    assert.equal(l.ok, false); assert.match(l.text, /« latest » : ce n'est pas une version/);
    assert.match(String((await auto(w)).conteneurs.find((c) => c.nom === 'autre')?.pourquoiPas), /latest/);
    // décocher
    assert.match((await cocher(w, false)).text, /décoché/);
    assert.deepEqual((await auto(w)).conteneurs.filter((c) => c.coche), []);
  } finally { setVerificateur(() => undefined); w.fin(); }
});

test('la nuit, coché, version connue : la même mise à jour qu\'à la main (copie, vérification), une seule ; il est prévenu après ; la case suit le même conteneur ; le jour, rien', async () => {
  nuit(14, 0); H0.mono = 0; const w = monde();
  try {
    await appli(w); await cocher(w); w.connue();
    await w.veille();
    assert.deepEqual(w.journal, [], 'le jour : rien');
    nuit(3, 30); H0.mono += 3600_000;
    await w.v.module('naglfar')!.watch!.run(w.ctx()); await w.finJobs();
    assert.deepEqual((w.journal as string[]).filter((x) => x.startsWith('pull')), [`pull ${IMAGE}`], 'une seule récupération, la même image');
    const c = w.e.find('appli');
    assert.deepEqual([c.spec.image, c.spec.imageId, c.state.status, c.spec.memory], [IMAGE, ID(7), 'en marche', '1g'], 'même image, même étiquette, mêmes réglages, nouvelle version');
    const d = await auto(w);
    assert.equal(d.journal[0].quoi, 'mise à jour'); assert.equal(d.journal[0].avant, `${IMAGE} · ${'3'.repeat(12)}`); assert.equal(d.journal[0].apres, `${IMAGE} · ${'7'.repeat(12)}`);
    assert.ok(w.v.alerts().some((x) => x.title === 'appli mis à jour tout seul' && x.detail?.includes('3'.repeat(12))), 'prévenu après (alerte)');
    assert.equal(d.conteneurs[0].coche, true, 'la case suit le même conteneur, recréé par Arche');
    const copies = (await w.v.act('naglfar', 'mises_a_jour')).data as { copies: Array<{ resultat: string; volumes: Array<{ nom: string }> }> };
    assert.deepEqual(copies.copies.map((x) => [x.resultat, x.volumes.map((v) => v.nom).join()]), [['réussie', 'appli-donnees']], 'la copie des volumes, comme à la main');
    // la nuit suivante, la vérification du registre n'est pas encore repassée : il est déjà sur cette version, rien ne repart
    w.journal.length = 0; H0.mono += 3600_000; nuit(3, 30, 4);
    await w.veille();
    assert.deepEqual(w.journal, [], 'déjà sur la version connue : rien');
    assert.equal((await auto(w)).conteneurs[0].nouvelle, false);
    // la règle dite par « Mises à jour » est vraie
    assert.match((await w.v.act('naglfar', 'mises_a_jour')).text, /sauf pour appli : coché « Mettre à jour tout seul »/);
    assert.deepEqual(w.sorties, []);
  } finally { w.fin(); }
});

test('une version qui casse : retour tout seul, notée « a cassé », jamais retentée sans lui ; dit après', async () => {
  nuit(); H0.mono = 10 * 3600_000; const w = monde({ casse: 7 });
  try {
    await appli(w); await cocher(w); w.connue();
    await w.veille();
    const c = w.e.find('appli');
    assert.deepEqual([c.spec.imageId, c.state.status], [ID(3), 'en marche'], 'revenu à l\'ancienne version');
    let d = await auto(w);
    assert.equal(d.journal[0].quoi, 'revenue'); assert.match(String(d.journal[0].raison), /n'a pas tenu/);
    assert.equal(d.conteneurs[0].casse, true);
    assert.ok(w.v.alerts().some((x) => /appli : la mise à jour toute seule a cassé/.test(x.title) && /ne sera pas retentée sans toi/.test(x.detail ?? '')));
    w.journal.length = 0;
    for (let k = 0; k < 4; k++) { H0.mono += 3600_000; nuit(3, 40 + k, 3 + k); await w.veille(); }
    assert.deepEqual(w.journal.filter((x) => x.startsWith('pull')), [], 'jamais retentée');
    d = await auto(w);
    assert.ok(d.journal.some((x) => x.quoi === 'sautée' && /a déjà cassé une fois/.test(String(x.raison))));
    // une version PLUS récente encore (autre empreinte) : c'est une autre version, elle peut partir
    w.registre.k = 9; w.connue(9); H0.mono += 3600_000; nuit(3, 50, 10);
    await w.veille();
    assert.equal(w.e.find('appli').spec.imageId, ID(9));
  } finally { w.fin(); }
});

test('hostile : une version connue fabriquée ne passe pas (autre image, empreinte illisible, autre empreinte au téléchargement)', async () => {
  nuit(); H0.mono = 100 * 3600_000; const w = monde();
  try {
    await appli(w); await cocher(w);
    // une autre image qui se dit « pour appli » : ignorée
    w.connue(7, 'registre.maison/piege:1.0'); await w.veille();
    // la même image, mais une empreinte qui n'en est pas une
    w.connue('sha256:../../etc'); await w.veille();
    assert.deepEqual(w.journal.filter((x) => x.startsWith('pull')), []);
    assert.ok((await auto(w)).journal.some((x) => x.quoi === 'sautée' && /empreinte illisible/.test(String(x.raison))));
    // le registre sert autre chose que la version connue : rien n'est changé
    w.connue(7); w.registre.k = 8; H0.mono += 3600_000; await w.veille();
    const c = w.e.find('appli');
    assert.deepEqual([c.spec.imageId, c.state.status], [ID(3), 'en marche'], 'l\'ancien tourne, intact');
    assert.ok(!w.journal.some((x) => x.startsWith('stop')), 'jamais arrêté');
    const d = await auto(w);
    assert.equal(d.journal[0].quoi, 'pas faite'); assert.match(String(d.journal[0].raison), /n'est pas la version connue \(888888888888 au lieu de 777777777777\)/);
  } finally { w.fin(); }
});

test('hostile : un conteneur supprimé puis recréé sous le même nom n\'hérite pas de la case (décoché, et c\'est dit)', async () => {
  nuit(); H0.mono = 200 * 3600_000; const w = monde();
  try {
    await appli(w); await cocher(w); w.connue();
    await w.e.stop('appli'); await w.e.rm('appli', true);
    await w.e.create({ image: IMAGE, name: 'appli', network: 'hote' }); w.journal.length = 0;
    await w.veille();
    assert.deepEqual(w.journal.filter((x) => x.startsWith('pull')), []);
    const d = await auto(w);
    assert.equal(d.conteneurs[0].coche, false);
    assert.ok(d.journal.some((x) => x.quoi === 'décochée' && /plus le conteneur que tu avais coché/.test(String(x.raison))));
    assert.ok(w.v.alerts().some((x) => /appli : mise à jour toute seule sautée/.test(x.title)), 'dit');
  } finally { w.fin(); }
});

test('hostile : une horloge fausse (toujours la nuit, qui saute de jour en jour, qui recule) ne lance pas de rafale ; plafond par nuit', async () => {
  nuit(); H0.mono = 300 * 3600_000; const w = monde();
  try {
    await appli(w);
    for (const n of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6']) { await w.e.create({ image: IMAGE, name: n, network: 'aucun' }); await w.e.start(n); }
    for (const n of ['appli', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6']) await cocher(w, true, n);
    w.connue(7, IMAGE, ['appli', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
    const pulls = () => w.journal.filter((x) => x.startsWith('pull')).length;
    // toujours 3 h 30, l'horloge qui ne recule pas immobile : une seule
    w.journal.length = 0;
    for (let k = 0; k < 10; k++) await w.veille();
    assert.equal(pulls(), 1, 'un seul départ');
    // le jour saute à chaque passage (nuit nouvelle) mais le vrai temps passe peu : pas plus de 3 en 20 heures
    for (let k = 0; k < 20; k++) { nuit(3, 30, 4 + k); H0.mono += 21 * 60_000; await w.veille(); }
    assert.equal(pulls(), 3, `${pulls()} départs`);
    // l'heure recule : rien à ce passage, et c'est noté
    H0.mono += 30 * 3600_000; nuit(3, 30, 4); w.journal.length = 0;
    await w.veille();
    assert.equal(pulls(), 0);
    assert.ok((await auto(w)).journal.some((x) => /l'heure de la machine a reculé/.test(String(x.raison))));
    // le plafond par nuit (heure d'Odin), même quand le vrai temps passe
    nuit(3, 30, 25);
    for (let k = 0; k < 6; k++) { H0.mono += 3600_000; nuit(3, 31 + k, 25); await w.veille(); }
    assert.equal(pulls(), 3, 'trois au plus la même nuit');
    assert.ok((await auto(w)).journal.some((x) => /3 mises à jour toutes seules au plus par nuit/.test(String(x.raison))));
  } finally { w.fin(); }
});

test('rien pendant une autre action d\'Arche ; rien si la place manque pour la copie (dit) ; la vue de l\'écran de la maison ne change pas', async () => {
  nuit(); H0.mono = 500 * 3600_000; const w = monde();
  try {
    await appli(w);
    await cocher(w); w.connue();
    // une autre action d'Arche tourne (une installation)
    let finir: () => void = () => {};
    w.e.startJob('installer', 'x', () => new Promise<void>((ok) => { finir = ok; }));
    await A.veilleAuto(w.ctx());
    assert.deepEqual(w.journal.filter((x) => x.startsWith('pull')), [], 'attend la fin de l\'autre action');
    finir(); await w.finJobs();
    // la place manque : sautée, dite, rien de touché
    Object.assign(A.systemeArche, { disque: () => ({ libre: 1024, total: 2048 }) });
    H0.mono += 3600_000; await w.veille();
    assert.deepEqual(w.journal.filter((x) => x.startsWith('pull') || x.startsWith('stop')), []);
    assert.ok((await auto(w)).journal.some((x) => x.quoi === 'sautée' && /pas assez de place/.test(String(x.raison))));
    // la vue (lue sans session par l'écran de la maison) : rien de neuf, cases et journal compris
    const vue1 = JSON.stringify(await w.v.module('naglfar')!.view!(w.ctx(), new URLSearchParams()));
    assert.ok(w.ctx().settings.autoMaj && w.ctx().settings.autoJournal, 'coché, avec un journal');
    w.ctx().saveSettings({ autoMaj: undefined, autoJournal: undefined, autoHeures: undefined, autoNuit: undefined, autoDits: undefined, autoVu: undefined });
    const vue0 = JSON.stringify(await w.v.module('naglfar')!.view!(w.ctx(), new URLSearchParams()));
    assert.equal(vue1, vue0, 'la vue est la même avec et sans case ni journal');
    assert.doesNotMatch(vue1, /auto_maj|tout seul/);
    // aucune action ne déclenche la veille : les seules actions neuves sont la lecture, la case et les heures
    assert.deepEqual(w.v.module('naglfar')!.actions.map((a) => a.id).filter((id) => /auto/.test(id)).sort(), ['auto_maj', 'auto_maj_cocher', 'auto_maj_heures']);
  } finally { w.fin(); }
});
