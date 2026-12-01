// Cyclope : ranger la grille « Direct » (sa demande du 01/12 : « Il peut avoir plusieurs caméras visibles sur Cyclope et
// je peux repositionner, les déplacer, les mettre en ordre, changer la taille »). Côté serveur : les trois actions neuves
// sont au propriétaire seul (refusées à chaque autre public, sans rien lire ni écrire), l'entrée est vérifiée (noms
// connus, tailles de la liste, liste bornée), une caméra ajoutée arrive à la fin, une caméra retirée disparaît,
// « Remettre comme avant » ; la vue du module et l'écran de la maison ne changent pas ; ranger ne prend aucune image.
// Aucune vraie caméra : la « prise » d'image est fabriquée.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { himinbjorg } from '../src/valhalla/modules/himinbjorg.ts';
import { lireDemande, MAX_PLACES, rangement, TAILLES } from '../src/valhalla/himinbjorg/grille.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { resetGladsheim } from '../src/valhalla/modules/gladsheim.ts';
import { auNomDe } from '../src/valhalla/sso/acces.ts';
import { valhallaPost } from '../src/web/valhalla-api.ts';
import { maisonRoute } from '../src/web/maison-api.ts';

const CAMS = ['Portail', 'Jardin', 'Garage'];
const R = {} as { v: Valhalla; home: string; srv: ReturnType<typeof createServer>; base: string; complet: Record<string, string>; maison: Record<string, string>; prises: number };
const reglages = () => JSON.stringify(R.v.ctx('himinbjorg').settings);
const places = async () => ((await R.v.act('himinbjorg', 'grille_lire')).data as { places: Array<{ nom: string; taille: string }>; origine: boolean });
const cam = (name: string) => ({ name, url: 'rtsp://192.0.2.30/flux', motion: false, record: false, sensitivity: 2 });

