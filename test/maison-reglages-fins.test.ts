// Les réglages fins sans box (maquette validée, lot 49) : sur les appareils branchés sur le relais d'Odin, les valeurs
// fines (intensité, couleur, blanc, effet, vitesse, mode, consigne, position, classe d'un capteur) sont lues dans leur
// annonce et dans leurs messages, et les ordres partent au bon sujet, sous la forme que l'appareil attend. Rien n'est
// inventé : un appareil qui ne sait pas varier n'annonce pas d'intensité ; une valeur n'existe que lue ; un ordre hors
// des bornes ne part pas ; un réglage que l'appareil ne relit pas est dit « sans retour ». Les protections d'aujourd'hui
// restent, et une position qui ouvre un garage demande l'accord comme « ouvre ».
// Des appareils simulés sur le relais d'essai : rien n'a été essayé sur un vrai appareil.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/valhalla/modules/appareils.ts';
import * as R from '../src/valhalla/modules/appareils-reglages.ts';
import { reglagesDe, sensitive } from '../src/valhalla/modules/midgard.ts';
import type { ModCtx } from '../src/valhalla/types.ts';

const tpl = (x: unknown) => (x ? String(x).replace(/^~/, 'b/') : undefined);
const annonceDe = (type: string, c: Record<string, unknown>) => R.finsDeLAnnonce(type, c, tpl, tpl(c.state_topic), tpl(c.command_topic));

// ---------------------------------------------------------------- Pur : l'annonce
test('une lumière qui ne sait pas varier n\'annonce ni intensité, ni couleur, ni blanc ; un interrupteur non plus', () => {
  assert.equal(annonceDe('light', { state_topic: 'l/e', command_topic: 'l/c' }), undefined);
  assert.equal(annonceDe('light', { schema: 'json', state_topic: 'l/e', command_topic: 'l/c', supported_color_modes: ['onoff'] }), undefined);
  assert.equal(annonceDe('switch', { state_topic: 'p/e', command_topic: 'p/c', brightness_command_topic: 'p/b' }), undefined, 'un réglage de lumière sur une prise : ignoré');
  assert.equal(annonceDe('climate', { mode_command_topic: undefined }), undefined);
});

test('lumière au schéma simple : chaque réglage a son sujet, son échelle, ses bornes, sa liste ; les noms abrégés valent les noms en clair', () => {
  const f = annonceDe('light', { state_topic: 'l/e', command_topic: 'l/c', brightness_state_topic: 'l/b', brightness_command_topic: 'l/bc', brightness_scale: 100, rgb_state_topic: 'l/rgb', rgb_command_topic: 'l/rgbc', color_temp_state_topic: 'l/ct', color_temp_command_topic: 'l/ctc', min_mireds: 200, max_mireds: 400, effect_command_topic: 'l/fx', effect_list: ['a', 'b', 'a', ''] })!;
  assert.equal(f.schema, 'simple');
  assert.deepEqual(f.intensite, { canal: { etats: ['l/b'], cmd: 'l/bc' }, echelle: 100 });
  assert.deepEqual(f.couleur, { canal: { etats: ['l/rgb'], cmd: 'l/rgbc' }, modes: ['rgb'] });
  assert.deepEqual(f.blanc, { canal: { etats: ['l/ct'], cmd: 'l/ctc' }, min: 200, max: 400, kelvin: false });
  assert.deepEqual(f.effet, { canal: { cmd: 'l/fx' }, liste: ['a', 'b'] }, 'liste sans doublon ni nom vide ; sans sujet d\'état : sans retour');
  const g = annonceDe('light', { stat_t: '~e', cmd_t: '~c', bri_stat_t: '~b', bri_cmd_t: '~bc', bri_scl: 254 })!;
  assert.deepEqual(g.intensite, { canal: { etats: ['b/b'], cmd: 'b/bc' }, echelle: 254 }, 'abrégé et « ~ » compris');
  // Un gabarit de lecture illisible : la valeur n'est jamais lue ; un gabarit d'ordre illisible : le réglage ne se commande pas.
  const h = annonceDe('light', { brightness_state_topic: 'l/b', brightness_value_template: '{{ (value | int) * 2 }}', brightness_command_topic: 'l/bc', brightness_command_template: '{{ value }}{{ value }}' })!;
  assert.deepEqual(h.intensite!.canal, { etats: ['l/b'], lisible: false });
});

