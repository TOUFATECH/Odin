// Méduse, relecture du lot du 01/12 : ce que l'auteur n'avait pas essayé ou qui ne tenait pas.
// - La VRAIE Ariane (paquets écrits à la main rangés dans son historique, règle d'Odin) répond à la console de Méduse :
//   alerte, paquet, enquête, historique d'une adresse ; un membre ne s'en sert pas comme d'un détour.
// - Un fichier de Méduse abîmé est dit en clair et n'est jamais écrasé (avant : une enquête neuve effaçait les autres).
// - Une enquête pleine refuse une alerte ou un commentaire de plus (avant : le plus ancien était effacé sans rien dire).
// - « Acquitter » tient tant que la même connexion continue (avant : elle revenait 45 secondes après).
// - Le bannissement des adresses des listes (lien d'avant le lot, gardé) ne coupe jamais une adresse qu'Odin ne doit pas
//   couper (adresse partagée de l'opérateur, réservée…), et le dit dans l'alerte.
// - « Analyser » un lien ne fait jamais lire à Odin une page de la maison ou de la machine (adresse écrite autrement,
//   « 0.0.0.0 », redirection vers la maison, nom qui mène à la machine).
// Rien ne sort sur Internet : le lanceur et la demande de pages d'Odin sont remplacés, aucun nom n'est demandé au DNS.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Valhalla } from '../src/valhalla/service.ts';
import { geri, nonPublique, regarderPage } from '../src/valhalla/modules/geri.ts';
import { garmr } from '../src/valhalla/modules/garmr.ts';
import { ran } from '../src/valhalla/modules/ran.ts';
import { save, setRules, shutdown } from '../src/valhalla/ran.ts';
import { REGLES_ODIN, lireRegles } from '../src/valhalla/ran-regles.ts';
import { decode } from '../src/valhalla/ran-dissect.ts';
import { auNomDe } from '../src/valhalla/sso/acces.ts';
import { MAX_DETECTIONS, lireDetections, noterDetection, ouvrirEnquete, changerEnquete, ajouterEvenement, commenter } from '../src/valhalla/geri/console.ts';

const B = (...a: number[]) => Buffer.from(a);
const u16 = (n: number) => B(n >> 8, n & 255);
const ip4 = (s: string) => B(...s.split('.').map(Number));
const eth = (body: Buffer) => Buffer.concat([B(0xaa, 0xbb, 0xcc, 0, 0, 1), B(0x02, 0, 0, 0, 0, 2), u16(0x0800), body]);
const ipv4 = (src: string, dst: string, body: Buffer) => Buffer.concat([B(0x45, 0), u16(20 + body.length), u16(0x1234), u16(0x4000), B(64, 6), u16(0), ip4(src), ip4(dst), body]);
const syn = (sp: number, dp: number) => Buffer.concat([u16(sp), u16(dp), B(0, 0, 0, 1), B(0, 0, 0, 0), B(0x50, 0x02), u16(64240), u16(0), u16(0)]);
const paquet = (src: string, dst: string, dport: number) => { const f = eth(ipv4(src, dst, syn(40000, dport))); return Object.assign(decode(new Uint8Array(f), 1, Date.now(), f.length), { origin: 'Odin' }); };

const SS = [
  'tcp   0 0 10.0.0.20:51000 203.0.113.70:4444 users:(("mineur",pid=4242,fd=3))',
  'tcp   0 0 10.0.0.20:51001 203.0.113.66:443 users:(("navigateur",pid=4243,fd=3))',
  'tcp   0 0 10.0.0.20:51002 100.64.0.5:443 users:(("tunnel",pid=4244,fd=3))',
  'tcp   0 0 10.0.0.20:51004 198.51.100.77:443 users:(("sync --token abcdef0123456789",pid=4246,fd=3))',
].join('\n');

function monde() {
  const home = mkdtempSync(join(tmpdir(), 'odin-geri-relecture-')), lance: string[] = [], sorties: string[] = [];
  const v = new Valhalla(home, [geri, garmr, ran], {
    run: async (cmd, args) => { lance.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: cmd === 'ss' ? SS : /command -v/.test(args.join(' ')) ? '/usr/bin/x' : '', err: '' }; },
    fetch: (async (u: string | URL) => { sorties.push(String(u)); throw new Error('réseau coupé par l\'essai'); }) as unknown as typeof fetch,
    notify: async () => {}, autonomy: () => 'equilibre',
  });
  const c = v.ctx('geri');
  // Les listes : une adresse d'Internet, et le réseau partagé des opérateurs (les listes publiques en contiennent).
  writeFileSync(join(c.dir, 'listes.txt'), '203.0.113.66\n100.64.0.0/10\n'); c.saveSettings({ listsAt: new Date().toISOString() });
  return { v, home, c, lance, sorties, fin: () => { v.stop(); shutdown(); setRules([]); rmSync(home, { recursive: true, force: true }); } };
}

