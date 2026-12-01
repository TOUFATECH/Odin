// Méduse, après ses réponses du 01/12 (corrections du 02/12) :
// - une adresse des listes reste bannie 24 h tout de suite ; l'alerte dit qu'elle A ÉTÉ bannie et pour combien de temps,
//   et porte « Débannir <adresse> » ; pas bannie (protégée, Cerbère indisponible…) : « Pas bannie : <raison> », sans
//   « Débannir ». La pastille se relit chez Cerbère : la fin d'un bannissement n'est plus « bannie ».
// - « Débannir » passe par Cerbère (son action, sans la changer), avec la même question que chez lui, l'adresse relue dans
//   l'alerte ; au propriétaire seul ; une adresse débannie n'est plus rebannie toute seule (l'alerte propose « Bannir »).
// - les listes : une fois par jour ; après un échec, au plus une fois par heure ; une horloge qui recule ou saute ne bloque
//   pas pour toujours et ne fait pas de rafale ; « Mettre à jour les listes » passe tout de suite.
// - « Mettre à jour les listes » et « Analyser » : au propriétaire seul ; Argos (bouton ou tâche quotidienne) continue.
// Aucune vraie commande (lanceur imité), aucun vrai téléchargement (fetch remplacé), aucun nom demandé au DNS.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Valhalla } from '../src/valhalla/service.ts';
import { geri, listesDues, prochainEssaiListes } from '../src/valhalla/modules/geri.ts';
import { garmr } from '../src/valhalla/modules/garmr.ts';
import { argos } from '../src/valhalla/modules/argos.ts';
import { lireDetections } from '../src/valhalla/geri/console.ts';
import type { Module } from '../src/valhalla/types.ts';

const SS = [
  'tcp   0 0 10.0.0.20:51001 203.0.113.66:443 users:(("mineur",pid=4243,fd=3))',
  'tcp   0 0 10.0.0.20:51002 100.64.0.5:443 users:(("tunnel",pid=4244,fd=3))',
].join('\n');
const H = 3_600_000;

function monde(o: { modules?: Module[]; fetch?: (u: string) => Promise<Response>; listes?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'odin-geri-debannir-')), lance: string[] = [], sorties: string[] = [];
  const horloge = { t: Date.parse('2026-12-02T10:00:00Z') };
  const v = new Valhalla(home, o.modules ?? [geri, garmr], {
    run: async (cmd, args) => { lance.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: cmd === 'ss' ? SS : /command -v/.test(args.join(' ')) ? '/usr/bin/x' : '', err: '' }; },
    fetch: (async (u: string | URL) => { sorties.push(String(u)); if (o.fetch) return o.fetch(String(u)); throw new Error('réseau coupé par l\'essai'); }) as unknown as typeof fetch,
    notify: async () => {}, autonomy: () => 'equilibre', now: () => new Date(horloge.t),
  });
  const c = v.ctx('geri');
  if (o.listes !== false) { writeFileSync(join(c.dir, 'listes.txt'), '203.0.113.66\n100.64.0.0/10\n'); c.saveSettings({ listsAt: new Date(horloge.t).toISOString() }); }
  const nft = () => lance.filter((x) => x.startsWith('nft add element') || x.startsWith('nft delete element'));
  return { v, home, c, lance, sorties, horloge, nft, fin: () => { v.stop(); rmSync(home, { recursive: true, force: true }); } };
}
type Ligne = { ref: string; banni?: boolean; etat?: string; debannir?: string | null; bannir: string | null; jusqua?: number; pasBannie?: string; dst: string };
const lignes = async (w: ReturnType<typeof monde>) => ((await w.v.act('geri', 'alertes', { heures: 168 })).data as { lignes: Ligne[] }).lignes.filter((x) => x.ref.startsWith('m:'));

