// Ariane, l'analyse : filtre d'affichage, empreinte JA3, règles de détection, suivre une conversation, statistiques,
// journaux par protocole, anomalies, fichier de capture (enregistrer, ouvrir), ménage protégé d'une horloge fausse,
// masque des secrets, droits (propriétaire seul) et paquets piégés. Tout sur des octets écrits à la main : rien n'écoute
// ni n'émet sur un vrai réseau.
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PcapReader, decode } from '../src/valhalla/ran-dissect.ts';
import { anomalies, exportPcap, history, journal, prune, save, setRules, shutdown, stats, stream, flows } from '../src/valhalla/ran.ts';
import { filtre, lire } from '../src/valhalla/ran-filtre.ts';
import { REGLES_ODIN, correspond, lireRegle, lireRegles } from '../src/valhalla/ran-regles.ts';
import { masquer } from '../src/valhalla/ran-masque.ts';
import { ran, chargerRegles, ouvrirCapture, fermerCapture } from '../src/valhalla/modules/ran.ts';
import { SIMILAIRES } from '../src/valhalla/names.ts';

// ---------- fabrique de paquets (adresses de documentation seulement) ----------
const B = (...a: number[]) => Buffer.from(a);
const u16 = (n: number) => B(n >> 8, n & 255);
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const ip = (s: string) => B(...s.split('.').map(Number));
const eth = (type: number, body: Buffer) => Buffer.concat([B(0xaa, 0xbb, 0xcc, 0, 0, 1), B(0x02, 0, 0, 0, 0, 2), u16(type), body]);
const ipv4 = (src: string, dst: string, proto: number, body: Buffer) => Buffer.concat([B(0x45, 0), u16(20 + body.length), u16(0x1234), u16(0x4000), B(64, proto), u16(0), ip(src), ip(dst), body]);
const udp = (sp: number, dp: number, pl: Buffer) => Buffer.concat([u16(sp), u16(dp), u16(8 + pl.length), u16(0), pl]);
const tcp = (sp: number, dp: number, flags: number, pl: Buffer, seq = 1) => Buffer.concat([u16(sp), u16(dp), u32(seq), B(0, 0, 0, 0), B(0x50, flags), u16(64240), u16(0), u16(0), pl]);
const pcap = (frames: Buffer[], link = 1, t0 = 1794437548) => Buffer.concat([Buffer.from('d4c3b2a1020004000000000000000000ffff0000', 'hex'), (() => { const b = Buffer.alloc(4); b.writeUInt32LE(link); return b; })(),
  ...frames.flatMap((f, i) => { const h = Buffer.alloc(16); h.writeUInt32LE(t0 + i, 0); h.writeUInt32LE(5000, 4); h.writeUInt32LE(f.length, 8); h.writeUInt32LE(f.length, 12); return [h, f]; })]);
const PC = '10.0.0.20', NAS = '10.0.0.50', WEB = '203.0.113.10', LOIN = '198.51.100.7';
const dec = (f: Buffer, at = Date.now()) => Object.assign(decode(new Uint8Array(f), 1, at, f.length), { origin: 'Odin' });
const home = () => mkdtempSync(join(tmpdir(), 'odin-ran-an-'));

