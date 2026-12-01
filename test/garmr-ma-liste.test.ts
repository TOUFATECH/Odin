// Cerbère · « Ma liste » (ses réponses du 01/12 : « crée-la, une version à moi », puis « Odin + mes ajouts ») : Odin
// propose ce qu'il a vu lui-même — les récidivistes de Cerbère, les adresses prises par les pièges de Sirènes, celles des
// alertes d'Ariane —, le propriétaire décide (accepter, ajouter à la main, retirer, vider), et bloquer reste avec son
// accord à chaque fois. Rien n'est téléchargé ni envoyé : toute sortie fait échouer l'essai. Aucune vraie commande de
// pare-feu : le lanceur d'Odin est remplacé avant tout, et un filet sur les processus fait échouer l'essai si une partait.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { Accounts } from '../src/web/account.ts';
import { decode } from '../src/valhalla/ran-dissect.ts';
import { save, setRules, shutdown } from '../src/valhalla/ran.ts';
import { lireRegles, REGLES_ODIN } from '../src/valhalla/ran-regles.ts';
import { lokiDir, voirAttaquant } from '../src/valhalla/loki/attaquants.ts';
import { lireEntree, MAX_ENTREES } from '../src/valhalla/garmr/ma-liste.ts';
import { ban } from '../src/valhalla/modules/garmr.ts';

const PAREFEU = /\b(sudo|nft|iptables|ip6tables|firewall-cmd|netsh)\b/;
const parties: string[] = [];
for (const k of ['execFile', 'spawn', 'exec', 'execFileSync', 'spawnSync', 'execSync'] as const) {
  const o = (cp as unknown as Record<string, (...a: unknown[]) => unknown>)[k];
  (cp as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => {
    const ligne = [a[0], ...(Array.isArray(a[1]) ? a[1] : [])].map(String).join(' ');
    if (PAREFEU.test(ligne)) { parties.push(ligne.slice(0, 120)); throw new Error('commande de pare-feu refusée par l\'essai'); }
    return o(...a);
  };
}
syncBuiltinESMExports();
after(() => { shutdown(); assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie'); });

// Un paquet d'Internet vers un service sensible de la maison : lève une règle d'Odin (alerte d'Ariane).
const B = (...a: number[]) => Buffer.from(a);
const u16 = (n: number) => B(n >> 8, n & 255);
const ipb = (s: string) => B(...s.split('.').map(Number));
const tcp = (sp: number, dp: number) => Buffer.concat([u16(sp), u16(dp), B(0, 0, 0, 1), B(0, 0, 0, 0), B(0x50, 0x02), u16(64240), u16(0), u16(0)]);
const paquet = (src: string, dst: string) => { const t = tcp(40000, 3389), ip = Buffer.concat([B(0x45, 0), u16(20 + t.length), u16(0x1234), u16(0x4000), B(64, 6), u16(0), ipb(src), ipb(dst), t]); const f = Buffer.concat([B(0xaa, 0xbb, 0xcc, 0, 0, 1), B(0x02, 0, 0, 0, 0, 2), u16(0x0800), ip]); return Object.assign(decode(new Uint8Array(f), 1, Date.now(), f.length), { origin: 'Odin' }); };

function monde(o: { nft?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'odin-garmr-ma-liste-')), ran: Array<{ c: string; input?: string }> = [], sorties: string[] = [];
  let horloge = Date.parse('2026-12-01T10:00:00Z');
  shutdown(); setRules([]);
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: { venus: {}, voice: {} } } as never).filter((m) => ['garmr', 'ran'].includes(m.id)), {
    run: async (cmd, args, op) => { ran.push({ c: `${cmd} ${args.join(' ')}`, input: op?.input }); if (cmd === 'sh') return { code: /command -v nft$/.test(args.join(' ')) && o.nft !== false ? 0 : 1, out: '', err: '' }; return { code: 0, out: '', err: '' }; },
    fetch: (async (u: string | URL) => { sorties.push(String(u)); throw new Error('aucune sortie dans cet essai'); }) as unknown as typeof fetch,
    now: () => new Date(horloge),
    notify: async () => {}, autonomy: () => 'equilibre',
  });
  setValhalla(v);
  return { v, home, ran, sorties, ctx: v.ctx('garmr'), avancer: (ms: number) => { horloge += ms; }, nftF: () => ran.filter((x) => x.c === 'nft -f -'), fin: () => { setValhalla(undefined); v.stop(); shutdown(); rmSync(home, { recursive: true, force: true }); } };
}
type Prop = { ip: string; vues: Array<{ app: string; n: number; dernier: string; raison: string; nom: string }> };
const lire = async (w: ReturnType<typeof monde>) => (await w.v.act('garmr', 'ma_liste', {})).data as { entrees: Array<{ v: string; de: string[]; n?: number }>; propositions: Prop[]; notes: string[]; change: boolean; adresses: number; reseaux: number; franchise: string; imite: string; bloquee: unknown };

