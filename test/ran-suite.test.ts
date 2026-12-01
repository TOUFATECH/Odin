// Ariane, suite du lot (ses réponses du 01/12) : le jeu de règles public téléchargé seulement à sa demande (faux serveur
// local dans le vrai chemin du code : jamais le vrai Internet), « Bannir cette adresse » par Cerbère avec son accord à
// chaque fois (jamais tout seul, jamais une adresse de la maison, d'Odin, de la box ni la sienne), les fichiers échangés sur
// le web en clair (empreinte seulement), l'enregistrement au-delà de 24 Mo (les plus récents), et « Pause », « Ne plus
// suivre », « Alerte de débit » au propriétaire seul. Tout sur des octets écrits à la main : rien n'écoute ni n'émet.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PcapReader, decode } from '../src/valhalla/ran-dissect.ts';
import { alertesTues, currentRules, exportPcap, journal, rulesCount, save, setRules, shutdown, stream } from '../src/valhalla/ran.ts';
import { REGLES_ODIN, correspond, lireRegles } from '../src/valhalla/ran-regles.ts';
import { JEU_PUBLIC, fichierPublic, telechargerJeu } from '../src/valhalla/ran-public.ts';
import { adresseABannir, normaliser, passerelle, refusBannir, serveursNoms } from '../src/valhalla/ran-bannir.ts';
import { fichiersConversation, remettre } from '../src/valhalla/ran-fichiers.ts';
import { chargerRegles, ran } from '../src/valhalla/modules/ran.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { auNomDe } from '../src/valhalla/sso/acces.ts';
import { valhallaPost } from '../src/web/valhalla-api.ts';
import { Accounts } from '../src/web/account.ts';
import { SIMILAIRES } from '../src/valhalla/names.ts';

const B = (...a: number[]) => Buffer.from(a);
const u16 = (n: number) => B(n >> 8, n & 255);
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const ip = (s: string) => B(...s.split('.').map(Number));
const eth = (body: Buffer) => Buffer.concat([B(0xaa, 0xbb, 0xcc, 0, 0, 1), B(0x02, 0, 0, 0, 0, 2), u16(0x0800), body]);
const ipv4 = (src: string, dst: string, proto: number, body: Buffer) => Buffer.concat([B(0x45, 0), u16(20 + body.length), u16(0x1234), u16(0x4000), B(64, proto), u16(0), ip(src), ip(dst), body]);
const udp = (sp: number, dp: number, pl: Buffer) => Buffer.concat([u16(sp), u16(dp), u16(8 + pl.length), u16(0), pl]);
const tcp = (sp: number, dp: number, flags: number, pl: Buffer, seq = 1) => Buffer.concat([u16(sp), u16(dp), u32(seq), B(0, 0, 0, 0), B(0x50, flags), u16(64240), u16(0), u16(0), pl]);
const dec = (f: Buffer, at = Date.now()) => Object.assign(decode(new Uint8Array(f), 1, at, f.length), { origin: 'Odin' });
const PC = '10.0.0.20', PIRATE = '203.0.113.7', WEB = '198.51.100.4', PROPRIO = '198.51.100.9';

// ---------- le faux serveur du jeu public (local) ----------
type Rep = { status?: number; corps?: string | Buffer; enTetes?: Record<string, string>; sansFin?: boolean; goutte?: boolean };
const SRV = { reponses: new Map<string, Rep>(), demandes: [] as Array<{ url: string; enTetes: Record<string, string | string[] | undefined> }> };
let serveur: Server, port = 0;
const RG = {
  'compromised.rules': `# Copyright, licence de type BSD (gardée telle quelle)\nalert ip [${PIRATE},203.0.113.8] any -> $HOME_NET any (msg:"adresse connue pour attaquer"; reference:url,exemple.test; threshold: type limit, track by_src, seconds 60, count 1; classtype:misc-attack; sid:2400001; rev:1; metadata:affected_product Any;)\n`,
  'ciarmy.rules': 'alert ip [203.0.113.9] any -> $HOME_NET any (msg:"liste ci"; threshold: type threshold, track by_src, count 5, seconds 60; sid:2403300; rev:1;)\n',
  'botcc.rules': 'alert tcp $HOME_NET any -> any any (msg:"pcre"; pcre:"/x/"; sid:2404000; rev:1;)\n',
  'emerging-scan.rules': 'alert tcp $EXTERNAL_NET any -> $HOME_NET 22 (msg:"balayage SSH"; flow:to_server; content:"SSH-"; depth:4; sid:2001219; rev:1;)\n',
};
const servirJeu = () => { SRV.reponses.clear(); for (const [k, v] of Object.entries(RG)) SRV.reponses.set(`/rules/${k}`, { corps: v }); };