test('filtre d\'affichage : champs, opérateurs, parenthèses, mot seul, erreurs dites en clair, bornes', () => {
  const r = { id: 7, at: 1, src: PC, dst: WEB, sport: 51000, dport: 443, proto: 'TLS', app: 'HTTPS', site: 'exemple.test', len: 1200, info: 'Début', l4: 'TCP' };
  const ok = (q: string) => { const f = filtre(q); assert.equal(f.erreur, undefined, q); return f.test(r); };
  assert.equal(ok('tls'), true); assert.equal(ok('tcp'), true); assert.equal(ok('udp'), false); assert.equal(ok('not arp'), true);
  assert.equal(ok(`ip.addr == ${WEB}`), true); assert.equal(ok(`ip.src == ${WEB}`), false);
  assert.equal(ok('tcp.port == 443 && frame.len > 1000'), true); assert.equal(ok('frame.len <= 100'), false);
  assert.equal(ok('port in {80 443 8080}'), true); assert.equal(ok('site contains "EXEMPLE"'), true);
  assert.equal(ok(`(ip.src == ${NAS} or ip.dst == ${WEB}) and !udp`), true);
  assert.equal(ok('udp.port == 443'), false, 'un port UDP ne répond pas pour un paquet TCP');
  assert.equal(ok('exemple'), true, 'un mot seul : la recherche simple d\'avant');
  assert.equal(ok('exemple.test'), true, 'un nom de site n\'est pas pris pour un champ');
  assert.match(filtre('ip.addr ==').erreur!, /valeur manquante/);
  assert.match(filtre('tcp.port > abc').erreur!, /compare des nombres/);
  assert.match(filtre('(tcp').erreur!, /parenthèse/);
  assert.match(filtre('ip.adr == 1').erreur!, /ni un protocole ni un champ/);
  assert.equal(filtre('ip.addr ==').test(r), false, 'un filtre faux ne laisse rien passer');
  assert.throws(() => lire('x'.repeat(401)), /trop long/);
  assert.throws(() => lire('('.repeat(60) + 'tcp' + ')'.repeat(60)), /trop/);
  assert.throws(() => lire(Array(200).fill('tcp').join(' or ')), /trop long/);
});

test('empreinte JA3 d\'un début de connexion chiffrée, valeurs GREASE écartées', () => {
  const host = Buffer.from('exemple.test');
  const ext = Buffer.concat([u16(0x0a0a), u16(0), u16(0), u16(host.length + 5), u16(host.length + 3), B(0), u16(host.length), host, u16(10), u16(6), u16(4), u16(0x1a1a), u16(29), u16(11), u16(2), B(1, 0)]);
  const body = Buffer.concat([u16(0x0303), Buffer.alloc(32), B(0), u16(6), u16(0x2a2a), u16(0x1301), u16(0xc02f), B(1, 0), u16(ext.length), ext]);
  const hs = Buffer.concat([B(1), B(0, body.length >> 8, body.length & 255), body]);
  const hello = Buffer.concat([B(22), u16(0x0301), u16(hs.length), hs]);
  const d = dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(51000, 443, 0x18, hello))));
  // 771,4865-49199,0-10-11,29,0 : GREASE retiré des suites, des extensions et des groupes
  assert.equal(d.ja3, createHash('md5').update('771,4865-49199,0-10-11,29,0').digest('hex'));
  assert.ok(d.layers.some((l) => l.fields.some((f) => /JA3/.test(f.k) && f.v === d.ja3)));
  assert.equal(d.site, 'exemple.test');
});

test('paquets piégés : longueurs fausses, tailles énormes, boucle de pointeurs DNS, octets au hasard — rien ne plante ni ne s\'emballe', () => {
  // DNS dont le nom pointe sur lui-même
  const boucle = Buffer.concat([u16(1), u16(0x0100), u16(1), u16(0), u16(0), u16(0), B(0xc0, 12), u16(1), u16(1)]);
  const t0 = Date.now();
  const d = dec(eth(0x0800, ipv4(PC, WEB, 17, udp(40000, 53, boucle))));
  assert.equal(d.proto, 'DNS');
  // TLS qui annonce des longueurs bien plus grandes que la trame
  const faux = Buffer.concat([B(22, 3, 1), u16(0xffff), B(1, 0xff, 0xff, 0xff), u16(0x0303), Buffer.alloc(32), B(0xff), u16(0xfffe)]);
  dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(51000, 443, 0x18, faux))));
  // IPv4 dont la longueur totale ment, en-tête TCP dont la taille dépasse la trame
  dec(eth(0x0800, Buffer.concat([B(0x4f, 0), u16(65535), Buffer.alloc(16)])));
  dec(eth(0x0800, ipv4(PC, WEB, 6, Buffer.concat([u16(1), u16(2), Buffer.alloc(8), B(0xf0, 2), Buffer.alloc(6)]))));
  // Octets au hasard, en nombre (le décodeur ne lève jamais ; au pire « ? »)
  let graine = 7; const hasard = () => (graine = (graine * 1103515245 + 12345) & 0x7fffffff) & 255;
  for (let i = 0; i < 2000; i++) { const f = Buffer.from(Array.from({ length: 14 + (hasard() % 120) }, hasard)); f.writeUInt16BE(i % 2 ? 0x0800 : 0x86dd, 12); decode(new Uint8Array(f), 1, 1, f.length); }
  assert.ok(Date.now() - t0 < 5000, 'rapide');
  // Un flux de capture qui annonce un paquet énorme : refusé, sans attendre 4 Go
  const g = pcap([]); const h = Buffer.alloc(16); h.writeUInt32LE(0xffffffff, 8);
  assert.throws(() => new PcapReader().push(Buffer.concat([g, h])), /désaligné/);
  // Une règle n'est pas un programme : pcre est écartée, une liste d'adresses trop imbriquée aussi
  assert.throws(() => lireRegle('alert tcp any any -> any any (msg:"x"; pcre:"/(a+)+$/"; sid:1;)'), /pcre/);
  assert.throws(() => lireRegle(`alert tcp [${Array(70).fill('192.0.2.1').join(',')}] any -> any any (msg:"x"; sid:1;)`), /trop longue/);
});

