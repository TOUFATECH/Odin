// Cerbère · essais de la relecture (lot du 01/12). Chacun échouait sans la correction qu'il garde :
// - jamais se couper soi-même : listes hostiles (réseaux larges, qui se recouvrent, qui fusionnent), adresses écrites
//   autrement, liste blanche et adresse du propriétaire d'AUJOURD'HUI au redémarrage ;
// - un pays dont les réseaux voisins se réunissent au-delà d'un /8 est bloqué en entier (avant : écarté « trop large ») ;
// - un pays hostile n'atteint jamais le pare-feu ; le texte donné au pare-feu n'a que des nombres et des mots d'Odin ;
// - un échec du pare-feu ne change rien ; deux blocages en même temps ne s'écrasent pas ;
// - le comportement par défaut est EXACTEMENT celui d'avant le lot (comparé à l'ancienne règle, recopiée ici) ;
// - un réglage qui rend Cerbère moins sévère demande l'accord ; un réseau entier en liste blanche : au propriétaire seul.
// Rien ne part sur Internet (téléchargement redirigé vers un faux serveur local) ; aucune vraie commande de pare-feu
// (lanceur d'Odin remplacé avant le démarrage, et un filet qui fait échouer l'essai si une commande partait).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Valhalla } from '../src/valhalla/service.ts';
import { allModules, setValhalla } from '../src/valhalla/odin.ts';
import { Accounts } from '../src/web/account.ts';
import { SOURCES } from '../src/valhalla/garmr/listes.ts';
import { protegesListes } from '../src/valhalla/garmr/actions-listes.ts';
import { aEcrire, ipNum, lireReseau, type Plage } from '../src/valhalla/garmr/reseaux.ts';
import { entreeBlanche, failures } from '../src/valhalla/modules/garmr.ts';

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

let srv: Server, local = '';
const reponses: Record<string, (res: ServerResponse) => void> = {};
before(async () => {
  srv = createServer((req, res) => { const f = reponses[req.url ?? '']; if (f) f(res); else { res.statusCode = 404; res.end(); } });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  local = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
});
after(() => { srv.closeAllConnections(); srv.close(); assert.deepEqual(parties, [], 'aucune vraie commande de pare-feu n\'est partie'); });
const chemin = (id: string) => new URL(SOURCES.find((x) => x.id === id)!.adresse).pathname;
const texte = (t: string) => (res: ServerResponse) => { res.setHeader('content-type', 'text/plain'); res.end(t); };
const reg = (l: Array<[string, string, number]>) => ['2|nro|20261201|10|19830705|20261201|+0000', ...l.map(([cc, a, n]) => `nro|${cc}|ipv4|${a}|${n}|20100101|allocated|x`)].join('\n');

function monde(o: { nftCode?: () => number; lent?: number } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'odin-garmr-relecture-')), ran: Array<{ c: string; input?: string }> = [];
  let horloge = Date.parse('2026-12-01T10:00:00Z');
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: { venus: {}, voice: {} } } as never).filter((m) => ['garmr', 'ran'].includes(m.id)), {
    run: async (cmd, args, op) => {
      const c = `${cmd} ${args.join(' ')}`; ran.push({ c, input: op?.input });
      if (cmd === 'sh') return { code: /command -v nft$/.test(args.join(' ')) ? 0 : 1, out: '', err: '' };
      if (c === 'nft -f -') { if (o.lent) await new Promise((r) => setTimeout(r, o.lent)); const code = o.nftCode?.() ?? 0; return { code, out: '', err: code ? 'Error: essai' : '' }; }
      return { code: 0, out: '', err: '' };
    },
    fetch: (async (u: string | URL, init?: RequestInit) => fetch(String(u).replace(/^https:\/\/[^/]+/, local), init)) as unknown as typeof fetch,
    now: () => new Date(horloge),
    notify: async () => {}, autonomy: () => 'equilibre',
  });
  setValhalla(v);
  return { v, home, ran, ctx: v.ctx('garmr'), avancer: (ms: number) => { horloge += ms; }, maintenant: () => horloge, nftF: () => ran.filter((x) => x.c === 'nft -f -'), fin: () => { setValhalla(undefined); v.stop(); rmSync(home, { recursive: true, force: true }); } };
}
/** Les plages d'un texte donné au pare-feu. */
function plagesDu(script: string): Plage[] {
  const out: Plage[] = [];
  for (const l of script.split('\n')) { const m = /^add element inet odin garmr4net \{ (.*) \}$/.exec(l); if (!m) continue; for (const e of m[1].split(', ')) { const [a, b] = e.split('-'); out.push({ a: ipNum(a)!, b: ipNum(b ?? a)! }); } }
  return out;
}
const couvre = (l: Plage[], ip: string) => { const n = ipNum(ip)!; return l.some((p) => n >= p.a && n <= p.b); };

