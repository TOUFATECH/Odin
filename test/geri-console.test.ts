// Méduse : la console de sécurité (ses lignes du classeur : « une seule console qui relie alerte → paquets → machine →
// historique, et des cas d'enquête » ; « blocage avec ton accord »). Méduse note ses alertes (adresse des listes, port de
// pirate), lit celles d'Ariane PAR SES ACTIONS (ici une Ariane d'essai qui répond comme la vraie), propose de bannir
// par Cerbère (le vrai, pare-feu imité : aucune vraie commande), ouvre des enquêtes. Rien ne sort sur Internet.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Valhalla } from '../src/valhalla/service.ts';
import { geri } from '../src/valhalla/modules/geri.ts';
import { garmr } from '../src/valhalla/modules/garmr.ts';
import { MAX_DETECTIONS, lireDetections, noterDetection } from '../src/valhalla/geri/console.ts';
import type { Module } from '../src/valhalla/types.ts';

const SS = [
  'tcp   0 0 10.0.0.20:51000 203.0.113.70:4444 users:(("mineur --token abcdef0123456789",pid=4242,fd=3))',
  'tcp   0 0 10.0.0.20:51001 203.0.113.66:443 users:(("navigateur",pid=4243,fd=3))',
  'tcp   0 0 10.0.0.20:51002 10.0.0.9:4444 users:(("local",pid=4244,fd=3))',
].join('\n');

/** Une Ariane d'essai : les mêmes actions et la même forme de réponse que la vraie (journal des alertes, anomalies, règles). */
const ALERTE_ARIANE = { id: 7, at: Date.now() - 60_000, paquet: 42, sid: 9100006, rev: 1, msg: 'Accès depuis Internet à un service sensible <script>alert(1)</script>', classe: 'x', priorite: 1, src: '198.51.100.23', sport: 50000, dst: '10.0.0.20', dport: 22, proto: 'TCP', bannir: '198.51.100.23' };
const appels: string[] = [];
const ariane: Module = {
  id: 'ran', name: 'Ariane', family: 'Sécurité', what: 'essai', does: [], words: [],
  actions: [
    { id: 'journal', label: 'Journaux', what: 'essai', read: true, proprietaireSeul: true, run: (_c: unknown, i: Record<string, unknown>) => { appels.push(`journal ${String(i.sorte)} ${String(i.ip ?? '')}`); return { text: 'ok', data: { sorte: i.sorte, lignes: i.sorte === 'alertes' && (!i.ip || i.ip === '198.51.100.23') ? [ALERTE_ARIANE] : i.sorte === 'tls' ? [{ site: 'exemple.fr' }] : [] } }; } },
    { id: 'anomalies', label: 'Anomalies', what: 'essai', read: true, proprietaireSeul: true, run: () => ({ text: 'ok', data: [{ sorte: 'balayage de ports', src: '198.51.100.40', dst: '10.0.0.20', detail: '30 portes essayées en 10 minutes', n: 30, debut: Date.now() - 120_000, fin: Date.now() - 60_000 }] }) },
    { id: 'regles', label: 'Règles', what: 'essai', read: true, proprietaireSeul: true, run: () => ({ text: '7 règle(s) en service' }) },
  ],
  view: () => ({ sections: [] }),
} as unknown as Module;

function monde() {
  const home = mkdtempSync(join(tmpdir(), 'odin-geri-console-')), lance: string[] = [], sorties: string[] = [];
  appels.length = 0;
  const v = new Valhalla(home, [geri, garmr, ariane], {
    run: async (cmd, args) => { lance.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: cmd === 'ss' ? SS : /command -v/.test(args.join(' ')) ? '/usr/bin/x' : '', err: '' }; },
    fetch: (async (u: string | URL) => { sorties.push(String(u)); throw new Error('réseau coupé par l\'essai'); }) as unknown as typeof fetch,
    notify: async () => {}, autonomy: () => 'equilibre',
  });
  const c = v.ctx('geri');
  writeFileSync(join(c.dir, 'listes.txt'), '203.0.113.66\n'); c.saveSettings({ listsAt: new Date().toISOString() });
  return { v, home, c, lance, sorties, fin: () => { v.stop(); rmSync(home, { recursive: true, force: true }); } };
}