test('Méduse et la VRAIE Ariane : son alerte (paquet rangé dans son historique) arrive dans la console, son paquet s\'ouvre, l\'enquête et l\'historique la relient ; un membre n\'y passe pas', async () => {
  const w = monde();
  try {
    setRules(lireRegles(REGLES_ODIN.join('\n')).regles);
    save(w.home, [paquet('198.51.100.23', '10.0.0.20', 3389)]);
    const r = await w.v.act('geri', 'alertes', {});
    assert.equal(r.ok, true, r.text);
    const d = r.data as { lignes: Array<{ ref: string; source: string; titre: string; paquet?: number; src: string; bannir: string | null }>; ariane: string };
    assert.equal(d.ariane, '', 'Ariane a répondu');
    const a = d.lignes.find((x) => x.source === 'Ariane' && x.ref.startsWith('a:'));
    assert.ok(a, JSON.stringify(d.lignes).slice(0, 300));
    assert.match(a.titre, /service sensible/); assert.equal(a.src, '198.51.100.23'); assert.equal(a.bannir, '198.51.100.23');
    assert.ok(a.paquet && a.paquet > 0, 'le numéro du paquet est celui d\'Ariane');
    // « Voir le paquet » : l'action d'Ariane elle-même, avec ce numéro.
    const p = await w.v.act('ran', 'paquet', { id: a.paquet });
    assert.equal(p.ok, true, p.text); assert.match(p.text, /198\.51\.100\.23/);
    // Joindre l'alerte d'Ariane à une enquête : relue chez Ariane d'après sa référence.
    const o = await w.v.act('geri', 'enquete_ouvrir', { titre: 'Bureau à distance depuis Internet', alerte: a.ref });
    assert.equal(o.ok, true, o.text);
    const e = ((await w.v.act('geri', 'enquetes', { id: (o.data as { id: number }).id })).data as { enquete: { evenements: Array<{ ref: string; paquet?: number }>; observables: string[] } }).enquete;
    assert.deepEqual(e.evenements.map((x) => [x.ref, x.paquet]), [[a.ref, a.paquet]]);
    assert.deepEqual(e.observables, ['198.51.100.23', '10.0.0.20']);
    // L'historique de l'adresse : l'alerte d'Ariane et l'enquête.
    const h = (await w.v.act('geri', 'pivot', { ip: '198.51.100.23' })).data as { historique: { ariane: Array<{ ref: string }>; enquetes: unknown[] } };
    assert.deepEqual(h.historique.ariane.map((x) => x.ref), [a.ref]); assert.equal(h.historique.enquetes.length, 1);
    // Un membre de la famille (connecté) ne lit pas Ariane par Méduse.
    for (const [act, input] of [['alertes', {}], ['pivot', { ip: '198.51.100.23' }], ['enquetes', {}], ['enquete_ouvrir', { titre: 'x', alerte: a.ref }]] as const) {
      const m = await auNomDe({ login: 'nour', name: 'Nour', groups: ['famille'] }, () => w.v.act('geri', act, input));
      assert.equal(m.ok, false, act); assert.equal(m.data, undefined, act); assert.doesNotMatch(m.text, /service sensible|198\.51\.100\.23/, act);
    }
    assert.deepEqual(w.sorties, []);
  } finally { w.fin(); }
});

test('Méduse : un fichier abîmé est dit en clair et n\'est jamais écrasé (détections et enquêtes)', async () => {
  const w = monde();
  try {
    const fd = join(w.c.dir, 'detections.json'), fe = join(w.c.dir, 'enquetes.json');
    writeFileSync(fd, '{"prochain": 3, "lignes": [ { abîmé'); writeFileSync(fe, '{"prochain":2,"liste":[{"id":1,"titre":"vieille enquête"');
    await geri.watch!.run(w.c);
    assert.equal(readFileSync(fd, 'utf8'), '{"prochain": 3, "lignes": [ { abîmé', 'la veille n\'a pas réécrit les détections');
    assert.ok(w.v.alerts({ module: 'geri' }).some((x) => /port 4444/.test(x.title)), 'l\'alerte part quand même');
    const a = await w.v.act('geri', 'alertes', {});
    assert.match(a.text, /abîmé/); assert.match(String((a.data as { abime: string }).abime), /detections\.json.*abîmé/);
    const o = await w.v.act('geri', 'enquete_ouvrir', { titre: 'neuve' });
    assert.equal(o.ok, false); assert.match(o.text, /enquetes\.json.*abîmé/);
    assert.equal(readFileSync(fe, 'utf8'), '{"prochain":2,"liste":[{"id":1,"titre":"vieille enquête"', 'les enquêtes ne sont pas écrasées');
    assert.match((await w.v.act('geri', 'enquetes', {})).text, /abîmé/);
    // Une ligne de forme inattendue dans un fichier lisible : abîmé aussi (elle aurait été perdue à la prochaine écriture).
    writeFileSync(fe, JSON.stringify({ prochain: 3, liste: [{ id: 1, titre: 'gardée', observables: [], evenements: [], commentaires: [], historique: [] }, { id: 2 }] }));
    assert.equal((await w.v.act('geri', 'enquete_ouvrir', { titre: 'neuve' })).ok, false);
    assert.equal(JSON.parse(readFileSync(fe, 'utf8')).liste.length, 2);
  } finally { w.fin(); }
});