test('règles de détection : lecture, écartées avec leur raison, correspondance (contenu, nocase, octets hex, ports, $HOME_NET), règles d\'Odin', () => {
  const r = lireRegles([
    '# commentaire',
    'alert http $HOME_NET any -> $EXTERNAL_NET any (msg:"Requête suspecte"; flow:established,to_server; content:"GET"; depth:3; content:"/admin"; nocase; classtype:bad-unknown; sid:1000001; rev:2;)',
    'alert tcp any any -> any [8000:9000,!8080] (msg:"liste"; sid:2;)',
    'alert udp any any -> any 53 (msg:"hex"; content:"|07|exemple|04|test"; sid:3;)',
    'alert tcp any any -> any any (msg:"relatif"; content:"a"; within:4; sid:4;)',
    'drop tcp any any -> any 23 (msg:"telnet"; dsize:>0; sid:5;)',
    'alert tcp any any -> any any (msg:"sans numéro";)',
  ].join('\n'));
  assert.equal(r.regles.length, 3); assert.equal(r.ecartees, 3);
  assert.ok(r.raisons.some((x) => /within/.test(x.raison)) && r.raisons.some((x) => /sid/.test(x.raison)) && r.raisons.some((x) => /port nié/.test(x.raison)));
  const web = dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(52000, 80, 0x18, Buffer.from('GET /ADMIN/x HTTP/1.1\r\nHost: exemple.test\r\n\r\n')))));
  assert.deepEqual(correspond(web, r.regles).map((x) => x.sid), [1000001]);
  const local = dec(eth(0x0800, ipv4(PC, NAS, 6, tcp(52000, 80, 0x18, Buffer.from('GET /admin HTTP/1.1\r\n\r\n')))));
  assert.deepEqual(correspond(local, r.regles).map((x) => x.sid), [], '$EXTERNAL_NET : pas une machine de la maison');
  const q = Buffer.concat([u16(1), u16(0x0100), u16(1), u16(0), u16(0), u16(0), B(7), Buffer.from('exemple'), B(4), Buffer.from('test'), B(0), u16(1), u16(1)]);
  assert.deepEqual(correspond(dec(eth(0x0800, ipv4(PC, WEB, 17, udp(40000, 53, q)))), r.regles).map((x) => x.sid), [3]);
  const telnet = dec(eth(0x0800, ipv4(PC, NAS, 6, tcp(52000, 23, 0x18, Buffer.from('login\r\n')))));
  assert.deepEqual(correspond(telnet, r.regles).map((x) => x.sid), [5], '« drop » est lu comme une alerte');
  // Les règles d'Odin se lisent toutes
  const o = lireRegles(REGLES_ODIN.join('\n')); assert.equal(o.ecartees, 0); assert.equal(o.regles.length, REGLES_ODIN.length);
  const basic = dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(52000, 80, 0x18, Buffer.from('GET / HTTP/1.1\r\nAuthorization: Basic YWRtaW46c2VjcmV0\r\n\r\n')))));
  assert.ok(correspond(basic, o.regles).some((x) => x.sid === 9100001));
  assert.ok(correspond(dec(eth(0x0800, ipv4(LOIN, PC, 6, tcp(40000, 3389, 0x02, Buffer.alloc(0))))), o.regles).some((x) => x.sid === 9100006));
});

