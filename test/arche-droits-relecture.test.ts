// Arche (identifiant interne naglfar) : relecture des droits du lot de parité du 02/12.
// AUCUN vrai conteneur : un faux moteur qui compte CHAQUE appel reçu (même une lecture), branché dans le vrai chemin.
// - la liste des actions d'Arche laissées ouvertes est écrite ici, à la main, après lecture du module : toute autre
//   action qui n'est pas une lecture déclarée est « propriétaire seul » (une action neuve oubliée rougit cet essai) ;
// - chaque geste est refusé, sans aucun appel au moteur, à : un membre (avec et sans droit sur l'appli), une clé (qui
//   « invité »), une automatisation, un réflexe, Odin de lui-même, une conversation marquée, une autre appli sans action
//   de départ ; une tablette « maison » et « complet » par le vrai serveur de l'écran de la maison (bouton, et ce qu'on
//   dit à la mascotte quand Odin y répond en lançant une action) ; sans session ni clé : 401 ;
// - le propriétaire en personne lance toujours ses gestes ; le soin « relance un conteneur sorti tout seul » passe.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer as serveurHttp } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { maisonRoute } from '../src/web/maison-api.ts';
import { resetGladsheim } from '../src/valhalla/modules/gladsheim.ts';
import { auNomDe, setVerificateur } from '../src/valhalla/sso/acces.ts';
import { systemeArche, useEngine, type EngineLike } from '../src/valhalla/modules/naglfar.ts';
import type { Ctr } from '../src/valhalla/hringhorni/engine.ts';

const dossiers: string[] = [];
const neuf = (p: string) => { const d = mkdtempSync(join(tmpdir(), p)); dossiers.push(d); return d; };
const origine = { ...systemeArche };
after(() => { Object.assign(systemeArche, origine); setVerificateur(() => undefined); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

function ctr(nom: string, etat: Ctr['state']['status'] = 'en marche'): Ctr {
  const id = `${nom.replace(/[^a-f0-9]/g, 'a').padEnd(12, 'b')}${'c'.repeat(52)}`.slice(0, 64);
  return { id, spec: { id, name: nom, image: `registre.example.org/${nom}:1.0`, imageId: 'sha256:img', cmd: [], env: {}, workdir: '/', user: '', ports: [], mounts: [], restart: 'sauf-arret', cpus: '1', hostname: nom, labels: {} },
    state: { status: etat, startedAt: '2026-12-02T08:00:00.000Z', ip: '10.0.0.12' } } as unknown as Ctr;
}
/** Un faux moteur : chaque appel, lecture comprise, est compté (le nom de la méthode). */
function fauxMoteur(cts: Ctr[]) {
  const appels: string[] = [];
  const find = (n: string) => { const c = cts.find((x) => x.spec.name === n || x.id.startsWith(n)); if (!c) throw new Error(`conteneur inconnu : ${n}`); return c; };
  const base: Record<string, (...a: unknown[]) => unknown> = {
    ps: (all = false) => (all ? cts : cts.filter((c) => c.state.status === 'en marche')), find: (n) => find(String(n)),
    start: async (n) => find(String(n)), stop: async (n) => find(String(n)), restart: async (n) => find(String(n)), rm: async (n) => find(String(n)).spec, resize: async (n) => find(String(n)),
    run: () => { throw new Error('essai'); }, runJob: () => { throw new Error('essai'); }, pull: () => { throw new Error('essai'); }, pullJob: () => { throw new Error('essai'); },
    startJob: () => { throw new Error('essai'); }, rmi: () => { throw new Error('essai'); }, execArgs: () => { throw new Error('essai'); }, inspect: () => { throw new Error('essai'); },
    logs: () => [], images: () => [], findImage: () => undefined, jobs: () => [],
  };
  const e = new Proxy(base, { get: (t, k) => { const f = t[String(k)]; return typeof f === 'function' ? (...a: unknown[]) => { appels.push(String(k)); return f(...a); } : f; } });
  return { appels, e: e as unknown as EngineLike };
}
function monde() {
  const home = neuf('arche-droits-'), moteurDir = neuf('arche-droits-moteur-');
  const m = fauxMoteur([ctr('web'), ctr('dort', 'arrêté'), ctr('tombe', 'sorti')]); useEngine(() => m.e);
  Object.assign(systemeArche, { plateforme: () => 'linux', coeurs: () => 4, dossierMoteur: () => moteurDir, disque: () => ({ libre: 1e11, total: 5e11 }), stat: () => undefined });
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), {
    run: async () => ({ code: 1, out: '', err: 'essai : aucune commande' }),
    fetch: (async () => { throw new Error('essai : aucune sortie réseau'); }) as never, notify: async () => {}, autonomy: () => 'equilibre',
  });
  return { v, ...m, fin: () => v.stop() };
}