test('Méduse : une enquête pleine refuse plutôt que d\'effacer une alerte jointe ou un commentaire', () => {
  const dir = mkdtempSync(join(tmpdir(), 'odin-geri-plein-'));
  try {
    const e = ouvrirEnquete(dir, { titre: 'pleine' }, 1);
    for (let i = 0; i < 100; i++) changerEnquete(dir, e.id, 2, (x) => ajouterEvenement(x, { ref: `m:${i + 1}`, source: 'Méduse', titre: `alerte ${i + 1}`, at: 1, src: '', dst: '203.0.113.1' }));
    assert.throws(() => changerEnquete(dir, e.id, 3, (x) => ajouterEvenement(x, { ref: 'm:999', source: 'Méduse', titre: 'de trop', at: 1, src: '', dst: '203.0.113.2' })), /déjà 100 alertes/);
    for (let i = 0; i < 200; i++) changerEnquete(dir, e.id, 4, (x) => commenter(x, `note ${i + 1}`, 4));
    assert.throws(() => changerEnquete(dir, e.id, 5, (x) => commenter(x, 'de trop', 5)), /déjà 200 commentaires/);
    const f = JSON.parse(readFileSync(join(dir, 'enquetes.json'), 'utf8')).liste[0];
    assert.equal(f.evenements[0].ref, 'm:1', 'la première alerte jointe est toujours là'); assert.equal(f.evenements.length, 100);
    assert.equal(f.commentaires[0].texte, 'note 1'); assert.equal(f.commentaires.length, 200);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Méduse : « Acquitter » tient tant que la même connexion continue ; revue plus tard, c\'est une alerte neuve ; rien n\'est effacé', async () => {
  const w = monde();
  try {
    const t0 = Date.now(), x = { sorte: 'port' as const, niveau: 'haute' as const, prog: 'mineur', ip: '203.0.113.70', port: 4444, detail: 'x' };
    const d = noterDetection(w.c.dir, x, t0);
    assert.equal((await w.v.act('geri', 'acquitter', { detection: d.id })).ok, true);
    noterDetection(w.c.dir, x, t0 + 45_000); noterDetection(w.c.dir, x, t0 + 90_000);
    let l = lireDetections(w.c.dir).lignes;
    assert.equal(l.length, 1, 'la connexion qui continue reste dans la ligne acquittée'); assert.equal(l[0].vu, true); assert.equal(l[0].n, 3);
    assert.ok(!((await w.v.act('geri', 'alertes', {})).data as { lignes: Array<{ ref: string }> }).lignes.some((y) => y.ref === `m:${d.id}`));
    noterDetection(w.c.dir, x, t0 + 90_000 + 11 * 60_000);
    l = lireDetections(w.c.dir).lignes; assert.equal(l.length, 2); assert.equal(l[1].vu, undefined, 'revue 11 minutes après : alerte neuve');
    // Une heure qui recule : une ligne de plus au pire, rien d'effacé.
    noterDetection(w.c.dir, x, t0 - 86_400_000);
    assert.ok(lireDetections(w.c.dir).lignes.length >= 2 && lireDetections(w.c.dir).lignes.length <= MAX_DETECTIONS);
  } finally { w.fin(); }
});

test('Méduse : le bannissement des adresses des listes (lien d\'avant, gardé) ne coupe pas une adresse spéciale, et le dit', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    const nft = w.lance.filter((c) => c.startsWith('nft add element'));
    assert.ok(nft.some((c) => /\{ 203\.0\.113\.66 timeout 86400s \}/.test(c)), 'l\'adresse d\'Internet des listes est bannie 24 h, comme avant');
    assert.ok(!nft.some((c) => /100\.64\.0\.5/.test(c)), 'l\'adresse partagée de l\'opérateur n\'est pas bannie');
    const al = w.v.alerts({ module: 'geri' }).find((x) => x.title === 'tunnel parle à une adresse malveillante');
    assert.ok(al, 'l\'alerte part quand même'); assert.match(String(al.detail), /Pas bannie : adresse partagée de l'opérateur/);
    const det = lireDetections(w.c.dir).lignes.find((x) => x.ip === '100.64.0.5');
    assert.equal(det?.banni, undefined, 'pas notée « bannie »');
    // Le port de pirate : seulement proposé, comme le dit l'auteur (aucune commande pour 203.0.113.70).
    assert.ok(!w.lance.some((c) => /203\.0\.113\.70/.test(c)));
    assert.deepEqual(w.sorties, []);
  } finally { w.fin(); }
});

test('Méduse : le nom d\'un programme (écrit par d\'autres) est masqué dans la vue (lue sans session), « Connexions » et « Journal »', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    const vue = JSON.stringify(await geri.view(w.c, new URLSearchParams()));
    assert.match(vue, /sync --token/); assert.doesNotMatch(vue, /abcdef0123456789/);
    for (const a of ['connexions', 'journal']) { const r = await w.v.act('geri', a, {}); assert.equal(r.ok, true, a); assert.doesNotMatch(JSON.stringify(r), /abcdef0123456789/, a); }
  } finally { w.fin(); }
});