test('Cerbère · relecture : listes hostiles — jamais la machine, la passerelle, le serveur de noms, le propriétaire, la liste blanche', () => {
  // Tout Internet en /8 (256 réseaux), plus un 0.0.0.0/0, un /1, des réseaux qui se recouvrent et des voisins qui fusionnent.
  const l: Plage[] = [];
  for (let i = 0; i < 256; i++) l.push(lireReseau(`${i}.0.0.0/8`)!);
  l.push({ a: 0, b: 4294967295 }, lireReseau('0.0.0.0/1')!, lireReseau('203.0.113.0/24')!, lireReseau('203.0.113.128/25')!);
  const o = { home: '', odin: ['198.51.100.10'], passerelle: '::ffff:198.51.100.1', dns: ['192.0.2.53'], proprio: ['::ffff:203.0.113.7'] };
  const pr = protegesListes(['::ffff:100.0.0.9', '45.0.0.0/16'], o);
  const f = aEcrire(l, pr);
  for (const ip of ['198.51.100.10', '198.51.100.1', '192.0.2.53', '203.0.113.7', '100.0.0.9', '45.0.12.34', '10.0.0.1', '127.0.0.1', '0.0.0.1', '169.254.1.1', '172.16.5.5', '100.64.0.1', '224.0.0.1', '255.255.255.255'])
    assert.ok(!couvre(f, ip), `${ip} ne doit jamais être bloquée`);
  assert.ok(couvre(f, '1.2.3.4') && couvre(f, '8.8.8.8'), 'le reste est bien bloqué');
  // Les adresses écrites autrement ne se glissent pas : refusées (zéros en tête, décimal, hexadécimal), ou lues en IPv4.
  for (const x of ['203.0.113.07', '3405803783', '0xcb.0.113.7', '203.0.113.7/33', '203.0.113.7/-1', '203.0.113.7/8/1']) assert.equal(lireReseau(x), undefined, x);
  assert.equal(entreeBlanche('::ffff:203.0.113.9'), '203.0.113.9', 'une IPv4 écrite en IPv6 est gardée en IPv4');
  assert.equal(entreeBlanche('203.0.113.07'), undefined);
});

test('Cerbère · relecture : un pays aux réseaux voisins (deux /8 qui se touchent) est bloqué en entier, réuni au pare-feu', async () => {
  const w = monde();
  try {
    reponses[chemin('pays')] = texte(reg([['US', '3.0.0.0', 16777216], ['US', '4.0.0.0', 16777216], ['US', '6.0.0.0', 65536], ['US', '6.0.1.0', 256]]));
    const t = await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' });
    assert.equal(t.ok, true, t.text); assert.doesNotMatch(t.text, /trop large/);
    const r = await w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays: 'US' });
    assert.equal(r.ok, true, r.text); assert.doesNotMatch(r.text, /trop large/);
    const s = w.nftF().at(-1)!.input ?? '';
    assert.match(s, /add element inet odin garmr4net \{ 3\.0\.0\.0-4\.255\.255\.255, 6\.0\.0\.0-6\.0\.255\.255 \}/, 'réunis au pare-feu, rien d\'écarté');
  } finally { w.fin(); }
});