// Les actions d'Arche laissées ouvertes (lues dans le module, une à une) : des lectures, et deux cas tenus par une règle.
// (suite du 02/12 : « journaux » et « journal_direct » passent au propriétaire seul, comme « Tous les journaux »)
const LECTURES = ['lister', 'nouvelles_versions', 'images', 'ports', 'services', 'tableau', 'fiche', 'volumes', 'reseaux', 'piles', 'catalogue', 'mises_a_jour', 'limites', 'etat_dit', 'etat_ressources'];
const SELON_ENTREE = ['demarrer', 'commande']; // demarrer : ouvert seulement pour un conteneur sorti tout seul ; commande : ouverte seulement pour une lecture (ps, logs…)
const ENTREE: Record<string, unknown> = { conteneur: 'dort', image: 'registre.example.org/autre:1.0', ligne: 'rm web', commande: 'ls', service: 'site', pile: 'p', volume: 'v', reseau: 'r', nom: 'x', geste: 'arreter', app: 'wiki', texte: 'services:\n  a:\n    image: x', min: 1 };

test('Arche : toute action qui n\'est pas une lecture relue est « propriétaire seul » (une action oubliée rougit ici)', () => {
  const w = monde();
  try {
    const ouvertes = w.v.module('naglfar')!.actions.filter((a) => {
      const seul = typeof a.proprietaireSeul === 'function' ? a.proprietaireSeul(ENTREE) : a.proprietaireSeul === true;
      return !seul;
    }).map((a) => a.id).sort();
    assert.deepEqual(ouvertes, [...LECTURES].sort(), 'seules les lectures relues restent ouvertes à un autre que le propriétaire');
    for (const id of SELON_ENTREE) assert.ok(w.v.action('naglfar', id), id);
  } finally { w.fin(); }
});

// (« demarrer » lit l'état du conteneur — un seul appel « find », sans geste — pour savoir s'il est sorti tout seul)
const gestes = () => [] as string[];
test('Arche : chaque geste refusé à tout autre que le propriétaire, sans un seul appel au moteur (lecture comprise)', async () => {
  const w = monde();
  try {
    const ids = w.v.module('naglfar')!.actions.map((a) => a.id).filter((id) => !LECTURES.includes(id));
    assert.ok(ids.length >= 45, `${ids.length} gestes`);
    const membre = { login: 'ami', name: 'Ami', groups: [] };
    const appelants: Array<[string, (id: string) => Promise<{ ok?: boolean; text: string }>]> = [
      ['membre avec droit', (id) => { setVerificateur(() => undefined); return auNomDe(membre, () => w.v.act('naglfar', id, ENTREE)); }],
      ['membre sans droit', (id) => { setVerificateur(() => 'pas de droit sur Arche'); return auNomDe(membre, () => w.v.act('naglfar', id, ENTREE)); }],
      ['clé (invité)', (id) => w.v.act('naglfar', id, ENTREE, { qui: 'guest' })],
      ['membre qui parle', (id) => w.v.act('naglfar', id, ENTREE, { qui: 'member' })],
      ['automatisation', (id) => w.v.act('naglfar', id, ENTREE, { auto: true, by: 'automatisation' })],
      ['réflexe', (id) => w.v.act('naglfar', id, ENTREE, { by: 'réflexe' })],
      ['Odin de lui-même', (id) => w.v.act('naglfar', id, ENTREE, { by: 'odin' })],
      ['conversation marquée', (id) => w.v.act('naglfar', id, ENTREE, { marque: true })],
      ['autre appli sans action de départ', (id) => w.v.act('naglfar', id, ENTREE, { de: 'saga', by: 'toi' })],
    ];
    for (const [qui, f] of appelants) for (const id of ids) {
      w.appels.length = 0;
      const r = await f(id);
      assert.equal(r.ok, false, `${qui} : ${id} (${r.text})`);
      assert.deepEqual(w.appels.filter((x) => !(id === 'demarrer' && x === 'find')), gestes(), `${qui} : ${id} n'a rien demandé au moteur`);
    }
    setVerificateur(() => undefined);
    // Le soin : un conteneur sorti tout seul se relance (ni grave, ni réservé, comme avant) — et rien d'autre par là.
    assert.equal((await w.v.act('naglfar', 'demarrer', { conteneur: 'tombe' }, { by: 'réflexe' })).ok, true);
    assert.equal((await w.v.act('naglfar', 'demarrer', { conteneur: 'dort' }, { by: 'réflexe' })).ok, false, 'un conteneur arrêté par le propriétaire ne se relance pas par le soin');
    // Le propriétaire en personne : ses gestes partent toujours (ici : arrêter, puis une commande).
    w.appels.length = 0;
    assert.equal((await w.v.act('naglfar', 'arreter', { conteneur: 'web' })).ok, true);
    assert.ok(w.appels.includes('stop'));
  } finally { setVerificateur(() => undefined); w.fin(); }
});

