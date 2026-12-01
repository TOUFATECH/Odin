// Cerbère · bloquer une liste (réponses du propriétaire du 01/12 : « Listes dangereuses + pays », téléchargées seulement
// quand il le demande ; puis « crée-la, une version à moi » : la liste des réseaux dangereux est « Ma liste », la sienne,
// et seul le fichier des pays se télécharge). Rien ne part sur Internet : le vrai chemin de téléchargement parle à un faux serveur local (les
// adresses fixes y sont redirigées par l'essai). Aucune vraie commande de pare-feu : le lanceur d'Odin est remplacé, et
// un filet sur les processus fait échouer l'essai si une commande partait quand même.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { Accounts } from '../src/web/account.ts';
import { lireRegistres, SOURCES } from '../src/valhalla/garmr/listes.ts';
import { scriptEnsemble } from '../src/valhalla/garmr/parefeu.ts';
import { protegesListes } from '../src/valhalla/garmr/actions-listes.ts';
import { fusionner, lireReseau, trier } from '../src/valhalla/garmr/reseaux.ts';
import { ban, entreeBlanche, failures, protectedIp } from '../src/valhalla/modules/garmr.ts';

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

const REG = [
  '2|nro|20261201|10|19830705|20261201|+0000', 'nro|*|ipv4|*|5|summary',
  'nro|FR|ipv4|203.0.113.0|256|20100101|allocated|a', 'nro|FR|ipv4|198.51.100.0|128|20100101|assigned|b',
  'nro|DE|ipv4|192.0.2.0|256|20100101|allocated|c', 'nro||ipv4|198.51.100.128|128||available|', 'nro|FR|ipv6|2001:db8::|32|20100101|allocated|a',
].join('\n');

// Le faux serveur : chaque chemin rend ce que l'essai lui fait rendre.
let srv: Server, local = '';
const reponses: Record<string, (res: import('node:http').ServerResponse) => void> = {};
const demandes: Array<{ chemin: string; cookie?: string; authorization?: string }> = [];
before(async () => {
  srv = createServer((req, res) => { demandes.push({ chemin: req.url ?? '', cookie: req.headers.cookie, authorization: req.headers.authorization }); const f = reponses[req.url ?? '']; if (f) f(res); else { res.statusCode = 404; res.end(); } });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  local = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
});
after(() => { srv.closeAllConnections(); srv.close(); });
const chemin = (id: string) => new URL(SOURCES.find((x) => x.id === id)!.adresse).pathname;
const texte = (t: string) => (res: import('node:http').ServerResponse) => { res.setHeader('content-type', 'text/plain'); res.end(t); };

/** Cerbère et Ariane, avec un pare-feu nftables imité (commandes notées) et le téléchargement redirigé vers le faux serveur. */
function monde(o: { nft?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'odin-garmr-listes-')), ran: Array<{ c: string; input?: string }> = [], sorties: string[] = [];
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: { venus: {}, voice: {} } } as never).filter((m) => ['garmr', 'ran'].includes(m.id)), {
    run: async (cmd, args, op) => { ran.push({ c: `${cmd} ${args.join(' ')}`, input: op?.input }); if (cmd === 'sh') return { code: /command -v nft$/.test(args.join(' ')) && o.nft !== false ? 0 : 1, out: '', err: '' }; return { code: 0, out: '', err: '' }; },
    fetch: (async (u: string | URL, init?: RequestInit) => { sorties.push(String(u)); return fetch(String(u).replace(/^https:\/\/[^/]+/, local), init); }) as unknown as typeof fetch,
    notify: async () => {}, autonomy: () => 'equilibre',
  });
  setValhalla(v);
  return { v, home, ran, sorties, ctx: v.ctx('garmr'), nftF: () => ran.filter((x) => x.c === 'nft -f -'), fin: () => { setValhalla(undefined); v.stop(); rmSync(home, { recursive: true, force: true }); } };
}
const avecAccord = async (w: ReturnType<typeof monde>, action: string, input: Record<string, unknown>) => {
  const g = w.v.action('garmr', action)!.a.grave!(input, w.ctx); assert.ok(g, 'action grave');
  return { g, r: await w.v.act('garmr', action, input) };
};