test('Méduse : l\'adresse des listes est bannie 24 h tout de suite ; l\'alerte le dit et porte « Débannir » ; pas bannie : la raison, sans « Débannir »', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    assert.deepEqual(w.nft(), ['nft add element inet odin garmr4 { 203.0.113.66 timeout 86400s }'], 'bannie 24 h, comme avant ; jamais l\'adresse partagée de l\'opérateur');
    const al = w.v.alerts({ module: 'geri' });
    const b = al.find((x) => x.title === 'mineur parle à une adresse malveillante')!, p = al.find((x) => x.title === 'tunnel parle à une adresse malveillante')!;
    const d = lireDetections(w.c.dir).lignes, db = d.find((x) => x.ip === '203.0.113.66')!, dp = d.find((x) => x.ip === '100.64.0.5')!;
    assert.match(String(b.detail), /Bannie par Cerbère pendant 24 heures\. « Débannir 203\.0\.113\.66 » la libère\./);
    assert.deepEqual(b.fix, { module: 'geri', action: 'debannir', label: 'Débannir 203.0.113.66', input: { detection: db.id } });
    assert.match(String(p.detail), /Pas bannie : adresse partagée de l'opérateur/); assert.equal(p.fix, undefined, 'pas bannie : aucun « Débannir »');
    assert.equal(db.jusqua, w.horloge.t + 24 * H, 'la fin est lue chez Cerbère'); assert.match(String(dp.pasBannie), /adresse partagée/);
    // La console : la ligne bannie porte « Débannir », la pastille et sa fin ; l'autre dit pourquoi.
    const l = await lignes(w), lb = l.find((x) => x.dst === '203.0.113.66')!, lp = l.find((x) => x.dst === '100.64.0.5')!;
    assert.equal(lb.etat, 'bannie'); assert.equal(lb.banni, true); assert.equal(lb.debannir, '203.0.113.66'); assert.equal(lb.bannir, null); assert.equal(lb.jusqua, w.horloge.t + 24 * H);
    assert.equal(lp.etat, 'pas bannie'); assert.equal(lp.debannir, null); assert.equal(lp.banni, false); assert.match(String(lp.pasBannie), /adresse partagée/);
    // Le passage suivant ne la rebannit pas (avant : la récidive multipliait la durée toutes les 45 secondes).
    w.horloge.t += 45_000; await geri.watch!.run(w.c);
    assert.equal(w.nft().length, 1, 'déjà bannie : pas rebannie');
    assert.equal(lireDetections(w.c.dir).lignes.find((x) => x.ip === '203.0.113.66')!.n, 2);
  } finally { w.fin(); }
});

test('Méduse : Cerbère indisponible — « Pas bannie », sans « Débannir » (il propose « Bannir », avec ton accord)', async () => {
  const w = monde({ modules: [geri] });
  try {
    await geri.watch!.run(w.c);
    const a = w.v.alerts({ module: 'geri' }).find((x) => x.title === 'mineur parle à une adresse malveillante')!;
    assert.match(String(a.detail), /Pas bannie : Cerbère n'a pas pu la bannir/);
    assert.equal(a.fix?.action, 'bannir'); assert.notEqual(a.fix?.action, 'debannir');
    const l = (await lignes(w)).find((x) => x.dst === '203.0.113.66')!;
    assert.equal(l.etat, 'pas bannie'); assert.equal(l.debannir, null); assert.equal(l.banni, false);
  } finally { w.fin(); }
});

test('Méduse : « Débannir » — la question de Cerbère, l\'adresse de l\'alerte, Cerbère défait ; la ligne dit « débannie » ; plus rebannie toute seule', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    const id = lireDetections(w.c.dir).lignes.find((x) => x.ip === '203.0.113.66')!.id;
    const q = String(geri.actions.find((a) => a.id === 'debannir')!.grave!({ detection: id }, w.c));
    const qCerbere = String(garmr.actions.find((a) => a.id === 'debannir')!.grave!({ ip: '203.0.113.66' }));
    assert.ok(q.startsWith(qCerbere), `la même question que Cerbère : ${q}`);
    // Pas le propriétaire : refusé, rien de défait.
    for (const o of [{ auto: true }, { by: 'réflexe' as const }, { by: 'odin' as const }, { qui: 'member' as const }, { qui: 'guest' as const }, { marque: true }, { de: 'forseti' }]) {
      const r = await w.v.act('geri', 'debannir', { detection: id, ip: '198.51.100.9' }, o);
      assert.equal(r.ok, false, JSON.stringify(o)); assert.equal(r.data, undefined);
    }
    assert.ok(!w.nft().some((x) => x.startsWith('nft delete')), 'rien de défait');
    // Le propriétaire : l'adresse est celle de l'alerte, pas celle de la page.
    const r = await w.v.act('geri', 'debannir', { detection: id, ip: '198.51.100.9' });
    assert.equal(r.ok, true, r.text); assert.match(r.text, /203\.0\.113\.66 est débannie/);
    assert.deepEqual(w.nft().filter((x) => x.startsWith('nft delete')), ['nft delete element inet odin garmr4 { 203.0.113.66 }']);
    let l = (await lignes(w)).find((x) => x.dst === '203.0.113.66')!;
    assert.equal(l.etat, 'débannie'); assert.equal(l.banni, false); assert.equal(l.debannir, null); assert.equal(l.bannir, '203.0.113.66', '« Bannir » reproposé');
    // La connexion continue : la veille ne la rebannit pas ; une alerte neuve le dit et propose « Bannir ».
    w.horloge.t += 45_000; await geri.watch!.run(w.c);
    assert.equal(w.nft().filter((x) => x.startsWith('nft add')).length, 1, 'pas rebannie toute seule');
    const a = w.v.alerts({ module: 'geri' }).find((x) => /Pas bannie : tu l'as débannie/.test(String(x.detail)));
    assert.ok(a, 'l\'alerte dit pourquoi'); assert.equal(a.fix?.action, 'bannir'); assert.equal(a.fix?.label, 'Bannir 203.0.113.66');
    // Il la rebannit lui-même (son accord) : bannie, et la veille peut de nouveau la bannir d'elle-même.
    assert.equal((await w.v.act('geri', 'bannir', { detection: id, minutes: 60 })).ok, true);
    l = (await lignes(w)).find((x) => x.dst === '203.0.113.66')!;
    assert.equal(l.etat, 'bannie'); assert.equal(l.debannir, '203.0.113.66');
    assert.deepEqual(w.c.settings.debannies, []);
  } finally { w.fin(); }
});

