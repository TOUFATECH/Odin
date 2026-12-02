// Arche (identifiant interne naglfar), lot de parité du 02/12 (maquette « Conteneurs » validée : sa mise en page reste).
// AUCUN vrai conteneur : le moteur est un faux, ses sorties sont données au VRAI chemin du code d'Arche.
// - « Tous les journaux » : le journal de tous les conteneurs mêlé par heure ; les secrets masqués AVANT la recherche
//   (chercher la valeur d'un secret ne la trouve jamais) ; « erreurs seulement » ; un conteneur choisi ; bornes ;
// - droits : ce qui lance, change ou supprime un conteneur, une image ou un service est au propriétaire seul (un membre
//   est refusé) ; une tablette « complet » de l'écran de la maison est refusée par Arche elle-même, PAR LE VRAI SERVEUR,
//   et rien n'est touché ; une lecture reste permise.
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
import { JOURNAUX_TOUS, journauxTous, RESERVEES_PARITE, systemeArche, useEngine, type EngineLike } from '../src/valhalla/modules/naglfar.ts';
import type { Ctr } from '../src/valhalla/hringhorni/engine.ts';

const dossiers: string[] = [];
const neuf = (p: string) => { const d = mkdtempSync(join(tmpdir(), p)); dossiers.push(d); return d; };
const origine = { ...systemeArche };
after(() => { Object.assign(systemeArche, origine); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

const SECRET = 'Valeur-Tres-Secrete-4c3b2a';
const ESC = String.fromCharCode(27);
function ctr(nom: string, o: { etat?: Ctr['state']['status']; env?: Record<string, string> } = {}): Ctr {
  const id = `${nom.replace(/[^a-f0-9]/g, 'a').padEnd(12, 'b')}${'c'.repeat(52)}`.slice(0, 64);
  return {
    id, spec: { id, name: nom, image: `registre.example.org/${nom}:1.0`, imageId: 'sha256:img', cmd: [], env: o.env ?? {}, workdir: '/', user: '', ports: [], mounts: [], restart: 'sauf-arret', cpus: '1', hostname: nom, labels: {} },
    state: { status: o.etat ?? 'en marche', startedAt: '2026-12-02T08:00:00.000Z', ip: '10.0.0.12' },
  } as unknown as Ctr;
}
function fauxMoteur(cts: Ctr[]) {
  const f = { gestes: [] as string[], logsTail: [] as number[], journal: new Map<string, Array<{ at: string; stream: 'o' | 'e'; text: string }>>() };
  const find = (n: string) => { const c = cts.find((x) => x.spec.name === n || x.id.startsWith(n)); if (!c) throw new Error(`conteneur inconnu : ${n}`); return c; };
  const note = (g: string) => async (n: string) => { f.gestes.push(`${g} ${n}`); return find(n); };
  const non = (g: string) => () => { f.gestes.push(g); throw new Error('essai'); };
  const e = {
    ps: (all = false) => (all ? cts : cts.filter((c) => c.state.status === 'en marche')), find,
    start: note('start'), stop: note('stop'), restart: note('restart'), rm: async (n: string) => { f.gestes.push(`rm ${n}`); return find(n).spec; },
    run: non('run'), runJob: non('runJob'), pull: non('pull'), pullJob: non('pullJob'), startJob: non('startJob'), rmi: non('rmi'), execArgs: non('exec'),
    logs: (n: string, tail = 200) => { f.logsTail.push(tail); return (f.journal.get(find(n).spec.name) ?? []).slice(-tail); },
    images: () => [{ id: 'sha256:autre', names: ['registre.example.org/vieux:1.0'], size: 1, created: '' }],
    inspect: () => { throw new Error('essai'); }, findImage: () => undefined, jobs: () => [],
    resize: async (n: string) => { f.gestes.push(`resize ${n}`); return find(n); },
  };
  return { f, e: e as unknown as EngineLike };
}
function monde(cts: Ctr[]) {
  const home = neuf('arche-parite-'), moteurDir = neuf('arche-parite-moteur-');
  const m = fauxMoteur(cts); useEngine(() => m.e);
  Object.assign(systemeArche, { plateforme: () => 'linux', coeurs: () => 4, dossierMoteur: () => moteurDir, disque: () => ({ libre: 1e11, total: 5e11 }), stat: () => undefined });
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: DEFAULT_CONFIG } as never), {
    run: async () => ({ code: 1, out: '', err: 'essai : aucune commande' }),
    fetch: (async () => { throw new Error('essai : aucune sortie réseau'); }) as never, notify: async () => {}, autonomy: () => 'equilibre',
  });
  return { v, home, ...m, fin: () => v.stop() };
}
const L = (at: string, text: string, stream: 'o' | 'e' = 'o') => ({ at: `2026-12-02T${at}.000Z`, stream, text });
const hms = (k: number, h: string) => `${h}:${String(Math.floor(k / 60)).padStart(2, '0')}:${String(k % 60).padStart(2, '0')}`;