test('historique : règles levées au moment de garder, suivre la conversation (renvoi gardé une fois), statistiques, journaux', () => {
  shutdown(); const h = home(), now = Date.now();
  setRules(lireRegles(REGLES_ODIN.join('\n')).regles);
  const list = [
    dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(51000, 80, 0x02, Buffer.alloc(0), 100))), now - 5000),
    dec(eth(0x0800, ipv4(WEB, PC, 6, tcp(80, 51000, 0x12, Buffer.alloc(0), 900))), now - 4900),
    dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(51000, 80, 0x18, Buffer.from('GET /a HTTP/1.1\r\nHost: exemple.test\r\nAuthorization: Basic YWRtaW46c2VjcmV0\r\n\r\n'), 101))), now - 4800),
    dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(51000, 80, 0x18, Buffer.from('GET /a HTTP/1.1\r\nHost: exemple.test\r\nAuthorization: Basic YWRtaW46c2VjcmV0\r\n\r\n'), 101))), now - 4700), // renvoi
    dec(eth(0x0800, ipv4(WEB, PC, 6, tcp(80, 51000, 0x18, Buffer.from('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\nbonjour'), 901))), now - 4600),
    dec(eth(0x0800, ipv4(PC, '10.0.0.1', 17, udp(40000, 53, Buffer.concat([u16(1), u16(0x0100), u16(1), u16(0), u16(0), u16(0), B(7), Buffer.from('exemple'), B(4), Buffer.from('test'), B(0), u16(1), u16(1)])))), now - 4500),
    dec(eth(0x0800, ipv4(PC, NAS, 6, tcp(52000, 22, 0x18, Buffer.from('SSH-2.0-Client_1.0\r\n')))), now - 4400),
  ];
  const saved = save(h, list);
  const al = journal(h, 'alertes', {}) as Array<{ sid: number; paquet: number }>;
  assert.equal(al.filter((x) => x.sid === 9100001).length, 2, 'le mot de passe en clair, levé deux fois (envoi et renvoi)');
  const s = stream(h, saved[0].id);
  assert.ok(!('error' in s));
  if (!('error' in s)) {
    assert.deepEqual([s.client.ip, s.client.port, s.serveur.ip, s.serveur.port], [PC, 51000, WEB, 80]);
    assert.equal(s.paquets, 5); assert.deepEqual(s.segments.map((x) => x.cote), ['client', 'serveur'], 'le renvoi n\'est gardé qu\'une fois');
    assert.match(Buffer.from(s.segments[1].b64, 'base64').toString(), /bonjour/);
  }
  assert.match(String((stream(h, saved[5].id) as { transport?: string }).transport), /UDP/);
  assert.match(String((stream(h, 999999) as { error?: string }).error), /introuvable/);
  const st = stats(h, undefined, {});
  assert.equal(st.total.n, 7);
  assert.ok(st.hierarchie.some((x) => x.nom === 'HTTP' && x.niveau === 2 && x.paquets === 3));
  const c = st.conversations.find((x) => x.transport === 'TCP' && x.portB === 80 || x.portA === 80)!;
  assert.equal(c.paquets, 5); assert.equal(c.aVersB + c.bVersA, 5);
  assert.ok(st.extremites.some((x) => x.ip === PC && x.emis > 0 && x.recus > 0));
  assert.match(String(stats(h, undefined, { q: 'ip.src ==' }).filterError), /valeur/);
  assert.equal(history(h, undefined, { q: 'http && ip.dst == 203.0.113.10' }).total, 2);
  assert.match(String(history(h, undefined, { q: 'tcp.port >' }).filterError), /valeur/);
  assert.match(String(flows(h, undefined, { q: '((' }).filterError), /incomplet|parenthèse/);
  assert.equal((journal(h, 'dns', {}) as Array<{ nom: string }>)[0].nom, 'exemple.test');
  assert.ok((journal(h, 'http', {}) as Array<{ hote: string }>).some((x) => x.hote === 'exemple.test'));
  assert.match((journal(h, 'ssh', {}) as Array<{ logiciel: string }>)[0].logiciel, /SSH-2\.0-Client/);
  setRules([]); shutdown();
});