test('lumière au schéma JSON : un seul message JSON, modes de couleur annoncés, effets seulement s\'ils sont déclarés', () => {
  const f = annonceDe('light', { schema: 'json', state_topic: 'z/l', command_topic: 'z/l/set', brightness: true, brightness_scale: 254, supported_color_modes: ['xy', 'color_temp'], min_mireds: 150, max_mireds: 500, effect: true, effect_list: ['blink', 'breathe'] })!;
  assert.equal(f.schema, 'json');
  assert.deepEqual(f.intensite, { canal: { etats: ['z/l'], cle: 'brightness', cmd: 'z/l/set' }, echelle: 254 });
  assert.deepEqual(f.couleur?.modes, ['xy']); assert.equal(f.blanc?.min, 150); assert.deepEqual(f.effet?.liste, ['blink', 'breathe']);
  assert.equal(annonceDe('light', { schema: 'json', state_topic: 'z', command_topic: 'z/set', brightness: true, effect_list: ['x'] })!.effet, undefined, 'une liste sans « effect » : pas d\'effet');
});

test('ventilateur, clim, volet, capteur : ce que l\'annonce déclare, et rien d\'autre', () => {
  const v = annonceDe('fan', { state_topic: 'f/e', command_topic: 'f/c', percentage_state_topic: 'f/p', percentage_command_topic: 'f/pc', speed_range_min: 1, speed_range_max: 3, preset_mode_command_topic: 'f/m', preset_mode_state_topic: 'f/me', preset_modes: ['auto', 'nuit'] })!;
  assert.deepEqual(v.vitesse, { canal: { etats: ['f/p'], cmd: 'f/pc' }, bas: 1, haut: 3 });
  assert.deepEqual(v.preset?.liste, ['auto', 'nuit']);
  const c = annonceDe('climate', { temperature_command_topic: 'c/t', temperature_state_topic: 'c/s', temperature_state_template: '{{ value_json.target }}', current_temperature_topic: 'c/s', current_temperature_template: "{{ value_json['current'] }}", mode_command_topic: 'c/m', mode_state_topic: 'c/s', mode_state_template: '{{ value_json.mode }}', modes: ['off', 'heat', 'cool'], min_temp: 16, max_temp: 30, temp_step: 0.5 })!;
  assert.deepEqual(c.consigne, { canal: { etats: ['c/s'], cle: 'target', cmd: 'c/t' }, min: 16, max: 30, pas: 0.5, unite: '°C' });
  assert.deepEqual(c.mesure, { canal: { etats: ['c/s'], cle: 'current' }, unite: '°C' });
  assert.deepEqual(c.mode?.liste, ['off', 'heat', 'cool']);
  const sansBornes = annonceDe('climate', { temperature_command_topic: 'c/t' })!;
  assert.deepEqual([sansBornes.consigne?.min, sansBornes.consigne?.max, sansBornes.consigne?.bornesParDefaut], [7, 35, true], 'bornes du format standard, dites comme telles');
  const sansListe = annonceDe('climate', { mode_command_topic: 'c/m', mode_state_topic: 'c/me' })!;
  assert.equal(sansListe.mode?.canal.cmd, undefined, 'sans la liste des modes, aucun mode n\'est commandé (la liste standard n\'est pas supposée)');
  const p = annonceDe('cover', { command_topic: 'v/c', position_topic: 'v/p', set_position_topic: 'v/sp', position_open: 255, position_closed: 0 })!;
  assert.deepEqual(p.position, { canal: { etats: ['v/p'], cmd: 'v/sp' }, ouvert: 255, ferme: 0 });
  assert.equal(annonceDe('cover', { command_topic: 'v/c', state_topic: 'v/e' }), undefined, 'un volet sans position : aucune position');
  assert.deepEqual(annonceDe('binary_sensor', { state_topic: 'd/e', device_class: 'door' }), { schema: 'simple', classe: 'door' });
  assert.deepEqual(annonceDe('sensor', { state_topic: 's/e', dev_cla: 'temperature' }), { schema: 'simple', classe: 'temperature' });
  assert.equal(annonceDe('sensor', { state_topic: 's/e', device_class: 'Pas un code !' }), undefined);
});