test('Méduse : la veille note ses alertes ; l\'adresse des listes est bannie (lien d\'avant), le port de pirate est seulement PROPOSÉ', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    let d = lireDetections(w.c.dir).lignes;
    assert.deepEqual(d.map((x) => [x.sorte, x.ip, x.port, Boolean(x.banni)]), [['port', '203.0.113.70', 4444, false], ['liste', '203.0.113.66', 443, true]]);
    assert.ok(!d.some((x) => x.ip === '10.0.0.9'), 'une adresse de la maison n\'est pas notée');
    assert.ok(w.lance.some((c) => /nft add element inet odin garmr4 \{ 203\.0\.113\.66 timeout 86400s \}/.test(c)), 'adresse des listes : bannie 24 h (le lien d\'avant, gardé)');
    assert.ok(!w.lance.some((c) => /203\.0\.113\.70/.test(c)), 'port de pirate : rien n\'est banni tout seul');
    const a = w.v.alerts({ module: 'geri' }).find((x) => /port 4444/.test(x.title));
    assert.deepEqual(a?.fix, { module: 'geri', action: 'bannir', label: 'Bannir 203.0.113.70', input: { detection: d[0].id } }, 'l\'alerte porte le bouton « Bannir », rien de plus');
    assert.doesNotMatch(a!.title, /abcdef0123456789/, 'le jeton de la ligne de commande est masqué dans l\'alerte');
    // Revue : le compte monte, pas de ligne de plus.
    await geri.watch!.run(w.c);
    d = lireDetections(w.c.dir).lignes;
    assert.equal(d.length, 2); assert.equal(d[0].n, 2);
    assert.deepEqual(w.sorties, [], 'rien n\'est sorti sur Internet (listes déjà à jour)');
  } finally { w.fin(); }
});

test('Méduse : la console réunit ses alertes et celles d\'Ariane (lues par ses actions), masquées ; acquitter les cache', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    const r = await w.v.act('geri', 'alertes', {});
    assert.equal(r.ok, true, r.text);
    const l = (r.data as { lignes: Array<{ ref: string; source: string; titre: string; prog?: string; bannir: string | null; paquet?: number; niveau: string }> }).lignes;
    assert.deepEqual(l.map((x) => x.source).sort(), ['Ariane', 'Ariane', 'Méduse', 'Méduse']);
    const port = l.find((x) => x.titre.startsWith('Port de pirate'))!, ar = l.find((x) => x.ref === 'a:7')!, an = l.find((x) => x.ref.startsWith('n:'))!;
    assert.equal(port.bannir, '203.0.113.70'); assert.doesNotMatch(String(port.prog), /abcdef0123456789/, 'programme masqué');
    assert.equal(ar.paquet, 42); assert.equal(ar.niveau, 'critique'); assert.equal(ar.bannir, '198.51.100.23');
    assert.equal(an.bannir, null, 'une anomalie ne propose pas de bannir');
    assert.ok(appels.includes('journal alertes '), 'Ariane est lue par son action « journal »');
    // Acquitter : la ligne ne se montre plus par défaut ; « Montrer les acquittées » la remontre.
    const id = Number(port.ref.slice(2));
    assert.equal((await w.v.act('geri', 'acquitter', { detection: id })).ok, true);
    const apres = ((await w.v.act('geri', 'alertes', {})).data as { lignes: Array<{ ref: string }> }).lignes;
    assert.ok(!apres.some((x) => x.ref === port.ref));
    const tout = ((await w.v.act('geri', 'alertes', { acquittees: true })).data as { lignes: Array<{ ref: string; vu?: boolean }> }).lignes;
    assert.equal(tout.find((x) => x.ref === port.ref)?.vu, true);
    // Une période hors de la liste revient à 24 h.
    assert.equal(((await w.v.act('geri', 'alertes', { heures: 999 })).data as { heures: number }).heures, 24);
  } finally { w.fin(); }
});

