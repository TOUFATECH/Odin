// Cyclope : lire un clip dans la page, de bout en bout par le VRAI serveur (la ligne de src/web/server.ts, sa réponse du
// 01/12 : « Oui, telle quelle »). GET /api/cyclope/lecture : le propriétaire, dans sa session, reçoit la vidéo (200, et
// 206 sur une plage) ; tous les autres sont refusés AVANT toute lecture (la référence, le dossier de Cyclope, la clé des
// vidéos ne sont pas touchés) : un membre qui a droit à Cyclope, une tablette « maison », une tablette « complet », la
// clé d'accès, la session ET la clé dans la même demande, sans session, le port direct d'une AUTRE appli, une demande
// venue d'un autre site ; une référence fausse ou signée par un autre démarrage d'Odin : 404. Aucune vraie caméra : un
// morceau du continu et un clip de mouvement fabriqués, rangés chiffrés par le vrai code.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import { join } from 'node:path';
import { T } from './banc/lib.ts';
import { vraiOdin, type VraiOdin } from './banc/odin-vrai.ts';
import { allModules, valhallaOf } from '../src/valhalla/odin.ts';
import { lierProprietaire, persona } from '../src/valhalla/sso/etat.ts';
import { directs, holderOf } from '../src/valhalla/directports.ts';
import { chiffrerFichier, cleVideos, EcrivainChiffre } from '../src/valhalla/himinbjorg/coffre-video.ts';
import { RACINE } from '../src/valhalla/himinbjorg/continu.ts';
import { ajouterEvenement, poserClip } from '../src/valhalla/himinbjorg/evenements.ts';

const IDS = ['var', 'gladsheim', 'apparence', 'himinbjorg', 'frigg'];
const MDP = 'une-lanterne-sous-le-manguier-bleu', CAM = 'Cour essai', SLUG = 'cour-essai';
const tt = new T(), orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
let v: VraiOdin, membre = '', cleMaison = '', cleComplet = '', portAutre = 0, portCyclope = 0, seg = '', clip = '', lus = 0;
const SEG = Buffer.concat([Buffer.from('MORCEAU-CONTINU-'), randomBytes(150_000)]), CLIP = Buffer.concat([Buffer.from('CLIP-MOUVEMENT-'), randomBytes(90_000)]);
const cookieDe = (r: Response, nom: string) => r.headers.getSetCookie().find((c) => c.startsWith(`${nom}=`))?.split(';')[0] ?? '';
async function entrer(ident: string): Promise<string> {
  let r = await fetch(`${v.url}/sso/odin`, { redirect: 'manual' }); assert.equal(r.status, 303);
  r = await fetch(new URL(r.headers.get('location')!, v.url), { redirect: 'manual' }); const demande = /name="demande" value="([^"]+)"/.exec(await r.text())![1];
  r = await fetch(`${v.url}/sso/autoriser`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: v.url }, body: new URLSearchParams({ demande, identifiant: ident, motdepasse: MDP }) });
  r = await fetch(r.headers.get('location')!, { redirect: 'manual' }); assert.equal(r.status, 303, 'session ouverte');
  return cookieDe(r, 'odin_session');
}
const lire = async (base: string, ref: string, h: Record<string, string>) => { const r = await fetch(`${base}/api/cyclope/lecture?ref=${encodeURIComponent(ref)}`, { headers: h, redirect: 'manual' }); return { status: r.status, corps: Buffer.from(await r.arrayBuffer()), h: r.headers }; };