test('Arche : tablettes « maison » et « complet », par le vrai serveur de l\'écran de la maison — bouton et parole refusés, sans session : 401', async () => {
  const w = monde();
  setValhalla(w.v); resetGladsheim();
  let dit = '';
  const srv = serveurHttp((req, res) => { void maisonRoute(req, res, new URL(req.url!, 'http://x'), { authed: false, name: '', mascot: '<svg></svg>', fail: () => {},
    // ce qu'Odin fait quand la tablette lui parle : ici, il lance un geste d'Arche (comme le ferait un outil de la conversation)
    ask: async () => { const r = await w.v.act('naglfar', dit, ENTREE, { by: 'toi' }); return r.text; } }).then((fait) => { if (!fait) { res.writeHead(404); res.end(); } }); });
  try {
    const ids = w.v.module('naglfar')!.actions.map((a) => a.id).filter((id) => !LECTURES.includes(id));
    for (const id of ids) {
      const r = await w.v.act('gladsheim', 'bouton', { appli: 'naglfar', action: id, reglages: Object.entries(ENTREE).filter(([, x]) => typeof x !== 'object').map(([k, x]) => `${k}=${String(x).replace(/\n/g, ' ')}`).join('\n'), nom: `geste ${id}` });
      assert.notEqual(r.ok, false, `${id} : ${r.text}`);
    }
    const tuiles = (w.v.ctx('gladsheim').settings.tiles as Array<{ id: string; module: string; action: string }>).filter((t) => t.module === 'naglfar');
    assert.equal(tuiles.length, ids.length);
    const cle = async (droits: string, nom: string) => ((await w.v.act('gladsheim', 'cle_tablette', { nom, droits })).data as { key: string }).key;
    const tablettes = { maison: await cle('maison', 'Cuisine'), complet: await cle('complet', 'Salon') };
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    const poster = async (chemin: string, corps: unknown, cle?: string) => {
      const r = await fetch(`${base}${chemin}`, { method: 'POST', headers: { 'x-odin': '1', 'content-type': 'application/json', ...(cle ? { 'x-odin-maison': cle } : {}) }, body: JSON.stringify(corps) });
      return { statut: r.status, corps: await r.json() as { ok: boolean; text?: string } };
    };
    const lectures: Record<string, number> = {};
    for (const [droits, cle] of Object.entries(tablettes)) for (const t of tuiles) {
      w.appels.length = 0;
      const r = await poster('/api/maison/bouton', { id: t.id, confirm: true }, cle);
      assert.equal(r.corps.ok, false, `tablette ${droits} : ${t.action} (${r.corps.text})`);
      assert.deepEqual(w.appels.filter((x) => !['find', 'ps'].includes(x)), [], `tablette ${droits} : ${t.action} sans geste au moteur`);
      if (droits === 'complet') assert.match(String(r.corps.text), /Refusé depuis .*Salon.*session du propriétaire seulement|^Il manque/, t.action);
      lectures[droits] = (lectures[droits] ?? 0) + w.appels.length;
    }
    // (les seules lectures de l'état faites avant le refus viennent de la fonction « grave », appelée par l'écran de la
    // maison et par Valhalla avant l'appli : aucun geste. Le module, lui, n'en ajoute plus.)
    assert.ok((lectures.complet ?? 0) <= 2 * tuiles.length + 4, `lectures avant refus : ${JSON.stringify(lectures)}`);
    // Une tablette « complet » qui parle à Odin : l'action lancée pendant sa demande reste « depuis la tablette ».
    for (const id of ['supprimer', 'lancer', 'executer', 'arreter', 'regler_service', 'journaux_tous', 'journaux', 'journal_direct', 'auto_maj_cocher', 'auto_maj_heures', 'auto_maj']) {
      dit = id; w.appels.length = 0;
      const r = await poster('/api/maison/dire', { texte: `fais ${id}` }, tablettes.complet);
      assert.match(String(r.corps.text), /Refusé depuis .*Salon/, id);
      assert.deepEqual(w.appels.filter((x) => !['find', 'ps'].includes(x)), [], `parole : ${id} sans geste au moteur`);
    }
    // Sans session ni clé : rien.
    w.appels.length = 0;
    assert.equal((await poster('/api/maison/bouton', { id: tuiles[0].id, confirm: true })).statut, 401);
    assert.deepEqual(w.appels, []);
  } finally { srv.close(); w.fin(); }
});