test('Ma liste : Odin propose ce qu\'il a vu (Cerbère, Sirènes, Ariane), d\'où, combien de fois, quand, pourquoi ; il ne remplit rien lui-même', async () => {
  const w = monde();
  try {
    // (a) Cerbère : un récidiviste (2 bannissements ; la raison porte un secret, masqué) ; une adresse bannie une seule fois.
    await ban(w.ctx, '203.0.113.10', 'essai SSH'); w.avancer(5 * 3_600_000); w.ctx.saveSettings({ bans: [] });
    await ban(w.ctx, '203.0.113.10', 'password Zebre-Orange-42 refusé', 'Méduse');
    await ban(w.ctx, '203.0.113.11', 'une fois');
    // (b) Sirènes : deux prises par un piège (sa liste locale d'attaquants) ; une adresse de la maison n'est jamais proposée.
    for (let i = 0; i < 2; i++) voirAttaquant(lokiDir(w.home), '198.51.100.20', { at: '2026-11-30T08:00:00.000Z', piege: 'Labyrinthe' });
    voirAttaquant(lokiDir(w.home), '10.0.0.5', { at: '2026-11-30T08:00:00.000Z', piege: 'Labyrinthe' });
    // (c) Ariane : une alerte de ses règles (paquet d'Internet vers la maison) ; la maison n'est pas proposée.
    setRules(lireRegles(REGLES_ODIN.join('\n')).regles);
    save(w.home, [paquet('203.0.113.7', '10.0.0.20')]);
    const avant = JSON.stringify(w.ctx.settings.maListe ?? null);
    const d = await lire(w);
    const par = Object.fromEntries(d.propositions.map((p) => [p.ip, p.vues]));
    assert.deepEqual(Object.keys(par).sort(), ['198.51.100.20', '203.0.113.10', '203.0.113.7'], JSON.stringify(d.propositions));
    assert.deepEqual(par['203.0.113.10'].map((x) => [x.app, x.n]), [['cerbere', 2]]);
    assert.match(par['203.0.113.10'][0].raison, /\[SECRET\]/); assert.doesNotMatch(JSON.stringify(d), /Zebre-Orange-42/, 'un secret ne va jamais à la page');
    assert.equal(par['203.0.113.10'][0].dernier, '2026-12-01T15:00:00.000Z');
    assert.deepEqual(par['198.51.100.20'].map((x) => [x.app, x.n, x.dernier, x.raison]), [['sirenes', 2, '2026-11-30T08:00:00.000Z', 'piège Labyrinthe']]);
    assert.equal(par['203.0.113.7'][0].app, 'ariane'); assert.ok(par['203.0.113.7'][0].raison.length > 0, 'la dernière raison de l\'alerte');
    assert.match(d.imite, /peut être imitée/); assert.match(d.franchise, /petite au début/); assert.match(d.franchise, /Rien n'est téléchargé/);
    // Odin ne remplit jamais la liste tout seul : ni la lecture, ni la veille, ni le démarrage.
    await w.v.module('garmr')!.watch!.run(w.ctx); await w.v.module('garmr')!.start!(w.ctx);
    assert.equal(JSON.stringify(w.ctx.settings.maListe ?? null), avant);
    assert.deepEqual(w.sorties, [], 'rien téléchargé, rien envoyé');
    // Il accepte deux propositions d'un coup ; une adresse qui n'est pas proposée n'entre pas.
    const a = await w.v.act('garmr', 'ma_liste_accepter', { adresses: '203.0.113.10, 198.51.100.20 192.0.2.99' });
    assert.equal(a.ok, true, a.text); assert.match(a.text, /2 adresses ajoutées/); assert.match(a.text, /1 n'était pas proposée/);
    const d2 = await lire(w);
    assert.deepEqual(d2.entrees.map((e) => [e.v, e.de, e.n]), [['203.0.113.10', ['cerbere'], 2], ['198.51.100.20', ['sirenes'], 2]]);
    assert.deepEqual(d2.propositions.map((p) => p.ip), ['203.0.113.7'], 'ce qui est accepté n\'est plus proposé');
  } finally { w.fin(); }
});

test('Ma liste : ajouter à la main (mêmes règles que le reste), retirer, vider (avec son accord) ; bornée', async () => {
  const w = monde();
  try {
    new Accounts(w.home).open({ device: 'essai', ip: '198.51.100.77', via: 'local' as never });
    w.ctx.saveSettings({ allow: ['192.0.2.128/25'] });
    const aj = async (e: string) => w.v.act('garmr', 'ma_liste_ajouter', { entree: e });
    assert.equal((await aj('203.0.113.0/24')).ok, true);
    assert.equal((await aj('203.0.113.77/24')).ok, false, 'le même réseau, écrit autrement : déjà là');
    assert.equal((await aj('::ffff:198.18.0.9')).ok, true, 'une IPv4 écrite en IPv6 est gardée en IPv4');
    for (const [e, raison] of [['10.0.0.0/8', /maison/], ['1.0.0.0/7', /trop large/], ['du texte', /invalide/], ['203.0.113.07', /invalide/], ['2001:db8::1', /IPv6/], ['198.51.100.0/24', /connecté/], ['192.0.2.200', /liste blanche/], ['127.0.0.1', /machine elle-même/]] as const) {
      const r = await aj(e); assert.equal(r.ok, false, e); assert.match(r.text, raison, `${e} : ${r.text}`);
    }
    assert.deepEqual((await lire(w)).entrees.map((e) => e.v), ['203.0.113.0/24', '198.18.0.9']);
    assert.deepEqual(lireEntree('203.0.113.9/32', []), { v: '203.0.113.9', p: { a: 3405803785, b: 3405803785 } });
    // Retirer : écrit d'une autre façon, retrouvé quand même.
    assert.equal((await w.v.act('garmr', 'ma_liste_retirer', { entree: '203.0.113.5/24' })).ok, true);
    assert.equal((await w.v.act('garmr', 'ma_liste_retirer', { entree: '203.0.113.0/24' })).ok, false, 'plus là');
    // Vider : grave (son accord), dit combien ; sans automatisation.
    const g = w.v.action('garmr', 'ma_liste_vider')!.a.grave!({}, w.ctx);
    assert.match(g ?? '', /vider ta liste « Ma liste » : 1 entrée retirée/);
    assert.equal((await w.v.act('garmr', 'ma_liste_vider', {}, { auto: true })).ok, false);
    assert.equal((await w.v.act('garmr', 'ma_liste_vider', {})).ok, true);
    assert.deepEqual(w.ctx.settings.maListe, []);
    assert.equal(w.v.action('garmr', 'ma_liste_vider')!.a.grave!({}, w.ctx), undefined, 'vide : pas de question pour rien');
    // Bornée en nombre d'entrées.
    w.ctx.saveSettings({ maListe: Array.from({ length: MAX_ENTREES }, (_, i) => ({ v: `198.18.${Math.floor(i / 256)}.${i % 256}`, de: ['toi'], ajoute: 1 })) });
    const plein = await aj('203.0.113.1'); assert.equal(plein.ok, false); assert.match(plein.text, /pleine/);
    // Une horloge fausse n'efface rien (aucun ménage par l'heure).
    w.avancer(-400 * 86_400_000); await w.v.module('garmr')!.watch!.run(w.ctx); w.avancer(800 * 86_400_000); await w.v.module('garmr')!.watch!.run(w.ctx);
    assert.equal((w.ctx.settings.maListe as unknown[]).length, MAX_ENTREES);
  } finally { w.fin(); }
});

test('Ma liste : propriétaire seul — automatisation, réflexe, Odin seul, membre, conversation marquée, autre appli : refusés, rien changé', async () => {
  const w = monde();
  try {
    await ban(w.ctx, '203.0.113.10', 'x'); w.ctx.saveSettings({ bans: [] }); await ban(w.ctx, '203.0.113.10', 'x');
    w.ctx.saveSettings({ maListe: [{ v: '203.0.113.50', de: ['toi'], ajoute: 1 }] });
    const corps: Array<[string, Record<string, unknown>]> = [['ma_liste', {}], ['ma_liste_accepter', { adresses: '203.0.113.10' }], ['ma_liste_ajouter', { entree: '192.0.2.0/24' }], ['ma_liste_retirer', { entree: '203.0.113.50' }], ['ma_liste_vider', {}], ['bloquer_liste', { liste: 'mienne' }], ['debloquer_liste', { liste: 'mienne' }]];
    for (const [a, i] of corps) for (const [qui, o] of [['automatisation', { auto: true }], ['réflexe', { by: 'réflexe' }], ['Odin seul', { by: 'odin' }], ['membre', { qui: 'member' }], ['conversation marquée', { marque: true }]] as const) {
      const avant = JSON.stringify(w.ctx.settings), r = await w.v.act('garmr', a, i, o as never);
      assert.equal(r.ok, false, `${a} · ${qui}`); assert.ok(!r.data, `${a} · ${qui} : aucune donnée`); assert.equal(JSON.stringify(w.ctx.settings), avant, `${a} · ${qui} : rien changé`);
    }
    for (const [a, i] of corps) { const r = await w.v.ctx('ran').call('garmr', a, i, 'essai', { interne: true }); assert.equal(r.ok, false, `${a} : une autre appli sans action de départ`); }
    assert.equal(w.nftF().length, 0);
  } finally { w.fin(); }
});

test('Ma liste : bloquée avec son accord ; changée ensuite, rien ne bouge au pare-feu sans lui (« ta liste a changé : rebloquer »)', async () => {
  const w = monde();
  try {
    for (const e of ['203.0.113.10', '198.51.100.0/24']) assert.equal((await w.v.act('garmr', 'ma_liste_ajouter', { entree: e })).ok, true);
    const g = w.v.action('garmr', 'bloquer_liste')!.a.grave!({ liste: 'mienne' }, w.ctx)!;
    assert.match(g, /bloquer au pare-feu d'Odin ta liste « Ma liste » : 1 adresse et 1 réseau, faite de ce que ton Odin a vu et de tes ajouts \(rien de téléchargé\)\. Cela protège Odin lui-même, pas les autres appareils de la maison/);
    assert.match(g, /leurs réponses sont bloquées aussi/); assert.match(g, /« Ne plus bloquer »/);
    const r = await w.v.act('garmr', 'bloquer_liste', { liste: 'mienne' }); assert.equal(r.ok, true, r.text);
    assert.equal(w.nftF().length, 1); assert.match(w.nftF()[0].input ?? '', /\{ 198\.51\.100\.0-198\.51\.100\.255, 203\.0\.113\.10 \}/);
    assert.equal((await lire(w)).change, false);
    // Il ajoute, retire, vide : le pare-feu ne bouge pas ; la page dit « ta liste a changé ».
    await w.v.act('garmr', 'ma_liste_ajouter', { entree: '192.0.2.0/24' });
    await w.v.act('garmr', 'ma_liste_retirer', { entree: '203.0.113.10' });
    assert.equal(w.nftF().length, 1, 'rien au pare-feu sans lui');
    const d = await lire(w); assert.equal(d.change, true);
    assert.match((await w.v.act('garmr', 'ma_liste', {})).text, /ta liste a changé depuis le blocage : rebloquer/);
    await w.v.module('garmr')!.start!(w.ctx); // redémarrage : la copie gardée, pas la liste changée
    assert.match(w.nftF().at(-1)!.input ?? '', /203\.0\.113\.10/); assert.doesNotMatch(w.nftF().at(-1)!.input ?? '', /192\.0\.2/);
    // Rebloquer (son accord) : la liste d'aujourd'hui.
    assert.match(w.v.action('garmr', 'bloquer_liste')!.a.grave!({ liste: 'mienne' }, w.ctx)!, /0 adresse et 2 réseaux/);
    assert.equal((await w.v.act('garmr', 'bloquer_liste', { liste: 'mienne' })).ok, true);
    assert.match(w.nftF().at(-1)!.input ?? '', /\{ 192\.0\.2\.0-192\.0\.2\.255, 198\.51\.100\.0-198\.51\.100\.255 \}/);
    assert.equal((await lire(w)).change, false);
    // Vider ne touche pas le pare-feu ; « Ne plus bloquer » l'enlève.
    const n = w.nftF().length; await w.v.act('garmr', 'ma_liste_vider', {}); assert.equal(w.nftF().length, n);
    assert.equal((await w.v.act('garmr', 'debloquer_liste', { liste: 'mienne' })).ok, true);
    assert.match(w.nftF().at(-1)!.input ?? '', /flush set inet odin garmr4net\n$/);
    // Liste vide : rien à bloquer, et c'est dit.
    assert.match((await w.v.act('garmr', 'bloquer_liste', { liste: 'mienne' })).text, /Ta liste est vide/);
  } finally { w.fin(); }
});

test('Cerbère · veille : la position dans un journal est en octets (une ligne non ASCII ne fait plus sauter les lignes suivantes)', async () => {
  const w = monde();
  try {
    const { appendFileSync, writeFileSync } = await import('node:fs'), f = join(w.home, 'journal.log');
    writeFileSync(f, 'Nov 11 application : échec à l\'ouverture — réessayé\n'.repeat(40));
    w.ctx.saveSettings({ useJournal: false, useSystemLogs: false, logs: [f] });
    await w.v.module('garmr')!.watch!.run(w.ctx);
    appendFileSync(f, 'Nov 11 sshd[1]: Failed password for root from 203.0.113.44 port 22 ssh2\n'.repeat(5));
    await w.v.module('garmr')!.watch!.run(w.ctx);
    assert.deepEqual(((w.ctx.settings.bans as Array<{ ip: string; reason: string }> | undefined) ?? []).map((b) => [b.ip, b.reason]), [['203.0.113.44', '5 échecs : SSH : mauvais mot de passe']]);
  } finally { w.fin(); }
});
