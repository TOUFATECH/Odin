// Les liens entre les applis d'Odin : chaque lien annoncé est automatique ET vérifié ici (on déclenche
// la première appli, on regarde ce que fait la seconde). Un lien ajouté à la liste sans sa vérification
// fait échouer le test : la liste ne peut pas promettre plus que le code.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveMachine } from '../src/machines/access.ts';
import test from 'node:test';
import { LINKS, USAGES, wireReflexes } from '../src/valhalla/links.ts';
import { parseTasmota, tasmotaDevices } from '../src/valhalla/modules/appareils.ts';
import { LokiEngine } from '../src/valhalla/modules/loki.ts';
import { santeText } from '../src/valhalla/modules/venus.ts';
import { allModules } from '../src/valhalla/odin.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { useEngine } from '../src/valhalla/modules/naglfar.ts';
import { rythme } from '../src/valhalla/modules/hlin.ts';
import { fakeEngine } from './helpers.ts';
import { attendreHel } from '../src/valhalla/modules/hel.ts';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { buildPacket, DhcpServer, MSG, parsePacket } from '../src/valhalla/vidarr/dhcp.ts';
import { fakeLivebox } from './fake-livebox.ts';
import { analyserFichier, magOf, nouvelAppareil, verifierAdresse } from '../src/valhalla/modules/pegase.ts';
import { depotDe, type Ordre } from '../src/valhalla/agora/store.ts';
import { agoraRoute } from '../src/web/agora-api.ts';
import { emettre } from '../src/valhalla/sso/oidc.ts';
import { client as clientSso, personnes as gensPersona } from '../src/valhalla/sso/etat.ts';
const LIVEBOX = fakeLivebox();

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const DOCKER = [{ ID: 'abc', Names: 'web', Image: 'nginx', State: 'exited', Status: 'Exited (137) 5 seconds ago', Ports: '', Labels: '' }].map((x) => JSON.stringify(x)).join('\n');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => unknown, ms = 3000): Promise<boolean> { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await wait(20); } }

interface World { v: Valhalla; home: string; ran: string[]; sent: string[]; fetched: Array<{ url: string; body?: string }>; acts: Array<{ module: string; action: string; ok: boolean; by: string }>; events: Array<{ module: string; type: string; data: Record<string, unknown> }>; level: (l: 'prudent' | 'equilibre' | 'autonome' | 'breaker') => void; end(): void }
function world(): World {
  const home = mkdtempSync(join(tmpdir(), 'odin-liens-')), ran: string[] = [], sent: string[] = [], fetched: World['fetched'] = [], acts: World['acts'] = [], events: World['events'] = [];
  const saved = { SINDRI_PASSWORD: process.env.SINDRI_PASSWORD, BRISINGAMEN_KEY: process.env.BRISINGAMEN_KEY, HA_TOKEN: process.env.HA_TOKEN, MQTT_PASSWORD: process.env.MQTT_PASSWORD };
  Object.assign(process.env, { SINDRI_PASSWORD: 'mot-de-passe-de-test', BRISINGAMEN_KEY: 'ab'.repeat(32), HA_TOKEN: 'jeton-ha-de-test', MQTT_PASSWORD: 'relais-de-test' });
  let lvl: 'prudent' | 'equilibre' | 'autonome' | 'breaker' = 'equilibre';
  const fakeFetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input); fetched.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
    if (/^http:\/\/box\.test\//.test(url)) { const r = LIVEBOX.handle(url, init); if (r) return r; }
    if (/pirate\.exemple\/bot\.sh/.test(url)) return new Response(EICAR, { status: 200 });
    // Pégase publié (lien Agora → Pégase) : la liste des versions et son AppImage.
    if (url === 'https://api.github.com/repos/TOUFATECH/Odin/releases?per_page=15') return Response.json([{ tag_name: 'v0.2.0', assets: [{ name: 'Pegase-0.2.0.AppImage', browser_download_url: 'https://github.com/TOUFATECH/Odin/releases/download/v0.2.0/Pegase-0.2.0.AppImage', size: 21 }] }]);
    if (url === 'https://github.com/TOUFATECH/Odin/releases/download/v0.2.0/Pegase-0.2.0.AppImage') return new Response('pegase-appimage-essai', { status: 200 });
    if (url === 'https://api.github.com/repos/odin-test/piege/releases/latest') return Response.json({ tag_name: 'v1.0', html_url: 'h', assets: [{ name: 'piege-1.0.exe', browser_download_url: 'https://github.com/odin-test/piege/releases/download/v1.0/piege-1.0.exe', size: EICAR.length }] });
    if (url === 'https://github.com/odin-test/piege/releases/download/v1.0/piege-1.0.exe') return new Response(EICAR, { status: 200 });
    if (/boot\.ipxe\.org|ipxe\/wimboot/.test(url)) return new Response(EICAR, { status: 200 });
    if (/firehol_level1|feodotracker/.test(url)) return new Response('203.0.113.66\n198.51.100.0/24\n', { status: 200 });
    if (/\/api\/states/.test(url)) return Response.json([{ entity_id: 'media_player.salon', state: 'idle', attributes: { friendly_name: 'Enceinte salon' } }, { entity_id: 'tts.demo', state: 'unknown', attributes: {} }]);
    if (/\/api\/services\//.test(url)) return Response.json([]);
    if (/\/cm\?cmnd=/.test(url)) return Response.json({ ok: true });
    // Une fausse API Cloudflare (Bifröst) : zones, DNS, règles et santé du tunnel.
    if (/^http:\/\/cf\.test\//.test(url)) {
      const u = new URL(url), m = init?.method ?? 'GET', ok = (result: unknown) => Response.json({ success: true, result });
      if (u.pathname === '/zones') return ok(u.searchParams.get('name') === 'exemple.fr' ? [{ id: 'z1', name: 'exemple.fr', account: { id: 'acc' } }] : []);
      if (u.pathname === '/zones/z1/dns_records') return ok(m === 'POST' ? { id: 'r1' } : []);
      if (/\/configurations$/.test(u.pathname)) return ok(m === 'PUT' ? {} : { config: { ingress: [] } });
      if (u.pathname === '/accounts/acc/cfd_tunnel/t1') return ok({ status: 'down', connections: [] });
    }
    throw new Error('réseau coupé par le test');
  }) as unknown as typeof fetch;
  useEngine(() => fakeEngine(String(DOCKER).split('\n').filter(Boolean).map((l) => JSON.parse(l)), (c) => { ran.push(c); }));
  const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: { venus: { url: 'http://venus.test:8096' }, voice: {} } } as never), {
    run: async (cmd, args) => { ran.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: /command -v/.test(args.join(' ')) ? '/usr/bin/x' : /^(docker|podman)$/.test(cmd) && args[0] === 'ps' ? DOCKER : cmd === 'ss' ? 'tcp   0 0 192.168.1.20:51000 203.0.113.66:4444 users:(("mineur",pid=4242,fd=3))\n' : '', err: '' }; },
    fetch: fakeFetch, notify: async (t) => { sent.push(t); }, autonomy: () => lvl,
  });
  v.events.on('action', (a: World['acts'][number]) => acts.push(a)); v.events.on('event', (e: World['events'][number]) => events.push(e));
  const unwire = wireReflexes(v, { retryMs: 30 });
  return { v, home, ran, sent, fetched, acts, events, level: (l) => { lvl = l; }, end: () => { unwire(); v.stop(); for (const [k, val] of Object.entries(saved)) { if (val === undefined) delete process.env[k]; else process.env[k] = val; } rmSync(home, { recursive: true, force: true }); } };
}
const did = (w: World, module: string, action: string) => w.acts.some((a) => a.module === module && a.action === action);
const skuldWatch = async (w: World) => { const m = w.v.module('skuld')!; await m.watch!.run(w.v.ctx('skuld')); };