test('Tous les journaux (relecture) : valeur séparée de son nom par une espace, secret coupé sur deux lignes, longue ligne — masqués avant la recherche', async () => {
  const { journauxTous, masquerBouts } = await import('../src/valhalla/modules/naglfar.ts');
  const SECRET = 'Valeur-Tres-Secrete-4c3b2a';
  const web = ctr('web'); (web.spec as { env: Record<string, string> }).env = { DB_PASSWORD: SECRET };
  const j = [
    { at: '2026-12-02T08:00:01.000Z', stream: 'o' as const, text: `connexion ${SECRET.slice(0, 13)}` },
    { at: '2026-12-02T08:00:02.000Z', stream: 'o' as const, text: `${SECRET.slice(13)} suite` },
    { at: '2026-12-02T08:00:03.000Z', stream: 'o' as const, text: '--password hunter2hunter2 --token abcdefabcdef1234' },
    { at: '2026-12-02T08:00:04.000Z', stream: 'e' as const, text: `${'x'.repeat(1990)}${SECRET}` },
    { at: '2026-12-02T08:00:05.000Z', stream: 'o' as const, text: 'A'.repeat(16_000) },
  ];
  useEngine(() => ({ ps: () => [web], find: () => web, logs: (_n: string, t: number) => j.slice(-t) }) as unknown as EngineLike);
  const r = journauxTous({});
  const tout = JSON.stringify(r);
  for (const bout of [SECRET.slice(0, 13), SECRET.slice(13), 'hunter2hunter2', 'abcdefabcdef1234', SECRET.slice(0, 10)]) assert.ok(!tout.includes(bout), `« ${bout} » ne sort pas`);
  for (const q of ['hunter2', 'abcdef', SECRET.slice(0, 8), SECRET.slice(-8)]) assert.equal(journauxTous({ q }).trouve, 0, q);
  assert.ok(r.lignes.every((l) => l.texte.length <= 2000));
  assert.equal(r.lignes.find((l) => l.at.endsWith('05.000Z'))?.coupee, true);
  // un mot ordinaire n'est pas pris pour un bout de secret (6 caractères au moins, au bord de la ligne)
  assert.equal(masquerBouts('fin Valeu', [SECRET]), 'fin Valeu');
  assert.equal(journauxTous({ q: 'connexion' }).trouve, 1);
  // le journal d'un conteneur (ouvert à un membre et à une tablette) a les mêmes masques
  const { journalBorne } = await import('../src/valhalla/modules/naglfar.ts');
  const un = JSON.stringify(journalBorne(web));
  for (const bout of [SECRET.slice(0, 13), SECRET.slice(13), 'hunter2hunter2', 'abcdefabcdef1234']) assert.ok(!un.includes(bout), `journal d'un conteneur : « ${bout} » ne sort pas`);
});
