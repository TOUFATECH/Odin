// Arche (identifiant interne naglfar), relecture de la suite du 02/12 — par les VRAIES actions et la VRAIE veille d'Arche,
// sur le VRAI moteur rangé dans un dossier jetable : AUCUN conteneur lancé, AUCUN téléchargement (faux lanceur ;
// « récupérer » ne fait qu'inscrire une image), aucune sortie réseau.
// - « Démarrer » reste ouvert à un membre pour un conteneur sorti tout seul : un démarrage raté ne lui rend plus la fin
//   du journal (que le moteur ajoute à l'erreur) ; le propriétaire la garde, masquée ;
// - « commande logs » : refusée à un membre, sans lire le journal ;
// - la mise à jour toute seule ne change pas l'utilisateur que le conteneur tient de son image ;
// - Odin arrêté au milieu d'une mise à jour toute seule : notée, dite, jamais retentée sans lui ;
// - la case ne suit pas un conteneur passé à la main sur une autre image.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { auNomDe, setVerificateur } from '../src/valhalla/sso/acces.ts';
import type { Image } from '../src/valhalla/hringhorni/store.ts';

const dossiers: string[] = [];
const neuf = (p: string) => { const d = mkdtempSync(join(tmpdir(), p)); dossiers.push(d); return d; };
process.env.ODIN_HRINGHORNI_BAUX = neuf('arche-autor-baux-');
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
const img = (n: string, k: number, user?: string): Image => ({ id: ID(k), names: [n], digest: `sha256:${ID(k)}`, config: { config: { Cmd: ['/bin/appli'], ...(user !== undefined ? { User: user } : {}) } } as never, configDigest: `sha256:${ID(k)}`, layers: [], size: 1000, pulled: new Date().toISOString() });
const IMAGE = 'registre.maison/appli:1.0';
const H0 = { d: new Date(2026, 11, 3, 3, 30), mono: 9000 * 3600_000 };
const membre = { login: 'ami', name: 'Ami', groups: [] };
function monde(o: { userAvant?: string; userApres?: string; echecDemarrage?: string } = {}) {
  const home = neuf('arche-autor-'), dir = neuf('arche-autor-moteur-'), journal: string[] = [];
  const registre = { k: 7 };
  class MoteurEssai extends H.Engine {
    override async start(n: string) {
      const c = this.find(n); journal.push(`start ${c.spec.name}`);
      // le message du vrai moteur (engine.ts) : « <nom> s'est arrêté au démarrage : <erreur> — <fin du journal> »
      if (o.echecDemarrage && c.state.status === 'sorti') throw new Error(`${c.spec.name} s'est arrêté au démarrage : code 1 — ${o.echecDemarrage}`);
      this.store.saveState(c.id, { status: 'en marche', pid: process.pid, gardien: process.pid, startedAt: new Date().toISOString(), restarts: 0 }); return this.find(n);
    }
    override async stop(n: string) { const c = this.find(n); journal.push(`stop ${c.spec.name}`); this.store.saveState(c.id, { status: 'arrêté', finishedAt: new Date().toISOString() }); return this.find(n); }
    override logs(n: string, tail?: number) { journal.push(`logs ${n}`); return super.logs(n, tail); }
    override async pull(n: string) {
      journal.push(`pull ${n}`); const i = img(n, registre.k, o.userApres);
      this.store.saveImages([...this.images().filter((x) => x.id !== i.id).map((x) => ({ ...x, names: x.names.filter((y) => y !== n) })), i]); return i;
    }
  }
  const aucuneSortie = (async () => { throw new Error('essai : aucune sortie réseau'); }) as never;
  const e = new MoteurEssai(dir, { rootless: false, run: async () => ({ code: 0, out: '', err: '' }), fetch: aucuneSortie });
  e.store.saveImages([img(IMAGE, 3, o.userAvant)]);
  A.useEngine(() => e as never);
  Object.assign(A.systemeArche, { plateforme: () => 'linux', coeurs: () => 4, dossierMoteur: () => dir, maison: () => join(home, 'maison'), disque: () => ({ libre: 1024 ** 4, total: 2 * 1024 ** 4 }), memoireMachine: () => 16 * 1024 ** 3, stat: () => undefined });
  A.horlogeArche.mono = () => H0.mono;
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), {
    run: async (cmd: string) => ({ code: 1, out: '', err: `essai : aucune commande (${cmd})` }), fetch: aucuneSortie, notify: async () => {}, autonomy: () => 'equilibre', now: () => H0.d,
  } as never);
  const ctx = () => v.ctx('naglfar');
  const connue = (k = 7) => ctx().saveSettings({ versionsQuand: H0.d.getTime(), versions: [{ image: IMAGE, conteneurs: ['appli'], locale: `sha256:${ID(3)}`, distante: `sha256:${ID(k)}`, nouvelle: true, quand: H0.d.toISOString() }] });
  const finJobs = async () => { for (let k = 0; k < 500; k++) { if (!e.jobs().some((j) => !j.ended)) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error('mise à jour jamais finie'); };
  const veille = async () => { H0.mono += 3600_000; await A.veilleAuto(ctx()); await finJobs(); };
  return { v, e, ctx, journal, registre, connue, veille, finJobs, fin: () => v.stop() };
}
type Auto = { conteneurs: Array<{ nom: string; coche: boolean }>; journal: Array<{ conteneur: string; quoi: string; raison?: string }> };
const auto = async (w: ReturnType<typeof monde>) => (await w.v.act('naglfar', 'auto_maj')).data as Auto;