test('Méduse : « Analyser » ne fait jamais lire une page de la maison ou de la machine', async () => {
  // Pur : les adresses qui ne sont pas d'Internet.
  for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::ffff:7f00:1', '0.0.0.0', '10.0.0.1', '100.64.0.1', '169.254.169.254', '::1', '[::1]', 'fd00::1', '198.18.0.1', '64:ff9b::a00:1', '224.0.0.1']) assert.ok(nonPublique(ip), ip);
  for (const ip of ['203.0.113.9', '198.51.100.255', '2001:db8::1']) assert.equal(nonPublique(ip), undefined, ip);
  // La demande de page : un lien de départ, une redirection vers la maison, un nom qui mène à la machine.
  const vus: string[] = [];
  const f = (async (u: string | URL, o?: RequestInit) => {
    vus.push(String(u)); assert.equal(o?.redirect, 'manual');
    const s = String(u);
    if (s.startsWith('http://203.0.113.5/')) return new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/admin?x=1' } });
    if (s.startsWith('http://203.0.113.6/')) return new Response(null, { status: 301, headers: { location: 'http://piege.exemple/a?b=c' } });
    if (s.startsWith('http://203.0.113.7/')) return new Response(null, { status: 302, headers: { location: 'https://203.0.113.8/fin?jeton=abc' } });
    return new Response('<title>Fin</title>', { status: 200, headers: { 'content-type': 'text/html' } });
  }) as unknown as typeof fetch;
  const noms: Record<string, string[]> = { 'piege.exemple': ['203.0.113.9', '::1'] }, resoudre = async (h: string) => noms[h] ?? [];
  let r = await regarderPage(new URL('http://203.0.113.5/'), f, resoudre);
  assert.match(String(r.refus), /10\.0\.0\.1/); assert.deepEqual(vus, ['http://203.0.113.5/'], 'la page de la maison n\'est pas demandée');
  vus.length = 0; r = await regarderPage(new URL('http://203.0.113.6/'), f, resoudre);
  assert.match(String(r.refus), /piege\.exemple mène à ::1/); assert.deepEqual(vus, ['http://203.0.113.6/']);
  for (const u of ['http://[::ffff:7f00:1]:8080/', 'http://0.0.0.0:8080/', 'ftp://203.0.113.9/']) {
    vus.length = 0; r = await regarderPage(new URL(u), f, resoudre); assert.ok(r.refus, u); assert.deepEqual(vus, [], u);
  }
  vus.length = 0; r = await regarderPage(new URL('http://203.0.113.7/'), f, resoudre);
  assert.equal(r.refus, undefined); assert.equal(r.r?.status, 200); assert.equal(r.url.href, 'https://203.0.113.8/fin');
  assert.deepEqual(vus, ['http://203.0.113.7/', 'https://203.0.113.8/fin'], 'redirection d\'Internet suivie, sans ses paramètres');
  // Par l'action elle-même : un lien vers la machine écrit autrement, ou vers « 0.0.0.0 » : rien n'est demandé.
  const w = monde();
  try {
    for (const cible of ['http://[::ffff:7f00:1]:8080/', 'http://0.0.0.0:8080/', 'http://[::ffff:6440:1]/admin']) {
      const a = await w.v.act('geri', 'analyser', { cible });
      assert.equal(a.ok, true, a.text); assert.doesNotMatch(a.text, /adresse d'Internet \(publique\)/, cible);
    }
    assert.deepEqual(w.sorties, [], 'aucune page demandée');
  } finally { w.fin(); }
});