test('les gabarits : ce qu\'Odin sait lire et remplir, et rien d\'autre', () => {
  assert.equal(R.cheminDuGabarit(undefined), '');
  assert.equal(R.cheminDuGabarit('{{ value }}'), '');
  assert.equal(R.cheminDuGabarit('{{value_json.a.b}}'), 'a.b');
  assert.equal(R.cheminDuGabarit("{{ value_json['x y'] | int }}"), 'x y');
  assert.equal(R.cheminDuGabarit('{{ value_json.a * 2 }}'), undefined);
  assert.equal(R.cheminDuGabarit('{% if value %}1{% endif %}'), undefined);
  assert.equal(R.gabaritOrdre(undefined), '{{ value }}');
  assert.equal(R.gabaritOrdre('{"t": {{ value | float }}}'), '{"t": {{ value | float }}}');
  assert.equal(R.gabaritOrdre('{{ value }} {{ value }}'), undefined);
  assert.equal(R.gabaritOrdre('{{ (value * 10) | int }}'), undefined);
});

test('les couleurs : conversions aller-retour et lecture de toutes les formes', () => {
  assert.equal(R.versHex(...R.hsVersRgb(0, 100)), '#ff0000');
  assert.equal(R.versHex(...R.hsVersRgb(120, 100)), '#00ff00');
  assert.deepEqual(R.rgbVersHs(0, 0, 255), [240, 100]);
  for (const hex of ['#ff0000', '#00ff00', '#0000ff', '#ff8800']) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), xy = R.rgbVersXy(r, g, b)!, back = R.xyVersRgb(...xy)!;
    back.forEach((c, i) => assert.ok(Math.abs(c - [r, g, b][i]) <= 24, `${hex} par x/y : ${back.map(Math.round)}`));
  }
  assert.equal(R.xyVersRgb(0, 0), undefined);
  const f = annonceDe('light', { schema: 'json', state_topic: 'z', command_topic: 'z/set', supported_color_modes: ['rgb'] })!;
  assert.deepEqual(R.lireReglages(f, 'z', JSON.stringify({ state: 'ON', color: { r: 255, g: 136, b: 0 } })), { couleur: '#ff8800' });
  assert.deepEqual(R.lireReglages(f, 'z', JSON.stringify({ state: 'ON', color: { h: 0, s: 100 } })), { couleur: '#ff0000' });
  const t = R.finsTasmota(3, 'cmnd/x/', ['stat/x/RESULT'])!;
  assert.deepEqual(R.lireReglages(t, 'stat/x/RESULT', '{"Color":"FF880000","Dimmer":40}'), { intensite: 40, couleur: '#ff8800' });
  assert.deepEqual(R.lireReglages(t, 'stat/x/RESULT', '{"Color":"255,136,0"}'), { couleur: '#ff8800' });
});