test('Cerbère · listes : le fichier des pays se lit, ce qui n\'est pas un réseau public est écarté et compté', () => {
  // Seul le fichier des pays se télécharge (les listes publiques de réseaux dangereux sont retirées : « Ma liste » à la place).
  assert.deepEqual(SOURCES.map((x) => x.id), ['pays']);
  const t = trier(fusionner([lireReseau('203.0.113.0/24')!, lireReseau('198.51.100.0/25')!, lireReseau('10.0.0.0/8')!])); assert.equal(t.gardees.length, 2); assert.equal(t.ecartees['réseau de la maison'], 1);
  const r = lireRegistres(REG); assert.deepEqual(Object.keys(r.pays).sort(), ['DE', 'FR']); assert.equal(r.pays.FR.length, 2); assert.equal(r.lus, 3);
  // Jamais un réseau trop large, spécial, ou qui touche une adresse protégée.
  const p = (x: string) => lireReseau(x)!;
  assert.equal(trier([p('1.0.0.0/7')]).ecartees['réseau trop large (plus grand qu\'un /8)'], 1);
  for (const x of ['0.0.0.0/8', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '100.64.0.0/10', '224.0.0.0/4', '255.255.255.255/32', '172.0.0.0/8']) assert.equal(trier([p(x)]).gardees.length, 0, x);
  const pr = protegesListes(['198.51.100.0/28'], { home: '', odin: ['203.0.113.5'], passerelle: '192.0.2.1', dns: ['192.0.2.53'], proprio: ['::ffff:198.18.0.9'] });
  const t2 = trier([p('203.0.113.0/24'), p('192.0.2.0/24'), p('198.51.100.0/24'), p('198.18.0.0/16'), p('198.19.0.0/16')], pr);
  assert.deepEqual(t2.gardees, [p('198.19.0.0/16')]);
  assert.deepEqual(t2.ecartees, { 'contient la machine d\'Odin': 1, 'contient la passerelle (la box)': 1, 'contient une adresse de ta liste blanche': 1, 'contient l\'adresse d\'où tu es connecté à Odin': 1 });
});

test('Cerbère · listes : le texte du pare-feu est écrit par Odin, en un passage, à partir de nombres', () => {
  const s = scriptEnsemble([lireReseau('203.0.113.0/24')!, lireReseau('198.51.100.7')!], true);
  assert.match(s, /^add table inet odin\nadd set inet odin garmr4net \{ type ipv4_addr; flags interval; auto-merge; \}\n/);
  assert.match(s, /add rule inet odin entree ip saddr @garmr4net drop\nflush set inet odin garmr4net\nadd element inet odin garmr4net \{ 203\.0\.113\.0-203\.0\.113\.255, 198\.51\.100\.7 \}\n$/);
  assert.doesNotMatch(scriptEnsemble([], false), /add element|add rule/);
  const beaucoup = scriptEnsemble(Array.from({ length: 2500 }, (_, i) => ({ a: 3_000_000_000 + i * 4, b: 3_000_000_000 + i * 4 + 1 })), false);
  assert.equal(beaucoup.split('\n').filter((l) => l.startsWith('add element')).length, 3);
});