const R = {} as { v: Valhalla; home: string; cmds: string[][]; fetchs: string[] };
const nouveau = () => {
  R.v?.stop(); shutdown(); setRules([]); if (R.home) rmSync(R.home, { recursive: true, force: true });
  R.home = mkdtempSync(join(tmpdir(), 'ariane-suite-')); R.cmds = []; R.fetchs = [];
  // Le vrai chemin de téléchargement d'Odin (ctx.fetch), détourné vers le faux serveur local : seule l'adresse fixe du jeu
  // public y est acceptée ; toute autre sortie lève une erreur (et serait comptée).
  const f = (async (u: string | URL, init?: RequestInit) => {
    const url = String(u); R.fetchs.push(url);
    if (!url.startsWith(JEU_PUBLIC.adresse)) throw new Error(`sortie refusée par l'essai : ${url}`);
    return fetch(`http://127.0.0.1:${port}/rules/${url.slice(JEU_PUBLIC.adresse.length)}`, init);
  }) as typeof fetch;
  // Le pare-feu imité : chaque commande est notée (nft répond « présent »).
  const run = async (cmd: string, args: string[]) => { R.cmds.push([cmd, ...args]); return { code: 0, out: '', err: '' }; };
  R.v = new Valhalla(R.home, allModules({ paths: { home: R.home, workspace: R.home }, cfg: DEFAULT_CONFIG } as never), { run, fetch: f, notify: async () => {}, autonomy: () => 'equilibre' });
  setValhalla(R.v);
};
const bans = () => (R.v.ctx('garmr').settings.bans as Array<{ ip: string; source: string; until: number }> | undefined) ?? [];
const nftBans = () => R.cmds.filter((c) => c[0] === 'nft' && c.includes('element'));
/** Un paquet qui lève la règle d'Odin 9100006 (Internet → service sensible de la maison) ; rend le numéro de l'alerte. */
const alerteDe = (src: string, dst = PC, dport = 3389) => {
  setRules(lireRegles(REGLES_ODIN.join('\n')).regles);
  save(R.home, [dec(eth(ipv4(src, dst, 6, tcp(40000, dport, 0x02, Buffer.alloc(0)))))]);
  const l = (ran.actions.find((a) => a.id === 'journal')!.run(R.v.ctx('ran'), { sorte: 'alertes' }) as { data: { lignes: Array<{ id: number; src: string; bannir: string | null }> } }).data.lignes;
  return l.find((x) => x.src === src)!;
};
const autres = (id: string, input: Record<string, unknown>): Array<[string, () => Promise<{ ok?: boolean; data?: unknown; confirm?: string }>]> => [
  ['membre (qui)', () => R.v.act('ran', id, input, { qui: 'member' })],
  ['membre (connecté)', () => auNomDe({ login: 'nour', name: 'Nour', groups: ['famille'] }, () => R.v.act('ran', id, input))],
  ['automatisation', () => R.v.act('ran', id, input, { auto: true })],
  ['réflexe', () => R.v.act('ran', id, input, { by: 'réflexe' })],
  ['Odin de lui-même', () => R.v.act('ran', id, input, { by: 'odin' })],
  ['tablette « maison »', () => R.v.act('ran', id, input, { by: 'tablette « Maison »' as never })],
  ['tablette « complet »', () => R.v.act('ran', id, input, { by: 'tablette « Complet »' as never })],
  ['conversation marquée', () => R.v.act('ran', id, input, { marque: true })],
  ['autre appli', () => R.v.act('ran', id, input, { de: 'vidarr' })],
  ['clé d\'accès / sans session', async () => await valhallaPost('/api/valhalla/act', { module: 'ran', action: id, input, confirm: true }, { sessionProprio: false }) as { ok?: boolean }],
];