test('lire : seulement des valeurs vraies, dans l\'unité rendue ; un message muet ne change rien', () => {
  const f = annonceDe('light', { schema: 'json', state_topic: 'z', command_topic: 'z/set', brightness: true, supported_color_modes: ['color_temp'] })!;
  assert.deepEqual(R.lireReglages(f, 'z', '{"state":"ON","brightness":128,"color_temp":370}'), { intensite: 50, blanc: 2703 });
  assert.deepEqual(R.lireReglages(f, 'z', '{"state":"OFF"}'), {}, 'éteinte, sans intensité dite : rien (jamais un zéro inventé)');
  assert.deepEqual(R.lireReglages(f, 'z', '{"state":"ON","brightness":"beaucoup"}'), {});
  assert.deepEqual(R.lireReglages(f, 'autre', '{"brightness":10}'), {}, 'un autre sujet');
  assert.deepEqual(R.lireReglages(f, 'z', 'pas du JSON'), {});
  const v = annonceDe('fan', { command_topic: 'f/c', percentage_state_topic: 'f/p', percentage_command_topic: 'f/pc', speed_range_min: 1, speed_range_max: 3 })!;
  assert.deepEqual(['0', '1', '2', '3'].map((x) => R.lireReglages(v, 'f/p', x).vitesse), [0, 33, 67, 100]);
  const p = annonceDe('cover', { command_topic: 'v/c', position_topic: 'v/p', set_position_topic: 'v/sp', position_open: 255, position_closed: 0 })!;
  assert.equal(R.lireReglages(p, 'v/p', '51').position, 20);
  const c = annonceDe('climate', { temperature_command_topic: 'c/t', temperature_state_topic: 'c/s', temperature_state_template: '{{ value_json.target }}', current_temperature_topic: 'c/s', current_temperature_template: '{{ value_json.current }}', mode_state_topic: 'c/s', mode_state_template: '{{ value_json.mode }}', mode_command_topic: 'c/m', modes: ['off', 'heat'] })!;
  assert.deepEqual(R.lireReglages(c, 'c/s', '{"target":21.5,"current":19.8,"mode":"heat"}'), { consigne: 21.5, mode: 'heat', mesure: 19.8 });
  assert.deepEqual(R.lireReglages(c, 'c/s', '{"target":null}'), {});
});