test('Tous les journaux : mêlés par heure, secrets masqués avant la recherche, erreurs seulement, un conteneur, bornés', async () => {
  const w = monde([ctr('web', { env: { DB_PASSWORD: SECRET } }), ctr('wiki'), ctr('dort', { etat: 'arrêté' })]);
  try {
    w.f.journal.set('web', [L('08:00:01', 'démarrage du serveur'), L('08:00:05', `connexion avec ${SECRET}`), L('08:00:09', 'ERREUR disque plein', 'e')]);
    w.f.journal.set('wiki', [L('08:00:03', 'Wiki prêt'), L('08:00:07', 'token=abcdef0123456789 reçu'), L('08:00:08', `${ESC}[31mrouge${ESC}[0m`)]);
    w.f.journal.set('dort', [L('07:00:00', 'dernière ligne avant arrêt')]);
    const r = await w.v.act('naglfar', 'journaux_tous', {});
    assert.equal(r.ok, true, r.text);
    const d = r.data as ReturnType<typeof journauxTous>;
    assert.deepEqual(d.lignes.map((l) => `${l.at.slice(11, 19)} ${l.conteneur}`), ['07:00:00 dort', '08:00:01 web', '08:00:03 wiki', '08:00:05 web', '08:00:07 wiki', '08:00:08 wiki', '08:00:09 web'], 'mêlé par heure, un conteneur arrêté aussi');
    const tout = JSON.stringify(d) + r.text;
    assert.ok(!tout.includes(SECRET), 'le secret des variables ne sort jamais');
    assert.ok(!tout.includes('abcdef0123456789'), 'un jeton écrit dans le journal est masqué');
    assert.ok(!tout.includes(ESC), 'sans couleurs du terminal');
    assert.ok(w.f.logsTail.every((n) => n <= JOURNAUX_TOUS.lignesParConteneur), 'jamais plus de 400 lignes demandées au moteur');
    // Chercher la valeur d'un secret : rien (le masque passe AVANT la recherche).
    assert.equal(journauxTous({ q: SECRET }).trouve, 0);
    assert.equal(journauxTous({ q: SECRET.slice(0, 12) }).trouve, 0);
    // Un mot, sans tenir compte des majuscules ; des caractères d'expression régulière sont pris tels quels.
    assert.deepEqual(journauxTous({ q: 'wiki' }).lignes.map((l) => l.texte), ['Wiki prêt']);
    assert.equal(journauxTous({ q: '.*' }).trouve, 0);
    assert.deepEqual(journauxTous({ erreurs: true }).lignes.map((l) => `${l.conteneur} ${l.texte}`), ['web ERREUR disque plein']);
    assert.deepEqual(journauxTous({ conteneurs: 'wiki' }).lignes.map((l) => l.conteneur), ['wiki', 'wiki', 'wiki']);
    assert.deepEqual(journauxTous({ depuis: '2026-12-02T08:00:07.000Z' }).lignes.map((l) => l.at.slice(11, 19)), ['08:00:08', '08:00:09']);
    assert.throws(() => journauxTous({ q: 'x'.repeat(JOURNAUX_TOUS.rechercheMax + 1) }), /trop longue/);
    // Bornes : 500 lignes rendues au plus, les plus récentes.
    w.f.journal.set('wiki', Array.from({ length: 400 }, (_, k) => L(hms(k, '09'), `ligne ${k}`)));
    w.f.journal.set('web', Array.from({ length: 400 }, (_, k) => L(hms(k, '10'), `w ${k}`)));
    const b = journauxTous();
    assert.equal(b.lignes.length, JOURNAUX_TOUS.resultatsMax); assert.equal(b.coupe, true); assert.equal(b.lignes.at(-1)!.texte, 'w 399');
    // Sur un PC sans moteur : dit en clair, rien n'est lu.
    systemeArche.plateforme = () => 'win32';
    const sans = await w.v.act('naglfar', 'journaux_tous', {});
    assert.equal(sans.ok, false); assert.match(sans.text, /ne marche que sous Linux/);
  } finally { systemeArche.plateforme = () => 'linux'; w.fin(); }
});