test('Méduse : la pastille ne ment pas — à la fin du bannissement (relue chez Cerbère), la ligne dit « bannissement fini »', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    w.horloge.t += 25 * H; // Cerbère : le bannissement est fini
    const l = (await lignes(w)).find((x) => x.dst === '203.0.113.66')!;
    assert.equal(l.banni, false); assert.equal(l.etat, 'fini'); assert.equal(l.debannir, null); assert.equal(l.bannir, '203.0.113.66');
    const p = (await w.v.act('geri', 'pivot', { ip: '203.0.113.66' })).data as { machine: { banni: unknown }; historique: { detections: Array<{ banni: boolean }> } };
    assert.equal(p.machine.banni, null); assert.equal(p.historique.detections[0].banni, false, 'l\'historique non plus');
  } finally { w.fin(); }
});

test('Méduse : les listes — une fois par jour ; après un échec, au plus une fois par heure ; l\'horloge ne bloque ni n\'emballe ; « Mettre à jour » passe tout de suite', async () => {
  // Pur.
  const t = Date.parse('2026-12-02T10:00:00Z'), iso = (x: number) => new Date(x).toISOString();
  assert.equal(listesDues({}, t), true, 'jamais téléchargées');
  assert.equal(listesDues({ listsAt: iso(t - 23 * H) }, t), false); assert.equal(listesDues({ listsAt: iso(t - 25 * H) }, t), true);
  assert.equal(listesDues({ listsAt: iso(t - 25 * H), listsEchecAt: iso(t - 59 * 60_000) }, t), false, 'échec il y a 59 min : on attend');
  assert.equal(listesDues({ listsAt: iso(t - 25 * H), listsEchecAt: iso(t - 61 * 60_000) }, t), true, 'échec il y a plus d\'une heure : on réessaie');
  assert.equal(listesDues({ listsAt: iso(t + 400 * 24 * H) }, t), true, 'une réussite « dans le futur » (horloge revenue en arrière) ne bloque pas');
  assert.equal(listesDues({ listsEchecAt: iso(t + 30 * 24 * H) }, t), true, 'un échec « dans le futur » ne bloque pas');
  assert.equal(listesDues({ listsAt: 'pas une date', listsEchecAt: 12 }, t), true);
  assert.equal(prochainEssaiListes({ listsEchecAt: iso(t - 10 * 60_000) }, t), t + 50 * 60_000);
  assert.equal(prochainEssaiListes({ listsAt: iso(t - H) }, t), t + 23 * H);
  // La veille, hors ligne : deux demandes (les deux listes), puis rien pendant une heure (avant : toutes les 45 s).
  let enLigne = false;
  const w = monde({ listes: false, fetch: async (u) => { if (!enLigne) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }); return new Response(u.includes('firehol') ? '198.51.100.0/24\n' : '203.0.113.99\n'); } });
  try {
    await geri.watch!.run(w.c);
    assert.equal(w.sorties.length, 2); assert.match(String(w.c.settings.listsErreur), /ENOTFOUND/);
    for (let i = 0; i < 79; i++) { w.horloge.t += 45_000; await geri.watch!.run(w.c); } // 59 min 15 s
    assert.equal(w.sorties.length, 2, 'aucun nouvel essai pendant l\'heure');
    let det = (await w.v.act('geri', 'detections', {})).data as { erreurListes: string; prochain: number | null; listesAt: number | null };
    assert.match(det.erreurListes, /ENOTFOUND/); assert.equal(det.listesAt, null); assert.equal(det.prochain, Date.parse(String(w.c.settings.listsEchecAt)) + H);
    w.horloge.t += 60_000; await geri.watch!.run(w.c);
    assert.equal(w.sorties.length, 4, 'une heure après : un essai');
    // L'horloge recule d'un jour : un seul essai, pas de rafale.
    w.horloge.t -= 24 * H; await geri.watch!.run(w.c); await geri.watch!.run(w.c); await geri.watch!.run(w.c);
    assert.equal(w.sorties.length, 6, 'horloge revenue en arrière : un essai, puis l\'attente reprend');
    // « Mettre à jour les listes » à sa demande : tout de suite, même pendant l'attente.
    const r1 = await w.v.act('geri', 'listes', {});
    assert.equal(r1.ok, false); assert.match(r1.text, /n'ont pas pu être téléchargées.*ENOTFOUND/); assert.equal(w.sorties.length, 8);
    enLigne = true;
    const r2 = await w.v.act('geri', 'listes', {});
    assert.equal(r2.ok, true, r2.text); assert.match(r2.text, /🛰 2 réseaux/); assert.equal(w.sorties.length, 10);
    assert.equal(w.c.settings.listsErreur, undefined, 'la réussite efface l\'erreur'); assert.equal(w.c.settings.listsEchecAt, undefined);
    // Une réussite remet le rythme d'une fois par jour.
    for (let i = 0; i < 10; i++) { w.horloge.t += 2 * H; await geri.watch!.run(w.c); }
    assert.equal(w.sorties.length, 10, 'à jour : rien pendant 20 h');
    w.horloge.t += 5 * H; await geri.watch!.run(w.c);
    assert.equal(w.sorties.length, 12, 'un jour après : les deux listes');
    assert.deepEqual([...new Set(w.sorties)].sort(), ['https://feodotracker.abuse.ch/downloads/ipblocklist.txt', 'https://iplists.firehol.org/files/firehol_level1.netset'], 'les mêmes adresses');
    det = (await w.v.act('geri', 'detections', {})).data as { erreurListes: string; prochain: number | null; listesAt: number | null };
    assert.equal(det.erreurListes, ''); assert.equal(det.listesAt, w.horloge.t);
  } finally { w.fin(); }
});