test('anomalies : balayage de ports, balayage du réseau, balise régulière ; rien sur un trafic ordinaire', () => {
  shutdown(); const h = home(), now = Date.now();
  const scan = Array.from({ length: 30 }, (_, i) => dec(eth(0x0800, ipv4(LOIN, PC, 6, tcp(40000, 1000 + i, 0x02, Buffer.alloc(0)))), now - 60e3 + i));
  const net = Array.from({ length: 30 }, (_, i) => dec(eth(0x0800, ipv4(NAS, `10.0.0.${100 + i}`, 6, tcp(40000, 22, 0x02, Buffer.alloc(0)))), now - 60e3 + i));
  const balise = Array.from({ length: 12 }, (_, i) => dec(eth(0x0800, ipv4(PC, LOIN, 6, tcp(41000 + i, 443, 0x02, Buffer.alloc(0)))), now - 5 * 3600e3 + i * 300e3 + (i % 2 ? 2000 : -2000)));
  const ordinaire = Array.from({ length: 12 }, (_, i) => dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(42000 + i, 443, 0x02, Buffer.alloc(0)))), now - 5 * 3600e3 + [0, 5, 7, 60, 61, 400, 900, 950, 3000, 3100, 9000, 15000][i] * 1000));
  save(h, [...scan, ...net, ...balise, ...ordinaire]);
  const a = anomalies(h, now);
  assert.ok(a.some((x) => x.sorte === 'balayage de ports' && x.src === LOIN && x.dst === PC && x.n === 30));
  assert.ok(a.some((x) => x.sorte === 'balayage du réseau' && x.src === NAS && x.dst === 'port 22'));
  assert.ok(a.some((x) => x.sorte === 'balise' && x.src === PC && x.dst === LOIN && /300 s/.test(x.detail)));
  assert.ok(!a.some((x) => x.dst === WEB), 'des connexions irrégulières ne sont pas une balise');
  shutdown();
});

test('fichier de capture : enregistrer (.pcap relu à l\'identique), ouvrir un fichier fabriqué, pcapng refusé, filtre faux refusé', () => {
  shutdown(); const h = home(), now = Date.now();
  const frames = [eth(0x0800, ipv4(PC, WEB, 6, tcp(51000, 80, 0x18, Buffer.from('GET / HTTP/1.1\r\nHost: exemple.test\r\n\r\n')))), eth(0x0800, ipv4(PC, '10.0.0.1', 17, udp(40000, 123, Buffer.alloc(48, 0x23))))];
  save(h, frames.map((f, i) => dec(f, now - 1000 + i)));
  const x = exportPcap(h, undefined, {}); assert.ok(!('error' in x));
  if (!('error' in x)) {
    assert.equal(x.n, 2); assert.equal(x.link, 1);
    const back = new PcapReader().push(x.buf);
    assert.deepEqual(back.map((d) => Buffer.from(d.raw).toString('hex')), frames.map((f) => f.toString('hex')), 'les octets ressortent tels quels');
    assert.equal(back[0].at, now - 1000);
  }
  const seul = exportPcap(h, undefined, { q: 'udp' }); assert.equal(('n' in seul) && seul.n, 1);
  assert.match(String((exportPcap(h, undefined, { q: 'port ==' }) as { error?: string }).error), /Filtre/);
  // Ouvrir un fichier (lien « capture Linux » 276), sans rien mêler à l'historique
  const sll2 = (body: Buffer) => Buffer.concat([u16(0x0800), u16(0), B(0, 0, 0, 2), u16(1), B(4, 6), B(2, 0, 0, 0, 0, 2, 0, 0), body]);
  const o = ouvrirCapture(pcap([sll2(ipv4(PC, WEB, 6, tcp(51000, 80, 0x18, Buffer.from('GET /../etc HTTP/1.1\r\n\r\n'))))], 276), '../../etc/capture.pcap', lireRegles(REGLES_ODIN.join('\n')).regles);
  assert.equal(o.nom, 'capture.pcap', 'le nom seul, jamais un chemin'); assert.equal(o.total, 1); assert.equal(o.alertes, 1);
  assert.equal(history(h, undefined, {}).total, 2, 'l\'historique ne change pas');
  assert.throws(() => ouvrirCapture(Buffer.from('0a0d0d0a00000000', 'hex'), 'x.pcapng'), /pcapng/);
  assert.throws(() => ouvrirCapture(Buffer.alloc(40, 9), 'x.pcap'), /illisible/);
  fermerCapture(); shutdown();
});