test('commander : la bonne forme, les bornes, et ce qui ne se commande pas', () => {
  const dev = (type: string, kind: string, c: Record<string, unknown>) => ({ kind, commandTopic: tpl(c.command_topic), on: 'ON', off: 'OFF', fins: annonceDe(type, c) });
  const json = dev('light', 'lumière', { schema: 'json', state_topic: 'z', command_topic: 'z/set', brightness: true, brightness_scale: 254, supported_color_modes: ['xy', 'color_temp'], effect: true, effect_list: ['blink'] });
  assert.deepEqual(R.ordreFin(json, '50 %')!.envois, [{ sujet: 'z/set', contenu: '{"state":"ON","brightness":127}' }]);
  assert.deepEqual(R.ordreFin(json, '0 %')!.envois, [{ sujet: 'z/set', contenu: '{"state":"OFF"}' }]);
  assert.deepEqual(JSON.parse(R.ordreFin(json, '#ff0000')!.envois[0].contenu), { state: 'ON', color: R.rgbVersXy(255, 0, 0) && { x: R.rgbVersXy(255, 0, 0)![0], y: R.rgbVersXy(255, 0, 0)![1] } });
  assert.deepEqual(R.ordreFin(json, '2700K')!.envois, [{ sujet: 'z/set', contenu: '{"state":"ON","color_temp":370}' }]);
  assert.deepEqual(R.ordreFin(json, 'effet:BLINK')!.envois, [{ sujet: 'z/set', contenu: '{"state":"ON","effect":"blink"}' }], 'le nom de la liste de l\'appareil');
  assert.throws(() => R.ordreFin(json, 'effet:arc-en-ciel'), R.OrdreRefuse);
  assert.throws(() => R.ordreFin(json, '1000K'), R.OrdreRefuse, 'hors des bornes du blanc');
  assert.throws(() => R.ordreFin(json, '150 %'), R.OrdreRefuse);
  assert.throws(() => R.ordreFin(json, '#000000'), R.OrdreRefuse);
  // Lumière simple : le réglage, puis « allumé » (ordre du format standard) ; un gabarit d'ordre est rempli.
  const simple = dev('light', 'lumière', { state_topic: 'l/e', command_topic: 'l/c', brightness_command_topic: 'l/bc', brightness_command_template: '{"b": {{ value }}}', rgb_command_topic: 'l/rgb' });
  assert.deepEqual(R.ordreFin(simple, '100%')!.envois, [{ sujet: 'l/bc', contenu: '{"b": 255}' }, { sujet: 'l/c', contenu: 'ON' }]);
  assert.deepEqual(R.ordreFin(simple, '#102030')!.envois[0], { sujet: 'l/rgb', contenu: '16,32,48' });
  assert.equal(R.ordreFin(simple, '50 %')!.verifiable, false, 'sans sujet d\'état pour l\'intensité : sans retour');
  assert.throws(() => R.ordreFin(simple, '2700K'), /ne sait pas/, 'un code d\'Odin sur un appareil qui ne sait pas : refusé, rien ne part');
  // Sans aucun réglage : un nombre suit le chemin d'avant (il part tel quel), un code d'Odin est refusé.
  const nue = dev('light', 'lumière', { state_topic: 'l/e', command_topic: 'l/c' });
  assert.equal(R.ordreFin(nue, '40 %'), undefined); assert.throws(() => R.ordreFin(nue, '#ff0000'), R.OrdreRefuse); assert.equal(R.ordreFin(nue, 'TOGGLE'), undefined);
  const fan = dev('fan', 'ventilateur', { command_topic: 'f/c', percentage_command_topic: 'f/pc', speed_range_min: 1, speed_range_max: 3, preset_mode_command_topic: 'f/m', preset_modes: ['auto'] });
  assert.deepEqual(['10', '34 %', '100 %'].map((x) => R.ordreFin(fan, x)!.envois[0].contenu), ['1', '2', '3']);
  assert.deepEqual(R.ordreFin(fan, '0 %')!.envois, [{ sujet: 'f/c', contenu: 'OFF' }]);
  assert.deepEqual(R.ordreFin(fan, 'mode:auto')!.envois, [{ sujet: 'f/m', contenu: 'auto' }]);
  const clim = dev('climate', 'clim', { temperature_command_topic: 'c/t', temperature_command_template: '{{ value | float }}', min_temp: 16, max_temp: 30, temp_step: 0.5, mode_command_topic: 'c/m', modes: ['off', 'cool'] });
  assert.deepEqual(R.ordreFin(clim, '21,3 °')!.envois, [{ sujet: 'c/t', contenu: '21.5' }], 'arrondi au pas annoncé');
  assert.throws(() => R.ordreFin(clim, '40'), /16 à 30/, 'une consigne hors des bornes ne part pas');
  assert.throws(() => R.ordreFin(clim, '10'), R.OrdreRefuse);
  assert.deepEqual(R.ordreFin(clim, 'mode:cool')!.envois, [{ sujet: 'c/m', contenu: 'cool' }]);
  assert.throws(() => R.ordreFin(clim, 'mode:turbo'), R.OrdreRefuse);
  assert.deepEqual(R.marcheClim(clim.fins, false), { sujet: 'c/m', contenu: 'off' }); assert.equal(R.marcheClim(clim.fins, true), undefined, 'allumer : quel mode ? rien n\'est deviné');
  const volet = dev('cover', 'volet', { command_topic: 'v/c', position_topic: 'v/p', set_position_topic: 'v/sp', position_open: 255, position_closed: 0 });
  assert.deepEqual(R.ordreFin(volet, '20 %')!.envois, [{ sujet: 'v/sp', contenu: '51' }]);
  assert.equal(R.ordreFin(volet, 'stop'), undefined, 'un mot du volet part comme avant');
  const tas = { kind: 'lumière', commandTopic: 'cmnd/x/POWER1', on: 'ON', off: 'OFF', fins: R.finsTasmota(5, 'cmnd/x/', ['stat/x/RESULT', 'tele/x/STATE']) };
  assert.deepEqual(R.ordreFin(tas, '40 %')!.envois, [{ sujet: 'cmnd/x/Dimmer', contenu: '40' }]);
  assert.deepEqual(R.ordreFin(tas, '4000K')!.envois, [{ sujet: 'cmnd/x/CT', contenu: '250' }]);
  assert.deepEqual(R.ordreFin(tas, '#ff8800')!.envois, [{ sujet: 'cmnd/x/Color', contenu: '#FF8800' }]);
  assert.equal(R.finsTasmota(0, 'cmnd/x/', []), undefined); assert.equal(R.finsTasmota(1, 'cmnd/x/', [])!.couleur, undefined);
});