test('Cerbère · relecture : un pays hostile n\'atteint jamais le pare-feu ; le texte du pare-feu n\'a que des nombres', async () => {
  const w = monde();
  try {
    reponses[chemin('pays')] = texte(reg([['FR', '203.0.113.0', 256], ['DE', '198.51.100.0', 256]]));
    await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' });
    for (const pays of ['FR; flush ruleset', 'F\u0007R', 'FRA', '', 'F', '../', 'F R', 'FR\u0000']) {
      const r = await w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays });
      assert.equal(r.ok, false, JSON.stringify(pays)); assert.match(r.text, /deux lettres/);
      assert.match(w.v.action('garmr', 'bloquer_liste')!.a.grave!({ liste: 'pays', pays }, w.ctx) ?? '', /deux lettres/);
    }
    for (const liste of ['mienne; flush ruleset', 'PAYS', '../../etc', 'autre']) assert.match((await w.v.act('garmr', 'bloquer_liste', { liste, pays: 'FR' })).text, /liste inconnue/, liste);
    assert.equal(w.nftF().length, 0, 'aucun passage au pare-feu');
    assert.equal((await w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays: 'FR' })).ok, true);
    const s = w.nftF().at(-1)!.input ?? '';
    for (const l of s.trim().split('\n')) assert.match(l, /^(add table inet odin|add set inet odin garmr4net \{ type ipv4_addr; flags interval; auto-merge; \}|add chain inet odin entree \{ type filter hook input priority -10; \}|add rule inet odin entree ip saddr @garmr4net drop|flush set inet odin garmr4net|add element inet odin garmr4net \{ [\d.\-, ]+ \})$/, l);
  } finally { w.fin(); }
});

test('Cerbère · relecture : au redémarrage, la copie gardée est re-vérifiée avec le propriétaire et la liste blanche d\'aujourd\'hui', async () => {
  const w = monde();
  try {
    reponses[chemin('pays')] = texte(reg([['FR', '203.0.113.0', 256], ['FR', '198.51.100.0', 256], ['FR', '192.0.2.0', 256]]));
    await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' });
    assert.equal((await w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays: 'FR' })).ok, true);
    assert.ok(couvre(plagesDu(w.nftF().at(-1)!.input ?? ''), '203.0.113.7'));
    // Après le blocage : il se connecte depuis une adresse de ce pays, et une autre est mise en liste blanche (à la main).
    new Accounts(w.home).open({ device: 'essai', ip: '::ffff:203.0.113.7', via: 'local' as never });
    w.ctx.saveSettings({ allow: ['198.51.100.0/24'] });
    await w.v.module('garmr')!.start!(w.ctx);
    const l = plagesDu(w.nftF().at(-1)!.input ?? '');
    assert.ok(!couvre(l, '203.0.113.7') && !couvre(l, '198.51.100.9'), 'son adresse et la liste blanche d\'aujourd\'hui ne sont pas remises');
    assert.ok(couvre(l, '192.0.2.9'), 'le reste du pays l\'est');
  } finally { w.fin(); }
});

