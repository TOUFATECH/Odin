// Tour 9 de Soul : le seuil « seul » garanti (décision du propriétaire du 01/12 : « au plus 1 % » quand Soul décide
// seul, réglé « sur ce qui existe déjà », la validation croisée de la matière). Essais purs : aucun aiguilleur construit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALCUL_TOUR5, CALCUL_TOUR6, CALCUL_TOUR8, REGLAGES, seuilGaranti, seuilPour } from '../src/brain/nous/aiguilleur.ts';

test('seuil garanti : il faut assez de cas justes pour que la borne haute de l\'erreur passe sous 1 %', () => {
  const conf = Array.from({ length: 400 }, (_, i) => 1 - i / 1000);
  // 400 cas, tous justes : la borne haute passe sous 1 % vers 270 cas ; le seuil est donc atteint, et il est plus haut
  // (plus prudent) que celui de l'ancienne règle visée à 97 %.
  const s = seuilGaranti(conf, conf.map(() => true), 0.01);
  assert.ok(s < 1.01 && s <= conf[260] && s >= conf[399]);
  // 200 cas seulement : jamais assez pour garantir 1 % → jamais « seul ».
  assert.equal(seuilGaranti(conf.slice(0, 200), conf.slice(0, 200).map(() => true), 0.01), 1.01);
  // Une faute parmi les plus sûrs : il faut beaucoup plus de cas justes derrière elle.
  const avecFaute = conf.map((_, i) => i !== 5);
  assert.equal(seuilGaranti(conf, avecFaute, 0.01), 1.01);
  assert.ok(seuilPour(conf, avecFaute, 0.97) < 1.01, 'l\'ancienne règle, elle, aurait laissé agir seul');
});

test('réglages : le risque garanti est le défaut ; les calculs des tours 5, 6 et 8 gardent l\'ancienne règle', () => {
  assert.equal(REGLAGES.risqueSeul, 0.01);
  for (const c of [CALCUL_TOUR5, CALCUL_TOUR6, CALCUL_TOUR8]) assert.equal(c.risqueSeul, 0);
});