test('ce que voit un écran : des nombres, des codes, des listes, l\'heure de lecture ; ni sujet, ni gabarit, ni rien du relais', () => {
  const fins = annonceDe('climate', { temperature_command_topic: 'secret/t', temperature_state_topic: 'secret/s', current_temperature_topic: 'secret/c', mode_command_topic: 'secret/m', modes: ['off', 'heat'], min_temp: 16, max_temp: 30 })!;
  const vu = R.reglagesVus({ id: 'x', fins, valeurs: { consigne: 21 }, valeursA: { consigne: 1000 } }, 2000)!;
  assert.deepEqual(vu.reglages.consigne, { valeur: 21, vuA: 1000, lu: true, commande: true, min: 16, max: 30, pas: 1, unite: '°C' });
  assert.deepEqual(vu.reglages.mesure, { lu: true, commande: false, unite: '°C' }, 'pas lue : pas de valeur');
  assert.deepEqual(vu.reglages.mode, { lu: false, commande: true, liste: ['off', 'heat'] });
  assert.doesNotMatch(JSON.stringify(vu), /secret|\{\{/);
  assert.equal(R.reglagesVus({ id: 'y' }, 0), undefined);
});

// ---------------------------------------------------------------- Le relais d'essai : des appareils simulés
const recus: Array<[string, string]> = [];
const horloge = { t: Date.UTC(2026, 10, 30, 10) }, reglages: Record<string, unknown> = { port: 0 }, evenements: Array<Record<string, unknown>> = [];
const ctx = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: (_t: string, d: Record<string, unknown>) => evenements.push(d), now: () => new Date(horloge.t) } as unknown as ModCtx;
const pub = (sujet: string, x: string | Record<string, unknown>) => A.brokerOf()!.publish(sujet, typeof x === 'string' ? x : JSON.stringify(x));
const annonce = (type: string, obj: string, c: Record<string, unknown>) => pub(`decouverte/${type}/essai/${obj}/config`, { unique_id: `essai_${obj}`, name: `Appareil ${obj}`, ...c });
const dev = (id: string) => A.allDevices().find((d) => d.id === id);
async function attendre(f: () => boolean, ms = 3000) { for (let i = 0; i < ms / 20 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), 'attendu'); }
const vide = async () => { await new Promise((r) => setTimeout(r, 60)); recus.length = 0; };

before(async () => {
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctx);
  A.brokerOf()!.on('#', (m: { topic: string; payload: Buffer }) => { if (/\/(cmd|set|c|bc|pc|t|m|sp|Dimmer|CT|Color|POWER1)$/.test(m.topic) && !m.topic.includes('config')) recus.push([m.topic, m.payload.toString()]); });
  annonce('light', 'zl', { schema: 'json', state_topic: 'essai/zl', command_topic: 'essai/zl/set', brightness: true, brightness_scale: 254, supported_color_modes: ['color_temp', 'xy'] });
  annonce('light', 'nue', { state_topic: 'essai/nue', command_topic: 'essai/nue/cmd' });
  annonce('fan', 'f1', { state_topic: 'essai/f1', command_topic: 'essai/f1/cmd', percentage_state_topic: 'essai/f1/p', percentage_command_topic: 'essai/f1/pc', speed_range_min: 1, speed_range_max: 4 });
  annonce('climate', 'c1', { temperature_command_topic: 'essai/c1/t', temperature_state_topic: 'essai/c1/s', temperature_state_template: '{{ value_json.target }}', mode_state_topic: 'essai/c1/s', mode_state_template: '{{ value_json.mode }}', mode_command_topic: 'essai/c1/m', modes: ['off', 'heat', 'cool'], min_temp: 16, max_temp: 30, temp_step: 0.5 });
  annonce('cover', 'garage', { name: 'Porte du garage', command_topic: 'essai/garage/cmd', state_topic: 'essai/garage', position_topic: 'essai/garage/p', set_position_topic: 'essai/garage/sp' });
  annonce('cover', 'v1', { command_topic: 'essai/v1/cmd', state_topic: 'essai/v1', position_topic: 'essai/v1/p', set_position_topic: 'essai/v1/sp' });
  annonce('alarm_control_panel', 'al', { command_topic: 'essai/al/cmd', state_topic: 'essai/al' });
  annonce('binary_sensor', 'porte', { state_topic: 'essai/porte', device_class: 'door' });
  pub('tasmota/discovery/AABBCCDDEEFF/config', { ip: '192.0.2.60', dn: 'Ruban', fn: ['Ruban'], hn: 'ruban', mac: 'AABBCCDDEEFF', md: 'Module', t: 'ruban', ft: '%prefix%/%topic%/', tp: ['cmnd', 'stat', 'tele'], rl: [2], lt_st: 3, ofln: 'Offline', onln: 'Online', state: ['OFF', 'ON', 'TOGGLE', 'HOLD'] });
  await attendre(() => ['essai_zl', 'essai_nue', 'essai_f1', 'essai_c1', 'essai_garage', 'essai_v1', 'essai_al', 'essai_porte', 'tasmota_AABBCCDDEEFF_1'].every((x) => dev(x)));
});
after(() => { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; R.oublierAttentes(); });