/** Une vérification par lien : « de>vers ». */
const CHECKS: Record<string, (w: World) => Promise<void>> = {
  'loki>garmr': async (w) => {
    new LokiEngine(w.v.ctx('loki')).record({ trap: 'narfi', ip: '203.0.113.9', port: 22, kind: 'identifiants', detail: 'root / 123456' });
    assert.ok(await until(() => w.ran.some((c) => /^nft add element inet odin garmr4 \{ 203\.0\.113\.9 timeout 86400s \}/.test(c))), 'le pirate est banni 24 h au pare-feu');
    const m = w.v.manips()[0];
    assert.equal(m.by, 'réflexe'); assert.equal(m.undo?.action, 'debannir', 'manip annulable');
    w.ran.length = 0;
    new LokiEngine(w.v.ctx('loki')).record({ trap: 'narfi', ip: '192.168.1.50', port: 22, kind: 'identifiants', detail: 'root / 123456' }); await wait(60);
    assert.ok(!w.ran.some((c) => /192\.168\.1\.50/.test(c)), 'une adresse du réseau local n\'est jamais bannie');
  },
  'loki>ullr': async (w) => {
    await new LokiEngine(w.v.ctx('loki')).capture('narfi', '203.0.113.9', 'http://pirate.exemple/bot.sh');
    const a = w.v.alerts({ module: 'loki' }).find((x) => /capturé/.test(x.title));
    assert.match(a?.detail ?? '', /jamais exécuté[\s\S]*Asclépios : ⚠ Test antivirus EICAR/, 'le verdict d\'Asclépios part avec l\'alerte');
  },
  'geri>garmr': async (w) => {
    await w.v.module('geri')!.watch!.run(w.v.ctx('geri')); // les listes publiques sont chargées, puis les connexions en cours sont comparées
    assert.ok(w.v.alerts({ module: 'geri' }).some((a) => a.level === 'critique' && /mineur parle à une adresse malveillante/.test(a.title)));
    assert.ok(w.ran.some((c) => /^nft add element inet odin garmr4 \{ 203\.0\.113\.66 timeout 86400s \}/.test(c)), 'l\'adresse malveillante est bannie 24 h');
  },
  'skogul>ullr': async (w) => {
    w.v.ctx('skogul').emit('suspect', { règle: 'mineur', pid: process.pid, détail: 'test' });
    assert.ok(await until(() => did(w, 'ullr', 'fichier')), 'le programme du processus suspect est analysé par Asclépios');
    w.v.ctx('eir').emit('mesure', { cpu: 99, mem: 40, disque: 30 });
    assert.ok(await until(() => ((w.v.ctx('ullr').settings.incidents as Array<{ kind: string }> | undefined) ?? [])[0]?.kind === 'programme suspect'), 'et le signal rejoint les incidents');
  },
  'himinbjorg>midgard': async (w) => {
    w.v.ctx('midgard').saveSettings({ scenes: [{ name: 'Alerte intrusion', steps: [] }] });
    w.v.ctx('himinbjorg').emit('mouvement', { caméra: 'Entrée', part: 12, surveillé: true });
    assert.ok(await until(() => w.events.some((e) => e.module === 'midgard' && e.type === 'scene' && e.data['scène'] === 'Alerte intrusion')), 'la scène « Alerte intrusion » est lancée');
    w.events.length = 0;
    w.v.ctx('himinbjorg').emit('mouvement', { caméra: 'Entrée', part: 12, surveillé: false }); await wait(60);
    assert.ok(!w.events.some((e) => e.module === 'midgard'), 'hors des heures surveillées : rien');
  },
  'appareils>midgard': async (w) => {
    // Port libre pris au hasard : un autre fichier de tests peut avoir son relais en marche au même moment
    w.v.ctx('appareils').saveSettings({ port: 0, devices: { l1: { id: 'l1', name: 'Lampe salon', kind: 'light', room: 'Salon', network: 'MQTT', state: 'ON', stateTopic: 'a/b', commandTopic: 'a/c' } } });
    await w.v.module('appareils')!.start?.(w.v.ctx('appareils'));
    try { assert.match((await w.v.act('midgard', 'maison')).text, /Salon : .*Lampe salon ON/, 'l\'appareil et son état sont dans le tableau de bord de la maison'); }
    finally { w.v.module('appareils')!.stop?.(); }
  },
  'brokkr>appareils': async (w) => {
    await w.v.act('brokkr', 'brancher', { ip: '192.168.1.60', odin: '192.168.1.20' });
    const cmd = decodeURIComponent(w.fetched.find((f) => /192\.168\.1\.60\/cm\?cmnd=/.test(f.url))?.url ?? '');
    assert.match(cmd, /Backlog MqttHost 192\.168\.1\.20; MqttPort 1883; MqttUser odin; MqttPassword relais-de-test; SetOption19 0/, 'le module reçoit l\'adresse et le mot de passe du relais d\'Odin');
    // Son annonce (format Tasmota) est comprise par Appareils.
    const d = tasmotaDevices(parseTasmota(JSON.stringify({ ip: '192.168.1.60', dn: 'Prise bureau', fn: ['Prise bureau'], hn: 'prise', mac: 'AABBCCDDEEFF', md: 'Sonoff', t: 'prise_bureau', ft: '%prefix%/%topic%/', tp: ['cmnd', 'stat', 'tele'], rl: [1], ofln: 'Offline', onln: 'Online', state: ['OFF', 'ON', 'TOGGLE', 'HOLD'] }))!);
    assert.equal(d[0]?.name, 'Prise bureau'); assert.equal(d[0]?.kind, 'prise');
  },
  'frigg>runes': async (w) => {
    await w.v.act('frigg', 'prestation', { nom: 'Coupe', minutes: 30 });
    await w.v.act('frigg', 'horaires', { horaires: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'].map((d) => `${d} 08:00-18:00`).join('\n') });
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const r = await w.v.act('frigg', 'reserver', { service: 'Coupe', jour: day, heure: '10:00', nom: 'Ali Madi', contact: '0639123456' });
    assert.equal(r.ok, true, r.text);
    assert.ok(await until(() => did(w, 'runes', 'client')), 'la fiche client est créée par réflexe');
    assert.match((await w.v.act('saga', 'chercher', { q: 'Ali Madi' })).text, /Ali Madi/, 'la fiche est dans le Cerveau (base Clients)');
    await w.v.act('frigg', 'reserver', { service: 'Coupe', jour: day, heure: '11:00', nom: 'Ali Madi', contact: '0639123456' });
    assert.ok(await until(() => w.acts.filter((a) => a.module === 'runes' && a.action === 'client' && a.ok).length === 2), 'deuxième visite : la fiche est mise à jour, pas doublée');
  },
  'gjoll>brisingamen': async (w) => {
    const r = await w.v.act('gjoll', 'ajouter', { nom: 'Téléphone de Sara' });
    assert.match(r.text, /Sa configuration est rangée dans le coffre/, r.text);
    assert.match((await w.v.act('brisingamen', 'chercher', { q: 'VPN Téléphone' })).text, /VPN Téléphone de Sara/);
    assert.equal(JSON.stringify(w.v.manips({ limit: 50 })).includes('PrivateKey'), false, 'la clé privée n\'est jamais recopiée dans le journal des manips');
  },
  'bragi>freyja': async (w) => {
    const r = await w.v.act('bragi', 'ordre', { texte: 'mets Inception sur la télé' });
    assert.match(r.text, /🎙 « mets Inception sur la télé »\nVénus · /, r.text);
    assert.ok(did(w, 'freyja', 'regarder'), 'Vénus reçoit l\'ordre de lancer le titre');
    const g = await w.v.act('bragi', 'ordre', { texte: 'supprime le conteneur web' });
    assert.equal(g.ok, false); assert.match(g.text, /action grave/i, 'une action grave ne part jamais d\'un ordre à la voix');
    assert.ok(!w.ran.some((c) => /docker rm/.test(c)));
  },
  'midgard>freyja': async (w) => {
    await w.v.act('midgard', 'creer_scene', { nom: 'Film', etapes: 'freyja.regarder = Inception\nnaglfar.supprimer = web' });
    const r = await w.v.act('midgard', 'scene', { scene: 'Film' });
    assert.ok(did(w, 'freyja', 'regarder'), 'la scène lance le titre sur Vénus');
    assert.match(r.text, /✗ naglfar\.supprimer : action grave : elle ne part pas d'une scène/, 'une action grave ne part jamais d\'une scène');
    assert.ok(!w.ran.some((c) => /docker rm/.test(c)));
  },
  'kvasir>runes': async (w) => {
    await w.v.ctx('kvasir').call('runes', 'evolution', { titre: 'nocodb/nocodb 0.300.0', appli: 'Papyrus', lien: 'https://github.com/nocodb/nocodb/releases/tag/0.300.0', resume: 'Nouvelle vue calendrier.' });
    assert.match((await w.v.act('runes', 'bases')).text, /Évolutions/, 'la base « Évolutions » reçoit la fiche');
    assert.match((await w.v.act('saga', 'chercher', { q: 'nocodb 0.300.0' })).text, /nocodb/);
  },
  'sindri>ymir': async (w) => {
    const src = join(w.home, 'a-sauver'); mkdirSync(src, { recursive: true }); writeFileSync(join(src, 'note.txt'), 'bonjour');
    await w.v.act('sindri', 'creer', { nom: 'Serveur', dossiers: src, depot: join(w.home, 'depot') });
    assert.match((await w.v.act('sindri', 'machines', { plan: 'Serveur', vms: '101, 102' })).text, /instantané des machines 101, 102/);
    const r = await w.v.act('sindri', 'sauvegarder', { plan: 'Serveur' });
    assert.match(r.text, /💾 Serveur : 1 fichiers[\s\S]*Instantanés des machines virtuelles/, r.text);
    assert.equal(w.acts.filter((a) => a.module === 'ymir' && a.action === 'instantane').length, 2, 'Hydre est appelé pour chaque machine avant la sauvegarde');
  },
  // ---- Soins : ce qu'Odin répare tout seul
  'naglfar>urdr': async (w) => {
    const { envFor, needsDb } = await import('../src/valhalla/urdr/serveur.ts');
    const lancer = w.v.action('naglfar', 'lancer')!.a;
    assert.match(lancer.grave!({ image: 'n8nio/n8n:1.120' })!, /avec sa base dans la base de données d'Odin/, 'une appli qui a besoin d\'une base la reçoit d\'office');
    assert.doesNotMatch(lancer.grave!({ image: 'nginx' })!, /base/, 'les autres : pas de base');
    assert.doesNotMatch(lancer.grave!({ image: 'n8nio/n8n', base: 'aucune' })!, /base/, 'sauf si tu dis « aucune »');
    assert.ok(needsDb('vaultwarden/server') && w.v.action('ymir', 'installer_docker')!.a.params!.some((p) => p.key === 'base'), 'Hydre aussi');
    const env = envFor('n8nio/n8n', { host: 'odin-pg', ip: '10.89.0.250', port: 5432, database: 'app_n8n', user: 'app_n8n', password: 'x', url: 'postgresql://app_n8n:x@odin-pg:5432/app_n8n' });
    assert.equal(env.DB_TYPE, 'postgresdb'); assert.equal(env.DB_POSTGRESDB_HOST, 'odin-pg'); assert.ok(!Object.keys(env).some((k) => /SQLITE/i.test(k)), 'jamais de fichier SQLite');
  },
  'urdr>brisingamen': async (w) => {
    const r = await w.v.act('urdr', 'relier', { nom: 'Boutique', type: 'mysql', hote: '192.168.1.30', port: 3306, utilisateur: 'shop', mot_de_passe: 'secret-de-test', base: 'shop' });
    assert.match(r.text, /Mot de passe rangé dans le coffre/); assert.ok(did(w, 'brisingamen', 'ajouter'), 'coffre appelé');
    assert.doesNotMatch(JSON.stringify(await w.v.act('urdr', 'bases')), /secret-de-test/, 'jamais affiché');
  },
  'urdr>skuld': async (w) => {
    // Une base hébergée par Odin (fausse base en mémoire, fausse archive pg_dump) : zéro SQLite.
    const { saveBases, useOpener } = await import('../src/valhalla/urdr/bases.ts'); const { useTools } = await import('../src/valhalla/modules/skuld.ts'); const { FakeDriver } = await import('./fake-driver.ts');
    saveBases(w.home, [{ id: 'notes', nom: 'Notes', type: 'postgres', utilisateur: 'app_notes', base: 'app_notes', conteneur: 'odin-pg', ajoutee: new Date().toISOString() }]);
    const d = new FakeDriver({ n: { columns: [{ name: 'id', type: 'int8', nullable: false, pk: true }, { name: 't', type: 'text', nullable: true, pk: false }], rows: [{ id: '1', t: 'a' }, { id: '2', t: 'b' }] } });
    useOpener(() => d); useTools(() => ({ has: async () => false, inContainer: async () => ({ cmd: 'sh', args: ['-c', 'printf PGDMP-archive-de-test'], env: {} }) }));
    try {
      const r = await w.v.act('urdr', 'sql', { base: 'notes', requete: "delete from n where t = 'a'" });
      assert.match(r.text, /sauvegarde faite juste avant/); assert.equal(readdirSync(join(w.home, 'valhalla', 'skuld', 'archives', 'notes')).length, 1);
      assert.deepEqual(d.sqls.at(-1), { text: "delete from n where t = 'a'", write: true });
    } finally { useOpener(undefined); useTools(); }
  },
  'skuld>forseti': async (w) => {
    await w.v.act('urdr', 'relier', { nom: 'Compta', type: 'mysql', hote: '127.0.0.1', port: 3306, utilisateur: 'c', base: 'compta' });
    await w.v.act('skuld', 'plan', { base: 'compta', toutes: 'heure' });
    await skuldWatch(w);
    assert.ok(w.v.alerts({ module: 'skuld' }).some((a) => /Sauvegarde de Compta ratée/.test(a.title) && a.fix?.action === 'sauvegarder'), 'alerte avec « Réessayer »');
  },
  'svalinn>brisingamen': async (w) => {
    const r = await w.v.act('svalinn', 'relier_box', { adresse: 'box.test', marque: 'livebox', utilisateur: 'admin', mot_de_passe: 'mot-de-passe-box' });
    assert.match(r.text, /mot de passe rangé dans le coffre/); assert.ok(did(w, 'brisingamen', 'ajouter'), 'coffre appelé');
    assert.match((await w.v.act('brisingamen', 'chercher', { q: 'Box internet' })).text, /Box internet \(Zéphyr\)/);
  },
  'svalinn>forseti': async (w) => {
    await w.v.act('svalinn', 'relier_box', { adresse: 'box.test', marque: 'livebox', utilisateur: 'admin', mot_de_passe: 'mot-de-passe-box' });
    await w.v.act('svalinn', 'etat');
    assert.ok(w.v.alerts({ module: 'svalinn' }).some((a) => /Wi-Fi : WPS activé/.test(a.title)), 'alerte dans le fil commun');
  },
  'rodd>bragi': async (w) => {
    await w.v.act('rodd', 'ajouter_mot', { mot: 'Hringhorni', entendus: 'ring horni, ringorni' });
    const { applyMots, mots } = await import('../src/voice/mots.ts');
    assert.equal(applyMots('démarre ring horni et le reste', mots(w.home)), 'démarre Hringhorni et le reste', 'la voix d\'Odin lit les mêmes mots');
    const r = await w.v.act('rodd', 'dicter', { texte: 'lance ringorni', mode: 'tel quel' }); assert.equal(r.text, 'lance Hringhorni');
  },
  'volva>bragi': async () => {
    // Un faux serveur Piper réglé comme voix : il ne doit plus rien recevoir (modèle d'autrui, retiré le 17/11/2026).
    const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt '), Buffer.alloc(40)]), dit: string[] = [];
    const srv = createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { if (req.method === 'POST' && req.url === '/synthesize') { dit.push((JSON.parse(b) as { text: string }).text); res.end(wav); } else { res.writeHead(404); res.end(); } }); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const home = mkdtempSync(join(tmpdir(), 'odin-liens-voix-')), { DEFAULT_CONFIG } = await import('../src/config.ts');
    const voice = { ...DEFAULT_CONFIG.voice, localOnly: false, gender: 'femme', tts: { ...DEFAULT_CONFIG.voice.tts, provider: 'piper', baseUrl: `http://127.0.0.1:${(srv.address() as { port: number }).port}` } };
    const v = new Valhalla(home, allModules({ paths: { home, workspace: home }, cfg: { venus: { url: '' }, voice, profiles: DEFAULT_CONFIG.profiles } } as never), {}), faits: string[] = [];
    v.events.on('action', (a: { module: string; action: string }) => faits.push(`${a.module}.${a.action}`));
    try {
      const vide = await v.act('volva', 'ecouter', {}); assert.equal(vide.ok, false); assert.match(vide.text, /aucune recherche à lire/);
      writeFileSync(join(v.ctx('volva').dir, 'historique.json'), JSON.stringify([{ id: 'abc123', at: 1, q: 'Quel est le chef-lieu de Mayotte ?', focus: 'tout', answer: '**Mamoudzou** est le chef-lieu de Mayotte [1].', sources: [], engines: [], followups: [], apps: [], ai: false, errors: [] }]));
      const r = await v.act('volva', 'ecouter', {});
      assert.equal(r.ok, false); assert.match(r.text, /pas encore entraîné/); assert.equal(r.fichiers, undefined, 'aucun son fabriqué');
      assert.deepEqual(dit, [], 'le serveur Piper n\'a rien reçu');
      assert.equal(v.module('volva')!.retrait!(v.ctx('volva'), '../réglages.json'), undefined, 'rien d\'autre ne sort par là');
      const u = (await v.order('lis la dernière recherche')).understood as { kind: string; module?: string; action?: string } | undefined;
      assert.deepEqual([u?.kind, u?.module, u?.action], ['action', 'volva', 'ecouter'], '« lis la dernière recherche » arrive chez Pythie, sans IA');
    } finally { v.stop(); await new Promise((r) => srv.close(r)); rmSync(home, { recursive: true, force: true }); }
  },
  'naglfar>naglfar': async (w) => {
    w.level('prudent');
    w.v.ctx('naglfar').emit('conteneur_arrete', { conteneur: 'api' }); await wait(60);
    assert.ok(!w.ran.some((c) => /odin start api/.test(c)), 'niveau « Me demander » : Odin ne touche à rien');
    assert.ok(w.v.alerts({ module: 'naglfar' }).some((a) => /Je peux réparer : démarre le conteneur api/.test(a.title)), 'il propose seulement');
    w.level('equilibre');
    w.v.ctx('naglfar').emit('conteneur_arrete', { conteneur: 'web' });
    assert.ok(await until(() => w.ran.some((c) => /^odin start web/.test(c))), 'le conteneur arrêté tout seul est relancé');
    const m = w.v.manips()[0];
    assert.equal(m.by, 'odin'); assert.equal(m.state, 'à décider'); assert.match(m.why ?? '', /s'est arrêté tout seul/);
    assert.match(w.sent.at(-1) ?? '', new RegExp(`Manip faite de moi-même : Arche · Démarrer.*« garde ${m.id} » ou « annule ${m.id} »`));
    const n = w.ran.filter((c) => /odin start web/.test(c)).length;
    w.v.ctx('naglfar').emit('conteneur_arrete', { conteneur: 'web' }); await wait(60);
    assert.equal(w.ran.filter((c) => /odin start web/.test(c)).length, n, 'pas de boucle : une relance par heure au plus');
    assert.match((await w.v.decide(m.id, false)).text, /↩ Annulé : Arche · Démarrer \(conteneur arrêté\)/);
    assert.ok(w.ran.some((c) => /^odin stop web/.test(c)), '« annule » : le conteneur est arrêté de nouveau');
  },
  'ymir>ymir': async (w) => {
    w.v.ctx('ymir').emit('vm_arretee', { vmid: 101, nom: 'serveur-web' });
    assert.ok(await until(() => did(w, 'ymir', 'demarrer')), 'la machine virtuelle arrêtée toute seule est relancée');
  },
  'sindri>sindri': async (w) => {
    w.v.ctx('sindri').emit('sauvegarde_echec', { plan: 'Serveur', erreur: 'disque absent' });
    assert.ok(await until(() => did(w, 'sindri', 'sauvegarder')), 'la sauvegarde échouée est relancée une fois');
    const n = w.acts.filter((a) => a.module === 'sindri' && a.action === 'sauvegarder').length;
    w.v.ctx('sindri').emit('sauvegarde_echec', { plan: 'Serveur', erreur: 'disque absent' }); await wait(120);
    assert.equal(w.acts.filter((a) => a.module === 'sindri' && a.action === 'sauvegarder').length, n, 'une seule relance : pas de boucle');
  },
};
/**
 * Liens vers Asclépios : le signal de chaque appli rejoint les incidents. Seul, il ne dit rien ; recoupé avec
 * celui d'une autre appli, il ouvre un incident où l'appli est citée.
 */
/** Sphinx démarré pour l'essai : une liste « menaces » écrite à la main (pas de réseau), sur un port libre. */
async function dnsUp(w: World): Promise<number> {
  const dir = join(w.v.ctx('vidarr').dir, 'listes'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'menaces.txt'), '0.0.0.0 c2.virus.example\n');
  w.v.ctx('vidarr').saveSettings({ lists: [{ id: 'menaces', name: 'Sites dangereux', url: 'https://exemple.invalid/l.txt', kind: 'menace', enabled: true }], dns: { upstreams: ['udp://127.0.0.1:9'], fallback: [], rateLimit: 5 } });
  const r = await w.v.act('vidarr', 'demarrer', { port: 0 }); assert.match(r.text, /répond sur le port/, r.text);
  return Number(/port (\d+)/.exec(r.text)![1]);
}
async function dnsAsk(port: number, name: string): Promise<void> {
  const { query } = await import('../src/valhalla/vidarr/wire.ts'); const dgram = await import('node:dgram');
  await new Promise<void>((ok) => { const c = dgram.createSocket('udp4'); const t = setTimeout(() => { c.close(); ok(); }, 300); c.on('message', () => { clearTimeout(t); c.close(); ok(); }); c.send(query(name, 1), port, '127.0.0.1'); });
}
/**
 * Une rafale envoyée d'un bloc : une seule prise, toutes les questions écrites dans le même tour, puis on attend les
 * réponses (ou 300 ms de silence). Sous une machine chargée, des envois l'un après l'autre (une prise chacun) s'étalent
 * sur plus d'une seconde et la limite par seconde ne se déclenche plus : la rafale, elle, arrive d'un coup.
 */
async function dnsRafale(port: number, names: string[]): Promise<void> {
  const { query } = await import('../src/valhalla/vidarr/wire.ts'); const dgram = await import('node:dgram');
  const paquets = names.map((n) => query(n, 1));
  await new Promise<void>((ok) => {
    const c = dgram.createSocket('udp4'); let t = setTimeout(() => { c.close(); ok(); }, 300);
    c.on('message', () => { clearTimeout(t); t = setTimeout(() => { c.close(); ok(); }, 300); });
    for (const p of paquets) c.send(p, port, '127.0.0.1');
  });
}
CHECKS['gjoll>vidarr'] = async (w) => {
  const r = await w.v.act('gjoll', 'ajouter', { nom: 'Téléphone de Sara', dns_odin: true });
  assert.match(r.text, /Il passe par le DNS d'Odin \(Sphinx\)/, r.text);
  const clients = (w.v.ctx('vidarr').settings.dns as { clients: Array<{ name: string; ids: string[] }> }).clients;
  assert.deepEqual(clients.map((c) => [c.name, c.ids]), [['VPN · Téléphone de Sara', ['10.8.0.2']]]);
};
CHECKS['vidarr>forseti'] = async (w) => {
  const port = await dnsUp(w);
  try {
    await dnsAsk(port, 'c2.virus.example');
    assert.ok(await until(() => w.v.alerts({ module: 'vidarr' }).some((a) => /a voulu joindre un site dangereux/.test(a.title) && a.level === 'haute')), 'alerte haute dans le fil commun');
    await dnsRafale(port, Array.from({ length: 12 }, (_x, i) => `n${i}.exemple.fr`));
    assert.ok(await until(() => w.v.alerts({ module: 'vidarr' }).some((a) => /inonde le DNS/.test(a.title))), 'machine qui inonde : signalée');
    // Internet coupé (le serveur amont de l'essai ne répond jamais) : la surveillance le voit dans les réponses.
    await wait(1200);
    for (let i = 0; i < 12; i++) await dnsAsk(port, `p${i}.exemple.fr`);
    await wait(2500); await w.v.module('vidarr')!.watch!.run(w.v.ctx('vidarr'));
    assert.ok(w.v.alerts({ module: 'vidarr' }).some((a) => /n'arrive plus à joindre Internet/.test(a.title) && a.level === 'haute'), 'panne d\'Internet signalée');
  } finally { await w.v.act('vidarr', 'arreter'); }
};
CHECKS['vidarr>saga'] = async (w) => {
  // Le journal d'hier (écrit à la main) : au passage de la surveillance, son résumé part dans le Cerveau.
  const d = new Date(Date.now() - 86400_000), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dir = join(w.v.ctx('vidarr').dir, 'journal'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${day}.jsonl`), [{ t: d.getTime(), client: '192.168.1.30', clientName: 'Tablette', name: 'pub.exemple', type: 'A', status: 'bloqué', list: 'Pubs', ms: 1, rcode: 'NOERROR' }, { t: d.getTime() + 1, client: '192.168.1.30', name: 'exemple.fr', type: 'A', status: 'ok', ms: 3, rcode: 'NOERROR' }].map((x) => JSON.stringify(x)).join('\n') + '\n');
  await w.v.module('vidarr')!.watch!.run(w.v.ctx('vidarr'));
  assert.ok(await until(() => did(w, 'saga', 'noter')), 'note du jour dans Thot');
  assert.ok(existsSync(join(w.v.ctx('vidarr').dir, 'historique', day.slice(0, 4), day.slice(5, 7), `${day.slice(8)}.json`)), 'résumé du jour gardé dans l\'historique');
  const h = await w.v.act('vidarr', 'historique', { periode: 'jour', date: day });
  assert.match(h.text, /2 requêtes, 1 bloquées[\s\S]*Tablette \(192\.168\.1\.30\)/);
};
CHECKS['vidarr>ran'] = async (w) => {
  w.v.ctx('vidarr').saveSettings({ leases: [{ mac: '02:aa:bb:cc:dd:01', ip: '192.168.1.40', name: 'PC', expires: Date.now() + 3600_000 }] });
  const view = await w.v.module('vidarr')!.view(w.v.ctx('vidarr'), new URLSearchParams());
  const g = view.sections.find((x) => x.kind === 'graph') as { details: Record<string, { actions?: Array<{ module?: string; action: string; input: Record<string, unknown> }> }> };
  const a = g.details['p:192.168.1.40'].actions!.find((x) => x.module === 'ran');
  assert.deepEqual([a?.action, a?.input], ['lire', { ip: '192.168.1.40' }], 'la fiche du poste ouvre ses paquets dans Ariane');
};
const sondes = (w: World) => (w.v.ctx('vordr').settings.monitors as Array<{ name: string; kind: string; target: string; source?: string }> | undefined) ?? [];
CHECKS['vidarr>vordr'] = async (w) => {
  // Tant que tu n'as pas allumé le DNS d'Odin, Pulsar ne le surveille pas (pas de fausse panne).
  await w.v.act('vordr', 'liens');
  assert.ok(!sondes(w).some((m) => m.target === 'vidarr'), 'DNS jamais allumé : pas de sonde');
  w.v.ctx('vidarr').saveSettings({ on: true });
  await w.v.act('vordr', 'liens');
  assert.ok(sondes(w).some((m) => m.kind === 'odin' && m.target === 'vidarr' && m.source === 'Sphinx'));
  assert.match((await w.v.act('vordr', 'verifier', { nom: 'DNS d\'Odin' })).text, /❌ DNS d'Odin : le DNS d'Odin est arrêté/);
  await dnsUp(w);
  try { assert.match((await w.v.act('vordr', 'verifier', { nom: 'DNS d\'Odin' })).text, /✅ DNS d'Odin : DNS d'Odin en marche/); } finally { await w.v.act('vidarr', 'arreter'); }
};
CHECKS['gjoll>vordr'] = async (w) => {
  await w.v.act('vordr', 'liens');
  assert.ok(!sondes(w).some((m) => m.target === 'gjoll'), 'VPN jamais allumé : pas de sonde');
  w.v.ctx('gjoll').saveSettings({ on: true });
  await w.v.act('vordr', 'liens');
  assert.ok(sondes(w).some((m) => m.kind === 'odin' && m.target === 'gjoll' && m.source === 'Vortex'));
  assert.match((await w.v.act('vordr', 'verifier', { nom: 'VPN d\'Odin' })).text, /❌ VPN d'Odin : le tunnel VPN est éteint/);
};
// Les postes du parc (le coffre des machines) sont proposés par les applis qui savent lire un autre poste.
const parc = (w: World) => { saveMachine(w.home, { label: 'serveur-essai', host: '192.168.1.5', user: 'root', via: 'ssh' }); saveMachine(w.home, { label: 'PC-ESSAI', host: '192.168.1.20', user: 'Fatima', password: 'x', via: 'smb' }); };
/** « Sur quel poste ? » en haut de la page : la machine d'Odin, puis les postes du parc que l'appli sait lire. */
const propose = async (w: World, id: string) => {
  const avant = await w.v.module(id)!.view(w.v.ctx(id), new URLSearchParams());
  assert.deepEqual(avant.postes?.choix.map((c) => c.nom), ['Cette machine'], 'sans poste dans le parc, seule la machine d\'Odin est proposée');
  assert.equal(avant.postes?.ajouter, true, 'la page propose d\'ajouter un poste');
  parc(w);
  const v = await w.v.module(id)!.view(w.v.ctx(id), new URLSearchParams());
  assert.deepEqual(v.postes?.choix.map((c) => c.nom), ['Cette machine', 'serveur-essai'], 'le poste Linux du parc est proposé ; le PC Windows ne l\'est pas (cette appli lit par SSH)');
  assert.equal(v.postes?.actuel, '', 'sans choix, la page montre la machine d\'Odin');
  assert.ok(![...v.sections, ...(v.side ?? [])].some((x) => x.kind === 'form' && /autre poste/.test(x.title ?? '')), 'plus de formulaire « autre poste » dans la page : le choix se fait en haut, une fois');
};
CHECKS['hermod>ullr'] = async (w) => {
  parc(w);
  const v = await w.v.module('ullr')!.view(w.v.ctx('ullr'), new URLSearchParams());
  assert.deepEqual(v.postes?.choix.map((c) => `${c.nom}${c.sys ? ` (${c.sys})` : ''}`), ['Cette machine', 'serveur-essai', 'PC-ESSAI (Windows)'], 'Windows et Linux : l\'antivirus sait lire les deux');
  assert.equal(v.postes?.ensuite?.action, 'analyser_poste', 'après l\'ajout d\'un poste : « Quoi analyser ? », puis l\'analyse');
  // Un poste choisi : sa carte propose l'analyse rapide et l'analyse complète de ce poste.
  const pc = v.postes!.choix.find((c) => c.nom === 'PC-ESSAI')!, sur = await w.v.module('ullr')!.view(w.v.ctx('ullr'), new URLSearchParams({ poste: pc.id }));
  const carte = sur.sections.find((x) => x.kind === 'actions' && x.title === 'PC-ESSAI') as { boutons: Array<{ action: string; input?: Record<string, unknown> }> } | undefined;
  assert.deepEqual(carte?.boutons.map((b) => `${b.action}:${String(b.input?.quoi)}`), ['analyser_poste:rapide', 'analyser_poste:tout']); assert.equal(sur.postes?.actuel, pc.id);
};
CHECKS['hermod>eir'] = (w) => propose(w, 'eir');
CHECKS['hermod>fensalir'] = (w) => propose(w, 'fensalir');
CHECKS['hermod>hlid'] = (w) => propose(w, 'hlid');
CHECKS['hermod>mimisbrunnr'] = (w) => propose(w, 'mimisbrunnr');
CHECKS['hermod>skogul'] = (w) => propose(w, 'skogul');
CHECKS['heidrun>vidarr'] = async (w) => {
  const r = await w.v.act('heidrun', 'profil', { nom: 'Sami', age: 'enfant', appareils: '192.168.1.77' });
  assert.equal(r.ok, true, r.text);
  const regle = ((w.v.ctx('vidarr').settings.dns as { clients: Array<{ name: string; ids: string[]; parental?: boolean; safeSearch?: boolean; services?: string[]; cut?: boolean }> }).clients).find((c) => c.name === 'Héra · Sami');
  assert.ok(regle, 'Sphinx a reçu la règle de l\'enfant'); assert.deepEqual(regle!.ids, ['192.168.1.77']);
  assert.ok(regle!.parental && regle!.safeSearch && regle!.services!.includes('tiktok') && regle!.cut, 'filtrage, recherche sécurisée, réseaux sociaux coupés, coucher');
  assert.ok(!w.v.manips({ limit: 20 }).some((m) => m.module === 'vidarr'), 'pas de « manip » en double : c\'est toi qui as demandé le profil');
};
// Ulysse (trajets) : une position reçue par Hestia n'est gardée que si le membre a allumé son historique ; elle ne passe
// ni par le journal des actions, ni par les événements, ni par une alerte.
const membreNour = async (w: World) => { await w.v.act('gladsheim', 'membre', { nom: 'Nour' }); return (w.v.ctx('gladsheim').settings.members as Array<{ id: string; name: string; user: string; hash: string; tid: string; at: number }>)[0]; };
CHECKS['gladsheim>gna'] = async (w) => {
  const { recordFix } = await import('../src/valhalla/modules/gladsheim.ts'), { compter } = await import('../src/valhalla/gna/historique.ts');
  const nour = await membreNour(w), g = w.v.ctx('gladsheim'), dir = w.v.ctx('gna').dir;
  const envoi = (lat: number, lon: number) => recordFix(g, nour, { _type: 'location', lat, lon, acc: 10, tst: Math.floor(Date.now() / 1000) });
  envoi(-12.7806, 45.2278);
  assert.ok(!existsSync(join(dir, 'positions')), 'historique éteint : rien n\'est gardé');
  assert.match((await w.v.act('gna', 'allumer', { membre: 'Nour', accord: true })).text, /Historique de Nour allumé/);
  w.acts.length = 0;
  envoi(-12.7806, 45.2278); envoi(-12.7851, 45.2301);
  assert.equal(compter(dir, nour.id), 2, 'historique allumé : chaque position reçue est gardée');
  assert.deepEqual(w.acts, [], 'aucune action lancée : la position ne laisse pas de trace dans le journal des applis');
  assert.doesNotMatch(JSON.stringify([w.v.manips({ limit: 50 }), w.events, w.v.alerts(), w.sent]), /12\.78|45\.2[23]/, 'aucune coordonnée dans les manips, les événements, les alertes ou les messages');
  await w.v.act('gna', 'pause', { membre: 'Nour' }); envoi(-12.79, 45.24);
  assert.equal(compter(dir, nour.id), 2, 'en pause : plus rien n\'est gardé');
  await w.v.act('gladsheim', 'retirer_membre', { nom: 'Nour' });
  assert.ok(!existsSync(join(dir, 'positions', nour.id)), 'membre retiré de Hestia : son historique est effacé');
};
CHECKS['gna>forseti'] = async (w) => {
  const { recordFix } = await import('../src/valhalla/modules/gladsheim.ts');
  const nour = await membreNour(w), dir = w.v.ctx('gna').dir;
  await w.v.act('gna', 'allumer', { membre: 'Nour', accord: true });
  // Le dossier des positions ne peut plus être écrit (ici : un fichier a pris la place du dossier du membre).
  mkdirSync(join(dir, 'positions'), { recursive: true }); writeFileSync(join(dir, 'positions', nour.id), 'pas un dossier');
  recordFix(w.v.ctx('gladsheim'), nour, { _type: 'location', lat: -12.7806, lon: 45.2278, tst: Math.floor(Date.now() / 1000) });
  await w.v.module('gna')!.watch!.run(w.v.ctx('gna'));
  const a = w.v.alerts({ module: 'gna' })[0];
  assert.ok(a && a.level === 'haute' && /l'historique n'est plus gardé comme prévu/.test(a.title), 'alerte haute dans le fil commun');
  assert.doesNotMatch(JSON.stringify(a), /12\.78|45\.22/, 'aucune position dans l\'alerte');
  assert.match((await w.v.act('forseti', 'alertes', { gravite: 'info' })).text, /Trajets : l'historique n'est plus gardé comme prévu/, 'visible dans Forseti');
};
CHECKS['mimisbrunnr>forseti'] = async (w) => {
  const log = join(w.home, 'boutique.log'), il_y_a = (s: number) => new Date(Date.now() - s * 1000).toISOString();
  writeFileSync(log, [il_y_a(40), il_y_a(20)].map((d) => `${d} caisse ERREUR-CAISSE-77 tiroir bloqué`).join('\n') + '\n');
  w.v.ctx('mimisbrunnr').saveSettings({ journald: false });
  await w.v.act('mimisbrunnr', 'fichier', { chemin: log });
  await w.v.act('mimisbrunnr', 'regle', { motif: 'ERREUR-CAISSE-77', fois: 2, minutes: 5, niveau: 'haute' });
  await w.v.module('mimisbrunnr')!.watch!.run(w.v.ctx('mimisbrunnr'));
  const a = w.v.alerts({ module: 'mimisbrunnr' }).find((x) => /ERREUR-CAISSE-77/.test(x.title));
  assert.ok(a, 'la règle déclenche une alerte dans le fil commun'); assert.equal(a!.level, 'haute'); assert.match(a!.title, /2 fois en 5 min/);
};
CHECKS['freyja>vordr'] = async (w) => {
  await w.v.act('vordr', 'liens');
  assert.ok(sondes(w).some((m) => m.name === 'Venus' && m.kind === 'http' && m.target === 'http://venus.test:8096/api/health' && m.source === 'Vénus'), JSON.stringify(sondes(w)));
  assert.match((await w.v.act('vordr', 'liens')).text, /Rien de nouveau/, 'pas de doublon');
};
CHECKS['idunn>vordr'] = async (w) => {
  w.v.ctx('idunn').saveSettings({ sites: [{ name: 'boutique', url: 'https://boutique.exemple', pages: ['/'] }] });
  await w.v.act('vordr', 'liens');
  assert.ok(sondes(w).some((m) => m.name === 'Site boutique' && m.target === 'https://boutique.exemple' && m.source === 'Iðunn'), JSON.stringify(sondes(w)));
  assert.match((await w.v.act('vordr', 'liens')).text, /Rien de nouveau/, 'pas de doublon');
};
CHECKS['vordr>forseti'] = async (w) => {
  const net = await import('node:net');
  const probe = net.createServer(); await new Promise<void>((ok) => probe.listen(0, '127.0.0.1', () => ok())); const port = (probe.address() as { port: number }).port; probe.close(); await wait(30);
  await w.v.act('vordr', 'ajouter', { nom: 'NAS', genre: 'tcp', cible: `127.0.0.1:${port}`, essais: 1, secondes: 60 });
  assert.ok(w.v.alerts({ module: 'vordr' }).some((a) => /❌ NAS est en panne/.test(a.title) && a.level === 'haute'), 'panne signalée');
  const srv = net.createServer((c) => c.end()); await new Promise<void>((ok) => srv.listen(port, '127.0.0.1', () => ok()));
  try {
    await w.v.act('vordr', 'verifier', { nom: 'NAS' });
    assert.ok(w.v.alerts({ module: 'vordr' }).some((a) => /✅ NAS répond de nouveau/.test(a.title)), 'retour signalé');
  } finally { srv.close(); }
};
CHECKS['vidarr>askr'] = async (w) => {
  // Un bail du DHCP d'Odin (posé à la main) : l'inventaire crée la fiche, fabricant compris.
  w.v.ctx('vidarr').saveSettings({ leases: [{ mac: 'b8:27:eb:12:34:56', ip: '192.168.1.60', name: 'Lecteur salon', expires: Date.now() + 3600_000, first: Date.now() }] });
  await dnsUp(w); await w.v.act('vidarr', 'arreter');
  const r = await w.v.act('askr', 'synchroniser');
  assert.match(r.text, /1 appareil\(s\) ajouté\(s\) : Lecteur salon \(ODN-0001\)/, r.text);
  assert.match((await w.v.act('askr', 'chercher', { q: '192.168.1.60' })).text, /ODN-0001 · Lecteur salon/);
};
CHECKS['askr>vordr'] = async (w) => {
  await w.v.act('askr', 'ajouter', { nom: 'NAS', type: 'serveur', ip: '192.168.1.10', piece: 'Bureau' });
  const r = await w.v.act('askr', 'surveiller', { appareil: 'NAS' });
  assert.match(r.text, /NAS surveillé \(ping 192\.168\.1\.10/, r.text);
  assert.ok(sondes(w).some((m) => m.name === 'NAS' && m.kind === 'ping'));
};
CHECKS['askr>brisingamen'] = async (w) => {
  const r = await w.v.act('askr', 'licence', { nom: 'Office 2024', postes: 3, cle: 'ABCDE-12345-FGHIJ' });
  assert.match(r.text, /clé rangée dans le coffre/, r.text);
  assert.ok(did(w, 'brisingamen', 'ajouter'), 'la clé est partie dans le coffre');
  assert.doesNotMatch(JSON.stringify(w.v.ctx('askr').settings), /ABCDE-12345/, 'jamais en clair dans l\'inventaire');
};
CHECKS['askr>forseti'] = async (w) => {
  const soon = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
  await w.v.act('askr', 'ajouter', { nom: 'PC portable', type: 'portable', garantie: soon, serie: 'SN123' });
  await w.v.module('askr')!.watch!.run(w.v.ctx('askr'));
  assert.ok(w.v.alerts({ module: 'askr' }).some((a) => /Garantie de PC portable : plus que [45] jour/.test(a.title) && a.level === 'haute'));
};
/** Le proxy Valgrind démarré pour l'essai (ports au hasard) et un service de la maison factice. */
async function proxyUp(w: World): Promise<{ port: number; svc: import('node:http').Server; svcUrl: string; end: () => void }> {
  const http = await import('node:http');
  const svc = http.createServer((_q, r) => { r.writeHead(200); r.end('ok'); }); await new Promise<void>((ok) => svc.listen(0, '127.0.0.1', () => ok()));
  w.v.ctx('valgrind').saveSettings({ lanIp: '192.168.1.2' });
  const r = await w.v.act('valgrind', 'demarrer', { http: 0, https: 0 }); assert.match(r.text, /Proxy en marche/, r.text);
  const port = Number(/HTTP sur le port (\d+)/.exec(r.text)![1]);
  return { port, svc, svcUrl: `http://127.0.0.1:${(svc.address() as { port: number }).port}`, end: () => { svc.close(); svc.closeAllConnections(); void w.v.act('valgrind', 'arreter'); } };
}
const httpGet = async (port: number, host: string, headers: Record<string, string> = {}) => { const http = await import('node:http'); return new Promise<number>((ok, ko) => { const q = http.request({ host: '127.0.0.1', port, path: '/', headers: { host, ...headers, connection: 'close' } }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode!)); }); q.on('error', ko); q.end(); }); };
CHECKS['valgrind>vidarr'] = async (w) => {
  const p = await proxyUp(w);
  try {
    const r = await w.v.act('valgrind', 'ajouter', { domaines: 'photos.maison', cible: p.svcUrl, https: 'aucun', surveiller: false });
    assert.match(r.text, /À la maison, photos\.maison mène directement à Odin \(192\.168\.1\.2\)/, r.text);
    assert.deepEqual((w.v.ctx('vidarr').settings.dns as { rewrites: Record<string, string[]> }).rewrites['photos.maison'], ['192.168.1.2']);
  } finally { p.end(); }
};
CHECKS['valgrind>vordr'] = async (w) => {
  const p = await proxyUp(w);
  try { await w.v.act('valgrind', 'ajouter', { domaines: 'nas.maison', cible: p.svcUrl, https: 'aucun', dns_maison: false }); assert.ok(sondes(w).some((m) => m.name === 'Service nas.maison' && m.target === p.svcUrl)); }
  finally { p.end(); }
};
CHECKS['valgrind>brisingamen'] = async (w) => {
  const p = await proxyUp(w);
  try {
    await w.v.act('valgrind', 'ajouter', { domaines: 'nas.maison', cible: p.svcUrl, https: 'aucun', dns_maison: false, surveiller: false });
    const r = await w.v.act('valgrind', 'proteger', { domaine: 'nas.maison', utilisateur: 'awa', mot_de_passe: 'une phrase assez longue' });
    assert.match(r.text, /Le mot de passe est dans le coffre/, r.text); assert.ok(did(w, 'brisingamen', 'ajouter'));
    assert.equal(await httpGet(p.port, 'nas.maison'), 401);
    assert.equal(await httpGet(p.port, 'nas.maison', { authorization: `Basic ${Buffer.from('awa:une phrase assez longue').toString('base64')}` }), 200);
  } finally { p.end(); }
};
CHECKS['valgrind>garmr'] = async (w) => {
  const p = await proxyUp(w);
  try {
    await w.v.act('valgrind', 'ajouter', { domaines: 'nas.maison', cible: p.svcUrl, https: 'aucun', dns_maison: false, surveiller: false });
    await w.v.act('valgrind', 'proteger', { domaine: 'nas.maison', utilisateur: 'awa', mot_de_passe: 'une phrase assez longue' });
    for (let k = 0; k < 5; k++) assert.equal(await httpGet(p.port, 'nas.maison', { authorization: `Basic ${Buffer.from('awa:faux').toString('base64')}` }), 401);
    assert.ok(await until(() => did(w, 'garmr', 'bannir')), 'Cerbère est appelé au 5e essai');
    assert.ok(!w.ran.some((c) => /nft add element .*127\.0\.0\.1/.test(c)), 'une adresse de la maison n\'est jamais bannie');
  } finally { p.end(); }
};
CHECKS['garmr>valgrind'] = async (w) => {
  const p = await proxyUp(w);
  try {
    await w.v.act('valgrind', 'ajouter', { domaines: 'nas.maison', cible: p.svcUrl, https: 'aucun', dns_maison: false, surveiller: false });
    assert.equal(await httpGet(p.port, 'nas.maison'), 200);
    w.v.ctx('garmr').saveSettings({ bans: [{ ip: '127.0.0.1', until: Date.now() + 3600_000, reason: 'essai', count: 1, source: 'essai' }] });
    await w.v.module('valgrind')!.watch!.run(w.v.ctx('valgrind'));
    assert.equal(await httpGet(p.port, 'nas.maison'), 403, 'adresse bannie refusée par le proxy');
    w.v.ctx('garmr').saveSettings({ bans: [] }); await w.v.module('valgrind')!.watch!.run(w.v.ctx('valgrind'));
    assert.equal(await httpGet(p.port, 'nas.maison'), 200);
  } finally { p.end(); }
};
CHECKS['valgrind>forseti'] = async (w) => {
  const p = await proxyUp(w);
  try {
    await w.v.act('valgrind', 'ajouter', { domaines: 'panne.maison', cible: 'http://127.0.0.1:9', https: 'aucun', dns_maison: false, surveiller: false });
    for (let k = 0; k < 10; k++) assert.equal(await httpGet(p.port, 'panne.maison'), 502);
    await w.v.module('valgrind')!.watch!.run(w.v.ctx('valgrind'));
    assert.ok(w.v.alerts({ module: 'valgrind' }).some((a) => /Le service derrière panne\.maison ne répond plus/.test(a.title) && a.level === 'haute'));
  } finally { p.end(); }
};
CHECKS['valgrind>ran'] = async (w) => {
  w.v.ctx('valgrind').saveSettings({ hosts: [{ id: 'x', domains: ['nas.maison'], target: 'http://192.168.1.10:5000', enabled: true, tls: 'aucun' }] });
  const view = await w.v.module('valgrind')!.view(w.v.ctx('valgrind'), new URLSearchParams());
  const g = view.sections.find((x) => x.kind === 'graph') as { details: Record<string, { actions?: Array<{ module?: string; action: string; input: Record<string, unknown> }> }> };
  assert.deepEqual(g.details['m:192.168.1.10:5000'].actions?.find((a) => a.module === 'ran')?.input, { ip: '192.168.1.10' });
};
/** Persona prêt : portail réglé, une personne, un site du proxy réservé. Rend le port HTTPS. */
async function varUp(w: World, body = 'login=awa&password=faux'): Promise<{ port: number; end: () => void; post: (b?: string) => Promise<number> }> {
  const p = await proxyUp(w); const https = await import('node:https');
  await w.v.act('var', 'reglages', { portail: 'connexion.exemple.fr', domaine: 'exemple.fr', double_auth: '' });
  await w.v.act('var', 'ajouter', { login: 'awa', nom: 'Awa', groupes: 'famille', mot_de_passe: 'une phrase assez longue' });
  const port = (await import('../src/valhalla/modules/valgrind.ts')).proxyServer()!.httpsPort;
  const post = (b = body) => new Promise<number>((ok, ko) => { const q = https.request({ host: '127.0.0.1', port, path: '/connexion', method: 'POST', servername: 'connexion.exemple.fr', rejectUnauthorized: false, headers: { host: 'connexion.exemple.fr', 'content-type': 'application/x-www-form-urlencoded', connection: 'close' } }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode!)); }); q.on('error', ko); q.end(b); });
  return { port, end: p.end, post };
}
CHECKS['var>valgrind'] = async (w) => {
  const u = await varUp(w);
  try {
    await w.v.act('valgrind', 'ajouter', { domaines: 'nas.exemple.fr', cible: 'http://127.0.0.1:9', https: 'auto-signé', dns_maison: false, surveiller: false });
    assert.match((await w.v.act('var', 'proteger_site', { domaine: 'nas.exemple.fr', groupes: 'famille' })).text, /demande maintenant la connexion d'Odin/);
    assert.equal((w.v.ctx('valgrind').settings.hosts as Array<{ sso?: boolean }>)[0].sso, true);
    const https = await import('node:https');
    const st = await new Promise<number>((ok) => https.get({ host: '127.0.0.1', port: u.port, servername: 'nas.exemple.fr', rejectUnauthorized: false, headers: { host: 'nas.exemple.fr', connection: 'close' } }, (r) => { r.resume(); ok(r.statusCode!); }));
    assert.equal(st, 302, 'renvoyé au portail');
  } finally { u.end(); }
};
/** Bifröst prêt : clé, tunnel déjà créé, fausse API Cloudflare. */
function bruUp(w: World): () => void {
  const saved = process.env.CLOUDFLARE_API_TOKEN; process.env.CLOUDFLARE_API_TOKEN = 'cle-de-test-cloudflare-123456';
  w.v.ctx('bru').saveSettings({ apiBase: 'http://cf.test', tunnel: { id: 't1', name: 'odin', account: 'acc' }, bin: join(w.home, 'absent') });
  return () => { if (saved === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = saved; };
}
const cfPosted = (w: World, name: string) => w.fetched.some((f) => f.url === 'http://cf.test/zones/z1/dns_records' && f.body && JSON.parse(f.body).name === name && JSON.parse(f.body).content === 't1.cfargotunnel.com');
CHECKS['valgrind>bru'] = async (w) => {
  const end = bruUp(w), p = await proxyUp(w);
  try {
    const r = await w.v.act('valgrind', 'ajouter', { domaines: 'nas.exemple.fr', cible: p.svcUrl, https: 'aucun', dns_maison: false, surveiller: false });
    assert.match(r.text, /publié sur Internet/, r.text); assert.ok(cfPosted(w, 'nas.exemple.fr'));
    assert.deepEqual((w.v.ctx('bru').settings.published as Array<{ hostname: string }>).map((x) => x.hostname), ['nas.exemple.fr']);
  } finally { p.end(); end(); }
};
CHECKS['var>bru'] = async (w) => {
  const end = bruUp(w);
  try { await w.v.act('var', 'reglages', { portail: 'connexion.exemple.fr', domaine: 'exemple.fr', double_auth: '' }); assert.ok(cfPosted(w, 'connexion.exemple.fr'), 'portail publié'); }
  finally { end(); }
};
CHECKS['bru>forseti'] = async (w) => {
  const end = bruUp(w);
  try {
    w.v.ctx('bru').saveSettings({ on: true });
    await w.v.module('bru')!.watch!.run(w.v.ctx('bru'));
    assert.ok(w.v.alerts({ module: 'bru' }).some((a) => /Le tunnel Cloudflare est coupé/.test(a.title) && a.level === 'haute'));
  } finally { end(); }
};
/** Nébuleuse prêt : un espace « Famille » et le serveur des fichiers (port au hasard). */
async function skidUp(w: World): Promise<{ port: number; send: (path: string, o?: { body?: string; headers?: Record<string, string>; method?: string }) => Promise<{ status: number; text: string }> }> {
  await w.v.act('skidbladnir', 'espace', { nom: 'Famille', lecture: 'famille', ecriture: 'famille', quota_go: 1 });
  await w.v.act('skidbladnir', 'demarrer', { port: 0 });
  const port = (await import('../src/valhalla/modules/skidbladnir.ts')).filesServer()!.port, http = await import('node:http');
  const send = (path: string, o: { body?: string; headers?: Record<string, string>; method?: string } = {}) => new Promise<{ status: number; text: string }>((ok, ko) => { const q = http.request({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: { host: 'fichiers.exemple.fr', connection: 'close', ...o.headers } }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => ok({ status: r.statusCode!, text: b })); }); q.on('error', ko); q.end(o.body); });
  return { port, send };
}
const skidDown = (w: World) => w.v.act('skidbladnir', 'arreter');
CHECKS['vidarr>garmr'] = async (w) => {
  await dnsUp(w);
  try { assert.ok(did(w, 'garmr', 'ouvrir_port')); assert.match((await w.v.act('garmr', 'ports_ouverts')).text, /\/udp · DNS de la maison/); }
  finally { await w.v.act('vidarr', 'arreter', {}, { by: 'toi' }); }
};
CHECKS['gjoll>garmr'] = async (w) => {
  const { setTunFactory } = await import('../src/valhalla/modules/gjoll.ts');
  setTunFactory(async () => ({ write: () => {}, onPacket: () => {}, close: () => {} }));
  const r = await w.v.act('gjoll', 'allumer'); assert.ok(r.ok, r.text);
  try { assert.ok(did(w, 'garmr', 'ouvrir_port')); assert.match((await w.v.act('garmr', 'ports_ouverts')).text, /\/udp · VPN Vortex/); }
  finally { await w.v.act('gjoll', 'eteindre'); }
};
CHECKS['hlid>garmr'] = async (w) => {
  // Le port direct d'une appli : le donner n'ouvre rien ; l'ouvrir sur le réseau passe par Cerbère ; le refermer retire la règle.
  const { DirectPorts } = await import('../src/valhalla/directports.ts');
  const port = await new Promise<number>((ok) => { const x = createServer().listen(0, '127.0.0.1', () => { const p = (x.address() as { port: number }).port; x.close(() => ok(p)); }); });
  const g = new DirectPorts({ home: w.home, web: 8888, host: '127.0.0.1', access: 'lan', attach: (sock) => sock.destroy() }); await g.start();
  try {
    let r = await w.v.act('hlid', 'port_direct', { appli: 'Vénus', port }); assert.ok(r.ok, r.text);
    assert.ok(!did(w, 'garmr', 'ouvrir_port'), 'donner un port n\'ouvre rien dans le pare-feu');
    r = await w.v.act('hlid', 'ouvrir_port_direct', { appli: 'Vénus' }); assert.ok(r.ok, r.text);
    assert.ok(did(w, 'garmr', 'ouvrir_port')); assert.match((await w.v.act('garmr', 'ports_ouverts')).text, new RegExp(`${port}/tcp · page directe de Vénus`));
    assert.equal(w.v.manips({ module: 'garmr' }).length, 0, 'étape de ton action : pas de manip à part');
    r = await w.v.act('hlid', 'fermer_port_direct', { appli: 'Vénus' }); assert.ok(r.ok, r.text);
    assert.ok(did(w, 'garmr', 'fermer_port')); assert.doesNotMatch((await w.v.act('garmr', 'ports_ouverts')).text, new RegExp(`${port}/tcp`));
  } finally { g.stop(); }
};
CHECKS['fjalar>ullr'] = async (w) => {
  await w.v.act('fjalar', 'dossier', { chemin: join(w.home, 'logiciels') });
  await w.v.act('fjalar', 'ajouter_source', { nom: 'Piège', depot: 'odin-test/piege', motif: 'piege-{version}.exe' });
  assert.match((await w.v.act('fjalar', 'telecharger', { nom: 'Piège' })).text, /🛡 Piège 1\.0 mis de côté/);
  assert.ok(w.acts.some((a) => a.module === 'ullr' && a.action === 'fichier' && a.by === 'réflexe'));
};
CHECKS['var>skidbladnir'] = async (w) => {
  await w.v.act('var', 'ajouter', { login: 'awa', nom: 'Awa', groupes: 'famille', mot_de_passe: 'une phrase assez longue' });
  assert.match((await w.v.act('skidbladnir', 'mot_de_passe_appli', { login: 'awa', nom: 'PC' })).text, /Mot de passe d'appli pour awa/);
  assert.match((await w.v.act('skidbladnir', 'mot_de_passe_appli', { login: 'personne', nom: 'PC' })).text, /pas de compte actif dans Persona/);
};
CHECKS['skidbladnir>valgrind'] = async (w) => {
  const p = await proxyUp(w);
  try {
    await w.v.act('skidbladnir', 'espace', { nom: 'Famille' });
    const r = await w.v.act('skidbladnir', 'publier', { fichiers: 'fichiers.exemple.fr', partage: 'partage.exemple.fr', https: 'aucun' });
    assert.match(r.text, /✓ fichiers\.exemple\.fr dans le proxy[\s\S]*✓ partage\.exemple\.fr dans le proxy/, r.text);
    const hs = (w.v.ctx('valgrind').settings.hosts as Array<{ domains: string[]; target: string }>);
    assert.ok(hs.some((h) => h.domains.includes('partage.exemple.fr') && /^http:\/\/127\.0\.0\.1:\d+$/.test(h.target)));
  } finally { p.end(); await skidDown(w); }
};
CHECKS['skidbladnir>var'] = async (w) => {
  const u = await varUp(w);
  try {
    const r = await w.v.act('skidbladnir', 'publier', { fichiers: 'fichiers.exemple.fr', partage: 'partage.exemple.fr', https: 'auto-signé' });
    assert.match(r.text, /fichiers\.exemple\.fr demande la connexion d'Odin/, r.text);
    assert.equal((w.v.ctx('valgrind').settings.hosts as Array<{ domains: string[]; sso?: boolean }>).find((h) => h.domains.includes('fichiers.exemple.fr'))?.sso, true);
    assert.ok(!(w.v.ctx('valgrind').settings.hosts as Array<{ domains: string[]; sso?: boolean }>).find((h) => h.domains.includes('partage.exemple.fr'))?.sso, 'les liens publics restent publics');
  } finally { u.end(); await skidDown(w); }
};
CHECKS['skidbladnir>ullr'] = async (w) => {
  const k = await skidUp(w);
  try {
    const r = await k.send('/api/televerser?e=famille&p=', { method: 'POST', body: EICAR, headers: { 'remote-user': 'awa', 'remote-groups': 'famille', 'x-skid': '1', 'x-nom': 'facture.com' } });
    assert.equal(r.status, 202, r.text); assert.ok(did(w, 'ullr', 'fichier'));
  } finally { await skidDown(w); }
};
CHECKS['skidbladnir>forseti'] = async (w) => {
  const k = await skidUp(w);
  try {
    await k.send('/api/televerser?e=famille&p=', { method: 'POST', body: EICAR, headers: { 'remote-user': 'awa', 'remote-groups': 'famille', 'x-skid': '1', 'x-nom': 'facture.com' } });
    const a = w.v.alerts({ module: 'skidbladnir' }).find((x) => /Fichier (suspect|dangereux) reçu dans « Famille »/.test(x.title)); assert.ok(a);
  } finally { await skidDown(w); }
};
CHECKS['skidbladnir>garmr'] = async (w) => {
  const k = await skidUp(w);
  try {
    const lk = JSON.parse((await k.send('/api/lien', { method: 'POST', body: JSON.stringify({ e: 'famille', p: '', motdepasse: 'abc' }), headers: { 'remote-user': 'awa', 'remote-groups': 'famille', 'x-skid': '1' } })).text);
    const token = /\/p\/([\w-]+)$/.exec(lk.url)![1];
    for (let i = 0; i < 5; i++) await k.send(`/p/${token}/mot-de-passe`, { method: 'POST', body: 'mot_de_passe=x', headers: { host: 'partage.exemple.fr', 'x-real-ip': '203.0.113.50' } });
    assert.ok(await until(() => did(w, 'garmr', 'bannir')), 'Cerbère appelé au 5e essai');
  } finally { await skidDown(w); }
};
CHECKS['var>brisingamen'] = async (w) => {
  const r = await w.v.act('var', 'ajouter', { login: 'sara', nom: 'Sara', groupes: 'famille' });
  assert.match(r.text, /Son mot de passe est dans le coffre/, r.text); assert.ok(did(w, 'brisingamen', 'ajouter'));
};
CHECKS['var>garmr'] = async (w) => {
  const u = await varUp(w);
  try { for (let k = 0; k < 5; k++) await u.post(); assert.ok(await until(() => did(w, 'garmr', 'bannir')), 'Cerbère appelé au verrouillage'); }
  finally { u.end(); }
};
CHECKS['var>forseti'] = async (w) => {
  const u = await varUp(w);
  try { for (let k = 0; k < 5; k++) await u.post(); assert.equal(await u.post('login=awa&password=une+phrase+assez+longue'), 423); assert.ok(w.v.alerts({ module: 'var' }).some((a) => /Compte « awa » verrouillé/.test(a.title) && a.level === 'haute')); }
  finally { u.end(); }
};
CHECKS['gjoll>forseti'] = async (w) => {
  await w.v.act('gjoll', 'ajouter', { nom: 'Invité', fin: '2020-01-01' }).catch(() => undefined);
  const peers = (w.v.ctx('gjoll').settings.peers as Array<{ name: string; expires?: string }> | undefined) ?? [];
  if (!peers.some((p) => p.name === 'Invité')) w.v.ctx('gjoll').saveSettings({ peers: [...peers, { name: 'Invité', pub: 'x', ip: '10.8.0.9', enabled: true, expires: '2020-01-01' }] });
  await w.v.module('gjoll')!.watch!.run(w.v.ctx('gjoll'));
  assert.ok(w.v.alerts({ module: 'gjoll' }).some((a) => /Accès VPN de « Invité » terminé/.test(a.title)), 'fin d\'accès signalée');
  assert.equal(((w.v.ctx('gjoll').settings.peers as Array<{ name: string; enabled: boolean }>).find((p) => p.name === 'Invité'))?.enabled, false, 'coupé tout seul');
};
const incidents = (w: World) => (w.v.ctx('ullr').settings.incidents as Array<{ title: string; kind: string; apps: string[]; score: number; level: string; done: string[] }> | undefined) ?? [];
const nameOf = (w: World, id: string) => w.v.modules().find((m) => m.id === id)!.name;
const SIGNALS: Record<string, { alone: [string, Record<string, unknown>]; with: [string, string, Record<string, unknown>]; kind: string }> = {
  geri: { alone: ['malveillant', { ip: '203.0.113.66', programme: 'mineur' }], with: ['skogul', 'suspect', { règle: 'mineur', pid: 4242, détail: '/tmp/.x/mineur' }], kind: 'compromission' },
  forseti: { alone: ['fichier_modifie', { fichier: '/etc/passwd' }], with: ['skogul', 'port_ouvert', { port: 4444 }], kind: 'installation furtive' },
  eir: { alone: ['mesure', { cpu: 99, mem: 40, disque: 30 }], with: ['skogul', 'suspect', { règle: 'mineur', pid: 4242, détail: '/tmp/.x/mineur' }], kind: 'programme suspect' },
  naglfar: { alone: ['conteneur_arrete', { conteneur: 'web' }], with: ['skogul', 'suspect', { règle: 'mineur', pid: 4242, détail: '/tmp/.x/mineur' }], kind: 'activité anormale' },
  hermod: { alone: ['machine_hors_ligne', { machine: 'NAS' }], with: ['ullr', 'sentinelle', { fichier: '/srv/docs/!000-ne-pas-toucher.docx', action: 'modifié' }], kind: 'rançongiciel' },
  himinbjorg: { alone: ['mouvement', { caméra: 'Bureau', part: 14, surveillé: true }], with: ['ullr', 'support_branche', { dossier: '/media/cle' }], kind: 'intrusion physique' },
  // Un site web n'a qu'un témoin (Arachné) : son DNS qui change ne dit rien seul ; avec sa page d'accueil qui change aussi, c'est un incident.
  idunn: { alone: ['dns_change', { site: 'boutique' }], with: ['idunn', 'titre_change', { site: 'boutique' }], kind: 'site détourné' },
  // Une machine de la maison qui demande un site dangereux ET tombe dans un piège : elle est sans doute infectée.
  var: { alone: ['verrouillage', { login: 'awa', ip: '203.0.113.90' }], with: ['loki', 'piege', { ip: '203.0.113.90', type: 'identifiants', 'piège': 'ssh', 'détail': 'root/123456' }], kind: 'attaque' },
  valgrind: { alone: ['scan', { ip: '203.0.113.88', chemin: '/.env', site: 'nas.exemple.fr' }], with: ['loki', 'piege', { ip: '203.0.113.88', type: 'identifiants', 'piège': 'ssh', 'détail': 'root/123456' }], kind: 'attaque' },
  vidarr: { alone: ['dns_menace', { ip: '192.168.1.40', domaine: 'c2.virus.example', liste: 'Sites dangereux' }], with: ['loki', 'piege', { ip: '192.168.1.40', type: 'identifiants', 'piège': 'ssh', 'détail': 'root/123456' }], kind: 'attaque' },
};
for (const [from, sc] of Object.entries(SIGNALS)) CHECKS[`${from}>ullr`] = async (w) => {
  w.v.ctx(from).emit(sc.alone[0], sc.alone[1]); await wait(40);
  assert.equal(incidents(w).length, 0, 'un signal seul n\'ouvre pas d\'incident');
  w.v.ctx(sc.with[0]).emit(sc.with[1], sc.with[2]);
  assert.ok(await until(() => incidents(w).length === 1), 'recoupé avec une autre appli : un incident est ouvert');
  const i = incidents(w)[0];
  assert.equal(i.kind, sc.kind); assert.ok(i.apps.includes(nameOf(w, from)), `l'incident cite ${nameOf(w, from)} (${i.apps.join(', ')})`);
  assert.ok(w.v.alerts({ module: 'ullr' }).some((a) => a.title.startsWith('Incident : ')), 'annoncé une fois, avec sa chronologie');
};
CHECKS['garmr>ullr'] = async (w) => {
  // Un bannissement est une réponse, pas un témoin : il ne crée pas d'incident à lui seul, mais Asclépios le sait (pas de double bannissement).
  w.v.ctx('garmr').emit('banni', { ip: '203.0.113.66', raison: 'essai', minutes: 60, source: 'toi' });
  w.v.ctx('skogul').emit('suspect', { règle: 'mineur', pid: 4242, détail: '/tmp/.x/mineur' });
  w.v.ctx('geri').emit('malveillant', { ip: '203.0.113.66', programme: 'mineur' });
  assert.ok(await until(() => incidents(w).length === 1));
  await wait(80);
  assert.ok(incidents(w)[0].apps.includes('Cerbère')); assert.deepEqual(incidents(w)[0].done, [], 'adresse déjà bannie : Asclépios ne la bannit pas une seconde fois');
  assert.ok(!w.ran.some((c) => /nft add element/.test(c)));
};
CHECKS['ullr>garmr'] = async (w) => {
  w.v.ctx('skogul').emit('suspect', { règle: 'mineur', pid: 4242, détail: '/tmp/.x/mineur' });
  w.v.ctx('geri').emit('malveillant', { ip: '203.0.113.66', programme: 'mineur' });
  assert.ok(await until(() => w.ran.some((c) => /^nft add element inet odin garmr4 \{ 203\.0\.113\.66 timeout 86400s \}/.test(c))), 'l\'adresse extérieure de l\'incident est bannie 24 h');
  const m = w.v.manips({ module: 'garmr' })[0];
  assert.equal(m.by, 'réflexe'); assert.equal(m.undo?.action, 'debannir', 'manip annulable'); assert.match(m.why ?? '', /incident « Cette machine communique avec un attaquant »/);
  assert.deepEqual(incidents(w)[0].done, ['bannir 203.0.113.66']);
};
CHECKS['ullr>saga'] = async (w) => {
  w.v.ctx('ullr').emit('sentinelle', { fichier: '/srv/docs/!000-ne-pas-toucher.docx', action: 'modifié' });
  const dir = join(w.home, 'cerveau');
  assert.ok(await until(() => existsSync(dir) && readdirSync(dir).some((f) => /^Incident .*rançongiciel/.test(f))), 'une note datée raconte l\'incident dans le Cerveau');
  const note = join(dir, readdirSync(dir).find((f) => /^Incident /.test(f))!);
  assert.match(readFileSync(note, 'utf8'), /#sécurité #incident[\s\S]*Score de risque : \d+\/100 \(critique\)[\s\S]*\[\[Asclépios\]\]/);
  const id = (w.v.ctx('ullr').settings.incidents as Array<{ id: string }>)[0].id;
  await w.v.act('ullr', 'incident', { incident: id, etat: 'traité' });
  assert.ok(await until(() => /Incident classé : traité/.test(readFileSync(note, 'utf8'))), 'la note est complétée quand l\'incident est classé');
};

/** Liens « donnée » vers Forseti : l'alerte d'une appli rejoint le fil commun et part sur ta messagerie. */
for (const from of ['ullr', 'sindri', 'eir', 'naglfar', 'ymir', 'hermod']) CHECKS[`${from}>forseti`] = async (w) => {
  w.v.alert(from, { level: 'haute', title: `Alerte de test ${from}`, detail: 'détail', key: `t:${from}` });
  assert.match((await w.v.act('forseti', 'alertes', { gravite: 'info' })).text, new RegExp(`Alerte de test ${from}`), 'visible dans le fil commun de Forseti');
  assert.ok(await until(() => w.sent.some((s) => s.includes(`Alerte de test ${from}`))), 'envoyée sur ta messagerie');
};

/** Arachné → Forseti : un site qui ne répond pas deux fois de suite, c'est une alerte critique dans le fil commun et sur ta messagerie. */
CHECKS['idunn>forseti'] = async (w) => {
  await w.v.act('idunn', 'ajouter', { adresse: 'http://boutique.exemple', nom: 'boutique' });
  assert.ok(!w.v.alerts({ module: 'idunn' }).length, 'un seul essai raté : pas encore une panne');
  await w.v.act('idunn', 'etat', { site: 'boutique' });
  assert.match((await w.v.act('forseti', 'alertes', { gravite: 'info' })).text, /boutique : le site ne répond plus/, 'visible dans le fil commun de Forseti');
  assert.ok(await until(() => w.sent.some((s) => s.includes('boutique : le site ne répond plus'))), 'envoyée sur ta messagerie');
};
/** Arachné se surveille : chaque mise en production est essayée ; un essai raté propose le retour en arrière, sans jamais le lancer. */
CHECKS['idunn>idunn'] = async (w) => {
  await w.v.act('idunn', 'ajouter', { adresse: 'http://boutique.exemple', nom: 'boutique' }); w.acts.length = 0;
  w.v.ctx('idunn').emit('deploiement_ok', { site: 'boutique', production: false }); await wait(80);
  assert.ok(!did(w, 'idunn', 'tester'), 'un déploiement d\'aperçu ne déclenche rien');
  w.v.ctx('idunn').emit('deploiement_ok', { site: 'boutique', production: true });
  assert.ok(await until(() => did(w, 'idunn', 'tester')), 'une mise en production : le site est essayé');
  assert.ok(await until(() => w.v.alerts({ module: 'idunn' }).some((a) => /le nouveau déploiement casse quelque chose/.test(a.title) && /reviens à la version précédente du site boutique/.test(a.detail ?? ''))), 'essai raté : tu es prévenu, et le retour en arrière est proposé');
  assert.ok(!did(w, 'idunn', 'revenir') && !did(w, 'idunn', 'deployer'), 'rien de grave n\'est lancé seul');
  assert.equal(w.v.manips({ module: 'idunn' }).length, 0, 'un essai n\'est pas une manip : rien à garder ni à annuler');
};

// ---------------- Genèse (déploiement par le réseau) ----------------
const ISOS = join(import.meta.dirname, 'fixtures', 'thjalfi');
async function thj(w: World): Promise<{ base: string; get: (p: string) => Promise<string> }> {
  const dir = join(w.home, 'iso'); mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(ISOS)) writeFileSync(join(dir, f.replace(/\.gz$/, '')), gunzipSync(readFileSync(join(ISOS, f))));
  await w.v.act('eitri', 'dossier', { chemin: dir });
  w.v.ctx('thjalfi').saveSettings({ ports: { http: 0, tftp: 0, dhcp: 0, pxe: 0, client: 0 }, ip: '127.0.0.1', mode: 'aucun' });
  const base = /http:\/\/127\.0\.0\.1:\d+/.exec((await w.v.act('thjalfi', 'allumer')).text)![0];
  return { base, get: async (p) => (await fetch(`${base}${p}`)).text() };
}
CHECKS['eitri>thjalfi'] = async (w) => {
  const t = await thj(w);
  assert.match((await w.v.act('thjalfi', 'isos')).text, /ubuntu-24\.04\.3-live-server-amd64 : Ubuntu Server \(installation automatique\)/, 'l\'ISO d\'Andromède est reconnue');
  assert.match(await t.get('/menu.ipxe?mac=52:54:00:00:10:01'), /item e-ubuntu-24-04-3-live-server-amd64 /, 'elle est dans le menu de démarrage');
};
CHECKS['fjalar>thjalfi'] = async (w) => {
  const t = await thj(w);
  await w.v.act('fjalar', 'dossier', { chemin: join(w.home, 'logiciels') }); mkdirSync(join(w.home, 'logiciels', 'VLC'), { recursive: true }); writeFileSync(join(w.home, 'logiciels', 'VLC', 'vlc-3.0.21-win64.exe'), 'MZ-VLC');
  await w.v.act('thjalfi', 'partage_windows', { unc: '\\\\nas\\iso', dossier: join(w.home, 'nas') });
  await w.v.act('thjalfi', 'profil', { nom: 'Bureau', logiciels: 'vlc' });
  await w.v.act('thjalfi', 'autoriser', { mac: '52:54:00:00:10:02', iso: 'win11', profil: 'Bureau', auto: true });
  const tok = /seed\/([\w-]+)\//.exec(await t.get('/menu.ipxe?mac=52:54:00:00:10:02&fw=efi'))![1];
  const ps = await t.get(`/w/${tok}/apres.ps1`);
  assert.match(ps, /\/logiciel\/[\w-]+\/vlc-3\.0\.21-win64\.exe/, 'l\'installateur de Hermès est servi'); assert.match(ps, /'\/L=1036 \/S'/, 'en silencieux');
  assert.equal(await t.get(`/logiciel/${tok}/vlc-3.0.21-win64.exe`), 'MZ-VLC');
};
async function installOne(w: World): Promise<void> {
  const t = await thj(w);
  await w.v.act('thjalfi', 'autoriser', { mac: '52:54:00:00:10:03', iso: 'ubuntu', nom: 'bureau-1', auto: true });
  const tok = /seed\/([\w-]+)\//.exec(await t.get('/menu.ipxe?mac=52:54:00:00:10:03'))![1];
  await t.get('/f/ubuntu-24-04-3-live-server-amd64/casper/vmlinuz?m=52:54:00:00:10:03');
  assert.equal(await t.get(`/etat/${tok}?e=fini&nom=bureau-1&ip=192.168.1.50`), 'ok');
}
CHECKS['thjalfi>askr'] = async (w) => {
  await installOne(w);
  assert.ok(await until(async () => /bureau-1/.test((await w.v.act('askr', 'chercher', { q: '52:54:00:00:10:03' })).text)), 'la machine installée a sa fiche');
  assert.match((await w.v.act('askr', 'chercher', { q: 'bureau-1' })).text, /192\.168\.1\.50/);
};
CHECKS['thjalfi>forseti'] = async (w) => {
  await installOne(w);
  assert.match((await w.v.act('forseti', 'alertes', { gravite: 'info' })).text, /bureau-1 installée \(ubuntu-24\.04\.3-live-server-amd64\)/);
};
CHECKS['thjalfi>brisingamen'] = async (w) => {
  await w.v.act('thjalfi', 'profil', { nom: 'Atelier', utilisateur: 'tech' });
  assert.match((await w.v.act('brisingamen', 'chercher', { q: 'Déploiement' })).text, /Déploiement · Atelier · tech/, 'le mot de passe est dans le coffre');
};
CHECKS['thjalfi>ullr'] = async (w) => {
  const t = (await w.v.act('thjalfi', 'preparer')).text;
  assert.match(t, /🛡 undionly\.kpxe mis de côté/, 'un chargeur suspect est refusé');
  assert.ok(!existsSync(join(w.home, 'valhalla', 'thjalfi', 'boot', 'undionly.kpxe')), 'il n\'est jamais servi');
};
CHECKS['thjalfi>vidarr'] = async (w) => {
  await thj(w); await w.v.act('thjalfi', 'mode', { mode: 'odin', filtre: 'tous' });
  const out: Buffer[] = [], d = new DhcpServer({ config: () => ({ server: '192.168.1.2', start: '192.168.1.100', end: '192.168.1.150', mask: '255.255.255.0', router: '192.168.1.1', dns: ['192.168.1.2'], leaseSeconds: 3600, fixed: [] }), leases: () => [], save: () => {} });
  (d as unknown as { sock: { send: (b: Buffer) => void } }).sock = { send: (b: Buffer) => out.push(b) };
  const arch = Buffer.alloc(2); arch.writeUInt16BE(7);
  d.onMessage(buildPacket({ op: 1, xid: 7, mac: '52:54:00:00:10:04', options: [[53, Buffer.from([MSG.DISCOVER])], [60, Buffer.from('PXEClient:Arch:00007')], [93, arch]] }));
  d.onMessage(buildPacket({ op: 1, xid: 8, mac: '52:54:00:00:10:05', options: [[53, Buffer.from([MSG.DISCOVER])]] }));
  assert.equal(out.length, 2);
  assert.equal(out[0].subarray(108, 236).toString('latin1').replace(/\0+$/, ''), 'ipxe.efi', 'la machine PXE reçoit son chargeur dans la réponse du DHCP d\'Odin');
  assert.equal(parsePacket(out[0]).siaddr, '127.0.0.1');
  assert.equal(out[1].subarray(108, 236).toString('latin1').replace(/\0+$/, ''), '', 'un appareil ordinaire : rien de plus');
};

CHECKS['eir>syn'] = async (w) => {
  // Le processeur se mesure entre deux lectures : au premier passage de la veille, Hygie ne range pas de valeur pour lui
  // (jamais un zéro inventé). Deux passages, comme dans la vie d'Odin, et la mesure est là.
  await w.v.module('eir')!.watch!.run(w.v.ctx('eir')); await new Promise((ok) => setTimeout(ok, 400));
  await w.v.module('eir')!.watch!.run(w.v.ctx('eir')); w.v.metrics.flush();
  await w.v.act('syn', 'modele', { modele: 'machine' });
  assert.match((await w.v.act('syn', 'voir', { tableau: 'machine', periode: '1h' })).text, /Processeur \(moyenne\) : \S+ eir\.cpu \d/, 'les mesures d\'Hygie arrivent dans le tableau Machine');
};
CHECKS['vordr>syn'] = async (w) => {
  w.v.metrics.put({ 'vordr.up.site': 1, 'vordr.temps.site': 230 }); w.v.metrics.flush();
  await w.v.act('syn', 'modele', { modele: 'sites' });
  assert.match((await w.v.act('syn', 'voir', { tableau: 'sites-et-appareils', periode: '1h' })).text, /Temps de réponse \(moyenne\) : 🟢 site 230 ms[\s\S]*Disponibilité \(moyenne\) : 🟢 site 100 %/);
};
CHECKS['syn>forseti'] = async (w) => {
  w.v.metrics.put({ 'eir.mem': 97 }); w.v.metrics.flush();
  await w.v.act('syn', 'modele', { modele: 'machine' });
  await w.v.module('syn')!.watch!.run(w.v.ctx('syn'));
  const a = w.v.alerts({ module: 'syn' }).find((x) => /Mémoire : eir\.mem 97 %/.test(x.title));
  assert.ok(a, 'seuil rouge dépassé : alerte dans Forseti'); assert.equal(a!.level, 'haute');
};

CHECKS['hlin>volva'] = async (w) => {
  rythme(0);
  await w.v.act('hlin', 'moi', { prenom: 'Awa', nom: 'Saïd', villes: 'Mamoudzou' });
  const r = await w.v.act('hlin', 'chercher', { quoi: 'web' });
  assert.equal(r.ok, true, r.text);
  assert.ok(w.acts.some((a) => a.module === 'volva' && a.action === 'brut' && a.by === 'réflexe'), 'la recherche passe par Pythie');
  assert.ok(!existsSync(join(w.v.ctx('volva').dir, 'historique.json')), 'rien dans l\'historique de Pythie');
  assert.match((await w.v.act('hlin', 'chercher', { fiche: 'Jean Dupont' })).text, /aucune fiche/, 'jamais un nom libre');
};
CHECKS['hlin>brisingamen'] = async (w) => {
  rythme(0);
  await w.v.act('hlin', 'moi', { prenom: 'Awa', nom: 'Saïd', emails: 'awa.said@exemple.yt' });
  const cle = '0123456789abcdef0123456789abcdef';
  assert.equal((await w.v.act('hlin', 'cle_fuites', { cle })).ok, true);
  assert.ok(did(w, 'brisingamen', 'ajouter'), 'la clé va dans le coffre');
  assert.match((await w.v.act('brisingamen', 'chercher', { q: 'pwned' })).text, /Have I Been Pwned/); assert.doesNotMatch(JSON.stringify(w.v.manips()), new RegExp(cle), 'la clé n\'est jamais dans le journal');
  await w.v.act('hlin', 'chercher', { quoi: 'fuites' });
  assert.ok(w.fetched.some((f) => f.url.startsWith('https://haveibeenpwned.com/api/v3/breachedAccount/awa.said%40exemple.yt')), 'Gygès relit la clé dans le coffre');
};
CHECKS['hlin>forseti'] = async (w) => {
  await w.v.act('hlin', 'moi', { prenom: 'Awa', nom: 'Saïd', emails: 'awa.said@exemple.yt' });
  const d = new Date(Date.now() - 40 * 864e5), jour = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  assert.equal((await w.v.act('hlin', 'noter_demande', { site: 'annuaire.exemple', date: jour })).ok, true);
  await w.v.module('hlin')!.watch!.run(w.v.ctx('hlin'));
  const a = w.v.alerts({ module: 'hlin' }).find((x) => /annuaire\.exemple : délai dépassé/.test(x.title));
  assert.ok(a, 'délai dépassé : alerte dans Forseti'); assert.equal(a!.fix?.action, 'relancer');
};

/**
 * Tirésias lit les disques avec smartctl ; la machine d'essai n'a pas de SMART : un faux smartctl rend les exemples
 * de test/fixtures/durinn (au format JSON de smartmontools), dont un disque en échec (sdd).
 */
const tiresias = (w: World) => {
  const dir = join(import.meta.dirname, 'fixtures', 'durinn'), lire = (n: string) => readFileSync(join(dir, `${n}.json`), 'utf8');
  return Object.assign(Object.create(w.v.ctx('durinn')) as ReturnType<Valhalla['ctx']>, { run: async (cmd: string, args: string[]) => {
    if (cmd === 'sh') return { code: 0, out: 'smartctl\n', err: '' };
    if (cmd !== 'smartctl') return { code: 1, out: '', err: '' };
    if (args.includes('--scan')) return { code: 0, out: lire('scan'), err: '' };
    const dev = String(args.at(-1)).replace('/dev/', ''), t = args.includes('-d') ? args[args.indexOf('-d') + 1] : '';
    return { code: 0, out: t && existsSync(join(dir, `${dev}.${t}.json`)) ? lire(`${dev}.${t}`) : lire(dev), err: '' };
  } });
};
CHECKS['durinn>forseti'] = async (w) => {
  await w.v.module('durinn')!.watch!.run(tiresias(w));
  const a = w.v.alerts({ module: 'durinn' }).find((x) => /^Disque sdd .* : état Mauvais$/.test(x.title));
  assert.ok(a, 'le disque en échec lève une alerte'); assert.equal(a!.level, 'critique');
  assert.match(a!.detail ?? '', /Sauvegarde d'abord ce qui compte, remplace le disque ensuite\./); assert.ok((a!.steps ?? []).length >= 3, 'l\'alerte dit quoi faire, pas à pas');
  assert.ok(w.v.alerts().some((x) => x.title === a!.title), 'elle est dans le fil commun');
};
CHECKS['durinn>sindri'] = async (w) => {
  w.v.ctx('sindri').saveSettings({ plans: [{ name: 'Serveur', paths: [w.home], repo: join(w.home, 'depot'), at: '02:00', keep: { last: 3, daily: 7, weekly: 4, monthly: 6 } }] });
  await w.v.module('durinn')!.watch!.run(tiresias(w));
  const a = w.v.alerts({ module: 'durinn' }).find((x) => /^Disque sdd .* : état Mauvais$/.test(x.title));
  assert.deepEqual(a?.fix, { module: 'sindri', action: 'sauvegarder', label: 'Sauvegarder maintenant', input: { plan: 'Serveur' } }, 'le bouton lance le plan de sauvegarde');
  assert.match(a!.steps![0], /Phénix : « Sauvegarder maintenant », plan « Serveur »/);
  await w.v.act(a!.fix!.module!, a!.fix!.action, a!.fix!.input);
  assert.ok(did(w, 'sindri', 'sauvegarder'), 'la sauvegarde part');
};
CHECKS['durinn>askr'] = async (w) => {
  await w.v.module('durinn')!.watch!.run(tiresias(w));
  assert.ok(await until(async () => /Disque WDC WD40EFRX-68N32N0 4 To/.test((await w.v.act('askr', 'chercher', { q: 'WD-WCC7K0XXXXXA' })).text)), 'la fiche du disque est dans l\'inventaire');
  assert.match((await w.v.act('askr', 'chercher', { q: 'S4EWNX0XXXXXXXK' })).text, /Samsung SSD 970 EVO Plus 1TB/);
  assert.doesNotMatch((await w.v.act('askr', 'chercher', { q: 'Cruzer' })).text, /Disque SanDisk/, 'pas de fiche pour une clé USB');
  // Une seule fois : relu, rien de plus ; supprimée, jamais recréée.
  const n = (await w.v.act('askr', 'chercher', { q: 'Disque' })).text;
  await w.v.module('durinn')!.watch!.run(tiresias(w)); await wait(100);
  assert.equal((await w.v.act('askr', 'chercher', { q: 'Disque' })).text, n);
};
CHECKS['eir>durinn'] = async (w) => {
  // Hygie : chaque disque de son tableau de débit a son bouton vers Tirésias.
  const v = await w.v.module('eir')!.view(w.v.ctx('eir'), new URLSearchParams());
  const t = v.sections.find((x) => x.kind === 'table' && x.title === 'Disques (débit)') as Extract<(typeof v.sections)[number], { kind: 'table' }> | undefined;
  assert.ok(t, 'Hygie montre les disques');
  if (!t!.rows.length) return; // machine sans disque lisible (rare) : rien à relier
  const b = t!.rows[0].actions?.find((x) => x.module === 'durinn');
  assert.deepEqual(b && { module: b.module, action: b.action, label: b.label }, { module: 'durinn', action: 'ouvrir', label: 'Santé (Tirésias)' });
  const r = await w.v.act('durinn', b!.action, b!.input); assert.ok(r.text.length > 0);
  assert.ok(did(w, 'durinn', 'ouvrir'), 'le bouton ouvre le disque dans Tirésias');
};
CHECKS['hermod>durinn'] = (w) => propose(w, 'durinn');
CHECKS['pegase>ullr'] = async (w) => {
  const r = await analyserFichier(w.v.ctx('pegase'), 'facture.pdf.exe', Buffer.from(EICAR));
  assert.equal(r.verdict, 'bloque'); assert.ok(did(w, 'ullr', 'fichier'), 'Asclépios a analysé le fichier');
  assert.deepEqual(readdirSync(join(w.v.ctx('ullr').dir, 'depots')), [], 'la copie envoyée est effacée');
};
CHECKS['pegase>vidarr'] = async (w) => {
  await w.v.act('vidarr', 'bloquer', { domaine: 'piege.exemple' });
  const r = await verifierAdresse(w.v.ctx('pegase'), 'https://www.piege.exemple/connexion');
  assert.ok(did(w, 'vidarr', 'tester'), 'Sphinx est interrogé'); assert.match(r.texte, /Sphinx : 🚫 bloqué/); assert.notEqual(r.verdict, 'sur');
  assert.equal((await verifierAdresse(w.v.ctx('pegase'), 'https://mayotte.fr/')).verdict, 'sur');
};
CHECKS['pegase>saga'] = async (w) => {
  const ctx = w.v.ctx('pegase'), m = magOf(ctx), hier = Date.now() - 86400_000;
  m.setPrefs('p_test', { voir: 'tout' });
  m.appliquer('p_test', 'a_test', [{ id: 'h1', col: 'historique', data: { url: 'https://www.google.com/search?q=billet+avion+dzaoudzi', titre: 'Recherche', date: hier }, maj: hier }, { id: 'h2', col: 'historique', data: { url: 'https://ewa.yt/vols', titre: 'Vols', date: hier }, maj: hier }]);
  m.appliquer('p_prive', 'a_test', [{ id: 'h1', col: 'historique', data: { url: 'https://secret.yt', titre: 'Privé', date: hier }, maj: hier }]);
  await w.v.module('pegase')!.watch!.run(ctx);
  assert.ok(await until(() => did(w, 'saga', 'noter')), 'résumé noté dans Thot');
  const e = w.events.filter((x) => x.module === 'pegase' && x.type === 'navigation_du_jour');
  assert.equal(e.length, 1, 'une ligne pour le profil qui le permet, rien pour l\'historique privé'); assert.match(String(e[0].data.recherches), /billet avion dzaoudzi/);
  assert.ok(m.copies('p_test').some((c) => c.raison === 'quotidienne'), 'et la copie du jour est faite');
};
CHECKS['pegase>forseti'] = async (w) => {
  const ctx = w.v.ctx('pegase');
  nouvelAppareil(ctx, { id: 'p_test', name: 'Nour' }, { nom: 'Téléphone de Nour', plateforme: 'android', ip: '192.168.1.42' });
  assert.ok(w.v.alerts({ module: 'pegase' }).some((a) => /nouvel appareil pour Nour/.test(a.title) && a.fix?.action === 'revoquer'));
  await analyserFichier(ctx, 'virus.exe', Buffer.from(EICAR));
  assert.ok(w.v.alerts({ module: 'pegase' }).some((a) => /fichier bloqué/.test(a.title) && a.level === 'haute'));
};
/** Agora : une personne de Persona, un élément « Outil » (AppImage) installé d'office pour la famille. */
async function agoraPret(w: World, login: string, groupes = 'invite') {
  const ag = w.v.ctx('agora'), f = join(w.home, 'outil-2.0.0.AppImage'); writeFileSync(f, '#!/bin/sh\necho outil\n', { mode: 0o755 });
  assert.equal((await w.v.act('var', 'ajouter', { login, nom: login[0].toUpperCase() + login.slice(1), groupes, mot_de_passe: 'citronnier-du-jardin-9' })).ok, true);
  const r = await w.v.act('agora', 'ajouter', { nom: 'Outil', fichier: f }); assert.equal(r.ok, true, r.text);
  assert.equal((await w.v.act('agora', 'definir_mode', { element: 'outil', groupe: 'famille', mode: 'Installée d\'office' })).ok, true);
  return { ag, d: depotDe(ag.dir), p: gensPersona(w.v.ctx('var')).find((x) => x.login === login)! };
}
CHECKS['var>agora'] = async (w) => {
  const { ag, d, p } = await agoraPret(w, 'nour');
  await w.v.module('agora')!.start!(ag); // la surveillance des groupes de Persona (arrêtée avec Odin)
  d.appareils.push({ id: 'pc-de-nour-001', nom: 'PC de Nour', plateforme: 'linux', systeme: '', sub: p.id, login: 'nour', nomPersonne: 'Nour', cree: Date.now(), vu: Date.now(), applis: {}, forces: {} });
  const recus: Ordre[] = []; d.bus.on('ordre', (_a: string, o: Ordre) => recus.push(o));
  const t0 = Date.now(); assert.equal((await w.v.act('var', 'modifier', { login: 'nour', groupes: 'famille' })).ok, true);
  assert.ok(await until(() => recus.some((o) => o.action === 'installer' && o.element === 'outil')), 'mise dans la famille : ordre « installer »');
  assert.ok(Date.now() - t0 < 1500, `ordre parti en ${Date.now() - t0} ms`);
  d.appareils[0].applis.outil = { etat: 'installee', version: '2.0.0', maj: Date.now() };
  assert.equal((await w.v.act('var', 'modifier', { login: 'nour', groupes: 'invite' })).ok, true);
  assert.ok(await until(() => recus.some((o) => o.action === 'desinstaller' && o.element === 'outil')), 'retirée de la famille : ordre « désinstaller »');
};
CHECKS['agora>ullr'] = async (w) => {
  const f = join(w.home, 'outil-piege-1.0.exe'); writeFileSync(f, EICAR);
  const r = await w.v.act('agora', 'ajouter', { nom: 'Outil piégé', fichier: f });
  assert.ok(did(w, 'ullr', 'fichier'), 'Asclépios a analysé l\'installateur'); assert.equal(r.ok, false); assert.match(r.text, /bloqué par Asclépios/);
  assert.ok(!depotDe(w.v.ctx('agora').dir).element('outil-piege'), 'il n\'entre pas dans le store');
};
CHECKS['agora>pegase'] = async (w) => {
  await w.v.module('agora')!.start!(w.v.ctx('agora')); // le catalogue de départ (Pégase, Vénus)
  const r = await w.v.act('agora', 'importer_pegase'); assert.equal(r.ok, true, r.text);
  assert.ok(did(w, 'pegase', 'installateurs'), 'Pégase donne ses installateurs publiés');
  const k = depotDe(w.v.ctx('agora').dir).element('pegase')!.paquets[0];
  assert.deepEqual({ pf: k.plateforme, v: k.version, lien: k.lien }, { pf: 'linux', v: '0.2.0', lien: 'https://github.com/TOUFATECH/Odin/releases/download/v0.2.0/Pegase-0.2.0.AppImage' });
  assert.equal(k.sha256, createHash('sha256').update('pegase-appimage-essai').digest('hex'), 'empreinte calculée par Odin');
  assert.match((await w.v.act('agora', 'importer_pegase')).text, /Rien de nouveau/);
};
CHECKS['agora>forseti'] = async (w) => {
  const { d, p } = await agoraPret(w, 'ilyas', 'famille'), pctx = w.v.ctx('var');
  // Les vraies routes /api/agora/*, avec de vrais jetons d'appli de la connexion unique.
  const srv = createServer((q, r) => void agoraRoute(q, r, new URL(q.url ?? '/', 'http://x'), { ip: '192.168.1.42', version: 'essai', valhalla: w.v }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api/agora/`;
    const jeton = (id: string) => emettre(pctx, p, clientSso(pctx, 'agora')!, { iss: 'http://x', appareil: { id, nom: 'PC d\'Ilyas', plateforme: 'linux' }, via: 'essai' }).access_token;
    const api = async (route: string, tok: string, b?: unknown) => (await fetch(base + route, { method: b ? 'POST' : 'GET', headers: { authorization: `Bearer ${tok}`, ...(b ? { 'content-type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined })).json() as Promise<Record<string, unknown>>;
    const tok = jeton('pc-ilyas-0001');
    assert.equal((await api('inscrire', tok, { nom: 'PC d\'Ilyas', plateforme: 'linux' })).ok, true);
    assert.ok(w.v.alerts({ module: 'agora' }).some((a) => /nouvel appareil pour Ilyas/.test(a.title)), 'nouvel appareil');
    const o = d.ouvert('pc-ilyas-0001', 'outil')!; assert.equal(o.action, 'installer');
    await api('etat', tok, { element: 'outil', etat: 'erreur', erreur: 'disque plein', ordre: o.id });
    const a = w.v.alerts({ module: 'agora' }).find((x) => /installation de Outil échouée sur PC d'Ilyas/.test(x.title));
    assert.ok(a, 'installation échouée'); assert.equal(a!.fix?.action, 'reessayer');
    assert.equal((await api('store', jeton('pc-pas-inscrit-02'))).code, 'appareil_inconnu');
    assert.ok(w.v.alerts({ module: 'agora' }).some((x) => x.title === 'Agora : appareil inconnu'), 'appareil inconnu');
  } finally { srv.close(); }
};

/** Perséphone : une petite image (du bruit, une vraie photo JPEG), récupérée vers un autre dossier ; on attend la fin. */
async function persephone(w: World): Promise<string> {
  const img = join(w.home, 'carte.img'), dest = join(w.home, 'autre-disque'); mkdirSync(dest, { recursive: true });
  const jpg = readFileSync(join(import.meta.dirname, 'fixtures', 'hel', 'fichiers', 'photo.jpg'));
  writeFileSync(img, Buffer.concat([Buffer.alloc(8192, 7), jpg, Buffer.alloc(8192)]));
  const r = await w.v.act('hel', 'recuperer', { source: img, destination: dest }); assert.notEqual(r.ok, false, r.text);
  await attendreHel(w.v.ctx('hel').dir);
  return join(dest, 'recuperes');
}
CHECKS['hel>ullr'] = async (w) => {
  const dossier = await persephone(w);
  const a = w.v.alerts({ module: 'hel' }).find((x) => /fichier\(s\) retrouvé\(s\)/.test(x.title));
  assert.equal(a?.fix?.action, 'analyser', 'l\'alerte propose l\'analyse');
  const r = await w.v.act('hel', a!.fix!.action, a!.fix!.input ?? {});
  assert.ok(did(w, 'ullr', 'analyser'), 'Asclépios analyse le dossier'); assert.match(r.text, /fichiers analysés/);
  assert.ok(existsSync(join(dossier, 'photos')), 'la photo est retrouvée');
};
CHECKS['hel>forseti'] = async (w) => {
  await persephone(w);
  const a = w.v.alerts().find((x) => x.module === 'hel' && /Perséphone : 1 fichier\(s\) retrouvé\(s\)/.test(x.title));
  assert.ok(a, 'le résumé est dans le fil commun'); assert.match(a!.detail ?? '', /1 entier\(s\) vérifié\(s\), 0 abîmé/); assert.ok((a!.steps ?? []).length >= 2);
};
CHECKS['snotra>askr'] = async (w) => {
  for (const [nom, type] of [['Livebox', 'réseau'], ['NAS Synology', 'autre']]) await w.v.act('askr', 'ajouter', { nom, type });
  const r = await w.v.act('snotra', 'schema_reseau'); assert.notEqual(r.ok, false, r.text);
  assert.ok(did(w, 'askr', 'chercher'), 'Atlas est interrogé');
  const d = (await w.v.act('snotra', 'ouvrir_tableau', { id: (r.data as { id: string }).id })).data as { blocs: Array<{ genre: string; nom: string }> };
  assert.deepEqual(d.blocs.map((b) => `${b.genre}:${b.nom}`), ['nuage:Internet', 'box:Livebox', 'nas:NAS Synology']);
};
CHECKS['hermod>ivaldi'] = async (w) => {
  parc(w);
  const r = await w.v.act('ivaldi', 'ouvrir_terminal', { nom: 'parc', poste: 'serveur-essai' }); assert.notEqual(r.ok, false, r.text);
  assert.match(r.text, /Terminal « parc » ouvert sur serveur-essai \(SSH\)/);
  const pc = await w.v.act('ivaldi', 'ouvrir_terminal', { poste: 'PC-ESSAI' }); assert.match(pc.text, /partage Windows : un terminal demande SSH/);
  await w.v.act('ivaldi', 'fermer_terminal', { id: (r.data as { id: string }).id });
};
CHECKS['durinn>hel'] = async (w) => {
  const ctx = tiresias(w); await w.v.module('durinn')!.watch!.run(ctx);
  const v = await w.v.module('durinn')!.view(ctx, new URLSearchParams());
  const cartes = v.sections.find((x) => x.kind === 'cards') as Extract<(typeof v.sections)[number], { kind: 'cards' }>;
  const b = cartes.items.flatMap((x) => x.actions ?? []).find((x) => x.module === 'hel');
  assert.deepEqual(b && { action: b.action, label: b.label }, { action: 'ouvrir', label: 'Récupérer les fichiers (Perséphone)' }, 'le disque mauvais a son bouton');
  const r = await w.v.act('hel', b!.action, b!.input);
  assert.ok(did(w, 'hel', 'ouvrir'), 'le disque est ouvert dans Perséphone'); assert.match(r.text, /\/dev\/sdd/);
};

// Syrinx, l'oreille : le clip d'une caméra lui arrive par le réflexe. Éteinte par défaut, elle n'écoute rien ; allumée
// pour cette caméra, elle n'écoute que les sons (jamais la parole) et prévient. Fausse oreille : aucun calcul, aucun réseau.
CHECKS['himinbjorg>syrinx'] = async (w) => {
  const { oreilleEssai } = await import('../src/valhalla/syrinx/index.ts');
  const { oublierAntiRafale } = await import('../src/valhalla/syrinx/cameras.ts');
  const { analyseEssai, fausseOreille } = await import('./syrinx-outils-essai.ts');
  const { o, appels } = fausseOreille(() => analyseEssai({ parole: { etat: 'non_demandee', segments: [], tours: [], texteRetire: false } }));
  oublierAntiRafale(); oreilleEssai(o);
  try {
    const clips = join(w.home, 'valhalla', 'himinbjorg', 'clips', 'entree'); mkdirSync(clips, { recursive: true });
    const clip = join(clips, 'c1.mp4'); writeFileSync(clip, 'clip');
    w.v.ctx('himinbjorg').emit('clip', { caméra: 'Entrée', fichier: clip });
    assert.ok(await until(() => did(w, 'syrinx', 'ecouter_clip')), 'le clip de la caméra est confié à Syrinx');
    assert.equal(w.acts.find((a) => a.module === 'syrinx' && a.action === 'ecouter_clip')?.by, 'réflexe');
    assert.equal(appels.length, 0, 'écoute éteinte par défaut : rien n\'est écouté');
    assert.ok(!w.v.alerts({ module: 'syrinx' }).length, 'et personne n\'est prévenu');
    w.v.ctx('syrinx').saveSettings({ camerasEcoutees: ['Entrée'] });
    w.v.ctx('himinbjorg').emit('clip', { caméra: 'Entrée', fichier: clip });
    assert.ok(await until(() => w.v.alerts({ module: 'syrinx' }).some((a) => a.title === 'verre cassé : Entrée' && a.level === 'haute')), 'écoute allumée pour cette caméra : le son inquiétant est signalé');
    assert.equal(appels.length, 1); assert.equal(appels[0].op.sonsSeuls, true, 'seuls les sons sont écoutés'); assert.equal(appels[0].op.ecouter, null, 'rien n\'est transcrit');
    // Un clip d'une autre caméra, non écoutée : rien.
    w.v.ctx('himinbjorg').emit('clip', { caméra: 'Jardin', fichier: clip }); await wait(80);
    assert.equal(appels.length, 1, 'une caméra dont l\'écoute est éteinte n\'est pas écoutée');
  } finally { oreilleEssai(); oublierAntiRafale(); }
};
// Syrinx → Théia : la bande son d'une vidéo rend la musique 🎵 et les sons reconnus 🔊, qui entrent dans la ligne de
// temps de la vidéo (celle que Théia fusionne pour en tirer le sens), sans toucher aux paroles ni aux sous-titres.
CHECKS['syrinx>theia'] = async (w) => {
  const { oreilleEssai } = await import('../src/valhalla/syrinx/index.ts');
  const { bandeSon } = await import('../src/valhalla/syrinx/bande-son.ts');
  const { analyseEssai, fausseOreille } = await import('./syrinx-outils-essai.ts');
  const { fusionner } = await import('../src/valhalla/theia/video-contexte.ts');
  const { o, appels } = fausseOreille(() => analyseEssai());
  oreilleEssai(o);
  try {
    const son = join(w.home, 'bande.mp3'); writeFileSync(son, 'son');
    const lignes = await bandeSon(son, { home: w.home });
    assert.ok(lignes.some((l) => l.src === 'musique') && lignes.some((l) => l.src === 'sons'), 'la musique et les sons reconnus sortent de l\'écoute');
    assert.equal(appels[0].op.ecouter, null, 'la parole n\'est pas refaite : elle vient déjà de l\'analyse de la vidéo');
    assert.equal(appels[0].op.demander, null, 'aucun modèle de texte n\'est appelé');
    const fil = fusionner({ lines: [{ t: 1, text: 'bonjour', src: 'paroles' }, ...lignes], frames: [] });
    assert.match(fil, /🎵 musique, partie A · 120 BPM, do majeur \(71 %\)/, 'la musique est dans la ligne de temps de la vidéo');
    assert.match(fil, /🔊 verre cassé \(88 %\)/, 'les sons reconnus aussi');
    assert.match(fil, /🎙 bonjour/, 'les paroles sont inchangées');
  } finally { oreilleEssai(); }
};

CHECKS['mathesis>saga'] = async () => {
  const { monter, html } = await import('./mathesis-outils-essai.ts');
  const robots = { corps: 'User-agent: *\nDisallow:\n', type: 'text/plain' };
  const fait = 'Le volcan Piton de la Fournaise culmine à 2632 mètres sur l\'île de La Réunion, au sud-est.';
  const fait2 = 'Sur l\'île de La Réunion, le volcan Piton de la Fournaise culmine à 2632 mètres, au sud-est.';
  const { m, muninn } = monter({
    pages: { 'https://a.exemple.fr/robots.txt': robots, 'https://b.exemple.org/robots.txt': robots, 'https://a.exemple.fr/p': { corps: html('A', [fait]) }, 'https://b.exemple.org/q': { corps: html('B', [fait2]) } },
    resultats: () => ['https://a.exemple.fr/p', 'https://b.exemple.org/q'],
  });
  m.curiosite.signaler({ sujet: 'Piton de la Fournaise', origine: 'question_sans_reponse' });
  await m.tour({ manques: 1, revisites: 0 });
  const range = muninn.recall('Piton Fournaise 2632 mètres', 10).find((x) => x.tags.includes('confiance:confirmé'));
  assert.ok(range, 'ce qu\'Odin a appris tout seul est rangé dans la mémoire, confirmé par deux sources');
  // … puis l'adresse précise de la page (pour dire « c'est ici »).
  assert.match(range!.source ?? '', /^web:.*@\d{4}-\d{2}-\d{2}( https?:\/\/\S+)?$/, 'avec sa source et sa date');
  assert.equal(range!.origin, 'agent', 'jamais au rang de ce que tu as dit (« owner »)');
};

CHECKS['archytas>draupnir'] = async (w) => {
  const { moteurPour } = await import('../src/valhalla/archytas/module.ts');
  const m = moteurPour(w.home);
  await m.creer({ nom: 'Arroser le jardin', mission: 'arroser le matin', description: 'arrose le jardin', genre: 'declaratif', etapes: [], declencheurs: [{ genre: 'horaire', rythme: '0 7 * * *' }] });
  await m.creer({ nom: 'Code de nuit', mission: 'essai', description: 'code libre', genre: 'code', code: 'return 1', declencheurs: [{ genre: 'horaire', rythme: '0 3 * * *' }] });
  const l = w.v.automatismes.lignes().filter((x) => x.appli === 'archytas' && x.sorte !== 'veille');
  assert.ok(l.some((x) => x.nom === 'Script : Arroser le jardin'), 'le script déclaratif à déclencheur horaire est une tâche de Talos');
  assert.ok(!l.some((x) => /Code de nuit/.test(x.nom)), 'un script « code » ne devient jamais une tâche de Talos');
};
CHECKS['archytas>saga'] = async (w) => {
  const { brancherArchytas } = await import('../src/valhalla/archytas/liens.ts');
  const { moteurPour } = await import('../src/valhalla/archytas/module.ts');
  const { Mnemosyne } = await import('../src/muninn/store.ts');
  const { oublierSujetMemoire } = await import('../src/valhalla/odin.ts');
  const mem = new Mnemosyne(':memory:');
  const fiches: string[] = [], corbeille: string[] = [];
  brancherArchytas({
    home: w.home,
    muninn: { remember: (c, o, k, t, meta) => mem.remember(c, o, k, t, meta), oublierSujet: (s) => oublierSujetMemoire(mem, s) }, // le VRAI câblage d'odin.ts
    vault: { write: (p, _m, corps) => { fiches.push(`${p}\n${corps}`); return p; }, trash: (p) => { corbeille.push(p); return p; } },
  });
  try {
    const m = moteurPour(w.home);
    await m.creer({ nom: 'Relevé compteur', mission: 'noter le compteur', description: 'note le compteur, mot de passe: hunter2', genre: 'declaratif', etapes: [{ faire: 'action', module: 'skuld', action: 'liste', entree: {} } as never], declencheurs: [{ genre: 'manuel' }] });
    const souvenir = mem.profile('script:Relevé compteur').current.find((x) => x.subject === 'script:relevé compteur');
    assert.ok(souvenir, 'le résumé du script est gardé dans la mémoire');
    assert.doesNotMatch(souvenir!.content, /hunter2/, 'les secrets sont masqués');
    assert.ok(fiches.some((f) => /^Odin\/Applis\/Archytas\/Relevé compteur/.test(f) && /\[\[/.test(f)), 'une fiche au Cerveau, reliée aux applis utilisées');
    assert.ok(!fiches.some((f) => /hunter2/.test(f)));
    await m.supprimer('Relevé compteur');
    assert.ok(corbeille.some((p) => /Relevé compteur/.test(p)), 'supprimé : la fiche part à la corbeille');
    assert.ok(!mem.profile('script:Relevé compteur').current.some((x) => x.subject === 'script:relevé compteur'), 'et le souvenir est oublié');
  } finally { brancherArchytas(undefined); }
};
CHECKS['frigg>keryx'] = async (w) => {
  const { brancherSources } = await import('../src/valhalla/automatismes.ts');
  const { agendaPourChronos } = await import('../src/web/talos-api.ts');
  const { setValhalla } = await import('../src/valhalla/odin.ts');
  const { Proactif } = await import('../src/valhalla/keryx/proactif.ts');
  const { ecrireReglages, lireReglages } = await import('../src/valhalla/keryx/reglages.ts');
  const { configurerTrace } = await import('../src/valhalla/keryx/trace.ts');
  const debut = new Date(Date.now() + 20 * 60_000).toISOString();
  w.v.ctx('frigg').saveSettings({ bookings: [{ id: 'r1', service: 'Personnel', start: debut.slice(0, 16), end: debut.slice(0, 16), name: 'Dentiste', contact: '', status: 'confirmé', created: new Date().toISOString(), perso: true, rappel: 'aucun', debut }] });
  setValhalla(w.v); brancherSources({ agenda: agendaPourChronos() }); configurerTrace(w.home);
  try {
    ecrireReglages(w.home, { surveillances: [{ id: 's1', quoi: 'rappel_rdv', reglage: '30 min', actif: true }] });
    const dits: string[] = [];
    let calme: string | undefined = 'heures calmes';
    const p = new Proactif({ notifyOwner: async (t) => { dits.push(t); }, quietNow: () => calme }, () => lireReglages(w.home));
    assert.equal(await p.passer(), 0, 'pendant les heures calmes, rien ne part');
    calme = undefined;
    assert.equal(await p.passer(), 1);
    assert.match(dits[0], /Rendez-vous bientôt : « Rendez-vous : Dentiste/, 'Kéryx rappelle le rendez-vous de Chronos');
    assert.equal(await p.passer(), 0, 'une seule fois');
  } finally { setValhalla(undefined); brancherSources({ agenda: undefined }); }
};
CHECKS['theia>champollion'] = async (w) => {
  const { zip } = await import('../src/files/zip.ts');
  const { resolveFile } = await import('../src/valhalla/modules/dvalinn.ts');
  const corps = '<office:text><text:p>Facture du plombier : 240 euros, à payer avant le 30 novembre.</text:p></office:text>';
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body>${corps}</office:body></office:document-content>`;
  const f = resolveFile(w.v.ctx('champollion'), 'atelier:facture.odt').abs;
  writeFileSync(f, zip([{ name: 'mimetype', data: Buffer.from('application/vnd.oasis.opendocument.text'), store: true }, { name: 'content.xml', data: Buffer.from(content) }]));
  const r = await w.v.act('champollion', 'lire', { fichier: 'atelier:facture.odt' });
  assert.match(r.text, /Facture du plombier : 240 euros/, 'le texte du document OpenDocument est lu');
  assert.match(r.text, /lu nativement/, 'par le lecteur de documents de Théia, sans logiciel de bureautique');
  assert.ok(!w.ran.some((c) => /soffice|libreoffice|pdftotext/.test(c)), 'aucun outil de bureautique lancé');
};
CHECKS['eir>pronoia'] = async (w) => {
  const { moteurPronoia } = await import('../src/valhalla/pronoia/index.ts');
  const { oublierRelais } = await import('../src/valhalla/pronoia/branchement.ts');
  oublierRelais();
  w.v.module('pronoia')!.start!(w.v.ctx('pronoia'));
  const p = moteurPronoia(w.home)!;
  w.v.ctx('eir').emit('mesure', { cpu: 12, mem: 40, disque: 81 });
  assert.ok(await until(() => p.magasin.etat.evenements.some((e) => e.appli === 'eir' && e.type === 'disque_occupe' && e.valeur === 81 && e.seuil === 95)), 'l\'occupation du disque mesurée par Hygie rejoint Prónoia');
  w.v.ctx('eir').emit('mesure', { cpu: 12, mem: 40, disque: 82 });
  await wait(60);
  assert.equal(p.magasin.etat.evenements.filter((e) => e.appli === 'eir').length, 1, 'au plus une mesure gardée par heure');
  p.couper(); oublierRelais();
  w.v.ctx('eir').emit('mesure', { cpu: 12, mem: 40, disque: 83 });
  await wait(60);
  assert.equal(p.magasin.etat.evenements.filter((e) => e.appli === 'eir').length, 1, 'Prónoia coupée : rien n\'est reçu');
};

test('tous les liens entre applis sont automatiques, et chacun a sa vérification', () => {
  assert.ok(LINKS.length >= 32);
  assert.deepEqual(LINKS.filter((l) => l.auto !== true).map((l) => `${l.from}>${l.to}`), [], 'aucun lien « à activer »');
  assert.deepEqual(LINKS.map((l) => `${l.from}>${l.to}`).filter((k) => !CHECKS[k]), [], 'chaque lien annoncé est vérifié');
  assert.deepEqual(Object.keys(CHECKS).filter((k) => !LINKS.some((l) => `${l.from}>${l.to}` === k)), [], 'pas de vérification orpheline');
  const w = world();
  try {
    const ids = new Set(w.v.modules().map((m) => m.id));
    for (const l of LINKS) assert.ok(ids.has(l.from) && ids.has(l.to), `applis du lien ${l.from}>${l.to} connues`);
    for (const u of USAGES) for (const c of u.chain) assert.ok(ids.has(c), `usage « ${u.need} » : appli ${c} connue`);
  } finally { w.end(); }
});

// Ce que ce système ne peut pas faire, dit par l'appli elle-même : le moteur VPN d'Odin ne tourne que sous Linux
// (modules/gjoll.ts, engineReady) ; sous Windows, Tirésias ne lit pas encore la santé des disques (modules/durinn.ts).
const santeDisques = process.platform === 'win32' ? 'Windows : Tirésias ne lit pas encore la santé des disques de cette machine (voulu, il le dit)' : false;
const PAS_ICI: Record<string, string | false> = {
  'gjoll>garmr': process.platform !== 'linux' ? `le moteur VPN d'Odin ne tourne que sous Linux (cette machine : ${process.platform})` : false,
  'durinn>forseti': santeDisques, 'durinn>sindri': santeDisques, 'durinn>askr': santeDisques, 'durinn>hel': santeDisques,
};
for (const l of LINKS) {
  test(`lien ${l.from} → ${l.to} (${l.kind}) : quand ${l.when}, ${l.does}`, { skip: PAS_ICI[`${l.from}>${l.to}`] ?? false }, async () => {
    const w = world();
    try { await CHECKS[`${l.from}>${l.to}`](w); } finally { w.end(); }
  });
}

test('Vénus : santé de Venus (en marche, lectures, disque presque plein)', () => {
  const t = santeText({ ok: true, name: 'Venus', version: '3.2', uptime: 3 * 86400, scanning: true, playing: 2, disk: { free: 40e9, total: 1e12 } });
  assert.match(t, /Venus 3\.2 en marche depuis 3 j/); assert.match(t, /2 lecture/); assert.match(t, /analyse/); assert.match(t, /40\.0 Go libres sur 1000 Go ⚠️ presque plein/);
  assert.doesNotMatch(santeText({ ok: true, uptime: 7200, disk: { free: 5e11, total: 1e12 } }), /presque plein/);
});
