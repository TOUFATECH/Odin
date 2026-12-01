// Ariane, relecture du lot « analyse » : les droits de chaque action réservée essayés pour de vrai (membre, automatisation,
// tablettes, clé d'API, conversation marquée), rien n'est lu ni écrit quand c'est refusé ; le fichier de capture jamais
// écrit sur le disque ni remis par la route des fichiers d'appli ; les secrets d'une conversation de messagerie masqués ;
// le coût des règles (5 000 règles) et leur plafond de temps ; le ménage pas à pas (une horloge qui saute de 4 ans puis
// revient n'efface rien). Tout sur des octets écrits à la main : rien n'écoute ni n'émet sur un vrai réseau.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decode } from '../src/valhalla/ran-dissect.ts';
import { history, paquetsNonControles, prune, save, setRules, shutdown } from '../src/valhalla/ran.ts';
import { correspond, lireRegles } from '../src/valhalla/ran-regles.ts';
import { masquer } from '../src/valhalla/ran-masque.ts';
import { ran } from '../src/valhalla/modules/ran.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { auNomDe } from '../src/valhalla/sso/acces.ts';
import { valhallaPost } from '../src/web/valhalla-api.ts';

const B = (...a: number[]) => Buffer.from(a);
const u16 = (n: number) => B(n >> 8, n & 255);
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const ip = (s: string) => B(...s.split('.').map(Number));
const eth = (body: Buffer) => Buffer.concat([B(0xaa, 0xbb, 0xcc, 0, 0, 1), B(0x02, 0, 0, 0, 0, 2), u16(0x0800), body]);
const ipv4 = (src: string, dst: string, proto: number, body: Buffer) => Buffer.concat([B(0x45, 0), u16(20 + body.length), u16(0x1234), u16(0x4000), B(64, proto), u16(0), ip(src), ip(dst), body]);
const udp = (sp: number, dp: number, pl: Buffer) => Buffer.concat([u16(sp), u16(dp), u16(8 + pl.length), u16(0), pl]);
const tcp = (sp: number, dp: number, flags: number, pl: Buffer, seq = 1) => Buffer.concat([u16(sp), u16(dp), u32(seq), B(0, 0, 0, 0), B(0x50, flags), u16(64240), u16(0), u16(0), pl]);
const PC = '10.0.0.20', MAIL = '203.0.113.25';
const dec = (f: Buffer, at = Date.now()) => Object.assign(decode(new Uint8Array(f), 1, at, f.length), { origin: 'Odin' });

const RESERVEES: Array<[string, Record<string, unknown>]> = [
  ['lire', {}], ['reprendre', {}], ['paquet', { id: 1 }], ['suivre', { id: 1 }], ['statistiques', {}], ['journal', { sorte: 'dns' }],
  ['anomalies', {}], ['exporter', {}], ['ouvrir', { fichier: 'depot:x.pcap' }], ['fermer', {}], ['fichier_brut', { id: 1 }],
  ['regles', {}], ['importer_regles', { fichier: 'depot:r.rules' }], ['nouveautes', { pays: false }],
];
const R = {} as { v: Valhalla; home: string };
/** Tout ce qu'Ariane range : ses réglages et les fichiers de son dossier. */
const empreinte = () => JSON.stringify(R.v.ctx('ran').settings) + (existsSync(R.v.ctx('ran').dir) ? readdirSync(R.v.ctx('ran').dir, { recursive: true }).join('|') : '');