test('Cerbère · listes : télécharger seulement à la demande ; rien d\'Odin envoyé ; ni au démarrage, ni par la veille', async () => {
  const w = monde();
  try {
    reponses[chemin('pays')] = texte(REG);
    await w.v.module('garmr')!.start!(w.ctx); await w.v.module('garmr')!.watch!.run(w.ctx);
    assert.deepEqual(w.sorties, [], 'rien téléchargé au démarrage ni par la veille');
    const r = await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' });
    assert.equal(r.ok, true, r.text); assert.match(r.text, /3 réseaux dans 2 pays/); assert.match(r.text, /Rien n'est bloqué/);
    assert.deepEqual(w.sorties, [SOURCES[0].adresse], 'l\'adresse fixe, une fois');
    const d = demandes.at(-1)!; assert.equal(d.cookie, undefined); assert.equal(d.authorization, undefined);
    assert.equal(w.nftF().length, 0, 'télécharger ne bloque rien');
    assert.match((await w.v.act('garmr', 'telecharger_liste', { liste: 'reseaux-dangereux' })).text, /liste inconnue/, 'aucune autre source');
    // Une heure au plus souvent ; une automatisation et un réflexe : refusés.
    assert.match((await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' })).text, /une fois par heure/);
    assert.match((await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' }, { auto: true })).text, /seul le propriétaire/);
    assert.match((await w.ctx.call('garmr', 'telecharger_liste', { liste: 'pays' })).text, /seul le propriétaire/);
    assert.match((await w.v.ctx('ran').call('garmr', 'telecharger_liste', { liste: 'pays' }, 'essai', { interne: true })).text, /seul le propriétaire/, 'une autre appli sans action de départ');
    assert.equal(w.sorties.length, 1);
  } finally { w.fin(); }
});

test('Cerbère · listes : redirection, fichier trop gros, lecture trop longue, liste vide : refusés, l\'ancienne version reste', async () => {
  const w = monde(), att = SOURCES.find((x) => x.id === 'pays')!, garde = { maxOctets: att.maxOctets, delaiMs: att.delaiMs };
  try {
    const c = chemin('pays');
    reponses[c] = (res) => { res.statusCode = 302; res.setHeader('location', `${local}/ailleurs`); res.end(); };
    assert.equal((await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' })).ok, false, 'redirection refusée');
    assert.ok(!demandes.some((d) => d.chemin === '/ailleurs'), 'la redirection n\'est pas suivie');
    reponses[c] = texte(REG); assert.equal((await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' })).ok, true);
    const avant = JSON.stringify(w.ctx.settings.listes);
    const remonter = () => w.ctx.saveSettings({ listes: { pays: { ...(w.ctx.settings.listes as Record<string, { date: string }>).pays, date: '2000-01-01T00:00:00.000Z' } } });
    // Trop gros, sans taille annoncée : la lecture s'arrête au plafond.
    att.maxOctets = 1000; remonter();
    reponses[c] = (res) => { res.write('#'.repeat(800)); setTimeout(() => res.end('#'.repeat(800)), 20); };
    const gros = await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' }); assert.equal(gros.ok, false); assert.match(gros.text, /trop gros/); assert.match(gros.text, /version gardée/);
    // Une lecture qui ne finit pas : coupée au délai.
    att.maxOctets = garde.maxOctets; att.delaiMs = 300; remonter();
    reponses[c] = (res) => { res.write('# début\n'); };
    const lent = await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' }); assert.equal(lent.ok, false); assert.match(lent.text, /pas de réponse complète/);
    att.delaiMs = garde.delaiMs; remonter();
    reponses[c] = texte('nro|FR|ipv4|10.0.0.0|256|20100101|allocated|a\n');
    const vide = await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' }); assert.equal(vide.ok, false); assert.match(vide.text, /aucun réseau utilisable/);
    assert.equal(JSON.stringify((w.ctx.settings.listes as Record<string, { reseaux: number }>).pays.reseaux), '3', 'l\'ancienne version reste');
    assert.notEqual(avant, '');
  } finally { Object.assign(att, garde); w.fin(); }
});

test('Cerbère · bloquer ma liste : grave, la question dit tout, un seul passage au pare-feu, la liste blanche passe avant ; « Ne plus bloquer » défait', async () => {
  const w = monde();
  try {
    for (const e of ['203.0.113.0/24', '198.51.100.0/25']) assert.equal((await w.v.act('garmr', 'ma_liste_ajouter', { entree: e })).ok, true, e);
    // Sans l'accord : pas d'automatisation.
    assert.match((await w.v.act('garmr', 'bloquer_liste', { liste: 'mienne' }, { auto: true })).text, /seul le propriétaire|action grave/);
    assert.equal(w.nftF().length, 0);
    w.ctx.saveSettings({ allow: ['198.51.100.0/28'] });
    const { g, r } = await avecAccord(w, 'bloquer_liste', { liste: 'mienne' });
    assert.match(g, /ta liste « Ma liste » : 0 adresse et 1 réseau \(1 écarté pour te protéger\), faite de ce que ton Odin a vu et de tes ajouts/); assert.match(g, /pas les autres appareils de la maison/); assert.match(g, /Ne plus bloquer/);
    assert.equal(r.ok, true, r.text);
    assert.equal(w.nftF().length, 1, 'un seul passage');
    const script = w.nftF()[0].input ?? '';
    assert.match(script, /add element inet odin garmr4net \{ 203\.0\.113\.0-203\.0\.113\.255 \}/);
    assert.doesNotMatch(script, /198\.51\.100/, 'le réseau qui touche la liste blanche n\'entre pas');
    assert.ok(!w.ran.some((x) => /element .* garmr4 /.test(x.c)), 'les bannissements d\'une adresse ne bougent pas');
    // Une adresse protégée après coup : l'ensemble est réécrit sans elle.
    assert.equal((await w.v.act('garmr', 'proteger', { ip: '203.0.113.0/30' })).ok, true);
    assert.doesNotMatch(w.nftF().at(-1)!.input ?? '', /203\.0\.113/);
    // Ne plus bloquer : grave, l'ensemble est vidé.
    const d = await avecAccord(w, 'debloquer_liste', { liste: 'mienne' });
    assert.match(d.g, /ne plus bloquer ta liste « Ma liste » : cette entrée pourra/);
    assert.equal(d.r.ok, true, d.r.text);
    assert.match(w.nftF().at(-1)!.input ?? '', /flush set inet odin garmr4net\n$/);
    assert.deepEqual(w.ctx.settings.bloquees, []);
  } finally { w.fin(); }
});

test('Cerbère · bloquer un pays : la question dit le pays, et en toutes lettres qu\'il y est connecté ; son adresse reste permise', async () => {
  const w = monde();
  try {
    reponses[chemin('pays')] = texte(REG);
    assert.equal((await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' })).ok, true);
    new Accounts(w.home).open({ device: 'essai', ip: '198.51.100.7', via: 'local' as never });
    const { g, r } = await avecAccord(w, 'bloquer_liste', { liste: 'pays', pays: 'fr' });
    assert.match(g, /le pays France \(FR\)/); assert.match(g, /ATTENTION : tu es connecté à Odin en ce moment depuis ce pays \(198\.51\.100\.7\)/);
    assert.equal(r.ok, true, r.text);
    assert.doesNotMatch(w.nftF().at(-1)!.input ?? '', /198\.51\.100/, 'le réseau d\'où il est connecté n\'est pas bloqué');
    const gde = w.v.action('garmr', 'bloquer_liste')!.a.grave!({ liste: 'pays', pays: 'DE' }, w.ctx)!;
    assert.doesNotMatch(gde, /ATTENTION/);
    assert.match((await w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays: 'X1' })).text, /deux lettres/);
  } finally { w.fin(); }
});

test('Cerbère · listes : sans nftables (Windows, iptables seul) : « pas disponible sur cette machine », aucune commande', async () => {
  const w = monde({ nft: false });
  try {
    assert.equal((await w.v.act('garmr', 'ma_liste_ajouter', { entree: '203.0.113.0/24' })).ok, true);
    const r = await w.v.act('garmr', 'bloquer_liste', { liste: 'mienne' });
    assert.equal(r.ok, false); assert.match(r.text, /Pas disponible sur cette machine/);
    const l = await w.v.act('garmr', 'listes', {});
    assert.equal((l.data as { disponible: boolean }).disponible, false);
    assert.ok(!w.ran.some((x) => x.c.startsWith('nft')), 'aucune commande nft');
  } finally { w.fin(); }
});

test('Cerbère · au démarrage, les listes bloquées sont remises depuis la copie gardée (rien téléchargé ; ma liste changée depuis ne compte pas)', async () => {
  const w = monde();
  try {
    await w.v.act('garmr', 'ma_liste_ajouter', { entree: '203.0.113.0/24' }); await w.v.act('garmr', 'bloquer_liste', { liste: 'mienne' });
    assert.equal((await w.v.act('garmr', 'ma_liste_ajouter', { entree: '198.18.0.0/16' })).ok, true); // ajoutée après le blocage
    const n = w.sorties.length, avant = w.nftF().length;
    await w.v.module('garmr')!.start!(w.ctx);
    assert.equal(w.sorties.length, n, 'rien téléchargé');
    assert.equal(w.nftF().length, avant + 1);
    assert.match(w.nftF().at(-1)!.input ?? '', /203\.0\.113\.0-203\.0\.113\.255/); assert.doesNotMatch(w.nftF().at(-1)!.input ?? '', /198\.18/);
  } finally { w.fin(); }
});

test('Cerbère · liste blanche par réseau, prisons, récidive (×4) et chiffres par prison', async () => {
  assert.equal(entreeBlanche('203.0.113.77/24'), '203.0.113.0/24'); assert.equal(entreeBlanche('1.0.0.0/4'), undefined); assert.equal(entreeBlanche('du texte'), undefined);
  assert.ok(protectedIp('203.0.113.9', ['203.0.113.0/24'])); assert.ok(!protectedIp('203.0.114.9', ['203.0.113.0/24']));
  assert.deepEqual(failures('Nov 11 sshd[1]: Failed password for root from 203.0.113.9 port 22 ssh2\n203.0.113.8 - - [11/Nov/2026:10:00:00 +0000] "POST /wp-login.php HTTP/1.1" 200 1\nNov 11 postfix: SASL LOGIN authentication failed: x [198.51.100.3]').map((f) => f.prison), ['ssh', 'wordpress', 'mail']);
  const w = monde();
  try {
    assert.match((await w.v.act('garmr', 'bannir', { ip: '203.0.113.9' }, { by: 'réflexe' })).text, /1 h/, 'avant tout : 1 h la première fois');
    w.ctx.saveSettings({ bans: [] });
    assert.match((await ban(w.ctx, '203.0.113.9', 'essai')).text, /4 h/, 'récidive : ×4');
    w.ctx.saveSettings({ allow: ['198.51.100.0/24'] });
    assert.equal((await ban(w.ctx, '198.51.100.20', 'essai')).ok, false, 'un réseau de la liste blanche n\'est jamais banni');
    // Une prison éteinte ne bannit plus ; une autre, si.
    w.ctx.saveSettings({ prisons: { ssh: { active: false } }, maxretry: 2, useJournal: false, useSystemLogs: false });
    const { writeFileSync } = await import('node:fs'), f = join(w.home, 'journal.log');
    writeFileSync(f, `${'Nov 11 sshd[1]: Failed password for root from 203.0.113.50 port 22 ssh2\n'.repeat(3)}${'Nov 11 postfix: SASL LOGIN authentication failed: x [203.0.113.60]\n'.repeat(2)}`);
    w.ctx.saveSettings({ logs: [f] });
    await w.v.module('garmr')!.watch!.run(w.ctx);
    const b = (w.ctx.settings.bans as Array<{ ip: string; prison?: string }>).filter((x) => ['203.0.113.50', '203.0.113.60'].includes(x.ip));
    assert.deepEqual(b.map((x) => [x.ip, x.prison]), [['203.0.113.60', 'mail']]);
    const p = (await w.v.act('garmr', 'prisons', {})).data as Array<{ id: string; active: boolean; echecs: number; bannis: number; bannisMaintenant: number }>;
    const mail = p.find((x) => x.id === 'mail')!, ssh = p.find((x) => x.id === 'ssh')!;
    assert.deepEqual([mail.echecs, mail.bannis, mail.bannisMaintenant], [2, 1, 1]); assert.deepEqual([ssh.active, ssh.echecs], [false, 0]);
    // Éteindre une prison, ou la rendre moins sévère, demande l'accord (relecture) ; la rendre plus sévère, non (mais au
    // propriétaire seul). Ici le seuil commun est à 2 : 3 est moins sévère, 1 l'est plus.
    assert.match(w.v.action('garmr', 'regler')!.a.grave!({ prison: 'web', active: false }, w.ctx) ?? '', /éteindre la prison « Serveur web »/);
    assert.match(w.v.action('garmr', 'regler')!.a.grave!({ prison: 'web', maxretry: 3 }, w.ctx) ?? '', /moins sévère \(échecs avant de bannir : 2 → 3\)/);
    assert.equal(w.v.action('garmr', 'regler')!.a.grave!({ prison: 'web', maxretry: 1 }, w.ctx), undefined);
    assert.match((await w.v.act('garmr', 'regler', { maxretry: 3 }, { auto: true })).text, /seul le propriétaire/);
    assert.equal((await w.v.act('garmr', 'regler', { prison: 'web', maxretry: 0 })).ok, false);
    assert.equal((await w.v.act('garmr', 'regler', { facteur: 2, maxJours: 7 })).ok, true);
    w.ctx.saveSettings({ history: {}, bans: [] }); await ban(w.ctx, '203.0.113.70', 'x'); await ban(w.ctx, '203.0.113.70', 'x');
    assert.match((await ban(w.ctx, '203.0.113.70', 'x')).text, /4 h/, 'facteur réglé : ×2 (1 h, 2 h, 4 h)');
  } finally { w.fin(); }
  assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie');
});