test('« Démarrer » un conteneur sorti tout seul : un membre ne reçoit pas la fin du journal ; le propriétaire la reçoit, masquée ; « commande logs » refusée sans lire', async () => {
  const w = monde({ echecDemarrage: 'connexion à la base PASSWORD=hunter2-secret / ligne-du-journal-privee' });
  try {
    await w.e.create({ image: IMAGE, name: 'appli', network: 'aucun', env: { PASSWORD: 'hunter2-secret' } } as never);
    const id = w.e.find('appli').id;
    w.e.store.saveState(id, { status: 'sorti', exitCode: 1, finishedAt: new Date().toISOString() });
    setVerificateur(() => undefined);
    const r = await auNomDe(membre, () => w.v.act('naglfar', 'demarrer', { conteneur: 'appli' }));
    assert.equal(r.ok, false);
    assert.match(r.text, /s'est arrêté au démarrage/, 'la raison du moteur reste dite');
    assert.match(r.text, /son journal est réservé au propriétaire/);
    assert.doesNotMatch(r.text, /ligne-du-journal-privee|hunter2/, 'aucune ligne du journal pour un membre');
    const p = await w.v.act('naglfar', 'demarrer', { conteneur: 'appli' });
    assert.equal(p.ok, false);
    assert.match(p.text, /ligne-du-journal-privee/, 'le propriétaire garde la fin du journal');
    assert.doesNotMatch(p.text, /hunter2/, 'masquée');
    // « commande logs » : refusée à un membre, le journal n'est pas lu
    w.journal.length = 0;
    const c = await auNomDe(membre, () => w.v.act('naglfar', 'commande', { ligne: 'logs appli' }));
    assert.equal(c.ok, false); assert.match(c.text, /seul le propriétaire/);
    assert.deepEqual(w.journal.filter((x) => x.startsWith('logs')), [], 'aucune lecture du journal');
  } finally { setVerificateur(() => undefined); w.fin(); }
});

test('la mise à jour toute seule ne change pas l\'utilisateur que le conteneur tient de son image (rien n\'est arrêté ni changé)', async () => {
  const w = monde({ userAvant: 'appli', userApres: '' });
  try {
    await w.e.create({ image: IMAGE, name: 'appli', network: 'aucun' }); await w.e.start('appli'); w.journal.length = 0;
    assert.equal(w.e.find('appli').spec.user, 'appli');
    assert.equal((await w.v.act('naglfar', 'auto_maj_cocher', { conteneur: 'appli', oui: true })).ok, true);
    w.connue(); await w.veille();
    const c = w.e.find('appli');
    assert.deepEqual([c.spec.imageId, c.spec.user, c.state.status], [ID(3), 'appli', 'en marche'], 'l\'ancien tourne, intact');
    assert.ok(!w.journal.some((x) => x.startsWith('stop')), 'jamais arrêté');
    const d = await auto(w);
    assert.equal(d.journal[0].quoi, 'pas faite'); assert.match(String(d.journal[0].raison), /change l'utilisateur du conteneur \(appli → root\)/);
    assert.equal(w.ctx().settings.autoEnCours, undefined, 'plus rien « en cours »');
  } finally { w.fin(); }
});

test('Odin arrêté au milieu d\'une mise à jour toute seule : au passage suivant, notée, dite, jamais retentée ; une mise à jour finie ne laisse rien « en cours »', async () => {
  const w = monde();
  try {
    await w.e.create({ image: IMAGE, name: 'appli', network: 'aucun' }); await w.e.start('appli');
    assert.equal((await w.v.act('naglfar', 'auto_maj_cocher', { conteneur: 'appli', oui: true })).ok, true);
    // ce que laisse un Odin arrêté net après le départ (la reprise au redémarrage a remis l'ancienne version)
    w.connue(); w.ctx().saveSettings({ autoEnCours: { cle: `${IMAGE}@sha256:${ID(7)}`, nom: 'appli', at: H0.d.toISOString() } });
    w.journal.length = 0;
    for (let k = 0; k < 4; k++) await w.veille();
    assert.deepEqual(w.journal.filter((x) => x.startsWith('pull')), [], 'jamais retentée');
    const d = await auto(w);
    assert.ok(d.journal.some((x) => x.quoi === 'pas faite' && /Odin s'est arrêté pendant cette mise à jour/.test(String(x.raison))));
    assert.ok(w.v.alerts().some((x) => /appli : mise à jour toute seule pas faite/.test(x.title)), 'dit');
    assert.equal(d.conteneurs[0].coche, true, 'la case est gardée');
    // une version plus récente encore part, et ne laisse rien « en cours » derrière elle
    w.registre.k = 9; w.connue(9); await w.veille();
    assert.equal(w.e.find('appli').spec.imageId, ID(9));
    assert.equal(w.ctx().settings.autoEnCours, undefined);
  } finally { w.fin(); }
});

test('la case ne suit pas un conteneur passé à la main sur une autre image : décoché, et c\'est noté', async () => {
  const w = monde();
  try {
    await w.e.create({ image: IMAGE, name: 'appli', network: 'aucun' }); await w.e.start('appli');
    assert.equal((await w.v.act('naglfar', 'auto_maj_cocher', { conteneur: 'appli', oui: true })).ok, true);
    const r = await w.v.act('naglfar', 'mettre_a_jour_version', { conteneur: 'appli', image: 'registre.maison/appli:2.0' });
    assert.equal(r.ok, true, r.text); await w.finJobs();
    assert.equal(w.e.find('appli').spec.image, 'registre.maison/appli:2.0');
    const d = await auto(w);
    assert.equal(d.conteneurs.find((c) => c.nom === 'appli')?.coche, false);
    assert.ok(d.journal.some((x) => x.quoi === 'décochée' && /passé sur une autre image/.test(String(x.raison))));
  } finally { w.fin(); }
});