test('Méduse : « Mettre à jour les listes » et « Analyser » au propriétaire seul ; Argos (son bouton, sa tâche quotidienne) continue', async () => {
  const w = monde({ modules: [geri, garmr, argos], fetch: async () => new Response('203.0.113.99\n') });
  try {
    for (const o of [{ auto: true }, { by: 'réflexe' as const }, { by: 'odin' as const }, { qui: 'member' as const }, { qui: 'guest' as const }, { marque: true }, { de: 'forseti' }]) {
      for (const [a, i] of [['listes', {}], ['analyser', { cible: '0.0.0.0' }]] as const) {
        const r = await w.v.act('geri', a, i, o);
        assert.equal(r.ok, false, `${a} ${JSON.stringify(o)}`); assert.match(r.text, /seul le propriétaire/); assert.equal(r.data, undefined);
      }
    }
    assert.deepEqual(w.sorties, [], 'rien n\'est sorti');
    // Le propriétaire : « Analyser » une adresse qui n'est pas d'Internet (rien n'est demandé dehors) répond.
    const an = await w.v.act('geri', 'analyser', { cible: '0.0.0.0' });
    assert.equal(an.ok, true, an.text); assert.match(an.text, /Rien n'est demandé/);
    // Argos : son bouton « Vérifier et mettre à jour » (propriétaire) et sa tâche quotidienne (Talos l'appelle comme lui).
    const ar = await w.v.act('argos', 'maj_sources', {}, { by: 'toi' }); // comme Talos lance une tâche (automatismes.ts)
    assert.match(ar.text, /✓ Méduse — 🛰 \d+ réseaux/, ar.text); assert.equal(w.sorties.length, 2);
    // Lancé par une automatisation ou un réflexe : Méduse refuse (rien ne sort), Argos le dit.
    const ar2 = await w.v.act('argos', 'maj_sources', {}, { by: 'réflexe' });
    assert.match(ar2.text, /⚠ Méduse/); assert.equal(w.sorties.length, 2);
  } finally { w.fin(); }
});