test('ménage : une horloge qui saute en avant n\'efface rien ; en marche normale les vieux paquets partent', () => {
  shutdown(); const h = home(), now = Date.now();
  save(h, [dec(eth(0x0800, ipv4(PC, WEB, 17, udp(1, 2, Buffer.from('a')))), now - 2 * 864e5), dec(eth(0x0800, ipv4(PC, WEB, 17, udp(1, 2, Buffer.from('b')))), now - 1000)]);
  assert.equal(prune(h, now), 0);
  assert.equal(prune(h, now + 365 * 864e5), 0, 'un an d\'un coup : rien d\'effacé');
  assert.equal(prune(h, now - 30 * 864e5), 0, 'une heure qui recule : rien d\'effacé');
  // Marche normale (un ménage par jour, sans nouveau paquet) : les deux paquets finissent par partir.
  let parti = 0; for (let j = 1; j <= 8; j++) parti += prune(h, now - 30 * 864e5 + j * 864e5);
  assert.equal(parti, 2, 'l\'heure de confiance avance pas à pas : les vieux paquets partent');
  shutdown();
});

test('masque : mots de passe, témoins et jetons d\'un paquet ne partent jamais vers Odin, le journal ou une alerte', () => {
  const t = masquer('GET /login?password=Sup3rS3cret HTTP/1.1\nAuthorization: Basic YWRtaW46c2VjcmV0\nCookie: session=abcdef0123456789\nPASS hunter2\ntoken abc123def\nHost: exemple.test');
  for (const s of ['Sup3rS3cret', 'YWRtaW46c2VjcmV0', 'abcdef0123456789', 'hunter2', 'abc123def']) assert.ok(!t.includes(s), s);
  assert.match(t, /Host: exemple\.test/);
});

