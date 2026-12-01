// Sphinx · lot « parité » : l'export du journal, la garde du journal sur le disque, le cache et les réponses.
// Ce qui est essayé ici :
//  - « exporter_journal » : un fichier de tableur (CSV) dans la RÉPONSE, au propriétaire en personne seulement (un membre,
//    une automatisation, un autre assistant, un invité, une conversation marquée sont refusés par la garde, sans rien lire) ;
//    filtres comme à l'écran ; un jour gardé sur le disque ; un jour inconnu refusé ; une case qui ressemble à une formule
//    est désamorcée ; taille bornée ; aucun fichier n'est écrit pour l'export ;
//  - « reglages » : le cache (taille, durées, réponse expirée servie), la durée d'une réponse bloquée, les questions
//    « ANY », la garde du journal (disque, jours) ; vide = inchangé ; une valeur fausse et RIEN n'est écrit ; sans ces
//    réglages, tout est exactement comme avant (valeurs d'usine) ; le cache en marche suit le réglage ;
//  - le ménage du journal : une horloge qui saute en avant n'efface pas les derniers jours écrits ;
//  - la vue lue sans session (écran de la maison) ne reçoit rien de plus.
// Aucun paquet vers Internet : le DNS d'essai écoute sur 127.0.0.1, port libre ; aucune question n'en sort.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { DEFAULTS, type LogEntry } from '../src/valhalla/vidarr/server.ts';
import { DnsCache } from '../src/valhalla/vidarr/resolve.ts';
import { TYPE, query, respond, rdata, parse } from '../src/valhalla/vidarr/wire.ts';
import { AMONT_RACINE, AMONT_SECOURS, EXPORT_MAX, caseCsv, dnsServer, joursAEffacer, joursGardes, journalCsv, vidarr } from '../src/valhalla/modules/vidarr.ts';
import { Valhalla } from '../src/valhalla/service.ts';
import { auNomDe, setVerificateur } from '../src/valhalla/sso/acces.ts';
import { origineDemande } from '../src/valhalla/vidarr/appareils.ts';
import { REFUS } from './reseau-r1-commun.ts';

const dossiers: string[] = [], odins: Valhalla[] = [];
after(() => { for (const v of odins) v.stop(); AMONT_RACINE.essai = undefined; AMONT_SECOURS.essai = undefined; for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
const nour = { login: 'nour', name: 'Nour', groups: ['famille'] };

function tousLesFichiers(d: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) out.push(...tousLesFichiers(p)); else out.push(p); }
  return out;
}

/** Un Odin d'essai avec Sphinx seul : DNS sur 127.0.0.1 (port libre) ; la racine est simulée (elle répond à tout, en mémoire). */
async function monde() {
  const home = mkdtempSync(join(tmpdir(), 'sphinx-export-')); dossiers.push(home);
  setVerificateur(() => undefined);
  AMONT_RACINE.essai = { roots: [{ host: '192.0.2.250', port: 53 }], ask: async (q) => { const m = parse(q); return respond(m, { an: [{ name: m.qd[0].name, type: TYPE.A, ttl: 300, data: rdata.a('198.51.100.9') }], aa: true, ra: false }); } };
  AMONT_SECOURS.essai = async () => { throw new Error('essai : aucun secours'); };
  const v = new Valhalla(home, [vidarr()], { run: async () => ({ code: 1, out: '', err: 'essai : aucune commande' }), fetch: (async () => { throw new Error('essai : aucune sortie réseau'); }) as unknown as typeof fetch, notify: async () => {}, autonomy: () => 'equilibre', now: () => new Date() });
  odins.push(v); const ctx = v.ctx('vidarr');
  ctx.saveSettings({ listen: ['127.0.0.1'] });
  mkdirSync(join(ctx.dir, 'listes'), { recursive: true });
  writeFileSync(join(ctx.dir, 'listes', 'pubs.txt'), '||annonces.example^\n');
  const act = (a: string, i: Record<string, unknown> = {}, o?: Parameters<Valhalla['act']>[3]) => v.act('vidarr', a, i, o);
  assert.equal((await act('demarrer', { port: 0 })).ok, true);
  const demande = (nom: string, ip: string, type = TYPE.A) => dnsServer()!.handle(query(nom, type, { id: 9 }), ip);
  return { v, ctx, home, act, demande, fin: () => { v.stop(); AMONT_RACINE.essai = undefined; AMONT_SECOURS.essai = undefined; } };
}

