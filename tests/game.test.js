'use strict';
// Tests des règles pures : régénération et probabilités.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { RULES, applyRegen, consumeBooster, msUntilNext, drawCards, groupByRarity } = require('../lib/game');
const { effectiveOdds, rarityForRating, RARITIES } = require('../lib/rarities');
const { loadCardFile } = require('../lib/db');

const H = 3600_000;
const t0 = new Date('2026-01-01T00:00:00Z');
const at = ms => new Date(t0.getTime() + ms);

test('barème des raretés (note → rareté)', () => {
  const cases = { 40: 'bronze', 64: 'bronze', 65: 'argent', 74: 'argent', 75: 'bleu', 79: 'bleu', 80: 'violet', 84: 'violet',
    85: 'rouge', 89: 'rouge', 90: 'or', 93: 'or', 94: 'or_brillant', 97: 'or_brillant', 98: 'ultra_brillant', 99: 'ultra_brillant' };
  for (const [n, r] of Object.entries(cases)) assert.strictEqual(rarityForRating(Number(n)), r, `note ${n}`);
});

test('régénération : +1 booster toutes les 3 h, temps réel', () => {
  const s = { available: 0, regen_anchor: t0 };
  assert.strictEqual(applyRegen(s, at(3 * H - 1000)).available, 0);
  assert.strictEqual(applyRegen(s, at(3 * H)).available, 1);
  assert.strictEqual(applyRegen(s, at(7 * H)).available, 2);
  // le cycle en cours est conservé : prochain booster à 9 h
  assert.strictEqual(msUntilNext(s, at(7 * H)), 2 * H);
});

test('régénération : plafond de 5 et arrêt quand le stock est plein', () => {
  const s = { available: 3, regen_anchor: t0 };
  const r = applyRegen(s, at(100 * H));
  assert.strictEqual(r.available, RULES.MAX_BOOSTERS);
  assert.strictEqual(r.regen_anchor, null);
  assert.strictEqual(msUntilNext(s, at(100 * H)), null);
});

test('consommer un booster depuis un stock plein relance le minuteur à l\'instant T', () => {
  const now = at(50 * H);
  const r = consumeBooster({ available: 5, regen_anchor: null }, now);
  assert.strictEqual(r.available, 4);
  assert.strictEqual(r.regen_anchor.getTime(), now.getTime());
  assert.strictEqual(msUntilNext(r, now), 3 * H);
});

test('consommer sans booster est refusé', () => {
  assert.throws(() => consumeBooster({ available: 0, regen_anchor: t0 }, at(H)), /Aucun booster/);
});

test('consommer tient compte de la régénération accumulée', () => {
  const r = consumeBooster({ available: 0, regen_anchor: t0 }, at(6 * H + 5));
  assert.strictEqual(r.available, 1); // 2 régénérés - 1 consommé
});

test('probabilités : poids par rareté, indépendants du nombre de cartes', () => {
  const cards = loadCardFile(path.join(__dirname, '..'));
  assert.strictEqual(cards.length, 23);
  const groups = groupByRarity(cards);
  const odds = effectiveOdds(groups);
  const sum = Object.values(odds).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.strictEqual(odds.argent, 0, 'aucune carte Argent : probabilité redistribuée');
  assert.strictEqual(odds.ultra_brillant, 0, 'aucune carte Ultra brillant : probabilité redistribuée');

  const N = 200_000;
  const counts = {}, perCard = {};
  const drawn = drawCards(cards, N);
  for (const c of drawn) { counts[c.rarity] = (counts[c.rarity] || 0) + 1; perCard[c.id] = (perCard[c.id] || 0) + 1; }
  for (const r of RARITIES) {
    const expected = odds[r.id];
    const got = (counts[r.id] || 0) / N;
    const tol = 4 * Math.sqrt(expected * (1 - expected) / N) + 1e-9;
    assert.ok(Math.abs(got - expected) <= tol, `${r.id}: attendu ${expected.toFixed(4)}, obtenu ${got.toFixed(4)}`);
  }
  // Dans une même rareté, chaque carte a la même chance.
  for (const [rid, list] of Object.entries(groups)) {
    if (!list.length) continue;
    const exp = odds[rid] / list.length;
    for (const c of list) {
      const got = (perCard[c.id] || 0) / N;
      const tol = 5 * Math.sqrt(exp * (1 - exp) / N);
      assert.ok(Math.abs(got - exp) <= tol, `${c.id}: attendu ${exp.toFixed(4)}, obtenu ${got.toFixed(4)}`);
    }
  }
});

test('une rareté vide redistribue sa probabilité', () => {
  const only = [{ id: 'a', rarity: 'bronze' }, { id: 'b', rarity: 'or' }];
  const odds = effectiveOdds(groupByRarity(only));
  assert.ok(Math.abs(odds.bronze + odds.or - 1) < 1e-9);
  const draws = drawCards(only, 10_000);
  assert.ok(draws.every(c => c.id === 'a' || c.id === 'b'));
});