test('relais : chaque ordre arrive au bon sujet, sous la bonne forme ; on/off d\'une lumière JSON en JSON', async () => {
  await vide();
  A.command(ctx, 'essai_zl', '50 %'); A.command(ctx, 'essai_zl', 'off'); A.command(ctx, 'essai_f1', '50 %'); A.command(ctx, 'essai_c1', '22'); A.command(ctx, 'essai_v1', '30 %');
  A.command(ctx, 'tasmota_AABBCCDDEEFF_1', '#00ff00'); A.command(ctx, 'tasmota_AABBCCDDEEFF_1', '25 %'); A.command(ctx, 'essai_nue', '40');
  await attendre(() => recus.length >= 8);
  assert.deepEqual(recus, [['essai/zl/set', '{"state":"ON","brightness":127}'], ['essai/zl/set', '{"state":"OFF"}'], ['essai/f1/pc', '2'], ['essai/c1/t', '22'], ['essai/v1/sp', '30'], ['cmnd/ruban/Color', '#00FF00'], ['cmnd/ruban/Dimmer', '25'], ['essai/nue/cmd', '40']]);
  assert.throws(() => A.command(ctx, 'essai_c1', '35'), /16 à 30/); assert.throws(() => A.command(ctx, 'essai_nue', '#ff0000'), /ne sait pas/);
  assert.throws(() => A.command(ctx, 'essai_porte', '40'), /ne reçoit pas/, 'un détecteur ne reçoit rien');
  await new Promise((r) => setTimeout(r, 60)); assert.equal(recus.length, 8, 'un ordre refusé : rien ne part');
});

test('relais : les valeurs relues sont rangées avec leur heure, confirment l\'ordre, et restent après une nouvelle annonce', async () => {
  R.oublierAttentes(); await vide();
  const c = A.commander('essai_c1', '21.5', horloge.t); assert.equal(c.verifiable, true);
  assert.deepEqual(reglagesDe({ id: 'essai_c1' }, horloge.t)?.attente, { consigne: { voulu: 21.5, depuis: horloge.t } }, 'envoyé, pas encore relu');
  horloge.t += 1000; pub('essai/c1/s', { target: 21.5, mode: 'heat' });
  await attendre(() => dev('essai_c1')?.valeurs?.consigne === 21.5);
  const vu = reglagesDe({ id: 'essai_c1' }, horloge.t)!;
  assert.deepEqual(vu.reglages.consigne, { valeur: 21.5, vuA: horloge.t, lu: true, commande: true, min: 16, max: 30, pas: 0.5, unite: '°C' });
  assert.equal(vu.attente, undefined, 'relu : confirmé');
  assert.equal(dev('essai_c1')?.state, 'heat', 'une clim sans sujet d\'état : son état est son mode lu');
  assert.ok(evenements.some((e) => e.id === 'essai_c1' && e.après === 'heat'));
  pub('essai/zl', { state: 'ON', brightness: 254, color_temp: 250 });
  await attendre(() => dev('essai_zl')?.valeurs?.intensite === 100);
  assert.equal(dev('essai_zl')?.valeurs?.blanc, 4000); assert.equal(dev('essai_zl')?.state, 'ON');
  pub('stat/ruban/RESULT', { POWER: 'ON', Dimmer: 25, Color: '00FF00' });
  await attendre(() => dev('tasmota_AABBCCDDEEFF_1')?.valeurs?.intensite === 25);
  assert.equal(dev('tasmota_AABBCCDDEEFF_1')?.valeurs?.couleur, '#00ff00');
  // Une lumière qui ne sait pas varier : aucun réglage, jamais une intensité.
  pub('essai/nue', 'ON'); await attendre(() => dev('essai_nue')?.state === 'ON');
  assert.equal(dev('essai_nue')?.valeurs, undefined); assert.equal(reglagesDe({ id: 'essai_nue' }), undefined);
  assert.equal(reglagesDe({ id: 'ha:light.x' }), undefined, 'l\'appareil d\'une box reliée : rien de neuf');
  assert.deepEqual(reglagesDe({ id: 'essai_porte' }), { reglages: {}, classe: 'door' });
  // Une nouvelle annonce (au redémarrage, l'annonce gardée revient) : les valeurs lues restent.
  annonce('climate', 'c1', { temperature_command_topic: 'essai/c1/t', temperature_state_topic: 'essai/c1/s', temperature_state_template: '{{ value_json.target }}', min_temp: 16, max_temp: 30 });
  await attendre(() => dev('essai_c1')?.fins?.mode === undefined);
  assert.deepEqual(dev('essai_c1')?.valeurs, { consigne: 21.5 }, 'le mode, qui n\'est plus annoncé, s\'oublie');
});