// Le réseau coupé pour l'Odin d'essai (ses autres parties sortiraient sinon : météo, test de la connexion) : seule la
// boucle de la machine répond.
const local = (h: unknown) => h === undefined || h === null || h === '' || /^(127\.\d+\.\d+\.\d+|::1|localhost|::ffff:127\.\d+\.\d+\.\d+)$/i.test(String(h));
const hoteDe = (a: unknown[]) => { const o = (Array.isArray(a[0]) ? a[0][0] : a[0]) as { host?: string; path?: string } | undefined; if (o && typeof o === 'object') return o.path ? 'localhost' : o.host; return typeof a[1] === 'string' ? a[1] : undefined; };
const sorties: string[] = [];
const netConnect = net.Socket.prototype.connect, tlsConnect = tls.connect;
before(async () => {
  net.Socket.prototype.connect = function (this: net.Socket, ...a: unknown[]) { const h = hoteDe(a); if (!local(h)) { sorties.push(String(h)); process.nextTick(() => this.destroy(new Error('réseau coupé par l\'essai'))); return this; } return (netConnect as (...x: unknown[]) => net.Socket).apply(this, a); } as typeof net.Socket.prototype.connect;
  (tls as { connect: unknown }).connect = (...a: unknown[]) => { const h = hoteDe(a); if (!local(h)) { sorties.push(String(h)); const s = new net.Socket(); process.nextTick(() => s.destroy(new Error('réseau coupé par l\'essai'))); return s; } return (tlsConnect as (...x: unknown[]) => unknown)(...a); };
  for (const k of ['log', 'error', 'warn', 'info'] as const) console[k] = () => {};
  v = await vraiOdin(tt, { compte: true, modules: (o) => allModules(o).filter((m) => IDS.includes(m.id)) });
  v.o.cfg.web.portsParAppli = false;
  const va = valhallaOf()!, c = va.ctx('himinbjorg');
  // Détection éteinte : aucune prise ne part vers l'adresse (d'exemple) de la caméra.
  c.saveSettings({ cams: [{ name: CAM, url: 'rtsp://192.0.2.20/flux', motion: false, record: true, sensitivity: 2 }] });
  mkdirSync(join(c.dir, RACINE, SLUG), { recursive: true });
  const w = new EcrivainChiffre(join(c.dir, RACINE, SLUG, `${Date.now() - 120_000}-60000.cys`), cleVideos(c.home, c.dir)); w.ecrire(SEG); w.fermer();
  const dc = join(c.dir, 'clips', SLUG); mkdirSync(dc, { recursive: true });
  const nom = `${new Date(Date.now() - 60_000).toISOString().replace(/[:.]/g, '-')}.mp4`;
  writeFileSync(join(dc, `${nom}.encours`), CLIP); chiffrerFichier(join(dc, `${nom}.encours`), join(dc, `${nom}.cys`), cleVideos(c.home, c.dir));
  const e = ajouterEvenement({ home: c.home, dir: c.dir }, { cam: CAM, at: new Date().toISOString(), part: 9, zones: [], surveille: true });
  poserClip({ home: c.home, dir: c.dir }, e.id, `${nom}.cys`);
  // Un membre qui a le droit d'utiliser Cyclope.
  assert.equal((await va.act('var', 'ajouter', { login: 'membre-c', nom: 'Membre C', groupes: 'invite', mot_de_passe: MDP })).ok, true);
  for (const appli of ['odin', 'himinbjorg']) assert.equal((await va.act('var', 'donner_acces', { appli, qui: '@membre-c' })).ok, true);
  lierProprietaire(persona()!);
  membre = await entrer('membre-c');
  cleMaison = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette maison', droits: 'maison' })).data as { key: string }).key;
  cleComplet = ((await va.act('gladsheim', 'cle_tablette', { nom: 'Tablette complète', droits: 'complet' })).data as { key: string }).key;
  // Le port direct d'une AUTRE appli (Chronos) et celui de Cyclope : des ports du plan, libres, sur la boucle locale.
  const d = directs(); assert.ok(d, 'le gardien des ports directs tourne');
  for (const [app, fam] of [['frigg', 'Données'], ['himinbjorg', 'Maison']] as const) {
    for (let i = 0; i < 20; i++) {
      const p = await d.suggest(app, fam); if (!p || await holderOf(p)) continue;
      try { await d.set(app, p); if (app === 'frigg') portAutre = p; else portCyclope = p; break; } catch { /* pris entre-temps */ }
    }
  }
  assert.ok(portAutre && portCyclope, 'ports directs ouverts');
  // Les références : données par les actions « propriétaire seul », par le vrai serveur.
  const en = await v.json('/api/valhalla/act', { module: 'himinbjorg', action: 'enregistrements', input: { camera: CAM } });
  seg = ((en.body.data as { morceaux: Array<{ ref: string }> }).morceaux[0]).ref;
  const ev = await v.json('/api/valhalla/act', { module: 'himinbjorg', action: 'evenements', input: {} });
  clip = (ev.body.data as { evenements: Array<{ ref?: string }> }).evenements.find((x) => x.ref)!.ref!;
  assert.ok(seg && clip, 'deux références');
  // Compte les lectures que fait la route (le contexte de Cyclope demandé PAR lecture.ts) : un refus n'en fait aucune.
  const ctxDe = va.ctx.bind(va);
  va.ctx = ((id: string) => { if (id === 'himinbjorg' && /himinbjorg(?:\\|\/)lecture\.ts/.test(new Error().stack ?? '')) lus++; return ctxDe(id); }) as typeof va.ctx;
});
after(async () => { for (const a of ['frigg', 'himinbjorg']) { try { await directs()?.remove(a); } catch { /* déjà fermé */ } } await tt.end(); Object.assign(console, orig); }); // (le réseau reste coupé jusqu'à la fin du processus d'essai)