test('Méduse : « Bannir » passe par Cerbère avec l\'adresse lue par Odin, jamais une adresse de la maison ; jamais sans le propriétaire', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    const port = lireDetections(w.c.dir).lignes.find((x) => x.sorte === 'port')!;
    const q = geri.actions.find((a) => a.id === 'bannir')!.grave!({ detection: port.id }, w.c);
    assert.match(String(q), /^bannir 203\.0\.113\.70 au pare-feu pendant 1 jour \(par Cerbère/, 'la question dit l\'adresse et la durée');
    assert.match(String(q), /Port de pirate/);
    // Pas le propriétaire : refusé, rien de banni.
    for (const o of [{ auto: true }, { by: 'réflexe' as const }, { by: 'odin' as const }, { qui: 'member' as const }, { marque: true }]) {
      const r = await w.v.act('geri', 'bannir', { detection: port.id, ip: '198.51.100.99' }, o);
      assert.equal(r.ok, false, JSON.stringify(o));
    }
    assert.ok(!w.lance.some((c) => /203\.0\.113\.70|198\.51\.100\.99/.test(c)));
    // Le propriétaire : l'adresse est celle de l'alerte, pas celle envoyée par la page.
    const r = await w.v.act('geri', 'bannir', { detection: port.id, ip: '198.51.100.99', minutes: 60 });
    assert.equal(r.ok, true, r.text);
    assert.ok(w.lance.some((c) => /nft add element inet odin garmr4 \{ 203\.0\.113\.70 timeout 3600s \}/.test(c)), 'banni 1 h par Cerbère');
    assert.ok(!w.lance.some((c) => /198\.51\.100\.99/.test(c)));
    assert.equal(lireDetections(w.c.dir).lignes.find((x) => x.id === port.id)?.banni, true);
    // Une adresse qui ne se bannit pas (partagée de l'opérateur) : refusée par Méduse avant Cerbère.
    const d = noterDetection(w.c.dir, { sorte: 'port', niveau: 'haute', prog: 'x', ip: '100.64.0.1', port: 4444, detail: 'essai' }, Date.now());
    const n = w.lance.length, r2 = await w.v.act('geri', 'bannir', { detection: d.id });
    assert.equal(r2.ok, false); assert.match(r2.text, /adresse partagée de l'opérateur/); assert.equal(w.lance.length, n);
    assert.equal((await w.v.act('geri', 'bannir', { detection: 99999 })).ok, false, 'une alerte inconnue : rien');
  } finally { w.fin(); }
});

test('Méduse : enquêtes — ouvrir depuis une alerte, joindre une alerte d\'Ariane, commenter, fermer ; le pivot relie tout', async () => {
  const w = monde();
  try {
    await geri.watch!.run(w.c);
    const port = lireDetections(w.c.dir).lignes.find((x) => x.sorte === 'port')!;
    const o = await w.v.act('geri', 'enquete_ouvrir', { titre: 'Mineur sur le serveur', description: 'vu ce matin', gravite: 'haute', alerte: `m:${port.id}` });
    assert.equal(o.ok, true, o.text); const id = (o.data as { id: number }).id;
    assert.equal((await w.v.act('geri', 'enquete_ajouter', { id, alerte: 'a:7' })).ok, true);
    assert.match((await w.v.act('geri', 'enquete_ajouter', { id, alerte: 'a:7' })).text, /déjà/, 'pas deux fois');
    assert.equal((await w.v.act('geri', 'enquete_ajouter', { id, alerte: 'a:999' })).ok, false, 'une alerte introuvable chez Ariane');
    assert.equal((await w.v.act('geri', 'enquete_commenter', { id, texte: 'mot de passe trouvé : password hunter2hunter2' })).ok, true);
    assert.equal((await w.v.act('geri', 'enquete_statut', { id, statut: 'fermée' })).ok, true);
    assert.equal((await w.v.act('geri', 'enquete_statut', { id, statut: 'perdue' })).ok, false);
    const e = (await w.v.act('geri', 'enquetes', { id })).data as { liste: Array<{ id: number; statut: string }>; enquete: { observables: string[]; evenements: Array<{ ref: string; titre: string }>; commentaires: Array<{ texte: string }>; historique: Array<{ quoi: string }>; statut: string } };
    assert.equal(e.enquete.statut, 'fermée');
    assert.deepEqual(e.enquete.observables, ['203.0.113.70', '198.51.100.23', '10.0.0.20']);
    assert.deepEqual(e.enquete.evenements.map((x) => x.ref), [`m:${port.id}`, 'a:7']);
    assert.doesNotMatch(e.enquete.commentaires[0].texte, /hunter2hunter2/, 'un secret collé dans un commentaire est masqué');
    assert.deepEqual(e.enquete.historique.map((h) => h.quoi.split(' :')[0]), ['enquête ouverte', 'alerte ajoutée', 'alerte ajoutée', 'alerte déjà dans l\'enquête', 'commentaire ajouté', 'statut']);
    // Le pivot : l'adresse d'Ariane → machine (rien n'est envoyé dehors), alertes d'Ariane, sites, enquêtes.
    const p = (await w.v.act('geri', 'pivot', { ip: '198.51.100.23' })).data as { machine: { maison: boolean; listes: boolean }; historique: { ariane: unknown[]; sites: string[]; enquetes: Array<{ id: number }> } };
    assert.equal(p.machine.maison, false); assert.equal(p.machine.listes, false);
    assert.equal(p.historique.ariane.length, 1); assert.deepEqual(p.historique.sites, ['exemple.fr']); assert.deepEqual(p.historique.enquetes.map((x) => x.id), [id]);
    const p2 = (await w.v.act('geri', 'pivot', { ip: '203.0.113.66' })).data as { machine: { listes: boolean; banni: { fois: number } | null }; historique: { connexions: unknown[]; detections: unknown[] } };
    assert.equal(p2.machine.listes, true); assert.ok(p2.machine.banni, 'bannie, lu dans Cerbère'); assert.equal(p2.historique.connexions.length, 1); assert.equal(p2.historique.detections.length, 1);
    assert.equal((await w.v.act('geri', 'pivot', { ip: 'pas une adresse' })).ok, false);
    assert.deepEqual(w.sorties, [], 'rien n\'est sorti sur Internet');
    // Pas le propriétaire : aucune lecture, aucune écriture.
    for (const [a, i] of [['enquetes', {}], ['alertes', {}], ['pivot', { ip: '198.51.100.23' }], ['enquete_ouvrir', { titre: 'x' }], ['enquete_commenter', { id, texte: 'x' }], ['acquitter', { detection: port.id }], ['detections', {}]] as const) {
      const r = await w.v.act('geri', a, i, { qui: 'member' }); assert.equal(r.ok, false, a); assert.equal(r.data, undefined, a);
    }
  } finally { w.fin(); }
});