test('Droits : un membre ne lance, ne change ni ne supprime aucun conteneur, image ou service ; « Tous les journaux » au propriétaire seul', async () => {
  const w = monde([ctr('web')]);
  try {
    for (const id of [...RESERVEES_PARITE, 'journaux_tous']) assert.equal(w.v.action('naglfar', id)?.a.proprietaireSeul, true, id);
    const essais: Array<[string, Record<string, unknown>]> = [['lancer', { image: 'registre.example.org/site:1.0' }], ['executer', { conteneur: 'web', commande: 'ls' }], ['supprimer', { conteneur: 'web' }], ['supprimer_image', { image: 'vieux' }], ['nettoyer', {}],
      ['creer_service', { nom: 'site', image: 'registre.example.org/site:1.0', ports: '8080:80' }], ['regler_service', { service: 'site', min: 1 }], ['demarrer_service', { service: 'site' }], ['arreter_service', { service: 'site' }], ['supprimer_service', { service: 'site' }], ['journaux_tous', {}]];
    for (const [id, input] of essais) assert.match((await w.v.act('naglfar', id, input, { qui: 'member' })).text, /seul le propriétaire/, `${id} : un membre`);
    assert.deepEqual(w.f.gestes, [], 'rien n\'a touché le moteur');
    assert.equal((await w.v.act('naglfar', 'lister', {}, { qui: 'member' })).ok, true, 'une lecture reste ouverte');
  } finally { w.fin(); }
});

test('Tablette « complet » de l\'écran de la maison, par le vrai serveur : chaque geste réservé ou grave d\'Arche refusé, rien touché ; une lecture et le soin passent', async () => {
  const w = monde([ctr('web'), ctr('tombe', { etat: 'sorti' })]);
  setValhalla(w.v); resetGladsheim();
  const srv = serveurHttp((req, res) => { void maisonRoute(req, res, new URL(req.url!, 'http://x'), { authed: false, name: '', mascot: '<svg></svg>', fail: () => {}, ask: async () => '' }).then((fait) => { if (!fait) { res.writeHead(404); res.end(); } }); });
  try {
    w.f.journal.set('web', [L('08:00:01', 'une ligne')]);
    const gestes: Array<[string, Record<string, unknown>]> = [['lancer', { image: 'registre.example.org/site:1.0' }], ['supprimer', { conteneur: 'web' }], ['executer', { conteneur: 'web', commande: 'ls' }], ['arreter', { conteneur: 'web' }],
      ['redemarrer', { conteneur: 'web' }], ['geste_fiche', { conteneur: 'web', geste: 'arreter' }], ['supprimer_image', { image: 'vieux' }], ['nettoyer', {}], ['tirer', { image: 'registre.example.org/site:1.0' }],
      ['commande', { ligne: 'rm web' }], ['journaux_tous', {}], ['regler_service', { service: 'site', min: 1 }]];
    const ouverts: Array<[string, Record<string, unknown>]> = [['lister', {}], ['images', {}], ['demarrer', { conteneur: 'tombe' }]];
    for (const [id, input] of [...gestes, ...ouverts]) assert.notEqual((await w.v.act('gladsheim', 'bouton', { appli: 'naglfar', action: id, reglages: Object.entries(input).map(([k, x]) => `${k}=${String(x)}`).join('\n'), nom: `${id} ${String(input.conteneur ?? '')}` })).ok, false, id);
    const tab = { 'x-odin-maison': ((await w.v.act('gladsheim', 'cle_tablette', { nom: 'Salon', droits: 'complet' })).data as { key: string }).key, 'x-odin': '1', 'content-type': 'application/json' };
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    const tuiles = (w.v.ctx('gladsheim').settings.tiles as Array<{ id: string; module: string; action: string; input: Record<string, unknown> }>).filter((t) => t.module === 'naglfar');
    assert.equal(tuiles.length, gestes.length + ouverts.length);
    const ouvert = (t: { action: string; input: Record<string, unknown> }) => ['lister', 'images'].includes(t.action) || (t.action === 'demarrer' && t.input?.conteneur === 'tombe');
    for (const t of tuiles.filter((x) => !ouvert(x))) {
      const r = await (await fetch(`${base}/api/maison/bouton`, { method: 'POST', headers: tab, body: JSON.stringify({ id: t.id, confirm: true }) })).json() as { ok: boolean; text: string };
      assert.equal(r.ok, false, `tablette : ${t.action} (${r.text})`);
      assert.match(r.text, /Refusé depuis .*Salon.*session du propriétaire seulement/, t.action);
    }
    assert.deepEqual(w.f.gestes, [], 'aucun refusé n\'a touché le moteur');
    // Une lecture passe ; le soin « relance un conteneur sorti tout seul » (ni grave ni réservé) aussi, comme avant.
    for (const t of tuiles.filter(ouvert)) {
      const r = await (await fetch(`${base}/api/maison/bouton`, { method: 'POST', headers: tab, body: JSON.stringify({ id: t.id, confirm: true }) })).json() as { ok: boolean; text: string };
      assert.equal(r.ok, true, `${t.action} : ${r.text}`);
    }
    assert.deepEqual(w.f.gestes, ['start tombe']);
  } finally { srv.close(); w.fin(); }
});