test('le propriétaire, dans sa session : 200 (déchiffré), 206 sur une plage, sur le port d\'Odin et sur celui de Cyclope ; la sonde de la page : 204', async () => {
  const lui = { cookie: v.session }, avant = lus;
  const s = await lire(v.url, seg, lui);
  assert.equal(s.status, 200); assert.equal(s.h.get('content-type'), 'video/mp4'); assert.match(s.h.get('cache-control') ?? '', /no-store/);
  assert.equal(s.h.get('x-cyclope-lecture'), '1'); assert.ok(s.corps.equals(SEG), 'le morceau du continu, déchiffré');
  const p = await lire(v.url, seg, { ...lui, range: 'bytes=65530-131080' });
  assert.equal(p.status, 206); assert.equal(p.h.get('content-range'), `bytes 65530-131080/${SEG.length}`); assert.ok(p.corps.equals(SEG.subarray(65530, 131081)));
  const c = await lire(v.url, clip, lui);
  assert.equal(c.status, 200); assert.ok(c.corps.equals(CLIP), 'le clip de mouvement (chiffré sur le disque), déchiffré');
  assert.ok(lus > avant, '(le compteur de lectures voit bien les lectures)');
  assert.equal((await lire(`http://127.0.0.1:${portCyclope}`, clip, lui)).status, 200, 'le port direct de Cyclope lui-même');
  const sonde = await fetch(`${v.url}/api/cyclope/lecture?sonde=1`, { headers: { ...lui, 'x-odin': '1' } });
  assert.equal(sonde.status, 204, 'la sonde : branchée, rien lu (aucune erreur dans la console de la page)'); assert.equal(sonde.headers.get('x-cyclope-lecture'), '1');
});

test('tous les autres : refusés AVANT toute lecture, sans un octet de la vidéo', async () => {
  const autres: Array<[string, string, Record<string, string>]> = [
    ['un membre qui a droit à Cyclope', v.url, { cookie: membre }],
    ['une tablette « maison »', v.url, { 'x-odin-maison': cleMaison }],
    ['une tablette « complet »', v.url, { 'x-odin-maison': cleComplet }],
    ['la clé d\'accès', v.url, { authorization: `Bearer ${v.token}` }],
    ['la session ET la clé d\'accès dans la même demande', v.url, { cookie: v.session, authorization: `Bearer ${v.token}` }],
    ['la session ET la clé (x-api-key)', v.url, { cookie: v.session, 'x-api-key': v.token }],
    ['sans session', v.url, {}],
    ['le port direct d\'une AUTRE appli (Chronos), avec sa session', `http://127.0.0.1:${portAutre}`, { cookie: v.session }],
    ['une demande venue d\'un autre site (avec sa session)', v.url, { cookie: v.session, origin: 'https://autre-site.example' }],
    ['une demande « cross-site » (avec sa session)', v.url, { cookie: v.session, 'sec-fetch-site': 'cross-site' }],
  ];
  for (const [qui, base, h] of autres) for (const ref of [seg, clip]) for (const range of ['', 'bytes=0-99']) {
    const avant = lus, r = await lire(base, ref, range ? { ...h, range } : h);
    assert.ok(r.status === 401 || r.status === 403, `${qui} : refusé (${r.status})`);
    assert.ok(!r.corps.includes(SEG.subarray(0, 16)) && !r.corps.includes(CLIP.subarray(0, 15)), `${qui} : rien de la vidéo`);
    assert.equal(lus, avant, `${qui} : rien lu`);
  }
});

test('une référence fausse, abîmée, ou signée par un autre démarrage d\'Odin : 404', async () => {
  const corps = Buffer.from(JSON.stringify({ k: 'seg', cam: SLUG, f: seg ? '1764590400000-60000.cys' : '', exp: Date.now() + 3600_000 })).toString('base64url');
  const autreDemarrage = `${corps}.${createHmac('sha256', randomBytes(32)).update(corps).digest('base64url')}`;
  for (const faux of ['abc', `${seg}x`, `x${clip}`, `${SLUG}/clip.mp4`, '../../cle-videos.odc', autreDemarrage]) {
    const r = await lire(v.url, faux, { cookie: v.session });
    assert.equal(r.status, 404, `référence fausse : ${faux.slice(0, 40)}`);
  }
});