test('Cerbère · relecture : le pare-feu refuse → rien ne change ; deux blocages en même temps ne s\'écrasent pas', async () => {
  let code = 1;
  const w = monde({ nftCode: () => code, lent: 30 });
  try {
    reponses[chemin('pays')] = texte(reg([['FR', '203.0.113.0', 256], ['DE', '198.51.100.0', 256]]));
    await w.v.act('garmr', 'telecharger_liste', { liste: 'pays' }); await w.v.act('garmr', 'ma_liste_ajouter', { entree: '192.0.2.0/24' });
    const r = await w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays: 'FR' });
    assert.equal(r.ok, false); assert.deepEqual(w.ctx.settings.bloquees ?? [], [], 'rien de noté comme bloqué');
    assert.ok(!w.ran.some((x) => /garmr4 /.test(x.c)), 'les bannissements d\'une adresse ne sont pas touchés');
    code = 0;
    const [a, b, c] = await Promise.all([w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays: 'FR' }), w.v.act('garmr', 'bloquer_liste', { liste: 'pays', pays: 'DE' }), w.v.act('garmr', 'bloquer_liste', { liste: 'mienne' })]);
    assert.ok(a.ok && b.ok && c.ok, `${a.text} | ${b.text} | ${c.text}`);
    const l = plagesDu(w.nftF().at(-1)!.input ?? '');
    assert.ok(couvre(l, '203.0.113.1') && couvre(l, '198.51.100.1') && couvre(l, '192.0.2.1'), 'le dernier passage au pare-feu contient les trois');
    assert.equal((w.ctx.settings.bloquees as unknown[]).length, 3);
  } finally { w.fin(); }
});

test('Cerbère · relecture : un réglage qui rend Cerbère moins sévère demande l\'accord ; un réseau en liste blanche est au propriétaire seul', async () => {
  const w = monde();
  try {
    const g = (i: Record<string, unknown>) => w.v.action('garmr', 'regler')!.a.grave!(i, w.ctx);
    for (const i of [{ maxretry: 100 }, { findtime: 1 }, { minutes: 1 }, { facteur: 1 }, { maxJours: 1 }, { prison: 'ssh', maxretry: 50 }, { prison: 'ssh', minutes: 1 }]) assert.match(g(i) ?? '', /moins sévère/, JSON.stringify(i));
    for (const i of [{ maxretry: 3 }, { findtime: 60 }, { minutes: 120 }, { facteur: 8 }, { maxJours: 90 }, { maxretry: 5, findtime: 10, minutes: 60 }, { prison: 'ssh', maxretry: 3 }, { prison: 'ssh', active: true }]) assert.equal(g(i), undefined, JSON.stringify(i));
    // Par une automatisation : refusé (propriétaire seul) ; rien n'a changé.
    assert.equal((await w.v.act('garmr', 'regler', { maxretry: 100 }, { auto: true })).ok, false); assert.equal(w.ctx.settings.maxretry, undefined);
    // Une adresse seule : comme avant (un membre avec son accord) ; un réseau entier : au propriétaire seul.
    assert.equal((await w.v.act('garmr', 'proteger', { ip: '203.0.113.9' }, { qui: 'member' })).ok, true);
    assert.equal((await w.v.act('garmr', 'proteger', { ip: '203.0.0.0/8' }, { qui: 'member' })).ok, false);
    assert.deepEqual(w.ctx.settings.allow, ['203.0.113.9']);
    assert.equal((await w.v.act('garmr', 'proteger', { ip: '203.0.0.0/8' })).ok, true);
  } finally { w.fin(); }
});

/** L'ancienne règle de Cerbère (avant le lot), recopiée : un total par adresse, tous motifs mêlés. */
function ancienne() {
  const seen: Record<string, number[]> = {}, hist: Record<string, number> = {}; let bans: Array<{ ip: string; until: number; count: number }> = [];
  return {
    bans: () => bans,
    pas(now: number, lignes: string) {
      bans = bans.filter((b) => b.until > now);
      const window = 10 * 60_000, max = 5;
      for (const f of failures(lignes)) seen[f.ip] = [...(seen[f.ip] ?? []).filter((t) => now - t < window), now];
      for (const [ip, ts] of Object.entries(seen)) {
        if (ts.length >= max && !bans.some((b) => b.ip === ip && b.until > now)) {
          const n = (hist[ip] ?? 0) + 1, minutes = Math.min(60 * 24 * 30, 60 * 4 ** (n - 1));
          bans = [...bans.filter((b) => b.ip !== ip), { ip, until: now + minutes * 60_000, count: n }]; hist[ip] = n; delete seen[ip];
        }
        if (!seen[ip]?.some((t) => now - t < window)) delete seen[ip];
      }
    },
  };
}