describe('Ariane (suite du lot)', () => {
  before(async () => {
    serveur = createServer((req, res) => {
      SRV.demandes.push({ url: req.url ?? '', enTetes: req.headers });
      const r = SRV.reponses.get(req.url ?? '');
      if (!r) { res.writeHead(404); res.end(); return; }
      res.writeHead(r.status ?? 200, { 'content-type': 'text/plain', ...(r.enTetes ?? {}) });
      if (r.goutte) { res.flushHeaders(); const t = setInterval(() => res.write('a'), 50); res.on('close', () => clearInterval(t)); return; } // au compte-gouttes, sans fin
      if (r.sansFin) { const morceau = Buffer.alloc(64 * 1024, 0x41); const t = setInterval(() => { if (!res.write(morceau)) { /* attend */ } }, 1); res.on('close', () => clearInterval(t)); return; }
      res.end(r.corps ?? '');
    });
    await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', () => ok()));
    port = (serveur.address() as { port: number }).port;
    nouveau();
  });
  after(async () => { setValhalla(undefined); R.v?.stop(); shutdown(); setRules([]); if (R.home) rmSync(R.home, { recursive: true, force: true }); serveur.closeAllConnections?.(); await new Promise((ok) => serveur.close(() => ok(undefined))); });

  test('jeu public : rien ne part tout seul ; à sa demande, seule l\'adresse fixe, sans rien qui le désigne ; écartées comptées ; source, date, licence notées', async () => {
    nouveau(); servirJeu(); SRV.demandes.length = 0;
    // Démarrage d'Ariane et un tour de veille : aucun téléchargement.
    await ran.start!(R.v.ctx('ran')); await ran.watch!.run(R.v.ctx('ran'));
    assert.equal(R.fetchs.length, 0, 'rien ne part au démarrage ni par la veille');
    const avant = rulesCount();
    const r = await R.v.act('ran', 'maj_regles', {});
    assert.notEqual(r.ok, false, r.text);
    assert.deepEqual(R.fetchs, JEU_PUBLIC.fichiers.map((f) => `${JEU_PUBLIC.adresse}${f}`), 'seulement les fichiers fixes, à l\'adresse fixe');
    assert.ok(JEU_PUBLIC.adresse.startsWith('https://'));
    for (const d of SRV.demandes) {
      assert.equal(d.enTetes.cookie, undefined); assert.equal(d.enTetes.authorization, undefined); assert.equal(d.enTetes.referer, undefined);
      assert.doesNotMatch(JSON.stringify(d.enTetes), /\bodin\b|toufa/i, 'rien qui désigne Odin');
    }
    const e = r.data as { regles: number; ecartees: number; source: string; licence: string; date: string };
    assert.equal(e.regles, 2, 'la règle par adresses (threshold type limit) et la règle de contenu');
    assert.equal(e.ecartees, 2, 'threshold « type threshold » et pcre : écartées, comptées');
    assert.match(r.text, /2 écartée/); assert.match(e.licence, /BSD/); assert.ok(Date.parse(e.date) > 0); assert.equal(e.source, JEU_PUBLIC.nom);
    assert.equal(rulesCount(), avant + 2, 'en service');
    const st = await R.v.act('ran', 'regles', {});
    assert.match(st.text, /2 du jeu public/); assert.ok((st.data as { public: { date: string } }).public.date);
    // Les règles du jeu public répondent : une adresse connue pour attaquer frappe à la maison.
    assert.deepEqual(correspond(dec(eth(ipv4(PIRATE, PC, 17, udp(5000, 53, Buffer.from('x'))))), lireRegles(readFileSync(fichierPublic(R.v.ctx('ran').dir), 'utf8'), { regles: 20000, taille: 8 << 20 }).regles).map((x) => x.sid), [2400001]);
    assert.match(readFileSync(fichierPublic(R.v.ctx('ran').dir), 'utf8'), /licence de type BSD \(gardée/, 'fichier gardé tel quel, en-tête de licence compris');
  });

  test('jeu public : échec, jeu vide, fichier trop lourd ou sans fin, redirection — l\'ancien jeu reste en place', async () => {
    nouveau(); servirJeu();
    assert.notEqual((await R.v.act('ran', 'maj_regles', {})).ok, false);
    const fichier = fichierPublic(R.v.ctx('ran').dir), avant = readFileSync(fichier, 'utf8'), n = rulesCount();
    const cas: Array<[string, () => void]> = [
      ['le serveur répond 500', () => SRV.reponses.set('/rules/ciarmy.rules', { status: 500 })],
      ['jeu vide (tout écarté)', () => { for (const k of Object.keys(RG)) SRV.reponses.set(`/rules/${k}`, { corps: 'alert ip any any -> any any (msg:"x"; pcre:"/a/"; sid:1;)\n' }); }],
      ['annoncé trop lourd', () => SRV.reponses.set('/rules/ciarmy.rules', { corps: 'x', enTetes: { 'content-length': String(50 * 1024 * 1024) } })],
      ['sans fin (coupé pendant le téléchargement)', () => SRV.reponses.set('/rules/ciarmy.rules', { sansFin: true })],
      ['redirection vers ailleurs', () => SRV.reponses.set('/rules/ciarmy.rules', { status: 302, enTetes: { location: 'http://203.0.113.200/x' } })],
    ];
    for (const [quoi, regler] of cas) {
      servirJeu(); regler();
      const t0 = Date.now(), r = await R.v.act('ran', 'maj_regles', {});
      assert.equal(r.ok, false, `${quoi} : ${r.text}`);
      assert.match(r.text, /restent en service/);
      assert.equal(readFileSync(fichier, 'utf8'), avant, `${quoi} : l'ancien jeu reste`);
      assert.equal(rulesCount(), n, `${quoi} : toujours en service`);
      assert.ok(Date.now() - t0 < 30_000, `${quoi} : ${Date.now() - t0} ms`);
    }
    assert.ok(!R.fetchs.some((u) => !u.startsWith(JEU_PUBLIC.adresse)), 'jamais une autre adresse (la redirection n\'est pas suivie)');
  });

  test('jeu public : bornes revues (20 000 règles, 8 Mo) ; au-delà, compté et dit ; la capture n\'est pas ralentie (mesure)', (t) => {
    const lignes: string[] = [];
    // À l'image du jeu public : des règles par listes d'adresses (sans contenu, regardées pour chaque paquet) et des règles de contenu.
    for (let g = 0; g < 60; g++) lignes.push(`alert ip [${Array.from({ length: 30 }, (_, k) => `203.0.${113 + (g % 2)}.${(g * 30 + k) % 250 + 1}`).join(',')}] any -> $HOME_NET any (msg:"groupe ${g}"; threshold: type limit, track by_src, seconds 60, count 1; sid:${2400000 + g}; rev:1;)`);
    for (let i = 0; i < 20_100; i++) lignes.push(`alert tcp $EXTERNAL_NET any -> $HOME_NET any (msg:"contenu ${i}"; flow:to_server; content:"motif-${i}-x"; nocase; sid:${2100000 + i}; rev:1;)`);
    const l = lireRegles(lignes.join('\n'), { regles: 20_000, taille: 8 << 20 });
    assert.equal(l.regles.length, 20_000); assert.equal(l.enTrop, 160); assert.match(l.raisons.at(-1)!.raison, /160 règle\(s\) au-delà de 20000/);
    const d = dec(eth(ipv4('198.51.100.30', PC, 6, tcp(40000, 80, 0x18, Buffer.concat([Buffer.alloc(1300, 0x61), Buffer.from(' MOTIF-19900-X ')])))));
    assert.deepEqual(correspond(d, l.regles).map((x) => x.sid), [2100000 + 19_900]);
    const t0 = performance.now(); let n = 0; while (performance.now() - t0 < 500) { correspond(d, l.regles); n++; }
    const parS = Math.round(n / ((performance.now() - t0) / 1000));
    t.diagnostic(`20 000 règles à l'image du jeu public : ${parS} paquets par seconde`);
    assert.ok(parS > 2000, `${parS} paquets par seconde`);
  });

  test('bannir : la confirmation dit l\'adresse et la durée ; Cerbère bannit par son action existante ; l\'adresse vient du paquet', async () => {
    nouveau();
    const a = alerteDe(PIRATE); assert.equal(a.bannir, PIRATE, 'le journal propose l\'adresse d\'Internet');
    // Comme la page : sans confirmation, le serveur rend ce qu'il faut confirmer, et rien n'est fait.
    const c = await valhallaPost('/api/valhalla/act', { module: 'ran', action: 'bannir', input: { alerte: a.id } }, { sessionProprio: true }) as { ok: boolean; confirm?: string };
    assert.equal(c.ok, false); assert.match(String(c.confirm), new RegExp(`bannir ${PIRATE.replace(/\./g, '\\.')} au pare-feu pendant 1 h`));
    assert.equal(nftBans().length, 0); assert.equal(bans().length, 0);
    // Une adresse tapée par la page est ignorée : seule compte celle qu'Odin a lue dans le paquet.
    const r = await valhallaPost('/api/valhalla/act', { module: 'ran', action: 'bannir', input: { alerte: a.id, ip: '8.8.8.8', minutes: 60 }, confirm: true }, { sessionProprio: true }) as { ok: boolean; text: string };
    assert.equal(r.ok, true, r.text);
    assert.deepEqual(bans().map((b) => [b.ip, b.source]), [[PIRATE, 'Ariane']]);
    assert.ok(nftBans().some((x) => x.join(' ').includes(`${PIRATE} timeout 3600s`)), JSON.stringify(nftBans()));
    assert.ok(!JSON.stringify(R.cmds).includes('8.8.8.8'));
  });

  test('bannir : jamais tout seul (règle, veille, automatisation, Odin seul, conversation marquée, membre, tablette, clé)', async () => {
    nouveau();
    const a = alerteDe(PIRATE);
    for (const [qui, f] of autres('bannir', { alerte: a.id })) { const r = await f(); assert.equal(r.ok, false, `${qui} : refusé`); }
    // La veille lève l'alerte avec son bouton, sans rien bannir.
    R.v.ctx('ran').saveSettings({ vuJusque: Date.now() - 60e3 });
    await ran.watch!.run(R.v.ctx('ran'));
    const al = R.v.alerts({ module: 'ran' }).find((x) => /Règle 9100006/.test(x.title));
    assert.deepEqual(al?.fix, { module: 'ran', action: 'bannir', label: `Bannir ${PIRATE}`, input: { alerte: a.id } });
    assert.equal(nftBans().length, 0, 'aucun bannissement'); assert.equal(bans().length, 0);
  });

  test('bannir : jamais la maison, la machine d\'Odin, la box, l\'adresse d\'où il est connecté, ni une adresse spéciale', async () => {
    nouveau();
    // Deux adresses de la maison : aucune proposée.
    const o = { home: R.home, odin: ['203.0.113.50'], passerelle: '203.0.113.1' };
    assert.match(String((adresseABannir({ src: '10.0.0.5', dst: '10.0.0.6' }, o) as { refus: string }).refus), /maison/);
    assert.match(String(refusBannir('203.0.113.50', o)), /machine d'Odin/);
    assert.match(String(refusBannir('203.0.113.1', o)), /passerelle/);
    // La passerelle lue dans la table de routage du noyau (un fichier, aucun programme lancé)
    const route = join(R.home, 'route'); writeFileSync(route, 'Iface\tDestination\tGateway\tFlags\neth0\t007100CB\t00000000\t0001\neth0\t00000000\t017100CB\t0003\n');
    assert.equal(passerelle(route), '203.0.113.1'); assert.equal(passerelle(join(R.home, 'absent')), undefined);
    for (const x of ['127.0.0.1', '0.0.0.0', '224.0.0.251', '255.255.255.255', '100.64.1.2', '169.254.1.1', '::1', 'fe80::1', 'fd00::1', 'ff02::1', 'pas une adresse']) assert.ok(refusBannir(x, o), x);
    assert.equal(refusBannir(PIRATE, o), undefined);
    // L'adresse d'une de ses sessions ouvertes d'Odin : refusée (Cerbère, lui, l'aurait bannie : elle est publique).
    new Accounts(R.home).open({ device: 'essai', ip: PROPRIO, via: 'mot de passe' });
    assert.match(String(refusBannir(PROPRIO, o)), /d'où tu es connecté/);
    const a = alerteDe(PROPRIO); assert.equal(a.bannir, null, 'pas de bouton');
    const r = await R.v.act('ran', 'bannir', { alerte: a.id });
    assert.equal(r.ok, false); assert.match(r.text, /Rien n'est banni/);
    assert.equal(nftBans().length, 0); assert.equal(bans().length, 0);
    // Une alerte qui n'existe pas
    assert.equal((await R.v.act('ran', 'bannir', { alerte: 999999 })).ok, false);
    assert.equal(nftBans().length, 0);
  });

  test('fichiers sur le web en clair : empreinte, taille, type, d\'où vers où ; le contenu n\'est pas gardé ; secrets masqués', async () => {
    nouveau();
    const corpsPdf = Buffer.concat([Buffer.from('%PDF-1.4 '), Buffer.alloc(2500, 0x42), Buffer.from(' CONTENU-SECRET-DU-FICHIER')]);
    const req1 = Buffer.from(`GET /docs/rapport.pdf?token=tok_0123456789abcdef HTTP/1.1\r\nHost: ${WEB}\r\nCookie: session=COOKIE-SECRET\r\n\r\n`);
    const rep1 = Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nSet-Cookie: id=COOKIE-SECRET\r\nContent-Length: ${corpsPdf.length}\r\n\r\n`), corpsPdf]);
    const req2 = Buffer.from(`GET /a.txt HTTP/1.1\r\nHost: ${WEB}\r\n\r\n`);
    const rep2 = Buffer.from('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nbonjo\r\n3\r\nur!\r\n0\r\n\r\n');
    const req3 = Buffer.from(`GET /enorme.iso HTTP/1.1\r\nHost: ${WEB}\r\n\r\n`);
    const rep3 = Buffer.concat([Buffer.from('HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: 10000000000\r\n\r\n'), Buffer.alloc(900, 0x43)]);
    const cli = Buffer.concat([req1, req2, req3]), srv = Buffer.concat([rep1, rep2, rep3]);
    const pk: ReturnType<typeof dec>[] = [], t = Date.now() - 1000;
    pk.push(dec(eth(ipv4(PC, WEB, 6, tcp(51000, 80, 0x02, Buffer.alloc(0), 999))), t));
    pk.push(dec(eth(ipv4(PC, WEB, 6, tcp(51000, 80, 0x18, cli, 1000))), t + 1));
    // La réponse en morceaux de 1 000 octets, l'un renvoyé deux fois et deux échangés (désordre).
    const morceaux: Array<[number, Buffer]> = []; for (let i = 0; i < srv.length; i += 1000) morceaux.push([5000 + i, srv.subarray(i, i + 1000)]);
    const ordre = [0, 2, 1, ...morceaux.slice(3).map((_, k) => k + 3), 1];
    for (const k of ordre) pk.push(dec(eth(ipv4(WEB, PC, 6, tcp(80, 51000, 0x18, morceaux[k][1], morceaux[k][0]))), t + 2 + k));
    save(R.home, pk);
    const r = await R.v.act('ran', 'fichiers', { minutes: 60 });
    assert.notEqual(r.ok, false, r.text);
    const f = (r.data as { fichiers: Array<{ nom: string; sha256?: string; taille: number; type: string; complet: boolean; de: string; vers: string; chemin: string; pourquoi?: string; sens: string }> }).fichiers;
    const pdf = f.find((x) => x.nom === 'rapport.pdf')!;
    assert.ok(pdf, JSON.stringify(f));
    assert.equal(pdf.sha256, createHash('sha256').update(corpsPdf).digest('hex'));
    assert.equal(pdf.taille, corpsPdf.length); assert.equal(pdf.type, 'application/pdf'); assert.equal(pdf.complet, true); assert.equal(pdf.sens, 'reçu');
    assert.equal(pdf.de, `${WEB}:80`); assert.equal(pdf.vers, `${PC}:51000`);
    assert.doesNotMatch(pdf.chemin, /tok_0123456789abcdef/, 'jeton de l\'adresse masqué');
    const txt = f.find((x) => x.nom === 'a.txt')!; assert.equal(txt.sha256, createHash('sha256').update('bonjour!').digest('hex'), 'découpage « chunked »');
    const iso = f.find((x) => x.nom === 'enorme.iso')!; assert.equal(iso.complet, false); assert.equal(iso.sha256, undefined); assert.match(String(iso.pourquoi), /fin n'a pas été lue/);
    const tout = JSON.stringify(r);
    for (const secret of ['CONTENU-SECRET-DU-FICHIER', 'COOKIE-SECRET', 'tok_0123456789abcdef', 'bonjo']) assert.ok(!tout.includes(secret), `${secret} ne part pas`);
    assert.ok(!existsSync(join(R.v.ctx('ran').dir, 'fichiers')), 'rien d\'écrit sur le disque');
  });

  test('fichiers : un morceau perdu, un paquet gardé en partie → incomplet, sans empreinte ; bornes d\'une conversation sans fin', () => {
    const corps = Buffer.alloc(3000, 0x44), rep = Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Length: ${corps.length}\r\n\r\n`), corps]);
    const seg = (b: Buffer, seq: number, vrai = b.length) => ({ at: 1, cote: 'serveur' as const, b64: b.toString('base64'), seq, vrai, octets: b.length });
    const req = { at: 1, cote: 'client' as const, b64: Buffer.from('GET /x.bin HTTP/1.1\r\nHost: a\r\n\r\n').toString('base64'), seq: 1, vrai: 33, octets: 33 };
    const o = { client: `${PC}:1`, serveur: `${WEB}:80`, paquet: 1 };
    const entier = fichiersConversation([req, seg(rep.subarray(0, 1500), 100), seg(rep.subarray(1500), 1600)], o);
    assert.equal(entier[0].complet, true);
    const perdu = fichiersConversation([req, seg(rep.subarray(0, 1000), 100), seg(rep.subarray(2000), 2100)], o);
    assert.equal(perdu[0].complet, false); assert.equal(perdu[0].sha256, undefined); assert.match(String(perdu[0].pourquoi), /morceau/);
    const enPartie = fichiersConversation([req, seg(rep.subarray(0, 1000), 100, 2000), seg(rep.subarray(2000), 2100)], o);
    assert.equal(enPartie[0].complet, false);
    // Une conversation énorme : remise bout à bout bornée à 16 Mo (rien de plus en mémoire).
    const gros = Buffer.alloc(1024 * 1024, 0x45), segs = Array.from({ length: 20 }, (_, i) => seg(gros, 1 + i * gros.length));
    assert.equal(remettre(segs).buf.length, 16 * 1024 * 1024);
  });

  test('enregistrer au-delà de 24 Mo : les paquets les plus récents qui tiennent, et la réponse le dit', async () => {
    nouveau();
    const t = Date.now() - 600e3, l: ReturnType<typeof dec>[] = [];
    for (let i = 0; i < 6600; i++) l.push(dec(eth(ipv4(PC, WEB, 17, udp(40000, 9, Buffer.alloc(4000, i % 256)))), t + i * 50));
    save(R.home, l);
    const r = await R.v.act('ran', 'exporter', { minutes: 60 });
    assert.notEqual(r.ok, false, r.text);
    const d = r.data as { pcap: string; n: number; laisses: number; depuis: number }, pc = Buffer.from(d.pcap, 'base64');
    assert.ok(pc.length <= 24 * 1024 * 1024, `${pc.length} octets`);
    assert.ok(d.laisses > 0 && d.n + d.laisses === 6600, `${d.n} gardés, ${d.laisses} laissés`);
    assert.match(r.text, /les plus récents/); assert.match(r.text, new RegExp(`${d.laisses} plus ancien`));
    // Ce sont bien les plus récents : le dernier paquet du fichier est le dernier gardé.
    assert.equal(d.depuis, t + d.laisses * 50);
    // Relecture : le fichier se relit avec le lecteur de fichiers de capture d'Ariane — autant de paquets que dit, dans
    // l'ordre du temps, du premier gardé (« depuis ») jusqu'au dernier paquet lu.
    const relus = new PcapReader().push(pc);
    assert.equal(relus.length, d.n);
    for (let i = 1; i < relus.length; i++) assert.ok(relus[i].at >= relus[i - 1].at, `ordre du temps au paquet ${i}`);
    assert.equal(relus[0].at, d.depuis); assert.equal(relus.at(-1)!.at, t + 6599 * 50);
    // La même chose en petit, directement : les plus récents d'abord, comptés depuis la fin.
    const petit = exportPcap(R.home, undefined, { since: t - 1, octetsMax: 24 + 3 * (16 + 4042) });
    assert.ok(!('error' in petit)); if (!('error' in petit)) { assert.equal(petit.n, 3); assert.equal(petit.laisses, 6597); }
  });

  test('pause, ne plus suivre, alerte de débit : au propriétaire seul (membre, tablettes, clé, automatisation, sans session)', async () => {
    nouveau();
    for (const [id, input] of [['pause', {}], ['retirer', { ip: '' }], ['seuil', { mo_s: '5' }]] as Array<[string, Record<string, unknown>]>) {
      for (const [qui, f] of autres(id, input)) {
        const avant = JSON.stringify(R.v.ctx('ran').settings), r = await f();
        assert.equal(r.ok, false, `${id} · ${qui} : refusé`);
        assert.equal(JSON.stringify(R.v.ctx('ran').settings), avant, `${id} · ${qui} : rien de changé`);
      }
    }
    assert.notEqual((await R.v.act('ran', 'seuil', { mo_s: '5' })).ok, false, 'le propriétaire');
    assert.equal(R.v.ctx('ran').settings.seuil, 5);
    assert.notEqual((await R.v.act('ran', 'retirer', { ip: '' })).ok, false);
    assert.notEqual((await R.v.act('ran', 'pause', {})).ok, false);
    await R.v.act('ran', 'reprendre', {});
    // Les actions neuves aussi, sans rien lire ni écrire
    for (const [id, input] of [['maj_regles', {}], ['fichiers', {}]] as Array<[string, Record<string, unknown>]>) {
      for (const [qui, f] of autres(id, input)) { const n = R.fetchs.length, r = await f(); assert.equal(r.ok, false, `${id} · ${qui}`); assert.equal(r.data, undefined); assert.equal(R.fetchs.length, n, `${id} · ${qui} : rien téléchargé`); }
    }
  });

  test('aucun nom de logiciel d\'origine dans les fichiers neufs ni dans les textes (sauf le chemin fixé par l\'éditeur du jeu public)', () => {
    const noms = (SIMILAIRES as Record<string, string[]>).ran ?? []; assert.ok(noms.length > 0);
    for (const f of ['src/valhalla/ran-public.ts', 'src/valhalla/ran-bannir.ts', 'src/valhalla/ran-fichiers.ts']) {
      const lignes = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*adresse: 'https:\/\/rules\.emergingthreats\.net\//.test(l));
      for (const n of noms) assert.ok(!lignes.join('\n').toLowerCase().includes(n.toLowerCase()), `${n} dans ${f}`);
    }
    const textes = ran.actions.filter((a) => ['maj_regles', 'bannir', 'fichiers'].includes(a.id)).flatMap((a) => [a.label, a.what, ...(a.params ?? []).map((p) => p.label)]).join('\n').toLowerCase();
    for (const n of noms) assert.ok(!textes.includes(n.toLowerCase()), n);
  });

  test('vue (lue sans session par l\'écran de la maison) : rien de plus qu\'avant ce lot', async () => {
    nouveau();
    const avant = await ran.view(R.v.ctx('ran'), new URLSearchParams());
    servirJeu(); await R.v.act('ran', 'maj_regles', {}); alerteDe(PIRATE);
    const apres = await ran.view(R.v.ctx('ran'), new URLSearchParams());
    assert.deepEqual(apres.sections.map((s) => s.title), avant.sections.map((s) => s.title));
    assert.deepEqual(apres.kpis?.map((k) => k.label), avant.kpis?.map((k) => k.label));
    assert.equal(apres.side, avant.side);
    assert.doesNotMatch(JSON.stringify(apres), /Bannir|jeu public|sha256|règle|Règle|licence/i);
    chargerRegles(R.v.ctx('ran'));
  });

  // ---------- Relecture du lot (01/12) ----------
  test('relecture : « une alerte au plus par période » (threshold type limit) est appliquée ; une adresse qui frappe à chaque paquet ne noie pas les autres', async () => {
    nouveau();
    const l = lireRegles([
      `alert ip [${PIRATE}] any -> $HOME_NET any (msg:"adresse connue"; threshold: type limit, track by_src, seconds 60, count 2; sid:2400001; rev:1;)`,
      'alert tcp any any -> any 23 (msg:"telnet"; sid:2400009; rev:1;)',
      'alert ip any any -> any any (msg:"x"; threshold: type limit, track constructor, seconds 60, count 1; sid:2400010; rev:1;)',
      'alert ip any any -> any any (msg:"x"; threshold: type limit, track by_src, seconds 0, count 1; sid:2400011; rev:1;)',
    ].join('\n'));
    assert.deepEqual(l.regles.map((r) => r.sid), [2400001, 2400009]);
    assert.equal(l.ecartees, 2, 'une limite illisible : règle écartée, comptée');
    assert.deepEqual(l.regles[0].limite, { suivi: 'src', n: 2, ms: 60_000 });
    setRules(l.regles);
    const t = Date.now() - 600e3, P = (src: string, at: number, dport = 53) => dec(eth(ipv4(src, PC, 17, udp(5000, dport, Buffer.from('x')))), at);
    save(R.home, Array.from({ length: 100 }, (_, i) => P(PIRATE, t + i * 100))); // 100 paquets en 10 s
    const de = (sid: number) => (journal(R.home, 'alertes', { since: 0, limit: 1000 }) as Array<{ sid: number }>).filter((h) => h.sid === sid).length;
    assert.equal(de(2400001), 2, '2 alertes par minute au plus, pas 100');
    assert.equal(alertesTues(), 98);
    save(R.home, [P(PIRATE, t + 61_000)]); assert.equal(de(2400001), 3, 'la période suivante : de nouveau une alerte');
    save(R.home, [P(PIRATE, t - 3600e3)]); assert.equal(de(2400001), 4, 'une heure qui recule : la période recommence (une alerte de trop plutôt qu\'une perdue)');
    save(R.home, [P('203.0.113.8', t + 62_000), dec(eth(ipv4(PIRATE, PC, 6, tcp(40000, 23, 0x18, Buffer.from('x')))), t + 63_000)]);
    assert.equal(de(2400009), 1, 'l\'autre règle n\'est pas noyée');
    const st = await R.v.act('ran', 'regles', {}); assert.match(st.text, /98 alerte\(s\) répétée\(s\) tue\(s\)/);
  });

  test('relecture : une seule mise à jour à la fois ; un serveur au compte-gouttes est coupé au délai ; ni l\'adresse ni un nom d\'origine dans ce qui est rendu', async () => {
    nouveau(); servirJeu();
    const [a, b] = await Promise.all([R.v.act('ran', 'maj_regles', {}), R.v.act('ran', 'maj_regles', {})]);
    assert.equal([a, b].filter((r) => r.ok !== false).length, 1, 'une seule passe');
    assert.match((a.ok === false ? a : b).text, /déjà en cours/);
    assert.equal(R.fetchs.length, JEU_PUBLIC.fichiers.length, 'un seul téléchargement');
    const dir = R.v.ctx('ran').dir, avant = readFileSync(fichierPublic(dir), 'utf8');
    const versLocal = ((u: string | URL, init?: RequestInit) => fetch(`http://127.0.0.1:${port}/rules/${String(u).slice(JEU_PUBLIC.adresse.length)}`, init)) as typeof fetch;
    servirJeu(); SRV.reponses.set('/rules/ciarmy.rules', { goutte: true });
    const t0 = Date.now();
    await assert.rejects(telechargerJeu(dir, versLocal, new Date(), 600), /délai dépassé \(0\.6 s\) : téléchargement coupé/);
    assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
    assert.equal(readFileSync(fichierPublic(dir), 'utf8'), avant, 'l\'ancien jeu reste');
    // Ce qui est rendu à la page (et à Odin) : ni l'adresse de l'éditeur, ni un nom de logiciel d'origine.
    const noms = (SIMILAIRES as Record<string, string[]>).ran ?? [];
    const rendu = JSON.stringify([a, b, await R.v.act('ran', 'regles', {}), readFileSync(join(dir, 'public.json'), 'utf8')]).toLowerCase();
    assert.ok(!rendu.includes('rules.emergingthreats.net/open'), 'l\'adresse ne part pas vers la page');
    for (const n of noms) assert.ok(!rendu.includes(n.toLowerCase()), 'nom d\'origine dans ce qui est rendu');
  });

  test('relecture : bannir — IPv4 écrite en IPv6 ramenée en IPv4, IPv6 non proposée (Cerbère ne la bannit pas), serveur de noms jamais ; la confirmation dit que l\'expéditeur peut être imité et où défaire', async () => {
    nouveau();
    const o = { home: R.home, odin: [], passerelle: undefined, dns: ['198.51.100.53'], proprio: [] };
    assert.equal(normaliser('::FFFF:203.0.113.7'), PIRATE); assert.equal(normaliser('0:0:0:0:0:ffff:cb00:7107'), PIRATE);
    assert.deepEqual(adresseABannir({ src: '::ffff:203.0.113.7', dst: PC }, o), { ip: PIRATE });
    assert.match(String(refusBannir('::ffff:10.0.0.1', o)), /maison/);
    assert.match(String(refusBannir('0:0:0:0:0:0:0:1', o)), /machine elle-même/);
    assert.match(String(refusBannir('2001:db8::7', o)), /IPv6/);
    assert.match(String(refusBannir('198.51.100.53', o)), /serveur de noms/);
    const rc = join(R.home, 'resolv.conf'); writeFileSync(rc, '# essai\nnameserver 198.51.100.53\nnameserver ::FFFF:198.51.100.54\nsearch maison\n');
    assert.deepEqual(serveursNoms(rc), ['198.51.100.53', '198.51.100.54']); assert.deepEqual(serveursNoms(join(R.home, 'absent')), []);
    const a = alerteDe(PIRATE);
    const c = await valhallaPost('/api/valhalla/act', { module: 'ran', action: 'bannir', input: { alerte: a.id } }, { sessionProprio: true }) as { confirm?: string };
    assert.match(String(c.confirm), /peut être imitée/); assert.match(String(c.confirm), /Débannir/);
    const r = await valhallaPost('/api/valhalla/act', { module: 'ran', action: 'bannir', input: { alerte: a.id }, confirm: true }, { sessionProprio: true }) as { ok: boolean; text: string };
    assert.equal(r.ok, true, r.text); assert.match(r.text, /Pour le défaire : Cerbère, « Débannir »/);
  });

  test('relecture : fichiers — un morceau arrivé AVANT ceux qui le précèdent ne fait rien perdre (début = plus petit numéro TCP, même à travers 2^32)', () => {
    const corps = Buffer.alloc(3000, 0x46), rep = Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Length: ${corps.length}\r\n\r\n`), corps]);
    const seg = (b: Buffer, seq: number) => ({ at: 1, cote: 'serveur' as const, b64: b.toString('base64'), seq: seq >>> 0, vrai: b.length, octets: b.length });
    const req = { at: 1, cote: 'client' as const, b64: Buffer.from('GET /y.bin HTTP/1.1\r\nHost: a\r\n\r\n').toString('base64'), seq: 1, vrai: 33, octets: 33 };
    const o = { client: `${PC}:1`, serveur: `${WEB}:80`, paquet: 1 };
    for (const base of [100, 0xffffff00]) {
      const f = fichiersConversation([req, seg(rep.subarray(1500), base + 1500), seg(rep.subarray(0, 1500), base)], o);
      assert.equal(f.length, 1, `départ ${base}`); assert.equal(f[0].complet, true); assert.equal(f[0].nom, 'y.bin');
      assert.equal(f[0].sha256, createHash('sha256').update(corps).digest('hex'));
    }
    // Un nom qui retourne le sens de l'écriture (un « .exe » déguisé) : les caractères de retournement sont retirés.
    const piege = Buffer.from('HTTP/1.1 200 OK\r\nContent-Disposition: attachment; filename="rapport\u202efdp.exe"\r\nContent-Length: 2\r\n\r\nMZ');
    const n = fichiersConversation([req, seg(piege, 7)], o)[0].nom;
    assert.ok(!/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(n), JSON.stringify(n)); assert.match(n, /exe$/);
  });

  test('relecture : des milliers de règles « liste d\'adresses » (le jeu public) ne ralentissent pas la capture ; « Règles » ne relit pas 8 Mo à chaque ouverture', async () => {
    const lignes: string[] = [];
    for (let g = 0; g < 2000; g++) lignes.push(`alert ip [${Array.from({ length: 30 }, (_, k) => `198.51.${((g * 30 + k) >> 8) & 255}.${(g * 30 + k) & 255}`).join(',')}] any -> $HOME_NET any (msg:"groupe ${g}"; sid:${2500000 + g}; rev:1;)`);
    lignes.push('alert ip $HOME_NET any -> [203.0.113.70,203.0.113.71] any (msg:"vers un serveur de commande"; sid:2600001; rev:1;)');
    lignes.push('alert ip ![203.0.113.80] any -> $HOME_NET 9 (msg:"tout sauf une"; sid:2600002; rev:1;)');
    const l = lireRegles(lignes.join('\n'), { regles: 20_000, taille: 8 << 20 }); assert.equal(l.regles.length, 2002);
    const P = (src: string, dst: string, dport = 53) => dec(eth(ipv4(src, dst, 17, udp(5000, dport, Buffer.from('x')))));
    const dernier = `198.51.${((1999 * 30 + 29) >> 8) & 255}.${(1999 * 30 + 29) & 255}`;
    assert.deepEqual(correspond(P(dernier, PC), l.regles).map((x) => x.sid), [2501999], 'une adresse de la dernière liste');
    assert.deepEqual(correspond(P(PC, '203.0.113.71'), l.regles).map((x) => x.sid), [2600001], 'liste côté destination');
    assert.deepEqual(correspond(P(PIRATE, PC, 9), l.regles).map((x) => x.sid), [2600002], 'une négation reste regardée');
    assert.deepEqual(correspond(P('203.0.113.80', PC, 9), l.regles).map((x) => x.sid), []);
    assert.deepEqual(correspond(P(PC, dernier), l.regles).map((x) => x.sid), [], 'le sens de la règle est tenu');
    const d = P(PIRATE, PC), t0 = performance.now(); let n = 0; while (performance.now() - t0 < 300) { correspond(d, l.regles); n++; }
    const parS = Math.round(n / ((performance.now() - t0) / 1000));
    assert.ok(parS > 5000, `${parS} paquets par seconde avec 60 000 adresses`);
    nouveau(); servirJeu(); await R.v.act('ran', 'maj_regles', {});
    await R.v.act('ran', 'regles', {}); const a = currentRules(); await R.v.act('ran', 'regles', {});
    assert.equal(currentRules(), a, 'rien n\'a changé : le jeu n\'est pas relu (même liste, même index)');
  });
});