test('appli : analyse et capture au propriétaire seul, réponses marquées « écrites par d\'autres », la vue ne reçoit rien de plus', async () => {
  const seul = ['lire', 'reprendre', 'paquet', 'suivre', 'statistiques', 'journal', 'anomalies', 'exporter', 'ouvrir', 'fermer', 'fichier_brut', 'regles', 'importer_regles', 'nouveautes'];
  for (const id of seul) assert.equal(ran.actions.find((a) => a.id === id)?.proprietaireSeul, true, id);
  for (const id of ['paquet', 'suivre', 'statistiques', 'journal', 'anomalies', 'ouvrir', 'fichier_brut', 'expliquer', 'trafic']) assert.equal(ran.actions.find((a) => a.id === id)?.external, true, id);
  assert.ok(ran.actions.find((a) => a.id === 'effacer')!.grave!({ ip: '' }), 'effacer demande toujours l\'accord');
  // Le détail d'un paquet, tel qu'Odin le reçoit : les secrets masqués
  shutdown(); const h = home(), dir = mkdtempSync(join(tmpdir(), 'odin-ran-dir-'));
  const saved = save(h, [dec(eth(0x0800, ipv4(PC, WEB, 6, tcp(51000, 80, 0x18, Buffer.from('GET / HTTP/1.1\r\nHost: exemple.test\r\nAuthorization: Basic YWRtaW46c2VjcmV0\r\nCookie: s=0123456789abcdef\r\n\r\n')))))]);
  const set: Record<string, unknown> = {};
  const ctx = { home: h, dir, settings: set, saveSettings(x: Record<string, unknown>) { Object.assign(set, x); }, alert() {}, now: () => new Date() } as never;
  const p = await ran.actions.find((a) => a.id === 'paquet')!.run(ctx, { id: saved[0].id });
  assert.ok(!p.text.includes('YWRtaW46c2VjcmV0') && !p.text.includes('0123456789abcdef'), p.text);
  // Enregistrer : le fichier part dans la réponse de l'action (propriétaire seul), jamais sur le disque ni par « retrait »
  const ex = await ran.actions.find((a) => a.id === 'exporter')!.run(ctx, {});
  assert.equal(Buffer.from(String((ex.data as { pcap: string }).pcap), 'base64').readUInt32LE(0), 0xa1b2c3d4);
  assert.equal(ran.retrait, undefined); assert.equal(existsSync(join(dir, 'exports')), false); assert.ok(!ex.text.includes('YWRtaW46c2VjcmV0'));
  // Ouvrir un fichier déposé : lu puis effacé
  const dep = join(dir, 'depots'); (await import('node:fs')).mkdirSync(dep, { recursive: true });
  writeFileSync(join(dep, 'c.pcap'), pcap([eth(0x0800, ipv4(PC, WEB, 17, udp(1, 2, Buffer.from('x'))))]));
  const o = await ran.actions.find((a) => a.id === 'ouvrir')!.run(ctx, { fichier: 'depot:c.pcap' });
  assert.equal((o.data as { total: number }).total, 1); assert.equal(existsSync(join(dep, 'c.pcap')), false);
  const fb = await ran.actions.find((a) => a.id === 'fichier_brut')!.run(ctx, { id: 1 });
  assert.match(String((fb.data as { hex: string }).hex), /^0000 /);
  // Importer des règles : gardées dans le dossier de l'appli, celles d'Odin restent
  writeFileSync(join(dep, 'r.rules'), 'alert tcp any any -> any 4444 (msg:"porte dérobée"; sid:77;)\nalert tcp any any -> any any (msg:"x"; pcre:"/a/"; sid:78;)\n');
  const ir = await ran.actions.find((a) => a.id === 'importer_regles')!.run(ctx, { fichier: 'depot:r.rules' });
  assert.match(ir.text, /1 règle\(s\) ajoutée\(s\), 1 écartée/); assert.match(readFileSync(join(dir, 'regles.rules'), 'utf8'), /sid:77/);
  assert.equal(chargerRegles(ctx).odin, REGLES_ODIN.length);
  // La vue (lue sans session par l'écran de la maison) : les mêmes sections qu'avant ce lot, rien de l'analyse
  const v = await ran.view(ctx, new URLSearchParams());
  assert.deepEqual(v.sections.map((x) => x.title), ['Débit en direct (10 min)', 'Appareils (1 h)', 'Services et sites (1 h)', 'Pays', 'Premières fois (24 h)', 'Points de capture', 'Ce que Ariane voit']);
  assert.ok(!JSON.stringify(v).includes('9100001') && !JSON.stringify(v).includes('JA3'));
  fermerCapture(); setRules([]); shutdown();
});

test('aucun nom de logiciel d\'origine dans les textes d\'Ariane (hors « Alternative à »)', () => {
  const noms = (SIMILAIRES as Record<string, string[]>).ran ?? [];
  assert.ok(noms.length > 0);
  const textes = [ran.what, ...ran.does, ...ran.actions.flatMap((a) => [a.label, a.what, ...(a.params ?? []).flatMap((p) => [p.label, p.help ?? ''])])].join('\n');
  for (const f of ['src/valhalla/ran-filtre.ts', 'src/valhalla/ran-regles.ts', 'src/valhalla/ran-masque.ts']) for (const n of noms) assert.ok(!readFileSync(f, 'utf8').toLowerCase().includes(n.toLowerCase()), `${n} dans ${f}`);
  for (const n of noms) assert.ok(!textes.toLowerCase().includes(n.toLowerCase()), n);
});