test('Cerbère · relecture : sans réglage, mêmes échecs → mêmes bannissements, mêmes durées qu\'avant le lot (SSH et courrier alternés compris)', async () => {
  // 1. L'attaquant qui alterne : 3 essais SSH et 2 au courrier en 10 minutes. Avant le lot : banni (5 au total).
  {
    const w = monde();
    try {
      const f = join(w.home, 'j.log'); writeFileSync(f, '');
      w.ctx.saveSettings({ useJournal: false, useSystemLogs: false, logs: [f] });
      appendFileSync(f, `${'Nov 11 sshd[1]: Failed password for root from 203.0.113.80 port 22 ssh2\n'.repeat(3)}${'Nov 11 postfix: SASL LOGIN authentication failed: x [203.0.113.80]\n'.repeat(2)}`);
      await w.v.module('garmr')!.watch!.run(w.ctx);
      const b = (w.ctx.settings.bans as Array<{ ip: string; until: number }> | undefined) ?? [];
      assert.deepEqual(b.map((x) => [x.ip, (x.until - w.maintenant()) / 60_000]), [['203.0.113.80', 60]], 'banni 1 h, comme avant');
    } finally { w.fin(); }
  }
  // 2. Au hasard (graine fixe) : quatre adresses, cinq genres d'échecs, l'heure qui avance ; comparé pas à pas.
  let graine = 20261201; const hasard = (n: number) => { graine = (graine * 1103515245 + 12345) % 2147483648; return Math.floor(graine / 65536) % n; };
  const genres = [(ip: string) => `Nov 11 sshd[1]: Failed password for root from ${ip} port 22 ssh2`, (ip: string) => `Nov 11 postfix: SASL LOGIN authentication failed: x [${ip}]`,
    (ip: string) => `${ip} - - [11/Nov/2026:10:00:00 +0000] "GET /prive HTTP/1.1" 401 1`, (ip: string) => `${ip} - - [11/Nov/2026:10:00:00 +0000] "POST /wp-login.php HTTP/1.1" 200 1`,
    (ip: string) => `Nov 11 sshd[2]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=${ip}`];
  const w = monde(), ref = ancienne();
  try {
    const f = join(w.home, 'j.log'); writeFileSync(f, '');
    w.ctx.saveSettings({ useJournal: false, useSystemLogs: false, logs: [f] });
    let bannis = 0, recidives = 0;
    for (let pas = 0; pas < 400; pas++) {
      w.avancer((1 + hasard(60)) * 1000 * (hasard(20) === 0 ? 120 : 1));
      const lignes: string[] = []; for (let k = hasard(6); k > 0; k--) lignes.push(genres[hasard(genres.length)](`203.0.113.${1 + hasard(4)}`));
      appendFileSync(f, lignes.map((l) => `${l}\n`).join(''));
      await w.v.module('garmr')!.watch!.run(w.ctx); ref.pas(w.maintenant(), lignes.join('\n'));
      const nouv = ((w.ctx.settings.bans as Array<{ ip: string; until: number; count: number }> | undefined) ?? []).map((b) => `${b.ip}|${b.until}|${b.count}`).sort();
      assert.deepEqual(nouv, ref.bans().map((b) => `${b.ip}|${b.until}|${b.count}`).sort(), `pas ${pas}`);
      bannis = Math.max(bannis, nouv.length); recidives = Math.max(recidives, ...ref.bans().map((b) => b.count));
    }
    assert.ok(bannis > 1 && recidives > 1, `la comparaison a vu des bannissements (${bannis}) et des récidives (${recidives})`);
  } finally { w.fin(); }
});