describe('Ariane (relecture)', () => {
  before(() => {
    shutdown(); R.home = mkdtempSync(join(tmpdir(), 'ariane-relecture-'));
    const fetchCoupe = (async () => { throw new Error('réseau coupé par l\'essai'); }) as typeof fetch;
    R.v = new Valhalla(R.home, allModules({ paths: { home: R.home, workspace: R.home }, cfg: DEFAULT_CONFIG } as never), { run: async () => ({ code: 1, out: '', err: '' }), fetch: fetchCoupe, notify: async () => {}, autonomy: () => 'equilibre' });
    setValhalla(R.v);
    // Une conversation de messagerie en clair (identifiant et mot de passe en base 64, puis une commande de connexion).
    const c = (pl: string, seq: number, flags = 0x18) => dec(eth(ipv4(PC, MAIL, 6, tcp(51000, 25, flags, Buffer.from(pl), seq))));
    const s = (pl: string, seq: number) => dec(eth(ipv4(MAIL, PC, 6, tcp(25, 51000, 0x18, Buffer.from(pl), seq))));
    save(R.home, [c('', 1, 0x02), s('334 VXNlcm5hbWU6\r\n', 1), c('Ym9iQGV4ZW1wbGUudGVzdA==\r\n', 2), s('334 UGFzc3dvcmQ6\r\n', 20), c('aHVudGVyMlNlY3JldA==\r\n', 30), c('AUTH PLAIN AGJvYgBodW50ZXIyU2VjcmV0\r\n', 60)]);
  });
  after(() => { setValhalla(undefined); R.v?.stop(); shutdown(); if (R.home) rmSync(R.home, { recursive: true, force: true }); });

  test('droits : chaque action réservée est refusée à tout autre que le propriétaire en personne, sans rien lire ni écrire', async () => {
    const membre = { login: 'nour', name: 'Nour', groups: ['famille'] };
    for (const [id, input] of RESERVEES) {
      const autres: Array<[string, () => Promise<{ ok?: boolean; data?: unknown }>]> = [
        ['membre (qui)', () => R.v.act('ran', id, input, { qui: 'member' })],
        ['membre (connecté)', () => auNomDe(membre, () => R.v.act('ran', id, input))],
        ['automatisation', () => R.v.act('ran', id, input, { auto: true })],
        ['tablette', () => R.v.act('ran', id, input, { by: 'tablette « Tablette essai »' as never })],
        ['conversation marquée', () => R.v.act('ran', id, input, { marque: true })],
        ['autre appli', () => R.v.act('ran', id, input, { de: 'vidarr' })],
        ['clé d\'API', async () => await valhallaPost('/api/valhalla/act', { module: 'ran', action: id, input }, { sessionProprio: false }) as { ok?: boolean }],
      ];
      for (const [qui, f] of autres) {
        const avant = empreinte(), r = await f();
        assert.equal(r.ok, false, `${id} · ${qui} : refusé`);
        assert.equal(r.data, undefined, `${id} · ${qui} : rien de lu`);
        assert.equal(empreinte(), avant, `${id} · ${qui} : rien d'écrit`);
      }
    }
    // Le propriétaire, lui, les a (la preuve que le refus vient bien du droit). « lire » et « reprendre » lanceraient une
    // vraie capture : elles ne sont pas lancées ici.
    for (const id of ['statistiques', 'journal', 'anomalies', 'exporter', 'regles', 'nouveautes']) assert.notEqual((await R.v.act('ran', id, id === 'journal' ? { sorte: 'dns' } : {})).ok, false, `${id} : le propriétaire`);
  });

  test('fichier de capture : jamais écrit sur le disque, jamais remis par la route des fichiers d\'appli', async () => {
    // La route des fichiers d'appli ne sait pas qui demande (un membre qui a droit à Ariane y passe) : Ariane n'y remet rien.
    assert.equal(ran.retrait, undefined);
    const r = await R.v.act('ran', 'exporter', { minutes: 60 });
    assert.notEqual(r.ok, false, r.text);
    const pc = Buffer.from(String((r.data as { pcap: string }).pcap), 'base64');
    assert.equal(pc.readUInt32LE(0), 0xa1b2c3d4);
    assert.ok(pc.includes(Buffer.from('aHVudGVyMlNlY3JldA==')), 'le propriétaire reçoit bien les octets bruts');
    assert.ok(!JSON.stringify(r.text).includes('aHVudGVyMlNlY3JldA'));
    assert.equal(existsSync(join(R.v.ctx('ran').dir, 'exports')), false, 'aucun fichier de capture sur le disque');
    // Le texte de l'action, seul, part vers Odin (son outil ne lit que le texte) : il ne porte rien du contenu.
    assert.doesNotMatch(String(r.text), /334|AUTH/);
  });

  test('masque : une conversation de messagerie (identifiants en base 64, AUTH PLAIN, LOGIN) ne part jamais en clair vers Odin', async () => {
    const id = history(R.home, undefined, {}).packets.at(-1)!.id;
    const r = await R.v.act('ran', 'suivre', { id });
    assert.notEqual(r.ok, false, r.text);
    for (const secret of ['Ym9iQGV4ZW1wbGUudGVzdA', 'aHVudGVyMlNlY3JldA', 'AGJvYgBodW50ZXIyU2VjcmV0']) assert.ok(!r.text.includes(secret), `${secret} dans : ${r.text}`);
    assert.match(r.text, /AUTH \[SECRET\]/);
    // D'autres formes, dans le texte d'une conversation (lignes qui commencent par → ou ←)
    const t = masquer('→ a1 LOGIN bob Hunter2Secret\n→ Authorization: Basic dXNlcjpodW50ZXIy\n→ auth plain AGJvYgBodW50ZXIy\n→ GET /?user=bob&password=Hunter2Secret HTTP/1.1\n→ {"token":"tok_0123456789abcdef"}\n→ http://bob:Hunter2Secret@198.51.100.4/');
    for (const secret of ['Hunter2Secret', 'dXNlcjpodW50ZXIy', 'AGJvYgBodW50ZXIy', 'tok_0123456789abcdef']) assert.ok(!t.includes(secret), `${secret} dans : ${t}`);
  });

  test('règles : 5 000 règles ne ralentissent pas la capture (tri préalable), et répondent toujours juste', () => {
    const lignes: string[] = [];
    // Le pire cas pour un tri naïf : toutes les règles commencent par les mêmes octets, présents dans le paquet.
    for (let i = 0; i < 5000; i++) lignes.push(`alert tcp any any -> any any (msg:"essai ${i}"; content:"AAAA-${i}-fin"; nocase; sid:${100000 + i}; rev:1;)`);
    const { regles } = lireRegles(lignes.join('\n')); assert.equal(regles.length, 5000);
    const d = dec(eth(ipv4(PC, MAIL, 6, tcp(51000, 443, 0x18, Buffer.concat([Buffer.alloc(1300, 0x41), Buffer.from('xx aaaa-4321-FIN yy')])))));
    assert.deepEqual(correspond(d, regles).map((r) => r.sid), [104321], 'la seule règle qui répond, même en minuscules');
    const t0 = performance.now(); let n = 0;
    while (performance.now() - t0 < 500) { correspond(d, regles); n++; }
    const parSeconde = n / ((performance.now() - t0) / 1000);
    assert.ok(parSeconde > 2000, `${Math.round(parSeconde)} paquets par seconde avec 5 000 règles`);
    // Ordre du fichier gardé ; une règle sans contenu exigé (contenu nié seulement) est toujours regardée.
    const deux = lireRegles('alert tcp any any -> any any (msg:"b"; content:"fin"; nocase; sid:2;)\nalert tcp any any -> any any (msg:"a"; content:!"zzz"; sid:1;)').regles;
    assert.deepEqual(correspond(d, deux).map((r) => r.sid), [2, 1]);
  });

  test('règles : plafond de temps par lot — au-delà, les paquets sont gardés sans contrôle, et comptés', () => {
    shutdown(); const h = mkdtempSync(join(tmpdir(), 'ariane-plafond-'));
    // Des règles sans contenu (toutes regardées) qui ne répondent jamais : le coût seul.
    setRules(lireRegles(Array.from({ length: 5000 }, (_, i) => `alert ip any any -> any any (msg:"x"; dsize:>60000; sid:${i + 1};)`).join('\n')).regles);
    const avant = paquetsNonControles(), lot = Array.from({ length: 20000 }, (_, i) => dec(eth(ipv4(PC, MAIL, 17, udp(40000, 53, Buffer.from(`q${i}`))))));
    const t0 = performance.now(); save(h, lot); const ms = performance.now() - t0;
    assert.ok(paquetsNonControles() > avant, 'des paquets gardés sans contrôle sont comptés');
    assert.equal(history(h, undefined, {}).total, 20000, 'aucun paquet perdu');
    assert.ok(ms < 30_000, `${Math.round(ms)} ms pour 20 000 paquets`);
    setRules([]); shutdown(); rmSync(h, { recursive: true, force: true });
  });

  test('ménage : l\'horloge saute de 4 ans en avant puis revient — rien n\'est effacé ; l\'heure de confiance survit à un redémarrage', () => {
    shutdown(); const h = mkdtempSync(join(tmpdir(), 'ariane-menage-')), t = Date.now(), an = 365 * 864e5, u = (x: string) => Buffer.from(x);
    save(h, [dec(eth(ipv4(PC, MAIL, 17, udp(1, 2, u('a')))), t - 3 * 864e5), dec(eth(ipv4(PC, MAIL, 17, udp(1, 2, u('b')))), t)]);
    assert.equal(prune(h, t), 0);
    assert.equal(prune(h, t + 4 * an), 0, '4 ans d\'un coup');
    save(h, [dec(eth(ipv4(PC, MAIL, 17, udp(1, 2, u('c')))), t + 4 * an)]); // un paquet daté de l'heure fausse
    assert.equal(prune(h, t + 4 * an + 3600e3), 0, 'une heure plus tard, toujours dans l\'heure fausse');
    assert.equal(prune(h, t + 7200e3), 0, 'l\'horloge revient');
    shutdown(); // redémarrage : l'heure de confiance est relue du disque
    assert.equal(prune(h, t + 3 * 3600e3), 0);
    assert.equal(history(h, undefined, {}).total, 3, 'rien n\'a été effacé');
    // Puis la marche normale reprend : le paquet de 3 jours part au 5e jour (pas à pas d'un jour).
    let parti = 0, j = 0; while (!parti && j < 10) parti += prune(h, t + 3 * 3600e3 + ++j * 864e5);
    assert.equal(parti, 1); assert.ok(j >= 4 && j <= 5, `parti au jour ${j}`);
    shutdown(); rmSync(h, { recursive: true, force: true });
  });
});
