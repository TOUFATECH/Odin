// Relecture adverse du lot 49 (réglages fins sans box) : ouvrir un garage, un portail, une porte, déverrouiller une
// serrure ou désarmer une alarme demande toujours l'accord, quel que soit le chemin et quelle que soit la forme de la
// valeur (degrés, mot anglais, message JSON forgé, nom d'appareil partiel) ; une annonce absurde ne fait rien partir
// d'absurde ; une annonce changée ne garde pas une vieille valeur lue autrement. Des appareils simulés sur le relais d'essai.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/valhalla/modules/appareils.ts';
import * as R from '../src/valhalla/modules/appareils-reglages.ts';
import { sensitive } from '../src/valhalla/modules/midgard.ts';
import { GRAVE_MAISON } from '../src/heimdall/maison.ts';
import { Heimdall, type ApprovalRequest } from '../src/heimdall/policy.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import type { ModCtx } from '../src/valhalla/types.ts';

const recus: Array<[string, string]> = [];
const horloge = { t: Date.UTC(2026, 10, 30, 10) }, reglages: Record<string, unknown> = { port: 0 };
const ctx = { home: '', dir: '', settings: reglages, saveSettings: (p: Record<string, unknown>) => Object.assign(reglages, p), alert: () => {}, emit: () => {}, now: () => new Date(horloge.t) } as unknown as ModCtx;
const pub = (sujet: string, x: string | Record<string, unknown>) => A.brokerOf()!.publish(sujet, typeof x === 'string' ? x : JSON.stringify(x));
const annonce = (type: string, obj: string, c: Record<string, unknown>) => pub(`decouverte/${type}/rel/${obj}/config`, { unique_id: `rel_${obj}`, name: `Appareil ${obj}`, ...c });
const dev = (id: string) => A.allDevices().find((d) => d.id === id);
async function attendre(f: () => boolean, ms = 3000) { for (let i = 0; i < ms / 20 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(f(), 'attendu'); }

before(async () => {
  process.env.MQTT_PASSWORD = 'relais-de-test';
  await A.appareils.start!(ctx);
  A.brokerOf()!.on('#', (m: { topic: string; payload: Buffer }) => { if (m.topic.startsWith('rel/') && /\/(cmd|sp|bc|fx)$/.test(m.topic)) recus.push([m.topic, m.payload.toString()]); });
  annonce('cover', 'garage', { name: 'Grande porte du garage', command_topic: 'rel/garage/cmd', state_topic: 'rel/garage', position_topic: 'rel/garage/p', set_position_topic: 'rel/garage/sp' });
  annonce('lock', 'serr', { name: 'Serrure entrée', command_topic: 'rel/serr/cmd', state_topic: 'rel/serr' });
  annonce('alarm_control_panel', 'al', { name: 'Alarme maison', command_topic: 'rel/al/cmd', state_topic: 'rel/al' });
  annonce('switch', 'portail', { name: 'Relais portail', command_topic: 'rel/portail/cmd', state_topic: 'rel/portail' });
  annonce('light', 'inf', { command_topic: 'rel/inf/cmd', brightness_command_topic: 'rel/inf/bc', brightness_scale: '1e999' });
  annonce('light', 'fx', { command_topic: 'rel/fx/cmd', effect_command_topic: 'rel/fx/fx', effect_command_template: 'FX={{ value }}', effect_list: ['$&x', "$'y"] });
  annonce('cover', 'v2', { command_topic: 'rel/v2/cmd', position_topic: 'rel/v2/p', set_position_topic: 'rel/v2/sp' });
  await attendre(() => ['rel_garage', 'rel_serr', 'rel_al', 'rel_portail', 'rel_inf', 'rel_fx', 'rel_v2'].every((x) => dev(x)));
});
after(() => { A.appareils.stop!(); delete process.env.MQTT_PASSWORD; R.oublierAttentes(); });

const grave = (r: string | undefined, quoi: RegExp, msg: string) => { assert.ok(r?.startsWith(`${GRAVE_MAISON} : `), `${msg} : « ${r} »`); assert.match(r!, quoi, msg); };

test('garage : toute valeur qui n\'est pas une fermeture demande l\'accord, par les deux chemins (degrés, anglais, JSON forgé, bascule)', () => {
  for (const v of ['40°', '40 °c', '40°F', 'OPEN', 'open', 'Open', '{"state":"OPEN"}', '{"position":100}', 'toggle', '0.001', '1e2', 'UP']) {
    grave(A.unlockRisk('rel_garage', v), /ouvrir/, `appareils « ${v} »`);
    grave(sensitive('rel_garage', v), /ouvrir/, `midgard « ${v} »`);
  }
  for (const v of ['ferme', 'fermer', 'stop', '0', '0 %', 'off', 'close', 'CLOSE']) {
    assert.equal(A.unlockRisk('rel_garage', v), undefined, `appareils « ${v} » : fermer reste libre`);
    assert.equal(sensitive('rel_garage', v), undefined, `midgard « ${v} » : fermer reste libre`);
  }
});

test('serrure et alarme : une forme forgée ou inconnue demande l\'accord par les deux chemins ; verrouiller et armer restent libres', () => {
  for (const v of ['{"state":"UNLOCK"}', 'U', 'OPEN', 'unlock ', 'off']) { grave(A.unlockRisk('rel_serr', v), /déverrouiller/, `appareils « ${v} »`); grave(sensitive('rel_serr', v), /déverrouiller/, `midgard « ${v} »`); }
  for (const v of ['verrouille', 'lock', 'LOCK']) { assert.equal(A.unlockRisk('rel_serr', v), undefined); assert.equal(sensitive('rel_serr', v), undefined); }
  for (const v of ['DISARM', '{"action":"DISARM"}', 'off', '1234']) { grave(A.unlockRisk('rel_al', v), /désarmer/, `appareils « ${v} »`); grave(sensitive('rel_al', v), /désarmer/, `midgard « ${v} »`); }
  for (const v of ['ARM_AWAY', 'arm_home']) { assert.equal(A.unlockRisk('rel_al', v), undefined); assert.equal(sensitive('rel_al', v), undefined); }
});

test('un nom partiel trouve le même appareil pour la protection que pour l\'ordre (midgard)', () => {
  grave(sensitive('grande porte du gar', 'on'), /ouvrir/, 'garage par un bout de son nom');
  grave(sensitive('Serrure ent', 'deverrouille'), /déverrouiller/, 'serrure par un bout de son nom');
  grave(sensitive('alarme mai', 'disarm'), /désarmer/, 'alarme par un bout de son nom');
});

test('un relais qui commande un portail : allumer l\'ouvre', () => {
  grave(A.unlockRisk('rel_portail', 'on'), /ouvrir/, 'appareils'); grave(sensitive('Relais portail', 'on'), /ouvrir/, 'midgard');
  assert.equal(sensitive('rel_portail', 'off'), undefined);
});

test('par la box aussi : degrés sur un garage, désarmer une alarme', () => {
  grave(sensitive('ha:cover.garage', '40°'), /ouvrir/, 'garage relié par la box, en degrés');
  grave(sensitive('ha:cover.porte_garage', 'open'), /ouvrir/, 'garage relié par la box, en anglais');
  assert.equal(sensitive('ha:cover.garage', 'ferme'), undefined);
  grave(sensitive('ha:alarm_control_panel.maison', 'disarm'), /désarmer/, 'alarme de la box');
  assert.equal(sensitive('ha:alarm_control_panel.maison', 'arm_away'), undefined);
});

test('une tâche automatique ne peut pas ouvrir le garage par l\'action « commander » du relais : refus d\'office', async () => {
  const demandes: ApprovalRequest[] = [];
  const h = new Heimdall({ ...DEFAULT_CONFIG.policy, approvalTimeoutSec: 1 }, { approve: (r) => { demandes.push(r); return new Promise(() => { /* pas de réponse */ }); } });
  const g = A.appareils.actions.find((a) => a.id === 'commander')!.grave!({ appareil: 'rel_garage', valeur: '40 %' });
  const d = await h.gate({ tool: 'valhalla', risk: 'exec', summary: 'appareils', sessionId: 'auto:veille', tainted: false, automatique: true, grave: g });
  assert.equal(d.allowed, false); assert.equal(demandes.length, 0, 'refus d\'office, sans question');
});

test('annonce absurde : une échelle infinie ne fait jamais partir « Infinity » ; un nom d\'effet avec « $ » part tel quel', async () => {
  recus.length = 0;
  try { A.command(ctx, 'rel_inf', '50 %'); } catch { /* refus permis */ }
  A.command(ctx, 'rel_fx', '$&x'.replace(/^/, 'effet:'));
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(!recus.some(([, c]) => /Infinity|NaN/.test(c)), JSON.stringify(recus));
  assert.ok(recus.some(([t, c]) => t === 'rel/fx/fx' && c === 'FX=$&x'), JSON.stringify(recus));
});

test('une annonce qui change la lecture d\'un réglage ne garde pas la valeur lue autrement', async () => {
  pub('rel/v2/p', '30'); await attendre(() => dev('rel_v2')?.valeurs?.position === 30);
  annonce('cover', 'v2', { command_topic: 'rel/v2/cmd', position_topic: 'rel/v2/p', set_position_topic: 'rel/v2/sp', position_open: 0, position_closed: 100 });
  await attendre(() => dev('rel_v2')?.fins?.position?.ouvert === 0);
  assert.equal(dev('rel_v2')?.valeurs?.position, undefined, 'lue avec l\'ancien sens : oubliée');
  // La même annonce qui revient (redémarrage) garde la valeur.
  pub('rel/v2/p', '100'); await attendre(() => dev('rel_v2')?.valeurs?.position === 0);
  annonce('cover', 'v2', { command_topic: 'rel/v2/cmd', position_topic: 'rel/v2/p', set_position_topic: 'rel/v2/sp', position_open: 0, position_closed: 100 });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(dev('rel_v2')?.valeurs?.position, 0);
});