test('Sphinx · export du journal : un fichier CSV dans la réponse, au propriétaire seul, filtré comme l\'écran', async () => {
  const w = await monde();
  try {
    await w.demande('www.site.example', '10.0.0.21');
    await w.demande('annonces.example', '10.0.0.21');
    await w.demande('=cmd.example', '10.0.0.22');
    const avant = tousLesFichiers(w.home).sort();
    const r = await w.act('exporter_journal', {});
    assert.equal(r.ok !== false, true, r.text);
    const f = r.data as { nom: string; type: string; contenu: string; lignes: number; coupe: boolean };
    assert.match(f.nom, /^sphinx-journal-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.match(f.type, /^text\/csv/);
    const l = f.contenu.trim().split('\n');
    assert.equal(l[0], 'heure,adresse,machine,type,nom,resultat,code,liste,regle,reponse,ms,serveur');
    assert.equal(f.lignes, 3); assert.equal(l.length, 4); assert.equal(f.coupe, false);
    assert.ok(l.some((x) => x.includes('"annonces.example"') && x.includes('"bloqué"')), 'le blocage est dans le fichier');
    assert.ok(l.some((x) => x.includes('"\'=cmd.example"')), 'un nom qui ressemble à une formule est désamorcé');
    // Filtré comme l'écran : « Bloqués », puis une seule machine.
    const b = (await w.act('exporter_journal', { filtre: 'bloque' })).data as { lignes: number; contenu: string };
    assert.equal(b.lignes, 1); assert.match(b.contenu, /annonces\.example/);
    const m = (await w.act('exporter_journal', { machine: '10.0.0.22' })).data as { lignes: number };
    assert.equal(m.lignes, 1);
    assert.deepEqual(tousLesFichiers(w.home).filter((x) => /\.csv$/i.test(x)), [], 'aucun fichier CSV écrit sur Odin');
    assert.ok(tousLesFichiers(w.home).every((x) => avant.includes(x) || /qui-a-fait|journal|historique|VIDARR|alexandrie/i.test(x)), 'seuls le journal et « qui a fait quoi » bougent');
    // Noté « qui a fait quoi ».
    assert.match((await w.act('qui_a_fait', { n: 5 })).text, /Exporter le journal/);
  } finally { w.fin(); }
});

test('Sphinx · export du journal : refusé par la garde à tous ceux qui ne sont pas le propriétaire en personne', async () => {
  const w = await monde();
  try {
    await w.demande('www.site.example', '10.0.0.21');
    const a = w.v.module('vidarr')!.actions.find((x) => x.id === 'exporter_journal')!;
    assert.deepEqual([a.read, a.external, a.proprietaireSeul, a.grave], [true, true, true, undefined]);
    const pasLui: Array<Parameters<Valhalla['act']>[3]> = [{ auto: true, by: 'automatisation' }, { auto: true, by: 'assistant' }, { by: 'réflexe' }, { by: 'odin' }, { qui: 'member' }, { qui: 'guest' }, { qui: 'owner', marque: true }];
    for (const o of pasLui) {
      const r = await w.act('exporter_journal', {}, o);
      assert.equal(r.ok, false, JSON.stringify(o)); assert.match(r.text, REFUS); assert.equal(r.data, undefined, 'rien du journal dans le refus');
    }
    // Un membre connecté à l'interface, depuis son propre appareil : refusé aussi (le journal de la maison est au propriétaire).
    const rm = await auNomDe(nour, () => origineDemande.run('10.0.0.21', () => w.act('exporter_journal', {})));
    assert.equal(rm.ok, false); assert.match(rm.text, REFUS); assert.equal(rm.data, undefined);
    // La vue lue sans session (l'écran de la maison) ne reçoit rien de l'export.
    const vue = JSON.stringify(await w.v.module('vidarr')!.view!(w.ctx, new URLSearchParams()));
    assert.ok(!/joursDisque|sphinx-journal-|heure,adresse,machine/.test(vue), 'la vue ne porte ni l\'export ni la liste des jours');
  } finally { w.fin(); }
});

test('Sphinx · export d\'un jour gardé sur le disque ; un jour inconnu ou mal écrit est refusé', async () => {
  const w = await monde();
  try {
    const dir = join(w.ctx.dir, 'journal'); mkdirSync(dir, { recursive: true });
    const e: LogEntry = { t: Date.parse('2026-11-20T10:00:00Z'), client: '10.0.0.30', name: 'ancien.example', type: 'A', status: 'ok', ms: 4, rcode: 'NOERROR' };
    writeFileSync(join(dir, '2026-11-20.jsonl'), `${JSON.stringify(e)}\n${JSON.stringify({ ...e, name: 'ancien2.example' })}\npas du json\n`);
    const vu = (await w.act('dns_vu', { vue: 'journal' })).data as { joursDisque: string[] };
    assert.ok(vu.joursDisque.includes('2026-11-20'), 'le jour est proposé à l\'export');
    const r = await w.act('exporter_journal', { jour: '2026-11-20' });
    const f = r.data as { nom: string; lignes: number; contenu: string };
    assert.equal(f.nom, 'sphinx-journal-2026-11-20.csv'); assert.equal(f.lignes, 2); assert.match(f.contenu, /ancien2\.example/);
    for (const jour of ['2026-11-19', '../../secret', '2026-11-20.jsonl']) {
      const x = await w.act('exporter_journal', { jour });
      assert.equal(x.ok, false, jour); assert.match(x.text, /pas gardé/);
    }
    // Un membre ne voit pas la liste des jours.
    const m = await auNomDe(nour, () => origineDemande.run('10.0.0.30', () => w.act('dns_vu', { vue: 'journal' })));
    assert.deepEqual((m.data as { joursDisque: string[] }).joursDisque, []);
  } finally { w.fin(); }
});

test('Sphinx · CSV : cases sûres et taille bornée (pur)', () => {
  assert.equal(caseCsv('=1+1'), '"\'=1+1"'); assert.equal(caseCsv('+x'), '"\'+x"'); assert.equal(caseCsv('-x'), '"\'-x"'); assert.equal(caseCsv('@x'), '"\'@x"');
  assert.equal(caseCsv('a"b'), '"a""b"'); assert.equal(caseCsv('ligne\nsuite'), '"ligne suite"'); assert.equal(caseCsv(7), '"7"');
  const e = (k: number): LogEntry => ({ t: 1_700_000_000_000 + k, client: '10.0.0.5', name: `n${k}.example`, type: 'A', status: 'ok', ms: 1, rcode: 'NOERROR' });
  const tous = Array.from({ length: 30 }, (_x, k) => e(k));
  const c = journalCsv(tous, { ...EXPORT_MAX, lignes: 10 });
  assert.equal(c.lignes, 10); assert.equal(c.coupe, true);
  const l = c.texte.trim().split('\n');
  assert.match(l[1], /n20\.example/, 'les plus récentes, remises dans l\'ordre'); assert.match(l[10], /n29\.example/);
  const o = journalCsv(tous, { ...EXPORT_MAX, octets: 600 });
  assert.equal(o.coupe, true); assert.ok(Buffer.byteLength(o.texte) <= 700);
  // Relecture : une formule derrière des blancs en tête, et les octets comptés pour de vrai (pas en caractères).
  assert.equal(caseCsv(' =1+1'), '"\' =1+1"'); assert.equal(caseCsv('\t=1+1'), '"\'\t=1+1"'); assert.equal(caseCsv('\u00a0@x'), '"\'\u00a0@x"'); assert.equal(caseCsv('a=b'), '"a=b"');
  const lourds = Array.from({ length: 50 }, (_x, k) => ({ ...e(k), clientName: 'éééééééééééééééééééé' }));
  const ob = journalCsv(lourds, { ...EXPORT_MAX, octets: 2000 });
  assert.ok(Buffer.byteLength(ob.texte) <= 2000, `${Buffer.byteLength(ob.texte)} octets`);
  // Des lignes abîmées (relues du disque) sont sautées, sans faire tomber l'export.
  const abimees = [null, 5, 'texte', { t: 'pas une heure' }, { t: 1e20 }, { t: 1_700_000_000_000, client: 42 }, e(1)] as unknown as LogEntry[];
  const ab = journalCsv(abimees);
  assert.equal(ab.lignes, 2, ab.texte); assert.match(ab.texte, /n1\.example/);
});

test('Sphinx · export d\'un jour très chargé : seules les dernières lignes sont lues ; lignes abîmées sautées', async () => {
  const w = await monde();
  try {
    const dir = join(w.ctx.dir, 'journal'); mkdirSync(dir, { recursive: true });
    const n = EXPORT_MAX.lignes + 5000, base = Date.parse('2026-11-21T00:00:00Z');
    const lignes: string[] = [];
    for (let k = 0; k < n; k++) lignes.push(JSON.stringify({ t: base + k, client: '10.0.0.31', name: `q${k}.example`, type: 'A', status: 'ok', ms: 1, rcode: 'NOERROR' }));
    lignes.splice(n - 3, 0, 'null', '{"t":"pas une heure","name":"x"}', '{"t":', '42');
    writeFileSync(join(dir, '2026-11-21.jsonl'), `${lignes.join('\n')}\n`);
    const r = await w.act('exporter_journal', { jour: '2026-11-21' });
    assert.equal(r.ok, true, r.text);
    const f = r.data as { lignes: number; coupe: boolean; contenu: string };
    assert.equal(f.lignes, EXPORT_MAX.lignes); assert.equal(f.coupe, true);
    assert.match(f.contenu, new RegExp(`q${n - 1}\\.example`), 'la plus récente est là');
    assert.doesNotMatch(f.contenu, /"q0\.example"/, 'les plus anciennes sont coupées');
    assert.ok(Buffer.byteLength(f.contenu) <= EXPORT_MAX.octets);
  } finally { w.fin(); }
});

test('Sphinx · réglages du cache, des réponses et du journal : vide = inchangé, faux = rien d\'écrit, le cache en marche suit', async () => {
  const w = await monde();
  try {
    // Éteint (jamais réglé) = exactement comme avant : les valeurs d'usine.
    const sv = async () => ((await w.act('dns_vu', { vue: 'serveurs' })).data as { avance: Record<string, unknown> }).avance;
    assert.deepEqual(await sv(), { cacheTaille: DEFAULTS.cache.size, cacheMin: DEFAULTS.cache.minTtl, cacheMax: DEFAULTS.cache.maxTtl, optimiste: DEFAULTS.cache.optimistic, ttlBloque: DEFAULTS.blockTtl, refuseAny: DEFAULTS.refuseAny, limite: DEFAULTS.rateLimit });
    assert.deepEqual([DEFAULTS.cache, DEFAULTS.blockTtl, DEFAULTS.refuseAny], [{ size: 10_000, minTtl: 0, maxTtl: 86400, optimistic: true }, 10, true], 'les valeurs d\'usine n\'ont pas bougé');
    assert.equal(joursGardes(undefined), 7); assert.equal(joursGardes('abc'), 7); assert.equal(joursGardes(0), 7);
    // Vide = inchangé (un formulaire qui envoie toutes les cases vides ne change rien et le dit).
    const vides = { cache_taille: '', cache_min: '', cache_max: '', cache_optimiste: '', ttl_bloque: '', refuser_any: '', journal_disque: '', journal_jours: '' };
    const r0 = await w.act('reglages', vides);
    assert.equal(r0.ok, false); assert.match(r0.text, /rien à changer/);
    // Une seule valeur fausse : rien n'est écrit.
    const avant = JSON.stringify(w.ctx.settings);
    for (const mauvais of [{ cache_taille: -1 }, { cache_taille: 1.5 }, { cache_min: 4000 }, { cache_max: 10 }, { cache_optimiste: 'peut-être' }, { ttl_bloque: 99999 }, { refuser_any: 'vrai' }, { journal_jours: 0 }, { journal_jours: 366 }, { journal_disque: 'oui', cache_min: 9999 }, { cache_min: 3600, cache_max: 120 }]) {
      const r = await w.act('reglages', mauvais);
      assert.equal(r.ok, false, JSON.stringify(mauvais));
    }
    assert.equal(JSON.stringify(w.ctx.settings), avant, 'rien n\'est écrit');
    // Des valeurs justes : écrites, et le cache en marche les suit tout de suite.
    for (let k = 0; k < 5; k++) await w.demande(`n${k}.example`, '10.0.0.40');
    assert.equal(dnsServer()!.cache.size, 5);
    const r = await w.act('reglages', { cache_taille: 3, cache_min: 60, cache_max: 600, cache_optimiste: 'non', ttl_bloque: 30, refuser_any: 'non' });
    assert.equal(r.ok, true, r.text);
    assert.deepEqual(await sv(), { cacheTaille: 3, cacheMin: 60, cacheMax: 600, optimiste: false, ttlBloque: 30, refuseAny: false, limite: DEFAULTS.rateLimit });
    assert.deepEqual(dnsServer()!.cache.o.max, 3); assert.equal(dnsServer()!.cache.o.optimistic, false);
    for (let k = 0; k < 6; k++) await w.demande(`m${k}.example`, '10.0.0.40');
    assert.ok(dnsServer()!.cache.size <= 3, 'la nouvelle taille est tenue');
    // La réponse bloquée porte la nouvelle durée ; « ANY » n'est plus refusé.
    const out = parse((await w.demande('annonces.example', '10.0.0.40'))!);
    assert.equal(out.an[0].ttl, 30);
    const any = parse((await w.demande('n1.example', '10.0.0.40', TYPE.ANY))!);
    assert.notEqual(any.rcode, 4, 'ANY accepté');
    // Le journal : sur le disque ou non, combien de jours.
    assert.equal((await w.act('reglages', { journal_jours: 30 })).ok, true);
    assert.equal(w.ctx.settings.retention, 30);
    assert.equal(((await w.act('dns_vu', { vue: 'journal' })).data as { garde: { jours: number } }).garde.jours, 30);
    assert.equal((await w.act('reglages', { journal_disque: 'non' })).ok, true);
    assert.equal(w.ctx.settings.journal, false);
    const dir = join(w.ctx.dir, 'journal'), n0 = tousLesFichiers(w.ctx.dir).filter((x) => x.startsWith(dir)).map((x) => statSync(x).size).join();
    await w.demande('plus.example', '10.0.0.40');
    assert.equal(tousLesFichiers(w.ctx.dir).filter((x) => x.startsWith(dir)).map((x) => statSync(x).size).join(), n0, 'plus rien n\'est écrit sur le disque');
    // Un membre ne règle rien.
    const rm = await auNomDe(nour, () => origineDemande.run('10.0.0.40', () => w.act('reglages', { journal_disque: 'oui' })));
    assert.equal(rm.ok, false); assert.match(rm.text, REFUS); assert.equal(w.ctx.settings.journal, false);
  } finally { w.fin(); }
});

test('Sphinx · le cache réglé en marche : la taille réduite renvoie les plus anciennes (pur)', () => {
  const c = new DnsCache({ max: 10, minTtl: 0, maxTtl: 86400, optimistic: true, now: () => 0 });
  for (let k = 0; k < 6; k++) c.put(c.key(`n${k}.example`, TYPE.A), respond(parse(query(`n${k}.example`, TYPE.A)), { an: [{ name: `n${k}.example`, type: TYPE.A, ttl: 300, data: rdata.a('198.51.100.1') }] }), 'essai');
  c.regler({ max: 2, minTtl: 0, maxTtl: 86400, optimistic: false });
  assert.equal(c.size, 2);
  assert.ok(c.get(c.key('n5.example', TYPE.A)), 'la plus récente reste');
  assert.equal(c.get(c.key('n0.example', TYPE.A)), undefined);
});

test('Sphinx · ménage du journal : une horloge qui saute en avant n\'efface pas les derniers jours écrits', () => {
  // Un jour écrit par jour, du 2026-11-01 au 2026-11-28 (Odin en marche tous les jours).
  const jour = (d: Date) => `${d.toISOString().slice(0, 10)}.jsonl`;
  const suite = (de: string, n: number) => Array.from({ length: n }, (_x, k) => jour(new Date(Date.parse(`${de}T12:00:00Z`) + k * 86400_000)));
  const f = [...suite('2026-11-01', 28), 'autre.txt'];
  // Comme avant le lot, en marche normale : tout ce qui est plus vieux que 7 jours avant aujourd'hui part (rien d'autre).
  const ancienneRegle = (l: string[], auj: string, g: number) => { const lim = new Date(Date.parse(`${auj}T12:00:00Z`) - g * 86400_000).toISOString().slice(0, 10); return l.filter((x) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(x) && x.slice(0, 10) < lim).sort(); };
  assert.deepEqual(joursAEffacer(f, '2026-11-28', 7), ancienneRegle(f, '2026-11-28', 7), 'en marche normale : exactement comme avant');
  assert.deepEqual(joursAEffacer(f, '2026-11-28', 7), suite('2026-11-01', 20));
  // L'horloge saute de 4 ans en avant et y reste plusieurs jours : chaque jour, les 7 derniers jours vraiment écrits restent.
  let disque = joursAEffacer(f, '2026-11-28', 7).reduce((l, x) => l.filter((y) => y !== x), f);
  for (const [k, auj] of ['2030-11-28', '2030-11-29', '2030-11-30'].entries()) {
    disque = [...disque, `${auj}.jsonl`];
    const out = joursAEffacer(disque, auj, 7); disque = disque.filter((x) => !out.includes(x));
    const vrais = disque.filter((x) => x.startsWith('2026-'));
    assert.equal(vrais.length, 7 - k, `jour ${k + 1} du saut : seul ce que la vraie date aurait effacé part (${vrais.join(' ')})`);
  }
  // L'horloge revient : les jours écrits pendant le saut (« dans le futur ») ne font rien effacer de plus.
  const retour = joursAEffacer([...suite('2026-11-22', 7), '2030-11-28.jsonl'], '2026-11-29', 7);
  assert.deepEqual(retour, [], 'retour à la vraie date : la semaine écrite reste');
  // Une horloge qui recule n'efface rien.
  assert.deepEqual(joursAEffacer(f, '2020-01-01', 7), []);
  // Long arrêt d'Odin (30 jours) : rien le jour du retour, puis le vieux part dès que 7 nouveaux jours sont écrits.
  let d2 = suite('2026-11-01', 10);
  for (const auj of suite('2026-12-11', 8).map((x) => x.slice(0, 10))) { const out = joursAEffacer(d2, auj, 7); d2 = d2.filter((x) => !out.includes(x)); d2 = [...d2, `${auj}.jsonl`]; }
  assert.equal(d2.filter((x) => x.startsWith('2026-11-')).length, 0, `après 7 jours de marche, le vieux est parti (${d2.join(' ')})`);
  assert.deepEqual(joursAEffacer(f, 'pas une date', 7), []);
});

test('Sphinx · baisser la durée de garde dit ce qui sera effacé, et demande son accord ; éteindre la garde n\'efface rien', async () => {
  const w = await monde();
  try {
    const dir = join(w.ctx.dir, 'journal'); mkdirSync(dir, { recursive: true });
    const auj = new Date(); const j = (n: number) => { const d = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() - n, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    for (let n = 1; n <= 40; n++) writeFileSync(join(dir, `${j(n)}.jsonl`), '{}\n');
    assert.equal((await w.act('reglages', { journal_jours: 90 })).ok, true, 'monter : sans question');
    const a = w.v.module('vidarr')!.actions.find((x) => x.id === 'reglages')!;
    const q = a.grave!({ journal_jours: 30 }, w.ctx);
    assert.match(String(q), /10 jours déjà gardés sur le disque \(du .+ au .+\) seront effacés/, String(q));
    assert.equal(a.grave!({ journal_jours: 365 }, w.ctx), undefined);
    assert.equal(a.grave!({ journal_jours: '' }, w.ctx), undefined);
    assert.equal(a.grave!({ cache_taille: 5 }, w.ctx), undefined, 'les autres réglages ne demandent rien de plus');
    assert.match(String(a.grave!({ journal_jours: 1 }, w.ctx)), /39 jours déjà gardés/);
    // Par le chemin de la page (la route demande « confirm » quand c'est grave) : une automatisation est refusée.
    const auto = await w.act('reglages', { journal_jours: 1 }, { auto: true });
    assert.equal(auto.ok, false); assert.equal(readdirSync(dir).length, 40, 'rien d\'effacé sans lui');
    // Éteindre la garde : rien d'effacé, et c'est dit.
    const off = await w.act('reglages', { journal_disque: 'non' });
    assert.match(off.text, /Les jours déjà gardés restent sur le disque/);
    assert.equal(readdirSync(dir).length, 40);
  } finally { w.fin(); }
});

test('Sphinx · relecture : les valeurs extrêmes permises ne rendent pas le DNS inutilisable ; régler pendant qu\'il répond ne perd rien', async () => {
  const w = await monde();
  try {
    let amont = 0; const ask = AMONT_RACINE.essai!.ask!; AMONT_RACINE.essai!.ask = async (q, ...r) => { amont++; return ask(q, ...r); };
    // Cache de 0 : rien n'est gardé, mais chaque question a sa réponse (elle va dehors à chaque fois).
    assert.equal((await w.act('reglages', { cache_taille: 0 })).ok, true);
    for (let k = 0; k < 3; k++) { const r = parse((await w.demande('zero.example', '10.0.0.50'))!); assert.equal(r.rcode, 0); assert.equal(r.an.length, 1); }
    assert.equal(amont, 3); assert.equal(dnsServer()!.cache.size, 0);
    // Durée minimale au plus haut (une heure) : une réponse gardée une heure au plus ; « Vider » (ou tout réglage) l'oublie.
    assert.equal((await w.act('reglages', { cache_taille: 100, cache_min: 3600, cache_max: 3600 })).ok, true);
    await w.demande('fige.example', '10.0.0.50'); await w.demande('fige.example', '10.0.0.50');
    assert.equal(amont, 4, 'la seconde vient du cache');
    assert.equal((await w.act('vider_cache', {})).ok, true); await w.demande('fige.example', '10.0.0.50');
    assert.equal(amont, 5, 'vidé : la réponse est redemandée');
    // Réglé pendant que le DNS répond : aucune question perdue, la mémoire reste bornée par la nouvelle taille.
    const vol = Array.from({ length: 200 }, (_x, k) => w.demande(`vol${k}.example`, `10.0.1.${1 + (k % 200)}`));
    const reg = w.act('reglages', { cache_taille: 10, cache_min: 0, cache_max: 86400 });
    const reps = await Promise.all(vol); assert.equal((await reg).ok, true);
    assert.ok(reps.every((x) => x && parse(x).an.length === 1), 'toutes les questions ont leur réponse');
    for (let k = 0; k < 50; k++) await w.demande(`apres${k}.example`, '10.0.0.51');
    assert.ok(dnsServer()!.cache.size <= 10, `taille ${dnsServer()!.cache.size}`);
  } finally { w.fin(); }
});
