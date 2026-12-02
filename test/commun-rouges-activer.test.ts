// Relecture du lot commun-rouges : « Désactiver » sans la fenêtre de confirmation d'Odin (dialog.js pas chargé) ne
// désactive rien, n'ouvre aucune fenêtre native, et le dit (le bouton n'est pas muet).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('désactiver sans OdinDialog : rien n\'est envoyé, aucune fenêtre native, un message est dit', async () => {
  const noeuds: Record<string, unknown>[] = [];
  const make = (tag: string) => { const n: Record<string, unknown> = { tag, attrs: {}, hidden: false, textContent: '', style: {}, setAttribute(k: string, v: string) { (n.attrs as Record<string, string>)[k] = v; }, append() {}, addEventListener() {} }; noeuds.push(n); return n; };
  const appels: string[] = [];
  const window: Record<string, unknown> = {
    confirm: () => { appels.push('confirm natif'); return true; },
    fetch: async () => { appels.push('fetch'); return { json: async () => ({ ok: true, active: false }) }; },
  };
  const document = {
    documentElement: { lang: 'fr' }, head: { append() {} }, body: { append() {} },
    getElementById: () => null, createElement: make, createTextNode: (t: string) => ({ textContent: t }),
    querySelector: () => null, querySelectorAll: () => [], dispatchEvent: () => { appels.push('événement'); return true; }, addEventListener() {},
  };
  const ctx = vm.createContext({ window, document, fetch: window.fetch, confirm: window.confirm, setTimeout: () => 0, clearTimeout() {}, CustomEvent: class {}, console });
  vm.runInContext(readFileSync(new URL('../src/web/pages/applis-activer.js', import.meta.url), 'utf8'), ctx);
  const A = window.OdinActivation as { basculer: (id: string, nom: string, b: null) => Promise<boolean>; textes: { fr: Record<string, string> } };
  assert.equal(await A.basculer('mimir', 'Phénix', null), false, 'rien n\'a changé');
  assert.deepEqual(appels, [], 'ni fenêtre native, ni envoi, ni redessin');
  const dit = noeuds.find((n) => (n.attrs as Record<string, string>).id === 'vaActToast');
  assert.ok(dit, 'un message est posé');
  assert.equal(dit!.textContent, A.textes.fr.sansFenetre);
  assert.match(A.textes.fr.sansFenetre, /rien n'a changé/);
});