test('Méduse : les alertes notées se rangent au NOMBRE (une horloge fausse n\'efface rien), et Méduse ne s\'emballe pas sur un texte piégé', () => {
  const dir = mkdtempSync(join(tmpdir(), 'odin-geri-det-'));
  try {
    const t0 = Date.now();
    for (let i = 0; i < MAX_DETECTIONS + 5; i++) noterDetection(dir, { sorte: 'port', niveau: 'haute', prog: `p${i}`, ip: '203.0.113.1', port: 4444, detail: 'x' }, i % 2 ? t0 - 365 * 86_400_000 : t0 + 365 * 86_400_000);
    const l = lireDetections(dir).lignes;
    assert.equal(l.length, MAX_DETECTIONS); assert.equal(l[0].prog, 'p5', 'les plus anciennes NOTÉES partent, pas d\'après l\'heure');
    const d = noterDetection(dir, { sorte: 'port', niveau: 'haute', prog: `${'a'.repeat(50_000)}\u0000<img src=x onerror=alert(1)>`, ip: '203.0.113.1', port: 99999, detail: 'x'.repeat(10_000) }, t0);
    assert.ok(d.prog.length <= 120 && d.detail.length <= 300 && d.port === 0, 'bornes tenues');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Méduse : la vue (lue sans session par l\'écran de la maison) ne montre rien de la console', async () => {
  const w = monde();
  try {
    const avant = JSON.stringify(await geri.view(w.c, new URLSearchParams())).replace(/\d+/g, '0');
    await geri.watch!.run(w.c);
    await w.v.act('geri', 'enquete_ouvrir', { titre: 'Enquête secrète', alerte: 'a:7' });
    const apres = JSON.stringify(await geri.view(w.c, new URLSearchParams()));
    assert.doesNotMatch(apres, /Enquête secrète|enquête|acquitt|198\.51\.100\.23|Port de pirate/i);
    const titres = (s: string) => (JSON.parse(s) as { sections: Array<{ title: string }>; tabs: string[] });
    assert.deepEqual(titres(apres).sections.map((x) => x.title), titres(avant).sections.map((x) => x.title));
    assert.deepEqual(titres(apres).tabs, titres(avant).tabs);
  } finally { w.fin(); }
});