describe('Cyclope : ranger la grille « Direct »', () => {
  before(async () => {
    R.home = mkdtempSync(join(tmpdir(), 'cyclope-grille-')); R.prises = 0;
    const fetchCoupe = (async () => { throw new Error('réseau coupé par l\'essai'); }) as typeof fetch;
    const run = async (cmd: string, args: string[]) => { if (cmd === 'ffmpeg') { R.prises++; writeFileSync(args[args.length - 1], 'IMAGE-FABRIQUEE'); return { code: 0, out: '', err: '' }; } return { code: 1, out: '', err: '' }; };
    R.v = new Valhalla(R.home, allModules({ paths: { home: R.home, workspace: R.home }, cfg: DEFAULT_CONFIG } as never), { run, fetch: fetchCoupe, notify: async () => {}, autonomy: () => 'equilibre' });
    setValhalla(R.v); resetGladsheim();
    R.v.ctx('himinbjorg').saveSettings({ cams: CAMS.map(cam) });
    const cle = async (nom: string, droits: string) => ((await R.v.act('gladsheim', 'cle_tablette', { nom, droits })).data as { key: string }).key;
    R.complet = { 'x-odin-maison': await cle('Tablette complète', 'complet') };
    R.maison = { 'x-odin-maison': await cle('Tablette maison', 'maison') };
    R.srv = createServer((req, res) => { void maisonRoute(req, res, new URL(req.url!, 'http://x'), { authed: false, name: '', mascot: '<svg></svg>', fail: () => {}, ask: async () => '' }).then((f) => { if (!f) { res.writeHead(404); res.end(); } }); });
    await new Promise<void>((ok) => R.srv.listen(0, 'localhost', () => ok()));
    const a = R.srv.address() as { address: string; port: number }; R.base = `http://${a.address.includes(':') ? `[${a.address}]` : a.address}:${a.port}`;
  });
  after(() => { R.srv?.close(); setValhalla(undefined); R.v?.stop(); if (R.home) rmSync(R.home, { recursive: true, force: true }); });

  test('droits : lire, ranger et remettre sont refusés à tout autre que le propriétaire en personne, sans rien lire ni écrire', async () => {
    const demande = JSON.stringify([{ nom: 'Garage', taille: 'large' }]);
    const actions: Array<[string, Record<string, unknown>]> = [['grille_lire', {}], ['grille_ranger', { grille: demande }], ['grille_remettre', {}]];
    await R.v.act('himinbjorg', 'grille_ranger', { grille: JSON.stringify([{ nom: 'Jardin', taille: 'petite' }]) });
    const membre = { login: 'nour', name: 'Nour', groups: ['famille'] };
    for (const [id, input] of actions) {
      const publics: Array<[string, () => Promise<{ ok?: boolean; data?: unknown }>]> = [
        ['membre (qui)', () => R.v.act('himinbjorg', id, input, { qui: 'member' })],
        ['membre (connecté)', () => auNomDe(membre, () => R.v.act('himinbjorg', id, input))],
        ['automatisation', () => R.v.act('himinbjorg', id, input, { auto: true })],
        ['tablette « complet »', () => R.v.act('himinbjorg', id, input, { by: 'tablette « Tablette complète »' as never })],
        ['tablette « maison »', () => R.v.act('himinbjorg', id, input, { by: 'tablette « Tablette maison »' as never })],
        ['conversation marquée', () => R.v.act('himinbjorg', id, input, { marque: true })],
        ['clé d\'accès, sans session', async () => await valhallaPost('/api/valhalla/act', { module: 'himinbjorg', action: id, input }, { sessionProprio: false }) as { ok?: boolean }],
      ];
      for (const [qui, f] of publics) {
        const avant = reglages(), prises = R.prises, r = await f();
        assert.equal(r.ok, false, `${id} · ${qui} : refusé`);
        assert.equal(r.data, undefined, `${id} · ${qui} : rien de lu`);
        assert.equal(reglages(), avant, `${id} · ${qui} : rien d'écrit`);
        assert.equal(R.prises, prises, `${id} · ${qui} : aucune image prise`);
      }
    }
    // Le propriétaire, depuis sa session : permis.
    for (const [id, input] of actions) assert.notEqual((await valhallaPost('/api/valhalla/act', { module: 'himinbjorg', action: id, input }, { sessionProprio: true }) as { ok?: boolean }).ok, false, `${id} : le propriétaire`);
    await R.v.act('himinbjorg', 'grille_remettre');
  });

  test('l\'ordre et les tailles d\'origine, puis un rangement gardé, relu tel quel', async () => {
    const d = await places();
    assert.equal(d.origine, true);
    assert.deepEqual(d.places, CAMS.map((nom) => ({ nom, taille: 'moyenne' })), 'l\'ordre de la liste, taille moyenne');
    const voulu = [{ nom: 'Garage', taille: 'large' }, { nom: 'Portail', taille: 'petite' }, { nom: 'Jardin', taille: 'grande' }];
    const r = await R.v.act('himinbjorg', 'grille_ranger', { grille: JSON.stringify(voulu) });
    assert.equal(r.ok, true, r.text);
    const e = await places();
    assert.equal(e.origine, false);
    assert.deepEqual(e.places, voulu);
    // Une liste partielle : les caméras oubliées par la demande reviennent à la fin (rien n'est perdu).
    await R.v.act('himinbjorg', 'grille_ranger', { grille: [{ nom: 'Jardin', taille: 'petite' }] });
    assert.deepEqual((await places()).places, [{ nom: 'Jardin', taille: 'petite' }, { nom: 'Portail', taille: 'moyenne' }, { nom: 'Garage', taille: 'moyenne' }]);
    await R.v.act('himinbjorg', 'grille_ranger', { grille: JSON.stringify(voulu) });
  });

  test('une demande fausse est refusée en entier : rien n\'est gardé', async () => {
    const avant = reglages();
    const fausses: unknown[] = [
      JSON.stringify([{ nom: 'Cuisine', taille: 'petite' }]), // caméra inconnue
      JSON.stringify([{ nom: 'portail', taille: 'petite' }]), // le nom exact seulement
      JSON.stringify([{ nom: 'Portail', taille: 'petite' }, { nom: 'Portail', taille: 'grande' }]), // deux fois
      JSON.stringify([{ nom: 'Portail', taille: 'immense' }]), // taille hors de la liste
      JSON.stringify([{ nom: 'Portail' }]), // sans taille
      JSON.stringify({ nom: 'Portail', taille: 'petite' }), // pas une liste
      JSON.stringify(['Portail']), JSON.stringify([null]), JSON.stringify([[]]), '[{"nom":', 'x'.repeat(40_001), '',
      Array.from({ length: MAX_PLACES + 1 }, () => ({ nom: 'Portail', taille: 'petite' })),
    ];
    for (const f of fausses) {
      const r = await R.v.act('himinbjorg', 'grille_ranger', { grille: f });
      assert.equal(r.ok, false, `refusé : ${String(typeof f === 'string' ? f : JSON.stringify(f)).slice(0, 60)}`);
      assert.equal(reglages(), avant, 'rien n\'a changé');
    }
    assert.deepEqual([...TAILLES], ['petite', 'moyenne', 'grande', 'large']);
    // Le texte d'un nom qui ressemble à du code reste un nom : seul un nom connu passe.
    assert.throws(() => lireDemande('[{"nom":"__proto__","taille":"petite"}]', CAMS));
    assert.deepEqual(rangement([{ nom: '__proto__', taille: 'petite' }, { nom: 'Garage', taille: 'zzz' }], ['Garage']).places, [{ nom: 'Garage', taille: 'moyenne' }], 'un rangement abîmé est relu prudemment');
  });

  test('une caméra ajoutée arrive à la fin ; une caméra retirée disparaît du rangement ; réajoutée, elle revient à la fin', async () => {
    await R.v.act('himinbjorg', 'ajouter', { nom: 'Cave', adresse: 'rtsp://192.0.2.31/flux', mouvement: false });
    assert.deepEqual((await places()).places.map((p) => p.nom), ['Garage', 'Portail', 'Jardin', 'Cave']);
    assert.equal((await places()).places[3].taille, 'moyenne');
    await R.v.act('himinbjorg', 'retirer', { camera: 'Portail' });
    assert.deepEqual((await places()).places.map((p) => p.nom), ['Garage', 'Jardin', 'Cave']);
    assert.ok(!JSON.stringify(R.v.ctx('himinbjorg').settings.grille).includes('Portail'), 'oubliée aussi dans les réglages');
    await R.v.act('himinbjorg', 'ajouter', { nom: 'Portail', adresse: 'rtsp://192.0.2.30/flux', mouvement: false });
    assert.deepEqual((await places()).places, [{ nom: 'Garage', taille: 'large' }, { nom: 'Jardin', taille: 'grande' }, { nom: 'Cave', taille: 'moyenne' }, { nom: 'Portail', taille: 'moyenne' }]);
  });

  test('« Remettre comme avant » : l\'ordre de la liste des caméras et la taille d\'origine', async () => {
    const r = await R.v.act('himinbjorg', 'grille_remettre');
    assert.equal(r.ok, true);
    const d = await places();
    assert.equal(d.origine, true);
    assert.deepEqual(d.places, ['Jardin', 'Garage', 'Cave', 'Portail'].map((nom) => ({ nom, taille: 'moyenne' })));
    assert.equal(R.v.ctx('himinbjorg').settings.grille, undefined, 'plus rien de gardé');
  });

  test('ranger et remettre ne touchent à aucun autre réglage de Cyclope (zones, garde, continu, plaques…)', async () => {
    const ctx = R.v.ctx('himinbjorg');
    // Des réglages de chaque sorte, posés à la main (comme les autres actions les rangent).
    ctx.saveSettings({ cams: (ctx.settings.cams as Array<Record<string, unknown>>).map((c, i) => ({ ...c, sensitivity: 4, zones: [{ nom: `Zone ${i}`, points: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] }], continu: i === 0 })),
      keepDays: 11, clipSeconds: 42, continuJours: 9, continuPlafondGo: 33, plaques: [{ plaque: 'AB-123-CD', nom: 'Voisin' }], autreChose: { garde: true } });
    const sans = () => { const x = { ...R.v.ctx('himinbjorg').settings }; delete x.grille; return JSON.stringify(x); };
    const avant = sans();
    await R.v.act('himinbjorg', 'grille_ranger', { grille: JSON.stringify([{ nom: 'Cave', taille: 'large' }]) });
    assert.equal(sans(), avant, 'ranger : les autres réglages sont intacts');
    assert.ok(R.v.ctx('himinbjorg').settings.grille, 'le rangement est gardé');
    await R.v.act('himinbjorg', 'grille_remettre');
    assert.equal(sans(), avant, 'remettre : les autres réglages sont intacts');
  });

  test('la vue, l\'écran de la maison (tablettes « complet » et « maison ») et le widget « Caméra » ne changent pas ; aucune image prise', async () => {
    const vue = async () => JSON.stringify(await himinbjorg.view(R.v.ctx('himinbjorg'), new URLSearchParams()));
    const ecran = async (h: Record<string, string>) => {
      const e = await (await fetch(R.base + '/api/maison/etat', { headers: h })).json() as Record<string, unknown> & { fenetre?: Array<{ widgets: Array<Record<string, unknown>> }> };
      // (l'écran porte aussi l'heure et d'autres applis : on compare ce qui vient de Cyclope et les caméras)
      const w = (e.fenetre ?? []).flatMap((p) => p.widgets).filter((x) => JSON.stringify(x).includes('Cyclope') || String(x.kind) === 'camera').map((x) => ({ ...x, id: '' }));
      return JSON.stringify({ w, cameras: e.cameras ?? null });
    };
    const [v0, c0, m0, p0] = [await vue(), await ecran(R.complet), await ecran(R.maison), R.prises];
    await R.v.act('himinbjorg', 'grille_ranger', { grille: JSON.stringify([{ nom: 'Cave', taille: 'large' }, { nom: 'Garage', taille: 'petite' }]) });
    assert.equal(await vue(), v0, 'la vue n\'a pas changé');
    assert.equal(await ecran(R.complet), c0, 'la tablette « complet » ne reçoit rien de plus');
    assert.equal(await ecran(R.maison), m0, 'la tablette « maison » non plus');
    const tout = JSON.stringify(await (await fetch(R.base + '/api/maison/etat', { headers: R.complet })).json());
    for (const x of ['large', 'petite', 'grille', 'taille']) assert.ok(!tout.includes(`"${x}"`), `l'écran ne porte pas « ${x} »`);
    assert.ok(!(await vue()).includes('grille'), 'la vue ne porte pas le rangement');
    await R.v.act('himinbjorg', 'grille_lire'); await R.v.act('himinbjorg', 'grille_remettre');
    assert.equal(R.prises, p0, 'ranger ne prend aucune image');
  });
});