test('relais : un ordre que l\'appareil ne relit pas est dit « sans retour »', async () => {
  annonce('light', 'aveugle', { state_topic: 'essai/aveugle', command_topic: 'essai/aveugle/cmd', brightness_command_topic: 'essai/aveugle/bc' });
  await attendre(() => Boolean(dev('essai_aveugle')?.fins));
  const c = A.commander('essai_aveugle', '60 %');
  assert.equal(c.verifiable, false); assert.match(c.texte, /sans retour/);
  assert.deepEqual(reglagesDe({ id: 'essai_aveugle' })?.reglages.intensite, { lu: false, commande: true, min: 0, max: 100, unite: '%' });
});

test('protections : une position sur un garage demande l\'accord comme « ouvre » ; désarmer une alarme aussi ; le reste ne change pas', () => {
  for (const v of ['30', '30 %', '100', '1']) {
    assert.match(A.unlockRisk('essai_garage', v) ?? '', /ouvrir/, `appareils : « ${v} »`);
    assert.match(sensitive('essai_garage', v) ?? '', /ouvrir/, `midgard : « ${v} »`);
  }
  assert.equal(A.unlockRisk('essai_garage', '0'), undefined, 'fermer reste libre'); assert.equal(sensitive('essai_garage', '0 %'), undefined);
  assert.equal(A.unlockRisk('essai_v1', '30 %'), undefined, 'un volet de fenêtre reste libre'); assert.equal(sensitive('essai_v1', '30 %'), undefined);
  assert.match(sensitive('ha:cover.garage', '40') ?? '', /ouvrir/, 'le même garage relié par une box');
  assert.match(A.unlockRisk('essai_al', 'DISARM') ?? '', /désarmer/); assert.match(sensitive('essai_al', 'disarm') ?? '', /désarmer/);
  assert.equal(A.unlockRisk('essai_al', 'ARM_AWAY'), undefined); assert.equal(sensitive('essai_al', 'arm_home'), undefined);
  // Les protections d'avant, inchangées.
  assert.match(A.unlockRisk('essai_garage', 'ouvre') ?? '', /ouvrir/); assert.match(sensitive('essai_garage', 'on') ?? '', /ouvrir/);
  assert.equal(A.unlockRisk('essai_zl', '50 %'), undefined); assert.equal(sensitive('essai_c1', '30'), undefined);
  assert.equal(A.appareils.actions.find((a) => a.id === 'commander')!.grave!({ appareil: 'essai_garage', valeur: '50 %' }), 'ouvrir ou désarmer la maison : ouvrir Porte du garage', 'le texte commence par la marque de la maison : refus sans toi');
});
